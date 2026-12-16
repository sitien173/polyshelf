"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useRef, useState } from "react";
import {
  Controller,
  type FieldErrors,
  type Resolver,
  useForm,
} from "react-hook-form";
import {
  createModelAction,
  getModelProgressAction,
  getUploadStatusAction,
  updateModelAction,
} from "@/app/(site)/upload/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createModelInput } from "@/server/services/schemas";
import { CategoryCombobox } from "./category-combobox";
import { uploadFile } from "./file-uploader";
import { GlbDropzone } from "./glb-dropzone";
import { ImageList } from "./image-list";
import { TagInput } from "./tag-input";

export type FormValues = {
  title: string;
  category: string;
  tags: string[];
  description: string;
  prompt: string;
  notes: string;
  license: "cc0" | "cc-by-4.0" | "cc-by-nc-4.0" | "all-rights-reserved";
  visibility: "public" | "unlisted";
};

export type ModelFormInitial = {
  id: string;
  slug: string;
  values: FormValues;
  images: { id: string; url: string; label: string }[];
  files: { kind: string; status: string }[];
};

const DEFAULTS: FormValues = {
  title: "",
  category: "",
  tags: [],
  description: "",
  prompt: "",
  notes: "",
  license: "cc-by-4.0",
  visibility: "public",
};

const LICENSES: [FormValues["license"], string][] = [
  ["cc0", "CC0 (public domain)"],
  ["cc-by-4.0", "CC BY 4.0"],
  ["cc-by-nc-4.0", "CC BY-NC 4.0"],
  ["all-rights-reserved", "All rights reserved"],
];

const LABELS: Record<string, string> = {
  title: "Title",
  category: "Category",
  tags: "Tags",
  description: "Description",
  prompt: "Prompt",
  notes: "Notes",
  license: "License",
  visibility: "Visibility",
};

const EXTRA_KINDS = ["fbx", "obj", "stl", "usdz", "zip"] as const;
type ExtraKind = (typeof EXTRA_KINDS)[number];

const POLL_MS = 1500;
const POLL_LIMIT_MS = 90_000;
const THUMBNAIL_WAIT_MS = 10_000;

function message(field: string, issue: { code: string; maximum?: unknown }) {
  const label = LABELS[field] ?? "This field";
  if (issue.code === "too_small") {
    return field === "title"
      ? "Enter a title for the model."
      : `${label} cannot be empty.`;
  }
  if (issue.code === "too_big") {
    return `${label} must have at most ${String(issue.maximum)} characters.`;
  }
  return `${label} is not valid.`;
}

/** Checks the values with the Phase 4 schema and gives each field a readable message. */
const resolver: Resolver<FormValues> = async (values) => {
  const parsed = createModelInput.safeParse(toInput(values));
  if (parsed.success) return { values, errors: {} };
  const errors: Record<string, { type: string; message: string }> = {};
  for (const issue of parsed.error.issues) {
    const field = String(issue.path[0] ?? "title");
    errors[field] ??= {
      type: issue.code,
      message: message(field, issue as { code: string; maximum?: unknown }),
    };
  }
  return { values: {}, errors: errors as FieldErrors<FormValues> };
};

function toInput(values: FormValues) {
  const category = values.category.trim();
  return {
    title: values.title,
    description: values.description,
    prompt: values.prompt,
    notes: values.notes,
    tags: values.tags,
    category: category || undefined,
    license: values.license,
    visibility: values.visibility,
  };
}

function extraKind(file: File): ExtraKind | null {
  const ext = file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase();
  return EXTRA_KINDS.find((kind) => kind === ext) ?? null;
}

type Phase =
  | { kind: "idle" }
  | { kind: "working"; text: string; pct: number | null }
  | { kind: "ready"; slug: string }
  | { kind: "saved"; slug: string }
  | { kind: "slow"; slug: string }
  | { kind: "rejected"; reasons: string[] }
  | { kind: "error"; text: string };

type ViewerElement = HTMLElement & {
  loaded?: boolean;
  toBlob?: (options: {
    mimeType: string;
    idealAspect: boolean;
  }) => Promise<Blob>;
};

function reasonsOf(report: unknown): string[] {
  const reasons = (report as { reasons?: unknown } | null)?.reasons;
  const list = Array.isArray(reasons)
    ? reasons.filter((r): r is string => typeof r === "string")
    : [];
  return list.length > 0 ? list : ["The file did not pass validation."];
}

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

const TEXTAREA_CLASS =
  "min-h-24 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20";
const SELECT_CLASS =
  "h-8 w-full rounded-lg border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export function ModelForm({
  mode,
  categories,
  initial,
}: {
  mode: "create" | "edit";
  categories: string[];
  initial?: ModelFormInitial;
}) {
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<FormValues>({
    resolver,
    defaultValues: initial?.values ?? DEFAULTS,
  });
  const [glb, setGlb] = useState<File | null>(null);
  const [glbError, setGlbError] = useState<string | null>(null);
  const [images, setImages] = useState<File[]>([]);
  const [extras, setExtras] = useState<File[]>([]);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const previewRef = useRef<HTMLDivElement>(null);
  // A retry after a failed upload reuses the model that the first try created.
  const created = useRef<{ id: string; slug: string } | null>(
    initial ? { id: initial.id, slug: initial.slug } : null,
  );
  const glbUploadId = useRef<string | null>(null);
  const busy = phase.kind === "working";

  function describe(
    field: keyof FormValues,
    hint?: boolean,
  ): string | undefined {
    if (errors[field]) return `${field}-error`;
    return hint ? `${field}-hint` : undefined;
  }

  async function captureThumbnail(): Promise<File | null> {
    const viewer =
      previewRef.current?.querySelector<ViewerElement>("model-viewer");
    if (!viewer?.toBlob) return null;
    if (!viewer.loaded) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, THUMBNAIL_WAIT_MS);
        viewer.addEventListener(
          "load",
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true },
        );
      });
    }
    if (!viewer.loaded) return null;
    const blob = await viewer.toBlob({
      mimeType: "image/png",
      idealAspect: true,
    });
    return new File([blob], "thumbnail.png", { type: "image/png" });
  }

  async function waitForGlb(
    modelId: string,
    slug: string,
    uploadId: string,
  ): Promise<void> {
    setPhase({ kind: "working", text: "Processing your model", pct: null });
    const deadline = Date.now() + POLL_LIMIT_MS;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      const upload = await getUploadStatusAction(modelId, uploadId);
      if (!upload.ok) throw new Error(upload.message);
      if (upload.data.status === "rejected") {
        // The next try uploads a new file, which replaces the rejected row.
        glbUploadId.current = null;
        setGlb(null);
        setPhase({
          kind: "rejected",
          reasons: reasonsOf(upload.data.validationReport),
        });
        return;
      }
      if (upload.data.status === "ready") {
        const progress = await getModelProgressAction(modelId);
        if (progress.ok && progress.data.status === "ready") {
          glbUploadId.current = null;
          setGlb(null);
          setPhase({ kind: "ready", slug });
          return;
        }
      }
    }
    setPhase({ kind: "slow", slug });
  }

  async function onSubmit(values: FormValues) {
    if (mode === "create" && !glb && !glbUploadId.current) {
      setGlbError("Choose a GLB file.");
      return;
    }
    setGlbError(null);
    setPhase({ kind: "working", text: "Saving details", pct: null });
    try {
      if (!created.current) {
        const result = await createModelAction(toInput(values));
        if (!result.ok) throw new Error(result.message);
        created.current = result.data;
      } else {
        const input = toInput(values);
        const result = await updateModelAction(created.current.id, {
          ...input,
          category: input.category ?? null,
        });
        if (!result.ok) throw new Error(result.message);
      }
      const { id, slug } = created.current;

      if (glb && !glbUploadId.current) {
        glbUploadId.current = await uploadFile(
          id,
          glb,
          { kind: "glb" },
          (pct) =>
            setPhase({ kind: "working", text: `Uploading ${glb.name}`, pct }),
        );
        if (mode === "create") {
          try {
            const thumbnail = await captureThumbnail();
            if (thumbnail) {
              await uploadFile(
                id,
                thumbnail,
                { kind: "image", role: "thumbnail" },
                () => {},
              );
            }
          } catch {
            // The worker renders a thumbnail when the browser sends none.
          }
        }
      }
      for (const file of images) {
        await uploadFile(
          id,
          file,
          { kind: "image", role: "reference" },
          (pct) =>
            setPhase({ kind: "working", text: `Uploading ${file.name}`, pct }),
        );
        setImages((current) => current.filter((f) => f !== file));
      }
      for (const file of extras) {
        const kind = extraKind(file);
        if (!kind) continue;
        await uploadFile(id, file, { kind }, (pct) =>
          setPhase({ kind: "working", text: `Uploading ${file.name}`, pct }),
        );
        setExtras((current) => current.filter((f) => f !== file));
      }

      if (glbUploadId.current) {
        const uploadId = glbUploadId.current;
        // The next try needs a new upload, whatever the outcome.
        if (mode === "edit") setGlb(null);
        await waitForGlb(id, slug, uploadId);
      } else setPhase({ kind: "saved", slug });
    } catch (error) {
      setPhase({
        kind: "error",
        text:
          error instanceof Error
            ? error.message
            : "The upload failed. Try again.",
      });
    }
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit(onSubmit)}
      className="flex max-w-3xl flex-col gap-6"
    >
      <Field
        id="glb"
        label={mode === "create" ? "GLB file" : "Replace GLB file"}
        hint={
          mode === "edit"
            ? "Optional. The current file stays until the new file passes validation."
            : undefined
        }
        error={glbError ?? undefined}
      >
        <GlbDropzone
          id="glb"
          file={glb}
          onChange={(file) => {
            setGlb(file);
            setGlbError(null);
          }}
          previewRef={previewRef}
          invalid={!!glbError}
          describedBy={
            glbError ? "glb-error" : mode === "edit" ? "glb-hint" : undefined
          }
        />
      </Field>

      <Field id="title" label="Title" error={errors.title?.message}>
        <Input
          id="title"
          aria-invalid={errors.title ? true : undefined}
          aria-describedby={describe("title")}
          aria-required="true"
          {...register("title")}
        />
      </Field>

      <Field
        id="category"
        label="Category"
        hint="Choose a category or type a new one."
        error={errors.category?.message}
      >
        <Controller
          control={control}
          name="category"
          render={({ field }) => (
            <CategoryCombobox
              id="category"
              value={field.value}
              onChange={field.onChange}
              options={categories}
              invalid={!!errors.category}
              describedBy={describe("category", true)}
            />
          )}
        />
      </Field>

      <Field
        id="tags"
        label="Tags"
        hint="Up to 20 tags. Press Enter or type a comma after each tag."
        error={errors.tags?.message}
      >
        <Controller
          control={control}
          name="tags"
          render={({ field }) => (
            <TagInput
              id="tags"
              value={field.value}
              onChange={field.onChange}
              invalid={!!errors.tags}
              describedBy={describe("tags", true)}
            />
          )}
        />
      </Field>

      <Field
        id="description"
        label="Description"
        error={errors.description?.message}
      >
        <textarea
          id="description"
          rows={3}
          className={TEXTAREA_CLASS}
          aria-invalid={errors.description ? true : undefined}
          aria-describedby={describe("description")}
          {...register("description")}
        />
      </Field>

      <Field
        id="prompt"
        label="Prompt"
        hint="The text that made this model. Search uses it."
        error={errors.prompt?.message}
      >
        <textarea
          id="prompt"
          rows={3}
          className={TEXTAREA_CLASS}
          aria-invalid={errors.prompt ? true : undefined}
          aria-describedby={describe("prompt", true)}
          {...register("prompt")}
        />
      </Field>

      <Field
        id="notes"
        label="Notes"
        hint="Notes are not used for search."
        error={errors.notes?.message}
      >
        <textarea
          id="notes"
          rows={3}
          className={TEXTAREA_CLASS}
          aria-invalid={errors.notes ? true : undefined}
          aria-describedby={describe("notes", true)}
          {...register("notes")}
        />
      </Field>

      <div className="grid gap-6 sm:grid-cols-2">
        <Field id="license" label="License" error={errors.license?.message}>
          <select
            id="license"
            className={SELECT_CLASS}
            aria-describedby={describe("license")}
            {...register("license")}
          >
            {LICENSES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field
          id="visibility"
          label="Visibility"
          hint="Unlisted models stay out of lists and search."
          error={errors.visibility?.message}
        >
          <select
            id="visibility"
            className={SELECT_CLASS}
            aria-describedby={describe("visibility", true)}
            {...register("visibility")}
          >
            <option value="public">Public</option>
            <option value="unlisted">Unlisted</option>
          </select>
        </Field>
      </div>

      <Field
        id="reference-images"
        label="Reference images"
        hint="PNG, JPEG, or WebP."
      >
        <ImageList
          id="reference-images"
          files={images}
          onChange={setImages}
          existing={initial?.images ?? []}
        />
      </Field>

      <Field
        id="extra-files"
        label="Extra files"
        hint="FBX, OBJ, STL, USDZ, or ZIP files."
      >
        <div className="flex flex-col gap-2">
          <input
            id="extra-files"
            type="file"
            multiple
            accept=".fbx,.obj,.stl,.usdz,.zip"
            className="max-w-full text-sm file:mr-3 file:rounded-lg file:border file:bg-background file:px-2.5 file:py-1 file:text-sm file:font-medium"
            onChange={(event) => {
              const chosen = Array.from(event.target.files ?? []).filter(
                (file) => extraKind(file) !== null,
              );
              event.target.value = "";
              if (chosen.length > 0)
                setExtras((current) => [...current, ...chosen]);
            }}
          />
          {initial && initial.files.length > 0 ? (
            <ul
              className="text-xs text-muted-foreground"
              aria-label="Files on this model"
            >
              {initial.files.map((file) => (
                <li key={file.kind}>
                  {file.kind.toUpperCase()}: {file.status}
                </li>
              ))}
            </ul>
          ) : null}
          {extras.length > 0 ? (
            <ul
              className="flex flex-col gap-1 text-sm"
              aria-label="Extra files to upload"
            >
              {extras.map((file) => (
                <li
                  key={`${file.name}-${file.size}`}
                  className="flex items-center gap-2"
                >
                  {file.name}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Remove ${file.name}`}
                    onClick={() => setExtras(extras.filter((f) => f !== file))}
                  >
                    <X aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </Field>

      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <Button type="submit" size="lg" className="h-10 px-4" disabled={busy}>
            {mode === "create" ? "Upload model" : "Save changes"}
          </Button>
        </div>
        <div role="status" aria-live="polite" className="text-sm">
          {phase.kind === "working" ? (
            <div className="flex flex-col gap-1.5">
              <span>
                {phase.text}
                {phase.pct !== null ? `: ${phase.pct}%` : "..."}
              </span>
              {phase.pct !== null ? (
                <progress
                  value={phase.pct}
                  max={100}
                  aria-label={phase.text}
                  className="h-2 w-full max-w-sm"
                />
              ) : null}
            </div>
          ) : null}
          {phase.kind === "ready" ? (
            <span className="flex flex-wrap items-center gap-3">
              Your model is ready.
              <Link
                href={`/models/${phase.slug}`}
                className="font-medium underline"
              >
                View model
              </Link>
            </span>
          ) : null}
          {phase.kind === "saved" ? (
            <span className="flex flex-wrap items-center gap-3">
              Changes saved.
              <Link
                href={`/models/${phase.slug}`}
                className="font-medium underline"
              >
                View model
              </Link>
            </span>
          ) : null}
          {phase.kind === "slow" ? (
            <span className="flex flex-wrap items-center gap-3">
              Processing takes longer than expected. It continues in the
              background.
              <Link
                href={`/models/${phase.slug}`}
                className="font-medium underline"
              >
                Open the model page
              </Link>
            </span>
          ) : null}
        </div>
        {phase.kind === "rejected" ? (
          <div
            role="alert"
            className="rounded-lg border border-destructive/40 p-3 text-sm"
          >
            <p className="font-medium text-destructive">
              The file was rejected. Fix these problems and upload it again.
            </p>
            <ul className="mt-2 list-disc pl-5">
              {phase.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {phase.kind === "error" ? (
          <p role="alert" className="text-sm text-destructive">
            {phase.text}
          </p>
        ) : null}
      </div>
    </form>
  );
}
