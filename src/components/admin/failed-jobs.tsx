"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { retryFailedJobAction } from "@/app/(site)/admin/actions";
import { Button } from "@/components/ui/button";
import type { FailedJob } from "@/server/services/system-status";

export function FailedJobs({ jobs }: { jobs: FailedJob[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function retry(job: FailedJob) {
    const result = await retryFailedJobAction(job.queue, job.id);
    setError(result.ok ? null : result.message);
    setNotice(result.ok ? "Job queued again." : null);
    if (result.ok) router.refresh();
  }

  if (jobs.length === 0) {
    return <p className="text-sm text-muted-foreground">No failed jobs.</p>;
  }
  return (
    <div className="flex flex-col gap-2">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="text-muted-foreground">
            <th className="py-1 font-medium">Queue</th>
            <th className="py-1 font-medium">Job</th>
            <th className="py-1 font-medium">Created</th>
            <th className="py-1 font-medium">Retries</th>
            <th className="py-1" />
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => (
            <tr key={job.id} className="border-t">
              <td className="py-1.5">{job.queue}</td>
              <td className="py-1.5 font-mono text-xs">{job.id}</td>
              <td className="py-1.5">{job.createdOn}</td>
              <td className="py-1.5">{job.retryCount}</td>
              <td className="py-1.5 text-right">
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={`Retry job ${job.id}`}
                  onClick={() => retry(job)}
                >
                  Retry
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="text-sm text-muted-foreground">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
