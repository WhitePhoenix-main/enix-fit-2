// Local model coordinates. Y points up, Z separates the two sides of the body.
export type Point = readonly [number, number, number];
export const movements = [
  "squat",
  "goblet",
  "pushup",
  "kneePushup",
  "bench",
  "dumbbellBench",
  "dumbbellCurl",
  "barbellCurl",
] as const;
export type Movement = (typeof movements)[number];
export type Side = -1 | 1;
export const add = ([x, y, z]: Point, [a, b, c]: Point): Point => [
  x + a,
  y + b,
  z + c,
];
const scale = ([x, y, z]: Point, k: number): Point => [x * k, y * k, z * k];
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vector = (from: Point, to: Point) => add(to, scale(from, -1));
const length = (v: Point) => Math.hypot(...v);
const unit = (v: Point) => scale(v, 1 / length(v));
const lateral = (p: Point, z: number) => add(p, [0, 0, z]);
const radians = (degrees: number) => (degrees * Math.PI) / 180;
const torsoLength = 54;

// Intersect two spheres and choose the point nearest the bend direction.
// The bend direction prevents elbows/knees flipping to the opposite solution.
function hinge(
  start: Point,
  end: Point,
  first: number,
  second: number,
  bend: Point,
): Point {
  const axis = vector(start, end);
  const d = length(axis);
  const along = (first * first - second * second + d * d) / (2 * d);
  const direction = unit(axis);
  const perpendicular = unit(
    add(bend, scale(direction, -dot(direction, bend))),
  );
  const rise = Math.sqrt(Math.max(0, first * first - along * along));
  return add(add(start, scale(direction, along)), scale(perpendicular, rise));
}

export function pose(media: Movement, progress: number) {
  const t = Math.max(0, Math.min(1, progress));
  const bench = media === "bench" || media === "dumbbellBench";
  const push = media === "pushup" || media === "kneePushup";
  const curl = media === "barbellCurl" || media === "dumbbellCurl";
  const knees = media === "kneePushup";
  const squat = media === "squat" || media === "goblet";
  const dip = squat ? t : 0;
  const tilt = radians(3 + (media === "goblet" ? 25 : 31) * dip);
  // Keep the push-up trunk and thighs collinear as the whole body pivots.
  const thighRun = Math.sqrt(45 ** 2 - 3 ** 2);
  const anchor: Point = knees ? [-38, 6, 0] : [-80, 17, 0];
  const rigidLength = torsoLength + thighRun + (knees ? 0 : 42);
  const slope = (60 - 39 * t - anchor[1]) / rigidLength;
  const axis: Point = push
    ? [Math.sqrt(1 - slope * slope), slope, 0]
    : bench
      ? [-1, 0, 0]
      : [Math.sin(tilt), Math.cos(tilt), 0];
  const front: Point = [axis[1], -axis[0], 0];
  const hip: Point = push
    ? add(anchor, scale(axis, rigidLength - torsoLength))
    : bench
      ? [0, 52, 0]
      : [-4 - 20 * dip, 94 - 48 * dip, 0];
  const shoulder = add(hip, scale(axis, torsoLength));
  const head = add(add(shoulder, scale(axis, 22)), scale(front, bench ? 0 : 3));
  const handX =
    anchor[0] +
    Math.sqrt(rigidLength ** 2 - (60 - anchor[1]) ** 2) -
    (knees ? 0 : 7);

  function limb(side: Side) {
    const pelvis = lateral(hip, 9 * side);
    const ankle: Point = push
      ? knees
        ? [anchor[0] - Math.sqrt(42 ** 2 - 10 ** 2), 16, 12 * side]
        : lateral(anchor, 12 * side)
      : bench
        ? [48, 8, 19 * side]
        : [0, 8, 15 * side];
    const knee = push
      ? lateral(add(anchor, scale(axis, knees ? 0 : 42)), 12 * side)
      : hinge(ankle, pelvis, 42, 45, [1, 0, side * 0.15]);
    const joint = lateral(shoulder, 18 * side);
    let wrist: Point;
    let elbow: Point;
    if (curl) {
      const angle = radians(19 + 128 * t);
      const spread = media === "dumbbellCurl" ? 6 : 0;
      const reach = Math.sqrt(27 ** 2 - spread ** 2);
      elbow = add(joint, [4, -Math.sqrt(30 ** 2 - 4 ** 2 - 2 ** 2), 2 * side]);
      wrist = add(elbow, [
        reach * Math.sin(angle),
        -reach * Math.cos(angle),
        spread * side,
      ]);
    } else if (push) {
      wrist = [handX, 5, 21 * side];
      elbow = hinge(joint, wrist, 30, 27, [-14, 10, side * 24]);
    } else if (bench) {
      const spread = media === "bench" ? 40 : 25 + 15 * t;
      const top = media === "bench" ? 104 : 108;
      wrist = [shoulder[0] + 15 * t, top + (65 - top) * t, spread * side];
      elbow = hinge(joint, wrist, 30, 27, [15, 0, 22 * side]);
    } else if (media === "goblet") {
      wrist = add(shoulder, [20, -6, 6 * side]);
      elbow = hinge(joint, wrist, 30, 27, [0, -1, 0.12 * side]);
    } else {
      const angle = radians(11 + 79 * t);
      elbow = add(joint, [30 * Math.sin(angle), -30 * Math.cos(angle), 0]);
      wrist = add(elbow, [
        27 * Math.sin(angle + 0.12),
        -27 * Math.cos(angle + 0.12),
        0,
      ]);
    }
    return { ankle, knee, hip: pelvis, shoulder: joint, elbow, wrist };
  }
  const yaw = radians(bench ? -26 : push ? 23 : curl ? 40 : 32);
  const pitch = radians(bench ? 13 : push ? 9 : 8);
  function project([x, y, z]: Point): [number, number] {
    return [
      x * Math.cos(yaw) - z * Math.sin(yaw),
      -y * Math.cos(pitch) +
        Math.sin(pitch) * (z * Math.cos(yaw) + x * Math.sin(yaw)),
    ];
  }
  return {
    hip,
    shoulder,
    head,
    near: limb(1),
    far: limb(-1),
    bench,
    push,
    knees,
    curl,
    project,
  };
}
export type Pose = ReturnType<typeof pose>;
