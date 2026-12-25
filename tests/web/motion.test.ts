import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import registry from "../../assets/exercises/registry.json";
import catalog from "../../backend/Modules/Exercises/Content/exercises.json";
import { Motion } from "../../apps/web/app/library/Motion";
import {
  add,
  freeWeights,
  movements,
  motionFrame,
  pose,
  type Point,
  type Pose,
} from "../../apps/web/app/library/motionGeometry";

function distance(a: Point, b: Point) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

const additions = [
  "barbellRow",
  "dumbbellRow",
  "latPulldown",
  "pullup",
  "romanianDeadlift",
  "dumbbellRdl",
] as const;

it.each(additions)(
  "R04 · %s has a local v1 diagram matching its exercise",
  (key) => {
    expect(movements).toContain(key);
    expect(registry.assets.find((asset) => asset.key === key)).toEqual({
      key,
      version: 1,
      exerciseVersion: 1,
      exerciseId:
        "00000004-0000-4000-8000-" +
        String(additions.indexOf(key) + 9).padStart(12, "0"),
      status: "local",
    });
  },
);

describe.each(movements)("%s geometry", (media) => {
  const start = pose(media, 0);
  const end = pose(media, 1);
  it("preserves segment lengths and support points throughout the cycle", () => {
    let previous = start;
    for (let frame = 0; frame <= 100; frame++) {
      const current = pose(media, frame / 100);
      expect(distance(current.hip, current.shoulder)).toBeCloseTo(54, 8);
      for (const key of ["near", "far"] as const) {
        const limb = current[key];
        expect(distance(limb.hip, limb.knee)).toBeCloseTo(45, 8);
        expect(distance(limb.knee, limb.ankle)).toBeCloseTo(42, 8);
        expect(distance(limb.shoulder, limb.elbow)).toBeCloseTo(30, 8);
        expect(distance(limb.elbow, limb.wrist)).toBeCloseTo(27, 8);
        if (current.hanging) {
          expect(limb.wrist).toEqual(start[key].wrist);
          for (const point of ["ankle", "knee", "hip", "shoulder"] as const) {
            const origin = start[key][point];
            expect(limb[point][0]).toBeCloseTo(origin[0], 8);
            expect(limb[point][1] - origin[1]).toBeCloseTo(
              current.hip[1] - start.hip[1],
              8,
            );
            expect(limb[point][2]).toBeCloseTo(origin[2], 8);
          }
          expect(limb.ankle[1]).toBeGreaterThan(20);
        } else expect(limb.ankle).toEqual(start[key].ankle);
        expect(distance(previous[key].elbow, limb.elbow)).toBeLessThan(4);
        expect(distance(previous[key].knee, limb.knee)).toBeLessThan(4);
        for (const point of Object.values(limb)) {
          expect(point[1]).toBeGreaterThan(0);
          expect(current.project(point).every(Number.isFinite)).toBe(true);
        }
        if (current.push) {
          expect(limb.wrist).toEqual(start[key].wrist);
          if (current.knees) expect(limb.knee).toEqual(start[key].knee);
          // A single straight line from the support to the shoulder in the sagittal plane.
          const support = current.knees ? limb.knee : limb.ankle;
          const dx = current.shoulder[0] - support[0],
            dy = current.shoulder[1] - support[1];
          expect(
            (limb.hip[0] - support[0]) * dy - (limb.hip[1] - support[1]) * dx,
          ).toBeCloseTo(0, 7);
        }
        if (current.bench) {
          expect(current.head).toEqual(start.head);
          expect(limb.hip).toEqual(start[key].hip);
          expect(limb.shoulder).toEqual(start[key].shoulder);
        }
        if (current.curl) expect(limb.elbow).toEqual(start[key].elbow);
      }
      const [left, right] = [current.near.wrist, current.far.wrist];
      expect(left).toEqual([right[0], right[1], -right[2]]);
      previous = current;
    }
  });
  it("moves through distinct endpoints with the intended equipment spacing", () => {
    const hands = (p: typeof start) => distance(p.near.wrist, p.far.wrist);
    if (start.push) expect(end.shoulder[1]).toBeLessThan(start.shoulder[1]);
    else if (start.hanging)
      expect(end.shoulder[1]).toBeGreaterThan(start.shoulder[1]);
    else if (start.bench || start.overhead)
      expect(end.near.wrist[1]).toBeLessThan(start.near.wrist[1]);
    else if (start.curl || start.row)
      expect(end.near.wrist[1]).toBeGreaterThan(start.near.wrist[1]);
    else {
      expect(end.hip[1]).toBeLessThan(start.hip[1]);
      expect(end.hip[0]).toBeLessThan(start.hip[0]);
    }
    if (media === "dumbbellBench")
      expect(hands(start)).toBeLessThan(hands(end));
    else expect(hands(start)).toBeCloseTo(hands(end));
  });
});

const loads = {
  barbellRow: ["barbell"],
  dumbbellRow: ["dumbbell", "dumbbell"],
  latPulldown: ["pulldown-bar"],
  pullup: ["pullup-bar"],
  romanianDeadlift: ["barbell"],
  dumbbellRdl: ["dumbbell", "dumbbell"],
} as const;

describe.each(additions)("%s diagram", (media) => {
  it("keeps the body and load within the canvas at both ends, mid-pull and in the thumbnail", () => {
    for (const phase of [0, 0.5, 1, 0.85]) {
      const p = pose(media, phase);
      const [x, y, w, h] = motionFrame(p, phase === 0.85);
      function fits(point: Point, r: number) {
        const [u, v] = p.project(point);
        expect(
          Math.min(u - x, x + w - u, v - y, y + h - v),
        ).toBeGreaterThanOrEqual(r);
      }
      fits(p.head, 14);
      for (const side of [p.far, p.near]) {
        for (const point of Object.values(side)) fits(point, 6);
        const [u, v] = p.project(side.ankle);
        expect(u + 18).toBeLessThan(x + w);
        expect(v + (p.hanging ? 15 : 8)).toBeLessThan(y + h);
      }
      for (const load of Object.values(freeWeights(media, p))) {
        if (!load) continue;
        for (const sign of [-1, 1]) {
          fits(load.at((load.span + 3) * sign), load.radius + 1);
        }
      }
      if (p.overhead) {
        const { center, span, drop, machine } = p.overhead;
        for (const sign of [-1, 1]) {
          fits(add(center, [0, drop, sign * span]), 2);
          if (p.hanging) fits(add(center, [0, 17, sign * (span + 6)]), 2);
        }
        if (machine) {
          fits(machine.pulley, 6);
          fits(machine.returnPulley, 6);
          fits(machine.plates, 11);
          fits(add(machine.plates, [0, -25, 0]), 3);
        }
      }
    }
  });

  it("uses the same equipment in the static thumbnail and labelled player", () => {
    const card = catalog.find((entry) => entry.media === media)!;
    for (const locale of ["ru", "en"] as const) {
      const name = card[locale].name;
      const thumb = renderToStaticMarkup(
        createElement(Motion, { media, locale, compact: true }),
      );
      const full = renderToStaticMarkup(
        createElement(Motion, { media, locale, name }),
      );
      for (const markup of [thumb, full]) {
        expect(
          [...markup.matchAll(/data-motion-load="([^"]+)"/g)].map(
            (match) => match[1],
          ),
        ).toEqual(loads[media]);
        expect(markup).not.toMatch(/NaN|Infinity|<image\b/);
      }
      expect(thumb).toContain('aria-hidden="true"');
      expect(thumb).not.toContain("<button");
      expect(full).toContain(`aria-label="${name}"`);
      expect(full).toContain(locale === "ru" ? "Воспроизвести" : "Play");
    }
  });
});

it.each([
  "barbellRow",
  "dumbbellRow",
  "romanianDeadlift",
  "dumbbellRdl",
] as const)(
  "%s keeps each hand centred on its grip and the weights off the floor",
  (media) => {
    for (let i = 0; i <= 100; i++) {
      const p = pose(media, i / 100);
      const weights = freeWeights(media, p);
      const bar = media === "barbellRow" || media === "romanianDeadlift";
      expect(!!weights.far).toBe(!bar);
      for (const side of ["near", "far"] as const) {
        const { wrist } = p[side];
        const weight = (bar ? weights.near : weights[side])!;
        const offset = bar ? wrist[2] : 0;
        expect(weight.at(offset)).toEqual(wrist);
        expect(Math.abs(offset) + 4).toBeLessThan(weight.span);
        expect(weight.at(0)[1]).toBeGreaterThan(weight.radius);
        const axis = media === "dumbbellRow" ? 0 : 2;
        expect(weight.at(1)[axis] - weight.at(0)[axis]).toBeCloseTo(1);
      }
    }
  },
);

it.each(["barbellRow", "dumbbellRow"] as const)(
  "%s pulls to the abdomen without lifting the torso",
  (media) => {
    let prev = pose(media, 0);
    expect(prev.near.wrist[0]).toBeCloseTo(prev.shoulder[0]);
    expect(distance(prev.near.wrist, prev.near.shoulder)).toBeCloseTo(57);
    for (let i = 1; i <= 100; i++) {
      const p = pose(media, i / 100);
      expect(p.head).toEqual(prev.head);
      expect(p.hip).toEqual(prev.hip);
      expect(p.near.knee).toEqual(prev.near.knee);
      expect(p.near.wrist[1]).toBeGreaterThan(prev.near.wrist[1]);
      expect(p.near.wrist[0]).toBeLessThan(prev.near.wrist[0]);
      prev = p;
    }
    expect(prev.near.elbow[0]).toBeLessThan(prev.near.wrist[0]);
    expect(prev.near.elbow[1]).toBeGreaterThan(prev.near.wrist[1]);
    const abdomen = add(prev.hip, [
      (prev.shoulder[0] - prev.hip[0]) / 2,
      (prev.shoulder[1] - prev.hip[1]) / 2,
      0,
    ]);
    expect(
      distance(abdomen, [prev.near.wrist[0], prev.near.wrist[1], 0]),
    ).toBeLessThan(16);
  },
);

it.each(["romanianDeadlift", "dumbbellRdl"] as const)(
  "%s hinges from standing with straight arms and the load close to the legs",
  (media) => {
    let prev = pose(media, 0);
    expect(prev.shoulder[1] - prev.hip[1]).toBeGreaterThan(53);
    expect(Math.abs(prev.hip[1] - prev.near.wrist[1])).toBeLessThan(4);
    for (let i = 1; i <= 100; i++) {
      const p = pose(media, i / 100);
      const { wrist, shoulder, knee, ankle, hip } = p.near;
      expect(hip[0]).toBeLessThan(prev.hip[0]);
      expect(wrist[1]).toBeLessThan(prev.near.wrist[1]);
      expect(distance(shoulder, wrist)).toBeCloseTo(57, 8);
      expect(Math.abs(knee[0] - ankle[0])).toBeLessThan(2);
      const thighFraction = Math.max(
        0,
        (wrist[1] - knee[1]) / (hip[1] - knee[1]),
      );
      const clearance = wrist[0] - knee[0] - (hip[0] - knee[0]) * thighFraction;
      expect(clearance).toBeGreaterThan(8);
      expect(clearance).toBeLessThan(21);
      prev = p;
    }
    expect(prev.near.wrist[1]).toBeLessThan(prev.near.knee[1]);
  },
);

function cableLength(p: Pose) {
  const { center, machine } = p.overhead!;
  const { pulley, returnPulley, plates } = machine!;
  return (
    distance(center, pulley) +
    distance(pulley, returnPulley) +
    distance(returnPulley, plates)
  );
}

it.each(["latPulldown", "pullup"] as const)(
  "%s starts at full reach and keeps both hands on the bar",
  (media) => {
    const start = pose(media, 0);
    expect(distance(start.near.wrist, start.near.shoulder)).toBeCloseTo(57);
    let prev = start;
    for (let i = 1; i <= 100; i++) {
      const p = pose(media, i / 100);
      const { center, grip, machine } = p.overhead!;
      expect(p.near.wrist).toEqual(add(center, [0, 0, grip]));
      expect(p.far.wrist).toEqual(add(center, [0, 0, -grip]));
      expect(center[0]).toBeGreaterThan(p.head[0] + 11);
      const elbowDrop = (f: Pose) => f.shoulder[1] - f.near.elbow[1];
      expect(elbowDrop(p)).toBeGreaterThan(elbowDrop(prev));
      if (media === "latPulldown") {
        const { seat, pad, plates } = machine!;
        expect(p.hip).toEqual(start.hip);
        expect(p.shoulder).toEqual(start.shoulder);
        expect(p.shoulder[0]).toBeLessThan(p.hip[0]);
        expect(p.hip[1] - seat[1]).toBeCloseTo(10);
        const thighY =
          p.hip[1] + ((p.near.knee[1] - p.hip[1]) * pad[0]) / p.near.knee[0];
        expect(Math.abs(pad[1] - thighY - 12)).toBeLessThan(1);
        expect(plates[1]).toBeGreaterThan(prev.overhead!.machine!.plates[1]);
        expect(cableLength(p)).toBeCloseTo(cableLength(start), 8);
      } else {
        expect(machine).toBeNull();
        expect(p.hip[1]).toBeGreaterThan(prev.hip[1]);
      }
      prev = p;
    }
    if (media === "pullup")
      expect(prev.head[1] - 10.5).toBeCloseTo(prev.near.wrist[1]);
    else expect(prev.shoulder[1] - prev.near.wrist[1]).toBeCloseTo(5);
  },
);
