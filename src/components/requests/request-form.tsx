"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { type FieldErrors, type Resolver, useForm } from "react-hook-form";
import {
  completeRequestUploadAction,
  createRequestAction,
} from "@/app/(site)/requests/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CategoryCombobox } from "@/components/upload/category-combobox";
import { createRequestInput } from "@/server/services/schemas";

type Values = {
  title: string;
  prompt: string;
  category: string;
  note: string;
};

const MAX_IMAGES = 5;

const LABELS: Record<string, string> = {
  title: "Title",
  prompt: "Prompt",
  category: "Category",
  note: "Note",
};

function toInput(values: Values) {
  return {
    title: values.title,
    prompt: values.prompt,
    category: values.category.trim() || undefined,
    note: values.note.trim() || undefined,
  };
}

/** Checks the values with the Phase 4 schema and gives each field a readable message. */
const resolver: Resolver<Values> = async (values) => {
  const parsed = createRequestInput.safeParse(toInput(values));
  if (parsed.success) return { values, errors: {} };
  const errors: Record<string, { type: string; message: string }> = {};
  for (const issue of parsed.error.issues) {
    const field = String(issue.path[0] ?? "title");
    const label = LABELS[field] ?? "This field";
    errors[field] ??= {
      type: issue.code,
      message:
        issue.code === "too_small"
          ? field === "title"
            ? "Enter a title for the request."
            : `${label} cannot be empty.`
          : issue.code === "too_big"
            ? `${label} must have at most ${String((issue as { maximum?: unknown }).maximum)} characters.`
            : `${label} is not valid.`,
    };
  }
  return { values: {}, errors: errors as FieldErrors<Values> };
};

const TEXTAREA_CLASS =
  "min-h-20 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20";

export function RequestForm({ categories }: { categories: string[] }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const [category, setCategory] = useState("");
  const filesRef = useRef<HTMLInputElement>(null);
  const {
    register,
    handleSubmit,
    reset,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver,
    defaultValues: { title: "", prompt: "", category: "", note: "" },
  });

  async function onSubmit(values: Values) {
    setFormError(null);
    const files = Array.from(filesRef.current?.files ?? []);
    if (files.length > MAX_IMAGES) {
      setFormError(`Add at most ${MAX_IMAGES} images.`);
      return;
    }
    const result = await createRequestAction({
      ...toInput(values),
      images: files.map((f) => ({
        filename: f.name,
        sizeBytes: f.size,
        contentType: f.type,
      })),
    });
    if (!result.ok) {
      setFormError(result.message);
      return;
    }
    // The request exists now. Nothing below sends a second create for this submit.
    // The form stays in its submitting state until every upload settles.
    const { id, uploads } = result.data;
    // The browser sends each file straight to storage, then the server validates it.
    const outcomes = await Promise.allSettled(
      uploads.map(async (upload, index) => {
        const file = files[index];
        const put = await fetch(upload.url, {
          method: "PUT",
          headers: { "Content-Type": file.type },
          body: file,
        });
        if (!put.ok) throw new Error(`Storage refused ${file.name}.`);
        const done = await completeRequestUploadAction(id, upload.uploadId);
        if (!done.ok) throw new Error(done.message);
      }),
    );
    const failed = outcomes.flatMap((outcome, index) =>
      outcome.status === "rejected" ? [files[index].name] : [],
    );
    reset();
    setCategory("");
    if (filesRef.current) filesRef.current.value = "";
    if (failed.length > 0) {
      setFormError(
        `The request was created. These images did not upload: ${failed.join(", ")}.`,
      );
    }
    router.refresh();
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit(onSubmit)}
      aria-labelledby="request-form-heading"
      className="flex max-w-xl flex-col gap-4 rounded-xl border bg-card p-4"
    >
      <h2 id="request-form-heading" className="text-lg font-semibold">
        Ask for a model
      </h2>
      {/* The reset after the uploads would discard edits, so the fields lock while submitting. */}
      <fieldset
        disabled={isSubmitting}
        className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0"
      >
        <div className="flex flex-col gap-1.5">
          <label htmlFor="request-title" className="text-sm font-medium">
            Request title
          </label>
          <Input
            id="request-title"
            aria-required="true"
            aria-invalid={errors.title ? true : undefined}
            aria-describedby={errors.title ? "request-title-error" : undefined}
            {...register("title")}
          />
          {errors.title ? (
            <p id="request-title-error" className="text-sm text-destructive">
              {errors.title.message}
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="request-prompt" className="text-sm font-medium">
            Prompt
          </label>
          <textarea
            id="request-prompt"
            rows={3}
            className={TEXTAREA_CLASS}
            aria-invalid={errors.prompt ? true : undefined}
            aria-describedby={
              errors.prompt ? "request-prompt-error" : "request-prompt-hint"
            }
            {...register("prompt")}
          />
          {errors.prompt ? (
            <p id="request-prompt-error" className="text-sm text-destructive">
              {errors.prompt.message}
            </p>
          ) : (
            <p
              id="request-prompt-hint"
              className="text-xs text-muted-foreground"
            >
              Describe the model you need.
            </p>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="request-category" className="text-sm font-medium">
            Category
          </label>
          <CategoryCombobox
            id="request-category"
            value={category}
            options={categories}
            invalid={!!errors.category}
            describedBy={errors.category ? "request-category-error" : undefined}
            onChange={(value) => {
              setCategory(value);
              setValue("category", value, {
                shouldValidate: !!errors.category,
              });
            }}
          />
          {errors.category ? (
            <p id="request-category-error" className="text-sm text-destructive">
              {errors.category.message}
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="request-note" className="text-sm font-medium">
            Private note
          </label>
          <textarea
            id="request-note"
            rows={2}
            className={TEXTAREA_CLASS}
            aria-invalid={errors.note ? true : undefined}
            aria-describedby="request-note-hint"
            {...register("note")}
          />
          <p id="request-note-hint" className="text-xs text-muted-foreground">
            Only you, the person who claims the request, and admins can read
            this note.
          </p>
          {errors.note ? (
            <p className="text-sm text-destructive">{errors.note.message}</p>
          ) : null}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="request-images" className="text-sm font-medium">
            Reference images
          </label>
          <input
            id="request-images"
            ref={filesRef}
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp"
            aria-describedby="request-images-hint"
            className="text-sm file:mr-3 file:rounded-lg file:border file:bg-background file:px-2.5 file:py-1 file:text-sm"
          />
          <p id="request-images-hint" className="text-xs text-muted-foreground">
            Up to {MAX_IMAGES} PNG, JPEG, or WebP images. Everyone can see them.
          </p>
        </div>
        {formError ? (
          <p role="alert" className="text-sm text-destructive">
            {formError}
          </p>
        ) : null}
        <div>
          <Button
            type="submit"
            size="lg"
            className="h-9"
            disabled={isSubmitting}
          >
            Create request
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
