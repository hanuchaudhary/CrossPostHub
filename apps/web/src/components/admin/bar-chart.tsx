import { useState } from "react";

import type { AdminPoint, AdminRange } from "@/lib/types";

const label = (start: string, range: AdminRange) =>
  new Date(start).toLocaleDateString([], {
    timeZone: "UTC",
    ...(range === "month"
      ? { month: "short", year: "numeric" }
      : { day: "numeric", month: "short" }),
  });

export function BarChart({
  points,
  range,
  noun,
}: {
  points: AdminPoint[];
  range: AdminRange;
  noun: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const peak = Math.max(1, ...points.map((point) => point.value));
  const total = points.reduce((sum, point) => sum + point.value, 0);
  const shown = active === null ? null : points[active];
  const prefix = range === "week" ? "Week of " : "";

  return (
    <div className="space-y-2 p-2">
      <p className="flex items-baseline justify-between gap-3">
        <span className="text-2xl font-light tabular-nums">
          {(shown ? shown.value : total).toLocaleString()}
        </span>
        <span className="text-xs text-muted-foreground">
          {shown ? `${prefix}${label(shown.start, range)}` : `${noun} shown`}
        </span>
      </p>
      <div
        className="flex h-32 items-end gap-0.5 border-b"
        onMouseLeave={() => setActive(null)}
      >
        {points.map((point, index) => (
          <button
            key={point.start}
            type="button"
            aria-label={`${prefix}${label(point.start, range)}: ${point.value} ${noun}`}
            className="group flex h-full min-w-0 flex-1 items-end justify-center outline-none"
            onMouseEnter={() => setActive(index)}
            onFocus={() => setActive(index)}
            onBlur={() => setActive(null)}
          >
            <span
              className="w-full max-w-6 rounded-t-sm bg-emerald-600 group-hover:opacity-70 group-focus-visible:ring-2 group-focus-visible:ring-ring dark:bg-emerald-500"
              style={{
                height: point.value
                  ? `max(2px, ${(point.value / peak) * 100}%)`
                  : 0,
              }}
            />
          </button>
        ))}
      </div>
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{points[0] && label(points[0].start, range)}</span>
        <span>
          {points.at(-1) && label(points.at(-1)!.start, range)}
        </span>
      </div>
      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer">View as table</summary>
        <table className="mt-2 w-full tabular-nums">
          <tbody>
            {points.map((point) => (
              <tr key={point.start} className="border-b last:border-0">
                <th scope="row" className="py-1 text-left font-normal">
                  {prefix}
                  {label(point.start, range)}
                </th>
                <td className="py-1 text-right">{point.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
