import type {
  ImportCommit,
  ImportMapping,
  ImportReport,
  ImportRequest,
  ImportSet,
} from "@enix/api-client";
import { transferText, scheduleText, type Locale } from "@enix/i18n";
export type Problem = keyof typeof transferText.ru.errors;
export type Checked = { input: ImportRequest; report: ImportReport };
export type Upload = { name: string; csv: string };
export type TransferMode = "load" | "preview" | "commit" | "export";
export const maxBytes = 1024 * 1024;
type Decoded = { file: Upload; error: null } | { file: null; error: Problem };
export async function decode(
  source: Pick<File, "name" | "type" | "size" | "arrayBuffer">,
): Promise<Decoded> {
  if (source.size === 0) return { file: null, error: "empty" };
  if (source.size > maxBytes) return { file: null, error: "size" };
  const mime = source.type.toLowerCase().split(";")[0] ?? "";
  if (
    !/\.csv$/i.test(source.name) ||
    ![
      "",
      "text/csv",
      "text/plain",
      "application/csv",
      "application/vnd.ms-excel",
      "application/octet-stream",
      "text/comma-separated-values",
    ].includes(mime)
  )
    return { file: null, error: "file" };
  try {
    const bytes = await source.arrayBuffer();
    if (bytes.byteLength > maxBytes) return { file: null, error: "size" };
    const csv = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (!csv.trim()) return { file: null, error: "empty" };
    if (/[^\P{Cc}\t\r\n]/u.test(csv) || csv.startsWith("%PDF-"))
      return { file: null, error: "file" };
    return { file: { name: source.name, csv }, error: null };
  } catch {
    return { file: null, error: "file" };
  }
}
export function remap(
  mappings: ImportMapping[],
  name: string,
  exerciseId: string,
): ImportMapping[] {
  const retained = mappings.filter((m) => m.name !== name);
  return exerciseId ? [...retained, { name, exerciseId }] : retained;
}
export function counts(report: ImportReport) {
  const totals = { ready: 0, invalid: 0, duplicate: 0, imported: 0 };
  for (const w of report.workouts) totals[w.status]++;
  return totals;
}
export function beginCommit(
  id: string,
  preview: Checked | null,
  confirmed: boolean,
): ImportCommit | null {
  if (!preview || !confirmed) return null;
  const { input, report } = preview;
  if (
    !input.csv ||
    !report.previewId ||
    id !== report.userId ||
    report.unit !== input.unit ||
    report.timeZone !== input.timeZone ||
    !counts(report).ready ||
    counts(report).imported
  )
    return null;
  return {
    operationId: crypto.randomUUID(),
    previewId: report.previewId,
    input,
  };
}
export function dateLabel(
  iso: string | null,
  timeZone: string,
  locale: Locale,
) {
  if (!iso || !Number.isFinite(Date.parse(iso)))
    return transferText[locale].noDate;
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}
export function setText(row: ImportSet, unit: "kg" | "lb", locale: Locale) {
  const t = transferText[locale],
    s = scheduleText[locale];
  return [
    row.warmup ? s.warmup : s.work,
    row.weight !== null &&
      row.weight.toLocaleString(locale, { maximumFractionDigits: 3 }) +
        " " +
        s[unit],
    row.reps !== null && row.reps + " " + s.reps,
    row.durationSeconds !== null && row.durationSeconds + " " + t.seconds,
    row.distanceMeters !== null &&
      row.distanceMeters.toLocaleString(locale, { maximumFractionDigits: 3 }) +
        " " +
        t.meters,
  ]
    .filter(Boolean)
    .join(" · ");
}
export function failureOf(
  mode: TransferMode,
  status: number,
  code?: string,
): Problem {
  if (
    status === 401 ||
    status === 403 ||
    code === "actor_changed" ||
    (mode === "load" && status === 409)
  )
    return "access";
  if (status === 429) return "busy";
  if (mode === "load") return "load";
  if (mode === "export") {
    if (status === 413) return "archiveSize";
    if (code === "media_unavailable") return "media";
    return status === 400 ? "password" : "archive";
  }
  if (status === 413) return "tooLarge";
  if (status === 409) return "stale";
  if (code === "unknown_format") return "unknown";
  if (code === "invalid_csv") return "invalid";
  if (status === 400) return "request";
  return mode === "commit" ? "unconfirmed" : "preview";
}
