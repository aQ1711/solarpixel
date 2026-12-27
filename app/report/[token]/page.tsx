import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ReportView } from "@/components/inspections/ReportView";
import { getInspectionByReportToken } from "@/lib/inspections/server";
import { scoreInspection } from "@/lib/inspections/scoring";
import { ReportActions } from "./PrintButton";

/**
 * Public customer inspection report: GET /report/:token. No login. The token
 * is a separate 144-bit secret (never the field-form ticket code), only a
 * Completed inspection resolves, and the page is noindex. The report carries
 * the customer's name and address because it IS their report, so treat the
 * link like the document it is: anyone holding it can read it.
 */

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const data = await getInspectionByReportToken(token);
  if (!data) return { title: "Inspection report", robots: { index: false, follow: false } };
  const score = scoreInspection(data);
  const title = `Solar inspection report for ${data.customerName}`;
  const description = score.overall !== null ? `System score ${score.overall}/100 (${score.grade}). Prepared by Solar Pixel.` : "Prepared by Solar Pixel.";
  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: { title, description, images: [{ url: `/report/${token}/card`, width: 1200, height: 630 }] },
    twitter: { card: "summary_large_image", title, description, images: [`/report/${token}/card`] },
  };
}

export default async function PublicReportPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const data = await getInspectionByReportToken(token);
  if (!data) notFound();

  return (
    <main className="min-h-dvh bg-[#FAF8F5] px-4 py-5 print:bg-white print:p-0">
      <div className="mx-auto mb-4 flex max-w-3xl flex-wrap items-center justify-between gap-3 print:hidden">
        <p className="text-base font-semibold text-slate-900">Solar Pixel</p>
        <ReportActions cardUrl={`/report/${token}/card`} />
      </div>
      <div className="mx-auto max-w-3xl print:max-w-none">
        <ReportView data={data} />
      </div>
    </main>
  );
}
