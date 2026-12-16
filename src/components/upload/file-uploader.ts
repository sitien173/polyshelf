import {
  completeUploadAction,
  createUploadAction,
} from "@/app/(site)/upload/actions";
import type { CreateUploadInput } from "@/server/services/schemas";

function put(
  url: string,
  file: File,
  headers: Record<string, string>,
  onProgress: (pct: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [name, value] of Object.entries(headers)) {
      xhr.setRequestHeader(name, value);
    }
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve();
      } else reject(new Error(`Storage refused the file (${xhr.status}).`));
    };
    xhr.onerror = () => reject(new Error("The file could not reach storage."));
    xhr.send(file);
  });
}

/**
 * Sends one file straight from the browser to its presigned PUT URL, then marks
 * the upload complete. The file never passes through the Next.js server.
 * Returns the upload id after `complete`.
 */
export async function uploadFile(
  modelId: string,
  file: File,
  input: Omit<CreateUploadInput, "filename" | "sizeBytes" | "contentType">,
  onProgress: (pct: number) => void,
): Promise<string> {
  const contentType =
    file.type ||
    (input.kind === "glb" ? "model/gltf-binary" : "application/octet-stream");
  const created = await createUploadAction(modelId, {
    ...input,
    filename: file.name,
    sizeBytes: file.size,
    contentType,
  });
  if (!created.ok) throw new Error(created.message);
  await put(created.data.uploadUrl, file, created.data.headers, onProgress);
  const completed = await completeUploadAction(modelId, created.data.uploadId);
  if (!completed.ok) throw new Error(completed.message);
  return created.data.uploadId;
}
