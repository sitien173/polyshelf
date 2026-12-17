import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  BETTER_AUTH_SECRET: z.string().min(1),
  BETTER_AUTH_URL: z.url(),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  ADMIN_EMAILS: z
    .string()
    .default("")
    .transform((value) =>
      value
        .split(",")
        .map((email) => email.trim())
        .filter(Boolean),
    ),
  S3_ENDPOINT: z.url(),
  S3_PUBLIC_ENDPOINT: z.url(),
  S3_REGION: z.string().min(1),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  S3_BUCKET: z.string().min(1),
  VOYAGE_API_KEY: z.string().min(1).optional(),
  LOKI_URL: z.url().optional(),
  PROMETHEUS_URL: z.url().optional(),
  IP_HASH_SALT: z.string().min(1),
  MAX_GLB_BYTES: z.coerce.number().int().positive().default(209715200),
  MAX_EXTRA_FILE_BYTES: z.coerce.number().int().positive().default(209715200),
  MAX_IMAGE_BYTES: z.coerce.number().int().positive().default(20971520),
  MAX_KIT_ZIP_BYTES: z.coerce.number().int().positive().default(2147483648),
  USER_STORAGE_CAP_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(5368709120),
  USER_DAILY_UPLOADS: z.coerce.number().int().positive().default(50),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  TEST_AUTH: z
    .string()
    .optional()
    .transform((value) => value === "1"),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

export function getEnv(): Env {
  cached ??= envSchema.parse(
    Object.fromEntries(
      Object.entries(process.env).filter(([, value]) => value !== ""),
    ),
  );
  return cached;
}
