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
    'Time since publication · hours': '(time()- (lifebase_backup_last_success_seconds > 0))/3600',
    'Time since successful drill · days': '(time()- (lifebase_backup_last_verified_seconds > 0))/86400',
    'Backup overdue': 'lifebase_backup_overdue',
    'Last backup failed': 'lifebase_backup_failed',
    'Last drill failed by destination': 'lifebase_backup_verification_failed',
    'Hours since last database switch by outcome':
      '(time() - (lifebase_recovery_last_switch_seconds > 0))/3600',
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
  Integrations: {
    'DAV requests / s': rate('sync', 'method,status'),
    'Webhook backlog': 'lifebase_webhook_pending',
    'Webhook deliveries / s': rate('webhook'),
    'MCP operations / s': rate('mcp', 'operation,outcome'),
    'Code Mode executions / s': rate('sandbox'),
    'Sandbox p95 · seconds': latency('lifebase_sandbox'),
  },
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
    panels: Object.entries(queries).map(([label, expr], i) => ({
      id: i + 1,
      title: label,
      type: 'timeseries',
      datasource: { type: 'prometheus', uid: 'lifebase-metrics' },
      gridPos: { h: 8, w: 12, x: (i % 2) * 12, y: Math.floor(i / 2) * 8 },
      targets: [{ refId: 'A', expr }],
    })),
  }
  await writeFile(`${dir}/${name}.json`, JSON.stringify(dashboard, null, 2) + '\n')
}
