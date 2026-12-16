import { apiKey } from "@better-auth/api-key";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { admin } from "better-auth/plugins";
import { getEnv } from "@/lib/env";
import { type Db, getDb } from "@/server/db/client";
import * as schema from "@/server/db/schema";

function isAdminEmail(email: string): boolean {
  const lower = email.toLowerCase();
  return getEnv().ADMIN_EMAILS.some((entry) => entry.toLowerCase() === lower);
}

export function createAuth(db: Db) {
  const env = getEnv();
  const instance = betterAuth({
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(db, { provider: "pg", schema }),
    // The design forbids raw IP storage. Without this, sessions store the client IP.
    advanced: { ipAddress: { disableIpTracking: true } },
    socialProviders: {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => ({
            data: {
              ...user,
              role: isAdminEmail(user.email) ? "admin" : "user",
            },
          }),
        },
      },
      session: {
        create: {
          before: async (session) => {
            const { internalAdapter } = await instance.$context;
            const found = await internalAdapter.findUserById(session.userId);
            if (
              found &&
              isAdminEmail(found.email) &&
              (found as { role?: string | null }).role !== "admin"
            ) {
              await internalAdapter.updateUser(found.id, { role: "admin" });
            }
          },
        },
      },
    },
    plugins: [
      admin({ defaultRole: "user" }),
      apiKey({
        defaultPrefix: "mlk_",
        rateLimit: { enabled: false },
        enableMetadata: false,
        permissions: { defaultPermissions: { models: ["read"] } },
      }),
      nextCookies(),
    ],
  });
  return instance;
}

export type Auth = ReturnType<typeof createAuth>;

let instance: Auth | undefined;

export function getAuth(): Auth {
  instance ??= createAuth(getDb());
  return instance;
}

/** Lazy handle so that importing this module does not read the environment. */
export const auth: Auth = new Proxy({} as Auth, {
  get: (_target, prop) => Reflect.get(getAuth(), prop),
  has: (_target, prop) => Reflect.has(getAuth(), prop),
});
