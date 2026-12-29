import { useEffect, useState } from "react";
import type { AppSnapshot, HydratedArtifact } from "@one/core-client/contract";
import { rationaleLabel } from "@one/core-client/metricDisplay";
import { designOf } from "@one/core-client/design";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Empty,
  EmptyDescription,
  EmptyTitle,
  Separator,
  Skeleton,
} from "@unikit-bridge/ui";
import { Button } from "../primitives/Controls";
import { ArrowLeftIcon, ArrowRightIcon, Pressable, Text, View } from "@unikit-bridge/ui/primitives";
import { A2UIRenderer } from "../renderer/A2UIRenderer";
import { primitiveLabel } from "../renderer/layout";
import type { Engine } from "../useEngine";
import { recipeOf } from "./widgetChat";
import {
  defaultSelectedVersion,
  describeVersionDiff,
  formatVersionDate,
  isHistoricalVersion,
} from "./versionHistoryModel";

export function VersionHistory({
  artifactId,
  snapshot,
  engine,
  isDesktop,
  onBack,
  onEdit,
}: {
  artifactId: string;
  snapshot: AppSnapshot;
  engine: Engine;
  isDesktop: boolean;
  onBack: () => void;
  onEdit: (id: string) => void;
}) {
  const activeItem = snapshot.pinned.find(
    (item) => item.artifact.id === artifactId && item.artifact.status === "active",
  );
  const [versions, setVersions] = useState<HydratedArtifact[]>();
  const [selectedId, setSelectedId] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string>();
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!activeItem) {
      setVersions(undefined);
      setSelectedId(undefined);
      setLoading(false);
      setLoadError(undefined);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(undefined);
    void engine.client
      .versionHistory({ artifactId })
      .then((res) => {
        if (cancelled) return;
        setVersions(res.versions);
        setSelectedId(defaultSelectedVersion(res.versions)?.artifact.id);
      })
      .catch((cause) => {
        if (cancelled) return;
        setLoadError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [engine.client, artifactId, activeItem?.artifact.id, activeItem?.artifact.version, reloadKey]);

  if (!activeItem) {
    return (
      <View className="w-full max-w-2xl self-center gap-4">
        <Empty className="border border-solid border-border bg-card">
          <EmptyTitle>위젯을 찾을 수 없어요</EmptyTitle>
          <EmptyDescription>
            위젯이 이미 업데이트되었거나 보드에서 내려갔습니다. 보드에서 최신 위젯을 열어 주세요.
          </EmptyDescription>
          <Button onPress={onBack}>보드로 돌아가기</Button>
        </Empty>
      </View>
    );
  }

  const list = versions ?? [];
  const current = list[0] ?? activeItem;
  const selected = list.find((item) => item.artifact.id === selectedId) ?? current;
  const historical = isHistoricalVersion(current, selected);
  const diffs = historical ? describeVersionDiff(current, selected) : [];
  const isCanvas = Boolean(designOf(selected));

  async function restore() {
    if (!historical || engine.busy) return;
    const next = await engine.mutate(
      () =>
        engine.client.restoreVersion({
          artifactId: current.artifact.id,
          versionId: selected.artifact.id,
        }),
      `v${selected.artifact.version} 구성을 새 버전으로 복원했습니다.`,
    );
    if (next) {
      onBack();
    }
  }

  return (
    <View className="w-full max-w-2xl self-center gap-5">
      <View className="gap-1.5">
        {isDesktop && (
          <View className="hidden flex-row md:flex">
            <Button size="sm" variant="ghost" onPress={onBack}>
              <ArrowLeftIcon className="size-4 text-foreground" />
              보드로 돌아가기
            </Button>
          </View>
        )}
        <Text
          accessibilityRole="heading"
          className="text-xl font-semibold tracking-tight text-foreground"
        >
          버전 기록
        </Text>
        <Text className="text-sm text-muted-foreground">
          {`${current.artifact.title} · 현재 v${current.artifact.version}`}
        </Text>
      </View>

      {loading && !versions && (
        <View className="gap-3">
          <Skeleton className="h-24 w-full rounded-2xl" />
          <Skeleton className="h-44 w-full rounded-2xl" />
        </View>
      )}

      {loadError && (
        <Alert variant="destructive" className="border-border bg-card">
          <AlertTitle>버전 기록을 불러오지 못했습니다</AlertTitle>
          <AlertDescription>{loadError}</AlertDescription>
          <View className="flex-row flex-wrap gap-2 pt-2">
            <Button
              size="sm"
              variant="outline"
              onPress={() => setReloadKey((k) => k + 1)}
            >
              다시 불러오기
            </Button>
            <Button size="sm" variant="ghost" onPress={onBack}>
              보드로 돌아가기
            </Button>
          </View>
        </Alert>
      )}

      {!loading && !loadError && versions && (
        <>
          <View className="gap-2">
            <Text className="px-1 text-xs font-semibold text-muted-foreground">
              {`저장된 버전 ${list.length}개`}
            </Text>
            <View className="overflow-hidden rounded-2xl border border-border bg-card">
              {list.map((entry, index) => {
                const isCurrent = entry.artifact.id === current.artifact.id;
                const active = entry.artifact.id === selected.artifact.id;
                return (
                  <View key={entry.artifact.id}>
                    {index > 0 && <Separator />}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${entry.artifact.title} v${entry.artifact.version}${isCurrent ? " 현재 버전" : ""}`}
                      aria-pressed={active}
                      onPress={() => setSelectedId(entry.artifact.id)}
                      className={
                        active
                          ? "flex-row items-center justify-between gap-3 bg-muted px-4 py-3.5"
                          : "flex-row items-center justify-between gap-3 px-4 py-3.5"
                      }
                    >
                      <View className="min-w-0 flex-1 gap-1">
                        <View className="flex-row flex-wrap items-center gap-1.5">
                          <Badge variant={active ? "default" : "outline"}>
                            {`v${entry.artifact.version}`}
                          </Badge>
                          {isCurrent && <Badge variant="secondary">현재</Badge>}
                          <Text className="text-sm font-semibold text-foreground">
                            {entry.artifact.title}
                          </Text>
                        </View>
                        <Text className="text-xs text-muted-foreground">
                          {`${formatVersionDate(entry.artifact.createdAt)} · ${primitiveLabel(entry.artifact.view.component)}${entry.artifact.rationale ? ` · ${rationaleLabel(entry.artifact.rationale)}` : ""}`}
                        </Text>
                      </View>
                      {active && (
                        <Text className="text-xs font-semibold text-foreground">선택됨</Text>
                      )}
                    </Pressable>
                  </View>
                );
              })}
            </View>
          </View>

          {list.length === 1 && (
            <Card className="border-border bg-card py-4">
              <CardHeader className="gap-1">
                <CardTitle className="text-base">아직 이전 버전이 없어요</CardTitle>
                <CardDescription>
                  대화로 위젯 디자인이나 기간을 수정하면 이전 버전이 자동으로 보관되어 언제든
                  미리보고 복원할 수 있습니다.
                </CardDescription>
              </CardHeader>
              {recipeOf(current) && (
                <CardContent className="flex-row">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={engine.busy}
                    onPress={() => onEdit(current.artifact.id)}
                  >
                    대화로 수정하기
                  </Button>
                </CardContent>
              )}
            </Card>
          )}

          <View className="gap-3">
            <View className="flex-row flex-wrap items-center justify-between gap-2 px-1">
              <Text className="text-xs font-semibold text-muted-foreground">
                {historical
                  ? `v${selected.artifact.version} 미리보기`
                  : `현재 버전 (v${selected.artifact.version}) 미리보기`}
              </Text>
              <Text className="text-xs text-muted-foreground">
                {formatVersionDate(selected.artifact.createdAt)}
              </Text>
            </View>

            {isCanvas ? (
              <A2UIRenderer item={selected} />
            ) : (
              <Card className="border-border bg-card py-4">
                <CardHeader className="gap-1 pb-2">
                  <CardTitle className="text-base font-semibold">
                    {selected.artifact.title}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <A2UIRenderer item={selected} />
                </CardContent>
              </Card>
            )}

            <Text className="px-1 text-xs text-muted-foreground">
              이전 버전의 디자인과 구성을 선택해도 바로 바뀌지 않으며, 미리보기의 수치는 현재
              저장된 데이터를 기준으로 표시됩니다.
            </Text>
          </View>

          {historical ? (
            <Card className="border-border bg-card py-4">
              <CardHeader className="gap-1">
                <CardTitle className="text-base">
                  {`현재(v${current.artifact.version})와 v${selected.artifact.version}의 차이`}
                </CardTitle>
                <CardDescription>
                  {diffs.length
                    ? "복원하면 아래 구성이 새 버전으로 적용됩니다."
                    : "제목과 차트, 기간, 디자인 구성이 현재 버전과 같습니다."}
                </CardDescription>
              </CardHeader>
              <CardContent className="gap-4">
                {diffs.length > 0 && (
                  <View className="gap-2.5 rounded-xl border border-border bg-muted p-3.5">
                    {diffs.map((diff) => (
                      <View key={diff.label} className="gap-1">
                        <Text className="text-xs font-medium text-muted-foreground">
                          {diff.label}
                        </Text>
                        <View className="flex-row flex-wrap items-center gap-2">
                          <Text className="text-sm text-muted-foreground">
                            {diff.currentValue}
                          </Text>
                          <ArrowRightIcon className="size-3.5 text-muted-foreground" />
                          <Text className="text-sm font-semibold text-foreground">
                            {diff.selectedValue}
                          </Text>
                        </View>
                      </View>
                    ))}
                  </View>
                )}
                <Separator />
                <View className="gap-2.5">
                  <Text className="text-xs text-muted-foreground">
                    {`기존 기록과 보드 위치는 그대로 유지되며, v${selected.artifact.version} 내용으로 새 활성 버전(v${current.artifact.version + 1})을 만듭니다.`}
                  </Text>
                  <View className="flex-row flex-wrap items-center gap-2">
                    <Button disabled={engine.busy} onPress={() => void restore()}>
                      {`v${selected.artifact.version} 버전으로 복원`}
                    </Button>
                    <Button variant="outline" disabled={engine.busy} onPress={onBack}>
                      닫기
                    </Button>
                  </View>
                </View>
              </CardContent>
            </Card>
          ) : (
            list.length > 1 && (
              <Card className="border-border bg-card py-4">
                <CardContent className="flex-row flex-wrap items-center justify-between gap-2">
                  <Text className="text-sm text-muted-foreground">
                    현재 보드에 적용 중인 버전입니다. 위 목록에서 이전 버전을 선택해 비교하고 복원할
                    수 있어요.
                  </Text>
                </CardContent>
              </Card>
            )
          )}
        </>
      )}
    </View>
  );
}
