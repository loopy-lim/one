import { ChartPath, ChartSurface } from "@unikit-bridge/ui/chart";
import { useChartPalette } from "./palette";

const paths = {
  pinned: "M3 5q0-2 2-2h4v10H3z M14 3h5q2 0 2 2v4h-7z M3 17h6v4H5q-2 0-2-2z M14 13h7v6q0 2-2 2h-5z",
  chat: "M7 4h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4h-6l-6 3v-4a4 4 0 0 1-2-3V8a4 4 0 0 1 4-4z M12 7v8 M8 11h8",
  feed: "M3 13l4-9h10l4 9v5q0 2-2 2H5q-2 0-2-2z M3 13h5l2 3h4l2-3h5",
  widgets:
    "M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M8 7h8v5H8z M10 17h4",
  lab: "M3 7h4m5 0h9 M3 17h9m5 0h4 M7 7a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0 M12 17a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0",
  plus: "M4 12h16 M12 4v16",
  homeAdd: "M3 11 12 3l9 8 M5 10v10h7 M18 13v9 M13.5 17.5h9",
  check: "M5 12l4.5 4.5L19 7",
  water: "M12 2C10 6 5 10 5 14a7 7 0 0 0 14 0c0-4-5-8-7-12z M8.5 14q0 3 3 3.5",
  reading: "M12 6Q8 3 2.5 5v14Q8 17 12 20q4-3 9.5-1V5Q16 3 12 6v14",
  focus: "M12 6a7.5 7.5 0 1 0 .01 0z M9 2.5h6 M17.5 8l2.5-2.5 M12 14V9",
  coffee:
    "M3 9h14v6a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6z M17 10h1.5a3 3 0 0 1 0 6H17 M6 3v3 M10 2v4 M14 3v3",
  habit: "M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2z M7 2v6 M17 2v6 M8 14l3 3 5-6",
  github:
    "M6 3a2.5 2.5 0 1 0 .01 0z M6 16a2.5 2.5 0 1 0 .01 0z M18 3a2.5 2.5 0 1 0 .01 0z M6 8v8 M18 8q0 6-6 6t-6 4",
  usage: "M3 6q0-2 2-2h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2z M3 9h18 M6 15h5",
  health:
    "M12 21S2.5 15 2.5 8.5A5.5 5.5 0 0 1 12 5a5.5 5.5 0 0 1 9.5 3.5C21.5 15 12 21 12 21z M5 12h4l2-3 2 6 2-3h4",
  security: "M12 2L4 5v6q0 7 8 11 8-4 8-11V5z M8.5 12l2.5 2.5 5-5",
  design: "M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1z M14 6l4 4 M4 16l4 4",
  appearance: "M12 3a9 9 0 1 0 .01 0z M12 3v18 M15 6v12 M18 9v6",
  rules: "M12 3a9 9 0 1 0 .01 0z M12 7a5 5 0 1 0 .01 0z M10 12h4",
  advanced: "M12 3a9 9 0 1 0 .01 0z M12 7v2 M12 11v6",
  metric: "M4 20V9 M12 20V4 M20 20v-7",
};

export type IconName = keyof typeof paths;

const metrics: Record<string, IconName> = {
  "daily.water.liters": "water",
  "daily.reading.minutes": "reading",
  "daily.focus.minutes": "focus",
  "daily.coffee.cups": "coffee",
  "daily.habit.done": "habit",
  github: "github",
  usage: "usage",
  health: "health",
};

export function metricIcon(key: string): IconName {
  return metrics[key] ?? metrics[key.split(".")[0]!] ?? "metric";
}

export function OneIcon({
  name,
  tone = "signal",
}: {
  name: IconName;
  tone?: "mutedForeground" | "foreground" | "signal" | "cobalt";
}) {
  const palette = useChartPalette();
  return (
    <ChartSurface width={24} height={24}>
      <ChartPath d={paths[name]} fill="none" stroke={palette[tone]} strokeWidth={1.8} />
    </ChartSurface>
  );
}
