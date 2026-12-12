import { notFound } from "next/navigation";
import "@fontsource-variable/manrope";
import "@fontsource-variable/roboto-condensed";
import "../base.css";
import "@enix/ui/theme.css";
import "../../site/site.css";
import { locales } from "../../site/routes";

export const dynamicParams = false;
export const generateStaticParams = () => locales.map((locale) => ({ locale }));
export default async function Layout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (locale !== "ru" && locale !== "en") notFound();
  return (
    <html lang={locale}>
      <body>{children}</body>
    </html>
  );
}
