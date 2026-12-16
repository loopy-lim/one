import { useEffect, useRef, useState } from "react";
import type { AppSnapshot, OneEngineClient } from "@one/core-client/contract";
import { publishHomeWidget, type HomeWidget } from "@one/core-client/homeWidget";
import type { HealthConnectConnector } from "@one/core-client/sources";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Separator,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Toaster,
  toast,
  UnikitThemeProvider,
  useUnikitTheme,
  type UnikitColorScheme,
} from "@unikit-bridge/ui";
import { ChartCircle, ChartPath, ChartSurface } from "@unikit-bridge/ui/chart";
import {
  Pressable,
  ScrollView,
  Text,
  View,
  type BridgeScrollViewRef,
} from "@unikit-bridge/ui/primitives";
import { SignalModeProvider, useChartPalette } from "./primitives/palette";
import { WidgetComposer } from "./surfaces/WidgetComposer";
import { Feed, Pinned, Widgets } from "./surfaces/Artifacts";
import { GrowthLab } from "./surfaces/GrowthLab";
import { useEngine, type Engine } from "./useEngine";
import { useCompiler, type CompilerController } from "./useCompiler";
import { useSourceSync, type SourceSyncController } from "./useSourceSync";

export interface OneAppProps {
  homeWidget?: HomeWidget;
  sharePrompt?: (message: string) => Promise<unknown>;
  client: OneEngineClient;
  platformKind: "mobile" | "desktop";
  defaultDbPath?: string;
  defaultColorScheme?: UnikitColorScheme;
  onColorSchemeChange?: (scheme: UnikitColorScheme) => void;
  healthConnect?: HealthConnectConnector;
  githubClientId?: string;
}

const tabs = [
  ["pinned", "보드", "오늘의 보드"],
  ["feed", "인박스", "성장 인박스"],
  ["widgets", "OS 위젯", "OS 위젯 미리보기"],
  ["lab", "소스 & 랩", "소스 & 성장 랩"],
] as const;

const sourceLabels = [
  ["github", "GitHub"],
  ["health_connect", "Health Connect"],
  ["healthkit", "HealthKit"],
] as const;

function ThemeIconButton({
  colorScheme,
  onPress,
}: {
  colorScheme: UnikitColorScheme;
  onPress: () => void;
}) {
  const palette = useChartPalette();
  const isDark = colorScheme === "dark";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={isDark ? "라이트 모드로 전환" : "다크 모드로 전환"}
      onPress={onPress}
      className="size-9 items-center justify-center rounded-full bg-muted"
    >
      <View pointerEvents="none">
        <ChartSurface width={14} height={14}>
          <ChartPath
            d="M7 2.25 A4.75 4.75 0 1 1 6.99 2.25 Z"
            fill="none"
            stroke={palette.mutedForeground}
            strokeWidth={1.4}
          />
          <ChartPath
            d={isDark ? "M7 2.25 A4.75 4.75 0 0 0 7 11.75 Z" : "M7 2.25 A4.75 4.75 0 0 1 7 11.75 Z"}
            fill={palette.mutedForeground}
          />
        </ChartSurface>
      </View>
    </Pressable>
  );
}

function DesktopRail({
  tab,
  unread,
  snapshot,
  colorScheme,
  onSelect,
  onToggleTheme,
}: {
  tab: string;
  unread: number;
  snapshot?: AppSnapshot;
  colorScheme: UnikitColorScheme;
  onSelect: (next: string) => void;
  onToggleTheme: () => void;
}) {
  const palette = useChartPalette();
  return (
    <View className="hidden w-56 justify-between border-r border-border bg-card p-5 md:flex">
      <View className="gap-6">
        <Text className="text-2xl font-bold tracking-tight text-foreground">One</Text>
        <View className="gap-1">
          {tabs.map(([key, name]) => {
            const active = tab === key;
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityLabel={key === "feed" && unread > 0 ? `${name}, 읽지 않은 제안 ${unread}건` : name}
                aria-current={active ? "page" : undefined}
                onPress={() => onSelect(key)}
                className={
                  active
                    ? "flex-row items-center justify-between rounded-lg bg-muted px-3 py-2.5"
                    : "flex-row items-center justify-between rounded-lg px-3 py-2.5"
                }
              >
                <Text
                  className={
                    active
                      ? "text-sm font-semibold text-foreground"
                      : "text-sm font-medium text-muted-foreground"
                  }
                >
                  {name}
                </Text>
                {key === "feed" && unread > 0 && <Badge>{`${unread}`}</Badge>}
              </Pressable>
            );
          })}
        </View>
      </View>
      <View className="gap-4">
        <Separator />
        {snapshot && (
          <View className="gap-1.5">
            {sourceLabels.map(([key, label]) => {
              const metrics = snapshot.sources.filter((m) => m.source === key);
              const connected = metrics.some((m) => m.connected);
              const days = metrics.reduce((n, m) => Math.max(n, m.sampleDays), 0);
              return (
                <View key={key} className="flex-row items-center justify-between gap-2">
                  <View className="flex-row items-center gap-2">
                    <ChartSurface width={8} height={8}>
                      <ChartCircle
                        cx={4}
                        cy={4}
                        r={3}
                        fill={connected ? palette.signal : palette.border}
                      />
                    </ChartSurface>
                    <Text className="text-xs text-muted-foreground">{label}</Text>
                  </View>
                  <Text className="text-xs text-muted-foreground">
                    {connected ? `${days}일` : "미연결"}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
        <View className="flex-row justify-end">
          <ThemeIconButton colorScheme={colorScheme} onPress={onToggleTheme} />
        </View>
      </View>
    </View>
  );
}

function SurfaceSection({
  tabKey,
  title,
  snapshot,
  engine,
  compiler,
  sourceSync,
  healthConnect,
  githubClientId,
  sharePrompt,
  homeWidget,
  go,
  selected,
}: {
  tabKey: (typeof tabs)[number][0];
  title: string;
  snapshot: AppSnapshot;
  engine: Engine;
  compiler: CompilerController;
  sourceSync: SourceSyncController;
  healthConnect?: HealthConnectConnector;
  githubClientId?: string;
  sharePrompt?: OneAppProps["sharePrompt"];
  homeWidget?: HomeWidget;
  go: (next: string, id?: string) => void;
  selected?: string;
}) {
  return (
    <View className="gap-4">
      <Text
        accessibilityRole="heading"
        className="text-xl font-semibold tracking-tight text-foreground"
      >
        {title}
      </Text>
      {tabKey === "pinned" ? (
        <Pinned snapshot={snapshot} engine={engine} go={go} selected={selected} />
      ) : tabKey === "feed" ? (
        <Feed snapshot={snapshot} engine={engine} go={go} />
      ) : tabKey === "widgets" ? (
        <>
          <WidgetComposer engine={engine} compiler={compiler} go={go} sharePrompt={sharePrompt} />
          <Widgets homeWidget={homeWidget} snapshot={snapshot} openPinned={(id) => go("pinned", id)} />
        </>
      ) : (
        <GrowthLab
          snapshot={snapshot}
          engine={engine}
          compiler={compiler}
          sourceSync={sourceSync}
          healthConnect={healthConnect}
          githubClientId={githubClientId}
        />
      )}
    </View>
  );
}

function Workspace({
  client,
  platformKind,
  defaultDbPath,
  healthConnect,
  githubClientId,
  sharePrompt,
  homeWidget,
}: OneAppProps) {
  const engine = useEngine(client, defaultDbPath ?? "");
  const compiler = useCompiler(engine);
  const sourceSync = useSourceSync(engine, healthConnect);
  const { snapshot, error, run, setSnapshot } = engine;
  useEffect(
    () =>
      homeWidget?.onResume?.(() => {
        void run(() => client.getSnapshot({}), setSnapshot);
      }),
    [homeWidget, client],
  );
  useEffect(() => {
    if (homeWidget && snapshot) {
      void publishHomeWidget(homeWidget, snapshot).catch(() => {
        toast.error("홈 화면 위젯을 갱신하지 못했습니다.");
      });
    }
  }, [homeWidget, snapshot]);
  const { colorScheme, toggleColorScheme } = useUnikitTheme();
  const resolvedScheme: UnikitColorScheme = colorScheme === "dark" ? "dark" : "light";
  const [tab, setTab] = useState<(typeof tabs)[number][0]>("pinned");
  const [selected, setSelected] = useState<string>();
  const [read, setRead] = useState<Set<string>>(() => new Set());
  const scroll = useRef<BridgeScrollViewRef>(null);
  const feed = snapshot?.autoFeed;
  const keyOf = (id: string, version: number) => `${id}:${version}`;
  useEffect(() => {
    if (tab === "feed" && feed)
      setRead(new Set(feed.map(({ artifact }) => keyOf(artifact.id, artifact.version))));
  }, [tab, feed]);
  const unread =
    feed?.filter(({ artifact }) => !read.has(keyOf(artifact.id, artifact.version))).length ?? 0;
  function go(next: string, id?: string) {
    const valid = tabs.find(([key]) => key === next)?.[0] ?? "pinned";
    setTab(valid);
    setSelected(id);
    scroll.current?.scrollTo({ y: 0, animated: false });
  }
  const isDesktop = platformKind === "desktop";
  return (
    <SignalModeProvider signalMode={snapshot?.signalMode ?? "cobalt"}>
      <View
        className={
          isDesktop ? "h-full flex-1 flex-row bg-background" : "h-full flex-1 bg-background"
        }
      >
        {isDesktop && (
          <DesktopRail
            tab={tab}
            unread={unread}
            snapshot={snapshot}
            colorScheme={resolvedScheme}
            onSelect={(next) => go(next)}
            onToggleTheme={toggleColorScheme}
          />
        )}
        <ScrollView ref={scroll} className="min-h-0 flex-1" keyboardShouldPersistTaps="handled">
          <View className="w-full max-w-5xl self-center gap-5 px-4 pb-12 pt-4 md:px-8 md:pt-7">
            <View
              className={
                isDesktop
                  ? "flex-row items-center justify-between gap-2 border-b border-border pb-3.5 md:hidden"
                  : "flex-row items-center justify-between gap-2 border-b border-border pb-3.5"
              }
            >
              <Text className="text-3xl font-bold tracking-tight text-foreground">One</Text>
              <ThemeIconButton colorScheme={resolvedScheme} onPress={toggleColorScheme} />
            </View>
            {error && (
              <Alert variant="destructive" className="border-border bg-card">
                <AlertTitle>요청을 완료하지 못했습니다</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
                {!snapshot && (
                  <Button size="sm" variant="outline" onPress={engine.retry}>
                    다시 열기
                  </Button>
                )}
              </Alert>
            )}
            {!snapshot && !error && (
              <View className="gap-3">
                <Text className="text-sm text-muted-foreground">로컬 저장소 여는 중…</Text>
                <Skeleton className="h-5 w-1/3" />
                <Skeleton className="h-28 w-full" />
              </View>
            )}
            {snapshot && (
              <Tabs value={tab} onValueChange={go} className="gap-5">
                <TabsList
                  variant="line"
                  className={
                    isDesktop
                      ? "h-auto w-full flex-row items-stretch self-stretch justify-start gap-0 p-0 web:w-full md:hidden"
                      : "h-auto w-full flex-row items-stretch self-stretch justify-start gap-0 p-0 web:w-full"
                  }
                >
                  {tabs.map(([key, name]) => (
                    <TabsTrigger key={key} value={key} className="min-h-11 flex-1 px-1 sm:px-2">
                      {name}
                      {key === "feed" && unread > 0 && (
                        <Text className="text-xs font-bold text-foreground">{` (${unread})`}</Text>
                      )}
                    </TabsTrigger>
                  ))}
                </TabsList>
                {tabs.map(([key, , title]) => (
                  <TabsContent key={key} value={key} className="gap-4">
                    <SurfaceSection
                      tabKey={key}
                      title={title}
                      snapshot={snapshot}
                      engine={engine}
                      compiler={compiler}
                      sourceSync={sourceSync}
                      healthConnect={healthConnect}
                      githubClientId={githubClientId}
                      sharePrompt={sharePrompt}
                      homeWidget={homeWidget}
                      go={go}
                      selected={selected}
                    />
                  </TabsContent>
                ))}
              </Tabs>
            )}
          </View>
        </ScrollView>
        <Toaster />
      </View>
    </SignalModeProvider>
  );
}

export function OneApp(props: OneAppProps) {
  return (
    <UnikitThemeProvider
      storageKey="one.theme"
      defaultColorScheme={props.defaultColorScheme}
      onColorSchemeChange={props.onColorSchemeChange}
    >
      <Workspace {...props} />
    </UnikitThemeProvider>
  );
}
