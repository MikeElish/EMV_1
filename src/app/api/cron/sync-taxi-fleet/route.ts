import { NextResponse } from "next/server";
import { syncYandexFleetOrders } from "@/lib/yandex-fleet-orders";
import { recalculateTaxiOrderDeductions } from "@/actions/admin/taxi-logistics";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const url = new URL(request.url);
    if (url.searchParams.get("secret") !== secret) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }
  }
  try {
    const result = await syncYandexFleetOrders();
    await recalculateTaxiOrderDeductions();
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Ошибка синхронизации" },
      { status: 500 }
    );
  }
}
