export const JOBS = {
  validateUpload: "validate-upload",
  embedModel: "embed-model",
  renderThumbnail: "render-thumbnail",
  cleanupStaging: "cleanup-staging",
  purgeDeleted: "purge-deleted",
  buildKitZip: "build-kit-zip",
  removeKitZip: "remove-kit-zip",
} as const;

export type JobPayloads = {
  "validate-upload":
    | { modelId: string; uploadId: string; target: "file" | "media" }
    | { requestId: string; uploadId: string; target: "request_media" };
  "embed-model": { modelId: string };
  "render-thumbnail": { modelId: string };
  "cleanup-staging": Record<string, never>;
  "purge-deleted": Record<string, never>;
  "build-kit-zip": { kitId: string };
  "remove-kit-zip": { key: string };
};
