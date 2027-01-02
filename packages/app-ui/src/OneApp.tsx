import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { RegistrationClipboard, type CopyRegistration } from "./primitives/RegistrationCode";
import { MobileKeyboard } from "./primitives/Controls";
import { BoardScroll, useBoardScroll } from "./primitives/boardScroll";
import { PanelBack, type PanelStack } from "./primitives/panelBack";
import {
  cachedRoutes,
  initialNavigation,
  navigate,
  routeKey,
  type Navigation,
  type Route,
  type SurfaceKey,
} from "./navigation";
import type { AppSnapshot, OneEngineClient } from "@one/core-client/contract";
import { signalOf } from "@one/core-client/activity";
import { publishHomeWidget, widgetBoardId, type HomeWidget } from "@one/core-client/homeWidget";
import type { HealthConnectConnector } from "@one/core-client/sources";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Separator,
  Skeleton,
  Toaster,
  toast,
  UnikitThemeProvider,
  type UnikitColorScheme,
} from "@unikit-bridge/ui";
import { ChartCircle, ChartSurface } from "@unikit-bridge/ui/chart";
import {
  ArrowLeftIcon,
  Image,
  Pressable,
  ScrollView,
  Text,
  View,
} from "@unikit-bridge/ui/primitives";
import { SignalModeProvider, useChartPalette } from "./primitives/palette";
import { OneIcon } from "./primitives/OneIcon";
import { ReducedMotion, Reveal } from "./primitives/Reveal";
import { mobileGutter } from "./renderer/layout";
import { CanvasTextContext } from "./renderer/DesignCanvas";
import { CodexProvider, type CodexBridge } from "./surfaces/CodexConnection";
import { WidgetComposer } from "./surfaces/WidgetComposer";
import { sourceLabels } from "./surfaces/setup";
import { Feed, Pinned, Widgets } from "./surfaces/Artifacts";
import { GrowthLab } from "./surfaces/GrowthLab";
import { VersionHistory } from "./surfaces/VersionHistory";
import { useEngine, type Engine } from "./useEngine";
import { useCompiler, type CompilerController } from "./useCompiler";
import { useSourceSync, type SourceSyncController } from "./useSourceSync";

export interface OneAppProps {
  codex?: CodexBridge;
  copyRegistration?: CopyRegistration;
  homeWidget?: HomeWidget;
  openVerification?: (url: string) => Promise<unknown>;
  sharePrompt?: (message: string) => Promise<unknown>;
  client: OneEngineClient;
  platformKind: "mobile" | "desktop";
  keyboardOpen?: boolean;
  subscribeBack?: (handler: () => boolean) => () => void;
  screenFrame?: ComponentType<{
    active: boolean;
    direction: Navigation["direction"];
    children: ReactNode;
  }>;
  reducedMotion?: boolean;
  defaultDbPath?: string;
  defaultColorScheme?: UnikitColorScheme;
  onColorSchemeChange?: (scheme: UnikitColorScheme) => void;
  healthConnect?: HealthConnectConnector;
  healthKit?: HealthConnectConnector;
  githubClientId?: string;
}

function DesktopFrame({
  active,
  direction,
  children,
}: {
  active: boolean;
  direction: Navigation["direction"];
  children: ReactNode;
}) {
  return (
    <Reveal
      className={active ? "flex-1 min-h-0" : "hidden"}
      trigger={active && direction !== "initial"}
      offset={direction === "back" ? -8 : 8}
    >
      {children}
    </Reveal>
  );
}

const mainRoutes = [
  ["pinned", "보드"],
  ["feed", "인박스"],
  ["chat", "만들기"],
  ["widgets", "홈 위젯"],
  ["lab", "설정"],
] as const;

const surfaceTitles: Record<SurfaceKey, string> = {
  pinned: "오늘의 보드",
  chat: "위젯 만들기",
  feed: "새 제안",
  widgets: "홈 화면 위젯",
  lab: "설정",
  versions: "버전 기록",
};

const validSurfaces = new Set(Object.keys(surfaceTitles));

const mobileRoutes = mainRoutes.filter(([key]) => key !== "feed" && key !== "chat");

function BottomTabs({ surface, go }: { surface: SurfaceKey; go: (next: SurfaceKey) => void }) {
  const palette = useChartPalette();
  return (
    <View className="w-full max-w-2xl flex-row self-center border-t border-border bg-background px-1">
      {mobileRoutes.map(([key, name]) => {
        const active = surface === key;
        return (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityLabel={name}
            aria-current={active ? "page" : undefined}
            aria-selected={active}
            onPress={() => go(key)}
            className="min-w-0 flex-1 items-center gap-0.5 py-2 active:bg-muted"
          >
            <OneIcon name={key} tone={active ? "signal" : "mutedForeground"} />
            <Text
              className="text-xs font-semibold"
              style={{ color: active ? palette.signal : palette.mutedForeground }}
            >
              {name}
            </Text>
          </Pressable>
        );
      })}
    </View>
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
        <View className="flex-row items-center gap-2.5 px-2">
          <Image source={{ uri: "/favicon.svg" }} alt="" className="size-6" />
          <Text className="text-base font-semibold tracking-tight text-foreground">One</Text>
          <Badge variant="outline">Beta</Badge>
        </View>
        <View className="gap-1">
          {mainRoutes.map(([key, name]) => {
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
                  <OneIcon name={key} tone={active ? "signal" : "mutedForeground"} />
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
  onFooterHeight,
  back,
  subscribeBack,
  active,
  route,
  title,
  isDesktop,
  snapshot,
  engine,
  compiler,
  sourceSync,
  healthConnect,
  healthKit,
  githubClientId,
  sharePrompt,
  openVerification,
  homeWidget,
  go,
}: {
  onFooterHeight: (height: number) => void;
  back: () => boolean;
  subscribeBack?: OneAppProps["subscribeBack"];
  active: boolean;
  route: Route;
  title: string;
  isDesktop: boolean;
  snapshot: AppSnapshot;
  engine: Engine;
  compiler: CompilerController;
  sourceSync: SourceSyncController;
  healthConnect?: HealthConnectConnector;
  healthKit?: HealthConnectConnector;
  githubClientId?: string;
  openVerification?: OneAppProps["openVerification"];
  sharePrompt?: OneAppProps["sharePrompt"];
  homeWidget?: HomeWidget;
  go: (next: string, id?: string, request?: string) => void;
}) {
  const { surface, selected, request } = route;
  const unread = snapshot.unreadFeedKeys?.length ?? 0;
  const hasPinned = snapshot.pinned.some((item) => item.artifact.status === "active");
  const showGenericHeading =
    surface !== "pinned" &&
    surface !== "chat" &&
    surface !== "versions" &&
    !(surface === "lab" && selected);
  return (
    <View
      className={
        surface === "chat"
          ? "min-h-0 flex-1"
          : surface === "feed" || (surface === "pinned" && !hasPinned)
            ? "w-full max-w-2xl self-center gap-4"
            : surface === "pinned"
              ? "gap-1"
              : "gap-3"
      }
    >
      {surface === "pinned" && (
        <View className="flex-row flex-wrap items-center justify-between gap-2 px-1">
          <View className="flex-row items-end gap-1">
            <Text
              accessibilityRole="heading"
              accessibilityLabel={`One · ${title}`}
              className="text-2xl font-bold tracking-tighter text-foreground"
            >
              One
            </Text>
            <View className="mb-1.5 size-2 rounded-full" style={{ backgroundColor: "#376BFF" }} />
          </View>
          <View className="flex-row items-center gap-1">
            <View className={isDesktop ? "md:hidden" : undefined}>
              <Button
                variant="ghost"
                size="icon"
                className="relative size-10"
                accessibilityLabel={`인박스, 읽지 않은 제안 ${unread}건`}
                onPress={() => go("feed")}
              >
                <OneIcon name="feed" tone="foreground" />
                {unread > 0 && (
                  <View
                    aria-hidden
                    className="absolute right-1 top-1 size-2.5 rounded-full bg-chart-1"
                  />
                )}
              </Button>
            </View>
            {hasPinned && (
              <Button
                size="icon"
                accessibilityLabel="새 위젯 만들기"
                className="size-10 rounded-full"
                variant="default"
                onPress={() => go("chat")}
              >
                <Text className="text-2xl text-primary-foreground">+</Text>
              </Button>
            )}
          </View>
        </View>
      )}
      {showGenericHeading && (
        <Text
          accessibilityRole="heading"
          className="px-1 pt-1 text-xl font-bold tracking-tight text-foreground"
        >
          {title}
        </Text>
      )}
      {surface === "pinned" && hasPinned && (
        <View className="flex-row flex-wrap justify-between gap-2 px-1">
          <Text className="text-sm text-muted-foreground">
            {new Date().toLocaleDateString("ko-KR", {
              month: "long",
              day: "numeric",
              weekday: "long",
            })}
          </Text>
          <Text className="text-sm text-muted-foreground">{title}</Text>
        </View>
      )}
      {surface === "pinned" ? (
        <Pinned snapshot={snapshot} engine={engine} go={go} route={route} />
      ) : surface === "chat" ? (
        <WidgetComposer
          onFooterHeight={onFooterHeight}
          isDesktop={isDesktop}
          back={back}
          subscribeBack={subscribeBack}
          active={active}
          key={selected ?? "new"}
          parentId={selected}
          designFirst={request === "design"}
          engine={engine}
          compiler={compiler}
          go={go}
          sharePrompt={sharePrompt}
          openVerification={openVerification}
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
        <Feed snapshot={snapshot} engine={engine} go={go} active={active} />
      ) : surface === "widgets" ? (
        <Widgets
          engine={engine}
          homeWidget={homeWidget}
          snapshot={snapshot}
          openPinned={(id) => go("pinned", id)}
          create={() => go("chat")}
        />
      ) : (
        <GrowthLab
          page={selected}
          request={request}
          go={go}
          open={(page) => go("lab", page)}
          snapshot={snapshot}
          engine={engine}
          compiler={compiler}
          sourceSync={sourceSync}
          healthConnect={healthConnect}
          healthKit={healthKit}
          githubClientId={githubClientId}
          openVerification={openVerification}
        />
      )}
    </View>
  );
}

function Workspace({
  client,
  platformKind,
  keyboardOpen,
  subscribeBack: listenBack,
  screenFrame: Frame = DesktopFrame,
  reducedMotion,
  defaultDbPath,
  healthConnect,
  healthKit,
  githubClientId,
  sharePrompt,
  openVerification,
  homeWidget,
}: OneAppProps) {
  const engine = useEngine(client, defaultDbPath ?? "");
  const compiler = useCompiler(engine);
  const sourceSync = useSourceSync(engine, healthConnect, healthKit);
  const { snapshot, error, refresh } = engine;
  const previous = useRef<AppSnapshot | undefined>(undefined);
  useEffect(() => {
    const prior = previous.current;
    previous.current = snapshot;
    if (!snapshot || prior?.dbPath !== snapshot.dbPath) return;
    for (const item of snapshot.pinned) {
      const signal = signalOf(item);
      if (!signal?.notify || !signal.matched) continue;
      const old = prior.pinned.find((p) => p.artifact.id === item.artifact.id);
      if (old && !signalOf(old)?.matched) {
        toast.success(`${item.artifact.title} · ${signal.current}`, {
          description: `${signal.label} 조건을 충족했어요.`,
        });
      }
    }
  }, [snapshot]);
  useEffect(
    () =>
      homeWidget?.onResume?.(() => {
        void refresh(true);
      }),
    [homeWidget, client, defaultDbPath],
  );
  useEffect(() => {
    if (homeWidget && snapshot) {
      void publishHomeWidget(homeWidget, snapshot).catch(() => {
        toast.error("홈 화면 위젯을 갱신하지 못했습니다.");
      });
    }
  }, [homeWidget, snapshot]);
  const [navigation, setNavigation] = useState(initialNavigation);
  const [openWidget, setOpenWidget] = useState<string>();
  const started = useRef(false);
  useEffect(() => {
    if (!snapshot || started.current) return;
    started.current = true;
    if (
      openWidget === undefined &&
      !snapshot.pinned.some(({ artifact }) => artifact.status === "active")
    ) {
      setNavigation((state) =>
        state === initialNavigation ? navigate(state, { surface: "chat" }) : state,
      );
    }
  }, [snapshot, openWidget]);
  useEffect(() => homeWidget?.onOpen?.(setOpenWidget), [homeWidget]);
  useEffect(() => {
    if (!snapshot || openWidget === undefined) return;
    const id = widgetBoardId(snapshot, openWidget);
    setNavigation(
      navigate(
        initialNavigation,
        id ? { surface: "pinned", selected: id } : { surface: "widgets" },
      ),
    );
    setOpenWidget(undefined);
  }, [openWidget, snapshot]);
  const board = useBoardScroll();
  const [panels] = useState<PanelStack>(() => new Set());
  const subscribeBack = useCallback(
    (fallback: () => boolean) =>
      listenBack?.(() => {
        const close = [...panels].at(-1);
        if (!close) return fallback();
        close();
        return true;
      }) ?? (() => {}),
    [listenBack, panels],
  );
  const [tabHeight, setTabHeight] = useState(0);
  const [footerHeight, setFooterHeight] = useState(0);
  const [gutter, setGutter] = useState(16);
  const routes = navigation.stack;
  const current = routes.at(-1)!;
  const parent = routes.at(-2);
  const backLabel =
    !parent || parent.surface === "pinned"
      ? "보드"
      : parent.surface === "chat" && current.request === "grid"
        ? "여러 지표 묶기"
        : parent.surface === "lab" && parent.selected === "security"
          ? "보안"
          : surfaceTitles[parent.surface];
  const { surface } = current;
  const screens = cachedRoutes(navigation);
  const detail =
    surface === "versions" ||
    surface === "feed" ||
    surface === "chat" ||
    (surface === "lab" && Boolean(current.selected));
  const keys = snapshot?.unreadFeedKeys;
  const unread = keys?.length ?? 0;
  function back() {
    if (routes.length === 1) return false;
    setNavigation((state) => navigate(state));
    return true;
  }
  useEffect(
    () => (surface === "chat" ? undefined : subscribeBack?.(back)),
    [subscribeBack, routes, surface],
  );
  function go(next: string, id?: string, request?: string) {
    const valid = validSurfaces.has(next) ? (next as SurfaceKey) : "pinned";
    setNavigation((state) => navigate(state, { surface: valid, selected: id, request }));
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
        <View
          className="min-h-0 min-w-0 flex-1 bg-background"
          onLayout={({ width }) => setGutter(mobileGutter(width))}
        >
          {snapshot && detail && surface !== "chat" && (
            <View
              className={
                isDesktop && surface !== "lab"
                  ? "self-start px-2 pt-2 md:hidden"
                  : "self-start px-2 pt-2"
              }
            >
              <Button className="min-h-10" variant="ghost" onPress={back}>
                <ArrowLeftIcon className="size-4 text-foreground" />
                {backLabel}
              </Button>
            </View>
          )}
          {snapshot && error && (
            <View className="flex-row items-center gap-2 px-3 py-1">
              <Text accessibilityRole="alert" className="min-w-0 flex-1 text-sm text-destructive">
                {error}
              </Text>
              <Button size="sm" variant="outline" onPress={engine.clearError}>
                닫기
              </Button>
            </View>
          )}
          <View className="relative min-h-0 flex-1 overflow-hidden" onLayout={board.onLayout}>
            {screens.map((route) => {
              const active = route === current;
              const chat = route.surface === "chat";
              const Content = chat ? View : ScrollView;
              return (
                <Frame
                  key={route.surface === "pinned" ? "pinned" : routeKey(route)}
                  active={active}
                  direction={reducedMotion ? "initial" : navigation.direction}
                >
                  <Content
                    {...(route.surface === "pinned" && {
                      ref: board.scroll,
                      onScroll: board.onScroll,
                      onContentSizeChange: board.revealCurrent,
                    })}
                    className={
                      route.surface === "pinned" ||
                      route.surface === "lab" ||
                      route.surface === "widgets"
                        ? "min-h-0 flex-1 bg-muted"
                        : "min-h-0 flex-1 bg-background"
                    }
                    {...(!chat && { keyboardShouldPersistTaps: "handled" as const })}
                  >
                    <View
                      ref={route.surface === "pinned" ? board.content : undefined}
                      className={
                        chat
                          ? "w-full min-h-0 flex-1 self-center"
                          : "w-full max-w-5xl self-center gap-3 pb-5 pt-2 md:pt-4"
                      }
                      style={chat ? undefined : { paddingLeft: gutter, paddingRight: gutter }}
                    >
                      {active && !snapshot && error && (
                        <Alert variant="destructive" className="border-border bg-card">
                          <AlertTitle>저장소를 열지 못했습니다</AlertTitle>
                          <AlertDescription>{error}</AlertDescription>
                          <Button size="sm" variant="outline" onPress={engine.retry}>
                            다시 열기
                          </Button>
                        </Alert>
                      )}
                      {!snapshot && !error && (
                        <View className="gap-3">
                          <Text className="text-sm text-muted-foreground">
                            로컬 저장소 여는 중…
                          </Text>
                          <Skeleton className="h-5 w-1/3" />
                          <Skeleton className="h-28 w-full" />
                        </View>
                      )}
                      {snapshot && (
                        <PanelBack.Provider value={active ? panels : undefined}>
                          <BoardScroll.Provider
                            value={route.surface === "pinned" ? board.controls : undefined}
                          >
                            <SurfaceSection
                              onFooterHeight={setFooterHeight}
                              back={back}
                              subscribeBack={subscribeBack}
                              active={active}
                              route={route}
                              title={surfaceTitles[route.surface]}
                              isDesktop={isDesktop}
                              snapshot={snapshot}
                              engine={engine}
                              compiler={compiler}
                              sourceSync={sourceSync}
                              healthConnect={healthConnect}
                              healthKit={healthKit}
                              githubClientId={githubClientId}
                              sharePrompt={sharePrompt}
                              openVerification={openVerification}
                              homeWidget={homeWidget}
                              go={go}
                            />
                          </BoardScroll.Provider>
                        </PanelBack.Provider>
                      )}
                    </View>
                  </Content>
                </Frame>
              );
            })}
          </View>
          {snapshot && !detail && !keyboardOpen && (
            <View
              className={isDesktop ? "md:hidden" : undefined}
              onLayout={({ height }) => setTabHeight(height)}
            >
              <BottomTabs surface={surface} go={go} />
            </View>
          )}
        </View>
        <Toaster
          closeButton
          insets={{
            bottom: surface === "chat" ? footerHeight : detail || keyboardOpen ? 0 : tabHeight,
          }}
        />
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
      <CodexProvider bridge={props.codex} open={props.openVerification}>
        <CanvasTextContext.Provider
          value={props.platformKind === "mobile" ? { allowFontScaling: false } : {}}
        >
          <ReducedMotion.Provider value={props.reducedMotion ?? true}>
            <MobileKeyboard.Provider value={props.platformKind === "mobile"}>
              <RegistrationClipboard.Provider value={props.copyRegistration}>
                <Workspace {...props} />
              </RegistrationClipboard.Provider>
            </MobileKeyboard.Provider>
          </ReducedMotion.Provider>
        </CanvasTextContext.Provider>
      </CodexProvider>
    </UnikitThemeProvider>
  );
}
