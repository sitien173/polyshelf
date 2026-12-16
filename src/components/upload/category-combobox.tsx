"use client";

import { Input } from "@/components/ui/input";

/**
 * A native combobox: the input suggests existing categories, and any other text
 * creates a new category when the model is saved.
 */
export function CategoryCombobox({
  id,
  value,
  onChange,
  options,
  invalid,
  describedBy,
}: {
  id: string;
  value: string;
  onChange: (name: string) => void;
  options: string[];
  invalid?: boolean;
  describedBy?: string;
}) {
  const listId = `${id}-options`;
  return (
    <>
      <Input
        id={id}
        list={listId}
        value={value}
        autoComplete="off"
        placeholder="Choose or type a new category"
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.value)}
      />
      <datalist id={listId}>
        {options.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </>
  );
}
