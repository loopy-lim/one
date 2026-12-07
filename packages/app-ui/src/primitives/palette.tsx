import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { getThemeTokens, useUnikitTheme, type UnikitColorScheme } from "@unikit-bridge/ui";

export type SignalMode = "cobalt" | "monochrome";

type SignalContextValue = {
  signalMode: SignalMode;
  setSignalMode: (mode: SignalMode) => void;
  toggleSignalMode: () => void;
};

const SignalModeContext = createContext<SignalContextValue>({
  signalMode: "cobalt",
  setSignalMode: () => {},
  toggleSignalMode: () => {},
});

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
  defaultMode = "cobalt",
  children,
}: {
  defaultMode?: SignalMode;
  children: ReactNode;
}) {
  const [signalMode, setSignalMode] = useState<SignalMode>(defaultMode);
  const value = useMemo<SignalContextValue>(
    () => ({
      signalMode,
      setSignalMode,
      toggleSignalMode: () =>
        setSignalMode((prev) => (prev === "cobalt" ? "monochrome" : "cobalt")),
    }),
    [signalMode],
  );
  return <SignalModeContext.Provider value={value}>{children}</SignalModeContext.Provider>;
}

export function useSignalMode() {
  return useContext(SignalModeContext);
}

export function useChartPalette() {
  const { colorScheme } = useUnikitTheme();
  const { signalMode } = useSignalMode();
  const mode: UnikitColorScheme = colorScheme === "dark" ? "dark" : "light";
  return useMemo(() => resolveChartPalette(mode, signalMode), [mode, signalMode]);
}
