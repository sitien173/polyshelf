import { createStorage, type Storage } from "@/server/storage/s3";

/**
 * Builds a storage adapter on the test SeaweedFS with the one bucket from S3_BUCKET.
 * Do not create a bucket per call: each bucket adds a volume collection, and the
 * test container runs out of writable volumes. Keys carry model and upload ids, so
 * they do not collide. A test that lists keys uses its own key prefix.
 */
export function createTestStorage(): Storage {
  const env = process.env;
  return createStorage({
    endpoint: env.S3_ENDPOINT as string,
    publicEndpoint: env.S3_PUBLIC_ENDPOINT as string,
    region: env.S3_REGION as string,
    accessKeyId: env.S3_ACCESS_KEY_ID as string,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY as string,
    bucket: env.S3_BUCKET as string,
  });
}

/** Uploads bytes to a presigned PUT URL the way a browser would. */
export async function putToUrl(
  url: string,
  body: Buffer,
  headers: Record<string, string>,
): Promise<Response> {
  return fetch(url, { method: "PUT", body: new Uint8Array(body), headers });
}
