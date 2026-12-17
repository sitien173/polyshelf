import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { createLogger, errorSummary } from "@/server/observability/logger";
import {
  getRequestId,
  newRequestId,
  runWithRequestId,
} from "@/server/observability/request-context";
import { AppError } from "@/server/services/errors";

function capture() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, done) {
      lines.push(chunk.toString());
      done();
    },
  });
  return { lines, log: createLogger(stream) };
}

describe("logger redaction", () => {
  it("redacts auth, cookie, key, and note fields at the top level and nested", () => {
    const { lines, log } = capture();
    log.info(
      {
        authorization: "Bearer secret-top",
        cookie: "session=secret-cookie",
        req: { authorization: "Bearer secret-nested", cookie: "c=secret-c" },
        body: { apiKey: "secret-api", key: "secret-key" },
        model: { notes: "secret-notes", note: "secret-note" },
      },
      "request",
    );
    const line = lines.join("");
    expect(line).not.toContain("secret");
    expect(line).toContain("[Redacted]");
  });

  it("redacts the same fields on an error object", () => {
    const { lines, log } = capture();
    const err = Object.assign(new Error("boom"), {
      authorization: "Bearer secret-err",
      config: { cookie: "c=secret-deep" },
    });
    log.error({ err });
    const line = lines.join("");
    expect(line).toContain("boom");
    expect(line).not.toContain("secret-err");
    expect(line).not.toContain("secret-deep");
  });

  it("adds the request id of the current context to each line", () => {
    const { lines, log } = capture();
    runWithRequestId("req-123", () => log.info("hello"));
    expect(JSON.parse(lines[0]).requestId).toBe("req-123");
  });

  it("writes no request id outside a request", () => {
    const { lines, log } = capture();
    log.info("hello");
    expect(JSON.parse(lines[0]).requestId).toBeUndefined();
  });
});

describe("request context", () => {
  it("returns the id inside the callback only", () => {
    expect(getRequestId()).toBeUndefined();
    runWithRequestId("abc", () => expect(getRequestId()).toBe("abc"));
    expect(getRequestId()).toBeUndefined();
  });

  it("reuses a valid incoming X-Request-Id", () => {
    const id = newRequestId(new Headers({ "x-request-id": "client-id_1.2" }));
    expect(id).toBe("client-id_1.2");
  });

  it("makes a UUID when the header is missing or invalid", () => {
    const uuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    expect(newRequestId(new Headers())).toMatch(uuid);
    expect(newRequestId(new Headers({ "x-request-id": "bad id\n" }))).toMatch(
      uuid,
    );
    expect(
      newRequestId(new Headers({ "x-request-id": "a".repeat(200) })),
    ).toMatch(uuid);
  });
});

describe("redaction of other spellings", () => {
  it("redacts capitalized and snake case names and the x-api-key header", () => {
    const { lines, log } = capture();
    log.info(
      {
        Authorization: "Bearer secret-cap",
        Cookie: "s=secret-cookie",
        api_key: "secret-snake",
        headers: {
          "x-api-key": "secret-xkey",
          Authorization: "Bearer secret-nested-cap",
        },
        "x-api-key": "secret-top-xkey",
      },
      "request",
    );
    expect(lines.join("")).not.toContain("secret");
  });

  it("redacts a nested child binding", () => {
    const { lines, log } = capture();
    log
      .child({
        req: { Authorization: "Bearer secret-child", note: "secret-n" },
      })
      .info("hello");
    expect(lines.join("")).not.toContain("secret");
  });
});

describe("errorSummary", () => {
  const drizzleError = () =>
    Object.assign(
      new Error(
        'Failed query: insert into "model" ("notes") values ($1)\nparams: secret-note',
      ),
      {
        name: "DrizzleQueryError",
        query: 'insert into "model" ("notes") values ($1)',
        params: ["secret-note"],
        cause: Object.assign(new Error("value secret-note is too long"), {
          code: "22001",
        }),
      },
    );

  it("keeps the name and SQLSTATE of a Drizzle error and drops the note", () => {
    const summary = errorSummary(drizzleError());
    expect(summary).toEqual({ name: "DrizzleQueryError", code: "22001" });
    expect(JSON.stringify(summary)).not.toContain("secret-note");
  });

  it("writes no note when a log line carries the summary", () => {
    const { lines, log } = capture();
    log.error({ err: errorSummary(drizzleError()) }, "failed");
    expect(lines.join("")).not.toContain("secret-note");
    expect(lines.join("")).not.toContain("Failed query");
  });

  it("returns the message of an AppError and a ZodError only", () => {
    expect(errorSummary(new AppError("not_found", "No model."))).toEqual({
      name: "AppError",
      message: "No model.",
    });
    const zod = new ZodError([
      { code: "custom", path: ["title"], message: "Required" },
    ]);
    expect(errorSummary(zod).message).toContain("Required");
  });

  it("returns no message for an unknown error and no stack", () => {
    const summary = errorSummary(new Error("secret-unknown"));
    expect(summary).toEqual({ name: "Error" });
    expect(errorSummary("a string")).toEqual({ name: "unknown" });
    expect(errorSummary(null)).toEqual({ name: "unknown" });
  });

  it("takes the SQLSTATE from the error itself", () => {
    const err = Object.assign(new Error("x"), { code: "23505" });
    expect(errorSummary(err).code).toBe("23505");
  });

  it("ignores a code that is not a SQLSTATE", () => {
    const err = Object.assign(new Error("x"), { code: "ECONNREFUSED" });
    expect(errorSummary(err).code).toBeUndefined();
  });
});
