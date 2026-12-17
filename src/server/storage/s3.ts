import { Readable } from "node:stream";
import {
  CopyObjectCommand,
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  type GetObjectCommandOutput,
  HeadBucketCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getEnv } from "@/lib/env";

export interface Storage {
  presignPut(
    key: string,
    contentType: string,
    expiresIn: number,
  ): Promise<string>;
  presignGet(
    key: string,
    downloadName: string,
    expiresIn: number,
  ): Promise<string>;
  head(key: string): Promise<{ size: number } | null>;
  /**
   * Reads at most `maxBytes` bytes with a Range request. It throws
   * `ObjectTooLargeError` when the object is longer, even if the object grew
   * after `head`.
   */
  getBuffer(key: string, maxBytes?: number): Promise<Buffer>;
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  /** Streams an object without loading it into memory. The caller must read or destroy the stream. */
  getStream(key: string): Promise<Readable>;
  /** Uploads a stream with a multipart upload and pulls the source as fast as the upload runs. */
  putStream(key: string, body: Readable, contentType: string): Promise<void>;
  move(from: string, to: string): Promise<void>;
  remove(key: string): Promise<void>;
  listOlderThan(prefix: string, olderThan: Date): Promise<string[]>;
  /** Throws when the bucket is not reachable. The readiness check calls it. */
  ping(): Promise<void>;
}

export type StorageConfig = {
  endpoint: string;
  publicEndpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
};

const STREAM_PART_BYTES = 8 * 1024 * 1024;

export class ObjectTooLargeError extends Error {
  constructor(key: string, maxBytes: number) {
    super(`The object ${key} is larger than ${maxBytes} bytes`);
  }
}

function isNotFound(error: unknown): boolean {
  const e = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return (
    e?.name === "NotFound" ||
    e?.name === "NoSuchKey" ||
    e?.$metadata?.httpStatusCode === 404
  );
}

/** Keeps the header value free of quotes, control characters, and path separators. */
function headerFilename(name: string): string {
  return name.replace(/[^\w.\- ]+/g, "_").slice(0, 200) || "download";
}

export function createStorage(cfg: StorageConfig): Storage {
  const credentials = {
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
  };
  const client = new S3Client({
    endpoint: cfg.endpoint,
    region: cfg.region,
    credentials,
    forcePathStyle: true,
    // The default adds a CRC32 of the empty body to a presigned PUT, and the server rejects the real body.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  const publicClient = new S3Client({
    endpoint: cfg.publicEndpoint,
    region: cfg.region,
    credentials,
    forcePathStyle: true,
    // The default adds a CRC32 of the empty body to a presigned PUT, and the server rejects the real body.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  const Bucket = cfg.bucket;

  let bucketReady: Promise<void> | undefined;
  function ensureBucket(): Promise<void> {
    bucketReady ??= (async () => {
      try {
        await client.send(new HeadBucketCommand({ Bucket }));
      } catch (error) {
        if (!isNotFound(error)) throw error;
        await client.send(new CreateBucketCommand({ Bucket }));
      }
    })().catch((error) => {
      bucketReady = undefined;
      throw error;
    });
    return bucketReady;
  }

  return {
    async ping() {
      await client.send(new HeadBucketCommand({ Bucket }));
    },
    async presignPut(key, contentType, expiresIn) {
      await ensureBucket();
      return getSignedUrl(
        publicClient,
        new PutObjectCommand({ Bucket, Key: key, ContentType: contentType }),
        { expiresIn },
      );
    },
    async presignGet(key, downloadName, expiresIn) {
      await ensureBucket();
      const filename = headerFilename(downloadName);
      return getSignedUrl(
        publicClient,
        new GetObjectCommand({
          Bucket,
          Key: key,
          ResponseContentDisposition: `attachment; filename="${filename}"`,
        }),
        { expiresIn },
      );
    },
    async head(key) {
      await ensureBucket();
      try {
        const out = await client.send(
          new HeadObjectCommand({ Bucket, Key: key }),
        );
        return { size: out.ContentLength ?? 0 };
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    },
    async getBuffer(key, maxBytes) {
      await ensureBucket();
      let out: GetObjectCommandOutput;
      try {
        out = await client.send(
          new GetObjectCommand({
            Bucket,
            Key: key,
            // One byte more than the cap shows that the object is too large.
            Range: maxBytes === undefined ? undefined : `bytes=0-${maxBytes}`,
          }),
        );
      } catch (error) {
        // A Range on an empty object is not satisfiable.
        const status = (error as { $metadata?: { httpStatusCode?: number } })
          ?.$metadata?.httpStatusCode;
        if (maxBytes !== undefined && status === 416) return Buffer.alloc(0);
        throw error;
      }
      if (!out.Body) throw new Error(`Empty body for ${key}`);
      const buf = Buffer.from(await out.Body.transformToByteArray());
      if (maxBytes !== undefined && buf.length > maxBytes) {
        throw new ObjectTooLargeError(key, maxBytes);
      }
      return buf;
    },
    async put(key, body, contentType) {
      await ensureBucket();
      await client.send(
        new PutObjectCommand({
          Bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
        }),
      );
    },
    async getStream(key) {
      await ensureBucket();
      const out = await client.send(new GetObjectCommand({ Bucket, Key: key }));
      if (!(out.Body instanceof Readable)) {
        throw new Error(`No stream body for ${key}`);
      }
      return out.Body;
    },
    async putStream(key, body, contentType) {
      await ensureBucket();
      // Parts of 8 MB and 2 parts in flight hold at most about 16 MB in memory.
      // A stream that fails makes `done` reject and aborts the multipart upload.
      await new Upload({
        client,
        params: { Bucket, Key: key, Body: body, ContentType: contentType },
        partSize: STREAM_PART_BYTES,
        queueSize: 2,
      }).done();
    },
    async move(from, to) {
      await ensureBucket();
      await client.send(
        new CopyObjectCommand({
          Bucket,
          Key: to,
          CopySource: `${Bucket}/${from.split("/").map(encodeURIComponent).join("/")}`,
        }),
      );
      await client.send(new DeleteObjectCommand({ Bucket, Key: from }));
    },
    async remove(key) {
      await ensureBucket();
      await client.send(new DeleteObjectCommand({ Bucket, Key: key }));
    },
    async listOlderThan(prefix, olderThan) {
      await ensureBucket();
      const keys: string[] = [];
      let token: string | undefined;
      do {
        const out = await client.send(
          new ListObjectsV2Command({
            Bucket,
            Prefix: prefix,
            ContinuationToken: token,
          }),
        );
        for (const obj of out.Contents ?? []) {
          if (obj.Key && obj.LastModified && obj.LastModified < olderThan) {
            keys.push(obj.Key);
          }
        }
        token = out.IsTruncated ? out.NextContinuationToken : undefined;
      } while (token);
      return keys;
    },
  };
}

let shared: Storage | undefined;

export function getStorage(): Storage {
  if (!shared) {
    const env = getEnv();
    shared = createStorage({
      endpoint: env.S3_ENDPOINT,
      publicEndpoint: env.S3_PUBLIC_ENDPOINT,
      region: env.S3_REGION,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      bucket: env.S3_BUCKET,
    });
  }
  return shared;
}
