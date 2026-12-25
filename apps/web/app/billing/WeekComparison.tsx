import { ChartColumn } from "lucide-react";
import { analyticsText, weekComparisonText, type Locale } from "@enix/i18n";
import { Panel } from "@enix/ui";
import "./weekComparison.css";

// Two fictional weeks. Only values in the same row share a scale.
const rows = [
  { metric: "sessions", earlier: 2, later: 3 },
  { metric: "withoutPauses", earlier: 80, later: 110 },
  { metric: "working", earlier: 16, later: 21 },
] as const;
const weeks = ["earlier", "later"] as const;

export function WeekComparison({ locale }: { locale: Locale }) {
  const t = weekComparisonText[locale];
  const metrics = analyticsText[locale];
  return (
    <Panel className="week-example" data-week-example>
      <div className="week-example-label">
        <ChartColumn size={17} aria-hidden />
        {t.example}
      </div>
      <h2>{t.title}</h2>
      <table aria-label={t.example + " · " + t.title}>
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">{metrics.metric}</span>
            </th>
            {weeks.map((week) => (
              <th scope="col" key={week}>
                {t[week]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const high = Math.max(row.earlier, row.later);
            const unit =
              row.metric === "withoutPauses" ? " " + metrics.minute : "";
            return (
              <tr key={row.metric} data-week-metric={row.metric}>
                <th scope="row">{metrics[row.metric]}</th>
                {weeks.map((week) => (
                  <td key={week}>
                    <strong>{row[week] + unit}</strong>
                    <span className="week-example-track" aria-hidden>
                      <i style={{ width: (row[week] / high) * 100 + "%" }} />
                    </span>
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </Panel>
  );
}
