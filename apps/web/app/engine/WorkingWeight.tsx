import { useState } from "react";
import type {
  EngineBook,
  EngineCard,
  EngineCommand,
  Profile,
  ProgramView,
} from "@enix/api-client";
import { engineText, libraryText } from "@enix/i18n";
import { Button, Sheet } from "@enix/ui";
import { currentRule, engineCommand } from "./engineModel";
import { mass } from "./EngineResult";

type Props = {
  profile: Profile;
  program: ProgramView;
  book?: EngineBook;
  busy: boolean;
  onCommand: (command: EngineCommand) => void;
};

// Eligibility, the performed revision and the change to the personal plan are
// all determined by the API. A decision to use a weight once is never consent.
export function WorkingWeight({
  profile,
  program,
  book,
  busy,
  onCommand,
}: Props) {
  const [confirm, ask] = useState<{
    id: string;
    revision: number;
    weight: number;
    version: number;
  } | null>(null);
  if (!book || book.userId !== profile.id) return null;
  const { locale, theme } = profile;
  const t = engineText[locale];
  const activeBook = book;
  const cards = activeBook.cards.filter(
    (card) =>
      card.reference.programId === program.id &&
      card.decision === "applied" &&
      card.sessionId &&
      card.acceptedWeight != null &&
      !card.restricted &&
      !card.expiredReason &&
      card.result.status === "suggest" &&
      card.result.reason === "increase" &&
      (card.result.ruleVersion === currentRule ||
        card.baseline?.status === "saved") &&
      card.unit === program.plan.unit &&
      card.baseline?.programVersion === program.version,
  );
  function row(card: EngineCard) {
    const { baseline, acceptedWeight, result } = card;
    if (
      !baseline ||
      acceptedWeight == null ||
      result.originalWeight == null ||
      acceptedWeight <= result.originalWeight ||
      baseline.sessionRevision < 1
    )
      return null;
    const day = program.plan.blocks
      .flatMap((b) => b.days)
      .find((d) =>
        d.items.some(
          (i) => i.id === card.itemId && i.exerciseId === card.exerciseId,
        ),
      );
    if (!day) return null;
    const saved = baseline.status === "saved";
    const weight = mass(acceptedWeight, card.unit, locale);
    const before = mass(result.originalWeight, card.unit, locale);
    const name = locale === "ru" ? card.nameRu : card.nameEn;
    const description = (
      <>
        <p>
          {day.name} · {name}
        </p>
        <strong className="working-weight">
          {before} → {weight}
        </strong>
        {result.load && <small>{libraryText[locale].loads[result.load]}</small>}
      </>
    );
    return (
      <section
        key={card.id}
        data-base={baseline.status}
        className="base-decision"
      >
        <h3>{saved ? t.baseSaved : t.afterIncrease}</h3>
        {description}
        {saved ? (
          <p role="status">
            {t.version} {baseline.programVersion} · {t.baseNote}
          </p>
        ) : (
          <>
            <p>
              {t.base} · {before}
            </p>
            <Button
              variant="outline"
              data-open-base={card.id}
              disabled={busy}
              onClick={() =>
                ask({
                  id: card.id,
                  revision: baseline.sessionRevision,
                  weight: acceptedWeight,
                  version: program.version,
                })
              }
            >
              {t.setBase} · {weight.replace(" ", "\u00A0")}
            </Button>
            {confirm?.id === card.id &&
              confirm.weight === acceptedWeight &&
              confirm.version === program.version &&
              confirm.revision === baseline.sessionRevision && (
                <Sheet
                  busy={busy}
                  locale={locale}
                  theme={theme}
                  label={libraryText[locale].close}
                  title={t.baseQuestion}
                  onClose={() => ask(null)}
                >
                  <div className="base-confirm">
                    {description}
                    <p>{t.baseScope}</p>
                    <Button
                      data-confirm-base
                      disabled={busy}
                      onClick={() => {
                        ask(null);
                        onCommand(
                          engineCommand(activeBook, {
                            action: "saveBase",
                            cardId: card.id,
                            weight: acceptedWeight,
                            sourceRevision: baseline.sessionRevision,
                          }),
                        );
                      }}
                    >
                      {t.setBase} · {weight.replace(" ", "\u00A0")}
                    </Button>
                    <Button
                      data-cancel-base
                      variant="quiet"
                      onClick={() => ask(null)}
                    >
                      {t.keepBase} · {before.replace(" ", "\u00A0")}
                    </Button>
                  </div>
                </Sheet>
              )}
          </>
        )}
      </section>
    );
  }
  return <>{cards.map(row)}</>;
}
