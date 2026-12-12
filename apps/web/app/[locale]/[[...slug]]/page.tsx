import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { pages, address, siteMap, origin } from "../../../site/routes";
import { Website } from "../../../site/Website";
import { Frame } from "../../../site/Frame";

type Props = { params: Promise<{ locale: string; slug?: string[] }> };
export const dynamicParams = false;
export const generateStaticParams = () =>
  pages.map((page) => ({ slug: page === "home" ? [] : [page] }));
async function resolve({ params }: Props) {
  const { locale, slug = [] } = await params;
  if (locale !== "en" && locale !== "ru") notFound();
  const page =
    slug.length === 0
      ? "home"
      : pages.find((p) => p !== "home" && p === slug[0]);
  if (!page || slug.length > 1) notFound();
  return { lang: locale, page } as const;
}
export async function generateMetadata(props: Props): Promise<Metadata> {
  const { lang, page } = await resolve(props);
  const [, heading, description] = siteMap[lang][page];
  const title = heading + " · Enix Fit",
    url = address(lang, page);
  return {
    title,
    description,
    robots: { index: false, follow: false },
    metadataBase: new URL(origin),
    alternates: {
      canonical: url,
      languages: { ru: address("ru", page), en: address("en", page) },
    },
    openGraph: {
      type: "website",
      title,
      description,
      url,
      siteName: "Enix Fit",
      locale: lang === "ru" ? "ru_RU" : "en_US",
      images: [
        {
          url: origin + "/carbon.webp",
          width: 1774,
          height: 887,
          alt: "Enix Fit",
        },
      ],
    },
  };
}
export default async function PublicPage(props: Props) {
  const input = await resolve(props);
  return (
    <Frame {...input}>
      <Website {...input} />
    </Frame>
  );
}
