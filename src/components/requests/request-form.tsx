"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { type FieldErrors, type Resolver, useForm } from "react-hook-form";
import { createRequestAction } from "@/app/(site)/requests/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CategoryCombobox } from "@/components/upload/category-combobox";
import { createRequestInput } from "@/server/services/schemas";

type Values = { title: string; prompt: string; category: string };

const LABELS: Record<string, string> = {
  title: "Title",
  prompt: "Prompt",
  category: "Category",
};

function toInput(values: Values) {
  return {
    title: values.title,
    prompt: values.prompt,
    category: values.category.trim() || undefined,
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
  const {
    register,
    handleSubmit,
    reset,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver,
    defaultValues: { title: "", prompt: "", category: "" },
  });

  async function onSubmit(values: Values) {
    setFormError(null);
    const result = await createRequestAction(toInput(values));
    if (!result.ok) {
      setFormError(result.message);
      return;
    }
    reset();
    setCategory("");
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
          <p id="request-prompt-hint" className="text-xs text-muted-foreground">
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
            setValue("category", value, { shouldValidate: !!errors.category });
          }}
        />
        {errors.category ? (
          <p id="request-category-error" className="text-sm text-destructive">
            {errors.category.message}
          </p>
        ) : null}
      </div>
      {formError ? (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      ) : null}
      <div>
        <Button type="submit" size="lg" className="h-9" disabled={isSubmitting}>
          Create request
        </Button>
      </div>
    </form>
  );
}
