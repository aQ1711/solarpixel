import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ReportView } from "@/components/inspections/ReportView";
import { getInspectionByReportToken } from "@/lib/inspections/server";
import { scoreInspection } from "@/lib/inspections/scoring";
import { SiteHeader } from "@/components/SiteHeader";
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

  const wa = process.env.NEXT_PUBLIC_WHATSAPP_BUSINESS_NUMBER || "923000000000";
  const waMessage = `Assalam o Alaikum! I'm reviewing my Solar Pixel inspection report (Ticket ${data.ticketCode}) and would like to discuss it.`;

  return (
    <div className="min-h-dvh bg-stone-50 print:bg-white">
      {/* Same glass bar as the quotation page; screen only, the printed report carries its own branding. */}
      <div className="sticky top-0 z-30 print:hidden">
        <SiteHeader />
      </div>
      <main className="px-4 pb-10 pt-5 print:p-0 sm:px-6">
        <div className="mx-auto max-w-5xl print:max-w-none">
          <div className="mb-4 flex items-center justify-end print:hidden">
            <ReportActions cardUrl={`/report/${token}/card`} ticketCode={data.ticketCode} />
          </div>
          <ReportView data={data} whatsappHref={`https://wa.me/${wa}?text=${encodeURIComponent(waMessage)}`} />
        </div>
      </main>
    </div>
  );
}
