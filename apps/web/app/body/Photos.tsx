"use client";
import { useEffect, useRef, useState } from "react";
import {
  CalendarDays,
  Eye,
  EyeOff,
  ImagePlus,
  LockKeyhole,
  Trash2,
} from "lucide-react";
import {
  AccountError,
  changeBodyPhoto,
  readBodyPhoto,
  uploadBodyPhoto,
  type BodyBook,
  type BodyPhoto,
  type PhotoChange,
  type PhotoUpload,
  type Profile,
} from "@enix/api-client";
import { libraryText, photoText } from "@enix/i18n";
import { Button, Field, Notice, Panel, Sheet } from "@enix/ui";
import { preparePhoto } from "./pixels";
import "./photos.css";

type Props = {
  book: BodyBook;
  profile: Profile;
  today: string;
  onBook: (book: BodyBook) => void;
  onBusy?: (value: boolean) => void;
  recheck: () => void;
  reload: () => void;
};
type Edit =
  { action: "add" } | { action: "editDate" | "delete"; photo: BodyPhoto };
type Change = PhotoChange | PhotoUpload;
type Prepared = Awaited<ReturnType<typeof preparePhoto>>;
const auth = (e: unknown) =>
  e instanceof AccountError &&
  ([401, 403].includes(e.status) || e.code === "actor_changed");
const label = (p: Profile, d: string) =>
  new Intl.DateTimeFormat(p.locale, {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(d + "T00:00:00Z"));

function Picture({ file, alt }: { file: Blob; alt: string }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const image = ref.current!;
    const url = URL.createObjectURL(file);
    image.src = url;
    return () => {
      image.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
  }, [file]);
  return <img ref={ref} className="progress-photo" alt={alt} />;
}

function Viewer({
  profile,
  photo,
  recheck,
  reload,
}: Pick<Props, "profile" | "recheck" | "reload"> & { photo: BodyPhoto }) {
  const t = photoText[profile.locale];
  const [content, set] = useState<Blob | "error" | "missing" | null>(null);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    set(null);
    readBodyPhoto(profile.id, photo.id, controller.signal)
      .then((file) => {
        if (!controller.signal.aborted) set(file);
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        if (auth(e)) recheck();
        set(
          e instanceof AccountError && [404, 409].includes(e.status)
            ? "missing"
            : "error",
        );
      });
    return () => controller.abort();
  }, [profile.id, photo.id, recheck, attempt]);
  if (!content) return <Notice kind="loading">{t.loading}</Notice>;
  if (content === "error" || content === "missing")
    return (
      <Notice kind="error">
        {content === "missing" ? t.conflict : t.failed}
        <Button
          onClick={() =>
            content === "missing" ? reload() : retry(attempt + 1)
          }
        >
          {content === "missing" ? t.reload : t.retry}
        </Button>
      </Notice>
    );
  return (
    <Picture
      file={content}
      alt={t.title + " · " + label(profile, photo.date)}
    />
  );
}

function Editor({
  edit,
  base,
  close,
  profile,
  today,
  recheck,
  onBook,
  onBusy,
  reload,
}: Props & {
  edit: Edit;
  base: number;
  close: () => void;
}) {
  const t = photoText[profile.locale];
  const [date, setDate] = useState(
    edit.action === "add" ? today : edit.photo.date,
  );
  const [file, select] = useState<Prepared | null>(null);
  const [preparing, decode] = useState(false);
  const [pending, lock] = useState(false);
  const [retry, remember] = useState<Change | null>(null);
  const [issue, warn] = useState<
    "conflict" | "format" | "invalid" | "lost" | "busy" | null
  >(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const busy = pending || preparing;
  const frozen = busy || !!retry || issue === "conflict";
  function dismiss() {
    close();
    if (retry || issue === "conflict") reload();
  }
  async function prepare(original: File) {
    select(null);
    warn(null);
    decode(true);
    try {
      const prepared = await preparePhoto(original);
      if (mounted.current) select(prepared);
    } catch {
      if (mounted.current) warn("format");
    } finally {
      if (mounted.current) decode(false);
    }
  }
  function submit() {
    if (busy || issue === "conflict") return;
    if (retry) return void send(retry);
    const id = { operationId: crypto.randomUUID(), baseRevision: base };
    if (edit.action === "add") {
      if (!file) return;
      const { width, height, rgb } = file;
      void send({ ...id, date, width, height, rgb });
    } else
      void send({
        ...id,
        action: edit.action,
        id: edit.photo.id,
        date: edit.action === "delete" ? null : date,
      });
  }
  async function send(command: Change) {
    warn(null);
    lock(true);
    onBusy?.(true);
    try {
      const next = await ("rgb" in command
        ? uploadBodyPhoto(profile.id, command)
        : changeBodyPhoto(profile.id, command));
      if (mounted.current) {
        onBook(next);
        close();
      }
    } catch (e) {
      if (!mounted.current) return;
      if (auth(e)) {
        close();
        recheck();
        return;
      }
      const code = e instanceof AccountError ? e.status : 0;
      if ([404, 409].includes(code)) warn("conflict");
      else if ([400, 413, 422].includes(code)) {
        remember(null);
        warn("invalid");
      } else {
        remember(command);
        warn(code === 429 ? "busy" : "lost");
      }
    } finally {
      if (mounted.current) {
        lock(false);
        onBusy?.(false);
      }
    }
  }
  const adding = edit.action === "add";
  const removing = edit.action === "delete";
  return (
    <Sheet
      theme={profile.theme}
      locale={profile.locale}
      label={libraryText[profile.locale].close}
      title={adding ? t.add : removing ? t.remove : t.edit}
      onClose={dismiss}
      busy={pending}
    >
      <form
        className="photo-form"
        data-photo-editor={edit.action}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {adding ? (
          <>
            <p>{t.rules}</p>
            <label className="btn outlined photo-file">
              <ImagePlus size={18} />
              {file ? t.replace : t.choose}
              <input
                type="file"
                data-photo-file
                accept="image/jpeg,image/png"
                disabled={frozen}
                onChange={(event) => {
                  const original = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (original) void prepare(original);
                }}
              />
            </label>
            {preparing && <Notice kind="loading">{t.decoding}</Notice>}
            {file && <Picture file={file.preview} alt={t.preview} />}
            <p>{t.note}</p>
          </>
        ) : (
          <strong>
            {label(profile, edit.photo.date)} · {edit.photo.width} ×{" "}
            {edit.photo.height}
          </strong>
        )}
        {removing ? (
          <p>{t.question}</p>
        ) : (
          <Field
            label={t.date}
            type="date"
            data-photo-date
            required
            value={date}
            min="1970-01-01"
            max="9998-12-31"
            disabled={frozen}
            onChange={(e) => setDate(e.target.value)}
          />
        )}
        {issue && (
          <Notice kind="error">
            <span data-photo-error={issue}>{t[issue]}</span>
          </Notice>
        )}
        {issue !== "conflict" && (
          <Button
            data-photo-submit
            type="submit"
            disabled={busy || (adding && !file)}
            variant={removing ? "outline" : "primary"}
          >
            {pending
              ? t.working
              : retry
                ? t.retry
                : adding
                  ? t.upload
                  : removing
                    ? t.confirm
                    : t.save}
          </Button>
        )}
        {(issue === "conflict" || retry) && (
          <Button
            variant="outline"
            data-photo-reload
            disabled={busy}
            onClick={() => {
              close();
              reload();
            }}
          >
            {t.reload}
          </Button>
        )}
        <Button
          variant="quiet"
          data-photo-cancel
          disabled={pending}
          onClick={dismiss}
        >
          {t.cancel}
        </Button>
      </form>
    </Sheet>
  );
}

export function Photos(props: Props) {
  const { profile, book, recheck, reload } = props;
  const t = photoText[profile.locale];
  const [shown, show] = useState<string | null>(null);
  const [editor, open] = useState<{ edit: Edit; base: number } | null>(null);
  function begin(edit: Edit) {
    open({ edit, base: book.revision });
  }
  const sorted = [...book.photos].sort(
    (a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id),
  );
  return (
    <section className="progress-photos" data-photos>
      <Panel className="photo-head">
        <div>
          <h2>{t.title}</h2>
          <p>
            <LockKeyhole size={15} />
            {t.privacy}
          </p>
        </div>
        {book.photosEnabled && (
          <Button data-photo-add onClick={() => begin({ action: "add" })}>
            <ImagePlus size={18} />
            {t.add}
          </Button>
        )}
        {!book.photosEnabled && <p data-photos-disabled>{t.disabled}</p>}
      </Panel>
      {!sorted.length && <p data-photos-empty>{t.empty}</p>}
      {sorted.map((photo) => {
        const visible = shown === photo.id && book.photosEnabled;
        return (
          <Panel className="photo-item" data-photo={photo.id} key={photo.id}>
            <div className="photo-line">
              <div>
                <h3>{label(profile, photo.date)}</h3>
                <p>
                  {photo.width} × {photo.height} px
                </p>
              </div>
              {book.photosEnabled && (
                <Button
                  variant="outline"
                  aria-expanded={visible}
                  data-photo-toggle
                  onClick={() => show(visible ? null : photo.id)}
                >
                  {visible ? <EyeOff size={17} /> : <Eye size={17} />}
                  {visible ? t.hide : t.show}
                </Button>
              )}
            </div>
            {visible && (
              <Viewer
                photo={photo}
                profile={profile}
                recheck={recheck}
                reload={reload}
              />
            )}
            <div className="photo-tools">
              <Button
                variant="quiet"
                data-photo-edit
                onClick={() => begin({ action: "editDate", photo })}
              >
                <CalendarDays size={17} />
                {t.edit}
              </Button>
              <Button
                variant="quiet"
                data-photo-delete
                onClick={() => begin({ action: "delete", photo })}
              >
                <Trash2 size={17} />
                {t.remove}
              </Button>
            </div>
          </Panel>
        );
      })}
      {editor && <Editor {...props} {...editor} close={() => open(null)} />}
    </section>
  );
}
