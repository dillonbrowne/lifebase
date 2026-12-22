import { mkdir, writeFile } from 'node:fs/promises'

const dir = 'deploy/observability/dashboards'
await mkdir(dir, { recursive: true })
const rate = (name, by = 'outcome') => `sum by (${by})(rate(lifebase_${name}_operations_total[5m]))`
const latency = (name, p = 95) =>
  `histogram_quantile(0.${p},sum by(le)(rate(${name}_duration_seconds_bucket[5m])))`
const panels = {
  Overview: {
    'Requests / s': 'sum(rate(lifebase_http_requests_total[5m]))',
    'HTTP p95 · seconds': latency('http_server_request'),
    'Memory · bytes': 'lifebase_memory_bytes',
    'Backup overdue': 'lifebase_backup_overdue',
    'Indexing backlog': 'lifebase_indexing_pending',
    'Pending jobs': 'lifebase_jobs_pending',
    'Reporting replicas by role': 'max by(role)(lifebase_replicas)',
    'HTTP request rate by instance': 'sum by(instance)(rate(lifebase_http_requests_total[5m]))',
  },
  API: {
    'Requests / s by route': 'sum by (http_route)(rate(lifebase_http_requests_total[5m]))',
    'Responses / s by status':
      'sum by (http_response_status_code)(rate(lifebase_http_requests_total[5m]))',
    ...Object.fromEntries(
      [50, 95, 99].map((p) => [`p${p} · seconds`, latency('http_server_request', p)]),
    ),
    'Record operations / s': rate('records', 'operation'),
    'Studio errors': 'lifebase_studio_errors_total',
    'Studio p95 · seconds':
      'histogram_quantile(0.95,sum by(le,event)(rate(lifebase_studio_duration_seconds_bucket[5m])))',
  },
  Database: {
    'Transactions / s': rate('db_transaction'),
    'Transaction p95 · seconds': latency('lifebase_db_transaction'),
    'Server client connections': 'lifebase_db_connections',
    'Connection utilization · %': '100 * lifebase_db_connections / lifebase_db_connection_limit',
    'Requests shed / s by instance': 'sum by(instance)(rate(lifebase_http_overload_total[5m]))',
  },
  Cache: {
    'Connected · 1 yes, 0 degraded': 'lifebase_cache_connected',
    'Read hit rate · %':
      '100 * sum(rate(lifebase_cache_operations_total{outcome="hit"}[5m])) / sum(rate(lifebase_cache_operations_total{operation="read"}[5m]))',
    'Operations / s': rate('cache', 'workload,outcome'),
    'Fallbacks / s':
      'sum by(workload)(rate(lifebase_cache_operations_total{operation="read",outcome=~"bypass|error|invalid"}[5m]))',
    'Read and write p95 · seconds':
      'histogram_quantile(0.95,sum by(le,operation)(rate(lifebase_cache_duration_seconds_bucket[5m])))',
    'Server memory · bytes': 'lifebase_cache_memory_bytes',
    'Server evictions since startup': 'lifebase_cache_evictions',
    'In-process cache bytes by instance': 'max by(instance)(lifebase_cache_resident_bytes)',
    'Coalesced requests / s':
      'sum by(workload)(rate(lifebase_cache_operations_total{outcome="coalesced"}[5m]))',
  },
  'Background jobs': {
    'Pending jobs': 'lifebase_jobs_pending',
    Retries: 'lifebase_jobs_retries_total',
    'Executions / s': rate('jobs', 'queue,outcome'),
    'Job p95 · seconds': latency('lifebase_jobs'),
  },
  'AI and search': {
    'Search p95 · seconds': latency('lifebase_search'),
    'Pending embeddings': 'lifebase_indexing_pending',
    'Records retrying': 'lifebase_indexing_failed',
    'Embedding operations / s': rate('ai_embedding', 'provider,outcome'),
    'Chat operations / s': rate('ai_chat', 'provider,outcome'),
    'Provider tokens / s': 'sum by(operation)(rate(lifebase_ai_tokens_total[5m]))',
  },
  'Storage and backups': {
    'Last publication': 'lifebase_backup_last_success_seconds * 1000',
    'Last successful restore drill': 'lifebase_backup_last_verified_seconds * 1000',
    'Backup schedule': 'lifebase_backup_overdue + lifebase_backup_scheduled',
    'Last backup run': 'lifebase_backup_failed',
    'Restore drill status':
      '2 * lifebase_backup_verification_failed + (lifebase_backup_last_verified_seconds > bool 0)',
    'Last database switch': '(lifebase_recovery_last_switch_seconds > 0) * 1000',
    'Snapshot size · bytes': 'lifebase_backup_size_bytes',
    'Attachment size · bytes': 'lifebase_storage_size_bytes',
    'Backup runs by trigger': 'lifebase_backup_operations_total',
    'Local and S3 publications': 'lifebase_backup_publish_operations_total',
    'Restore drills': 'lifebase_backup_verify_operations_total',
    Restores: 'lifebase_backup_restore_operations_total',
    'Pruned snapshots': 'lifebase_backup_pruned_total',
    'Backup duration · seconds':
      'lifebase_backup_duration_seconds_sum / lifebase_backup_duration_seconds_count',
  },
  'Device sync': {
    'Operations / s': rate('device', 'protocol,operation'),
    'Traffic direction': rate('device', 'direction,protocol'),
    'Results / s': rate('device', 'protocol,outcome'),
    'Device p95 · seconds': latency('lifebase_device'),
    'Conflicts in 1 h':
      'sum by(protocol)(increase(lifebase_device_operations_total{outcome="conflict"}[1h]))',
    'Failed logins in 5 min': 'sum by(protocol)(increase(lifebase_sync_auth_failures_total[5m]))',
    'Exchange items / s': 'sum by(service,outcome)(rate(lifebase_sync_items_total[5m]))',
  },
  Integrations: {
    'DAV requests / s': rate('sync', 'method,status'),
    'Webhook backlog': 'lifebase_webhook_pending',
    'Webhook deliveries / s': rate('webhook'),
    'MCP operations / s': rate('mcp', 'operation,outcome'),
    'Code Mode executions / s': rate('sandbox'),
    'Sandbox p95 · seconds': latency('lifebase_sandbox'),
  },
}
// Keep current recovery status readable even with a sparse daily schedule.
const mapped = (text, color) => ({ text, color })
const failed = mapped('Failed', 'red')
const timestamps = { 0: mapped('Not recorded', 'text') }
const highlights = {
  'Last publication': [timestamps, '{{destination}}', 'dateTimeFromNow'],
  'Last successful restore drill': [timestamps, '{{destination}}', 'dateTimeFromNow'],
  'Backup schedule': [
    {
      0: mapped('Manual only', 'text'),
      1: mapped('On schedule', 'green'),
      2: mapped('Overdue', 'red'),
    },
  ],
  'Last backup run': [{ 0: mapped('No failure reported', 'text'), 1: failed }],
  'Restore drill status': [
    { ...timestamps, 1: mapped('Verified', 'green'), 2: failed, 3: failed },
    '{{destination}}',
  ],
  'Last database switch': [{}, '{{event}}', 'dateTimeFromNow'],
}
for (const [title, queries] of Object.entries(panels)) {
  const name = title.toLowerCase().replaceAll(' ', '-')
  const dashboard = {
    title: `Lifebase · ${title}`,
    uid: `lifebase-${name}`,
    schemaVersion: 41,
    tags: ['lifebase'],
    time: { from: 'now-6h', to: 'now' },
    refresh: '30s',
    panels: Object.entries(queries).map(([label, expr], i) => {
      const highlight = highlights[label]
      const stats = title === 'Storage and backups' ? Object.keys(highlights).length : 0
      const chartRow = Math.floor((i - stats) / 2)
      const panel = {
        id: i + 1,
        title: label,
        type: 'timeseries',
        datasource: { type: 'prometheus', uid: 'lifebase-metrics' },
        gridPos: { h: 8, w: 12, x: (i % 2) * 12, y: Math.ceil(stats / 3) * 5 + chartRow * 8 },
        targets: [{ refId: 'A', expr }],
      }
      if (!highlight) return panel
      const [options, legendFormat, unit] = highlight
      return {
        ...panel,
        type: 'stat',
        gridPos: { h: 5, w: 8, x: (i % 3) * 8, y: Math.floor(i / 3) * 5 },
        targets: [{ refId: 'A', expr, instant: true, range: false, legendFormat }],
        options: {
          graphMode: 'none',
          text: { titleSize: 16, valueSize: 26 },
          textMode: legendFormat ? 'value_and_name' : 'value',
          colorMode: 'value',
        },
        fieldConfig: {
          defaults: {
            unit,
            noValue: 'Not recorded',
            color: { mode: 'fixed', fixedColor: 'text' },
            mappings: [{ type: 'value', options }],
          },
          overrides: [],
        },
      }
    }),
  }
  await writeFile(`${dir}/${name}.json`, JSON.stringify(dashboard, null, 2) + '\n')
}
