import { useEffect, useState, type ReactNode } from "react";
import type { Route } from "../navigation";
import { useBoardTarget } from "../primitives/boardScroll";
import { usePanelBack } from "../primitives/panelBack";
import { homeCard, selectedItem, type HomeWidget } from "@one/core-client/homeWidget";
import type {
  AppSnapshot,
  HydratedArtifact,
  HydratedQueryResult,
  SuggestedAction,
} from "@one/core-client/contract";
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Empty,
  EmptyTitle,
  Separator,
  toast,
} from "@unikit-bridge/ui";
import {
  ArrowRightIcon,
  MoreHorizontalIcon,
  Pressable,
  Text,
  View,
  getViewport,
} from "@unikit-bridge/ui/primitives";
import { measurement, rationaleLabel, unitLabel } from "@one/core-client/metricDisplay";
import { recipeOf } from "./widgetChat";
import { A2UIRenderer } from "../renderer/A2UIRenderer";
import { isWidgetPreview, pinnedLink, resolveQuery } from "../renderer/bindings";
import { boardCellClass, boardColumns, boardSpans, primitiveLabel } from "../renderer/layout";
import type { Engine } from "../useEngine";
import { activityOf } from "@one/core-client/activity";
import { refreshApi } from "@one/core-client/api";
import { Button, Input } from "../primitives/Controls";
import { Reveal } from "../primitives/Reveal";
import { toolOf } from "@one/core-client/toolDesign";
import { ActivityActions } from "./ActivityActions";
import { DailyQuickBar } from "./DailyQuickLog";
import { OneIcon, metricIcon } from "../primitives/OneIcon";

function EmptySurface({
  title,
  icon,
  label,
  onPress,
}: {
  title: string;
  icon: "feed" | "widgets" | "chat";
  label: string;
  onPress: () => void;
}) {
  return (
    <Empty className="border border-solid border-border bg-card">
      <OneIcon name={icon} />
      <EmptyTitle>{title}</EmptyTitle>
      <Button variant="outline" onPress={onPress}>
        {label}
      </Button>
    </Empty>
  );
}

type ArtifactProps = { item: HydratedArtifact; engine: Engine };

function PolicyControls({ item, engine }: ArtifactProps) {
  const query = resolveQuery(item.artifact.view, item);
  const [mode, setMode] = useState<"goal_target" | "exception_label">("goal_target");
  const [target, setTarget] = useState(query?.targetValue?.toString() ?? "");
  const [reason, setReason] = useState("");
  const isGoal = mode === "goal_target";
  const valid = isGoal ? Number.isFinite(Number(target)) && Number(target) > 0 : !!reason.trim();
  const apply = () =>
    engine.mutate(
      () =>
        engine.client.applyUserPolicy({
          actionType: mode,
          relatedMetricKeys: item.artifact.queries.map((q) => q.metricKey),
          artifactId: item.artifact.id,
          summary: isGoal ? `목표 ${target} ${unitLabel(query?.unit ?? "")}`.trim() : reason.trim(),
          parameters: isGoal ? { targetValue: target } : { reason: reason.trim() },
        }),
      "규칙을 저장했습니다.",
    );
  return (
    <View className="gap-3 rounded-lg border border-border bg-muted p-3">
      <View className="flex-row gap-1">
        <Button
          size="sm"
          variant={isGoal ? "default" : "ghost"}
          aria-pressed={isGoal}
          onPress={() => setMode("goal_target")}
        >
          목표 설정
        </Button>
        <Button
          size="sm"
          variant={isGoal ? "ghost" : "default"}
          aria-pressed={!isGoal}
          onPress={() => setMode("exception_label")}
        >
          예외 기록
        </Button>
      </View>
      <Input
        accessibilityLabel={isGoal ? "목표값" : "예외 사유"}
        value={isGoal ? target : reason}
        onChangeText={isGoal ? setTarget : setReason}
        inputMode={isGoal ? "decimal" : "text"}
        placeholder={
          isGoal ? `목표값 (${unitLabel(query?.unit ?? "수치")})` : "이번 기록을 예외로 볼 이유"
        }
      />
      <Button
        size="sm"
        className="self-start"
        variant="outline"
        disabled={!valid || engine.busy}
        onPress={apply}
      >
        저장
      </Button>
    </View>
  );
}

function WidgetActions({
  item,
  engine,
  disabled,
  children,
}: ArtifactProps & { disabled: boolean; children: ReactNode }) {
  const [confirming, setConfirming] = useState(false);
  usePanelBack(confirming, () => setConfirming(false));
  const { artifact } = item;
  const standalone = artifact.target === "os_widget" && !artifact.parentArtifactId;
  const artifactId =
    artifact.target === "os_widget" ? (artifact.parentArtifactId ?? artifact.id) : artifact.id;
  if (confirming)
    return (
      <Reveal className="gap-2 rounded-xl bg-muted p-3">
        <Text className="text-sm font-medium text-foreground">{`‘${artifact.title}’ 위젯을 제거할까요?`}</Text>
        <Text className="text-sm text-muted-foreground">
          {standalone ? "홈 위젯 목록에서 사라져요." : "보드와 홈 위젯 목록에서 사라져요."} 원본
          기록과 데이터 연결은 유지돼요.
        </Text>
        <View className="flex-row flex-wrap gap-2">
          <Button variant="outline" disabled={disabled} onPress={() => setConfirming(false)}>
            취소
          </Button>
          <Button
            variant="destructive"
            disabled={disabled}
            onPress={() =>
              engine.mutate(
                () => engine.client.dismissArtifact({ artifactId, rejectPattern: false }),
                "위젯을 제거했습니다.",
              )
            }
          >
            제거하기
          </Button>
        </View>
      </Reveal>
    );
  return (
    <Reveal className="flex-row flex-wrap gap-2 pt-1">
      {children}
      <Button size="sm" variant="ghost" disabled={disabled} onPress={() => setConfirming(true)}>
        <Text className="text-sm font-medium text-destructive">위젯 제거</Text>
      </Button>
    </Reveal>
  );
}

type RenameDraft = { title: string; saved: boolean };

function RenameWidget({
  item,
  engine,
  draft,
  update,
  close,
}: ArtifactProps & {
  draft?: RenameDraft;
  update: (draft?: RenameDraft) => void;
  close: () => void;
}) {
  const recipe = recipeOf(item)!;
  const { title, saved } = draft ?? { title: recipe.title, saved: false };
  function finish() {
    update(undefined);
    close();
  }
  usePanelBack(true, () => {
    if (!engine.busy) close();
  });
  function rename(value = title) {
    const name = value.trim();
    if (engine.busy || !name || name === recipe.title) return;
    void engine.run(
      async () => {
        if (!saved) {
          await engine.client.widgetChat({
            parentId: item.artifact.id,
            apply: true,
            recipeJson: JSON.stringify({ ...recipe, title: name }),
          });
          update({ title: name, saved: true });
        }
        return engine.client.getSnapshot({});
      },
      (next) => {
        engine.setSnapshot(next);
        finish();
      },
    );
  }
  return (
    <Reveal className="flex-row flex-wrap items-center gap-1">
      <Input
        className="min-w-28 flex-1"
        autoFocus
        accessibilityLabel="위젯 제목"
        maxLength={40}
        value={title}
        disabled={engine.busy || saved}
        onChangeText={(title) => update({ title, saved: false })}
        onSubmitText={rename}
      />
      <Button size="sm" variant="ghost" disabled={engine.busy} onPress={saved ? close : finish}>
        {saved ? "닫기" : "취소"}
      </Button>
      <Button
        size="sm"
        disabled={engine.busy || !title.trim() || title.trim() === recipe.title}
        onPress={() => rename()}
      >
        {saved ? "다시 불러오기" : "저장"}
      </Button>
    </Reveal>
  );
}

function ArtifactCard({
  item,
  engine,
  feed = false,
  onChat,
  onVersions,
}: ArtifactProps & {
  feed?: boolean;
  onChat?: (design: boolean) => void;
  onVersions?: () => void;
}) {
  const [editPolicy, setEditPolicy] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState<RenameDraft>();
  useEffect(() => setRenameDraft(undefined), [item.artifact.version]);
  const menuTarget = useBoardTarget(actionsOpen);
  function closeMenu() {
    setActionsOpen(false);
    setRenaming(false);
  }
  function toggleMenu() {
    if (actionsOpen) closeMenu();
    else setActionsOpen(true);
  }
  usePanelBack(actionsOpen, closeMenu);
  usePanelBack(editPolicy, () => setEditPolicy(false));
  const { artifact } = item;
  const { client, busy, mutate } = engine;
  const patch = artifact.status === "patch_pending";
  const anomaly = artifact.view.component === "ActionAlertBanner";
  function applyAction(action: SuggestedAction, query: HydratedQueryResult) {
    const keys = [...new Set(artifact.queries.map((q) => q.metricKey))];
    const parameters: Record<string, string> = {};
    if (action.actionType === "goal_target")
      parameters.targetValue = String(query.targetValue ?? query.currentValue);
    if (action.actionType === "exception_label") parameters.reason = action.summary;
    if (action.actionType === "reject_pattern") parameters.pair = keys.join(",");
    void mutate(
      () =>
        client.applyUserPolicy({
          artifactId: artifact.id,
          actionType: action.actionType,
          relatedMetricKeys: keys,
          summary: action.summary,
          parameters,
        }),
      "제안한 규칙을 적용했습니다.",
    );
  }
  const cardTone = feed
    ? "flex-1 gap-3 border-dashed border-muted-foreground bg-card py-3"
    : "flex-1 gap-2 rounded-3xl border-border bg-card pb-3 pt-1.5";
  const showMeta = feed || artifact.autoAddPolicy === "append_series";
  const apiKey = artifact.queries[0]?.metricKey;
  const apiRecord = apiKey && engine.snapshot?.apiConnections[apiKey];
  const editable = onChat && recipeOf(item);
  const hasActions = !feed;
  const menu = actionsOpen && hasActions && (
    <View ref={menuTarget}>
      {renaming && editable ? (
        <RenameWidget
          item={item}
          engine={engine}
          draft={renameDraft}
          update={setRenameDraft}
          close={closeMenu}
        />
      ) : (
        <WidgetActions item={item} engine={engine} disabled={busy}>
          {editable && (
            <Button size="sm" variant="outline" disabled={busy} onPress={() => setRenaming(true)}>
              이름 변경
            </Button>
          )}
          {editable && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onPress={() => {
                closeMenu();
                onChat?.(true);
              }}
            >
              위젯 편집
            </Button>
          )}
          {editable && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onPress={() => {
                closeMenu();
                onChat?.(false);
              }}
            >
              대화로 수정
            </Button>
          )}
          {onVersions && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onPress={() => {
                closeMenu();
                onVersions();
              }}
            >
              버전 기록
            </Button>
          )}
        </WidgetActions>
      )}
    </View>
  );
  if (!feed && toolOf(item) && item.activityStateJson)
    return (
      <View className="gap-1">
        <ActivityActions
          item={item}
          engine={engine}
          manage={hasActions ? toggleMenu : undefined}
          open={actionsOpen}
        />
        {menu}
      </View>
    );
  return (
    <Card className={cardTone}>
      <CardHeader className="gap-1.5 px-3">
        {showMeta && (
          <View className="w-full flex-row flex-wrap items-center justify-between gap-2">
            <View className="flex-row flex-wrap items-center gap-1.5">
              {feed && (
                <Badge variant={anomaly ? "destructive" : "secondary"}>
                  {patch ? "업그레이드 제안" : anomaly ? "이상 징후" : "새 제안"}
                </Badge>
              )}
              {artifact.autoAddPolicy === "append_series" && (
                <Badge variant="secondary">실시간 갱신</Badge>
              )}
            </View>
          </View>
        )}
        <View className="w-full flex-row items-center gap-1">
          <OneIcon name={metricIcon(artifact.queries[0]?.metricKey ?? "")} />
          <CardTitle className="min-w-0 flex-1 text-base font-semibold leading-snug">
            {artifact.title}
          </CardTitle>
          {feed && artifact.version > 1 && (
            <Badge variant="outline">{`v${artifact.version}`}</Badge>
          )}
          {hasActions && (
            <Button
              variant="ghost"
              size="icon"
              accessibilityLabel={`${artifact.title} 관리`}
              aria-expanded={actionsOpen}
              onPress={toggleMenu}
            >
              <MoreHorizontalIcon className="size-5 text-foreground" />
            </Button>
          )}
        </View>
        {feed && !anomaly && (patch || !artifact.queries[0]?.metricKey.startsWith("daily.")) && (
          <CardDescription>{rationaleLabel(artifact.rationale)}</CardDescription>
        )}
      </CardHeader>
      <CardContent className="gap-3 px-3">
        {feed && patch && (
          <View className="flex-row items-center gap-2 rounded-lg border border-border bg-muted p-3">
            <View className="min-w-0 flex-1 gap-0.5">
              <Text className="text-xs text-muted-foreground">현재</Text>
              <Text className="text-sm font-medium text-foreground">
                {item.previousVersionTitle ?? "—"}
              </Text>
              {item.previousVersionComponent && (
                <Text className="text-xs text-muted-foreground">
                  {primitiveLabel(item.previousVersionComponent)}
                </Text>
              )}
            </View>
            <ArrowRightIcon className="size-4 text-muted-foreground" />
            <View className="min-w-0 flex-1 gap-0.5">
              <Text className="text-xs text-muted-foreground">변경 후</Text>
              <Text className="text-sm font-semibold text-foreground">{artifact.title}</Text>
              <Text className="text-xs text-muted-foreground">
                {primitiveLabel(artifact.view.component)}
              </Text>
            </View>
          </View>
        )}
        {!feed && activityOf(item) ? (
          <ActivityActions item={item} engine={engine} />
        ) : (
          <A2UIRenderer item={item} onApplyPolicy={busy ? undefined : applyAction} />
        )}
        {!feed && <DailyQuickBar item={item} engine={engine} />}
        {!feed && apiRecord && apiKey && (
          <View className="flex-row flex-wrap items-center gap-2">
            <Text className="flex-1 text-xs text-muted-foreground">
              {new Date(apiRecord.lastSync).toLocaleString("ko-KR")}
            </Text>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onPress={() =>
                engine.mutate(
                  () => refreshApi(engine.client, engine.snapshot!, apiKey),
                  "새로고침했습니다.",
                )
              }
            >
              새로고침
            </Button>
          </View>
        )}
        {menu}
        {feed && (
          <>
            <Separator />
            <View className="flex-row flex-wrap gap-2">
              <Button
                size="sm"
                disabled={busy}
                onPress={() =>
                  mutate(
                    () => client.confirmArtifact({ artifactId: artifact.id }),
                    "보드에 추가했습니다.",
                  )
                }
              >
                보드에 추가
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onPress={() => setEditPolicy(!editPolicy)}
              >
                목표 · 예외 설정
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onPress={() =>
                  mutate(
                    () => client.dismissArtifact({ artifactId: artifact.id, rejectPattern: true }),
                    "이 패턴의 제안을 껐습니다.",
                  )
                }
              >
                이 제안 끄기
              </Button>
            </View>
            {editPolicy && <PolicyControls item={item} engine={engine} />}
          </>
        )}
      </CardContent>
    </Card>
  );
}

type SurfaceProps = {
  snapshot: AppSnapshot;
  engine: Engine;
  go: (tab: string, id?: string, request?: string) => void;
};

export function Pinned({ snapshot, engine, go, route }: SurfaceProps & { route?: Route }) {
  const selected = route?.selected;
  const [width, setWidth] = useState(() => getViewport().width);
  const active = snapshot.pinned.filter((item) => item.artifact.status === "active");
  const [highlight, setHighlight] = useState(selected);
  const target = useBoardTarget(!!highlight, route);
  useEffect(() => {
    setHighlight(selected);
    if (!selected) return;
    const timer = setTimeout(() => setHighlight(undefined), 1600);
    return () => clearTimeout(timer);
  }, [selected, route]);
  if (!active.length)
    return (
      <EmptySurface
        title="아직 보드에 위젯이 없어요"
        icon="chat"
        label="위젯 만들기"
        onPress={() => go("chat")}
      />
    );
  const spans = boardSpans(active);
  return (
    <View
      onLayout={({ width: next }) => {
        if (next > 0) setWidth(next);
      }}
      className="-mx-2 flex-row flex-wrap"
    >
      {active.map((item, index) => (
        <View
          key={item.artifact.id}
          ref={item.artifact.id === highlight ? target : undefined}
          className={`relative ${boardCellClass(spans[index]!, boardColumns(width))}`}
        >
          <ArtifactCard
            item={item}
            engine={engine}
            onChat={(design) => go("chat", item.artifact.id, design ? "design" : undefined)}
            onVersions={() => go("versions", item.artifact.id)}
          />
          {highlight === item.artifact.id && (
            <View
              pointerEvents="none"
              className="absolute inset-1 rounded-3xl border-2 border-chart-1"
            />
          )}
        </View>
      ))}
    </View>
  );
}

export function Feed({ snapshot, engine, go, active }: SurfaceProps & { active: boolean }) {
  const [selected, setSelected] = useState<string>();
  const rank = ({ artifact }: HydratedArtifact) =>
    artifact.view.component === "ActionAlertBanner"
      ? 0
      : artifact.status === "patch_pending"
        ? 1
        : 2;
  const items = [...snapshot.autoFeed].sort((a, b) => rank(a) - rank(b));
  const focus = items.find((item) => item.artifact.id === selected) ?? items[0];
  const key = focus && `${focus.artifact.id}:${focus.artifact.version}`;
  const unread = key && snapshot.unreadFeedKeys.includes(key);
  useEffect(() => {
    if (active && key && unread && !engine.busy && !engine.error)
      void engine.run(() => engine.client.markFeedRead({ keys: [key] }), engine.setSnapshot);
  }, [active, key, unread, engine.busy, engine.error]);
  return (
    <View className="gap-4">
      {focus ? (
        <>
          <ArtifactCard key={key} item={focus} engine={engine} feed />
          {items.length > 1 && (
            <View className="overflow-hidden rounded-2xl border border-border">
              {items
                .filter((it) => it !== focus)
                .map(({ artifact }) => (
                  <Pressable
                    key={artifact.id}
                    accessibilityRole="button"
                    onPress={() => setSelected(artifact.id)}
                    className="flex-row items-center gap-3 px-4 py-4 active:bg-muted"
                  >
                    <OneIcon name={metricIcon(artifact.queries[0]?.metricKey ?? "")} />
                    <Text className="min-w-0 flex-1 font-medium text-foreground">
                      {artifact.title}
                    </Text>
                    {snapshot.unreadFeedKeys.includes(`${artifact.id}:${artifact.version}`) && (
                      <Badge>새 제안</Badge>
                    )}
                    <ArrowRightIcon className="size-4 text-muted-foreground" />
                  </Pressable>
                ))}
            </View>
          )}
        </>
      ) : (
        <EmptySurface
          title="새 제안이 없어요"
          icon="feed"
          label="데이터 연결"
          onPress={() => go("lab")}
        />
      )}
    </View>
  );
}

export function Widgets({
  snapshot,
  engine,
  openPinned,
  create,
  homeWidget,
}: {
  snapshot: AppSnapshot;
  engine: Engine;
  openPinned: (id?: string) => void;
  create: () => void;
  homeWidget?: HomeWidget;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [menu, setMenu] = useState<string>();
  usePanelBack(!!menu, () => setMenu(undefined));
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState<string>();
  const [columns, setColumns] = useState(1);
  useEffect(() => {
    if (!homeWidget) return;
    let current = true;
    void homeWidget
      .selected()
      .catch(() => [])
      .then((ids) => {
        if (current) setSelected(ids);
      });
    return () => {
      current = false;
    };
  }, [homeWidget, snapshot]);

  async function select(item: HydratedArtifact, remove = false) {
    if (!homeWidget || saving || refreshing) return;
    const card = homeCard(item);
    if (!card && !remove) return toast.error("이 위젯의 데이터를 다시 확인해 주세요.");
    const id = item.artifact.id;
    setSaving(true);
    setMenu(undefined);
    try {
      const message = await homeWidget.select(id, remove ? "" : JSON.stringify(card));
      setSelected(await homeWidget.selected());
      toast.success(message);
    } catch {
      toast.error("홈 화면 설정을 저장하지 못했습니다.");
    } finally {
      setSaving(false);
    }
  }
  async function refresh(id: string) {
    if (!homeWidget?.refresh || refreshing || saving) return;
    setRefreshing(id);
    try {
      if (await homeWidget.refresh(id)) {
        setMenu(undefined);
        toast.success("위젯을 갱신했습니다.");
      } else toast.error("위젯을 갱신하지 못했습니다. 기존 표시를 유지합니다.");
    } catch {
      toast.error("위젯을 갱신하지 못했습니다.");
    } finally {
      setRefreshing(undefined);
    }
  }

  const previews = snapshot.osWidgets.filter(isWidgetPreview);
  if (!previews.length)
    return (
      <EmptySurface
        title="홈에 추가할 위젯이 없어요"
        icon="widgets"
        label="위젯 만들기"
        onPress={create}
      />
    );
  return (
    <View
      className="-mx-2 flex-row flex-wrap"
      onLayout={({ width }) => setColumns(boardColumns(width))}
    >
      <Text className="w-full px-2 pb-2 text-sm text-muted-foreground">
        {homeWidget
          ? "집 모양 버튼으로 홈 화면에 추가하고, 카드를 눌러 보드에서 기록하세요."
          : "홈 화면 미리보기예요. 카드를 누르면 보드에서 열려요. 홈 화면 추가는 모바일 앱에서 할 수 있어요."}
      </Text>
      {previews.map((item) => {
        const id = pinnedLink(item.artifact, snapshot.pinned);
        const { id: widgetId, title } = item.artifact;
        const showing = selected.includes(widgetId);
        const card = homeCard(item);
        const available = homeWidget && selectedItem(snapshot, widgetId) && card;
        const quick = card?.quick && `Android 홈 화면 전용 버튼 · ${card.quick}`;
        const stacked = card?.metrics && card.metrics.length < 4;
        const readings = card?.metrics
          ? card.metrics
              .map(
                ({ label, amount, unit }) => `${label} ${amount}${unit === "%" ? "%" : ` ${unit}`}`,
              )
              .join(", ")
          : card && measurement(card.value, card.unit);
        const previewLabel = [
          title,
          readings,
          card?.period,
          quick && `${quick} 미리보기`,
          id ? "보드에서 열기" : "원본 위젯 없음",
        ]
          .filter(Boolean)
          .join(", ");
        const expanded = menu === widgetId;
        const manage = () => setMenu(expanded ? undefined : widgetId);
        const busy = engine.busy || saving || !!refreshing;
        return (
          <View key={widgetId} className={boardCellClass("half", columns)}>
            <View className="relative rounded-3xl border border-border bg-card">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={previewLabel}
                disabled={!id}
                onPress={() => {
                  setMenu(undefined);
                  openPinned(id);
                }}
                onLongPress={manage}
                onContextMenu={manage}
                className="rounded-3xl px-3 pb-3 pt-2 active:opacity-70"
              >
                <View pointerEvents="none" className="gap-1">
                  <View
                    className={
                      available
                        ? "min-h-12 flex-row items-center gap-2 pr-24"
                        : "min-h-12 flex-row items-center gap-2 pr-12"
                    }
                  >
                    <OneIcon name={metricIcon(item.artifact.queries[0]?.metricKey ?? "")} />
                    <Text className="min-w-0 flex-1 text-xs text-muted-foreground">배치 예시</Text>
                    {item.artifact.version > 1 && (
                      <Badge variant="outline">{`v${item.artifact.version}`}</Badge>
                    )}
                  </View>
                  <CardTitle className="text-base leading-snug">{title}</CardTitle>
                  <View className={stacked ? "w-full max-w-48 self-center" : "w-full"}>
                    <A2UIRenderer item={item} osWidget />
                  </View>
                  {quick && (
                    <Text className="pt-1 text-center text-sm text-muted-foreground">{quick}</Text>
                  )}
                  {!id && <Text className="text-xs text-muted-foreground">원본 위젯 없음</Text>}
                </View>
              </Pressable>
              <Button
                className="absolute right-2 top-2"
                variant="ghost"
                size="icon"
                accessibilityLabel={`${title} 위젯 관리`}
                aria-expanded={expanded}
                onPress={manage}
              >
                <MoreHorizontalIcon className="size-5 text-foreground" />
              </Button>
              {available && (
                <Pressable
                  className="absolute right-14 top-2 size-12 items-center justify-center active:opacity-60"
                  accessibilityRole="button"
                  accessibilityLabel={`${title} ${showing ? "홈 화면 표시 중, 관리" : "홈 화면에 추가"}`}
                  aria-expanded={showing ? expanded : undefined}
                  disabled={busy}
                  onPress={showing ? manage : () => void select(item)}
                  onLongPress={showing ? manage : undefined}
                >
                  <View
                    className={
                      showing
                        ? "size-9 items-center justify-center rounded-full bg-chart-1/10"
                        : "size-9 items-center justify-center rounded-full bg-muted"
                    }
                  >
                    <OneIcon
                      name={showing ? "check" : "homeAdd"}
                      tone={showing ? "cobalt" : "foreground"}
                    />
                  </View>
                </Pressable>
              )}
              {expanded && (
                <View className="border-t border-border p-3">
                  <WidgetActions key={id ?? widgetId} item={item} engine={engine} disabled={busy}>
                    {showing && homeWidget?.refresh && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onPress={() => void refresh(widgetId)}
                      >
                        {refreshing === widgetId ? "갱신 중…" : "새로고침"}
                      </Button>
                    )}
                    {showing && homeWidget && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onPress={() => void select(item, true)}
                      >
                        홈 표시 끄기
                      </Button>
                    )}
                  </WidgetActions>
                </View>
              )}
            </View>
          </View>
        );
      })}
    </View>
  );
}
