import type { ReactNode } from "react";

export type LegalSection = { id: string; title: string; body: ReactNode };

/** Shared layout for the Privacy Policy and the Terms of Service. */
export function LegalPage(props: {
  title: string;
  updated: string;
  intro: ReactNode;
  sections: LegalSection[];
}) {
  return (
    <article className="flex max-w-3xl flex-col gap-8 pb-12">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">{props.title}</h1>
        <p className="text-sm text-muted-foreground">
          Last updated: {props.updated}
        </p>
        <div className="text-sm leading-relaxed text-muted-foreground">
          {props.intro}
        </div>
      </header>
      {props.sections.map((section) => (
        <section
          key={section.id}
          aria-labelledby={section.id}
          className="flex flex-col gap-3 text-sm leading-relaxed text-muted-foreground [&_a]:underline [&_li]:ml-5 [&_li]:list-disc [&_strong]:text-foreground"
        >
          <h2 id={section.id} className="text-xl font-semibold text-foreground">
            {section.title}
          </h2>
          {section.body}
        </section>
      ))}
    </article>
  );
}
