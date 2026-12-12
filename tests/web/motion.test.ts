import { describe, expect, it } from "vitest";
import {
  movements,
  pose,
  type Point,
} from "../../apps/web/app/library/motionGeometry";

function distance(a: Point, b: Point) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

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
        expect(limb.ankle).toEqual(start[key].ankle);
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
    else if (start.bench)
      expect(end.near.wrist[1]).toBeLessThan(start.near.wrist[1]);
    else if (start.curl)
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
