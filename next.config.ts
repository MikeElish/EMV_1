import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["pdfkit", "exceljs"],
  async redirects() {
    return [
      { source: "/p", destination: "/shop", permanent: true },
      { source: "/shop/c/:path*", destination: "/shop/categories/:path*", permanent: true },
      { source: "/admin/crm/employees", destination: "/admin/employees", permanent: true },
    ];
  },
  async headers() {
    return [
      {
        source: "/shop",
        headers: [
          {
            key: "Link",
            value: "</videos/posters/splash-intro-poster-1920.webp>; rel=preload; as=image",
          },
        ],
      },
      {
        source: "/:path*",
        headers: [
          { key: "Link", value: "<https://mc.yandex.ru>; rel=preconnect" },
          { key: "Strict-Transport-Security", value: "max-age=86400; includeSubDomains" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
        ],
      },
    ];
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "20mb",
    },
    staleTimes: {
      dynamic: 30,
      static: 30,
    },
  },
};

export default nextConfig;
