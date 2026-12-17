import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { and, eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import * as completeRoute from "@/app/api/v1/requests/[id]/images/[imageId]/complete/route";
import * as imagesRoute from "@/app/api/v1/requests/[id]/images/route";
import * as oneRequest from "@/app/api/v1/requests/[id]/route";
import * as requests from "@/app/api/v1/requests/route";
import { requestView } from "@/server/api/openapi";
import { modelRequest, requestMedia } from "@/server/db/schema";
import type { Enqueue } from "@/server/queue/boss";
import { AppError } from "@/server/services/errors";
import {
  completeRequestUpload,
  createRequestUpload,
  createRequestWithImages,
  updateRequest,
} from "@/server/services/files";
import {
  claimRequest,
  createRequest,
  getRequest,
} from "@/server/services/requests";
import type { Actor } from "@/server/services/types";
import type { Storage } from "@/server/storage/s3";
import { cleanupStaging } from "@/worker/jobs/cleanup";
import { validateUpload } from "@/worker/jobs/validate-upload";
import {
  bindAuthToTestDb,
  createTestApiKey,
  createTestUser,
} from "./helpers/auth";
import { setupTestDb } from "./helpers/db";
import { call } from "./helpers/http";
import { createTestStorage, putToUrl } from "./helpers/storage";

const enqueue = vi.hoisted(() =>
  vi.fn(async (_name: string, _payload: unknown) => undefined),
);
vi.mock("@/server/queue/boss", () => ({ enqueue }));

const ctx = setupTestDb();
bindAuthToTestDb(ctx);
const storage = createTestStorage();

const png = () =>
  readFileSync(new URL("../fixtures/reference.png", import.meta.url));

function actorOf(userId: string, role: "user" | "admin" = "user"): Actor {
  return {
    userId,
    role,
    apiKeyId: null,
    permission: "read+write",
    channel: "web",
  };
}

async function newActor(role: "user" | "admin" = "user") {
  const u = await createTestUser(ctx.db, { role });
  return actorOf(u.id, role);
}

async function code(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
  return null;
}

const file = (name = "ref.png") => ({
  filename: name,
  sizeBytes: png().length,
  contentType: "image/png",
});

async function rows(requestId: string) {
  return ctx.db
    .select()
    .from(requestMedia)
    .where(eq(requestMedia.requestId, requestId));
}

describe("request image uploads in the service", () => {
  it("accepts 5 images and rejects the sixth before it issues a URL", async () => {
    const requester = await newActor();
    const req = await createRequest(ctx.db, requester, {
      title: "Five",
      prompt: "p",
    });
    for (let i = 0; i < 5; i++) {
      const up = await createRequestUpload(
        ctx.db,
        storage,
        requester,
        req.id,
        file(`r${i}.png`),
      );
      expect(up.url).toContain("staging/");
    }
    expect(
      await code(
        createRequestUpload(ctx.db, storage, requester, req.id, file()),
      ),
    ).toBe("invalid_input");
    expect(await rows(req.id)).toHaveLength(5);
  });

  it("holds the cap of 5 under concurrent calls", async () => {
    const requester = await newActor();
    const req = await createRequest(ctx.db, requester, {
      title: "Race",
      prompt: "p",
    });
    const results = await Promise.all(
      Array.from({ length: 9 }, (_, i) =>
        code(
          createRequestUpload(
            ctx.db,
            storage,
            requester,
            req.id,
            file(`r${i}.png`),
          ),
        ),
      ),
    );
    expect(results.filter((r) => r === null)).toHaveLength(5);
    expect(results.filter((r) => r === "invalid_input")).toHaveLength(4);
    expect(await rows(req.id)).toHaveLength(5);
  });

  it("does not count rejected images toward the cap", async () => {
    const requester = await newActor();
    const req = await createRequest(ctx.db, requester, {
      title: "Rejected",
      prompt: "p",
    });
    for (let i = 0; i < 5; i++) {
      await createRequestUpload(ctx.db, storage, requester, req.id, file());
    }
    await ctx.db
      .update(requestMedia)
      .set({ status: "rejected" })
      .where(eq(requestMedia.requestId, req.id));
    const up = await createRequestUpload(
      ctx.db,
      storage,
      requester,
      req.id,
      file(),
    );
    expect(up.uploadId).toBeTruthy();
  });

  it("allows only the requester, and only while the request is open", async () => {
    const requester = await newActor();
    const other = await newActor();
    const admin = await newActor("admin");
    const req = await createRequest(ctx.db, requester, {
      title: "Perm",
      prompt: "p",
    });
    for (const actor of [other, admin]) {
      expect(
        await code(createRequestUpload(ctx.db, storage, actor, req.id, file())),
      ).toBe("forbidden");
    }
    await claimRequest(ctx.db, other, req.id);
    expect(
      await code(
        createRequestUpload(ctx.db, storage, requester, req.id, file()),
      ),
    ).toBe("conflict");
    expect(await rows(req.id)).toHaveLength(0);
  });

  it("rejects a bad extension, a bad content type, and an oversized file", async () => {
    const requester = await newActor();
    const req = await createRequest(ctx.db, requester, {
      title: "Bad",
      prompt: "p",
    });
    expect(
      await code(
        createRequestUpload(ctx.db, storage, requester, req.id, {
          ...file("x.svg"),
        }),
      ),
    ).toBe("invalid_input");
    expect(
      await code(
        createRequestUpload(ctx.db, storage, requester, req.id, {
          ...file(),
          contentType: "image/svg+xml",
        }),
      ),
    ).toBe("invalid_input");
    expect(
      await code(
        createRequestUpload(ctx.db, storage, requester, req.id, {
          ...file(),
          sizeBytes: 10 * 1024 * 1024 * 1024,
        }),
      ),
    ).toBe("payload_too_large");
    expect(await rows(req.id)).toHaveLength(0);
  });
});

describe("request image validation", () => {
  async function uploaded(requester: Actor, requestId: string, body: Buffer) {
    const up = await createRequestUpload(
      ctx.db,
      storage,
      requester,
      requestId,
      {
        filename: "ref.png",
        sizeBytes: body.length,
        contentType: "image/png",
      },
    );
    expect(
      (await putToUrl(up.url, body, { "Content-Type": "image/png" })).ok,
    ).toBe(true);
    const calls: unknown[] = [];
    const queue: Enqueue = async (name, payload) => {
      calls.push([name, payload]);
    };
    await completeRequestUpload(
      ctx.db,
      requester,
      requestId,
      up.uploadId,
      queue,
    );
    return { up, calls };
  }

  it("enqueues validate-upload and makes a valid image ready with a view URL", async () => {
    const requester = await newActor();
    const req = await createRequest(ctx.db, requester, {
      title: "Valid",
      prompt: "p",
    });
    const { up, calls } = await uploaded(requester, req.id, png());
    expect(calls).toEqual([
      [
        "validate-upload",
        { requestId: req.id, uploadId: up.uploadId, target: "request_media" },
      ],
    ]);
    await validateUpload(
      { db: ctx.db, storage, enqueue },
      { requestId: req.id, uploadId: up.uploadId, target: "request_media" },
    );
    const [row] = await rows(req.id);
    expect(row.status).toBe("ready");
    expect(row.width).toBeGreaterThan(0);
    const view = await requestView(
      await getRequest(ctx.db, req.id),
      null,
      storage,
      ctx.db,
    );
    expect(view.images).toHaveLength(1);
    expect(view.images[0].id).toBe(up.uploadId);
    const fetched = await fetch(view.images[0].url);
    expect(fetched.ok).toBe(true);
  });

  it("rejects a non-image file and sets the row to rejected", async () => {
    const requester = await newActor();
    const req = await createRequest(ctx.db, requester, {
      title: "Junk",
      prompt: "p",
    });
    const { up } = await uploaded(
      requester,
      req.id,
      Buffer.from("not an image"),
    );
    await validateUpload(
      { db: ctx.db, storage, enqueue },
      { requestId: req.id, uploadId: up.uploadId, target: "request_media" },
    );
    const [row] = await rows(req.id);
    expect(row.status).toBe("rejected");
    const view = await requestView(
      await getRequest(ctx.db, req.id),
      null,
      storage,
      ctx.db,
    );
    expect(view.images).toEqual([]);
  });

  it("refuses to complete another user's upload or a repeated complete", async () => {
    const requester = await newActor();
    const other = await newActor();
    const req = await createRequest(ctx.db, requester, {
      title: "Complete",
      prompt: "p",
    });
    const up = await createRequestUpload(
      ctx.db,
      storage,
      requester,
      req.id,
      file(),
    );
    expect(
      await code(
        completeRequestUpload(ctx.db, other, req.id, up.uploadId, enqueue),
      ),
    ).toBe("forbidden");
    await putToUrl(up.url, png(), { "Content-Type": "image/png" });
    await completeRequestUpload(
      ctx.db,
      requester,
      req.id,
      up.uploadId,
      enqueue,
    );
    // A second complete for the same row is not allowed after validation.
    await validateUpload(
      { db: ctx.db, storage, enqueue },
      { requestId: req.id, uploadId: up.uploadId, target: "request_media" },
    );
    expect(
      await code(
        completeRequestUpload(ctx.db, requester, req.id, up.uploadId, enqueue),
      ),
    ).toBe("conflict");
    expect(
      await code(
        completeRequestUpload(ctx.db, requester, req.id, "not-a-uuid", enqueue),
      ),
    ).toBe("not_found");
  });
});

describe("request images over REST", () => {
  it("rejects a sixth image on create before any row or URL exists", async () => {
    const user = await createTestUser(ctx.db);
    const key = (await createTestApiKey(user.id, "read+write")).key;
    const six = Array.from({ length: 6 }, (_, i) => file(`r${i}.png`));
    const res = await call(
      requests.POST,
      "/x",
      {},
      {
        method: "POST",
        body: { title: "Six", prompt: "p", images: six },
        key,
      },
    );
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_input");
    const mine = await ctx.db
      .select()
      .from(modelRequest)
      .where(eq(modelRequest.requesterId, user.id));
    expect(mine).toHaveLength(0);
  });

  it("creates a request with images and returns upload URLs", async () => {
    const user = await createTestUser(ctx.db);
    const key = (await createTestApiKey(user.id, "read+write")).key;
    const res = await call(
      requests.POST,
      "/x",
      {},
      {
        method: "POST",
        body: { title: "Two", prompt: "p", images: [file(), file("b.png")] },
        key,
      },
    );
    expect(res.status).toBe(201);
    expect(res.body.uploads).toHaveLength(2);
    expect(res.body.uploads[0]).toEqual({
      uploadId: expect.any(String),
      url: expect.any(String),
      expiresAt: expect.any(String),
    });
    expect(await rows(res.body.id)).toHaveLength(2);
  });

  it("adds an image with POST /images and finishes it with /complete", async () => {
    const user = await createTestUser(ctx.db);
    const key = (await createTestApiKey(user.id, "read+write")).key;
    const readKey = (await createTestApiKey(user.id, "read")).key;
    const made = await call(
      requests.POST,
      "/x",
      {},
      { method: "POST", body: { title: "One", prompt: "p" }, key },
    );
    const id = made.body.id as string;
    expect(
      (
        await call(
          imagesRoute.POST,
          "/x",
          { id },
          { method: "POST", body: file(), key: readKey },
        )
      ).status,
    ).toBe(403);
    const added = await call(
      imagesRoute.POST,
      "/x",
      { id },
      { method: "POST", body: file(), key },
    );
    expect(added.status).toBe(201);
    await putToUrl(added.body.url, png(), { "Content-Type": "image/png" });
    const done = await call(
      completeRoute.POST,
      "/x",
      { id, imageId: added.body.uploadId },
      { method: "POST", key },
    );
    expect(done.status).toBe(200);
    expect(done.body.status).toBe("pending");
  });

  it("rejects update images past the cap and issues no URL", async () => {
    const user = await createTestUser(ctx.db);
    const key = (await createTestApiKey(user.id, "read+write")).key;
    const made = await call(
      requests.POST,
      "/x",
      {},
      {
        method: "POST",
        body: {
          title: "Cap",
          prompt: "p",
          images: Array.from({ length: 4 }, () => file()),
        },
        key,
      },
    );
    const id = made.body.id as string;
    const res = await call(
      oneRequest.PATCH,
      "/x",
      { id },
      {
        method: "PATCH",
        body: { title: "Changed", images: [file(), file()] },
        key,
      },
    );
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_input");
    expect(await rows(id)).toHaveLength(4);
    expect((await getRequest(ctx.db, id)).title).toBe("Cap");
    const ok = await call(
      oneRequest.PATCH,
      "/x",
      { id },
      { method: "PATCH", body: { images: [file()] }, key },
    );
    expect(ok.status).toBe(200);
    expect(ok.body.uploads).toHaveLength(1);
    expect(
      await ctx.db
        .select()
        .from(requestMedia)
        .where(
          and(
            eq(requestMedia.requestId, id),
            eq(requestMedia.status, "pending"),
          ),
        ),
    ).toHaveLength(5);
  });
});

const readOnly = (actor: Actor): Actor => ({ ...actor, permission: "read" });

/** A storage whose presign step fails, to prove that no reservation commits without a URL. */
const failingStorage: Storage = {
  ...storage,
  presignPut: async () => {
    throw new Error("presign failed");
  },
};

describe("request images need write permission", () => {
  it("refuses reservation and completion for a read key of the requester", async () => {
    const requester = await newActor();
    const req = await createRequest(ctx.db, requester, {
      title: "Perm",
      prompt: "p",
    });
    const up = await createRequestUpload(
      ctx.db,
      storage,
      requester,
      req.id,
      file(),
    );
    const reader = readOnly(requester);
    const calls: unknown[] = [];
    const queue: Enqueue = async (name) => {
      calls.push(name);
    };
    expect(
      await code(
        completeRequestUpload(ctx.db, reader, req.id, up.uploadId, queue),
      ),
    ).toBe("forbidden");
    expect(calls).toEqual([]);
    expect(
      await code(createRequestUpload(ctx.db, storage, reader, req.id, file())),
    ).toBe("forbidden");
    expect(
      await code(
        updateRequest(ctx.db, storage, reader, req.id, { images: [file()] }),
      ),
    ).toBe("forbidden");
    expect(
      await code(
        createRequestWithImages(ctx.db, storage, reader, {
          title: "Nope",
          prompt: "p",
          images: [file()],
        }),
      ),
    ).toBe("forbidden");
    expect(await rows(req.id)).toHaveLength(1);
  });
});

describe("request image locks", () => {
  it("finishes a text-and-image PATCH and an image POST at the same time", async () => {
    const requester = await newActor();
    for (let round = 0; round < 10; round++) {
      const req = await createRequest(ctx.db, requester, {
        title: "Locks",
        prompt: "p",
      });
      const results = await Promise.all([
        code(
          updateRequest(ctx.db, storage, requester, req.id, {
            title: `Locks ${round}`,
            images: [file(`p${round}.png`)],
          }),
        ),
        code(
          createRequestUpload(
            ctx.db,
            storage,
            requester,
            req.id,
            file(`q${round}.png`),
          ),
        ),
      ]);
      // A deadlock is a pg error, not an AppError, so code() would rethrow it.
      expect(results).toEqual([null, null]);
      expect(await rows(req.id)).toHaveLength(2);
    }
  });
});

describe("request image steps commit together", () => {
  it("leaves no request when the presign step fails on create", async () => {
    const requester = await newActor();
    await expect(
      createRequestWithImages(ctx.db, failingStorage, requester, {
        title: "Atomic create",
        prompt: "p",
        images: [file()],
      }),
    ).rejects.toThrow("presign failed");
    const left = await ctx.db
      .select()
      .from(modelRequest)
      .where(eq(modelRequest.title, "Atomic create"));
    expect(left).toHaveLength(0);
  });

  it("keeps the text and adds no row when the presign step fails on update", async () => {
    const requester = await newActor();
    const req = await createRequest(ctx.db, requester, {
      title: "Before",
      prompt: "p",
    });
    await expect(
      updateRequest(ctx.db, failingStorage, requester, req.id, {
        title: "After",
        images: [file()],
      }),
    ).rejects.toThrow("presign failed");
    expect((await getRequest(ctx.db, req.id)).title).toBe("Before");
    expect(await rows(req.id)).toHaveLength(0);
  });

  it("adds no row when the presign step fails on a single image", async () => {
    const requester = await newActor();
    const req = await createRequest(ctx.db, requester, {
      title: "Single",
      prompt: "p",
    });
    await expect(
      createRequestUpload(ctx.db, failingStorage, requester, req.id, file()),
    ).rejects.toThrow("presign failed");
    expect(await rows(req.id)).toHaveLength(0);
  });
});

describe("expired request image reservations", () => {
  const DAY = 24 * 3600 * 1000;
  const never: Enqueue = async () => {
    throw new Error("must not enqueue");
  };

  /** Inserts a pending reservation with the given creation and completion times. */
  async function reserve(
    requestId: string,
    createdAt: Date,
    completedAt: Date | null = null,
  ) {
    const id = randomUUID();
    const key = `staging/requests/${requestId}/${id}/ref.png`;
    await ctx.db.insert(requestMedia).values({
      id,
      requestId,
      storageKey: key,
      sizeBytes: 3,
      status: "pending",
      createdAt,
      completedAt,
    });
    return { id, key };
  }

  async function newRequest(title: string) {
    const requester = await newActor();
    const req = await createRequest(ctx.db, requester, { title, prompt: "p" });
    return { requester, req };
  }

  it("deletes old unclaimed rows and their objects, and keeps new ones", async () => {
    const { req } = await newRequest("Expire");
    const old = await reserve(req.id, new Date(Date.now() - 2 * DAY));
    const fresh = await reserve(req.id, new Date(Date.now() - 1000));
    await storage.put(old.key, Buffer.from("old"), "image/png");
    await cleanupStaging({ db: ctx.db, storage });
    expect((await rows(req.id)).map((r) => r.id)).toEqual([fresh.id]);
    expect(await storage.head(old.key)).toBeNull();
  });

  it("releases a claimed row whose claim is older than 24 hours", async () => {
    const { req } = await newRequest("Stale claim");
    const stale = await reserve(
      req.id,
      new Date(Date.now() - 3 * DAY),
      new Date(Date.now() - 2 * DAY),
    );
    await cleanupStaging({ db: ctx.db, storage });
    expect(await rows(req.id)).toHaveLength(0);
    expect(await storage.head(stale.key)).toBeNull();
  });

  it("keeps an old staged object of a claimed reservation in the generic sweep", async () => {
    const { req } = await newRequest("Claimed sweep");
    const now = new Date(Date.now() + DAY + 5000);
    // The object is older than the cutoff. The claim is newer than the cutoff.
    const claimed = await reserve(
      req.id,
      new Date(Date.now() - 1000),
      new Date(now.getTime() - 3600 * 1000),
    );
    await storage.put(claimed.key, Buffer.from("png"), "image/png");
    await cleanupStaging({ db: ctx.db, storage }, now);
    expect(await rows(req.id)).toHaveLength(1);
    expect(await storage.head(claimed.key)).toEqual({ size: 3 });
    await storage.remove(claimed.key);
  });

  it("refuses completion after expiry and enqueues nothing", async () => {
    const { requester, req } = await newRequest("Late complete");
    const old = await reserve(req.id, new Date(Date.now() - 2 * DAY));
    await cleanupStaging({ db: ctx.db, storage });
    expect(
      await code(
        completeRequestUpload(ctx.db, requester, req.id, old.id, never),
      ),
    ).toBe("not_found");
  });

  it("makes expiry skip a row that completion claimed first", async () => {
    const { requester, req } = await newRequest("Claim first");
    const up = await createRequestUpload(
      ctx.db,
      storage,
      requester,
      req.id,
      file(),
    );
    await completeRequestUpload(
      ctx.db,
      requester,
      req.id,
      up.uploadId,
      enqueue,
    );
    await ctx.db
      .update(requestMedia)
      .set({ createdAt: new Date(Date.now() - 2 * DAY) })
      .where(eq(requestMedia.id, up.uploadId));
    await cleanupStaging({ db: ctx.db, storage });
    const [row] = await rows(req.id);
    expect(row.id).toBe(up.uploadId);
    expect(row.completedAt).not.toBeNull();
    // A claimed pending row may be completed again. The claim renews.
    const calls: unknown[] = [];
    await completeRequestUpload(
      ctx.db,
      requester,
      req.id,
      up.uploadId,
      async (name) => {
        calls.push(name);
      },
    );
    expect(calls).toEqual(["validate-upload"]);
  });
});

describe("request image claim flow", () => {
  async function staged(title: string) {
    const requester = await newActor();
    const req = await createRequest(ctx.db, requester, { title, prompt: "p" });
    const up = await createRequestUpload(
      ctx.db,
      storage,
      requester,
      req.id,
      file(),
    );
    expect(
      (await putToUrl(up.url, png(), { "Content-Type": "image/png" })).ok,
    ).toBe(true);
    return { requester, req, up };
  }

  it("lets a retry complete after enqueue failed, with no claim release", async () => {
    const { requester, req, up } = await staged("Retry");
    const failing: Enqueue = async () => {
      throw new Error("queue down");
    };
    await expect(
      completeRequestUpload(ctx.db, requester, req.id, up.uploadId, failing),
    ).rejects.toThrow("queue down");
    // The claim stays, as it does when the release also fails.
    expect((await rows(req.id))[0].completedAt).not.toBeNull();
    const calls: unknown[] = [];
    await completeRequestUpload(
      ctx.db,
      requester,
      req.id,
      up.uploadId,
      async (name) => {
        calls.push(name);
      },
    );
    expect(calls).toEqual(["validate-upload"]);
  });

  it("keeps conflict for a row that is no longer pending", async () => {
    const { requester, req, up } = await staged("Done");
    await ctx.db
      .update(requestMedia)
      .set({ status: "rejected" })
      .where(eq(requestMedia.id, up.uploadId));
    expect(
      await code(
        completeRequestUpload(ctx.db, requester, req.id, up.uploadId, enqueue),
      ),
    ).toBe("conflict");
  });

  it("keeps the object that the ready row references when the UPDATE lost its reply", async () => {
    const { requester, req, up } = await staged("Lost reply");
    await completeRequestUpload(
      ctx.db,
      requester,
      req.id,
      up.uploadId,
      async () => {},
    );
    let written = "";
    // The promotion commits before the attempt updates, as if its reply was lost.
    const lost: Storage = {
      ...storage,
      put: async (key, body, type) => {
        await storage.put(key, body, type);
        written = key;
        await ctx.db
          .update(requestMedia)
          .set({ storageKey: key, status: "ready" })
          .where(eq(requestMedia.id, up.uploadId));
      },
    };
    await validateUpload(
      { db: ctx.db, storage: lost, enqueue },
      { requestId: req.id, uploadId: up.uploadId, target: "request_media" },
    );
    expect((await rows(req.id))[0].storageKey).toBe(written);
    expect(await storage.head(written)).not.toBeNull();
  });

  it("renews an old claim when validation starts, and cleanup then keeps the row", async () => {
    const { requester, req, up } = await staged("Lease");
    await completeRequestUpload(
      ctx.db,
      requester,
      req.id,
      up.uploadId,
      async () => {},
    );
    const DAY = 24 * 3600 * 1000;
    await ctx.db
      .update(requestMedia)
      .set({
        createdAt: new Date(Date.now() - 3 * DAY),
        completedAt: new Date(Date.now() - 2 * DAY),
      })
      .where(eq(requestMedia.id, up.uploadId));
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let reading: () => void = () => {};
    const started = new Promise<void>((resolve) => {
      reading = resolve;
    });
    const slow: Storage = {
      ...storage,
      getBuffer: async (key, max) => {
        reading();
        await gate;
        return storage.getBuffer(key, max);
      },
    };
    const run = validateUpload(
      { db: ctx.db, storage: slow, enqueue },
      { requestId: req.id, uploadId: up.uploadId, target: "request_media" },
    );
    await started;
    const [claimed] = await rows(req.id);
    expect(Date.now() - (claimed.completedAt as Date).getTime()).toBeLessThan(
      60_000,
    );
    await cleanupStaging({ db: ctx.db, storage });
    expect(await rows(req.id)).toHaveLength(1);
    release();
    await run;
    expect((await rows(req.id))[0].status).toBe("ready");
  });

  it("stops without error when the row is gone or not claimed", async () => {
    const { req, up } = await staged("Unclaimed");
    await validateUpload(
      { db: ctx.db, storage, enqueue },
      { requestId: req.id, uploadId: up.uploadId, target: "request_media" },
    );
    expect((await rows(req.id))[0].status).toBe("pending");
  });

  it("keeps the object of the winner when two attempts run for one upload", async () => {
    const { requester, req, up } = await staged("Duplicate");
    await completeRequestUpload(
      ctx.db,
      requester,
      req.id,
      up.uploadId,
      async () => {},
    );
    // Both attempts write their object before either one updates the row.
    let waiting = 0;
    let open: () => void = () => {};
    const both = new Promise<void>((resolve) => {
      open = resolve;
    });
    const gated: Storage = {
      ...storage,
      put: async (key, body, type) => {
        await storage.put(key, body, type);
        if (!key.startsWith("request-media/")) return;
        waiting += 1;
        if (waiting === 2) open();
        await both;
      },
    };
    const payload = {
      requestId: req.id,
      uploadId: up.uploadId,
      target: "request_media" as const,
    };
    await Promise.all([
      validateUpload({ db: ctx.db, storage: gated, enqueue }, payload),
      validateUpload({ db: ctx.db, storage: gated, enqueue }, payload),
    ]);
    expect(waiting).toBe(2);
    const [row] = await rows(req.id);
    expect(row.status).toBe("ready");
    expect(await storage.head(row.storageKey)).not.toBeNull();
    const keys = await storage.listOlderThan(
      `request-media/${req.id}/`,
      new Date(Date.now() + 3600_000),
    );
    expect(keys).toEqual([row.storageKey]);
  });
});
