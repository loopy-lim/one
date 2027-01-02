import type { HydratedArtifact, HydratedQueryResult } from "./contract";

import { amount, changeLabel, unitLabel } from "./metricDisplay";
import { CANVAS_ICONS, isCanvasIcon } from "./designIcons";

const kinds = ["text", "unit", "value", "delta", "date", "line", "bars", "rect", "ring", "image"] as const;
export interface Layer {
  kind: (typeof kinds)[number];
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  radius?: number;
  text?: string;
  bold?: boolean;
  icon?: string;
  path?: string;
}
export interface Design {
  background: string;
  layers: Layer[];
}
const color = /^#[a-fA-F0-9]{6}$/;

export function designOf(item: HydratedArtifact): Design | undefined {
  const raw = item.artifact.view.props?.canvas;
  if (!raw || raw.length > 65536) return;
  try {
    const { background, layers } = JSON.parse(raw) as Design;
    if (!color.test(background) || !Array.isArray(layers) || !layers.length || layers.length > 128)
      return;
    return {
      background,
      layers: layers.map(
        ({ kind, x, y, w, h, color: ink, radius = 0, bold = false, text = "", icon }) => {
          if (
            !kinds.includes(kind) ||
            !color.test(ink) ||
            ![x, y, w, h, radius].every(Number.isFinite) ||
            x < 0 ||
            y < 0 ||
            w <= 0 ||
            h <= 0 ||
            x + w > 360 ||
            y + h > 200 ||
            radius < 0 ||
            radius > 200 ||
            typeof bold !== "boolean" ||
            typeof text !== "string" ||
            text.length > 240 ||
            (kind === "image" && (typeof icon !== "string" || !isCanvasIcon(icon)))
          )
            throw new Error();
          return {
            kind,
            x,
            y,
            w,
            h,
            color: ink,
            radius,
            bold,
            ...(kind === "text" && { text }),
            ...(kind === "image" && typeof icon === "string" && { icon }),
          };
        },
      ),
    };
  } catch {
    return;
  }
}

export function drawDesign(design: Design, q: HydratedQueryResult) {
  const values = q.timeSeries.slice(-30).map((p) => p.value);
  const peak = Math.max(0.01, ...values);
  const low = Math.min(...values, peak);
  const ring = design.layers.find((layer) => layer.kind === "ring");
  const theme = detectThemeId(design);
  const preset = theme ? themedDesign(theme, !!ring) : signatureDesign(!!ring, design.background === "#EEF3EE");
  const builtIn = design.background === preset.background && design.layers.length === preset.layers.length &&
    preset.layers.every((layer, i) => {
      const actual = design.layers[i]!;
      return layer.kind === actual.kind && layer.x === actual.x && layer.y === actual.y &&
        layer.w === actual.w && layer.h === actual.h && layer.color === actual.color;
    });
  const goal = builtIn && ring && q.unit !== "%" && q.targetValue && q.targetValue > 0 ? q.targetValue : undefined;
  const completed = goal !== undefined && q.currentValue >= goal;
  const labels = {
    value: `${amount(q.currentValue, q.unit)}${q.unit === "%" ? "%" : ""}`,
    unit: q.unit === "%" ? "" : unitLabel(q.unit),
    delta: goal ? (completed ? "목표 달성" : `목표 ${amount(goal, q.unit)}${unitLabel(q.unit)}`)
      : builtIn && !q.timeSeries.length ? "기록 전" : builtIn && !q.hasComparison ? "기록 중" : changeLabel(q),
    date: q.timeSeries.at(-1)?.date ?? "기록 없음",
  };
  const percent: Layer | undefined = goal && ring ? {
    kind: "delta", x: ring.x + ring.w * 0.2, y: ring.y + ring.h * 0.38,
    w: ring.w * 0.6, h: ring.h * 0.24, color: ring.color, bold: true,
  } : undefined;
  const layers = percent ? [...design.layers, percent] : design.layers;
  return {
    background: design.background,
    layers: layers.map((layer) => {
      const { kind, w, h } = layer;
      if (kind === "bars" || kind === "line")
        return {
          ...layer,
          points: values.map((v) =>
            kind === "bars" ? Math.max(0, v / peak) : peak === low ? 0.5 : (v - low) / (peak - low),
          ),
        };
      if (kind === "ring")
        return {
          ...layer,
          fraction: Math.min(
            1,
            Math.max(0, q.currentValue / (q.unit === "%" ? 100 : q.targetValue || 100)),
          ),
        };
      if (kind === "image")
        return {
          ...layer,
          ...(layer.icon && isCanvasIcon(layer.icon) ? { path: CANVAS_ICONS[layer.icon] } : {}),
        };
      if (kind === "rect") return layer;
      const text = layer === percent && goal
        ? `${completed ? 100 : Math.min(99, Math.round(q.currentValue / goal * 100))}%`
        : kind === "text" ? (layer.text ?? "") : labels[kind];
      const em = Array.from(text).reduce(
        (sum, c) => sum + (c.charCodeAt(0) > 255 ? 1.05 : 0.64),
        0,
      );
      return { ...layer, text, size: Math.min(h * 0.81, w / Math.max(1, em)) };
    }),
  };
}

export type WidgetThemeId =
  | "paper"
  | "forest"
  | "midnight"
  | "sunset"
  | "violet"
  | "amber"
  | "mono";

export interface WidgetThemePreset {
  id: WidgetThemeId;
  label: string;
  styleTag: string;
  light: boolean;
  background: string;
  panel: string;
  ink: string;
  accent: string;
  muted: string;
  pill: string;
  bar: string;
  divider: string;
}

export const WIDGET_THEMES: readonly WidgetThemePreset[] = [
  {
    id: "paper",
    label: "페이퍼",
    styleTag: "에디토리얼",
    light: true,
    background: "#F5F4EF",
    panel: "#FFFFFF",
    ink: "#141416",
    accent: "#2050B8",
    muted: "#5C5C65",
    pill: "#E5ECF9",
    bar: "#95B0E4",
    divider: "#E6E5E0",
  },
  {
    id: "midnight",
    label: "티커",
    styleTag: "스위스 터미널",
    light: false,
    background: "#0B0E14",
    panel: "#131926",
    ink: "#F4F7FC",
    accent: "#60A5FA",
    muted: "#8B9BB4",
    pill: "#172540",
    bar: "#3B6CB7",
    divider: "#1E293B",
  },
  {
    id: "forest",
    label: "벤토",
    styleTag: "듀얼 그리드",
    light: false,
    background: "#0D1916",
    panel: "#152622",
    ink: "#F1F7F4",
    accent: "#6EE7B7",
    muted: "#8AA69D",
    pill: "#1B362F",
    bar: "#3B7A67",
    divider: "#213A33",
  },
  {
    id: "sunset",
    label: "호라이즌",
    styleTag: "선셋 바",
    light: true,
    background: "#FBF4EE",
    panel: "#FFFFFF",
    ink: "#1F1714",
    accent: "#D9532F",
    muted: "#705C53",
    pill: "#F8E1D9",
    bar: "#E5957E",
    divider: "#EFE0D6",
  },
  {
    id: "violet",
    label: "다이얼",
    styleTag: "좌측 게이지",
    light: false,
    background: "#130F21",
    panel: "#1D1732",
    ink: "#F6F4FC",
    accent: "#B794F6",
    muted: "#9E95BC",
    pill: "#2B2248",
    bar: "#6D55AD",
    divider: "#2B2444",
  },
  {
    id: "amber",
    label: "하드웨어",
    styleTag: "인스트루먼트",
    light: false,
    background: "#191613",
    panel: "#231E19",
    ink: "#FAF6F0",
    accent: "#F59E0B",
    muted: "#B3A392",
    pill: "#372A15",
    bar: "#B87E1E",
    divider: "#332B23",
  },
  {
    id: "mono",
    label: "포스터",
    styleTag: "스위스 모노",
    light: true,
    background: "#F6F6F5",
    panel: "#141416",
    ink: "#141416",
    accent: "#141416",
    muted: "#6B6B72",
    pill: "#2A2A2F",
    bar: "#8E8E96",
    divider: "#DCDCD8",
  },
] as const;

export function themedDesign(themeId: WidgetThemeId, ring: boolean): Design {
  const theme = WIDGET_THEMES.find((item) => item.id === themeId) ?? WIDGET_THEMES[0]!;

  // 1. Swiss Terminal Ticker — top meta strip, giant KPI, full-width bottom sparkline/bars
  if (theme.id === "midnight") {
    return {
      background: theme.background,
      layers: [
        { kind: "rect", x: 18, y: 18, w: 6, h: 6, radius: 3, color: theme.accent },
        { kind: "date", x: 30, y: 12, w: 140, h: 18, color: theme.muted },
        { kind: "rect", x: 256, y: 12, w: 86, h: 24, radius: 12, color: theme.pill },
        { kind: "delta", x: 264, y: 15, w: 70, h: 18, color: theme.accent, bold: true },
        ...(ring
          ? [
              { kind: "value" as const, x: 18, y: 48, w: 176, h: 74, color: theme.ink, bold: true },
              { kind: "unit" as const, x: 20, y: 126, w: 140, h: 20, color: theme.muted },
              { kind: "rect" as const, x: 18, y: 162, w: 164, h: 2, color: theme.divider },
              { kind: "rect" as const, x: 18, y: 162, w: 72, h: 2, color: theme.accent },
              { kind: "rect" as const, x: 204, y: 46, w: 138, h: 138, radius: 22, color: theme.panel },
              { kind: "ring" as const, x: 215, y: 57, w: 116, h: 116, color: theme.accent },
            ]
          : [
              { kind: "value" as const, x: 18, y: 40, w: 240, h: 54, color: theme.ink, bold: true },
              { kind: "unit" as const, x: 20, y: 94, w: 140, h: 18, color: theme.muted },
              { kind: "rect" as const, x: 18, y: 118, w: 324, h: 66, radius: 14, color: theme.panel },
              { kind: "bars" as const, x: 28, y: 148, w: 304, h: 28, color: theme.divider },
              { kind: "line" as const, x: 28, y: 126, w: 304, h: 50, color: theme.accent },
            ]),
      ],
    };
  }

  // 2. Dual-Card Bento — structured 3-cell bento with crisp gutters
  if (theme.id === "forest") {
    return {
      background: theme.background,
      layers: [
        { kind: "rect", x: 14, y: 14, w: 166, h: 122, radius: 18, color: theme.panel },
        { kind: "rect", x: 26, y: 28, w: 7, h: 7, radius: 4, color: theme.accent },
        { kind: "unit", x: 40, y: 22, w: 126, h: 18, color: theme.muted },
        { kind: "value", x: 26, y: 50, w: 142, h: 74, color: theme.ink, bold: true },
        { kind: "rect", x: 14, y: 144, w: 166, h: 42, radius: 14, color: theme.panel },
        { kind: "date", x: 26, y: 156, w: 74, h: 18, color: theme.muted },
        { kind: "rect", x: 106, y: 151, w: 64, h: 28, radius: 14, color: theme.pill },
        { kind: "delta", x: 112, y: 156, w: 52, h: 18, color: theme.accent, bold: true },
        { kind: "rect", x: 188, y: 14, w: 158, h: 172, radius: 18, color: theme.panel },
        ...(ring
          ? [{ kind: "ring" as const, x: 201, y: 34, w: 132, h: 132, color: theme.accent }]
          : [
              { kind: "bars" as const, x: 202, y: 112, w: 130, h: 58, color: theme.bar },
              { kind: "line" as const, x: 202, y: 30, w: 130, h: 72, color: theme.accent },
            ]),
      ],
    };
  }

  // 3. Warm Horizon — full-width rising bars along bottom / sculptural ring arch
  if (theme.id === "sunset") {
    return {
      background: theme.background,
      layers: ring
        ? [
            { kind: "rect", x: 16, y: 16, w: 328, h: 168, radius: 22, color: theme.panel },
            { kind: "rect", x: 30, y: 30, w: 86, h: 24, radius: 12, color: theme.pill },
            { kind: "delta", x: 36, y: 33, w: 74, h: 18, color: theme.accent, bold: true },
            { kind: "value", x: 30, y: 66, w: 150, h: 66, color: theme.ink, bold: true },
            { kind: "unit", x: 32, y: 134, w: 110, h: 18, color: theme.muted },
            { kind: "date", x: 32, y: 154, w: 120, h: 16, color: theme.muted },
            { kind: "rect", x: 194, y: 32, w: 136, h: 136, radius: 68, color: theme.background },
            { kind: "ring", x: 204, y: 42, w: 116, h: 116, color: theme.accent },
          ]
        : [
            { kind: "rect", x: 16, y: 16, w: 328, h: 168, radius: 22, color: theme.panel },
            { kind: "value", x: 30, y: 26, w: 170, h: 62, color: theme.ink, bold: true },
            { kind: "unit", x: 32, y: 90, w: 110, h: 18, color: theme.muted },
            { kind: "rect", x: 246, y: 28, w: 82, h: 26, radius: 13, color: theme.pill },
            { kind: "delta", x: 252, y: 32, w: 70, h: 18, color: theme.accent, bold: true },
            { kind: "date", x: 246, y: 62, w: 84, h: 16, color: theme.muted },
            { kind: "rect", x: 30, y: 114, w: 300, h: 1, color: theme.divider },
            { kind: "bars", x: 30, y: 122, w: 300, h: 50, color: theme.accent },
          ],
    };
  }

  // 4. Left Instrument Dial — flips flow: circular visual gauge on LEFT, telemetry on RIGHT
  if (theme.id === "violet") {
    return {
      background: theme.background,
      layers: [
        { kind: "rect", x: 18, y: 22, w: 156, h: 156, radius: 78, color: theme.panel },
        ...(ring
          ? [{ kind: "ring" as const, x: 30, y: 34, w: 132, h: 132, color: theme.accent }]
          : [
              { kind: "line" as const, x: 42, y: 62, w: 108, h: 52, color: theme.accent },
              { kind: "bars" as const, x: 48, y: 122, w: 96, h: 26, color: theme.bar },
            ]),
        { kind: "date", x: 194, y: 24, w: 146, h: 18, color: theme.muted },
        { kind: "value", x: 192, y: 50, w: 150, h: 68, color: theme.ink, bold: true },
        { kind: "unit", x: 194, y: 120, w: 140, h: 20, color: theme.muted },
        { kind: "rect", x: 194, y: 148, w: 92, h: 28, radius: 14, color: theme.pill },
        { kind: "delta", x: 202, y: 153, w: 76, h: 18, color: theme.accent, bold: true },
      ],
    };
  }

  // 5. Industrial Hardware — Braun / Teenage Engineering anodized bezel + left amber LED rail
  if (theme.id === "amber") {
    return {
      background: theme.background,
      layers: [
        { kind: "rect", x: 14, y: 14, w: 4, h: 172, radius: 2, color: theme.accent },
        { kind: "rect", x: 26, y: 14, w: 320, h: 172, radius: 14, color: theme.panel },
        { kind: "rect", x: 42, y: 28, w: 8, h: 8, radius: 4, color: theme.accent },
        { kind: "date", x: 58, y: 23, w: 130, h: 18, color: theme.muted },
        { kind: "rect", x: 254, y: 22, w: 78, h: 24, radius: 6, color: theme.pill },
        { kind: "delta", x: 260, y: 25, w: 66, h: 18, color: theme.accent, bold: true },
        { kind: "rect", x: 42, y: 54, w: 290, h: 1, color: theme.divider },
        ...(ring
          ? [
              { kind: "value" as const, x: 42, y: 68, w: 154, h: 72, color: theme.ink, bold: true },
              { kind: "unit" as const, x: 44, y: 146, w: 134, h: 20, color: theme.muted },
              { kind: "ring" as const, x: 214, y: 64, w: 112, h: 112, color: theme.accent },
            ]
          : [
              { kind: "value" as const, x: 42, y: 64, w: 152, h: 62, color: theme.ink, bold: true },
              { kind: "unit" as const, x: 44, y: 130, w: 120, h: 18, color: theme.muted },
              { kind: "bars" as const, x: 204, y: 68, w: 128, h: 98, color: theme.accent },
              { kind: "rect" as const, x: 42, y: 164, w: 146, h: 4, radius: 2, color: theme.divider },
              { kind: "rect" as const, x: 42, y: 164, w: 84, h: 4, radius: 2, color: theme.bar },
            ]),
      ],
    };
  }

  // 6. Swiss Monochrome Poster — bold black top header band + architectural grid below
  if (theme.id === "mono") {
    return {
      background: theme.background,
      layers: [
        { kind: "rect", x: 0, y: 0, w: 360, h: 44, radius: 0, color: theme.panel },
        { kind: "date", x: 20, y: 13, w: 150, h: 18, color: "#D4D4D8" },
        { kind: "rect", x: 262, y: 10, w: 78, h: 24, radius: 12, color: theme.pill },
        { kind: "delta", x: 268, y: 13, w: 66, h: 18, color: "#FFFFFF", bold: true },
        { kind: "value", x: 20, y: 62, w: 166, h: 80, color: theme.ink, bold: true },
        { kind: "unit", x: 22, y: 148, w: 140, h: 22, color: theme.muted },
        { kind: "rect", x: 196, y: 60, w: 1, h: 122, color: theme.divider },
        ...(ring
          ? [{ kind: "ring" as const, x: 218, y: 62, w: 120, h: 120, color: theme.accent }]
          : [
              { kind: "line" as const, x: 212, y: 66, w: 130, h: 64, color: theme.accent },
              { kind: "bars" as const, x: 212, y: 138, w: 130, h: 40, color: theme.bar },
            ]),
      ],
    };
  }

  // 7. Editorial Paper (default) — warm alabaster + floating white chart card + cobalt accent
  return {
    background: theme.background,
    layers: [
      { kind: "rect", x: 22, y: 26, w: 7, h: 7, radius: 4, color: theme.accent },
      { kind: "date", x: 36, y: 20, w: 122, h: 18, color: theme.muted },
      { kind: "value", x: 20, y: 48, w: 142, h: 68, color: theme.ink, bold: true },
      { kind: "unit", x: 22, y: 118, w: 124, h: 20, color: theme.muted },
      { kind: "rect", x: 20, y: 150, w: 88, h: 28, radius: 14, color: theme.pill },
      { kind: "delta", x: 30, y: 155, w: 68, h: 18, color: theme.accent, bold: true },
      { kind: "rect", x: 172, y: 16, w: 172, h: 168, radius: 18, color: theme.panel },
      ...(ring
        ? [{ kind: "ring" as const, x: 186, y: 28, w: 144, h: 144, color: theme.accent }]
        : [
            { kind: "line" as const, x: 186, y: 34, w: 144, h: 74, color: theme.accent },
            { kind: "rect" as const, x: 186, y: 119, w: 144, h: 1, color: theme.divider },
            { kind: "bars" as const, x: 186, y: 129, w: 144, h: 39, color: theme.bar },
          ]),
    ],
  };
}

export function detectThemeId(design: Design | undefined): WidgetThemeId | undefined {
  if (!design) return undefined;
  return WIDGET_THEMES.find((theme) => theme.background.toLowerCase() === design.background.toLowerCase())?.id;
}

export function signatureDesign(ring: boolean, light = false): Design {
  const ink = light ? "#13221F" : "#F3F7F4";
  const accent = light ? "#0A7C66" : "#7CE3A8";
  const muted = light ? "#5A6D68" : "#92AAA2";
  const panel = light ? "#FFFFFF" : "#172724";
  const pill = light ? "#DCECE6" : "#1E3831";
  const bar = light ? "#8AC2B3" : "#407363";
  const divider = light ? "#E6ECE8" : "#243A35";
  return {
    background: light ? "#EEF3EE" : "#101B19",
    layers: [
      { kind: "rect", x: 22, y: 26, w: 7, h: 7, radius: 4, color: accent },
      { kind: "date", x: 36, y: 20, w: 122, h: 18, color: muted },
      { kind: "value", x: 20, y: 48, w: 142, h: 68, color: ink, bold: true },
      { kind: "unit", x: 22, y: 118, w: 124, h: 20, color: muted },
      { kind: "rect", x: 20, y: 150, w: 88, h: 28, radius: 14, color: pill },
      { kind: "delta", x: 30, y: 155, w: 68, h: 18, color: accent, bold: true },
      { kind: "rect", x: 172, y: 16, w: 172, h: 168, radius: 18, color: panel },
      ...(ring
        ? [{ kind: "ring" as const, x: 186, y: 28, w: 144, h: 144, color: accent }]
        : [
            { kind: "line" as const, x: 186, y: 34, w: 144, h: 74, color: accent },
            { kind: "rect" as const, x: 186, y: 119, w: 144, h: 1, color: divider },
            { kind: "bars" as const, x: 186, y: 129, w: 144, h: 39, color: bar },
          ]),
    ],
  };
}
