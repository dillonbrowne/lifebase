{{- define "lifebase.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/* Leaves room for the longest suffix, "-maintenance-" plus a generated ID. */}}
{{- define "lifebase.fullname" -}}
{{- $name := include "lifebase.name" . }}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 45 | trimSuffix "-" }}
{{- else if contains $name .Release.Name }}
{{- .Release.Name | trunc 45 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 45 | trimSuffix "-" }}
{{- end }}
{{- end }}

{{/* Takes a dict with root and component. */}}
{{- define "lifebase.selector" -}}
app.kubernetes.io/name: {{ include "lifebase.name" .root }}
app.kubernetes.io/instance: {{ .root.Release.Name }}
app.kubernetes.io/component: {{ .component }}
{{- end }}

{{- define "lifebase.labels" -}}
{{ include "lifebase.selector" . }}
app.kubernetes.io/version: {{ .root.Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .root.Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .root.Chart.Name .root.Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "lifebase.image" -}}
{{- if .Values.image.digest -}}
{{ .Values.image.repository }}@{{ .Values.image.digest }}
{{- else -}}
{{ .Values.image.repository }}:{{ .Values.image.tag | default .Chart.AppVersion }}
{{- end }}
{{- end }}

{{- define "lifebase.host" -}}
{{- $url := urlParse .Values.url }}
{{- if or (and (eq $url.scheme "https") (hasSuffix ":443" $url.host)) (and (eq $url.scheme "http") (hasSuffix ":80" $url.host)) }}
{{- fail "url must omit the default port" }}
{{- end }}
{{- regexReplaceAll ":[0-9]+$" $url.host "" }}
{{- end }}

{{- define "lifebase.securityContext" -}}
runAsUser: 1000
runAsNonRoot: true
allowPrivilegeEscalation: false
readOnlyRootFilesystem: true
capabilities: { drop: [ALL] }
seccompProfile: { type: RuntimeDefault }
{{- end }}

{{/* Set by the chart, secret, or unsupported on Kubernetes (Code Mode, IMAP). */}}
{{- define "lifebase.managed" -}}
DATABASE_URL LIFEBASE_URL LIFEBASE_STORAGE LIFEBASE_ROLE LIFEBASE_CLUSTER LIFEBASE_INSTANCE_ID LIFEBASE_MAINTENANCE LIFEBASE_TARGET_DATABASE LIFEBASE_SANDBOX LIFEBASE_IMAP_PORT LIFEBASE_PASSWORD BETTER_AUTH_SECRET LIFEBASE_WRAPPING_KEY PORT
{{- end }}

{{/*
The one pod definition for every role: all of them must share the same settings
or the application refuses to start. Takes root, component, role, and optional
server (component values), waitForDatabase, env, volumes and mounts.
*/}}
{{- define "lifebase.pod" -}}
{{- $values := .root.Values }}
{{- $auth := and (or (eq .role "api") (eq .role "migrate")) $values.authentication }}
{{- $authConfig := and $auth $auth.configMap.name }}
{{- if $authConfig }}
{{- if hasKey $values.config "LIFEBASE_CONFIG_FILE" }}{{ fail "Use authentication.configMap or config.LIFEBASE_CONFIG_FILE, not both" }}{{ end }}
{{- range $values.extraEnv }}
{{- if eq .name "LIFEBASE_CONFIG_FILE" }}{{ fail "LIFEBASE_CONFIG_FILE conflicts with authentication.configMap" }}{{ end }}
{{- end }}
{{- end }}
{{- $metrics := and .server $values.metrics.enabled }}
{{- $_ := include "lifebase.host" .root -}}
{{- $ca := $values.database.ca }}
{{- if and $ca.configMap $ca.secret }}
{{- fail "set only one of database.ca.configMap and database.ca.secret" }}
{{- end }}
{{- $hasCa := or $ca.configMap $ca.secret }}
{{- if and $hasCa (hasKey $values.config "LIFEBASE_DATABASE_CA") }}
{{- fail "config.LIFEBASE_DATABASE_CA conflicts with database.ca" }}
{{- end }}
{{- $caMounts := list }}
{{- $caVolumes := list }}
{{- if $hasCa }}
{{- $caMounts = list (dict "name" "database-ca" "mountPath" "/etc/lifebase/database-ca" "readOnly" true) }}
{{- $items := list (dict "key" $ca.key "path" "ca.pem") }}
{{- if $ca.secret }}
{{- $caVolumes = list (dict "name" "database-ca" "secret" (dict "secretName" $ca.secret "items" $items)) }}
{{- else }}
{{- $caVolumes = list (dict "name" "database-ca" "configMap" (dict "name" $ca.configMap "items" $items)) }}
{{- end }}
{{- end }}
metadata:
  labels:
    {{- with $values.podLabels }}
    {{- toYaml . | nindent 4 }}
    {{- end }}
    {{- include "lifebase.labels" . | nindent 4 }}
  {{- with $values.podAnnotations }}
  annotations:
    {{- toYaml . | nindent 4 }}
  {{- end }}
spec:
  automountServiceAccountToken: false
  {{- with $values.serviceAccountName }}
  serviceAccountName: {{ . }}
  {{- end }}
  {{- with $values.imagePullSecrets }}
  imagePullSecrets:
    {{- toYaml . | nindent 4 }}
  {{- end }}
  {{- with $values.priorityClassName }}
  priorityClassName: {{ . }}
  {{- end }}
  {{- if .server }}
  # Covers the API's preStop delay, then 45 seconds to drain.
  terminationGracePeriodSeconds: 50
  {{- else }}
  restartPolicy: Never
  {{- end }}
  {{- if .waitForDatabase }}
  initContainers:
    # The application exits at once without a server, and a database operator
    # may still be creating one. Other failures still stop the release quickly.
    - name: wait-for-database
      image: {{ include "lifebase.image" .root }}
      imagePullPolicy: {{ $values.image.pullPolicy }}
      command: [sh, -c]
      args:
        - |
          # Both tries of the Job fit in Helm's default five minute timeout.
          deadline=$(($(date +%s) + 120))
          while [ "$(date +%s)" -lt "$deadline" ]; do
            pg_isready -q -t 3 -d "$DATABASE_URL" && exit 0
            echo 'Waiting for PostgreSQL'
            sleep 2
          done
          echo 'PostgreSQL is not accepting connections. Check DATABASE_URL and network policies.' >&2
          exit 1
      env:
        - name: DATABASE_URL
          valueFrom:
            secretKeyRef:
              name: {{ $values.database.existingSecret | default $values.existingSecret }}
              key: {{ ternary $values.database.key "DATABASE_URL" (ne $values.database.existingSecret "") }}
      securityContext:
        {{- include "lifebase.securityContext" . | nindent 8 }}
      {{- with $values.extraVolumeMounts }}
      # The connection string can name a mounted CA file.
      volumeMounts:
        {{- toYaml . | nindent 8 }}
      {{- end }}
  {{- end }}
  containers:
    - name: {{ .component }}
      image: {{ include "lifebase.image" .root }}
      imagePullPolicy: {{ $values.image.pullPolicy }}
      envFrom:
        - secretRef: { name: {{ $values.existingSecret }} }
      env:
        - { name: LIFEBASE_ROLE, value: {{ .role }} }
        - name: LIFEBASE_INSTANCE_ID
          valueFrom: { fieldRef: { fieldPath: metadata.uid } }
        - { name: LIFEBASE_URL, value: {{ $values.url | quote }} }
        - { name: LIFEBASE_STORAGE, value: {{ $values.storage }} }
        - { name: PORT, value: '4310' }
        {{- if $authConfig }}
        - { name: LIFEBASE_CONFIG_FILE, value: /etc/lifebase/auth/config.yaml }
        {{- end }}
        {{- if $hasCa }}
        - { name: LIFEBASE_DATABASE_CA, value: /etc/lifebase/database-ca/ca.pem }
        {{- end }}
        {{- with $values.database.existingSecret }}
        - name: DATABASE_URL
          valueFrom: { secretKeyRef: { name: {{ . }}, key: {{ $values.database.key }} } }
        {{- end }}
        {{- if $metrics }}
        - { name: OTEL_METRICS_EXPORTER, value: prometheus }
        - { name: OTEL_EXPORTER_PROMETHEUS_HOST, value: 0.0.0.0 }
        - { name: OTEL_EXPORTER_PROMETHEUS_PORT, value: {{ $values.metrics.port | quote }} }
        {{- end }}
        {{- range $name, $value := $values.config }}
        {{- if has $name (include "lifebase.managed" $ | splitList " ") }}
        {{- fail (printf "config.%s is not allowed: use the chart value, or existingSecret for credentials" $name) }}
        {{- end }}
        {{- if and $values.metrics.enabled (or (eq $name "OTEL_METRICS_EXPORTER") (hasPrefix "OTEL_EXPORTER_PROMETHEUS_" $name)) }}
        {{- fail (printf "config.%s conflicts with metrics.enabled" $name) }}
        {{- end }}
        - { name: {{ $name }}, value: {{ $value | quote }} }
        {{- end }}
        {{- with .env }}
        {{- toYaml . | nindent 8 }}
        {{- end }}
        {{- with $values.extraEnv }}
        {{- toYaml . | nindent 8 }}
        {{- end }}
      {{- if and .server (eq .component "api") }}
      # The API refuses requests as soon as it is told to stop. Let the Service
      # and any proxy stop sending them first.
      lifecycle:
        preStop: { exec: { command: [sleep, '5'] } }
      {{- end }}
      {{- with .server }}
      ports:
        - { name: http, containerPort: 4310 }
        {{- if $metrics }}
        - { name: metrics, containerPort: {{ $values.metrics.port }} }
        {{- end }}
      readinessProbe:
        httpGet: { path: /ready, port: http }
        periodSeconds: 3
        timeoutSeconds: 2
      livenessProbe:
        httpGet: { path: /health, port: http }
        initialDelaySeconds: 30
        timeoutSeconds: 5
      {{- with .resources }}
      resources:
        {{- toYaml . | nindent 8 }}
      {{- end }}
      {{- end }}
      securityContext:
        {{- include "lifebase.securityContext" . | nindent 8 }}
      volumeMounts:
        - { name: tmp, mountPath: /tmp }
        {{- if $authConfig }}
        - { name: auth-config, mountPath: /etc/lifebase/auth, readOnly: true }
        {{- end }}
        {{- if and $auth $auth.secrets }}
        - { name: auth-secrets, mountPath: /run/lifebase-auth, readOnly: true }
        {{- end }}
        {{- with concat $values.extraVolumeMounts $caMounts (.mounts | default list) }}
        {{- toYaml . | nindent 8 }}
        {{- end }}
  volumes:
    {{- if $authConfig }}
    - name: auth-config
      configMap:
        name: {{ $auth.configMap.name | quote }}
        items:
          - { key: {{ $auth.configMap.key | quote }}, path: config.yaml }
    {{- end }}
    {{- if and $auth $auth.secrets }}
    - name: auth-secrets
      projected:
        sources:
          {{- $seen := dict }}
          {{- range $auth.secrets }}
          {{- if hasKey $seen .name }}{{ fail "Duplicate authentication secret name" }}{{ end }}
          {{- $_ := set $seen .name true }}
          - secret:
              name: {{ .existingSecret | quote }}
              items:
                - { key: {{ .key | quote }}, path: {{ .name | quote }} }
          {{- end }}
    {{- end }}
    - name: tmp
      {{- if $values.tmp.sizeLimit }}
      emptyDir: { sizeLimit: {{ $values.tmp.sizeLimit }} }
      {{- else }}
      emptyDir: {}
      {{- end }}
    {{- with concat $values.extraVolumes $caVolumes (.volumes | default list) }}
    {{- toYaml . | nindent 4 }}
    {{- end }}
  {{- with $values.nodeSelector }}
  nodeSelector:
    {{- toYaml . | nindent 4 }}
  {{- end }}
  {{- with $values.tolerations }}
  tolerations:
    {{- toYaml . | nindent 4 }}
  {{- end }}
  {{- with $values.affinity }}
  affinity:
    {{- toYaml . | nindent 4 }}
  {{- end }}
{{- end }}
