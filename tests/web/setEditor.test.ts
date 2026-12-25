import { createElement, type ComponentProps, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SetEditor } from "../../apps/web/app/training/SetEditor";
import { freshSet } from "../../apps/web/app/training/model";
import {
  editorContext,
  editSet,
  hasHiddenError,
  readSet,
} from "../../apps/web/app/training/setForm";

// Keep real inputs and buttons. A portal requires a browser and is checked in Playwright.
vi.mock("@enix/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@enix/ui")>()),
  Sheet: ({ children }: { children: ReactNode }) => children,
}));

const row = { ...freshSet(), weight: 52.5, reps: 8 };
function render(props: Partial<ComponentProps<typeof SetEditor>> = {}) {
  const html = renderToStaticMarkup(
    createElement(SetEditor, {
      set: row,
      index: 2,
      exercise: "Жим штанги лёжа",
      load: "total",
      unit: "kg",
      locale: "ru",
      theme: "dark",
      onRemove: vi.fn(),
      onClose: vi.fn(),
      onSave: vi.fn(),
      ...props,
    }),
  );
  const first = html.split("data-editor-more")[0]!;
  const names = Array.from(
    first.matchAll(/name="([^"]+)"/g),
    (match) => match[1],
  );
  return { html, names, first };
}

describe("R02 · set editor", () => {
  it("keeps the working press compact, without removing optional controls", () => {
    const { html, names, first } = render({ onSkip: vi.fn() });
    expect(names).toEqual(["weight", "reps", "rir"]);
    expect(first).toContain("52,5");
    expect(first).toContain("Рабочий");
    expect(first).toContain("Разминка");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Пропустить подход");
    for (const optional of [
      "rpe",
      "notes",
      "durationSeconds",
      "distanceMeters",
      "structure",
    ])
      expect(html).toContain('name="' + optional + '"');
  });

  it("prefers the requested effort scale without recording the plan as an actual rating", () => {
    const { names, first } = render({ goal: { rpe: 9.5, rir: null } });
    expect(names).toEqual(["weight", "reps", "rpe"]);
    expect(first).not.toContain('value="9,5"');
    expect(render({ goal: { rir: 0, rpe: 10 } }).names).toEqual([
      "weight",
      "reps",
      "rir",
    ]);
    expect(render({ set: { ...row, rpe: 8 } }).names).toEqual([
      "weight",
      "reps",
      "rpe",
    ]);
    expect(render({ set: { ...row, rir: 0, rpe: 8 } }).html).toContain(
      'aria-expanded="true"',
    );
  });

  it("exposes existing timing and distance on a bodyweight set without a weight input", () => {
    const { names, html } = render({
      load: "bodyweight",
      set: { ...freshSet(), durationSeconds: 30, distanceMeters: 12.5 },
    });
    expect(names).toEqual(["reps", "rir", "durationSeconds", "distanceMeters"]);
    expect(html).not.toContain('name="weight"');
    expect(html).toContain("12,5");
  });

  it("uses the same disclosure for a hidden error in either effort scale or a timed draft", () => {
    const plain = editorContext(row);
    const timed = editorContext({ ...row, durationSeconds: 30, rpe: 9 });
    expect(hasHiddenError({ rir: "rir" }, plain)).toBe(false);
    expect(hasHiddenError({ rpe: "rpe" }, plain)).toBe(true);
    expect(hasHiddenError({ rir: "rir" }, timed)).toBe(true);
    expect(hasHiddenError({ rpe: "rpe" }, timed)).toBe(false);
    expect(hasHiddenError({ notes: "notes" }, timed)).toBe(true);
    for (const name of ["durationSeconds", "distanceMeters"] as const) {
      expect(hasHiddenError({ [name]: name }, plain)).toBe(true);
      expect(hasHiddenError({ [name]: name }, timed)).toBe(false);
    }
  });

  it("shows a saved unilateral bodyweight sequence without duplicating regular totals", () => {
    const set = {
      ...freshSet(),
      side: "right",
      structure: "restPause",
      rpe: 8,
      segments: [
        { reps: 12, weight: null, pauseSeconds: 0 },
        { reps: 5, weight: null, pauseSeconds: 20 },
      ],
    };
    const { names, html } = render({ set, load: "bodyweight" });
    expect(names).toEqual([
      "segments.0.reps",
      "segments.0.pauseSeconds",
      "segments.1.reps",
      "segments.1.pauseSeconds",
      "rpe",
    ]);
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('aria-pressed="true">Правая');
    expect(html).not.toContain('name="durationSeconds"');
    expect(readSet(editSet(set, "ru"), "bodyweight", true)).toEqual({
      ok: true,
      value: { ...set, done: true },
    });
  });

  it("keeps native pounds per dumbbell and only offers skipping to an eligible draft", () => {
    const { html, first } = render({
      locale: "en",
      unit: "lb",
      load: "perDumbbell",
      onSkip: vi.fn(),
    });
    expect(first).toContain("Per dumbbell");
    expect(first).toContain("Per dumbbell, lb");
    expect(first).not.toContain("Total weight, lb");
    expect(first).toContain('value="52.5"');
    expect(html).toContain("Skip set");
    expect(html).toContain("data-skip-set");
    expect(render().html).not.toContain("data-skip-set");
    expect(
      render({ set: { ...row, done: true }, onSkip: vi.fn() }).html,
    ).not.toContain("data-skip-set");
  });

  it("preserves values behind the disclosure in a draft and a completed set", () => {
    const set = {
      ...row,
      durationSeconds: 40,
      distanceMeters: 12.5,
      rir: 0,
      rpe: 9.5,
      notes: "С паузой",
      side: "left",
      role: "backoff",
      amrap: true,
    };
    expect(render({ set }).html).toContain('aria-expanded="true"');
    for (const weight of ["52.5", "52,5"]) {
      const form = { ...editSet(set, "ru"), weight };
      for (const done of [false, true]) {
        expect(readSet(form, "perDumbbell", done)).toEqual({
          ok: true,
          value: { ...set, done },
        });
      }
      expect(readSet({ ...form, rpe: "11" }, "perDumbbell", false)).toEqual({
        ok: false,
        errors: { rpe: "rpe" },
      });
    }
  });
});
