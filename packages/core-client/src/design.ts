import type { HydratedArtifact, HydratedQueryResult } from "./contract";

import { amount, changeLabel, unitLabel } from "./metricDisplay";

const kinds = ["text", "unit", "value", "delta", "date", "line", "bars", "rect", "ring"] as const;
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
        ({ kind, x, y, w, h, color: ink, radius = 0, bold = false, text = "" }) => {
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
            text.length > 240
          )
            throw new Error();
          return { kind, x, y, w, h, color: ink, radius, bold, ...(kind === "text" && { text }) };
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
  const labels = {
    value: `${amount(q.currentValue, q.unit)}${q.unit === "%" ? "%" : ""}`,
    unit: q.unit === "%" ? "" : unitLabel(q.unit),
    delta: changeLabel(q),
    date: q.timeSeries.at(-1)?.date ?? "기록 없음",
  };
  return {
    background: design.background,
    layers: design.layers.map((layer) => {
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
      if (kind === "rect") return layer;
      const text = kind === "text" ? (layer.text ?? "") : labels[kind];
      const em = Array.from(text).reduce(
        (sum, c) => sum + (c.charCodeAt(0) > 255 ? 1.05 : 0.64),
        0,
      );
      return { ...layer, text, size: Math.min(h * 0.81, w / Math.max(1, em)) };
    }),
  };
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
