"use client";

import { Download, ImageIcon } from "lucide-react";

const BTN =
  "flex min-h-11 items-center gap-2 rounded-full border border-orange-200 bg-white px-4 text-sm font-semibold text-orange-700 shadow-sm transition-colors duration-200 hover:border-orange-300 hover:bg-orange-50 print:hidden";

export function ReportActions({ cardUrl }: { cardUrl: string }) {
  return (
    <div className="flex flex-wrap justify-end gap-2 print:hidden">
      <a href={cardUrl} download="solar-pixel-inspection-ticket.png" className={BTN}>
        <ImageIcon className="h-4 w-4" /> Ticket image
      </a>
      <button type="button" onClick={() => window.print()} className={BTN}>
        <Download className="h-4 w-4" /> Save as PDF
      </button>
    </div>
  );
}
