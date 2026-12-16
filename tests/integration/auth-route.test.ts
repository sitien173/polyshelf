import { describe, expect, it } from "vitest";
import { GET, POST } from "@/app/api/auth/[...all]/route";
import { bindAuthToTestDb } from "./helpers/auth";
import { setupTestDb } from "./helpers/db";

const ctx = setupTestDb();
bindAuthToTestDb(ctx);

describe("/api/auth route handler", () => {
  it("answers GET /api/auth/get-session without a server error", async () => {
    const res = await GET(
      new Request("http://localhost:3100/api/auth/get-session"),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toBeNull();
  });

  it("answers POST /api/auth/sign-out without a server error", async () => {
    const res = await POST(
      new Request("http://localhost:3100/api/auth/sign-out", {
        method: "POST",
        headers: {
          origin: "http://localhost:3100",
          "content-type": "application/json",
        },
        body: "{}",
      }),
    );
    expect(res.status).toBeLessThan(500);
  });

  it("blocks the api-key plugin endpoints that bypass the key name rule", async () => {
    for (const path of ["create", "update", "delete", "list", "get"]) {
      for (const handler of [GET, POST]) {
        const res = await handler(
          new Request(`http://localhost:3100/api/auth/api-key/${path}`, {
            method: handler === GET ? "GET" : "POST",
            headers: {
              origin: "http://localhost:3100",
              "content-type": "application/json",
            },
            body: handler === GET ? undefined : "{}",
          }),
        );
        expect(res.status).toBe(404);
      }
    }
  });
});
