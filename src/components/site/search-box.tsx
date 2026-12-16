import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export function SearchBox({
  defaultValue = "",
  className,
  size = "md",
}: {
  defaultValue?: string;
  className?: string;
  size?: "md" | "lg";
}) {
  return (
    <search className={cn("block w-full", className)}>
      <form action="/search" className="relative w-full">
        <Search
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute top-1/2 -translate-y-1/2 text-muted-foreground",
            size === "lg" ? "left-5 size-5" : "left-3.5 size-4",
          )}
        />
        <Input
          type="search"
          name="q"
          defaultValue={defaultValue}
          placeholder="Search models"
          aria-label="Search models"
          autoComplete="off"
          maxLength={200}
          className={cn(
            "rounded-full bg-card",
            size === "lg"
              ? "h-14 pr-6 pl-13 text-base md:text-lg"
              : "h-9 pl-10",
          )}
        />
      </form>
    </search>
  );
}
