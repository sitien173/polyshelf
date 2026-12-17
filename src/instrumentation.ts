import type { Instrumentation } from "next";

const APP_METRICS_PORT = 9464;

export async function register(): Promise<void> {
  // The dynamic import keeps node:http out of the Edge bundle.
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Next.js may call register again on hot reload. One global flag keeps one listener.
  const key = Symbol.for("polyshelf.metricsServer");
  const g = globalThis as { [key]?: unknown };
  if (g[key]) return;
  g[key] = true;
  const { startMetricsServer } = await import(
    "@/server/observability/metrics-server"
  );
  g[key] = startMetricsServer(APP_METRICS_PORT);
  // A dynamic import keeps the db client out of metrics.ts and out of the Edge bundle.
  const { registerReadinessMetric } = await import(
    "@/server/observability/readiness-metric"
  );
  registerReadinessMetric();
}

export const onRequestError: Instrumentation.onRequestError = async (
  error,
  _request,
  context,
) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { errorSummary, logger } = await import(
    "@/server/observability/logger"
  );
  // Log the summary and the route template only. A raw path, a header, or a message can hold a secret.
  logger.error(
    {
      err: errorSummary(error),
      digest: (error as { digest?: string })?.digest,
      routePath: context.routePath,
      routeType: context.routeType,
    },
    "page error",
  );
};
