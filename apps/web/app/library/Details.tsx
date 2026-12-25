import { useState, type ReactNode } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  LockKeyhole,
  NotebookPen,
} from "lucide-react";
import { Button } from "@enix/ui";
import type { Exercise } from "@enix/api-client";
import { libraryText, type Locale } from "@enix/i18n";
import { Motion } from "./Motion";
import { hasDiagram } from "./media";

export function labels(keys: string[], dictionary: Record<string, string>) {
  return keys.map((k) => dictionary[k] ?? k).join(", ");
}
export function Details({
  item,
  exercises,
  locale,
  initialNote,
  draft,
  setDraft,
  change,
  save,
  feedback,
  busy,
  blocked,
}: {
  item: Exercise;
  exercises: Exercise[];
  locale: Locale;
  initialNote: string;
  draft: string;
  setDraft: (value: string) => void;
  change: (id: string) => void;
  save: (note: string) => void;
  feedback: ReactNode;
  busy: boolean;
  blocked: boolean;
}) {
  const t = libraryText[locale];
  const text = draft;
  const [last, setLast] = useState<string | null>(null);
  const { steps, mistakes } = item[locale];
  const alternatives = exercises.filter((e) =>
    item.alternatives.includes(e.id),
  );
  const changed = text.trim() !== initialNote;
  return (
    <div className="exercise-detail">
      <div>
        {hasDiagram(item) && (
          <Motion locale={locale} media={item.media} name={item[locale].name} />
        )}
        {item.custom && (
          <p className="custom-badge">
            <LockKeyhole size={15} />
            {t.personal}
          </p>
        )}
        <dl className="exercise-meta">
          <div>
            <dt>{t.primary}</dt>
            <dd>{labels(item.primary, t.muscles)}</dd>
          </div>
          {item.secondary.length > 0 && (
            <div>
              <dt>{t.secondary}</dt>
              <dd>{labels(item.secondary, t.muscles)}</dd>
            </div>
          )}
          <div>
            <dt>{t.equipment}</dt>
            <dd>{labels(item.equipment, t.equipmentNames)}</dd>
          </div>
          <div>
            <dt>{t.movement}</dt>
            <dd>{labels([item.movement], t.movements)}</dd>
          </div>
          <div>
            <dt>{t.load}</dt>
            <dd data-library-load={item.load}>
              {labels([item.load], t.loads)}
            </dd>
          </div>
        </dl>
      </div>
      <div className="exercise-guide">
        {!!steps.length && (
          <section>
            <h3>{item.custom ? t.description : t.details}</h3>
            <ol>
              {steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          </section>
        )}
        {!!mistakes.length && (
          <section>
            <h3>{t.mistakes}</h3>
            <ul>
              {mistakes.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          </section>
        )}
        {item.source.startsWith("https://") && (
          <a href={item.source} rel="noreferrer" target="_blank">
            {t.source} · {new URL(item.source).hostname.replace(/^www\./, "")}{" "}
            <ArrowUpRight size={15} />
          </a>
        )}
        {alternatives.map((e) => (
          <button
            type="button"
            className="exercise-alt"
            disabled={busy}
            onClick={() => change(e.id)}
            key={e.id}
          >
            <span>
              <small>
                {t.alternatives} · {labels([e.load], t.loads)}
              </small>
              {e[locale].name}
            </span>
            <ArrowRight size={18} />
          </button>
        ))}
        <form
          className="note-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!blocked && changed) {
              setLast(text.trim());
              setDraft(text.trim());
              save(text.trim());
            }
          }}
        >
          <label className="field">
            <span>
              <NotebookPen size={16} />
              {t.note}
            </span>
            <textarea
              rows={3}
              name="note"
              maxLength={2000}
              value={text}
              placeholder={t.placeholder}
              disabled={busy}
              onChange={(e) => {
                setLast(null);
                setDraft(e.target.value);
              }}
            />
          </label>
          {feedback}
          {last !== null && !busy && !changed && last === initialNote && (
            <p className="lib-success" role="status">
              {last ? t.saved : t.deleted}
            </p>
          )}
          <Button
            variant="outline"
            type="submit"
            disabled={blocked || !changed}
          >
            {busy
              ? t.saving
              : text.trim() || !initialNote
                ? t.saveNote
                : t.clear}
          </Button>
        </form>
      </div>
    </div>
  );
}
