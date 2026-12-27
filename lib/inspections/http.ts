import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { InspectionError } from "@/lib/inspections/server";

export function inspectionErrorResponse(label: string, err: unknown): NextResponse {
  if (err instanceof ZodError) {
    return NextResponse.json({ error: err.issues[0]?.message ?? "Please check the form and try again." }, { status: 400 });
  }
  if (err instanceof InspectionError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error(`[${label}]`, err);
  return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}
