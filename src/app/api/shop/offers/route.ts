import { NextResponse } from "next/server";
import { getShopOffers } from "@/lib/supplier-offers";
import { sessionPriceTier } from "@/lib/customer-pricing";

export const runtime = "nodejs";

const MAX_IDS = 200;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ids = searchParams.get("ids")?.split(",").filter(Boolean) ?? [];
  if (ids.length === 0) return NextResponse.json({});
  if (ids.length > MAX_IDS) {
    return NextResponse.json({ error: `Too many ids, max ${MAX_IDS}` }, { status: 400 });
  }
  const tier = await sessionPriceTier();
  const offers = await getShopOffers(ids, tier);
  return NextResponse.json(offers);
}
