import type { SystemStatus } from "@/server/services/system-status";
import { FailedJobs } from "./failed-jobs";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KiB", "MiB", "GiB", "TiB"];
  let value = bytes;
  let unit = -1;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-medium">{title}</h2>
      {children}
    </section>
  );
}

function Unavailable() {
  return <p className="text-sm text-muted-foreground">unavailable</p>;
}

export function SystemStatusPanels({ status }: { status: SystemStatus }) {
  return (
    <div className="flex flex-col gap-6">
      <Section title="Queues">
        {status.queues.length === 0 ? (
          <p className="text-sm text-muted-foreground">No jobs yet.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-muted-foreground">
                <th className="py-1 font-medium">Queue</th>
                <th className="py-1 font-medium">Queued</th>
                <th className="py-1 font-medium">Active</th>
                <th className="py-1 font-medium">Failed</th>
              </tr>
            </thead>
            <tbody>
              {status.queues.map((q) => (
                <tr key={q.name} className="border-t">
                  <td className="py-1.5">{q.name}</td>
                  <td className="py-1.5">{q.queued}</td>
                  <td className="py-1.5">{q.active}</td>
                  <td className="py-1.5">{q.failed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
      <Section title="Failed jobs">
        <FailedJobs jobs={status.failedJobs} />
      </Section>
      <Section title="Storage">
        <p className="text-sm">{formatBytes(status.storageBytes)} in use</p>
      </Section>
      <Section title="Recent errors">
        {!status.errors.available ? (
          <Unavailable />
        ) : status.errors.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No errors in 24 hours.
          </p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {status.errors.data.map((e) => (
              <li
                key={`${e.time}-${e.requestId}-${e.msg}`}
                className="font-mono text-xs"
              >
                {e.time} {e.level} {e.msg} {e.route} {e.requestId}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Voyage usage, 24 hours">
        {!status.voyage.available ? (
          <Unavailable />
        ) : status.voyage.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">No Voyage calls.</p>
        ) : (
          <ul className="text-sm">
            {status.voyage.data.map((v) => (
              <li key={v.outcome}>
                {v.outcome}: {Math.round(v.calls)} calls
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
