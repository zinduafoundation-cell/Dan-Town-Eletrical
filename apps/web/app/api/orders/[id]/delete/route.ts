import { NextResponse } from "next/server";

export async function DELETE() {
  return NextResponse.json(
    { error: "Orders are retained for financial and audit history. Cancel eligible unpaid orders instead." },
    { status: 410 }
  );
}
