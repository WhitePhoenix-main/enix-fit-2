import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, FileSpreadsheet } from "lucide-react";
import {
  AccountError,
  commitImport,
  getLibrary,
  previewImport,
  type Exercise,
  type ImportCommit,
  type ImportMapping,
  type ImportReport,
  type ImportRequest,
  type Profile,
} from "@enix/api-client";
import { transferText, scheduleText } from "@enix/i18n";
import { Button, Notice, Panel } from "@enix/ui";
import { timeZones } from "../account/calendar";
import { Report, Matching } from "./Report";
import {
  beginCommit,
  counts,
  decode,
  failureOf,
  remap,
  type Upload,
  type Checked,
  type Problem,
} from "./transferModel";

type Props = { profile: Profile; deny: () => void; sync: () => void };
type Step = "reading" | "checking" | "saving";

function ImportFile({
  profile,
  deny,
  sync,
  exercises,
  reset,
}: Props & { exercises: Exercise[]; reset: () => void }) {
  const { id, locale } = profile,
    t = transferText[locale],
    s = scheduleText[locale];
  const [file, select] = useState<Upload | null>(null);
  const [timeZone, zone] = useState(profile.timeZone);
  const zones = useMemo(() => timeZones(profile.timeZone), [profile.timeZone]);
  const [unit, changeUnit] = useState<ImportRequest["unit"]>(profile.unit);
  const [consent, agree] = useState(false);
  const [confirmed, confirm] = useState(false);
  const [movements, setMovements] = useState<string[]>([]);
  const [mappings, map] = useState<ImportMapping[]>([]);
  const [checked, show] = useState<Checked | null>(null);
  const [pending, retain] = useState<ImportCommit | null>(null);
  const [finished, finish] = useState<ImportReport | null>(null);
  const [problem, fail] = useState<Problem | null>(null);
  const [busy, wait] = useState<Step | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const current = useRef<AbortController | null>(null);
  const locked = !!busy || !!pending;
  const report = finished ?? checked?.report;
  useEffect(() => () => current.current?.abort(), []);
  function start(step: Step) {
    if (current.current) return null;
    const controller = new AbortController();
    current.current = controller;
    fail(null);
    wait(step);
    return controller.signal;
  }
  function end(signal: AbortSignal) {
    if (signal.aborted) return;
    current.current = null;
    wait(null);
  }
  function invalidate() {
    show(null);
    confirm(false);
    fail(null);
  }
  async function pick(selected: File) {
    const signal = start("reading");
    if (!signal) return;
    invalidate();
    select(null);
    agree(false);
    setMovements([]);
    map([]);
    const result = await decode(selected);
    if (signal.aborted) return;
    select(result.file);
    fail(result.error);
    end(signal);
  }
  async function preview() {
    if (!file || !consent || locked) return;
    const signal = start("checking");
    if (!signal) return;
    invalidate();
    const body: ImportRequest = { csv: file.csv, timeZone, unit, mappings };
    try {
      const report = await previewImport(id, body, signal);
      if (signal.aborted) return;
      if (report.userId !== id) return deny();
      if (
        report.timeZone !== body.timeZone ||
        report.unit !== body.unit ||
        !report.previewId
      )
        return fail("preview");
      setMovements(report.movements);
      show({ input: body, report });
    } catch (e: unknown) {
      if (signal.aborted) return;
      const reason =
        e instanceof AccountError
          ? failureOf("preview", e.status, e.code)
          : "preview";
      if (reason === "access") return deny();
      fail(reason);
    } finally {
      end(signal);
    }
  }
  async function commit() {
    if (busy || !consent) return;
    const request = pending ?? beginCommit(id, checked, confirmed);
    if (!request) return;
    const signal = start("saving");
    if (!signal) return;
    try {
      const report = await commitImport(id, request);
      if (signal.aborted) return;
      if (report.userId !== id) return deny();
      if (
        report.previewId !== request.previewId ||
        report.unit !== request.input.unit ||
        report.timeZone !== request.input.timeZone ||
        counts(report).ready
      )
        throw new Error();
      retain(null);
      select(null);
      show(null);
      agree(false);
      confirm(false);
      setMovements([]);
      finish(report);
      sync();
    } catch (e: unknown) {
      if (signal.aborted) return;
      const reason =
        e instanceof AccountError
          ? failureOf("commit", e.status, e.code)
          : "unconfirmed";
      if (reason === "access") return deny();
      if (reason === "unconfirmed" || reason === "busy") {
        retain(request);
      } else {
        retain(null);
        invalidate();
      }
      fail(reason);
    } finally {
      end(signal);
    }
  }
  const error = problem && (
    <div data-transfer-error>
      <Notice kind="error">{t.errors[problem]}</Notice>
    </div>
  );
  const status = busy && (
    <p data-transfer-busy role="status">
      {t[busy]}
    </p>
  );
  const props = { locale, mappings, exercises };
  return (
    <>
      {!finished && (
        <>
          <Panel className="tf-stack">
            <h2>
              <FileSpreadsheet size={20} />
              {t.source}
            </h2>
            <p className="tf-sub">{t.fileLimits}</p>
            <div className="tf-chooser">
              <input
                ref={input}
                hidden
                type="file"
                accept=".csv,text/csv"
                data-transfer-file
                aria-label={t.file}
                disabled={locked}
                onChange={(event) => {
                  const selected = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (selected) void pick(selected);
                }}
              />
              <Button
                variant="outline"
                data-transfer-pick
                disabled={locked}
                onClick={() => input.current?.click()}
              >
                {file ? t.replace : t.choose}
              </Button>
              {file ? (
                <strong>
                  <bdi>{file.name}</bdi>
                </strong>
              ) : (
                <span data-transfer-empty className="tf-sub">
                  {t.empty}
                </span>
              )}
            </div>
            {!file && error}
            {busy === "reading" && status}
            <details className="tf-formats">
              <summary>
                {t.formats}
                <ChevronDown size={17} />
              </summary>
              <div className="tf-stack">
                {(["enix", "liftosaur", "fitnotes"] as const).map((format) => (
                  <div key={format} className="tf-notes">
                    <strong>{t.formatsList[format]}</strong>
                    <p className="tf-sub">{t[format]}</p>
                  </div>
                ))}
                <p className="tf-sub">{t.unsupported}</p>
              </div>
            </details>
            <div className="tf-fields">
              <label className="field">
                {t.unit}
                <select
                  value={unit}
                  data-transfer-unit
                  disabled={locked}
                  onChange={(event) => {
                    invalidate();
                    changeUnit(event.target.value === "lb" ? "lb" : "kg");
                  }}
                >
                  <option value="kg">{s.kg}</option>
                  <option value="lb">{s.lb}</option>
                </select>
              </label>
              <label className="field">
                {t.zone}
                <select
                  value={timeZone}
                  data-transfer-zone
                  disabled={locked}
                  onChange={(event) => {
                    invalidate();
                    zone(event.target.value);
                  }}
                >
                  {zones.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="tf-sub">{t.settings}</p>
            <label className="tf-check">
              <input
                type="checkbox"
                data-transfer-consent
                disabled={!file || locked}
                checked={consent}
                onChange={(event) => {
                  invalidate();
                  agree(event.target.checked);
                }}
              />
              {t.send}
            </label>
          </Panel>
          {!!movements.length && (
            <Matching
              {...props}
              {...{ movements }}
              disabled={locked}
              choose={(name, exerciseId) => {
                invalidate();
                map((rows) => remap(rows, name, exerciseId));
              }}
            />
          )}
          <div className="tf-stack">
            {!report && !problem && !!movements.length && (
              <p role="status" className="tf-sub">
                {t.recheckHint}
              </p>
            )}
            {file && !pending && error}
            {busy === "checking" && status}
            <Button
              data-transfer-preview
              variant={report ? "outline" : "primary"}
              disabled={!file || !consent || locked}
              onClick={preview}
            >
              {report || movements.length ? t.recheck : t.preview}
            </Button>
          </div>
        </>
      )}
      {report && <Report {...props} report={report} finished={!!finished} />}
      {checked && !!counts(checked.report).ready && (
        <Panel className="tf-stack">
          <h2>
            {t.notes} · {counts(checked.report).ready}
          </h2>
          <p>{t.verifyLoad}</p>
          <label className="tf-check">
            <input
              type="checkbox"
              data-transfer-confirm
              checked={confirmed}
              disabled={locked}
              onChange={(event) => confirm(event.target.checked)}
            />
            <span>
              {t.confirm} {checked.report.format === "fitnotes" && t.grouping}
            </span>
          </label>
          {pending && error}
          {busy === "saving" && status}
          {pending ? (
            <Button data-transfer-resend onClick={commit} disabled={!!busy}>
              {t.retry}
            </Button>
          ) : (
            <Button
              data-transfer-commit
              onClick={commit}
              disabled={!confirmed || locked}
            >
              {t.commit} · {counts(checked.report).ready}
            </Button>
          )}
        </Panel>
      )}
      {finished && (
        <div className="tf-actions">
          <Button data-transfer-again onClick={reset}>
            {t.again}
          </Button>
          <a className="tf-link" href="#workout">
            {t.history}
          </a>
        </div>
      )}
    </>
  );
}
export function Importer(props: Props) {
  const { profile, deny } = props,
    t = transferText[profile.locale];
  const [exercises, load] = useState<Exercise[] | null>(null);
  const [error, fail] = useState<Problem | null>(null);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    fail(null);
    load(null);
    void getLibrary(profile.id, signal)
      .then((book) => {
        if (signal.aborted) return;
        if (book.userId !== profile.id) return deny();
        load(book.exercises);
      })
      .catch((e: unknown) => {
        if (signal.aborted) return;
        const reason =
          e instanceof AccountError
            ? failureOf("load", e.status, e.code)
            : "load";
        if (reason === "access") return deny();
        fail(reason);
      });
    return () => controller.abort();
  }, [attempt, profile.id, deny]);
  const reset = () => {
    load(null);
    retry((n) => n + 1);
  };
  return error ? (
    <div data-transfer-error>
      <Notice kind="error">
        {t.errors[error]}
        <Button variant="outline" data-transfer-retry onClick={reset}>
          {t.retry}
        </Button>
      </Notice>
    </div>
  ) : exercises ? (
    <ImportFile {...props} {...{ exercises, reset }} />
  ) : (
    <div data-transfer-loading>
      <Notice kind="loading">{t.loading}</Notice>
    </div>
  );
}
