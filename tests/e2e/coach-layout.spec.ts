import { test, expect } from "@playwright/test";
import { auditScreen } from "./auditScreen";
import { reviewMatrix } from "./review-layout";
import { example } from "../fixtures/engine";
import type {
  CoachBook,
  CoachSetDetails,
  CoachCommand,
  CoachRoom,
  CoachLink,
  CoachProposal,
} from "@enix/api-client";

test.use({
  serviceWorkers: "block",
  reducedMotion: "reduce",
  actionTimeout: 8500,
  trace: "off",
});
test.describe.configure({ mode: "parallel", timeout: 160000 });
const inspect =
  "[data-coach], [data-coach] :is(button,h1,h2,h3,h4,label,p,article,li,fieldset,dl,dd,strong,a,summary,th,td), [role=dialog] :is(form,fieldset,label,input,button,p,strong,li)";
const id = () => crypto.randomUUID();
const endpoint = "/api/v1/coaching";
for (const locale of ["ru", "en"] as const)
  for (const theme of ["dark", "light"] as const) {
    test(
      "coach · " + locale + " · " + theme,
      async ({ page, context }, info) => {
        const { profile, program, library } = example(locale, theme);
        const failures: string[] = [];
        page.on("pageerror", (error) => failures.push(error.message));
        const userId = profile.id,
          ru = locale === "ru";
        const trainer = ru ? "Север" : "North",
          client = ru ? "Александра" : "Alex";
        const blank: CoachBook = {
          userId,
          revision: 0,
          invite: null,
          links: [],
          notices: [],
        };
        const link: CoachLink = {
          id: id(),
          asCoach: true,
          alias: client,
          myAlias: trainer,
          status: "active",
          results: true,
          feedback: true,
        };
        const other: CoachLink = {
          ...link,
          id: id(),
          alias: trainer,
          myAlias: client,
          asCoach: false,
        };
        const at = "2026-12-10T09:00:00Z";
        const full: CoachBook = {
          ...blank,
          revision: 9,
          links: [
            link,
            {
              ...link,
              id: id(),
              alias: "M".repeat(36),
              results: false,
              feedback: false,
            },
            {
              ...link,
              id: id(),
              status: "pending",
              alias: ru ? "Максим" : "Max",
            },
            other,
          ],
          notices: [
            { id: id(), kind: "comment", linkId: link.id, at, seen: false },
          ],
        };
        const assignmentId = id(),
          workoutId = id(),
          day = program.plan.blocks[0]!.days[0]!;
        const previous = day.items[0]!.sets[0]!,
          slotId = program.next!.id;
        const proposal: CoachProposal = {
          id: id(),
          assignmentId,
          previous,
          stale: false,
          edit: {
            slotId,
            goalId: previous.id,
            programRevision: 2,
            weight: ru ? 52.5 : 115,
            repsMin: 6,
            repsMax: 8,
          },
        };
        const room: CoachRoom = {
          userId,
          revision: 9,
          link,
          assignments: [
            {
              id: assignmentId,
              name: program.plan.name,
              version: 1,
              taken: true,
              copyId: null,
              plan: program.plan,
              exercises: library.exercises.map((e) => ({
                exerciseId: e.id,
                ru: e.ru.name,
                en: e.en.name,
              })),
            },
          ],
          workouts: [
            {
              id: workoutId,
              assignmentId,
              revision: 7,
              date: "2026-12-09",
              unit: profile.unit,
              plannedSets: 2,
              completedSets: 2,
              reps: 15,
            },
            {
              id: id(),
              assignmentId,
              revision: 5,
              date: "2026-12-09",
              unit: profile.unit,
              plannedSets: 2,
              completedSets: 2,
              reps: 15,
            },
          ],
          messages: [
            {
              id: id(),
              workoutId,
              byCoach: false,
              at,
              text: ru
                ? "Во втором подходе оставила одно повторение в запасе."
                : "I had one rep left in the second set.",
            },
          ],
          upcoming: [
            { assignmentId, slotId, ordinal: 9, programRevision: 2, day },
          ],
          proposals: [],
        };
        const clientRoom: CoachRoom = {
          ...room,
          link: other,
          assignments: [{ ...room.assignments[0]!, copyId: program.id }],
          proposals: [proposal],
        };
        const facts: CoachSetDetails = {
          userId,
          linkId: link.id,
          accessRevision: room.revision,
          assignmentId,
          workoutId,
          revision: 7,
          unit: profile.unit,
          sets: [1, 2].map((n) => ({
            position: 1,
            setNumber: n,
            exerciseId: day.items[0]!.exerciseId,
            load: "total",
            weight: ru ? 52.5 : 115,
            reps: 9 - n,
            side: "both",
            kind: "work",
          })),
        };
        let delivery: "ok" | "failed" | "wrongSession" | "wrongHeader" = "ok";
        let reads = 0;
        const review = reviewMatrix({
          page,
          info,
          group: "coach",
          style: ru
            ? { locale: "ru", theme, unit: "kg" }
            : { locale: "en", theme, unit: "lb" },
        });
        let initial = true,
          book = blank,
          revoked = false,
          expired = false;
        let release!: () => void;
        const hold = new Promise<void>((ok) => (release = ok));
        const commands: CoachCommand[] = [];
        await page.route("**/api/**", async (route) => {
          const req = route.request(),
            path = new URL(req.url()).pathname;
          if (path === "/api/v1/profile")
            return expired
              ? route.fulfill({ status: 401 })
              : route.fulfill({ json: profile });
          if (path === "/api/v1/auth/csrf")
            return route.fulfill({ json: { id: userId, token: "fixture" } });
          if (path === "/api/v1/programs")
            return route.fulfill({ json: { userId, programs: [program] } });
          if (
            path.startsWith(endpoint) &&
            req.headers()["x-expected-actor"] !== userId
          )
            failures.push(path);
          if (path === endpoint) {
            if (initial) {
              initial = false;
              await hold;
              return route.fulfill({ status: 503 });
            }
            if (expired) return route.fulfill({ status: 403 });
            return route.fulfill({ json: book });
          }
          if (path === endpoint + "/operations") {
            const body = req.postDataJSON() as CoachCommand;
            commands.push(body);
            if (body.action === "accept") {
              if (commands.length === 1) return route.fulfill({ status: 503 });
              return route.fulfill({
                status: 409,
                json: { code: "stale_revision" },
              });
            }
            failures.push(body.action);
          }
          if (
            path ===
            endpoint + "/links/" + link.id + "/workouts/" + workoutId + "/sets"
          ) {
            ++reads;
            const params = new URL(req.url()).searchParams;
            if (
              params.get("accessRevision") !== "9" ||
              params.get("revision") !== "7" ||
              req.method() !== "GET"
            )
              failures.push("wrong scope");
            if (delivery === "failed") return route.fulfill({ status: 404 });
            return route.fulfill({
              headers: {
                "cache-control":
                  delivery === "wrongHeader" ? "private" : "no-store",
              },
              json:
                delivery === "wrongSession"
                  ? { ...facts, workoutId: id() }
                  : facts,
            });
          }
          if (path === endpoint + "/links/" + link.id)
            return route.fulfill({ json: room });
          if (path === endpoint + "/links/" + other.id)
            return revoked
              ? route.fulfill({ status: 404 })
              : route.fulfill({ json: clientRoom });
          if (req.method() !== "GET") failures.push(path);
          return route.fulfill({ status: 404 });
        });
        const s = (k: string) => page.locator("[data-coach-" + k + "]");
        const tap = (k: string) => s(k).click();
        const audit = (name: string, anchor = "[data-coach]") =>
          auditScreen("coach", inspect, page, info, profile, name, anchor);
        const dialog = '[role="dialog"]';
        const cancel = async () => {
          await page.keyboard.press("Escape");
          await expect(page.locator(dialog)).toHaveCount(0);
        };
        const open = async (item: CoachLink) => {
          if (!item.asCoach) await tap('side="client"');
          await s('link="' + item.id + '"')
            .locator("[data-coach-open]")
            .click();
          await expect(s("room")).toHaveAttribute("data-coach-room", item.id);
        };
        await page.goto("/#coach");
        await expect(s("loading")).toBeVisible();
        try {
          await audit("loading");
        } finally {
          release();
        }
        await expect(s("error")).toBeVisible();
        await audit("error");
        await s("retry").focus();
        await page.keyboard.press("Enter");
        await expect(s("empty")).toBeVisible();
        await audit("empty");
        await tap("invite");
        await s("alias").fill(trainer);
        await audit("invite", dialog);
        await cancel();
        await tap('side="client"');
        await tap("claim");
        await s("alias").fill(client);
        await s("code").fill("invalid");
        await tap("submit");
        await expect(s("form-error")).toBeVisible();
        await audit("claim", dialog);
        await cancel();
        book = full;
        await tap('side="trainer"');
        await tap("refresh");
        await expect(s("link")).toHaveCount(3);
        await audit("clients");
        await tap("accept");
        await audit("accept", dialog);
        await tap("submit");
        await expect(s("resend")).toBeVisible();
        await tap("resend");
        await expect(s("reload")).toBeVisible();
        expect(commands).toHaveLength(2);
        expect(commands[0]).toEqual(commands[1]);
        await audit("conflict", dialog);
        await tap("reload");
        await expect(s("link")).toHaveCount(3);
        await open(link);
        await audit("room");
        await tap("assign");
        await s("program").selectOption(program.id);
        await s("consent").check();
        await audit("assign", dialog);
        await cancel();
        await tap("details");
        await audit("preview", "[data-coach-details]");
        await tap("details");
        await tap("upcoming");
        await audit("upcoming", "[data-coach-upcoming]");
        await tap("propose");
        await s("weight").fill(ru ? "52,5" : "115");
        await expect(s("diff")).toBeVisible();
        await audit("propose", dialog);
        await cancel();
        await audit("stats", "[data-coach-stats]");
        await expect(s("ordinal")).toHaveText(
          ru
            ? ["Занятие 2 из 2", "Занятие 1 из 2"]
            : ["Workout 2 of 2", "Workout 1 of 2"],
          { timeout: 1100 },
        );
        await expect(s("stats")).not.toContainText(ru ? "52,5 кг" : "115 lb");
        const workout = s('workout="' + workoutId + '"');
        await workout.locator("[data-coach-session]").click();
        await expect(s("message")).toBeVisible();
        await audit("thread", "[data-coach-workout]");
        await expect(s("read-sets")).toHaveCount(0);
        expect(reads).toBe(0);
        link.setDetails = true;
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await expect(s("read-sets")).toBeVisible();
        expect(reads).toBe(0);
        await s("read-sets").focus();
        await page.keyboard.press("Enter");
        await expect(s("read-sets")).toBeFocused();
        await expect(s("sets")).toBeVisible();
        await expect(s("sets")).toContainText(
          ru ? "52,5 кг × 8" : "115 lb × 8",
        );
        await review("facts", {
          root: workout,
          anchor: s("sets"),
          controls: "[data-coach-read-sets],[data-coach-session]",
        });
        await expect(s("sets")).toBeVisible();
        expect(reads).toBe(1);
        await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
        await expect(s("sets")).toHaveCount(0);
        await expect(s("read-sets")).toHaveAttribute("aria-expanded", "false");
        await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
        expect(reads).toBe(1);
        if (ru && theme === "dark") {
          await tap("read-sets");
          await expect(s("sets")).toBeVisible();
          let resumeCheck!: () => void;
          const blocked = new Promise<void>((ok) => {
            resumeCheck = ok;
          });
          const path = "**" + endpoint + "/links/" + link.id;
          await page.route(path, async (route) => {
            await blocked;
            await route.fulfill({ json: room }).catch(() => {});
          });
          try {
            await expect(s("sets")).toHaveCount(0, { timeout: 6500 });
            await expect(s('set-status="failed"')).toBeVisible();
          } finally {
            resumeCheck();
          }
          await page.unroute(path);
          await expect(s("sets")).toHaveCount(0);
        }
        for (const issue of [
          "failed",
          "wrongSession",
          "wrongHeader",
        ] as const) {
          delivery = issue;
          await tap("read-sets");
          await expect(s('set-status="failed"')).toBeVisible();
          await expect(s("sets")).toHaveCount(0);
          if (issue === "failed")
            await audit("sets-error", "[data-coach-workout]");
        }
        delivery = "ok";
        await tap("read-sets");
        await expect(s("sets")).toBeVisible();
        await workout.locator("[data-coach-session]").click();
        await expect(s("sets")).toHaveCount(0);
        link.setDetails = false;
        await workout.locator("[data-coach-session]").click();
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await expect(s("read-sets")).toHaveCount(0);
        await workout.locator("[data-coach-comment]").click();
        await s("text").fill(
          ru ? "Как прошёл следующий подход?" : "How did the next set feel?",
        );
        await audit("comment", dialog);
        await cancel();
        await tap("return");
        await open(other);
        await tap("permissions");
        await expect(s("set-details")).not.toBeChecked();
        await s("set-details").check();
        await review("consent", {
          root: page.locator(dialog),
          controls: "label.cw-check,[data-coach-submit]",
          onSize: async (_, height) => {
            const save = await s("submit").boundingBox();
            expect
              .soft(
                save!.y + save!.height,
                "Save permissions must fit on the first screen",
              )
              .toBeLessThanOrEqual(height - 6);
          },
        });
        await s("results").uncheck();
        await expect(s("set-details")).not.toBeChecked();
        await expect(s("set-details")).toBeDisabled();
        await expect(s("feedback")).toBeDisabled();
        await audit("permissions", dialog);
        await cancel();
        await audit("proposal", "[data-coach-proposal]");
        await tap("approve");
        await audit("approve", dialog);
        await cancel();
        proposal.stale = true;
        await tap("refresh");
        await expect(s("approve")).toBeDisabled();
        await audit("stale", "[data-coach-proposal]");
        await tap("revoke");
        await audit("revoke", dialog);
        await context.setOffline(true);
        await expect(s("offline")).toBeVisible();
        await expect(s("room")).toHaveCount(0);
        await expect(page.locator(dialog)).toHaveCount(0);
        await audit("offline");
        revoked = true;
        book = {
          ...full,
          links: full.links.filter((e) => e.id !== other.id),
          revision: 10,
        };
        await context.setOffline(false);
        await expect(s("error")).toBeVisible();
        await audit("revoked");
        await tap("return");
        await expect(s("book")).toBeVisible();
        expired = true;
        await tap("refresh");
        await expect(page.locator("[data-account=login]")).toBeVisible();
        await expect(s("link")).toHaveCount(0);
        expect(failures).toEqual([]);
      },
    );
  }
