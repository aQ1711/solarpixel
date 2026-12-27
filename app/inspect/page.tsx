import type { Metadata } from "next";
import { Suspense } from "react";
import InspectClient from "./InspectClient";

export const metadata: Metadata = {
  title: "Field Inspection",
  robots: { index: false, follow: false },
};

export default function InspectPage() {
  return (
    <Suspense fallback={null}>
      <InspectClient />
    </Suspense>
  );
}
