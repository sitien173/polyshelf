import { makeSignature } from "better-auth/crypto";
import { z } from "zod";
import { getAuth } from "@/server/auth/auth";

const bodySchema = z.object({
  email: z.email(),
  name: z.string().min(1),
  role: z.enum(["user", "admin"]).default("user"),
});

function isLocalHost(url: string | undefined): boolean {
  try {
    const host = new URL(url ?? "").hostname;
    return host === "localhost" || host === "127.0.0.1";
  } catch {
    return false;
  }
}

/** Test-only login. Active only when TEST_AUTH=1 and the BETTER_AUTH_URL host is localhost or 127.0.0.1. */
export async function POST(request: Request): Promise<Response> {
  if (
    process.env.TEST_AUTH !== "1" ||
    !isLocalHost(process.env.BETTER_AUTH_URL)
  ) {
    return new Response(null, { status: 404 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "invalid_input" }, { status: 400 });
  }
  const { email, name, role } = parsed.data;
  const ctx = await getAuth().$context;
  const found = await ctx.internalAdapter.findUserByEmail(email);
  const base =
    found?.user ??
    (await ctx.internalAdapter.createUser(
      { email, name, emailVerified: true },
      { method: "email-password" },
    ));
  if (role === "admin") {
    await ctx.internalAdapter.updateUser(base.id, { role: "admin" });
  }
  const session = await ctx.internalAdapter.createSession(base.id);
  const current = await ctx.internalAdapter.findUserById(base.id);
  const cookie = ctx.authCookies.sessionToken;
  const signature = await makeSignature(session.token, ctx.secret);
  const response = Response.json({
    userId: base.id,
    role: (current as { role?: string | null } | null)?.role ?? "user",
  });
  response.headers.append(
    "set-cookie",
    `${cookie.name}=${encodeURIComponent(`${session.token}.${signature}`)}; Path=${cookie.attributes.path ?? "/"}; HttpOnly; SameSite=Lax`,
  );
  return response;
}
