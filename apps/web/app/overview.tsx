import { useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChartNoAxesCombined,
  Dumbbell,
  History,
  Trophy,
  TrendingUp,
  Timer,
  Play,
  ChevronRight,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button, Panel } from "@enix/ui";
import { copy, toDisplayWeight } from "@enix/i18n";
import {
  benchHistory,
  dates,
  duration,
  navigate,
  restart,
  sessions,
  setCount,
  useDemo,
  weeks,
  weight,
} from "./demo";
import { Sheet, WeekStrip } from "./shell";

export function Dial({ count, total }: { count: number; total: number }) {
  return (
    <div className="dial">
      <svg viewBox="0 0 164 164" aria-hidden="true">
        {Array.from({ length: 60 }, (_, i) => (
          <path
            key={i}
            d={"M82 3v" + (i % 5 === 0 ? 9 : 5)}
            strokeWidth={i % 5 === 0 ? 2 : 1.5}
            stroke={i / 60 < count / total ? "var(--accent)" : "var(--muted)"}
            transform={"rotate(" + i * 6 + " 82 82)"}
          />
        ))}
        <circle
          cx="82"
          cy="82"
          r="60"
          fill="none"
          stroke="var(--chip)"
          strokeWidth="13"
        />
        <circle
          cx="82"
          cy="82"
          r="60"
          fill="none"
          stroke="var(--chart)"
          strokeWidth="13"
          strokeLinecap="round"
          pathLength={100}
          strokeDasharray={(100 * count) / total + " 100"}
          transform="rotate(-90 82 82)"
        />
      </svg>
      <strong>
        {count}
        <span> / {total}</span>
      </strong>
    </div>
  );
}
function Hero() {
  const { lang, concept, elapsed, finished, sets } = useDemo();
  const t = copy[lang];
  return (
    <section className="hero">
      <div className="hero-copy">
        <div className="eyebrow">
          <i />
          {finished ? t.ended : t.active}
        </div>
        <h2>{t.upper}</h2>
        <div className="metadata">
          <span>
            <Timer />
            {duration(elapsed)}
          </span>
          <span>
            <Dumbbell />6 {t.exercises}
          </span>
        </div>
        <Button
          data-start
          onClick={() => (finished ? restart() : navigate("workout"))}
        >
          {concept === "pulse" && <Play size={16} fill="currentColor" />}
          {finished ? t.again : t.resume}
          {concept !== "pulse" && <ArrowRight size={19} />}
        </Button>
      </div>
      {concept === "pulse" && (
        <div className="dial-label">
          <Dial
            count={sets.flat().filter((x) => x.done).length}
            total={setCount}
          />
          <span>{t.sets}</span>
        </div>
      )}
    </section>
  );
}

function Week() {
  const { lang, unit } = useDemo();
  const t = copy[lang];
  return (
    <Panel className="week">
      <div className="row">
        <h2>{t.weekly}</h2>
        <span className="small">{t.weekOf}</span>
      </div>
      <WeekStrip />
      <div className="summary">
        <div>
          <small>{t.sessions}</small>
          <strong>
            2<em> / 3</em>
          </strong>
        </div>
        <div>
          <small>{t.minutes}</small>
          <strong>
            104 <em>{t.min}</em>
          </strong>
        </div>
        <div>
          <small>{t.total}</small>
          <strong>
            {weight(12420, unit, lang)} <em>{t[unit]}</em>
          </strong>
        </div>
      </div>
    </Panel>
  );
}

function Recent() {
  const { lang, unit } = useDemo();
  const t = copy[lang];
  const [detail, show] = useState<(typeof sessions)[number] | null>(null);
  return (
    <Panel className="recent">
      <div className="row">
        <h2>{t.history}</h2>
        <History size={19} />
      </div>
      {sessions.map((item, i) => (
        <button key={item.day} onClick={() => show(item)}>
          <span className="stamp">
            <b>{item.day}</b>
            <small>{t.dec}</small>
          </span>
          <span className="recent-name">
            {t[item.exercise]}
            <small>
              {item.minutes} {t.min} · {weight(item.kg, unit, lang)} {t[unit]}
            </small>
          </span>
          <ChevronRight size={18} />
        </button>
      ))}
      {detail && (
        <Sheet title={t[detail.exercise]} close={() => show(null)}>
          <p>
            {detail.day} {t.dec} · {detail.minutes} {t.min}
          </p>
          <div className="row">
            {t.total}
            <b>
              {weight(detail.kg, unit, lang)} {t[unit]}
            </b>
          </div>
          <Button onClick={() => navigate("progress")}>
            {t.progress}
            <ArrowRight size={17} />
          </Button>
        </Sheet>
      )}
    </Panel>
  );
}

function Trend({ full = false }: { full?: boolean }) {
  const { lang, unit, concept } = useDemo();
  const t = copy[lang];
  const [range, setRange] = useState(8);
  const [metric, change] = useState<"volume" | "lift">("volume");
  const [table, toggle] = useState(false);
  const volume = metric === "volume";
  const values = volume ? weeks : benchHistory;
  const data = values
    .map((v, i) => ({ name: dates[i], value: toDisplayWeight(v, unit) }))
    .slice(-range);
  const current = values.at(-1)!;
  const delta = (current / values.at(-2)! - 1) * 100;
  const bars = concept === "tempo";
  const common = (
    <>
      <CartesianGrid
        vertical={false}
        stroke="var(--line)"
        strokeDasharray="4 5"
      />
      <XAxis
        dataKey="name"
        interval="preserveStartEnd"
        minTickGap={14}
        tickMargin={10}
        tick={{ fontSize: 11, fill: "var(--muted)" }}
        axisLine={false}
        tickLine={false}
      />
      <YAxis
        width={42}
        tick={{ fontSize: 11, fill: "var(--muted)" }}
        domain={[bars ? 0 : "auto", "auto"]}
        tickFormatter={(n: number) =>
          n >= 1000
            ? (n / 1000).toLocaleString(lang) + "k"
            : n.toLocaleString(lang)
        }
        axisLine={false}
        tickLine={false}
      />
      <Tooltip
        cursor={{ stroke: "var(--muted)", fill: "var(--chip)" }}
        contentStyle={{
          background: "var(--surface)",
          color: "var(--ink)",
          border: "1px solid var(--line)",
          borderRadius: 10,
          fontSize: 13,
        }}
        itemStyle={{ color: "var(--ink)" }}
      />
    </>
  );
  return (
    <Panel className={"trend " + (full ? "large" : "")}>
      <div className="row">
        <h2>{volume ? t.volume : t.lift}</h2>
        {full ? (
          <div className="seg">
            {[4, 8].map((n) => (
              <button
                key={n}
                aria-pressed={range === n}
                onClick={() => setRange(n)}
              >
                {n} {t.week}
              </button>
            ))}
          </div>
        ) : (
          <button
            className="icon"
            aria-label={t.progress}
            onClick={() => navigate("progress")}
          >
            <ArrowUpRight size={20} />
          </button>
        )}
      </div>
      {full && (
        <div className="metrics">
          <button aria-pressed={volume} onClick={() => change("volume")}>
            {t.total}
          </button>
          <button aria-pressed={!volume} onClick={() => change("lift")}>
            {t.lift}
          </button>
        </div>
      )}
      <div className="readout">
        <strong>
          {weight(current, unit, lang)} <em>{t[unit]}</em>
        </strong>
        <span className="gain">
          <TrendingUp size={16} />+
          {delta.toLocaleString(lang, { maximumFractionDigits: 1 })}%
        </span>
        <small>{t.compared}</small>
      </div>
      <div
        className="plot"
        role="group"
        aria-label={t.trend + " · " + range + " " + t.week + " · " + t[unit]}
      >
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          {bars ? (
            <BarChart
              data={data}
              margin={{ top: 10, right: 14, left: -6, bottom: 3 }}
            >
              {common}
              <Bar
                dataKey="value"
                name={t[metric]}
                unit={" " + t[unit]}
                fill="var(--chart)"
                isAnimationActive={false}
                maxBarSize={60}
              />
            </BarChart>
          ) : (
            <AreaChart
              data={data}
              margin={{ top: 10, right: 14, left: -6, bottom: 3 }}
            >
              <defs>
                <linearGradient id="tint" x1="0" x2="0" y1="0" y2="1">
                  <stop
                    offset="0%"
                    stopColor="var(--chart)"
                    stopOpacity={0.27}
                  />
                  <stop
                    offset="100%"
                    stopColor="var(--chart)"
                    stopOpacity={0.01}
                  />
                </linearGradient>
              </defs>
              {common}
              <Area
                dataKey="value"
                type={concept === "pulse" ? "monotone" : "linear"}
                name={t[metric]}
                unit={" " + t[unit]}
                stroke="var(--chart)"
                strokeWidth={3}
                dot={{ fill: "var(--surface)", strokeWidth: 2, r: 3.5 }}
                fill="url(#tint)"
                isAnimationActive={false}
              />
            </AreaChart>
          )}
        </ResponsiveContainer>
      </div>
      {full && (
        <button className="data-link" onClick={() => toggle(true)}>
          {t.show}
          <ArrowUpRight size={15} />
        </button>
      )}
      {table && (
        <Sheet title={t[metric]} close={() => toggle(false)}>
          <div className="row">
            {t.weekStart}
            <b>{t[unit]}</b>
          </div>
          {data.map((d) => (
            <div key={d.name} className="row">
              {d.name}
              <b>{d.value.toLocaleString(lang)}</b>
            </div>
          ))}
        </Sheet>
      )}
    </Panel>
  );
}
export function Home() {
  const { lang } = useDemo();
  const t = copy[lang];
  return (
    <>
      <div className="heading">
        <div>
          <p>{t.today}</p>
          <h1>{t.hello}</h1>
        </div>
        <CalendarDays size={25} />
      </div>
      <div className="blocks">
        <Hero />
        <Week />
        <Trend />
        <Recent />
      </div>
    </>
  );
}
export function Progress() {
  const { lang, unit } = useDemo();
  const t = copy[lang];
  return (
    <>
      <div className="heading">
        <div>
          <p>{t.weekOf}</p>
          <h1>{t.progress}</h1>
        </div>
        <ChartNoAxesCombined size={25} />
      </div>
      <div className="progress-blocks">
        <Trend full />
        <Panel className="records">
          <div className="row">
            <h2>{t.record}</h2>
            <Trophy size={21} />
          </div>
          <div className="record-value">
            <span>{t.bench}</span>
            <strong>
              {weight(80, unit, lang)} <em>{t[unit]}</em> × 8
            </strong>
          </div>
          <div className="rule" />
          <div className="row">
            <span>{t.goal}</span>
            <b>2 {t.goalDone}</b>
          </div>
          <div className="goalbar">
            <i />
            <i />
            <i />
          </div>
          <div className="row">
            <span>{t.minutes}</span>
            <b>104 {t.min}</b>
          </div>
          <div className="row">
            <span>{t.sessions}</span>
            <b>2</b>
          </div>
        </Panel>
        <Recent />
      </div>
    </>
  );
}
