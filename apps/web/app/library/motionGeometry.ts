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
  "barbellRow",
  "dumbbellRow",
  "latPulldown",
  "pullup",
  "romanianDeadlift",
  "dumbbellRdl",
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
const armLength = 30 + 27;
const cameraYaw: Partial<Record<Movement, number>> = {
  bench: -26,
  dumbbellBench: -26,
  pushup: 23,
  kneePushup: 23,
  barbellCurl: 40,
  dumbbellCurl: 40,
  latPulldown: 38,
  pullup: 62,
  romanianDeadlift: 43,
  dumbbellRdl: 43,
};

// Keep the shin nearly vertical as the hips travel back. Compute each leg
// from its segment lengths so the lifted load never pulls a foot off the floor.
function hipHinge(t: number) {
  const shinX = 1.2 - 1.8 * t;
  const thighX = 3 + 22 * t;
  const kneeY = 8 + Math.sqrt(42 ** 2 - 3 ** 2 - shinX ** 2);
  const hipY = kneeY + Math.sqrt(45 ** 2 - 3 ** 2 - thighX ** 2);
  const hip: Point = [shinX - thighX, hipY, 0];
  const knee = (side: Side): Point => [shinX, kneeY, 12 * side];
  return { hip, knee };
}

// A constant cable length connects the moving handle and selected plates.
// The pull-up inverts this relationship: hands stay put and the torso moves.
function overheadPull(seated: boolean, shoulderX: number, t: number) {
  const x = seated ? 8 : 16;
  const grip = seated ? 36 : 31;
  const reach = Math.sqrt(
    armLength ** 2 - (x - shoulderX) ** 2 - (grip - 18) ** 2,
  );
  const travel = (reach - (seated ? -5 : 11.5)) * t * (0.6 + 0.4 * t);
  const hipY = seated ? 59 : 219 - reach - torsoLength + travel;
  const initialY = hipY + Math.sqrt(torsoLength ** 2 - shoulderX ** 2) + reach;
  const center: Point = [x, seated ? initialY - travel : 219, 0];
  const pulley: Point = [x, 187, 0];
  const returnPulley: Point = [95, 187, 0];
  const plates: Point = [95, 33 + travel, 0];
  const seat: Point = [0, hipY - 10, 0];
  const pad: Point = [26, hipY + 7, 0];
  const machine = seated ? { pulley, returnPulley, plates, seat, pad } : null;
  return { hipY, center, grip, machine, span: 52, drop: seated ? -5 : 0 };
}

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
  const row = media === "barbellRow" || media === "dumbbellRow";
  const deadlift = media === "romanianDeadlift" || media === "dumbbellRdl";
  const seated = media === "latPulldown";
  const hanging = media === "pullup";
  const dip = squat ? t : 0;
  function torsoTilt() {
    if (row) return 61;
    if (deadlift) return 3 + 72 * t;
    if (seated) return -10;
    if (hanging) return 0;
    return 3 + (media === "goblet" ? 25 : 31) * dip;
  }
  const tilt = radians(torsoTilt());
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
  const overhead =
    seated || hanging ? overheadPull(seated, axis[0] * torsoLength, t) : null;
  const lift = deadlift ? hipHinge(t) : null;
  function pelvisPosition(): Point {
    if (push) return add(anchor, scale(axis, rigidLength - torsoLength));
    if (bench) return [0, 52, 0];
    if (row) return [-23, 86, 0];
    if (overhead) return [0, overhead.hipY, 0];
    if (lift) return lift.hip;
    return [-4 - 20 * dip, 94 - 48 * dip, 0];
  }
  const hip = pelvisPosition();
  const shoulder = add(hip, scale(axis, torsoLength));
  const head = add(add(shoulder, scale(axis, 22)), scale(front, bench ? 0 : 3));
  const handX =
    anchor[0] +
    Math.sqrt(rigidLength ** 2 - (60 - anchor[1]) ** 2) -
    (knees ? 0 : 7);

  function limb(side: Side) {
    const pelvis = lateral(hip, 9 * side);
    function anklePosition(): Point {
      if (push)
        return knees
          ? [anchor[0] - Math.sqrt(42 ** 2 - 10 ** 2), 16, 12 * side]
          : lateral(anchor, 12 * side);
      if (bench) return [48, 8, 19 * side];
      if (hanging) return add(hip, [-8, -84, 9 * side]);
      return [seated ? 44 : 0, 8, 15 * side];
    }
    const ankle = anklePosition();
    const knee = push
      ? lateral(add(anchor, scale(axis, knees ? 0 : 42)), 12 * side)
      : (lift?.knee(side) ?? hinge(ankle, pelvis, 42, 45, [1, 0, side * 0.15]));
    const joint = lateral(shoulder, 18 * side);
    let wrist: Point;
    let elbow: Point;
    if (row) {
      // Start with the arms vertical. Draw both hands towards the abdomen,
      // following a shallow arc that keeps the bar in front of the thighs.
      const spread = media === "barbellRow" ? 4 : 6;
      const start = add(joint, [
        0,
        -Math.sqrt(armLength ** 2 - spread ** 2),
        side * spread,
      ]);
      const target = add(add(pelvis, scale(axis, 26)), scale(front, 14));
      wrist = [
        start[0] + (target[0] - start[0]) * t * t,
        start[1] + (target[1] - start[1]) * t,
        start[2],
      ];
      elbow = hinge(joint, wrist, 30, 27, [-1, 0, side * 0.18]);
    } else if (lift) {
      // The arms stay straight. The grip travels just in front of the shins.
      const dx = 10.5 - shoulder[0];
      const spread = media === "romanianDeadlift" ? 5 : 7;
      const arm: Point = [
        dx,
        -Math.sqrt(armLength ** 2 - dx ** 2 - spread ** 2),
        side * spread,
      ];
      wrist = add(joint, arm);
      elbow = add(joint, scale(arm, 30 / armLength));
    } else if (overhead) {
      wrist = lateral(overhead.center, side * overhead.grip);
      elbow = hinge(joint, wrist, 30, 27, [
        hanging ? -0.5 : -1 + 0.45 * t,
        -2.7,
        side * 1.08,
      ]);
    } else if (curl) {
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
  const yaw = radians(cameraYaw[media] ?? 32);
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
    row,
    deadlift,
    hanging,
    overhead,
    project,
  };
}
export type Pose = ReturnType<typeof pose>;

export function freeWeights(media: Movement, p: Pose) {
  const bar =
    media === "bench" ||
    media === "barbellCurl" ||
    media === "barbellRow" ||
    media === "romanianDeadlift";
  const neutral = media === "dumbbellRow";
  const pair =
    neutral ||
    media === "dumbbellBench" ||
    media === "dumbbellCurl" ||
    media === "dumbbellRdl";
  const span = bar ? (p.bench ? 72 : 56) : media === "dumbbellRdl" ? 13 : 11;
  const radius = bar ? (p.bench ? 15 : 12) : p.deadlift ? 7.3 : 6.5;
  function weight(hand: Point) {
    const center: Point = bar ? [hand[0], hand[1], 0] : hand;
    const at = (offset: number) =>
      add(center, neutral ? [offset, 0, 0] : [0, 0, offset]);
    return {
      at,
      span,
      radius,
      bar,
      neutral,
      hands: bar ? [p.far.wrist, p.near.wrist] : [hand],
    };
  }
  return {
    far: pair ? weight(p.far.wrist) : null,
    near: bar || pair ? weight(p.near.wrist) : null,
  };
}

export function motionFrame(
  p: Pose,
  compact: boolean,
): readonly [number, number, number, number] {
  if (p.hanging)
    return compact ? [-101, -242, 202, 203] : [-110, -253, 220, 263];
  if (p.overhead) return [-77, -204, 191, 229];
  if (p.row) return [-95, -145, 190, 163];
  if (p.deadlift)
    return compact ? [-68, -149, 136, 166] : [-103, -194, 206, 211];
  if (p.push) return [-105, compact ? -84 : -94, 210, 127];
  if (p.bench) return [-110, -138, 220, 159];
  if (compact && !p.curl) return [-90, -150, 180, 164];
  return [-103, -194, 206, 208];
}
