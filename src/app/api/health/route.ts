// The container healthcheck calls this route. It checks no dependency, so a slow database does not restart the app.
export const dynamic = "force-dynamic";

export function GET(): Response {
  return Response.json({ status: "ok" });
}
