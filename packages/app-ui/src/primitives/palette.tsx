import { createContext, useContext, useMemo, type ReactNode } from "react";
import { getThemeTokens, useUnikitTheme, type UnikitColorScheme } from "@unikit-bridge/ui";
import type { SignalMode } from "@one/core-client/contract";

export type { SignalMode };

export const SIGNAL_MODE_OPTIONS: ReadonlyArray<{
  mode: SignalMode;
  label: string;
}> = [
  { mode: "cobalt", label: "코발트" },
  { mode: "emerald", label: "에메랄드" },
  { mode: "coral", label: "코랄" },
  { mode: "violet", label: "바이올렛" },
  { mode: "amber", label: "앰버" },
  { mode: "monochrome", label: "순수 흑백" },
];

type ChannelTuple = readonly [number, number, number];

const EXTRA_SIGNAL_CHANNELS: Record<
  Exclude<SignalMode, "cobalt" | "monochrome">,
  readonly [ChannelTuple, ChannelTuple]
> = {
  emerald: [
    [158, 72, 34],
    [156, 68, 58],
  ],
  coral: [
    [14, 72, 50],
    [16, 84, 65],
  ],
  violet: [
    [254, 72, 56],
    [255, 86, 74],
  ],
  amber: [
    [32, 82, 42],
    [38, 92, 60],
  ],
};

export function isSignalMode(value: string): value is SignalMode {
  return SIGNAL_MODE_OPTIONS.some((item) => item.mode === value);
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

function resolveSignalChannels(
  tokens: ReturnType<typeof getThemeTokens>,
  colorScheme: UnikitColorScheme,
  signalMode: SignalMode,
): readonly [number, number, number] {
  if (signalMode === "cobalt") return parseChannels(tokens["--chart-1"]);
  if (signalMode === "monochrome") return parseChannels(tokens["--primary"]);
  const pair = EXTRA_SIGNAL_CHANNELS[signalMode];
  return colorScheme === "dark" ? pair[1] : pair[0];
}

function buildHeatmapScale(
  signalChannels: readonly [number, number, number],
  colorScheme: UnikitColorScheme,
  signalMode: SignalMode,
): readonly [string, string, string, string, string] {
  const [h, s] = signalChannels;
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
  const signalChannels = resolveSignalChannels(tokens, colorScheme, signalMode);
  const neutralChannels = tokens["--muted-foreground"];
  const signal = formatHsl(signalChannels[0], signalChannels[1], signalChannels[2]);
  const neutral = channelsToHsl(neutralChannels);
  return {
    signal,
    cobalt: channelsToHsl(tokens["--chart-1"]),
    neutral,
    foreground: channelsToHsl(tokens["--foreground"]),
    muted: channelsToHsl(tokens["--muted"]),
    mutedForeground: neutral,
    border: channelsToHsl(tokens["--border"]),
    destructive: channelsToHsl(tokens["--destructive"]),
    heatmapLevels: buildHeatmapScale(signalChannels, colorScheme, signalMode),
  };
}

export function signalModeLabel(mode: string): string {
  return SIGNAL_MODE_OPTIONS.find((item) => item.mode === mode)?.label ?? "코발트";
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
