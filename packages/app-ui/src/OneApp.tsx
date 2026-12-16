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
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Separator,
  Skeleton,
  Toaster,
  toast,
  UnikitThemeProvider,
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
import { VersionHistory } from "./surfaces/VersionHistory";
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

type SurfaceKey = "pinned" | "chat" | "feed" | "widgets" | "lab" | "versions";

const desktopRoutes = [
  ["pinned", "보드", "오늘의 보드"],
  ["chat", "대화", "위젯 만들기"],
  ["feed", "인박스", "받은 제안"],
  ["widgets", "홈 위젯", "홈 화면 위젯"],
  ["lab", "설정", "설정"],
] as const;

const surfaceTitles: Record<SurfaceKey, string> = {
  pinned: "오늘의 보드",
  chat: "위젯 만들기",
  feed: "인박스",
  widgets: "홈 화면 위젯",
  lab: "설정",
  versions: "버전 기록",
};

const validSurfaces = new Set<SurfaceKey>(["pinned", "chat", "feed", "widgets", "lab", "versions"]);

const sourceLabels = [
  ["github", "GitHub"],
  ["health_connect", "Health Connect"],
  ["healthkit", "HealthKit"],
  ["usage", "API 사용량"],
] as const;

const navPaths = {
  pinned: "M3 3h7v10H3z M14 3h7v6h-7z M3 17h7v4H3z M14 13h7v8h-7z",
  chat: "M7 4h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4h-6l-6 3v-4a4 4 0 0 1-2-3V8a4 4 0 0 1 4-4z M8 10h8 M8 14h5",
  feed: "M3 13l4-9h10l4 9v7H3z M3 13h5l2 3h4l2-3h5",
  widgets:
    "M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M8 7h8v5H8z M8 15h3",
  lab: "M3 7h4m5 0h9 M3 17h9m5 0h4 M7 7a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0 M12 17a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0",
};

const menuIconPath = "M2 4h12 M2 8h12 M2 12h12";

function CompactNavigationBar({
  settingsDetail,
  surface,
  unread,
  isDesktop,
  go,
  onOpenMenu,
}: {
  surface: SurfaceKey;
  unread: number;
  isDesktop: boolean;
  go: (next: SurfaceKey, id?: string) => void;
  settingsDetail: boolean;
  onOpenMenu: () => void;
}) {
  const palette = useChartPalette();
  const isBoard = surface === "pinned";
  return (
    <View
      className={
        isDesktop
          ? "border-b border-border bg-background md:hidden"
          : "border-b border-border bg-background"
      }
    >
      <View className="w-full max-w-5xl flex-row items-center justify-between gap-2 self-center px-4 py-2.5">
        {isBoard ? (
          <Text
            accessibilityRole="heading"
            className="min-w-0 flex-1 text-xl font-semibold tracking-tight text-foreground"
          >
            오늘의 보드
          </Text>
        ) : (
          <Button size="sm" variant="ghost" onPress={() => go(settingsDetail ? "lab" : "pinned")}>
            {settingsDetail ? "‹ 설정" : "‹ 보드"}
          </Button>
        )}
        <View className="flex-row items-center gap-2">
          {isBoard && (
            <Button size="sm" onPress={() => go("chat")}>
              새 위젯
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            accessibilityLabel={unread > 0 ? `메뉴, 읽지 않은 제안 ${unread}건` : "메뉴"}
            onPress={onOpenMenu}
          >
            <ChartSurface width={16} height={16}>
              <ChartPath
                d={menuIconPath}
                fill="none"
                stroke={palette.foreground}
                strokeWidth={1.8}
              />
            </ChartSurface>
            메뉴
            {unread > 0 && <Badge variant="secondary">{`${unread}`}</Badge>}
          </Button>
        </View>
      </View>
    </View>
  );
}

function NavigationMenuDialog({
  open,
  onOpenChange,
  surface,
  unread,
  go,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  surface: SurfaceKey;
  unread: number;
  go: (next: SurfaceKey, id?: string) => void;
}) {
  const palette = useChartPalette();
  const items = [
    ...(surface !== "pinned"
      ? [
          {
            key: "pinned" as const,
            label: "오늘의 보드",
            hint: "고정한 위젯 보기",
            badge: 0,
          },
        ]
      : []),
    ...(surface !== "chat" && surface !== "pinned"
      ? [{ key: "chat" as const, label: "새 위젯", hint: "대화로 위젯 만들기", badge: 0 }]
      : []),
    {
      key: "feed" as const,
      label: "인박스",
      hint: "도착한 위젯 제안",
      badge: unread,
    },
    {
      key: "widgets" as const,
      label: "홈 위젯",
      hint: "홈 화면 위젯 미리보기",
      badge: 0,
    },
    {
      key: "lab" as const,
      label: "설정",
      hint: "AI 연결 · 데이터 · 화면 테마",
      badge: 0,
    },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm gap-3 rounded-2xl p-5">
        <DialogHeader>
          <DialogTitle>메뉴</DialogTitle>
        </DialogHeader>
        <View className="overflow-hidden rounded-xl border border-border bg-card">
          {items.map((item, index) => {
            const active = surface === item.key;
            return (
              <View key={item.key}>
                {index > 0 && <Separator />}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    item.badge > 0 ? `${item.label}, 읽지 않은 제안 ${item.badge}건` : item.label
                  }
                  aria-current={active ? "page" : undefined}
                  onPress={() => {
                    onOpenChange(false);
                    go(item.key);
                  }}
                  className={
                    active
                      ? "flex-row items-center gap-3 bg-muted px-4 py-3.5"
                      : "flex-row items-center gap-3 px-4 py-3.5"
                  }
                >
                  <ChartSurface width={24} height={24}>
                    <ChartPath
                      d={navPaths[item.key]}
                      fill="none"
                      stroke={active ? palette.foreground : palette.mutedForeground}
                      strokeWidth={active ? 2 : 1.6}
                    />
                  </ChartSurface>
                  <View className="min-w-0 flex-1 gap-0.5">
                    <Text
                      className={
                        active
                          ? "text-sm font-semibold text-foreground"
                          : "text-sm font-medium text-foreground"
                      }
                    >
                      {item.label}
                    </Text>
                    <Text className="text-xs text-muted-foreground">{item.hint}</Text>
                  </View>
                  {item.badge > 0 ? (
                    <Badge>{`${item.badge}`}</Badge>
                  ) : (
                    <Text className="text-lg text-muted-foreground">›</Text>
                  )}
                </Pressable>
              </View>
            );
          })}
        </View>
      </DialogContent>
    </Dialog>
  );
}

function DesktopRail({
  surface,
  unread,
  snapshot,
  compiler,
  onSelect,
}: {
  surface: SurfaceKey;
  unread: number;
  snapshot?: AppSnapshot;
  compiler: CompilerController;
  onSelect: (next: SurfaceKey) => void;
}) {
  const palette = useChartPalette();
  const railSurface = surface === "versions" ? "pinned" : surface;
  return (
    <View className="hidden w-56 justify-between border-r border-border bg-card p-5 md:flex">
      <View className="gap-6">
        <View className="gap-1">
          {desktopRoutes.map(([key, name]) => {
            const active = railSurface === key;
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityLabel={
                  key === "feed" && unread > 0 ? `${name}, 읽지 않은 제안 ${unread}건` : name
                }
                aria-current={active ? "page" : undefined}
                onPress={() => onSelect(key)}
                className={
                  active
                    ? "flex-row items-center justify-between rounded-lg bg-muted px-3 py-2.5"
                    : "flex-row items-center justify-between rounded-lg px-3 py-2.5"
                }
              >
                <View className="flex-row items-center gap-2.5">
                  <ChartSurface width={24} height={24}>
                    <ChartPath
                      d={navPaths[key]}
                      fill="none"
                      stroke={active ? palette.foreground : palette.mutedForeground}
                      strokeWidth={active ? 2 : 1.6}
                    />
                  </ChartSurface>
                  <Text
                    className={
                      active
                        ? "text-sm font-semibold text-foreground"
                        : "text-sm font-medium text-muted-foreground"
                    }
                  >
                    {name}
                  </Text>
                </View>
                {key === "feed" && unread > 0 && <Badge>{`${unread}`}</Badge>}
              </Pressable>
            );
          })}
        </View>
      </View>
      <View className="gap-4">
        <Separator />
        <View className="gap-2">
          <View className="flex-row items-center justify-between gap-2">
            <View className="flex-row items-center gap-2">
              <ChartSurface width={8} height={8}>
                <ChartCircle
                  cx={4}
                  cy={4}
                  r={3}
                  fill={compiler.state?.ready ? palette.signal : palette.border}
                />
              </ChartSurface>
              <Text className="text-xs font-medium text-muted-foreground">AI 연결</Text>
            </View>
            <Text className="text-xs text-muted-foreground">
              {compiler.state?.ready ? "연결됨" : "프리셋"}
            </Text>
          </View>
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
        </View>
      </View>
    </View>
  );
}

function SurfaceSection({
  surface,
  title,
  isDesktop,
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
  surface: SurfaceKey;
  title: string;
  isDesktop: boolean;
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
  const hasPinned = snapshot.pinned.some((item) => item.artifact.status === "active");
  const showGenericHeading =
    surface !== "pinned" &&
    surface !== "chat" &&
    surface !== "versions" &&
    !(surface === "lab" && selected);
  return (
    <View className="gap-4">
      {surface === "pinned" && isDesktop && (
        <View className="hidden flex-row items-center justify-between gap-3 md:flex">
          <Text
            accessibilityRole="heading"
            className="text-xl font-semibold tracking-tight text-foreground"
          >
            {title}
          </Text>
          {hasPinned && (
            <Button size="sm" variant="outline" onPress={() => go("chat")}>
              새 위젯
            </Button>
          )}
        </View>
      )}
      {showGenericHeading && (
        <Text
          accessibilityRole="heading"
          className="text-xl font-semibold tracking-tight text-foreground"
        >
          {title}
        </Text>
      )}
      {surface === "pinned" ? (
        <Pinned snapshot={snapshot} engine={engine} go={go} selected={selected} />
      ) : surface === "chat" ? (
        <WidgetComposer
          key={selected ?? "new"}
          parentId={selected}
          engine={engine}
          compiler={compiler}
          go={go}
          sharePrompt={sharePrompt}
        />
      ) : surface === "versions" ? (
        <VersionHistory
          artifactId={selected ?? ""}
          snapshot={snapshot}
          engine={engine}
          isDesktop={isDesktop}
          onBack={() => go("pinned")}
          onEdit={(id) => go("chat", id)}
        />
      ) : surface === "feed" ? (
        <Feed snapshot={snapshot} engine={engine} go={go} />
      ) : surface === "widgets" ? (
        <Widgets
          homeWidget={homeWidget}
          snapshot={snapshot}
          openPinned={(id) => go("pinned", id)}
        />
      ) : (
        <GrowthLab
          isDesktop={isDesktop}
          page={selected}
          open={(page) => go("lab", page)}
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
  const [surface, setSurface] = useState<SurfaceKey>("pinned");
  const [selected, setSelected] = useState<string>();
  const [menuOpen, setMenuOpen] = useState(false);
  const [read, setRead] = useState<Set<string>>(() => new Set());
  const scroll = useRef<BridgeScrollViewRef>(null);
  const feed = snapshot?.autoFeed;
  const keyOf = (id: string, version: number) => `${id}:${version}`;
  useEffect(() => {
    if (surface === "feed" && feed)
      setRead(new Set(feed.map(({ artifact }) => keyOf(artifact.id, artifact.version))));
  }, [surface, feed]);
  const unread =
    feed?.filter(({ artifact }) => !read.has(keyOf(artifact.id, artifact.version))).length ?? 0;
  function go(next: string, id?: string) {
    const valid = validSurfaces.has(next as SurfaceKey) ? (next as SurfaceKey) : "pinned";
    setMenuOpen(false);
    setSurface(valid);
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
            surface={surface}
            unread={unread}
            snapshot={snapshot}
            compiler={compiler}
            onSelect={(next) => go(next)}
          />
        )}
        <View className="min-h-0 flex-1 bg-background">
          {snapshot && (
            <CompactNavigationBar
              settingsDetail={surface === "lab" && !!selected}
              surface={surface}
              unread={unread}
              isDesktop={isDesktop}
              go={go}
              onOpenMenu={() => setMenuOpen(true)}
            />
          )}
          <ScrollView ref={scroll} className="min-h-0 flex-1" keyboardShouldPersistTaps="handled">
            <View className="w-full max-w-5xl self-center gap-5 px-4 pb-12 pt-4 md:px-8 md:pt-7">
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
                <SurfaceSection
                  surface={surface}
                  title={surfaceTitles[surface]}
                  isDesktop={isDesktop}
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
              )}
            </View>
          </ScrollView>
        </View>
        {snapshot && (
          <NavigationMenuDialog
            open={menuOpen}
            onOpenChange={setMenuOpen}
            surface={surface}
            unread={unread}
            go={go}
          />
        )}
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
