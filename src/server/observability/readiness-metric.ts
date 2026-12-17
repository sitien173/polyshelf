import { Gauge } from "prom-client";
import { getDb } from "@/server/db/client";
import { metrics } from "@/server/observability/metrics";
import { checkReadiness } from "@/server/services/health";
import { getStorage } from "@/server/storage/s3";

/** Adds polyshelf_ready. The scrape runs the readiness checks, so the value is current and no timer runs. */
export function registerReadinessMetric(): void {
  // Hot reload and repeated calls must not register the gauge twice.
  if (metrics.registry.getSingleMetric("polyshelf_ready")) return;
  new Gauge({
    name: "polyshelf_ready",
    help: "1 when a readiness check passes, else 0.",
    labelNames: ["check"] as const,
    registers: [metrics.registry],
    async collect() {
      const result = await checkReadiness(getDb(), getStorage());
      for (const [check, ok] of Object.entries(result)) {
        this.set({ check }, ok ? 1 : 0);
      }
    },
  });
}
