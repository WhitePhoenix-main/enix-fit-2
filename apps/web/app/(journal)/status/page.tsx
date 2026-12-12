"use client";

import { useState } from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { checkReady } from "@enix/api-client";
import { statusText, type Locale } from "@enix/i18n";
import { Button } from "@enix/ui";

function Status() {
  const [locale, setLocale] = useState<Locale>("ru");
  const t = statusText[locale];
  const query = useQuery({
    queryKey: ["api", "ready"],
    queryFn: checkReady,
    retry: false,
    networkMode: "always",
  });
  return (
    <main
      className="flex min-h-dvh items-center justify-center p-5"
      data-concept="carbon"
      data-theme="dark"
      lang={locale}
    >
      <section className="panel w-full max-w-md space-y-5">
        <div className="flex justify-between items-center">
          <strong>ENIX FIT</strong>
          <Button
            variant="quiet"
            onClick={() => setLocale(locale === "ru" ? "en" : "ru")}
          >
            {locale === "ru" ? "EN" : "RU"}
          </Button>
        </div>
        <h1 className="text-2xl font-bold">{t.title}</h1>
        <p role="status">
          {query.isFetching
            ? t.checking
            : query.isSuccess
              ? t.online
              : t.unavailable}
        </p>
        <Button
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          {t.retry}
        </Button>
      </section>
    </main>
  );
}
export default function Page() {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <Status />
    </QueryClientProvider>
  );
}
