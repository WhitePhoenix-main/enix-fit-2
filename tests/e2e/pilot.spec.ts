import { checkCurrent } from "./current-set";
import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import type {
  AnalyticsReport,
  EngineBook,
  Gym,
  Profile,
  ProgramBook,
  ProgramView,
  TrainingLog,
} from "@enix/api-client";
import catalog from "../../backend/Modules/Exercises/Content/exercises.json";
import { capture } from "./capture";

test.use({
  serviceWorkers: "allow",
  trace: "off",
  video: "off",
  screenshot: "off",
  actionTimeout: 12000,
});

async function read<T>(page: Page, path: string): Promise<T> {
  const response = await page.request.get("/api/v1/" + path);
  expect(response.status(), path).toBe(200);
  return response.json();
}

async function submit<T>(
  page: Page,
  control: Locator,
  path: string,
): Promise<T> {
  const pending = page.waitForResponse("**/api/v1/" + path);
  await control.click();
  const response = await pending;
  expect(response.ok(), path + " · " + response.status()).toBe(true);
  return response.json();
}

// Independent inputs and totals keep a unit conversion or a repeated record visible.
const examples = [
  {
    locale: "ru",
    theme: "dark",
    unit: "kg",
    suffix: "кг",
    weight: 50,
    raised: 52.5,
    maxStep: 2.5,
    weights: "45 50 52,5 55",
    volume: 800,
    raisedVolume: 630,
    total: 2230,
    displayName: "Кира",
    planName: "Силовая программа",
    day: "Жим лёжа",
    gymName: "Силовой зал",
    add: "Добавить инвентарь",
    back: "К истории",
    match: "Есть 1 из 2 занятий",
    count: " из 2",
    result: "3 тренировки за 7 дней",
  },
  {
    locale: "en",
    theme: "light",
    unit: "lb",
    suffix: "lb",
    weight: 110,
    raised: 115,
    maxStep: 5,
    weights: "100 110 115 120",
    volume: 1760,
    raisedVolume: 1380,
    total: 4900,
    displayName: "Alex",
    planName: "Strength program",
    day: "Bench press",
    gymName: "Gym",
    add: "Add equipment",
    back: "Back to history",
    match: "1 of 2 workouts",
    count: " of 2",
    result: "3 workouts in 7 days",
  },
] as const;

for (const example of examples) {
  const { locale, theme, unit, suffix, weight, raised, maxStep } = example;
  const startingWeight = weight + " " + suffix;
  const appliedWeight = raised.toLocaleString(locale) + " " + suffix;
  test(`R08 · @live Free · ${locale} ${theme} ${unit} · offline restart, two attempts, decline, apply once and verify the record`, async ({
    page,
    context,
    baseURL,
  }, info) => {
    test.skip(process.env.ENIX_LIVE !== "1", "Requires migrated local API");
    test.setTimeout(180000);
    expect([
      "http://127.0.0.1:3000",
      "http://localhost:3000",
      "https://127.0.0.1:35443",
    ]).toContain(new URL(baseURL!).origin);
    if (!/iphone|pixel/i.test(info.project.name))
      await page.setViewportSize({ width: 390, height: 844 });
    const viewport = page.viewportSize()!;
    const project = info.project.name.replace(/[^\w.-]+/g, "-") || "local";
    const hit = (control: Locator) =>
      info.project.use.hasTouch ? control.tap() : control.click();
    const el = (key: string) => page.locator("[data-" + key + "]");
    const section = (key: string) => hit(el("section=" + key));
    const field = (name: string) => page.locator("form [name=" + name + "]");
    const engine = (key: string) =>
      submit<EngineBook>(page, el(key), "engine/operations");
    const log = () => read<TrainingLog>(page, "training");
    const history = () =>
      page.getByRole("button", { name: example.back, exact: true }).click();
    const synced = async () => {
      await expect(el("sync")).toHaveAttribute("data-sync", "ready", {
        timeout: 20000,
      });
      await expect(el("sync")).toHaveAttribute("data-pending", "0");
    };
    async function shot(name: string, anchor?: Locator) {
      if (process.env.ENIX_SHOTS !== "1") return;
      await expect(
        page.locator("input[type=password],input[type=email]"),
      ).toHaveCount(0);
      if (anchor)
        await anchor.evaluate((node) =>
          node.scrollIntoView({ block: "start", behavior: "instant" }),
        );
      const dpr = await page.evaluate(() => devicePixelRatio);
      await capture(
        page,
        `test-results/pilot/${project}${locale === "en" ? "-en" : ""}-${viewport.width}x${viewport.height}-${dpr}x-${name}`,
        viewport,
      );
    }
    const checkPlanSpace = async () => {
      const gap = await page
        .locator(".history-detail > .plan-stamp")
        .evaluate(
          (stamp) =>
            stamp.getBoundingClientRect().top -
            stamp.previousElementSibling!.getBoundingClientRect().bottom,
        );
      expect
        .soft(gap, "plan snapshot separated from the date or summary button")
        .toBeGreaterThanOrEqual(10);
    };
    const rows = page.locator(".working-set");
    const dialog = page.getByRole("dialog");
    const initial = startingWeight + " · 2 × 6–8";
    const phrase = randomUUID();
    const bench = catalog.find((item) => item.media === "bench")!;
    const owner =
      await test.step("Регистрация и пустой дневник Free", async () => {
        await page.goto("/#register");
        const send = page.locator("form [type=submit]");
        await field("email").fill(randomUUID() + "@example.invalid");
        await field("password").fill(randomUUID());
        await send.click();
        await field("displayName").fill(example.displayName);
        if (locale === "en") {
          const form = page.locator("form");
          for (const name of ["English", "Light", "Pounds"]) {
            await form.getByRole("button", { name, exact: true }).click();
          }
        }
        await field("timeZone").selectOption("Asia/Irkutsk");
        await send.click();
        await expect(el("home-start=free")).toBeEnabled();
        const profile = await read<Profile>(page, "profile");
        expect(profile).toMatchObject({
          locale,
          theme,
          unit,
          entitlements: { tier: "free" },
        });
        const { id } = profile;
        expect(await log()).toMatchObject({
          userId: id,
          active: null,
          history: [],
        });
        return id;
      });

    const plan =
      await test.step("Личная программа жима, два подхода по 6–8", async () => {
        await hit(el("home-programs"));
        await el("new-program").click();
        await el("builder-name").fill(example.planName);
        await el('builder-day="0"').click();
        await el("builder-day-name").fill(example.day);
        await el("builder-add-item").click();
        await el('builder-pick="' + bench.id + '"').click();
        await el("builder-strategy").selectOption("double");
        await el("goal=weight").fill(String(weight));
        await el("goal=repsMin").fill("6");
        await el("goal=repsMax").fill("8");
        await el("builder-add-set").click();
        await el("builder-day-done").click();
        return submit<ProgramView>(
          page,
          el("builder-save"),
          "programs/operations",
        );
      });
    const item = plan.plan.blocks[0]!.days[0]!.items[0]!;
    expect(plan.plan.unit).toBe(unit);
    const goal = { weight, repsMin: 6, repsMax: 8, kind: "work" };
    expect(item).toMatchObject({
      exerciseId: bench.id,
      strategy: "double",
      sets: [goal, goal],
    });
    const gym =
      await test.step("Адаптивный режим и доступные веса в зале", async () => {
        await el("open-engine").click();
        await expect(el("engine-mode=manual")).toHaveAttribute(
          "aria-pressed",
          "true",
        );
        expect((await engine("engine-mode=adaptive")).mode).toBe("adaptive");
        await el("engine-gym-setup").click();
        await dialog.locator("[name=name]").fill(example.gymName);
        const items = dialog.locator(".gym-item");
        await items.first().locator("select").first().selectOption("barbell");
        await items.first().locator("[name=weights]").fill(example.weights);
        await dialog
          .getByRole("button", { name: example.add, exact: true })
          .click();
        await items.nth(1).locator("select").first().selectOption("bench");
        const gym = await submit<Gym>(
          page,
          dialog.locator("[type=submit]"),
          "gyms",
        );
        await el("return-engine").click();
        await expect(el("engine-gym")).toHaveValue(gym.id);
        await expect(el("engine-strategy")).toHaveValue("double");
        await section("home");
        await expect(el("home-target")).toHaveText(initial);
        return gym;
      });

    await test.step("Подготовить устройство до потери сети", async () => {
      await el("home-offline=setup").click();
      await el("enable-offline").click();
      await field("passphrase").fill(phrase);
      await field("repeatPhrase").fill(phrase);
      await el("create-vault").click();
      await expect(el("device-ready")).toBeVisible({ timeout: 35000 });
      await section("home");
      await synced();
      await expect(el("home-offline=ready").locator("time")).toBeVisible();
      await expect(el("home-start=plan")).toBeEnabled();
      await shot("01-ready");
    });

    async function finish(volume: number) {
      await el("finish").click();
      await el("confirm").click();
      await expect(el("summary-volume=total")).toContainText(
        volume.toLocaleString(locale) + " " + suffix,
      );
      const id = await el("summary").getAttribute("data-summary");
      expect(id).toBeTruthy();
      return id!;
    }
    const sessions: string[] = [];
    for (const n of [1, 2]) {
      await test.step(
        "Занятие " + n + " · " + startingWeight + ", дважды по 8",
        async () => {
          await expect(el("home-target")).toHaveText(initial);
          if (n === 1) await context.setOffline(true);
          else {
            await expect(el("home-previous")).toHaveText(
              startingWeight + " · 2 × 8",
            );
            await expect(el("home-comparable")).toHaveText(example.match);
            await shot("04-repeat");
          }
          await hit(el("home-start=plan"));
          await expect(rows).toHaveCount(2);
          for (const index of [0, 1]) {
            const row = rows.nth(index);
            if (n === 2)
              await expect(row.locator("[data-previous]")).toHaveText(
                startingWeight + " × 8",
              );
            await hit(row.locator(".edit-line"));
            await dialog.locator("[name=reps]").fill("8");
            await hit(dialog.locator("[type=submit]"));
            await expect(row).toHaveAttribute("data-done", "true");
            if (n === 1 && index === 0) {
              await expect(el("sync")).toHaveAttribute("data-pending", "2");
              await page.reload();
              await expect(el("account")).toHaveAttribute(
                "data-account",
                "unlock",
              );
              await expect(rows).toHaveCount(0);
              await field("passphrase").fill(phrase);
              await el("unlock").click();
              await expect(el("sync")).toHaveAttribute("data-pending", "2");
              await expect(row).toHaveAttribute("data-done", "true");
              await expect(row).toContainText(startingWeight + " × 8");
              await expect(rows.nth(1)).toHaveAttribute(
                "data-state",
                "current",
              );
              await shot("02-restored");
              await checkCurrent(page, "resumed offline");
            }
          }
          sessions.push(await finish(example.volume));
          if (n === 1) {
            await expect(el("sync")).toHaveAttribute("data-pending", "4");
            await expect(el("summary-pending")).toBeVisible();
            await expect(el("summary-calculate")).toHaveCount(0);
            await shot("03-pending");
            await context.setOffline(false);
          }
          await synced();
          const saved = await log();
          expect(saved.userId).toBe(owner);
          expect(saved.active).toBeNull();
          expect(saved.history.map((s) => s.id)).toEqual(
            [...sessions].reverse(),
          );
          const latest = saved.history[0]!;
          expect(latest.unit).toBe(unit);
          expect(latest.plan?.adjustments ?? []).toEqual([]);
          expect(
            latest.data.entries[0]!.sets.map((s) => [s.weight, s.reps, s.done]),
          ).toEqual([
            [weight, 8, true],
            [weight, 8, true],
          ]);
          const card = (await engine("summary-calculate")).cards[0]!;
          expect(card).toMatchObject({
            gymId: gym.id,
            itemId: item.id,
            options: { strategy: "double", maxStep },
            result: {
              comparableCount: n,
              reason: n === 1 ? "needTwo" : "increase",
              ruleVersion: "ENIX-PROG-02",
              originalWeight: weight,
            },
          });
          expect(
            card.result.sources
              .filter((s) => s.counted)
              .map((s) => s.sessionId)
              .sort(),
          ).toEqual([...sessions].sort());
          await expect(el("summary-comparable")).toContainText(
            n + example.count,
          );
          if (n === 1) {
            await expect(el("summary-proposal")).toHaveCount(0);
            await history();
            await section("home");
          } else {
            expect(card.result).toMatchObject({
              proposedWeight: raised,
              proposedReps: [6, 6],
            });
            await expect(el("summary-proposal")).toContainText(appliedWeight);
            await shot("05-suggestion", el("summary-next"));
            await el("summary-plan").click();
            await expect(el("engine-current")).toHaveAttribute(
              "data-engine-current",
              card.id,
            );
          }
        },
      );
    }

    const declined =
      await test.step("Отказ оставляет исходную цель и не запускает тренировку", async () => {
        await expect(el("engine-keep")).toBeEnabled();
        await shot("06-decision", el("engine-current"));
        const rejected = (await engine("engine-keep")).cards[0]!;
        expect(rejected.decision).toBe("rejected");
        await expect(el("start-plan")).toBeEnabled();
        await expect(el("accepted-targets")).toHaveCount(0);
        await section("home");
        await expect(el("home-start=plan")).toBeEnabled();
        await expect(el("home-target")).toHaveText(initial);
        const after = await log();
        expect(after.active).toBeNull();
        expect(after.history).toHaveLength(2);
        await shot("07-original");
        return rejected;
      });
    const accepted =
      await test.step("Повторный расчёт и согласие на одно занятие", async () => {
        await el("home-plan").click();
        await el("open-engine").click();
        await el("engine-gym").selectOption(gym.id);
        const proposal = (await engine("engine-evaluate")).cards[0]!;
        expect(proposal.id).not.toBe(declined.id);
        expect(proposal.reference).toEqual(declined.reference);
        expect(proposal.result).toMatchObject({
          reason: "increase",
          proposedWeight: raised,
          proposedReps: [6, 6],
        });
        const accepted = (await engine("engine-accept")).cards[0]!;
        expect(accepted).toMatchObject({
          id: proposal.id,
          decision: "accepted",
          acceptedWeight: raised,
        });
        await expect(el("accepted-targets")).toContainText(
          raised.toLocaleString(locale),
        );
        await expect(el("start-original")).toBeEnabled();
        await shot("08-once", el("slot-detail"));
        return accepted;
      });

    await test.step(`План ${startingWeight}, разовая цель ${appliedWeight} и два фактических подхода по 6`, async () => {
      await hit(el("start-plan"));
      await expect(rows).toHaveCount(2);
      await expect(el("targets")).toContainText(startingWeight);
      await expect(el("targets").locator("[data-applied-goal]")).toContainText(
        appliedWeight,
      );
      await synced();
      const active = (await log()).active!;
      expect(active.unit).toBe(unit);
      expect(active.plan?.reference).toEqual(accepted.reference);
      expect(active.plan?.day.items[0]!.sets).toEqual(item.sets);
      expect(active.plan?.adjustments).toMatchObject([
        { cardId: accepted.id, itemId: item.id, weight: raised, reps: [6, 6] },
      ]);
      expect(
        active.data.entries[0]!.sets.map((s) => [s.weight, s.reps, s.done]),
      ).toEqual([
        [raised, 6, false],
        [raised, 6, false],
      ]);
      await shot("09-applied");
      await checkCurrent(page, "applied goal");
      for (const row of await rows.all()) {
        await expect(row.locator("[data-previous]")).toHaveText(
          startingWeight + " × 8",
        );
        await expect(row.locator(".edit-line strong")).toHaveText(
          appliedWeight + " × 6",
        );
        await hit(row.locator(".check-line"));
        await expect(row).toHaveAttribute("data-done", "true");
        if ((await rows.nth(1).getAttribute("data-state")) === "current") {
          await synced();
          await checkCurrent(page, "during rest");
        }
      }
      sessions.push(await finish(example.raisedVolume));
      expect(sessions[2]).toBe(active.id);
      await synced();
      await expect(el("summary-base")).toBeVisible();
      await expect(
        el("summary-next").locator(".summary-next-goal strong"),
      ).toHaveText(initial);
      await shot("10-completed");
      await history();
      await expect(page.locator(".history-row")).toHaveCount(3);
      await page.locator(".history-row").first().click();
      await expect(dialog.locator(".history-set[data-done=true] b")).toHaveText(
        [appliedWeight + " × 6", appliedWeight + " × 6"],
      );
      await dialog.locator(".plan-stamp summary").click();
      await expect(dialog.locator("[data-applied-goal]")).toContainText(
        appliedWeight,
      );
      await expect(dialog.locator(".plan-stamp")).toContainText(startingWeight);
      await shot("11-history");
      await checkPlanSpace();
      await page.keyboard.press("Escape");
    });

    const completed =
      await test.step("Три уникальных занятия, одна рекомендация, исходная версия программы", async () => {
        const saved = await log();
        expect(saved.active).toBeNull();
        expect(new Set(sessions).size).toBe(3);
        expect(saved.history.map((s) => s.id)).toEqual([...sessions].reverse());
        expect(
          new Set(saved.history.map((s) => s.plan!.reference.slotId)).size,
        ).toBe(3);
        const latest = saved.history[0]!;
        expect(latest.plan?.day.items[0]!.sets).toEqual(item.sets);
        expect(latest.plan?.adjustments?.[0]?.cardId).toBe(accepted.id);
        expect(
          latest.data.entries[0]!.sets.map((s) => [s.weight, s.reps, s.done]),
        ).toEqual([
          [raised, 6, true],
          [raised, 6, true],
        ]);
        const { cards } = await read<EngineBook>(page, "engine");
        expect(
          cards.filter((card) => card.decision === "applied"),
        ).toMatchObject([
          {
            id: accepted.id,
            sessionId: latest.id,
            baseline: { status: "available" },
          },
        ]);
        expect(cards.find((card) => card.id === declined.id)?.decision).toBe(
          "rejected",
        );
        const book = await read<ProgramBook>(page, "programs");
        expect(book.programs).toMatchObject([
          { id: plan.id, version: plan.version, plan: plan.plan },
        ]);
        // The one-day floating cycle is archived after each completion. The
        // live schedule should offer its fourth occurrence with a fresh ID.
        const current = book.programs[0]!;
        expect(current.next).toMatchObject({
          ordinal: 4,
          dayId: plan.next!.dayId,
          status: "pending",
          sessionId: null,
        });
        expect(current.slots).toEqual([current.next]);
        for (const session of saved.history) {
          expect(session.plan!.reference).toMatchObject({
            programId: plan.id,
            version: plan.version,
          });
          expect(session.plan!.reference.slotId).not.toBe(current.next!.id);
        }
        return latest;
      });

    await test.step("Отчёт за семь дней и точный подход рекорда", async () => {
      await section("progress");
      await expect(el("report-work")).toHaveText("6");
      const report = await submit<AnalyticsReport>(
        page,
        el('period="7"'),
        "analytics?**",
      );
      expect(report.userId).toBe(owner);
      expect(report.previous).toBeFalsy();
      expect(report.current).toMatchObject({
        sessions: 3,
        workSets: 6,
        warmupSets: 0,
        volumes: [{ load: "total", unit, work: example.total }],
      });
      expect(report.current.workouts.map((w) => w.sessionId).sort()).toEqual(
        [...sessions].sort(),
      );
      await expect(el("report-result").locator("h2")).toHaveText(
        example.result,
      );
      await expect(el("report-work")).toHaveText("6");
      await expect(el("analytics-volume=total")).toContainText(
        locale === "en" ? /4,?900/ : /2\s?230/,
      );
      await shot("12-report", el("report-result"));
      const series = report.series.find((s) => s.exerciseId === bench.id)!;
      expect(series.points).toHaveLength(6);
      const record = series.records.find((r) => r.metric === "weight")!.source;
      expect(record).toMatchObject({
        sessionId: completed.id,
        revision: completed.revision,
        weight: raised,
        reps: 6,
        entryId: item.id,
      });
      expect(completed.data.entries[0]!.sets.map((set) => set.id)).toContain(
        record.setId,
      );
      await el("analytics-tab=strength").click();
      const link = el("analytics-record=weight");
      await expect(link).toHaveAttribute("data-analytics-source", completed.id);
      await expect(link).toHaveAttribute("data-set", record.setId);
      await link.click();
      await expect(el("source-set")).toHaveAttribute(
        "data-source-set",
        record.setId,
      );
      await expect(el("source-set")).toContainText(appliedWeight + " × 6");
      await shot("13-record");
      await checkPlanSpace();
    });
  });
}
