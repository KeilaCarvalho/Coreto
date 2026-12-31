import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { Suspense } from "react";
import { CarregandoNavegacao } from "@/components/carregando-navegacao";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--fonte-carregada", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Sistema Coreto", template: "%s · Sistema Coreto" },
  openGraph: { title: "Sistema Coreto", description: "Sistema de gestão da Coreto", siteName: "Sistema Coreto" },
  description: "Sistema de gestão da Coreto",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#e4ebe9" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={jakarta.variable}>
      <body>
        <Suspense fallback={null}><CarregandoNavegacao /></Suspense>
        {children}
      </body>
    </html>
  );
}
