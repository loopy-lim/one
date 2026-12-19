import type { HydratedArtifact, MetricCatalogItem } from "@one/core-client/contract";
import { parsePlan, type ApiProposal } from "@one/core-client/api";
import { designOf, signatureDesign, themedDesign, type WidgetThemeId } from "@one/core-client/design";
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
      "새 위젯에 필요한 지표가 없으면 먼저 어떤 서비스, 계정이나 공개 데이터가 필요한지 대화로 확인하세요. 정확한 주소와 응답 형식을 모르면 공개 문서 URL 또는 비밀값을 뺀 예시를 요청하세요. 엔드포인트를 추측하지 마세요. API 키, 토큰, 비밀번호를 대화로 요구하거나 응답에 포함하지 마세요. 인증은 앱이 별도 요청합니다.",
      '새 HTTPS GET 연결이 필요하면 다음 두 필드를 함께 반환하세요. 예시: {"connection":{"name":"활성 사용자","baseUrl":"https://api.example.com/v1","path":"/stats?period=day","auth":"bearer","field":"data.active","unit":"명","intervalMinutes":120},"recipe":{"title":"활성 사용자","metric":"$api","aggregation":"latest","days":7,"chart":"stat"}}',
      "connection: baseUrl은 HTTPS 공개 API 기본 주소, path는 /로 시작하는 읽기 경로와 비밀이 아닌 쿼리만, auth는 none/bearer/x-api-key. field는 숫자의 점 경로(예: data.0.total 또는 data.*.amount). 배열 집계 reduce는 sum/avg/min/max, 선택적 scale 곱한 후 offset 더하기. headers는 버전 헤더(*-version)만 가능. intervalMinutes는 수동 0 또는 120/360/1440. 코드·키·쿠키·본문 불가. 기존 위젯 수정 시에는 connection 없이 기존 metric을 유지하세요.",
      'OAuth는 공식 문서에서 공개 클라이언트용 Authorization Code + PKCE(S256)를 지원하면 브라우저 로그인을 우선 제안하세요. auth:"oauth", oauth:{"authorizationOrigin":"https://accounts.example.org","authorizationPath":"/oauth/authorize","tokenOrigin":"https://tokens.example.org","tokenPath":"/oauth/token","scope":"metrics.read"}. authorizationOrigin 생략 시 데이터 API, tokenOrigin 생략 시 권한 요청 호스트를 씁니다. 콜백 주소·state·PKCE·client_id는 앱에서 처리합니다. 응답에 포함하지 마세요. client_secret이나 로그인 코드도 요구하지 마세요. 브라우저와 기기 인증 필드는 섞지 마세요.',
      '공식 OAuth 발급자(issuer)만 알 때는 auth:"oauth", oauth:{"issuer":"https://accounts.example.org","scope":"metrics.read"}로 브라우저 로그인 정보 탐색을 요청하세요. One이 사전 등록 정보를 찾거나 공식 메타데이터로 공개 앱 등록을 시도합니다. 사용자에게 client_id 발급이나 입력을 요구하지 마세요. 등록 주소·앱 ID·비밀 키는 제안에 넣지 마세요.',
      '기기 인증이 필요하면 공식 OAuth 2.0 기기 인증(RFC 8628) 지원 여부를 먼저 확인하세요. 데이터 API와 인증 호스트가 달라도 됩니다. auth:"oauth", oauth:{"deviceOrigin":"https://auth.example.org","devicePath":"/oauth/device/code","tokenOrigin":"https://tokens.example.org","tokenPath":"/oauth/token","verificationOrigin":"https://login.example.org","scope":"metrics.read"}. Origin은 경로를 뺀 공개 HTTPS 주소입니다. deviceOrigin 생략 시 API 호스트, tokenOrigin과 verificationOrigin 생략 시 deviceOrigin을 씁니다. 공식 문서로 확인한 주소와 최소 읽기 권한만 사용하고, 모르면 추측하지 말고 물어보세요. 앱 등록은 One이 처리합니다. 접근 키나 인증 코드는 묻지 마세요.',
      '페이지 순회는 connection에 pagination:{"param":"cursor","next":"meta.next_cursor","maxPages":5}를 추가하세요. next는 다음 커서 값의 경로이며 마지막은 null 또는 생략. 번호 방식은 start:0 또는 1을 추가하고 next는 has_more 불리언 경로입니다. maxPages 2~10, param은 path에 중복 금지, reduce는 single 불가. 한도를 넘으면 실패합니다.',
      '2~4개 API 조합은 첫 connection에 combine:[{"op":"divide","source":{"name":"한도","baseUrl":"https://api.example.org","path":"/limit","field":"limit","auth":"none"}}] 추가. add/subtract/multiply/divide를 순서대로 왼쪽부터 적용합니다. 각 source는 독립적인 connection이며 combine과 주기는 금지합니다. scale,offset은 각 입력에 먼저 적용합니다. 첫 name,unit이 최종 결과 이름과 단위입니다.',
      "당신이 디자이너입니다. 사용자가 일일이 지시하지 않아도 색상, 구도, 시선 흐름을 직접 결정하세요. 매번 똑같은 좌우 2분할 박스만 반복하지 말고, 지표 성격에 맞게 다양한 구도(상단 상태바+하단 풀폭 스파크라인 티커, 3분할 벤토 그리드, 좌측 대형 원형 다이얼+우측 수치, 상단 흑백 헤더 밴드 스위스 포스터, 하단 풀폭 막대 호라이즌, 좌측 포인트 바 하드웨어 베젤 등)를 창의적으로 설계하세요. stat, ring, calendar 레시피에는 layout 대신 canvas를 추가하세요. trend, scatter는 canvas 없이 반환하세요.",
      'canvas 형식: {"background":"#10202A","layers":[{"kind":"value","x":20,"y":36,"w":165,"h":72,"color":"#FFFFFF","bold":true}]}. 좌상단을 원점으로 하는 360×200 캔버스. 각 레이어를 순서대로 자유롭게 겹쳐 그립니다. x,y,w,h는 영역 안의 실수, color는 #RRGGBB. 글자 크기는 h에 맞춰 자동 조정됩니다.',
      "kind: value(숫자), unit(단위), delta(증감률), date(기록일), line(선), bars(막대), ring(목표 또는 %), rect(도형, radius 가능), text(문구를 text 필드에). 수치를 지어내지 말고 동적 요소를 사용하세요. 충분한 대비와 여백, 큰 핵심 숫자와 단위를 확보하세요. 기술적 배치 설명은 사용자에게 요구하지 마세요.",
      `최근 대화: ${JSON.stringify(turns.slice(-6))}`,
      `현재 위젯: ${JSON.stringify(item ? recipeOf(item) : null)}`,
      `이번 요청: ${request}`,
    ].join("\n"),
  );
}

export function parseReply(reply: string): {
  question?: string;
  recipeJson?: string;
  proposal?: ApiProposal;
} {
  if (reply.length > 65536) throw new Error("응답이 너무 깁니다. 위젯 설정 하나만 보내 주세요.");
  const recipeJson = parseCompilerArtifact(reply);
  const { question, connection, recipe } = JSON.parse(recipeJson);
  if (connection !== undefined) {
    if (!recipe || typeof recipe !== "object" || Array.isArray(recipe) || question)
      throw new Error("연결 정보와 위젯 디자인을 함께 요청하세요.");
    return { proposal: { plan: parsePlan(connection), recipeJson: JSON.stringify(recipe) } };
  }
  if (typeof question === "string" && question.trim()) {
    if (/api[ _-]?(key|키)|토큰|비밀(키|번호)|password|secret|access[_ -]?token/i.test(question))
      return {
        question:
          "인증 값은 대화에 쓰지 마세요. 서비스 이름이나 공개 API 문서를 알려주시면 보안 입력창으로 연결할 수 있어요.",
      };
    return { question: question.slice(0, 500) };
  }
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

function detectThemePrompt(request: string): WidgetThemeId | undefined {
  if (/페이퍼|에디토리얼|종이|화이트|코발트|파랑|파란|블루/.test(request)) return "paper";
  if (/티커|터미널|미드나잇|밤|네이비|딥블루/.test(request)) return "midnight";
  if (/벤토|포레스트|초록|녹색|민트|그린|숲/.test(request)) return "forest";
  if (/호라이즌|선셋|코랄|주황|오렌지|따뜻|빨강/.test(request)) return "sunset";
  if (/다이얼|게이지|바이올렛|보라|퍼플|라벤더/.test(request)) return "violet";
  if (/하드웨어|브라운|인스트루먼트|앰버|골드|황금|노랑|노란|에스프레소/.test(request)) return "amber";
  if (/포스터|스위스|모노|흑백|무채색|그레이|차콜/.test(request)) return "mono";
  return undefined;
}

const DEFAULT_DAILY_GOALS: Record<string, number> = {
  "daily.water.liters": 2,
  "daily.reading.minutes": 30,
  "daily.focus.minutes": 90,
  "daily.coffee.cups": 2,
  "daily.habit.done": 1,
};

export function localReply(
  sources: MetricCatalogItem[],
  item: HydratedArtifact | undefined,
  request: string,
  previous?: Turn,
  goals?: Record<string, number>,
) {
  if (
    previous?.answer.startsWith("목표를 얼마로") &&
    /^(?:목표\s*)?\d+(?:\.\d+)?\s*(?:건|개|L|분|잔|보|시간)?$/i.test(request)
  ) {
    request = `${previous.request} 목표 ${request.match(/\d+(?:\.\d+)?/)?.[0]}`;
  }
  const current = item && recipeOf(item);
  const metric =
    current?.metric ??
    sources.find((s) => s.connected && request.includes(s.displayName))?.key ??
    (/물|수분/.test(request)
      ? "daily.water.liters"
      : /독서|책/.test(request)
        ? "daily.reading.minutes"
        : /집중|공부|타이머/.test(request)
          ? "daily.focus.minutes"
          : /커피|카페인/.test(request)
            ? "daily.coffee.cups"
            : /습관|루틴|체크/.test(request)
              ? "daily.habit.done"
              : /쿼[터타]|잔여|한도/.test(request)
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
        : "어떤 기록을 볼까요? 예: 물 마시기, 독서, 집중 시간, API 비용, 커밋, 걸음 수",
    };
  const quota = metric === "usage.ai.quota.remaining";
  const steps = metric === "health.steps.daily";
  const period = request.match(/(\d+)\s*일/);
  const goal = request.match(/목표(?:를|는)?\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:건|개|보|L|분|잔|시간)?\s*목표/i);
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
  const namedTheme = detectThemePrompt(request);
  const restyle =
    Boolean(namedTheme) ||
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
        "기기 프리셋에서는 기간(예: 30일), 제목, 차트 종류(숫자·링·달력·추세)와 색상 테마를 바꿀 수 있어요. 더 자유로운 디자인은 AI를 연결해 주세요.",
    };
  const kind =
    chart ??
    (layout && current?.chart === "trend" ? "stat" : current?.chart) ??
    (quota ? "ring" : "stat");
  const savedGoal = metric ? goals?.[metric] : undefined;
  const defaultGoal = metric ? DEFAULT_DAILY_GOALS[metric] : undefined;
  const target = quota
    ? 100
    : goal
      ? Number(goal[1] ?? goal[2])
      : (current?.goal ?? savedGoal ?? (steps ? 8000 : defaultGoal));
  if (kind === "ring" && !target)
    return { question: "목표를 얼마로 할까요? 예: 목표 30으로 링을 만들어줘" };
  const days = period
    ? Number(period[1])
    : /오늘/.test(request)
      ? 1
      : /일주일/.test(request)
        ? 7
        : (current?.days ?? 7);
  const styledCanvas = namedTheme
    ? themedDesign(namedTheme, kind === "ring")
    : signatureDesign(kind === "ring", /밝게|밝은|라이트|화이트/.test(request));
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
            ? styledCanvas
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
