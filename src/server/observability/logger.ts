import pino, { type DestinationStream, type Logger } from "pino";
import { ZodError } from "zod";
import { AppError } from "@/server/services/errors";
import { getRequestId } from "./request-context";

const LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"];

function level(): string {
  const value = process.env.LOG_LEVEL;
  return value && LEVELS.includes(value) ? value : "info";
}

// Redaction is case-sensitive, so each spelling that a header or a client may use has its own entry.
const SENSITIVE = [
  "authorization",
  "Authorization",
  "cookie",
  "Cookie",
  "apiKey",
  "api_key",
  "x-api-key",
  "key",
  "notes",
  "note",
] as const;

/** A name with a hyphen needs the bracket form in a pino path. */
const segment = (name: string) =>
  /^\w+$/.test(name) ? `.${name}` : `["${name}"]`;

// One star covers one level. Three levels reach headers inside a request or an error cause.
const REDACT = SENSITIVE.flatMap((name) => [
  segment(name).replace(/^\./, ""),
  `*${segment(name)}`,
  `*.*${segment(name)}`,
  `*.*.*${segment(name)}`,
]);

// Writing through process.stdout lets a test capture the lines.
const stdout: DestinationStream = {
  write: (line) => {
    process.stdout.write(line);
  },
};

export function createLogger(destination: DestinationStream = stdout): Logger {
  return pino(
    {
      level: level(),
      redact: { paths: REDACT, censor: "[Redacted]" },
      mixin() {
        const requestId = getRequestId();
        return requestId ? { requestId } : {};
      },
    },
    destination,
  );
}

export const logger: Logger = createLogger();

export function childLogger(bindings: Record<string, string>): Logger {
  return logger.child(bindings);
}

const SQLSTATE = /^[0-9A-Z]{5}$/;

function sqlState(err: unknown): string | undefined {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" && SQLSTATE.test(code) ? code : undefined;
}

/**
 * The only form of an error that a log call may pass. A Drizzle error message
 * holds the query and its bound params, and the params can hold a note. So the
 * summary has the name and the SQLSTATE, and a message only for the error
 * types that the app writes itself. It never has a stack, a cause, or params.
 */
export function errorSummary(err: unknown): {
  name: string;
  code?: string;
  message?: string;
} {
  // A ZodError that code builds with `new` is not an Error instance in Zod 4.
  if (!(err instanceof Error || err instanceof ZodError)) {
    return { name: "unknown" };
  }
  const code = sqlState(err) ?? sqlState((err as Error).cause);
  return {
    name: err.name,
    ...(code ? { code } : {}),
    ...(err instanceof AppError || err instanceof ZodError
      ? { message: err.message }
      : {}),
  };
}
