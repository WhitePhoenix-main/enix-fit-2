import type { Profile } from "@enix/api-client";
import { accountText, homeText } from "@enix/i18n";
import { ArrowUpRight, CircleHelp } from "lucide-react";

export function HomeHelp({ profile }: { profile: Profile }) {
  const { theme, unit, locale } = profile;
  const t = accountText[locale];
  return (
    <details className="home-help" data-home-help>
      <summary>
        <CircleHelp size={17} />
        {homeText[locale].help}
      </summary>
      <p>{t.previewDescription}</p>
      <a
        href={
          "/demo?" +
          new URLSearchParams({
            concept: "carbon",
            theme,
            lang: locale,
            unit,
            screen: "workout",
          })
        }
      >
        {t.openDemo}
        <ArrowUpRight size={16} />
      </a>
    </details>
  );
}
