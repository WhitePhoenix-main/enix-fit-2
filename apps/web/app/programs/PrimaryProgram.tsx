import { useState, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, Pin } from "lucide-react";
import {
  AccountError,
  setPrimaryProgram,
  type PrimaryProgramCommand,
  type Library,
  type ProgramBook,
} from "@enix/api-client";
import { adjustmentText, homeText, libraryText } from "@enix/i18n";
import { Button, Sheet, Notice } from "@enix/ui";
import type { AccountState } from "../account/session";
import "./primary.css";

export function PrimaryProgram({
  state,
  book,
  compact = false,
}: {
  state: AccountState;
  book: ProgramBook;
  compact?: boolean;
}) {
  const {
    profile,
    storage: { device, local },
  } = state;
  const { id, locale, theme } = profile!;
  const copy = homeText[locale],
    a = adjustmentText[locale];
  const client = useQueryClient(),
    key = ["programs", id] as const;
  const [open, show] = useState(false),
    [saving, wait] = useState(false);
  const lock = useRef(false);
  const [failed, setFailure] = useState<{
    retry?: PrimaryProgramCommand;
  } | null>(null);
  const current = book.programs.find((p) => p.id === book.primaryProgramId);
  if (book.userId !== id || (book.programs.length < 2 && !current)) return null;
  const blocked =
    state.offline ||
    state.localOnly ||
    !!local?.issue ||
    !!local?.data.queue.length;
  function refresh() {
    if (device) device.sync();
    else void client.invalidateQueries({ queryKey: key });
  }
  async function save(command: PrimaryProgramCommand) {
    if (lock.current || blocked) return;
    lock.current = true;
    wait(true);
    setFailure(null);
    try {
      const saved = await setPrimaryProgram(id, command);
      if (device) {
        if (!(await device.setPrimary(saved))) {
          device.sync();
          setFailure({});
          return;
        }
      } else {
        await client.cancelQueries({ queryKey: key });
        client.setQueryData<{ book: ProgramBook; library: Library }>(
          key,
          (cache) => {
            if (
              !cache ||
              cache.book.userId !== id ||
              (cache.book.primaryRevision ?? 0) > (saved.primaryRevision ?? 0)
            )
              return cache;
            return { ...cache, book: saved };
          },
        );
      }
      if ((saved.primaryProgramId ?? null) !== command.programId) {
        setFailure({});
        return;
      }
      show(false);
    } catch (e) {
      const status = e instanceof AccountError ? e.status : 0;
      if (
        status === 401 ||
        status === 403 ||
        (e instanceof AccountError && e.code === "actor_changed")
      ) {
        state.recheck();
        show(false);
        return;
      }
      setFailure([400, 404, 409].includes(status) ? {} : { retry: command });
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  function choice(programId: string | null, label: string) {
    const selected = (current?.id ?? null) === programId;
    return (
      <button
        type="button"
        className="primary-choice"
        data-select-primary={programId ?? "auto"}
        key={programId ?? "auto"}
        aria-pressed={selected}
        disabled={blocked || saving || !!failed}
        onClick={() => {
          if (selected) {
            show(false);
            return;
          }
          void save({
            programId,
            operationId: crypto.randomUUID(),
            baseRevision: book.primaryRevision ?? 0,
          });
        }}
      >
        <span>
          {label}
          {programId === null && <small>{copy.automatic}</small>}
        </span>
        {selected && <Check size={18} />}
      </button>
    );
  }
  return (
    <>
      <button
        type="button"
        className={compact ? "primary-select compact" : "primary-select"}
        data-primary-program={current?.id ?? "auto"}
        onClick={() => {
          setFailure(null);
          show(true);
        }}
      >
        <Pin
          size={16}
          aria-hidden="true"
          fill={current ? "currentColor" : "none"}
        />
        {compact ? (
          current ? (
            copy.change
          ) : (
            copy.pin
          )
        ) : (
          <span>
            {copy.primary} · <strong>{current?.plan.name ?? copy.auto}</strong>
          </span>
        )}
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <Sheet
          title={copy.primary}
          busy={saving}
          onClose={() => show(false)}
          locale={locale}
          theme={theme}
          label={libraryText[locale].close}
        >
          <div className="primary-options" aria-busy={saving}>
            <p>{copy.hint}</p>
            {blocked && <Notice kind="offline">{copy.sync}</Notice>}
            {failed && (
              <Notice kind="error">
                {failed.retry ? copy.retry : copy.refresh}
                {failed.retry && (
                  <Button
                    disabled={blocked || saving}
                    data-retry-primary
                    onClick={() => void save(failed.retry!)}
                  >
                    {a.retry}
                  </Button>
                )}
                <Button
                  disabled={blocked || saving}
                  variant="outline"
                  data-refresh-primary
                  onClick={() => {
                    refresh();
                    show(false);
                  }}
                >
                  {a.refresh}
                </Button>
              </Notice>
            )}
            {book.programs.map((p) => choice(p.id, p.plan.name))}
            {choice(null, copy.auto)}
          </div>
        </Sheet>
      )}
    </>
  );
}
