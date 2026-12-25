"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { Button } from "@enix/ui";
import {
  add,
  freeWeights,
  movements,
  motionFrame,
  pose,
  type Movement,
  type Point,
  type Pose,
} from "./motionGeometry";
import "./motion.css";

type PlayerProps = {
  media: string;
  locale: "ru" | "en";
  name: string;
  compact?: false;
};
type Props =
  PlayerProps | { media: string; locale: "ru" | "en"; compact: true };
type XY = readonly [number, number];

function bone(start: XY, end: XY) {
  const x = end[0] - start[0],
    y = end[1] - start[1];
  const angle = (Math.atan2(y, x) * 180) / Math.PI;
  return {
    origin: `translate(${start}) rotate(${angle})`,
    length: Math.hypot(x, y),
    angle,
  };
}

function Segment({
  from,
  to,
  width,
  end,
  color,
  highlight = false,
}: {
  from: XY;
  to: XY;
  width: number;
  end: number;
  color: string;
  highlight?: boolean;
}) {
  const { origin, length: l } = bone(from, to);
  return (
    <g transform={origin}>
      <path
        fill={color}
        d={`M0 ${-width} Q${l * 0.36} ${-width * 1.25} ${l} ${-end}
      A${end} ${end} 0 0 1 ${l} ${end} Q${l * 0.48} ${width * 1.35} 0 ${width}
      A${width} ${width} 0 0 1 0 ${-width}`}
      />
      <path
        fill="#0c141d"
        opacity=".18"
        d={`M-2 ${width * 0.7} Q${l * 0.6} 1 ${l} ${end * 0.65} Q${l * 0.4} ${width * 1.35} -2 ${width * 0.7}`}
      />
      {highlight && (
        <path
          d={`M0 ${-width * 0.7} Q${l * 0.32} ${-width} ${l * 0.7} ${-end * 0.84}`}
          fill="none"
          stroke="var(--motion-lime)"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      )}
    </g>
  );
}

function Body({ p }: { p: Pose }) {
  const { project } = p;
  const hip = project(p.hip),
    shoulder = project(p.shoulder),
    head = project(p.head);
  const torso = bone(hip, shoulder);
  const angle = torso.angle + 90;
  const headTilt =
    p.push || p.bench || p.row || p.deadlift || p.overhead
      ? angle
      : angle * 0.42;
  return (
    <>
      <Segment from={shoulder} to={head} width={7} end={6} color="#99a8af" />
      <g
        transform={`translate(${hip}) rotate(${angle}) scale(1 ${torso.length / 54})`}
      >
        <path
          d="M-11 0 Q-8 -14 -13 -40 Q-16 -54 -6 -59 L5 -60 Q18 -56 15 -38 L10 -17 L12 -1Z"
          fill="#e1e9eb"
        />
        <path
          d="M-11 -1 Q-8 -16 -13 -40 L-6 -50 L-1 -27 L-5 -3Z"
          fill="#a5b6be"
        />
        <path
          d="M-4 -9 L10 -14 L9 -11Z M-4 -20 L6 -23 L-2 -23Z"
          fill="#90a3aa"
        />
        <path
          d="M8 -49 h6 l-1 1.6 H7z M7 -46 h5 l-1 1.6 H6z M6 -43 h6 l-1 1.6 H5z"
          fill="#2c373e"
        />
        <path d="M-12 -7 L12 -7 L12 4 Q3 15 -12 8Z" fill="#53616d" />
      </g>
      <g transform={`translate(${head}) rotate(${headTilt})`}>
        <path
          d="M-9 -4 Q-7 -13 3 -12 Q9 -10 9 -3 L11 2 L9 3 L8 9 Q6 12 0 10 L-8 4Z"
          fill="#cfd9dd"
        />
        <path
          d="M-10 -1 Q-12 -13 0 -13 Q9 -14 10 -8 L4 -7 L2 -2 L-2 -2 L-3 4 L-8 6Z"
          fill="#43525b"
        />
        <ellipse cx="-1" cy="1" rx="2" ry="3" fill="#94a7b0" />
        <path d="M5 -2 L8 -2" stroke="#394852" strokeWidth="1.3" />
      </g>
    </>
  );
}

function Leg({ p, near }: { p: Pose; near: boolean }) {
  const side = near ? p.near : p.far;
  const ankle = p.project(side.ankle),
    knee = p.project(side.knee),
    hip = p.project(side.hip);
  const hem: XY = [
    hip[0] * 0.43 + knee[0] * 0.57,
    hip[1] * 0.43 + knee[1] * 0.57,
  ];
  const skin = near ? "#bacbd1" : "#7d909d";
  return (
    <>
      <Segment from={knee} to={ankle} width={6.3} end={3.7} color={skin} />
      <Segment from={hip} to={knee} width={10} end={6.6} color={skin} />
      <Segment
        from={hip}
        to={hem}
        width={11.5}
        end={9}
        color={near ? "#536574" : "#36424e"}
        highlight={near}
      />
      <g
        transform={`translate(${ankle}) rotate(${p.push ? 49 : p.hanging ? 22 : 0}) scale(${p.push ? 0.9 : 1})`}
      >
        <path fill="#495966" d="M-6 -2 L3 -1 Q5 3 14 3 Q19 3 18 7 L-6 7Z" />
        <path
          fill={near ? "var(--motion-lime)" : "#95a8af"}
          d="M-6 5 H18 V8 H-6Z"
        />
        <path d="M3 1 l-1 2 M6 2 l-1 2" stroke="#dbe5e8" strokeWidth="1" />
      </g>
    </>
  );
}

function Arm({ p, near, free }: { p: Pose; near: boolean; free: boolean }) {
  const side = near ? p.near : p.far;
  const a = p.project(side.shoulder),
    b = p.project(side.elbow),
    c = p.project(side.wrist);
  const skin = near ? "#cad8dd" : "#8c9ea8";
  return (
    <>
      <Segment
        from={a}
        to={b}
        width={7.4}
        end={4.9}
        color={skin}
        highlight={near && (p.curl || p.row || !!p.overhead)}
      />
      <Segment
        from={b}
        to={c}
        width={5}
        end={3.2}
        color={p.overhead && near ? "#e4ecee" : skin}
      />
      <g transform={`translate(${c}) rotate(${free ? bone(b, c).angle : 0})`}>
        {p.push || free ? (
          <path d="M-3 -1 L3 -1 L12 1 Q15 2 14 4 H-4Z" fill={skin} />
        ) : (
          <rect x="-4.8" y="-4.5" width="9.6" height="9.8" rx="3" fill={skin} />
        )}
      </g>
    </>
  );
}

function Bench({ p }: { p: Pose }) {
  const points = (...list: Point[]) =>
    list.map((point) => p.project(point).join(",")).join(" ");
  return (
    <>
      {[-76, 1].map((x) => (
        <g key={x}>
          <polyline
            points={points([x, 0, -18], [x, 0, 18])}
            stroke="#5d707b"
            strokeWidth="5"
            strokeLinecap="round"
          />
          <polyline
            points={points([x, 0, 0], [x, 38, 0])}
            stroke="#758692"
            strokeWidth="6"
          />
        </g>
      ))}
      <polygon
        points={points(
          [-91, 42, -14],
          [12, 42, -14],
          [12, 42, 14],
          [-91, 42, 14],
        )}
        fill="#52616e"
      />
      <polygon
        points={points(
          [-91, 42, 14],
          [12, 42, 14],
          [12, 35, 14],
          [-91, 35, 14],
        )}
        fill="#344351"
        stroke="#83949e"
        strokeWidth=".8"
      />
    </>
  );
}

function Weight({
  p,
  weight,
}: {
  p: Pose;
  weight: NonNullable<ReturnType<typeof freeWeights>["near"]>;
}) {
  const { span, radius, bar, neutral, hands } = weight;
  const at = (offset: number) => p.project(weight.at(offset));
  return (
    <g data-motion-load={bar ? "barbell" : "dumbbell"}>
      <polyline
        points={`${at(-span - 5)} ${at(span + 5)}`}
        stroke="#b6c6d1"
        strokeWidth={bar ? 3.5 : 3}
        strokeLinecap="round"
      />
      {hands.map((hand) => (
        <rect
          key={hand[2]}
          transform={`translate(${p.project(hand)})`}
          x="-4"
          y="-3"
          width="8"
          height="6"
          rx="2.5"
          fill="#d2dee1"
        />
      ))}
      {[-span, span].map((z) => (
        <g key={z}>
          {[-3, 3].map((offset) => (
            <g
              key={offset}
              transform={`translate(${at(z + offset)}) scale(${neutral ? 0.6 : p.deadlift && !bar ? 0.54 : 0.79} 1)`}
            >
              <circle
                r={radius}
                fill="#31404b"
                stroke="#96a9b5"
                strokeWidth="1.2"
              />
              {offset > 0 && (
                <>
                  <circle
                    r={radius * 0.76}
                    fill="#202c35"
                    stroke="var(--motion-lime)"
                    strokeWidth={bar ? 1.5 : 1}
                  />
                  <circle r={bar ? 3 : 2} fill="#b9c9d1" />
                </>
              )}
            </g>
          ))}
        </g>
      ))}
    </g>
  );
}

function lineThrough(p: Pose, ...points: Point[]) {
  return points.map((point) => p.project(point).join(",")).join(" ");
}

function PulldownMachine({ p }: { p: Pose }) {
  const machine = p.overhead?.machine;
  if (!machine || !p.overhead) return null;
  const { pulley, returnPulley, plates, seat } = machine;
  const base: Point = [returnPulley[0], 0, 0];
  const poly = (...points: Point[]) => lineThrough(p, ...points);
  const seatCorner = (x: number, y: number, z: number) => add(seat, [x, y, z]);
  return (
    <g
      data-motion-machine="pulldown"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <g fill="none">
        <path
          d={`M${poly([-15, 0, 0], base, returnPulley, pulley)}`}
          stroke="#435664"
          strokeWidth="7"
        />
        <polyline
          points={poly([0, 0, 0], seat)}
          stroke="#677d89"
          strokeWidth="6"
        />
        {[-1, 1].map((s) => (
          <polyline
            key={s}
            points={poly(
              add(base, [0, 0, s * 10]),
              add(returnPulley, [0, 0, s * 10]),
            )}
            stroke="#758692"
            strokeWidth="1.6"
          />
        ))}
        <polyline
          points={poly(p.overhead.center, pulley, returnPulley, plates)}
          stroke="#b6c7cd"
          strokeWidth="1.4"
        />
        <polyline
          points={poly(add(base, [0, 0, -20]), add(base, [0, 0, 20]))}
          stroke="#566a78"
          strokeWidth="5"
        />
      </g>
      {[pulley, returnPulley].map((point) => (
        <g key={point[0]} transform={`translate(${p.project(point)})`}>
          <circle r="5" fill="#26353e" stroke="#93a7b3" strokeWidth="1.2" />
          <circle r="1.8" fill="#c6d6dd" />
        </g>
      ))}
      <g transform={`translate(${p.project(plates)})`}>
        {[0, 1, 2, 3, 4].map((i) => (
          <rect
            key={i}
            x="-11"
            y={i * 5}
            rx="1.5"
            width="22"
            height="4.3"
            stroke="#78909d"
            strokeWidth=".6"
            fill="#384b57"
          />
        ))}
        <circle cx="-4" cy="22" r="1.8" fill="var(--motion-lime)" />
      </g>
      <polygon
        points={poly(
          seatCorner(-15, 0, -15),
          seatCorner(18, 0, -15),
          seatCorner(18, 0, 15),
          seatCorner(-15, 0, 15),
        )}
        fill="#607583"
      />
      <polygon
        points={poly(
          seatCorner(-15, 0, 15),
          seatCorner(18, 0, 15),
          seatCorner(18, -7, 15),
          seatCorner(-15, -7, 15),
        )}
        fill="#344351"
        stroke="#8293a1"
        strokeWidth=".9"
      />
      <polygon
        points={poly(
          seatCorner(18, 0, 15),
          seatCorner(18, 0, -15),
          seatCorner(18, -7, -15),
          seatCorner(18, -7, 15),
        )}
        fill="#52616e"
      />
    </g>
  );
}

function ThighPad({ p }: { p: Pose }) {
  const machine = p.overhead?.machine;
  if (!machine) return null;
  const { pad, returnPulley } = machine;
  const near = add(pad, [0, 0, 23]);
  const far = add(pad, [0, 0, -23]);
  return (
    <g>
      <polyline
        points={lineThrough(p, pad, [returnPulley[0], pad[1], 0])}
        stroke="#697f8d"
        strokeWidth="4"
      />
      <polyline
        points={lineThrough(p, far, near)}
        stroke="#233440"
        strokeWidth="9"
        strokeLinecap="round"
      />
      <polyline
        points={lineThrough(p, add(far, [0, 3, 0]), add(near, [0, 3, 0]))}
        stroke="#899eaa"
        strokeWidth="1.1"
      />
      <circle
        transform={`translate(${p.project(near)})`}
        r="4.4"
        fill="#405462"
        stroke="#a2b3bf"
      />
    </g>
  );
}

function OverheadBar({ p }: { p: Pose }) {
  if (!p.overhead) return null;
  const { center, grip, span, drop } = p.overhead;
  const pos = (z: number, y = 0) => add(center, [0, y, z]);
  const poly = (...points: Point[]) => lineThrough(p, ...points);
  return (
    <g
      data-motion-load={p.hanging ? "pullup-bar" : "pulldown-bar"}
      strokeLinecap="round"
    >
      <polyline
        points={poly(
          pos(-span, drop),
          pos(-grip - 6),
          pos(grip + 6),
          pos(span, drop),
        )}
        fill="none"
        stroke="#a1b7c3"
        strokeWidth="3.6"
      />
      {!p.hanging && (
        <circle
          transform={`translate(${p.project(center)})`}
          r="3"
          fill="#435663"
          stroke="#d1dce1"
          strokeWidth="1.3"
        />
      )}
      {[-1, 1].map((s) => (
        <g key={s}>
          {p.hanging && (
            <>
              <polyline
                points={poly(pos(span * s), pos(span * s, 17))}
                stroke="#546774"
                strokeWidth="6"
              />
              <polyline
                points={poly(pos((span - 6) * s, 17), pos((span + 6) * s, 17))}
                stroke="#889ca7"
                strokeWidth="4"
              />
            </>
          )}
          <polyline
            points={poly(pos((grip - 7) * s), pos((grip + 6) * s))}
            stroke="#344653"
            strokeWidth="4.2"
          />
          <polyline
            points={poly(pos((grip - 8) * s), pos((grip - 7) * s))}
            stroke="var(--motion-lime)"
            strokeWidth="3.8"
          />
          <g transform={`translate(${p.project(pos(grip * s))})`}>
            <rect
              x="-4.2"
              y="-3.6"
              width="8.4"
              height="6.8"
              rx="2.3"
              fill={s > 0 ? "#d2dee1" : "#b2c4cd"}
            />
            <path
              d="M-1.6 -2.6 V1.1 M1 -2.6 V1.1"
              stroke="#92a9b5"
              strokeWidth=".7"
            />
          </g>
        </g>
      ))}
    </g>
  );
}

function Figure({
  media,
  progress,
  compact,
  description,
}: {
  media: Movement;
  progress: number;
  compact: boolean;
  description: string;
}) {
  const p = pose(media, progress);
  const weights = freeWeights(media, p);
  const box = motionFrame(p, compact).join(" ");
  return (
    <svg
      viewBox={box}
      role={compact ? undefined : "img"}
      aria-label={compact ? undefined : description}
      aria-hidden={compact}
      className="motion-figure"
    >
      {!(compact && p.hanging) && (
        <ellipse
          cx="0"
          cy="0"
          rx={p.push ? 96 : p.bench ? 87 : p.hanging ? 24 : 49}
          ry="6"
          fill="#06090d"
          opacity=".72"
        />
      )}
      {p.bench && <Bench p={p} />}
      {p.overhead?.machine && <PulldownMachine p={p} />}
      <Leg p={p} near={false} />
      <Arm p={p} near={false} free={media === "squat"} />
      {weights.far && <Weight p={p} weight={weights.far} />}
      <Body p={p} />
      <Leg p={p} near />
      {p.overhead?.machine && <ThighPad p={p} />}
      {media === "goblet" && (
        <g transform={`translate(${p.project(add(p.shoulder, [20, -6, 0]))})`}>
          <rect x="-2" y="0" width="4" height="18" fill="#a7b7c1" />
          {[-7, 12].map((y) => (
            <g key={y}>
              <rect
                x="-9"
                y={y}
                width="18"
                height="9"
                rx="3"
                fill="#374955"
                stroke="#a9bec8"
              />
              <rect
                x="-8"
                y={y + 3}
                width="16"
                height="2"
                fill="var(--motion-lime)"
              />
            </g>
          ))}
        </g>
      )}
      <Arm p={p} near free={media === "squat"} />
      {weights.near && <Weight p={p} weight={weights.near} />}
      {p.overhead && <OverheadBar p={p} />}
    </svg>
  );
}

function Player({ media, locale, name }: PlayerProps & { media: Movement }) {
  const ru = locale === "ru";
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0.85);
  const phase = useRef(Math.acos(1 - 2 * 0.85));
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    setPlaying(!preference.matches);
    const pause = () => setPlaying(false);
    preference.addEventListener("change", pause);
    return () => preference.removeEventListener("change", pause);
  }, []);
  useEffect(() => {
    if (!playing) return;
    let frame = 0,
      previous = performance.now();
    function advance(now: number) {
      const step = now - previous;
      if (step >= 1000 / 30) {
        phase.current += (Math.min(step, 80) * Math.PI * 2) / 4200;
        setProgress((1 - Math.cos(phase.current)) / 2);
        previous = now;
      }
      frame = requestAnimationFrame(advance);
    }
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [playing]);
  const label = playing
    ? ru
      ? "Пауза"
      : "Pause"
    : ru
      ? "Воспроизвести"
      : "Play";
  return (
    <div className="motion" data-motion={media}>
      <Figure
        media={media}
        progress={progress}
        compact={false}
        description={name}
      />
      <div className="motion-controls">
        <span>{ru ? "Схема движения" : "Movement diagram"}</span>
        <Button
          variant="quiet"
          onClick={() => setPlaying(!playing)}
          aria-label={label}
          title={label}
        >
          {playing ? (
            <Pause size={17} aria-hidden />
          ) : (
            <Play size={17} aria-hidden />
          )}
        </Button>
      </div>
    </div>
  );
}

export function Motion(props: Props) {
  const media = movements.find((id) => id === props.media);
  if (!media) return null;
  if (props.compact)
    return (
      <span className="motion compact" data-motion={media}>
        <Figure media={media} progress={0.85} compact description="" />
      </span>
    );
  return <Player {...props} media={media} key={media} />;
}
