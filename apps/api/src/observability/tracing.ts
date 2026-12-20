import { SpanStatusCode, trace } from '@opentelemetry/api';

/** Runs fn inside a span. A no-op (cheap) unless an SDK is registered, so app code is always instrumented. */
export async function withSpan<T>(name: string, attrs: Record<string, string | number | boolean>, fn: (set: (k: string, v: string | number | boolean) => void) => Promise<T>): Promise<T> {
  // Fetch the tracer per call: one taken at import time can predate the SDK and stay a no-op.
  return trace.getTracer('opspilot').startActiveSpan(name, { attributes: attrs }, async (span) => {
    try {
      return await fn((k, v) => span.setAttribute(k, v));
    } catch (e) {
      span.setStatus({ code: SpanStatusCode.ERROR, message: e instanceof Error ? e.message : 'error' });
      throw e;
    } finally {
      span.end();
    }
  });
}

/**
 * Called first thing in main.ts. OTEL_EXPORTER_OTLP_ENDPOINT -> OTLP/HTTP (Jaeger, Tempo, X-Ray via collector...);
 * OTEL_TRACES_EXPORTER=console -> stdout. Neither set -> tracing stays a no-op.
 */
export async function startTracing() {
  const otlp = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  const console_ = process.env.OTEL_TRACES_EXPORTER === 'console';
  if (!otlp && !console_) return;
  const { NodeSDK } = await import('@opentelemetry/sdk-node');
  const { ConsoleSpanExporter, SimpleSpanProcessor, BatchSpanProcessor } = await import('@opentelemetry/sdk-trace');
  const { OTLPTraceExporter } = await import('@opentelemetry/exporter-trace-otlp-http');
  const sdk = new NodeSDK({
    serviceName: process.env.OTEL_SERVICE_NAME ?? 'opspilot-api',
    spanProcessors: [otlp ? new BatchSpanProcessor({ exporter: new OTLPTraceExporter() }) : new SimpleSpanProcessor({ exporter: new ConsoleSpanExporter() })],
  });
  sdk.start();
  // Flush spans, then exit: a SIGTERM handler that does not exit would make the container ignore stop requests.
  process.on('SIGTERM', () => void sdk.shutdown().finally(() => process.exit(0)));
}
