import { describe, expect, it } from "vitest";
import { homeExample, homeTime } from "../fixtures/home";
import { asOf } from "../../apps/web/app/programs/schedule";
import { chosenProgram, weekFacts } from "../../apps/web/app/account/homeModel";
import { historyRows } from "../../apps/web/app/training/historyModel";
import { calendarAt } from "../../apps/web/app/account/calendar";

const now = new Date(homeTime);
describe("the next day on the home screen", () => {
  it("uses the last program among equally available plans until the owner pins a different one", () => {
    const { program, second, book, log } = homeExample();
    book.programs = [second, program];
    expect(chosenProgram(book, log.history, now)?.id).toBe(program.id);
    book.primaryProgramId = second.id;
    expect(chosenProgram(book, log.history, now)?.id).toBe(second.id);
    second.next = null;
    expect(chosenProgram(book, log.history, now)?.id).toBe(second.id);
  });
  it("respects a fixed date, leaves skipped days behind, and keeps tomorrow out of today", () => {
    const { program, second, book, log } = homeExample();
    second.plan.mode = "fixed";
    second.slots.forEach((s, i) => (s.date = "2026-12-" + (11 + i)));
    second.next = second.slots[0]!;
    const projected = asOf(second, now);
    expect(projected.slots[0]!.status).toBe("skipped");
    expect(projected.next?.date).toBe("2026-12-12");
    book.programs = [program, projected];
    expect(chosenProgram(book, log.history, now)?.id).toBe(second.id);
    projected.next!.date = "2026-12-13";
    expect(chosenProgram(book, log.history, now)?.id).toBe(program.id);
    expect(second.slots[0]!.status).toBe("pending");
  });
  it("falls back coherently when the pinned program is unavailable or there are no programs left", () => {
    const { program, book, log } = homeExample();
    book.primaryProgramId = crypto.randomUUID();
    expect(chosenProgram(book, log.history, now)?.id).toBe(program.id);
    book.programs = [];
    expect(chosenProgram(book, log.history, now)).toBeNull();
  });
  it("counts actual starts within the civil week and does not invent time for an import", () => {
    const { log, profile } = homeExample();
    const { week } = calendarAt(now, profile.locale, profile.timeZone);
    const facts = () => weekFacts(historyRows(log.history), week);
    expect(facts()).toMatchObject({
      sessions: 2,
      minutes: 104,
      done: log.history.flatMap((s) => s.data.entries).flatMap((e) => e.sets)
        .length,
    });
    log.history[1]!.importSource = "fitnotes";
    expect(facts().minutes).toBeNull();
    log.history[1]!.startedAt = "2026-12-06T09:00:00Z";
    expect(facts()).toMatchObject({ sessions: 1, minutes: 52 });
    log.history = [];
    expect(facts()).toMatchObject({ sessions: 0, done: 0, minutes: null });
  });
});
