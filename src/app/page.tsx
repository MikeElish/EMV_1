import type { Metadata } from "next";
import SplashPageClient from "@/components/SplashPageClient";

export const metadata: Metadata = {
  title: "EMV — запчасти для спецтехники и такси в Санкт-Петербурге",
  description:
    "EMV — группа компаний из Санкт-Петербурга: запчасти для спецтехники с доставкой по России и услуги такси.",
  alternates: { canonical: "/" },
  openGraph: {
    title: "EMV — запчасти для спецтехники и такси в Санкт-Петербурге",
    description:
      "EMV — группа компаний из Санкт-Петербурга: запчасти для спецтехники с доставкой по России и услуги такси.",
    url: "/",
    type: "website",
  },
};

export default function HomePage() {
  return <SplashPageClient />;
}
