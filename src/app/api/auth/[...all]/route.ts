import { getAuth } from "@/server/auth/auth";

// The api-key plugin endpoints skip the key name rule of the service. Keys are
// managed only through the dashboard actions, so the route hides these paths.
const API_KEY_PATH = /^\/api\/auth\/api-key(\/|$)/;

function handle(request: Request): Response | Promise<Response> {
  if (API_KEY_PATH.test(new URL(request.url).pathname)) {
    return new Response(null, { status: 404 });
  }
  return getAuth().handler(request);
}

export const GET = handle;
export const POST = handle;
