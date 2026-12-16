"use client";

import { Maximize2, Minimize2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

export function ModelViewer({
  src,
  poster,
  alt,
}: {
  src: string;
  poster: string | null;
  alt: string;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [autoRotate, setAutoRotate] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    // The element definition loads only with this component, so other pages never fetch it.
    void import("@google/model-viewer");
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setAutoRotate(!query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement !== null);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  function toggleFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void frame.current?.requestFullscreen();
  }

  return (
    <div ref={frame} className="studio-gradient relative size-full">
      <model-viewer
        src={src}
        poster={poster ?? undefined}
        alt={alt}
        camera-controls
        auto-rotate={autoRotate}
        environment-image="neutral"
        shadow-intensity="1"
        reveal="auto"
        style={{ width: "100%", height: "100%" }}
      />
      <Button
        variant="secondary"
        size="icon"
        className="absolute top-3 right-3"
        aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
        onClick={toggleFullscreen}
      >
        {fullscreen ? (
          <Minimize2 aria-hidden="true" />
        ) : (
          <Maximize2 aria-hidden="true" />
        )}
      </Button>
    </div>
  );
}
