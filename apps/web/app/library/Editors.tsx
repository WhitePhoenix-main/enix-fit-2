import { useState, type FormEvent, type ReactNode } from "react";
import { Button, Field, Notice } from "@enix/ui";
import type { Gym, NewGym, NewExercise } from "@enix/api-client";
import type { LibraryText } from "@enix/i18n";
import { Plus, Pencil, Trash2, MapPin } from "lucide-react";
import { weightSeries } from "./search";

export function options(
  items: Record<string, string>,
  disabled: string[] = [],
) {
  return Object.entries(items).map(([key, text]) => (
    <option key={key} value={key} disabled={disabled.includes(key)}>
      {text}
    </option>
  ));
}
type Props = {
  t: LibraryText;
  busy: boolean;
  feedback: ReactNode;
  blocked: boolean;
};
export function CreateExercise({
  t,
  busy,
  blocked,
  feedback,
  save,
}: Props & { save: (value: NewExercise) => void }) {
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const read = (key: string) => String(data.get(key) ?? "").trim();
    save({
      name: read("name"),
      muscle: read("muscle"),
      equipment: read("equipment"),
      movement: read("movement"),
      load: read("load"),
      instructions: read("instructions"),
    });
  }
  return (
    <form
      className="lib-editor carbon-form"
      aria-busy={busy}
      inert={busy}
      onSubmit={submit}
    >
      <p>{t.onlyYou}</p>
      <Field
        label={t.name}
        required
        maxLength={100}
        name="name"
        pattern={".*\\S.*"}
      />
      <label className="field">
        {t.muscle}
        <select name="muscle">{options(t.muscles)}</select>
      </label>
      <label className="field">
        {t.movement}
        <select name="movement" defaultValue="other">
          {options(t.movements)}
        </select>
      </label>
      <label className="field">
        {t.equipment}
        <select name="equipment">{options(t.equipmentNames)}</select>
      </label>
      <label className="field">
        {t.load}
        <select name="load">{options(t.loads)}</select>
      </label>
      <label className="field">
        {t.description}
        <textarea rows={3} name="instructions" maxLength={1200} />
      </label>
      {feedback}
      <Button disabled={blocked} type="submit">
        {busy ? t.saving : t.save}
      </Button>
    </form>
  );
}

type Row = { id: number; equipment: string; unit: string; series: string };
export function GymList({
  t,
  gyms,
  onEdit,
}: {
  t: LibraryText;
  gyms: Gym[];
  onEdit: (gym?: Gym) => void;
}) {
  return (
    <div className="lib-gyms">
      {gyms.map((g) => (
        <button
          type="button"
          className="gym-link"
          key={g.id}
          onClick={() => onEdit(g)}
        >
          <MapPin size={20} />
          <span>
            <b>{g.name}</b>
            <small>
              {g.items
                .map(
                  (i) =>
                    t.equipmentNames[
                      i.equipment as keyof typeof t.equipmentNames
                    ],
                )
                .join(", ")}
            </small>
          </span>
          <Pencil size={18} aria-label={t.edit} />
        </button>
      ))}
      <Button onClick={() => onEdit()}>
        <Plus size={19} />
        {t.newGym}
      </Button>
    </div>
  );
}

export function GymEditor({
  t,
  busy,
  blocked,
  feedback,
  gym,
  unit,
  save,
}: Props & { gym?: Gym; unit: string; save: (value: NewGym) => void }) {
  const [rows, setRows] = useState<Row[]>(
    () =>
      gym?.items.map((item, id) => ({
        id,
        equipment: item.equipment,
        unit: item.unit,
        series: item.weights.join(" "),
      })) ?? [{ id: 0, equipment: "dumbbell", unit, series: "" }],
  );
  const [invalid, setInvalid] = useState(false);
  const available = Object.keys(t.equipmentNames).filter((e) => e !== "none");
  const selected = rows.map((r) => r.equipment);
  const next = available.find((e) => !selected.includes(e));
  function change(id: number, patch: Partial<Row>) {
    setInvalid(false);
    setRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get("name") ?? "").trim();
    const items: NewGym["items"] = [];
    for (const row of rows) {
      const weights = weightSeries(row.series);
      if (!weights) {
        setInvalid(true);
        return;
      }
      items.push({ equipment: row.equipment, unit: row.unit, weights });
    }
    setInvalid(false);
    save({ name, items });
  }
  return (
    <form
      className="lib-editor carbon-form"
      aria-busy={busy}
      inert={busy}
      onSubmit={submit}
    >
      <Field
        label={t.gymName}
        defaultValue={gym?.name}
        name="name"
        maxLength={80}
        required
        pattern={".*\\S.*"}
      />
      <div>
        <h3>{t.available}</h3>
        <p>{t.weightHelp}</p>
      </div>
      {rows.map((row, index) => (
        <fieldset key={row.id} className="gym-item">
          <legend>
            {t.equipment} {index + 1}
          </legend>
          <label className="field">
            <select
              aria-label={t.equipment + " " + (index + 1)}
              value={row.equipment}
              onChange={(e) => change(row.id, { equipment: e.target.value })}
            >
              {options(
                Object.fromEntries(
                  available.map((key) => [
                    key,
                    t.equipmentNames[key as keyof typeof t.equipmentNames],
                  ]),
                ),
                selected.filter((k) => k !== row.equipment),
              )}
            </select>
          </label>
          <label className="field">
            <select
              value={row.unit}
              aria-label={t.unit + " " + (index + 1)}
              onChange={(e) => change(row.id, { unit: e.target.value })}
            >
              <option value="kg">{t.kg}</option>
              <option value="lb">{t.lb}</option>
            </select>
          </label>
          <button
            type="button"
            className="remove-item"
            aria-label={t.remove + " " + (index + 1)}
            disabled={rows.length === 1}
            onClick={() => {
              setInvalid(false);
              setRows(rows.filter((r) => r.id !== row.id));
            }}
          >
            <Trash2 size={17} />
          </button>
          <Field
            label={t.weights}
            name="weights"
            value={row.series}
            maxLength={700}
            autoComplete="off"
            placeholder="5 7.5 10"
            onChange={(e) => change(row.id, { series: e.target.value })}
          />
        </fieldset>
      ))}
      {next && (
        <Button
          variant="outline"
          onClick={() =>
            setRows([
              ...rows,
              {
                id: Math.max(...rows.map((r) => r.id)) + 1,
                equipment: next,
                unit,
                series: "",
              },
            ])
          }
        >
          <Plus size={18} />
          {t.addItem}
        </Button>
      )}
      {invalid && <Notice kind="error">{t.invalidWeights}</Notice>}
      {feedback}
      <Button type="submit" disabled={blocked}>
        {busy ? t.saving : t.save}
      </Button>
    </form>
  );
}
