import type { Page } from "@playwright/test";
import type { Profile, WorkoutSession, WorkoutSet } from "@enix/api-client";
import catalog from "../../backend/Modules/Exercises/Content/exercises.json";

const now = "2026-12-12T10:18:12Z";
export const endpoint = "**/api/v1/training";
export const profile: Profile = {
  id: "11111111-2222-4333-8444-555555555555",
  email: "alex@example.invalid",
  displayName: "Alex",
  locale: "ru",
  theme: "dark",
  unit: "kg",
  timeZone: "Asia/Irkutsk",
  onboarded: true,
};
const exercises = ["bench", "pushup", "dumbbellCurl"].map((key) =>
  catalog.find((e) => e.media === key)!,
);

export function workout(
  status: "active" | "paused" | "completed",
  title: string,
  startedAt = "2026-12-12T10:00:00Z",
  timeZone = profile.timeZone,
): WorkoutSession {
  const completed = status === "completed";
  const id = (n: number) =>
    `00000005-0000-4000-8000-${String(Date.parse(startedAt) / 1000).padStart(10, "0")}${String(n).padStart(2, "0")}`;
  const entries = exercises.map((exercise, i) => ({
    id: id(i + 1),
    exerciseId: exercise.id,
    group: 0,
    notes: "",
    sets: Array.from({ length: i === 0 ? 4 : 3 }, (_, j): WorkoutSet => ({
      id: id(10 * (i + 1) + j),
      done: completed ? i !== 2 || j !== 2 : i === 0 && j === 0,
      weight: i === 0 ? (completed ? 77.5 : 80) : i === 1 ? null : 12.5,
      reps: [8, 15, 10][i]!,
      durationSeconds: null,
      distanceMeters: null,
      rir: completed && i === 0 && j === 0 ? 0 : null,
      rpe: null,
      kind: "work",
      role: "normal",
      side: "both",
      amrap: false,
      structure: "regular",
      notes: "",
      segments: [],
    })),
  }));
  return {
    id: id(0),
    revision: 4,
    status,
    startedAt,
    finishedAt: completed
      ? new Date(Date.parse(startedAt) + 42 * 60000).toISOString()
      : null,
    pausedAt: status === "paused" ? now : null,
    pausedMs: 0,
    timeZone,
    unit: "kg",
    repeatedFrom: null,
    data: {
      title,
      notes: "",
      entries,
      restUntil: status === "active" ? "2026-12-12T10:19:30Z" : null,
      restLeftMs: status === "paused" ? 78000 : 0,
    },
    snapshots: exercises.map((exercise, i) => ({
      entryId: entries[i]!.id,
      exerciseId: exercise.id,
      version: exercise.version,
      ru: exercise.ru.name,
      en: exercise.en.name,
      load: exercise.load,
      primary: exercise.primary,
      secondary: exercise.secondary,
      equipment: exercise.equipment,
    })),
  };
}

export async function prepare(
  page: Page,
  user: Profile,
  viewport = { width: 360, height: 800 },
) {
  await page.setViewportSize(viewport);
  await page.clock.setFixedTime(new Date(now));
  await page.route("**/api/v1/profile", (route) =>
    route.fulfill(
      route.request().method() === "GET" ? { json: user } : { status: 405 },
    ),
  );
  await page.route("**/api/v1/library", (route) =>
    route.fulfill({
      json: {
        userId: user.id,
        exercises: catalog.map((e) => ({ ...e, custom: false })),
        gyms: [],
        notes: [],
      },
    }),
  );
}
