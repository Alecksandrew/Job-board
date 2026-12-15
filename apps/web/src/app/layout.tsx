import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Job Board",
  description: "Plataforma de vagas — página inicial provisória.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body className="min-h-screen bg-slate-950 text-slate-100 antialiased">{children}</body>
    </html>
  );
}
