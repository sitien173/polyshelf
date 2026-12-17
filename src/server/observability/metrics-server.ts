import { createServer, type Server } from "node:http";
import { errorSummary, logger } from "./logger";
import { metrics } from "./metrics";

/**
 * Serves `GET /metrics` and nothing else. It listens on all interfaces,
 * because Prometheus scrapes it over the Docker network. Compose publishes
 * no metrics port, so the host and the internet cannot reach it.
 */
export function startMetricsServer(port: number): Server {
  const server = createServer(async (req, res) => {
    if (req.method !== "GET" || req.url?.split("?")[0] !== "/metrics") {
      res.writeHead(404).end();
      return;
    }
    try {
      const body = await metrics.registry.metrics();
      res
        .writeHead(200, { "content-type": metrics.registry.contentType })
        .end(body);
    } catch {
      res.writeHead(500).end();
    }
  });
  // A bound port must not stop the app. Metrics are optional.
  server.on("error", (error) =>
    logger.error(
      {
        err: errorSummary(error),
        code: (error as NodeJS.ErrnoException).code,
        port,
      },
      "metrics server error",
    ),
  );
  server.listen(port);
  return server;
}
