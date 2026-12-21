import { NextResponse } from "next/server";

function historyRetentionResponse() {
  return NextResponse.json(
    { error: "Scheduled deletion is disabled; cancelled orders are retained for financial and audit history." },
    { status: 410 }
  );
}

export async function GET() {
  return historyRetentionResponse();
}

export async function POST() {
  return historyRetentionResponse();
}
