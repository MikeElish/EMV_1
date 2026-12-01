import { NextResponse } from "next/server";
import { cancelStaleOrders } from "@/lib/auto-cancel-orders";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const url = new URL(request.url);
  const token = url.searchParams.get("token");
  if (secret && token !== secret) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }
  try {
    const cancelled = await cancelStaleOrders();
    return NextResponse.json({ ok: true, cancelled });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
