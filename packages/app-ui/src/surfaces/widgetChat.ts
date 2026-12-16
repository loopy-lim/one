import type { HydratedArtifact, MetricCatalogItem } from "@one/core-client/contract";
import { designOf, signatureDesign } from "@one/core-client/design";
import { parseCompilerArtifact, widgetPrompt } from "@one/core-client/compiler";

import { widgetLayout, type LayoutBlock, type WidgetLayout } from "@one/core-client/homeWidget";

const charts: Record<string, string> = {
  MetricStatCard: "stat",
  ActivityHeatmap: "calendar",
  ProgressRing: "ring",
  TrendAgainstBaseline: "trend",
  CorrelationScatter: "scatter",
};

export function recipeOf(item: HydratedArtifact) {
  const { artifact, hydratedQueries } = item;
  const [first, second] = artifact.queries;
  const chart = charts[artifact.view.component];
  if (
    !first ||
    !chart ||
    artifact.alerts.length ||
    artifact.view.children.length ||
    artifact.queries.some((q) => q.groupBy || q.dimensionFilter) ||
    artifact.queries.length !== (chart === "scatter" ? 2 : 1)
  )
    return;
  return {
    title: first.metricKey.startsWith("usage.")
      ? artifact.title.replace(/^(샘플|직접 입력|OpenRouter) · /, "")
      : artifact.title,
    metric: first.metricKey,
    aggregation: first.aggregation,
    days: first.rangeDays,
    chart,
    goal: chart === "ring" ? (hydratedQueries[first.id]?.targetValue ?? undefined) : undefined,
    compare: second?.metricKey,
    layout: widgetLayout(item),
    canvas: designOf(item),
  };
}

export interface Turn {
  request: string;
  answer: string;
}

export function chatPrompt(
  sources: MetricCatalogItem[],
  item: HydratedArtifact | undefined,
  turns: Turn[],
  request: string,
) {
  return widgetPrompt(
    sources,
    [
      '앞선 요청에 이어 위젯 하나를 수정하세요. 명확하지 않으면 레시피 대신 {"question":"확인 질문"} 하나만 답하세요.',
      "명시하지 않은 설정은 유지하세요. AI 잔여율 링의 goal은 100입니다.",
      "당신이 디자이너입니다. 사용자가 일일이 지시하지 않아도 색상, 구도, 시선 흐름을 직접 결정하세요. stat, ring, calendar 레시피에는 layout 대신 canvas를 추가하세요. trend, scatter는 canvas 없이 반환하세요.",
      'canvas 형식: {"background":"#10202A","layers":[{"kind":"value","x":20,"y":36,"w":165,"h":72,"color":"#FFFFFF","bold":true}]}. 좌상단을 원점으로 하는 360×200 캔버스. 각 레이어를 순서대로 자유롭게 겹쳐 그립니다. x,y,w,h는 영역 안의 실수, color는 #RRGGBB. 글자 크기는 h에 맞춰 자동 조정됩니다.',
      "kind: value(숫자), unit(단위), delta(증감률), date(기록일), line(선), bars(막대), ring(목표 또는 %), rect(도형, radius 가능), text(문구를 text 필드에). 수치를 지어내지 말고 동적 요소를 사용하세요. 충분한 대비와 여백, 큰 핵심 숫자와 단위를 확보하세요. 기술적 배치 설명은 사용자에게 요구하지 마세요.",
      `최근 대화: ${JSON.stringify(turns.slice(-6))}`,
      `현재 위젯: ${JSON.stringify(item ? recipeOf(item) : null)}`,
      `이번 요청: ${request}`,
    ].join("\n"),
  );
}

export function parseReply(reply: string) {
  if (reply.length > 65536) throw new Error("응답이 너무 깁니다. 위젯 설정 하나만 보내 주세요.");
  const recipeJson = parseCompilerArtifact(reply);
  const { question } = JSON.parse(recipeJson);
  if (typeof question === "string" && question.trim()) return { question: question.slice(0, 500) };
  return { recipeJson };
}

export function parseArrangement(request: string): WidgetLayout | undefined {
  const explicit = /^배치\s*[:：]/.test(request);
  if (!explicit && !/왼쪽|오른쪽|위에|아래에|가로로|세로로/.test(request)) return;
  const rows = request.replace(/^배치\s*[:：]/, "").split(/\/|\n|아래에?는?|밑에/);
  const layout = rows
    .map((row) => {
      const blocks: LayoutBlock[] = [];
      for (const match of row.matchAll(
        /“([^”]+)”|"([^"]+)"|(숫자|수치|값|차트|그래프|링|달력|증감|변화율|날짜)\s*(?:[x×*]\s*([1-3])|(?:를|을)?\s*(크게|넓게))?/g,
      )) {
        const [, quoted, plain, name, weight, large] = match;
        const text = quoted ?? plain;
        const kind = text
          ? "text"
          : name === "날짜"
            ? "date"
            : /증감|변화율/.test(name!)
              ? "delta"
              : /숫자|수치|값/.test(name!)
                ? "value"
                : "chart";
        blocks.push({ kind, weight: large ? 2 : Number(weight ?? 1), text });
      }
      if (/오른쪽.*왼쪽/.test(row)) blocks.reverse();
      return blocks;
    })
    .filter((row) => row.length);
  if (!layout.length) return;
  return /세로로/.test(request) ? layout.flat().map((block) => [block]) : layout;
}

export function localReply(
  sources: MetricCatalogItem[],
  item: HydratedArtifact | undefined,
  request: string,
  previous?: Turn,
  goals?: Record<string, number>,
) {
  if (
    previous?.answer.startsWith("목표를 얼마로") &&
    /^(?:목표\s*)?\d+\s*(?:건|개)?$/.test(request)
  ) {
    request = `${previous.request} 목표 ${request.match(/\d+/)?.[0]}`;
  }
  const current = item && recipeOf(item);
  const metric =
    current?.metric ??
    sources.find((s) => s.connected && request.includes(s.displayName))?.key ??
    (/쿼[터타]|잔여|한도/.test(request)
      ? "usage.ai.quota.remaining"
      : /비용|사용량|요금/.test(request)
        ? "usage.api.cost.daily"
        : /커밋/.test(request)
          ? "github.commits.daily"
          : /PR|풀리퀘|병합/i.test(request)
            ? "github.prs.merged"
            : /걸음|만보/.test(request)
              ? "health.steps.daily"
              : /수면|잠/.test(request)
                ? "health.sleep.duration"
                : undefined);
  const source = sources.find((s) => s.connected && s.key === metric);
  if (!source)
    return {
      question: metric
        ? "이 지표의 소스를 먼저 연결해 주세요."
        : "어떤 기록을 볼까요? 예: API 비용, AI 잔여 한도, 커밋, 걸음 수",
    };
  const quota = metric === "usage.ai.quota.remaining";
  const steps = metric === "health.steps.daily";
  const period = request.match(/(\d+)\s*일/);
  const goal = request.match(/목표(?:를|는)?\s*(\d+)|(\d+)\s*(?:건|개|보)?\s*목표/);
  const explicit = /^배치\s*[:：]/.test(request);
  let layout = parseArrangement(request);
  if (explicit && !layout)
    return { question: "배치할 요소를 알려 주세요. 예: 배치: 숫자, 차트×2 / 날짜, 증감" };
  const resize = request.match(
    /(숫자|그래프|차트|증감|날짜)(?:를|을)?\s*(?:더\s*)?(크게|넓게|작게|좁게)/,
  );
  if (!layout && resize && current) {
    const selected =
      resize[1] === "숫자"
        ? "value"
        : resize[1] === "증감"
          ? "delta"
          : resize[1] === "날짜"
            ? "date"
            : "chart";
    const change = /크게|넓게/.test(resize[2]!) ? 1 : -1;
    const base: WidgetLayout = current.layout ?? [
      [
        { kind: "value", weight: 1 },
        { kind: "chart", weight: 1 },
      ],
    ];
    layout = base.map((row) =>
      row.map((b) =>
        b.kind === selected ? { ...b, weight: Math.min(3, Math.max(1, b.weight + change)) } : b,
      ),
    );
  }
  const reset = /기본 배치/.test(request);
  const chart = explicit
    ? undefined
    : /달력|히트맵/.test(request)
      ? "calendar"
      : !layout && /숫자|요약|카드/.test(request)
        ? "stat"
        : /추이|추세/.test(request)
          ? "trend"
          : /링|원형/.test(request) || goal
            ? "ring"
            : undefined;
  const title = request.match(
    /제목(?:을|은)?\s*['“"]?(.+?)['”"]?(?:으?로\s*(?:바꿔|해)(?:\s*줘)?)?$/,
  )?.[1];
  const restyle =
    /디자인|꾸며|스타일|밝게|밝은|어둡게|어두운|라이트|다크|예쁘게|미니멀|테마|프리셋/.test(
      request,
    );
  if (
    current &&
    !layout &&
    !reset &&
    !restyle &&
    !chart &&
    !period &&
    !title &&
    !/일주일|오늘/.test(request)
  )
    return {
      question:
        "기기 프리셋에서는 기간(예: 30일), 제목, 차트 종류(숫자·링·달력·추세)와 밝기 테마를 바꿀 수 있어요. 더 자유로운 디자인은 AI를 연결해 주세요.",
    };
  const kind =
    chart ??
    (layout && current?.chart === "trend" ? "stat" : current?.chart) ??
    (quota ? "ring" : "stat");
  const savedGoal = metric ? goals?.[metric] : undefined;
  const target = quota
    ? 100
    : goal
      ? Number(goal[1] ?? goal[2])
      : (current?.goal ?? savedGoal ?? (steps ? 8000 : undefined));
  if (kind === "ring" && !target)
    return { question: "목표를 얼마로 할까요? 예: 목표 30으로 링을 만들어줘" };
  const days = period
    ? Number(period[1])
    : /오늘/.test(request)
      ? 1
      : /일주일/.test(request)
        ? 7
        : (current?.days ?? 7);
  return {
    recipeJson: JSON.stringify({
      title: title ?? current?.title ?? source.displayName,
      metric,
      aggregation: current?.aggregation ?? source.defaultAggregation,
      days: kind === "trend" && !period ? Math.max(14, days) : days,
      chart: kind,
      goal: kind === "ring" ? target : undefined,
      compare: kind === "scatter" ? current?.compare : undefined,
      canvas:
        reset || layout || !["stat", "ring"].includes(kind)
          ? undefined
          : restyle || !current
            ? signatureDesign(kind === "ring", /밝게|밝은|라이트|화이트/.test(request))
            : chart && chart !== current.chart
              ? undefined
              : current.canvas,
      layout:
        restyle || reset || kind === "trend" || kind === "scatter"
          ? undefined
          : (layout ?? current?.layout),
    }),
  };
}
