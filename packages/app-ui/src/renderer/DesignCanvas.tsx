import { createContext, useContext, useState } from "react";
import { ChartCircle, ChartPath, ChartRect, ChartSurface } from "@unikit-bridge/ui/chart";
import { Text, View } from "@unikit-bridge/ui/primitives";
import { drawDesign, type Design } from "@one/core-client/design";
import { scaleCanvasIconPath, type CanvasIcon } from "@one/core-client/designIcons";
import type { HydratedQueryResult } from "@one/core-client/contract";

export const CanvasTextContext = createContext<{ allowFontScaling?: boolean }>({});

export function DesignCanvas({ design, query }: { design: Design; query: HydratedQueryResult }) {
  const canvasText = useContext(CanvasTextContext);
  const [width, setWidth] = useState(0);
  const scale = width / 360;
  const { layers, background } = drawDesign(design, query);
  return (
    <View
      className="relative w-full overflow-hidden rounded-2xl"
      onLayout={(e) => setWidth(Math.floor(e.width))}
      style={{ height: width ? Math.round(scale * 200) : 180, backgroundColor: background }}
    >
      {width > 0 &&
        layers.map((l, i) => {
          const w = l.w * scale,
            h = l.h * scale;
          const frame = { left: l.x * scale, top: l.y * scale, width: w, height: h };
          if ("size" in l) {
            const fontSize = Math.min(l.size * scale, h / 1.25);
            return (
              <View key={i} className="absolute justify-center overflow-hidden" style={frame}>
                <Text
                  {...canvasText}
                  className={l.bold ? "font-bold tracking-tight" : "font-medium"}
                  style={{
                    fontSize,
                    lineHeight: Math.min(h, Math.ceil(fontSize * 1.15)),
                    color: l.color,
                    textAlign: l.kind === "delta" ? "center" : "left",
                  }}
                >
                  {l.text}
                </Text>
              </View>
            );
          }
          if ("points" in l) {
            const step = w / Math.max(1, l.points.length);
            const gap = step * 0.24;
            const barW = Math.max(2 * scale, step - gap);
            const pad = 4 * scale;
            const coords = l.points.map((v, j) => ({
              x: pad + (j * (w - pad * 2)) / Math.max(1, l.points.length - 1),
              y: pad + (1 - v) * (h - pad * 2),
            }));
            const line = coords.map((p, j) => `${j ? "L" : "M"}${p.x} ${p.y}`).join(" ");
            const last = coords.at(-1);
            return (
              <View key={i} className="absolute" style={frame}>
                <ChartSurface width={w} height={h} accessibilityLabel={query.summary}>
                  {l.kind === "bars" ? (
                    l.points.map((v, j) => {
                      const barH = Math.max(2 * scale, h * v);
                      return (
                        <ChartRect
                          key={j}
                          x={step * j + gap / 2}
                          y={h - barH}
                          width={barW}
                          height={barH}
                          rx={Math.min(barW / 2, 3 * scale)}
                          fill={l.color}
                        />
                      );
                    })
                  ) : l.points.length > 1 ? (
                    <>
                      <ChartPath d={line} stroke={l.color} strokeWidth={2.4 * scale} fill="none" />
                      {last && (
                        <ChartCircle cx={last.x} cy={last.y} r={3.2 * scale} fill={l.color} />
                      )}
                    </>
                  ) : (
                    l.points.length === 1 && (
                      <ChartCircle cx={w / 2} cy={h / 2} r={3 * scale} fill={l.color} />
                    )
                  )}
                </ChartSurface>
              </View>
            );
          }
          if ("fraction" in l) {
            const radius = Math.min(w, h) * 0.43;
            const strokeW = radius * 0.19;
            const fullCircle = `M${w / 2} ${h / 2 - radius}a${radius} ${radius} 0 1 1 0 ${2 * radius}a${radius} ${radius} 0 1 1 0 ${-2 * radius}`;
            const angle = Math.min(0.99999, l.fraction) * 2 * Math.PI;
            const arc =
              l.fraction >= 1
                ? fullCircle
                : `M${w / 2} ${h / 2 - radius} A${radius} ${radius} 0 ${l.fraction > 0.5 ? 1 : 0} 1 ${w / 2 + radius * Math.sin(angle)} ${h / 2 - radius * Math.cos(angle)}`;
            return (
              <View key={i} className="absolute" style={frame}>
                <ChartSurface width={w} height={h} accessibilityLabel={query.summary}>
                  <ChartPath
                    d={fullCircle}
                    stroke={l.color + "2E"}
                    strokeWidth={strokeW}
                    fill="none"
                  />
                  {l.fraction > 0 && (
                    <ChartPath d={arc} stroke={l.color} strokeWidth={strokeW} fill="none" />
                  )}
                </ChartSurface>
              </View>
            );
          }
          if (l.kind === "image" && l.icon) {
            return (
              <View key={i} className="absolute" style={frame}>
                <ChartSurface width={w} height={h} accessibilityLabel={l.icon}>
                  <ChartPath
                    d={scaleCanvasIconPath(l.icon as CanvasIcon, w, h)}
                    fill="none"
                    stroke={l.color}
                    strokeWidth={Math.max(1.2 * scale, Math.min(w, h) * 0.075)}
                  />
                </ChartSurface>
              </View>
            );
          }
          return (
            <View
              key={i}
              className="absolute"
              style={{ ...frame, backgroundColor: l.color, borderRadius: (l.radius ?? 0) * scale }}
            />
          );
        })}
    </View>
  );
}
