import manifest from '../../package.json' with { type: 'json' }

const revision = process.env['LIFEBASE_REVISION'] ?? ''
export const build = {
  version: manifest.version,
  revision: /^[a-f0-9]{7,64}$/.test(revision) ? revision.slice(0, 12) : 'dev',
}
export function signals(env: NodeJS.ProcessEnv) {
  const disabled = env['OTEL_SDK_DISABLED']?.toLowerCase() === 'true'
  function configured(name: 'TRACES' | 'LOGS' | 'METRICS') {
    if (disabled) return 'none'
    const selected = env[`OTEL_${name}_EXPORTER`]?.trim()
    if (selected)
      return selected === 'otlp' || (name === 'METRICS' && selected === 'prometheus') ? selected : 'none'
    return env['OTEL_EXPORTER_OTLP_ENDPOINT'] || env[`OTEL_EXPORTER_OTLP_${name}_ENDPOINT`]
      ? 'otlp'
      : 'none'
  }
  return { traces: configured('TRACES'), metrics: configured('METRICS'), logs: configured('LOGS') }
}
