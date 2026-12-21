import { setGlobalErrorHandler, W3CTraceContextPropagator } from '@opentelemetry/core'
import { defaultResource, envDetector, resourceFromAttributes } from '@opentelemetry/resources'
import { NodeSDK } from '@opentelemetry/sdk-node'
import { RuntimeNodeInstrumentation } from '@opentelemetry/instrumentation-runtime-node'
import { build, signals } from './config'

export const exporters = signals(process.env)
let sdk: NodeSDK | undefined
let lastWarning = 0
export let telemetryErrors = 0
function reportError() {
  telemetryErrors++
  // SDK errors may include the collector URL, headers or response body.
  if (Date.now() - lastWarning < 60000) return
  lastWarning = Date.now()
  console.error('{"event":"telemetry.sdk_error","severity":"WARN"}')
}
if (Object.values(exporters).some((value) => value !== 'none')) {
  // The Node SDK otherwise defaults all three signals to localhost, even when
  // the operator has configured only a single signal's endpoint.
  for (const [signal, value] of Object.entries(exporters))
    process.env[`OTEL_${signal.toUpperCase()}_EXPORTER`] = value
  try {
    setGlobalErrorHandler(reportError)
    sdk = new NodeSDK({
      serviceName: process.env['OTEL_SERVICE_NAME'] || 'lifebase',
      resource: defaultResource().merge(
        resourceFromAttributes({
          'service.version': build.version,
          'lifebase.revision': build.revision,
          'lifebase.role': process.env['LIFEBASE_ROLE'] || 'all',
          'service.instance.id': process.env['LIFEBASE_INSTANCE_ID'] || crypto.randomUUID(),
        }),
      ),
      resourceDetectors: [envDetector],
      textMapPropagator: new W3CTraceContextPropagator(),
      instrumentations: exporters.metrics === 'none' ? [] : [new RuntimeNodeInstrumentation()],
    })
    sdk.start()
  } catch {
    telemetryErrors++
    console.error('{"event":"telemetry.start_failed","severity":"ERROR"}')
    Object.assign(exporters, signals({}))
  }
}
export async function shutdownTelemetry() {
  if (!sdk) return
  const running = sdk
  sdk = undefined
  let timer: NodeJS.Timeout | undefined
  try {
    await Promise.race([
      running.shutdown(),
      new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          reportError()
          resolve()
        }, 3000)
      }),
    ])
  } catch {
    console.error('{"event":"telemetry.flush_failed","severity":"WARN"}')
  } finally {
    clearTimeout(timer)
  }
}
