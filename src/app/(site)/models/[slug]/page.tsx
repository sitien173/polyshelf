import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { SaveToCollection } from "@/components/collections/save-to-collection";
import { DownloadMenu } from "@/components/models/download-menu";
import { MediaStrip } from "@/components/models/media-strip";
import { ModelInfo } from "@/components/models/model-info";
import { PromptBlock } from "@/components/models/prompt-block";
import { RelatedModels } from "@/components/models/related-models";
import { ReportDialog } from "@/components/models/report-dialog";
import { getWebActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { listCollectionsForModel } from "@/server/services/collections";
import { AppError } from "@/server/services/errors";
import { getModel, getModelViewUrl } from "@/server/services/models";
import { getStorage } from "@/server/storage/s3";

const DESCRIPTION_LIMIT = 160;

const load = cache(async (slug: string) => {
  const db = getDb();
  const actor = await getWebActor();
  try {
    const model = await getModel(db, actor, slug);
    const viewUrl = await getModelViewUrl(db, getStorage(), actor, model.id);
    return { actor, model, viewUrl };
  } catch (error) {
    if (error instanceof AppError && error.code === "not_found") notFound();
    throw error;
  }
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { model } = await load((await params).slug);
  const description =
    model.description.length > DESCRIPTION_LIMIT
      ? `${model.description.slice(0, DESCRIPTION_LIMIT - 1).trimEnd()}…`
      : model.description;
  return { title: model.title, description };
}

export default async function ModelPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { actor, model, viewUrl } = await load((await params).slug);
  const shown = model.media.filter(
    (m) => m.url !== null && m.status === "ready",
  );
  const stripImages = shown
    .filter((m) => m.role !== "thumbnail")
    .map((m, i) => ({
      id: m.id,
      url: m.url as string,
      label: `${m.role === "reference" ? "Reference" : "Gallery"} image ${i + 1}`,
    }));
  const references = shown.filter((m) => m.role === "reference");
  const formats = model.files.filter((f) => f.status === "ready");
  const collections = actor
    ? await listCollectionsForModel(getDb(), actor, model.id)
    : [];

  return (
    <div className="flex flex-col gap-12 pb-12">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
        <MediaStrip
          viewer={viewUrl ? { src: viewUrl, poster: model.thumbnailUrl } : null}
          images={stripImages}
          title={model.title}
        />
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">{model.owner.name}</p>
            <h1 className="text-2xl font-semibold tracking-tight">
              {model.title}
            </h1>
            <p className="text-sm leading-relaxed">{model.description}</p>
            {model.tags.length > 0 ? (
              <ul className="flex flex-wrap gap-1.5" aria-label="Tags">
                {model.tags.map((t) => (
                  <li key={t.slug}>
                    <Link
                      href={`/tag/${t.slug}`}
                      className="inline-flex h-6 items-center rounded-full border px-2.5 text-xs hover:bg-muted"
                    >
                      {t.name}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <DownloadMenu
            modelId={model.id}
            slug={model.slug}
            files={formats.map((f) => ({
              kind: f.kind,
              sizeBytes: f.sizeBytes,
            }))}
            signedIn={actor !== null}
          />
          <div>
            <SaveToCollection
              modelId={model.id}
              slug={model.slug}
              signedIn={actor !== null}
              collections={collections}
            />
          </div>
          {references.length > 0 ? (
            <section
              aria-labelledby="reference-heading"
              className="flex flex-col gap-2"
            >
              <h2 id="reference-heading" className="text-sm font-medium">
                Reference images
              </h2>
              <ul className="flex flex-wrap gap-2">
                {references.map((m, i) => (
                  <li key={m.id}>
                    <a
                      href={m.url as string}
                      target="_blank"
                      rel="noreferrer"
                      className="relative block size-20 overflow-hidden rounded-lg border bg-card"
                    >
                      <Image
                        src={m.url as string}
                        alt={`Reference image ${i + 1}`}
                        fill
                        unoptimized
                        sizes="80px"
                        className="object-cover"
                      />
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <PromptBlock prompt={model.prompt} />
          {model.notes.trim() ? (
            <section
              aria-labelledby="notes-heading"
              className="flex flex-col gap-2"
            >
              <h2 id="notes-heading" className="text-sm font-medium">
                Notes
              </h2>
              <p className="rounded-lg border bg-card p-3 text-sm leading-relaxed whitespace-pre-wrap text-muted-foreground">
                {model.notes}
              </p>
            </section>
          ) : null}
          <ModelInfo model={model} />
          <div>
            <ReportDialog
              modelId={model.id}
              slug={model.slug}
              signedIn={actor !== null}
            />
          </div>
        </div>
      </div>
      <Suspense fallback={null}>
        <RelatedModels modelId={model.id} actor={actor} />
      </Suspense>
    </div>
  );
}
