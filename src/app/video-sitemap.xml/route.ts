import { NextResponse } from "next/server";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";

export async function GET() {
  const video = {
    loc: `${SITE_URL}/shop`,
    thumbnail: `${SITE_URL}/videos/posters/splash-intro-poster-1920.webp`,
    title: "EMV — запчасти для спецтехники",
    description:
      "Каталог запчастей для погрузчиков, экскаваторов, складской, дорожной и сельскохозяйственной техники. Доставка по России.",
    content: `${SITE_URL}/videos/shop-hero-reel.mp4`,
    uploadDate: "2026-11-18",
  };

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">
  <url>
    <loc>${escapeXml(video.loc)}</loc>
    <video:video>
      <video:thumbnail_loc>${escapeXml(video.thumbnail)}</video:thumbnail_loc>
      <video:title>${escapeXml(video.title)}</video:title>
      <video:description>${escapeXml(video.description)}</video:description>
      <video:content_loc>${escapeXml(video.content)}</video:content_loc>
      <video:publication_date>${video.uploadDate}</video:publication_date>
    </video:video>
  </url>
</urlset>`;

  return new NextResponse(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
