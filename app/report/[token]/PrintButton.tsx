"use client";

import { Download, ImageIcon } from "lucide-react";

export function ReportActions({ cardUrl }: { cardUrl: string }) {
  return (
    <div className="flex flex-wrap gap-2 print:hidden">
      <button
        type="button"
        onClick={() => window.print()}
        className="flex h-11 items-center gap-2 rounded-xl bg-[#E07A47] px-4 text-sm font-semibold text-white active:scale-[0.99]"
      >
        <Download className="h-4 w-4" /> Save as PDF
      </button>
      <a
        href={cardUrl}
        download="solar-pixel-inspection-ticket.png"
        className="flex h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800"
      >
        <ImageIcon className="h-4 w-4" /> Save ticket image
      </a>
    </div>
  );
}
