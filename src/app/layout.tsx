import type { Metadata } from "next";
import "./globals.css";
import { getCurrentUser } from "@/lib/auth";
import { getLocale, getMessages } from "@/i18n";

export async function generateMetadata(): Promise<Metadata> {
  const user = await getCurrentUser().catch(() => null);
  const locale = await getLocale(user?.preferredLocale);
  const m = getMessages(locale);

  return {
    title: {
      template: `%s — ${m.brand}`,
      default: `${m.brand} — LMS`,
    },
    description:
      locale === "es"
        ? "Plataforma LMS bilingüe (ES/EN) accesible WCAG 2.1 AA con Video Studio, IA Gemini y Google Workspace."
        : "WCAG 2.1 AA accessible bilingual (ES/EN) LMS platform with Video Studio, Gemini AI, and Google Workspace.",
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await getCurrentUser().catch(() => null);
  const locale = await getLocale(user?.preferredLocale);

  return (
    <html lang={locale}>
      <head>
        <meta name="color-scheme" content="light dark" />
      </head>
      <body>{children}</body>
    </html>
  );
}
