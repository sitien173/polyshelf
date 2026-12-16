export const JOBS = {
  validateUpload: "validate-upload",
  embedModel: "embed-model",
  renderThumbnail: "render-thumbnail",
  cleanupStaging: "cleanup-staging",
  purgeDeleted: "purge-deleted",
} as const;

export type JobPayloads = {
  "validate-upload": {
    modelId: string;
    uploadId: string;
    target: "file" | "media";
  };
  "embed-model": { modelId: string };
  "render-thumbnail": { modelId: string };
  "cleanup-staging": Record<string, never>;
  "purge-deleted": Record<string, never>;
};
