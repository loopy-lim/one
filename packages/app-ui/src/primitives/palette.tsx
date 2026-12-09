import { createContext, useContext, useMemo, type ReactNode } from "react";
import { getThemeTokens, useUnikitTheme, type UnikitColorScheme } from "@unikit-bridge/ui";

export type SignalMode = "cobalt" | "monochrome";

export function isSignalMode(value: string): value is SignalMode {
  return value === "cobalt" || value === "monochrome";
}

type SignalContextValue = { signalMode: SignalMode };

const SignalModeContext = createContext<SignalContextValue>({ signalMode: "cobalt" });

const CHANNEL_RE = /^(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%$/;

function parseChannels(channels: string): readonly [number, number, number] {
  const match = CHANNEL_RE.exec(channels.trim());
  if (!match) return [240, 5, 50];
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function formatHsl(h: number, s: number, l: number): string {
  const hue = Math.round(h * 10) / 10;
  const sat = Math.round(s * 10) / 10;
  const light = Math.round(l * 10) / 10;
  return `hsl(${hue}, ${sat}%, ${light}%)`;
}

function channelsToHsl(channels: string): string {
  const [h, s, l] = parseChannels(channels);
  return formatHsl(h, s, l);
}

function buildHeatmapScale(
  signalChannels: string,
  colorScheme: UnikitColorScheme,
  signalMode: SignalMode,
): readonly [string, string, string, string, string] {
  const [h, s] = parseChannels(signalChannels);
  const sat = signalMode === "monochrome" ? Math.min(s, 6) : s;
  const steps =
    colorScheme === "dark"
      ? ([28, 40, 52, 64, 76] as const)
      : ([82, 70, 56, 44, 34] as const);
  return [
    formatHsl(h, sat, steps[0]),
    formatHsl(h, sat, steps[1]),
    formatHsl(h, sat, steps[2]),
    formatHsl(h, sat, steps[3]),
    formatHsl(h, sat, steps[4]),
  ];
}

export function resolveChartPalette(colorScheme: UnikitColorScheme, signalMode: SignalMode) {
  const tokens = getThemeTokens(colorScheme);
  const signalChannels = signalMode === "cobalt" ? tokens["--chart-1"] : tokens["--primary"];
  const neutralChannels = tokens["--muted-foreground"];
  const signal = channelsToHsl(signalChannels);
  const neutral = channelsToHsl(neutralChannels);
  return {
    signal,
    neutral,
    foreground: channelsToHsl(tokens["--foreground"]),
    muted: channelsToHsl(tokens["--muted"]),
    mutedForeground: neutral,
    border: channelsToHsl(tokens["--border"]),
    destructive: channelsToHsl(tokens["--destructive"]),
    heatmapLevels: buildHeatmapScale(signalChannels, colorScheme, signalMode),
  };
}

export function SignalModeProvider({
  signalMode,
  children,
}: {
  signalMode: string;
  children: ReactNode;
}) {
  const mode = isSignalMode(signalMode) ? signalMode : "cobalt";
  const value = useMemo<SignalContextValue>(() => ({ signalMode: mode }), [mode]);
  return <SignalModeContext.Provider value={value}>{children}</SignalModeContext.Provider>;
}

export function useSignalMode() {
  return useContext(SignalModeContext).signalMode;
}

export function useChartPalette() {
  const { colorScheme } = useUnikitTheme();
  const signalMode = useSignalMode();
  const mode: UnikitColorScheme = colorScheme === "dark" ? "dark" : "light";
  return useMemo(() => resolveChartPalette(mode, signalMode), [mode, signalMode]);
}
