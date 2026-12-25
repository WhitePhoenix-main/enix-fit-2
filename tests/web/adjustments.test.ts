import { describe, it, expect } from "vitest";
import {
  acceptedOnly,
  appliedLabel,
  forNext,
  selectedTargets,
} from "../../apps/web/app/engine/adjustments";
import { example } from "../fixtures/engine";
import { plannedStart } from "../../apps/web/app/programs/model";
import {
  Changed,
  enqueue,
  snapshot,
  canKeepFree,
  keepFree,
} from "../../apps/web/app/offline/queue";

function approved() {
  const data = example();
  data.card.decision = "accepted";
  data.card.acceptedWeight = 52.5;
  const { profile, program, engine, library } = data;
  const saved = acceptedOnly(engine);
  const targets = forNext(program, saved);
  const local = snapshot(
    profile,
    library,
    { userId: profile.id, history: [], active: null },
    { userId: profile.id, programs: [program] },
    saved,
  );
  return { ...data, local, saved, targets };
}
describe("one workout decisions", () => {
  it("keeps decisions separate from warm-ups, feedback and original targets", () => {
    const { profile, program, targets, item, card } = approved();
    item.sets.unshift({
      ...item.sets[0]!,
      id: crypto.randomUUID(),
      kind: "warmup",
      weight: 20,
    });
    const start = plannedStart(profile, program, targets);
    expect(start.adjustmentIds).toEqual([card.id]);
    expect(
      start.data.entries[0]!.sets.map((s) => [
        s.weight,
        s.reps,
        s.rir,
        s.rpe,
        s.done,
      ]),
    ).toEqual([
      [20, 6, null, null, false],
      [52.5, 6, null, null, false],
      [52.5, 6, null, null, false],
    ]);
    expect(item.sets.map((g) => g.weight)).toEqual([20, 50, 50]);
    expect(plannedStart(profile, program).adjustmentIds).toBeUndefined();
    expect(appliedLabel(targets[0]!, "ru", "kg")).toBe("2 × (52,5 кг × 6)");
  });
  it("persists only confirmed targets, never history evidence or expired offers", () => {
    const { engine, card, saved } = approved();
    expect(JSON.stringify(saved)).not.toContain(
      card.result.sources[0]!.sessionId,
    );
    expect(saved.items).toHaveLength(1);
    for (const decision of ["rejected", "open", "applied", "expired"] as const)
      expect(
        acceptedOnly({ ...engine, cards: [{ ...card, decision }] }).items,
      ).toEqual([]);
    expect(acceptedOnly({ ...engine, mode: "manual" }).items).toEqual([]);
  });
  it("keeps an old or unverifiable decision out of a new workout and the device cache", () => {
    const { program, engine, card, saved } = approved();
    const previous = structuredClone(saved);
    previous.items[0]!.target.ruleVersion = "ENIX-PROG-01";
    expect(forNext(program, previous)).toEqual([]);
    card.result.sources[0]!.counted = false;
    expect(acceptedOnly(engine).items).toEqual([]);
    card.result.sources[0]!.counted = true;
    card.result.ruleVersion = "ENIX-PROG-01";
    expect(acceptedOnly(engine).items).toEqual([]);
  });
  it("does not apply unknown, inconsistent or duplicate targets", () => {
    const { program, saved, card } = approved();
    const decision = saved.items[0]!;
    for (const invalid of [
      { unit: "lb" },
      { slotId: crypto.randomUUID() },
      { programId: crypto.randomUUID() },
      { version: 2 },
      { exerciseId: crypto.randomUUID() },
      { target: { ...decision.target, reps: [12, 12] } },
    ]) {
      expect(
        forNext(program, { ...saved, items: [{ ...decision, ...invalid }] }),
      ).toEqual([]);
    }
    expect(forNext(program, { ...saved, items: [decision, decision] })).toEqual(
      [],
    );
    expect(selectedTargets(program, saved, [card.id, card.id])).toBeNull();
    expect(selectedTargets(program, undefined, [card.id])).toBeNull();
    expect(selectedTargets(program, undefined, undefined)).toEqual([]);
  });
  it("validates the draft offline and detaches it only on a deliberate conflict choice", () => {
    const { profile, program, targets, local } = approved();
    const body = plannedStart(profile, program, targets);
    const tampered = structuredClone(body);
    tampered.data.entries[0]!.sets[0]!.weight = 60;
    expect(() => enqueue(local, tampered)).toThrow(Changed);
    expect(() => enqueue({ ...local, targets: undefined }, body)).toThrow(
      Changed,
    );
    const { session, next } = enqueue(local, body);
    expect(session.plan?.adjustments).toEqual(targets);
    expect(session.plan!.day.items[0]!.sets[0]!.weight).toBe(50);
    const conflict = {
      operationId: body.operationId,
      local: session,
      remote: null,
      code: "adjustment_changed",
    };
    expect(canKeepFree(next, conflict)).toBe(true);
    const free = keepFree(next, conflict);
    expect(free.log.active!.data).toEqual(session.data);
    expect(free.queue[0]!.adjustmentIds).toBeUndefined();
    expect(free.queue[0]!.plan).toBeUndefined();
  });
});
