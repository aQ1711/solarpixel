"use client";

import { Download, ImageIcon } from "lucide-react";
import { printReport } from "@/lib/inspections/printReport";

const BTN =
  "flex min-h-11 items-center gap-2 rounded-full border border-orange-200 bg-white px-4 text-sm font-semibold text-orange-700 shadow-sm transition-colors duration-200 hover:border-orange-300 hover:bg-orange-50 print:hidden";

export function ReportActions({ cardUrl, ticketCode }: { cardUrl: string; ticketCode: string }) {
  return (
    <div className="flex flex-wrap justify-end gap-2 print:hidden">
      <a href={cardUrl} download={`Solar-Pixel-Inspection-Ticket-${ticketCode}.png`} className={BTN}>
        <ImageIcon className="h-4 w-4" /> Ticket image
      </a>
      <button type="button" onClick={() => printReport(ticketCode)} className={BTN}>
        <Download className="h-4 w-4" /> Save as PDF
      </button>
    </div>
  );
}
