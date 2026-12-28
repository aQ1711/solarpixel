"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

/**
 * Photo viewing for the inspection report. A provider holds every photo of the
 * report once; any thumbnail or the hero mosaic opens the same full-screen
 * viewer at the right picture. The viewer is screen-only (never printed).
 */

export interface GalleryPhoto {
  url: string;
  caption: string;
}

const Ctx = createContext<{ photos: GalleryPhoto[]; open: (url: string) => void }>({ photos: [], open: () => {} });

export function GalleryProvider({ photos, children }: { photos: GalleryPhoto[]; children: React.ReactNode }) {
  const [at, setAt] = useState<number | null>(null);
  const open = (url: string) => {
    const i = photos.findIndex((p) => p.url === url);
    if (i >= 0) setAt(i);
  };

  useEffect(() => {
    if (at === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAt(null);
      else if (e.key === "ArrowRight") setAt((i) => (i === null ? i : (i + 1) % photos.length));
      else if (e.key === "ArrowLeft") setAt((i) => (i === null ? i : (i - 1 + photos.length) % photos.length));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [at, photos.length]);

  const current = at === null ? null : photos[at];
  return (
    <Ctx.Provider value={{ photos, open }}>
      {children}
      {current && at !== null && (
        <div role="dialog" aria-modal="true" aria-label="Photo viewer" className="fixed inset-0 z-[60] flex flex-col bg-black/95 print:hidden" onClick={() => setAt(null)}>
          <div className="flex items-center justify-between px-4 py-3 text-white" onClick={(e) => e.stopPropagation()}>
            <p className="text-sm font-semibold">
              {current.caption}
              <span className="ml-3 font-mono text-xs text-white/60">
                {at + 1} / {photos.length}
              </span>
            </p>
            <button type="button" aria-label="Close" onClick={() => setAt(null)} className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10">
              <X className="h-6 w-6" />
            </button>
          </div>
          <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={current.url} alt={current.caption} className="max-h-full max-w-full rounded-lg object-contain" onClick={(e) => e.stopPropagation()} />
            {photos.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Previous photo"
                  onClick={(e) => {
                    e.stopPropagation();
                    setAt((at - 1 + photos.length) % photos.length);
                  }}
                  className="absolute left-2 flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
                >
                  <ChevronLeft className="h-7 w-7" />
                </button>
                <button
                  type="button"
                  aria-label="Next photo"
                  onClick={(e) => {
                    e.stopPropagation();
                    setAt((at + 1) % photos.length);
                  }}
                  className="absolute right-2 flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
                >
                  <ChevronRight className="h-7 w-7" />
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}

/** A photo that opens the viewer when tapped. */
export function GalleryImage({ url, alt, className }: { url: string; alt: string; className?: string }) {
  const { open } = useContext(Ctx);
  return (
    <button type="button" onClick={() => open(url)} aria-label={`View photo: ${alt}`} className="block cursor-zoom-in overflow-hidden rounded-lg print:cursor-auto">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={alt} className={className} />
    </button>
  );
}

/** The report's first-screen photo mosaic: one big picture and up to four small ones, with "+N" for the rest. */
export function PhotoMosaic({ className = "" }: { className?: string }) {
  const { photos, open } = useContext(Ctx);
  const n = photos.length;
  if (n === 0) return null;
  const shown = photos.slice(0, n >= 5 ? 5 : n);
  const hidden = n > 5 ? n - 4 : 0;
  const layout =
    shown.length === 1
      ? "grid-cols-1"
      : shown.length === 2
        ? "grid-cols-2"
        : shown.length === 3
          ? "grid-cols-3 grid-rows-2"
          : shown.length === 4
            ? "grid-cols-2 grid-rows-2"
            : "grid-cols-4 grid-rows-2";
  const bigSpan = shown.length === 3 || shown.length >= 5 ? "col-span-2 row-span-2" : "";
  return (
    <div className={`grid gap-1.5 ${layout} ${className}`}>
      {shown.map((p, i) => (
        <button
          key={p.url}
          type="button"
          onClick={() => open(p.url)}
          aria-label={hidden && i === shown.length - 1 ? `View all ${n} photos` : `View photo: ${p.caption}`}
          className={`group relative min-h-0 cursor-zoom-in overflow-hidden rounded-lg bg-slate-100 ${i === 0 ? bigSpan : ""}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={p.url} alt={p.caption} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
          {i === 0 && <span className="absolute bottom-2 left-2 rounded-md bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white">{p.caption}</span>}
          {hidden > 0 && i === shown.length - 1 && (
            <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-lg font-bold text-white">+{hidden} photos</span>
          )}
        </button>
      ))}
    </div>
  );
}
