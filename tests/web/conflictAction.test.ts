import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { WorkoutSession } from "@enix/api-client";
import { offlineText, type Locale } from "@enix/i18n";
import { ConflictAction } from "../../apps/web/app/offline/ConflictAction";
import type { Collision } from "../../apps/web/app/offline/queue";
import { freshSet, startData } from "../../apps/web/app/training/model";

function versions() {
  const local: WorkoutSession = {
    id: crypto.randomUUID(),
    revision: 3,
    status: "active",
    startedAt: "2026-03-16T14:00:00Z",
    pausedAt: null,
    pausedMs: 0,
    finishedAt: null,
    repeatedFrom: null,
    timeZone: "UTC",
    unit: "kg",
    data: startData("A"),
    snapshots: [],
  };
  const id = crypto.randomUUID();
  const exerciseId = crypto.randomUUID();
  local.data.entries.push({
    id,
    exerciseId,
    group: 0,
    notes: "",
    sets: [{ ...freshSet(), weight: 40, reps: 8 }],
  });
  local.snapshots.push({
    entryId: id,
    exerciseId,
    version: 1,
    ru: "Жим",
    en: "Press",
    load: "total",
    primary: [],
    secondary: [],
    equipment: [],
  });
  const remote = structuredClone(local);
  remote.data.entries[0]!.sets[0]!.weight = 60;
  return {
    operationId: crypto.randomUUID(),
    code: "stale_revision",
    local,
    remote,
  } satisfies Collision;
}

function render(
  issue: Collision,
  view: ComponentProps<typeof ConflictAction>["view"] = "compare",
  locale: Locale = "ru",
  allowFree = false,
) {
  return renderToStaticMarkup(
    createElement(ConflictAction, {
      issue,
      locale,
      allowFree,
      view,
      change: () => {},
      choose: () => {},
    }),
  );
}

function button(html: string, key: string) {
  return html
    .match(new RegExp("<button[^>]*data-" + key + "[^>]*>(.*?)</button>"))?.[1]
    ?.replace(/<[^>]*>/g, "");
}

test("the two version choices identify a 40 kg device draft and its 60 kg server counterpart", () => {
  const issue = versions();
  const compare = render(issue);
  expect(compare).toContain("Жим · Подход 1 · Черновик");
  expect(button(compare, "keep-local")).toBe("Оставить 40 кг с устройства");
  expect(button(compare, "keep-remote")).toBe("Оставить 60 кг с сервера");
  expect(compare).toContain("всей тренировке");
  const local = render(issue, "local");
  const remote = render(issue, "server");
  expect(local).toContain(offlineText.ru.replaceRemote);
  expect(remote).toContain("целиком заменит тренировку");
  expect(remote).toContain(offlineText.ru.replaceLocal);
  expect(button(local, "confirm-version")).toBe(button(compare, "keep-local"));
  expect(button(remote, "confirm-version")).toBe(
    button(compare, "keep-remote"),
  );
});

test("native pounds retain zero and all three decimals in both locales, including completed workouts", () => {
  const issue = versions();
  issue.code = "replayed";
  for (const session of [issue.local, issue.remote]) {
    session.status = "completed";
    session.unit = "lb";
    session.data.entries[0]!.sets[0]!.done = true;
    session.snapshots[0]!.load = "perDumbbell";
  }
  issue.local.data.entries[0]!.sets[0]!.weight = 0;
  issue.remote.data.entries[0]!.sets[0]!.weight = 60.125;
  const en = render(issue, "compare", "en");
  expect(en).toContain("Press · Set 1 · Per dumbbell");
  expect(en).not.toContain("Draft");
  expect(button(en, "keep-local")).toBe("Keep 0 lb from this device");
  expect(button(en, "keep-remote")).toBe("Keep 60.125 lb from the server");
  expect(button(render(issue, "server", "en"), "confirm-version")).toBe(
    button(en, "keep-remote"),
  );
  expect(button(render(issue), "keep-remote")).toBe(
    "Оставить 60,125 lb с сервера",
  );
});

test("matching follows set and entry IDs across reordered repeated exercises, warmups, skips and unrelated edits", () => {
  const issue = versions();
  const warmup = { ...freshSet(), weight: 10, done: true, kind: "warmup" };
  const skip = { ...freshSet(), weight: 20, skipped: true };
  const id = crypto.randomUUID();
  const extra = {
    ...issue.local.data.entries[0]!,
    id,
    sets: [{ ...freshSet(), weight: 35, reps: 12 }],
  };
  for (const session of [issue.local, issue.remote]) {
    session.data.entries[0]!.sets.unshift({ ...warmup }, { ...skip });
    session.data.entries.unshift(structuredClone(extra));
    session.snapshots.unshift({ ...session.snapshots[0]!, entryId: id });
  }
  issue.local.data.entries[0]!.sets[0]!.reps = 10;
  issue.remote.data.entries.reverse();
  const entry = issue.remote.data.entries[0]!;
  entry.notes = "private note";
  entry.sets[1]!.weight = 30;
  entry.sets.reverse();
  const html = render(issue);
  expect(button(html, "keep-local")).toBe("Оставить 40 кг с устройства");
  expect(button(html, "keep-remote")).toBe("Оставить 60 кг с сервера");
  expect(html).not.toMatch(/Подход [1-3]|private note/);
});

function expectGeneric(issue: Collision) {
  const compare = render(issue);
  expect(compare).not.toContain("data-conflict-row");
  expect(button(compare, "keep-local")).toBe("Оставить версию с устройства");
  expect(button(compare, "keep-remote")).toBe("Оставить версию с сервера");
  expect(button(render(issue, "local"), "confirm-version")).toBe(
    button(compare, "keep-local"),
  );
  expect(button(render(issue, "server"), "confirm-version")).toBe(
    button(compare, "keep-remote"),
  );
}

test("multiple different weights or only changed reps require a whole-version choice", () => {
  const issue = versions();
  const id = crypto.randomUUID();
  issue.local.data.entries[0]!.sets.push({ ...freshSet(id), weight: 50 });
  issue.remote.data.entries[0]!.sets.push({ ...freshSet(id), weight: 65 });
  expectGeneric(issue);
  issue.remote.data = structuredClone(issue.local.data);
  issue.remote.data.entries[0]!.sets[0]!.reps = 12;
  expectGeneric(issue);
});

test("a second weight change within a drop set makes the headline ambiguous", () => {
  const issue = versions();
  const drop = {
    ...freshSet(),
    structure: "drop",
    segments: [
      { weight: 26, reps: 6, pauseSeconds: 0 },
      { weight: 14, reps: 4, pauseSeconds: 0 },
    ],
  };
  issue.local.data.entries[0]!.sets.push(drop);
  issue.remote.data.entries[0]!.sets.push(structuredClone(drop));
  drop.segments[0]!.reps++;
  expect(button(render(issue), "keep-local")).toBe(
    "Оставить 40 кг с устройства",
  );
  drop.segments[1]!.weight++;
  expectGeneric(issue);
  drop.segments.pop();
  expectGeneric(issue);
});

test.each([
  { weight: null },
  { weight: NaN },
  { weight: -10 },
  { weight: 42.2538 },
  { weight: 100000 },
  { skipped: true },
  { done: true },
  { id: crypto.randomUUID() },
  { role: "top" },
  { side: "left" },
  { kind: "warmup" },
  { structure: "drop" },
  { segments: [{ weight: 30, reps: 6, pauseSeconds: 0 }] },
])("avoids guessing from an incompatible or incomplete row %o", (patch) => {
  const issue = versions();
  Object.assign(issue.remote.data.entries[0]!.sets[0]!, patch);
  expectGeneric(issue);
});

test("ambiguous IDs, incompatible sessions or snapshots, and unfinished history do not supply a weight", () => {
  const mutations: ((remote: WorkoutSession, local: WorkoutSession) => void)[] =
    [
      (s) => {
        s.unit = "lb";
      },
      (s, l) => {
        s.unit = l.unit = "oz";
      },
      (s, l) => {
        s.status = l.status = "completed";
      },
      (s) => {
        s.data.entries[0]!.exerciseId = crypto.randomUUID();
      },
      (s) => {
        s.data.entries[0]!.id = crypto.randomUUID();
      },
      (s) => {
        s.data.entries.push(s.data.entries[0]!);
      },
      (s) => {
        s.data.entries[0]!.sets.push(s.data.entries[0]!.sets[0]!);
      },
      (s) => {
        s.snapshots = [];
      },
      (s) => {
        s.snapshots.push(s.snapshots[0]!);
      },
      (s) => {
        s.snapshots[0]!.exerciseId = crypto.randomUUID();
      },
      (s) => {
        s.snapshots[0]!.version++;
      },
      (s) => {
        s.snapshots[0]!.load = "assisted";
      },
      (s, l) => {
        s.snapshots[0]!.load = l.snapshots[0]!.load = "bodyweight";
      },
      (s, l) => {
        s.snapshots[0]!.load = l.snapshots[0]!.load = "unknown";
      },
    ];
  for (const mutate of mutations) {
    const issue = versions();
    mutate(issue.remote, issue.local);
    expectGeneric(issue);
  }
});

test("nonreplaceable sessions, gone server versions and rejected plans retain their existing actions", () => {
  const issue = versions();
  for (const patch of [
    { code: "invalid" },
    { remote: null },
    { local: null },
    { remote: { ...issue.remote, id: crypto.randomUUID() } },
    { remote: { ...issue.remote, status: "discarded" as const } },
  ]) {
    const current = { ...issue, ...patch };
    const html = render(current);
    expect(html).not.toContain("data-keep-local");
    expect(html).not.toContain("data-keep-free");
    expect(render(current, "local")).not.toContain("data-confirm-version");
    expect(button(html, "keep-remote")).toBe(offlineText.ru.chooseRemote);
  }
  const rejected = { ...issue, code: "plan_changed", remote: null };
  const compare = render(rejected, "compare", "en", true);
  expect(button(compare, "keep-free")).toBe(offlineText.en.chooseFree);
  expect(button(compare, "keep-remote")).toBe(offlineText.en.dropWorkout);
  expect(render(rejected, "free", "en", true)).toContain("data-free-warning");
  expect(render(rejected, "free", "en", true)).toContain(
    offlineText.en.freeWarning,
  );
  expect(render(rejected, "free", "en", false)).not.toContain(
    "data-confirm-version",
  );
});
