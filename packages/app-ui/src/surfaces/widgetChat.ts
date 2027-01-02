import type { HydratedArtifact, MetricCatalogItem } from "@one/core-client/contract";
import { activityOf, conditionOf, type Condition } from "@one/core-client/activity";
import { recordRequest } from "./activityChat";
import { chatSelection, selectionReply, wantsSeparateWidgets, widgetSet } from "./chatSelection";
import { dailyMetricByKey } from "@one/core-client/daily";
import { parsePlan, type ApiProposal } from "@one/core-client/api";
import {
  designOf,
  signatureDesign,
  themedDesign,
  type WidgetThemeId,
} from "@one/core-client/design";
import { parseCompilerArtifact, widgetPrompt } from "@one/core-client/compiler";
import { CANVAS_ICON_NAMES } from "@one/core-client/designIcons";

import {
  metricGrid,
  widgetLayout,
  type LayoutBlock,
  type WidgetLayout,
} from "@one/core-client/homeWidget";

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
  const grid = metricGrid(item);
  const chart = grid ? "stats" : charts[artifact.view.component];
  if (
    !first ||
    !chart ||
    artifact.alerts.length ||
    (!grid && artifact.view.children.length) ||
    artifact.queries.some((q) => q.groupBy || q.dimensionFilter) ||
    (!grid && artifact.queries.length !== (chart === "scatter" ? 2 : 1))
  )
    return;
  return {
    title: artifact.queries.some((q) => q.metricKey.startsWith("usage."))
      ? artifact.title.replace(/^(샘플|직접 입력|OpenRouter) · /, "")
      : artifact.title,
    metric: first.metricKey,
    activity: activityOf(item),
    condition: conditionOf(item),
    aggregation: first.aggregation,
    days: first.rangeDays,
    chart,
    goal: chart === "ring" ? (hydratedQueries[first.id]?.targetValue ?? undefined) : undefined,
    compare: grid ? undefined : second?.metricKey,
    extraMetrics: grid ? artifact.queries.slice(1).map((q) => q.metricKey) : undefined,
    layout: widgetLayout(item),
    canvas: designOf(item),
  };
}

export interface Turn {
  request: string;
  answer: string;
  source?: string | symbol;
}

export function chatPrompt(
  sources: MetricCatalogItem[],
  item: HydratedArtifact | undefined,
  turns: Turn[],
  request: string,
  mode: "chat" | "api" = "chat",
) {
  return widgetPrompt(
    sources,
    [
      mode === "api"
        ? '새 API 연결을 찾으세요. 사용자가 원하는 데이터를 조회할 수 있는 공개 HTTPS API의 connection과 recipe를 반환하거나, 주소를 모르면 {"findApi":"영문 검색어"} 하나만, 정보가 부족하면 {"question":"질문"} 하나만 답하세요. 기존 기록 위젯으로 답하지 마세요. authentication은 앱이 별도로 처리하니 키를 묻지 마세요.'
        : '앞선 요청에 이어 위젯 하나를 수정하세요. 명확하지 않으면 레시피 대신 {"question":"확인 질문"} 하나만 답하세요.',
      "명시하지 않은 설정은 유지하세요. AI 잔여율 링의 goal은 100입니다.",
      '기존 지표 목록은 제한이 아닙니다. 사용자가 직접 측정하거나 누르는 임의의 기록은 별도 연결 없이 새 지표를 만드세요. 예: {"metric":"$new","title":"연습","activity":{"name":"연습","unit":"분","actions":[{"label":"한 세트","op":"add","value":12},{"label":"직접 입력","op":"input"}]},"aggregation":"latest","days":7,"chart":"ring","goal":60}. 이름·단위·버튼명·수치는 요청에 맞춰 만드세요. actions 1~6개: add(양수 또는 음수 더하기), set(오늘 합계 지정), input(사용자 수치 입력). 최근 N시간 합계라면 activity.hours 정수 1~168, add/input만, 입력값은 개별 사건입니다. 수정 시 원본 metric과 activity.name, unit은 보존하세요. 코드 실행은 불가합니다.',
      '조건부 표시 또는 앱 내 알림에는 최상위 condition:{"op":"gte","value":10,"color":"#2563EB","notify":true}를 넣으세요. 첫 지표 집계값에 대한 gte,lte,gt,lt,eq만 지원합니다. color는 #RRGGBB 강조점, notify는 조건이 충족될 때 앱 안에서만 알림. 사용자 요청 없이 알림을 켜지 마세요. 목록과 완료 상태는 latest를 사용하세요.',
      'activity.kind는 number(기본), list(할 일 목록), text(메모), date(날짜), status(오늘 완료), timer(분 단위 타이머). list/text/date에는 {"label":"추가","op":"append"} 하나, status에는 finish와 clear, timer에는 start와 stop 액션을 넣으세요. 이 동작에는 value를 넣지 마세요. 목록의 완료·편집·삭제, 기록 취소는 앱이 제공합니다. 버튼 위치는 activity.position top/bottom. 앱 내 알림 임계값은 activity.notifyAt 양수. 시간 합계는 stat 또는 ring, sum 또는 latest. 새 기록 metric은 항상 $new입니다. 기존 기록과 공유는 사용자가 앱에서 직접 선택합니다. 지원하지 않는 외부 쓰기나 전송은 제안하지 마세요.',
      "자동 조회 요청을 수동 기록으로 바꾸거나 없는 값을 만들지 마세요. 외부 데이터는 기존 연결을 사용하거나 검증 가능한 API 연결을 제안하고, 모호하면 서비스 또는 측정 방법 하나만 물어보세요.",
      '필요한 외부 지표가 없고 주소나 응답 구조를 모르면 사용자에게 URL을 요구하거나 주소를 추측하지 마세요. 대신 {"findApi":"spotify profile"}처럼 공개 서비스 영문 이름과 짧은 검색어만 반환하세요. One이 공개 API 목록에서 주소를 찾습니다. 개인 식별자, URL, 계정명이나 키는 검색어에 넣지 마세요. 서비스가 모호하면 어느 서비스인지 물어보세요. 인증은 앱에서 별도로 처리합니다.',
      '새 HTTPS GET 연결이 필요하면 다음 두 필드를 함께 반환하세요. 예시: {"connection":{"name":"활성 사용자","baseUrl":"https://api.example.com/v1","path":"/stats?period=day","auth":"bearer","field":"data.active","unit":"명","intervalMinutes":120},"recipe":{"title":"활성 사용자","metric":"$api","aggregation":"latest","days":7,"chart":"stat"}}',
      "connection: baseUrl은 HTTPS 공개 API 기본 주소, path는 /로 시작하는 읽기 경로와 비밀이 아닌 쿼리만, auth는 none/bearer/x-api-key. field는 숫자의 점 경로(예: data.0.total 또는 data.*.amount). 배열 집계 reduce는 sum/avg/min/max, 선택적 scale 곱한 후 offset 더하기. headers는 버전 헤더(*-version)만 가능. intervalMinutes는 수동 0 또는 120/360/1440. 코드·키·쿠키·본문 불가. 기존 위젯 수정 시에는 connection 없이 기존 metric을 유지하세요.",
      'OAuth는 공식 문서에서 공개 클라이언트용 Authorization Code + PKCE(S256)를 지원하면 브라우저 로그인을 우선 제안하세요. auth:"oauth", oauth:{"authorizationOrigin":"https://accounts.example.org","authorizationPath":"/oauth/authorize","tokenOrigin":"https://tokens.example.org","tokenPath":"/oauth/token","scope":"metrics.read"}. authorizationOrigin 생략 시 데이터 API, tokenOrigin 생략 시 권한 요청 호스트를 씁니다. 콜백 주소·state·PKCE·client_id는 앱에서 처리합니다. 응답에 포함하지 마세요. client_secret이나 로그인 코드도 요구하지 마세요. 브라우저와 기기 인증 필드는 섞지 마세요.',
      '공식 OAuth 발급자(issuer)만 알 때는 auth:"oauth", oauth:{"issuer":"https://accounts.example.org","scope":"metrics.read"}로 브라우저 로그인 정보 탐색을 요청하세요. One이 사전 등록 정보를 찾거나 공식 메타데이터로 공개 앱 등록을 시도합니다. 사용자에게 client_id 발급이나 입력을 요구하지 마세요. 등록 주소·앱 ID·비밀 키는 제안에 넣지 마세요.',
      '기기 인증이 필요하면 공식 OAuth 2.0 기기 인증(RFC 8628) 지원 여부를 먼저 확인하세요. 데이터 API와 인증 호스트가 달라도 됩니다. auth:"oauth", oauth:{"deviceOrigin":"https://auth.example.org","devicePath":"/oauth/device/code","tokenOrigin":"https://tokens.example.org","tokenPath":"/oauth/token","verificationOrigin":"https://login.example.org","scope":"metrics.read"}. Origin은 경로를 뺀 공개 HTTPS 주소입니다. deviceOrigin 생략 시 API 호스트, tokenOrigin과 verificationOrigin 생략 시 deviceOrigin을 씁니다. 공식 문서로 확인한 주소와 최소 읽기 권한만 사용하고, 모르면 추측하지 말고 물어보세요. 앱 등록은 One이 처리합니다. 접근 키나 인증 코드는 묻지 마세요.',
      '페이지 순회는 connection에 pagination:{"param":"cursor","next":"meta.next_cursor","maxPages":5}를 추가하세요. next는 다음 커서 값의 경로이며 마지막은 null 또는 생략. 번호 방식은 start:0 또는 1을 추가하고 next는 has_more 불리언 경로입니다. maxPages 2~10, param은 path에 중복 금지, reduce는 single 불가. 한도를 넘으면 실패합니다.',
      '2~4개 API 조합은 첫 connection에 combine:[{"op":"divide","source":{"name":"한도","baseUrl":"https://api.example.org","path":"/limit","field":"limit","auth":"none"}}] 추가. add/subtract/multiply/divide를 순서대로 왼쪽부터 적용합니다. 각 source는 독립적인 connection이며 combine과 주기는 금지합니다. scale,offset은 각 입력에 먼저 적용합니다. 첫 name,unit이 최종 결과 이름과 단위입니다.',
      "당신이 디자이너입니다. 사용자가 일일이 지시하지 않아도 색상, 구도, 시선 흐름을 직접 결정하세요. 매번 똑같은 좌우 2분할 박스만 반복하지 말고, 지표 성격에 맞게 다양한 구도(상단 상태바+하단 풀폭 스파크라인 티커, 3분할 벤토 그리드, 좌측 대형 원형 다이얼+우측 수치, 상단 흑백 헤더 밴드 스위스 포스터, 하단 풀폭 막대 호라이즌, 좌측 포인트 바 하드웨어 베젤 등)를 창의적으로 설계하세요. stat, ring, calendar 레시피에는 layout 대신 canvas를 추가하세요. trend, scatter는 canvas 없이 반환하세요.",
      'canvas 형식: {"background":"#10202A","layers":[{"kind":"value","x":20,"y":36,"w":165,"h":72,"color":"#FFFFFF","bold":true}]}. 좌상단을 원점으로 하는 360×200 캔버스. 각 레이어를 순서대로 자유롭게 겹쳐 그립니다. x,y,w,h는 영역 안의 실수, color는 #RRGGBB. 글자 크기는 h에 맞춰 자동 조정됩니다.',
      "kind: value(숫자), unit(단위), delta(증감률), date(기록일), line(선), bars(막대), ring(목표 또는 %), rect(도형, radius 가능), text(문구를 text 필드에), image(아이콘을 icon 필드에). text 필드는 kind=text에만, icon 필드는 kind=image에만 사용하세요. x+w≤360, y+h≤200을 지키세요. 수치를 지어내지 말고 동적 요소를 사용하세요. 충분한 대비와 여백, 큰 핵심 숫자와 단위를 확보하세요. 기술적 배치 설명은 사용자에게 요구하지 마세요.",
      `image 아이콘 이름: ${CANVAS_ICON_NAMES.join(", ")}.`,
      "지표나 주제에 어울리는 아이콘을 사용자가 따로 요청하지 않아도 1~2개 골라 image 레이어로 배치하세요. w,h는 18~48 범위로 두고 숫자·단위·차트와 겹치지 않게 여백을 남기세요. image 레이어의 color는 아이콘 선 색입니다. 장식 때문에 핵심 수치의 가독성을 해치지 마세요.",
      `최근 대화: ${JSON.stringify(turns.slice(-6))}`,
      `현재 위젯: ${JSON.stringify(item ? recipeOf(item) : null)}`,
      `이번 요청: ${request}`,
    ].join("\n"),
  );
}

export function apiDiscoveryPrompt(sources: MetricCatalogItem[], request: string) {
  return chatPrompt(sources, undefined, [], request, "api");
}

export function parseReply(reply: string): {
  findApi?: string;
  question?: string;
  recipeJson?: string;
  proposal?: ApiProposal;
} {
  if (reply.length > 65536) throw new Error("응답이 너무 깁니다. 위젯 설정 하나만 보내 주세요.");
  const recipeJson = parseCompilerArtifact(reply);
  const parsed = JSON.parse(recipeJson);
  const { question, connection, recipe, findApi } = parsed;
  if (findApi !== undefined) {
    if (Object.keys(parsed).length !== 1 || typeof findApi !== "string" || !/^[a-zA-Z][a-zA-Z0-9 .-]{1,79}$/.test(findApi))
      throw new Error("API 검색어를 확인하세요.");
    return { findApi: findApi.trim() };
  }
  if (
    Object.keys(parsed).length === 1 &&
    recipe &&
    typeof recipe === "object" &&
    !Array.isArray(recipe)
  ) {
    return { recipeJson: JSON.stringify(recipe) };
  }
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
  if (/하드웨어|브라운|인스트루먼트|앰버|골드|황금|노랑|노란|에스프레소/.test(request))
    return "amber";
  if (/포스터|스위스|모노|흑백|무채색|그레이|차콜/.test(request)) return "mono";
  return undefined;
}

function spokenGoal(metric: string, text: string) {
  const input = text.replace(/(\d),(?=\d{3}(?:\D|$))/g, "$1");
  if (metric === "health.steps.daily") {
    const steps = input.match(
      /(\d+(?:\.\d+)?)?\s*(만|천)\s*(?:보(?!여)|걸음)|(\d+)\s*(?:보(?!여)|걸음)/,
    );
    if (steps)
      return steps[3]
        ? Number(steps[3])
        : Number(steps[1] ?? 1) * (steps[2] === "천" ? 1000 : 10000);
  }
  if (metric === "daily.water.liters") {
    const water = input.match(/(\d+(?:\.\d+)?)\s*(밀리리터|ml|리터|l)/i);
    if (water) return Number(water[1]) / (/밀리|ml/i.test(water[2]!) ? 1000 : 1);
  }
  if (metric === "daily.reading.minutes" || metric === "daily.focus.minutes") {
    const time = input.match(/(\d+(?:\.\d+)?)\s*(시간|분)/);
    if (time) return Number(time[1]) * (time[2] === "시간" ? 60 : 1);
  }
  const goal = input.match(
    /목표(?:를|는)?\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:건|개|보|L|분|잔|시간)?\s*목표/i,
  );
  return goal ? Number(goal[1] ?? goal[2]) : undefined;
}

const colors: Record<string, string> = {
  파란색: "#2563EB",
  파랑: "#2563EB",
  빨간색: "#DC2626",
  빨강: "#DC2626",
  초록색: "#16A34A",
  초록: "#16A34A",
  녹색: "#16A34A",
  보라색: "#9333EA",
  노란색: "#EAB308",
  주황색: "#EA580C",
  분홍색: "#DB2777",
};
const operators: Record<string, Condition["op"]> = {
  이상: "gte",
  이하: "lte",
  초과: "gt",
  미만: "lt",
  같으면: "eq",
};
function readCondition(text: string) {
  const match = text.match(
    /(-?\d+(?:\.\d+)?)\s*([가-힣a-zA-Z%₩$]*?)\s*(이상|이하|초과|미만|같으면)(?:이면|일\s*때|이\s*되면)?\s*(?:강조색을?\s*)?(#[0-9a-fA-F]{6}|파란색|파랑|빨간색|빨강|초록색|초록|녹색|보라색|노란색|주황색|분홍색)?(?:으?로)?\s*(?:강조(?:하고)?|표시(?:하고)?)?\s*(알림|알려)?/,
  );
  if (!match || (!match[4] && !match[5])) return;
  const color = match[4] ?? "#2563EB";
  return {
    clause: match[0],
    unit: match[2],
    rule: {
      op: operators[match[3]!]!,
      value: Number(match[1]),
      color: colors[color] ?? color,
      notify: !!match[5],
    },
  };
}

export async function previewMetric<T>(
  recipe: Record<string, unknown>,
  preview: (json: string) => Promise<T>,
) {
  try {
    return { item: await preview(JSON.stringify(recipe)), basic: false };
  } catch (cause) {
    if (
      !(cause instanceof Error) ||
      !("code" in cause) ||
      cause.code !== "command.invalid_args" ||
      (!recipe.canvas && !recipe.layout)
    )
      throw cause;
    const { canvas, layout, ...basic } = recipe;
    return { item: await preview(JSON.stringify(basic)), basic: true };
  }
}

export function isSimpleMetricRequest(request: string, turns: Turn[] = []) {
  const qualified =
    /\d|오늘|어제|그제|올해|작년|금년|전년|이번\s*(주|달|분기|해|년)|지난|최근|일주일|한\s*(달|주|해)|연간|월간|주간|기간|부터|까지|목표|비교|평균|알림|저장소|레포|\b(day|week|month|quarter|year|since|yesterday|today)\b/i;
  if (turns.some((turn) => qualified.test(turn.request))) return false;
  if (chatSelection(request) || wantsSeparateWidgets(request) || widgetSet(request)) return true;
  const subject = request
    .replace(/\s/g, "")
    .replace(/[.!?。？！]+$/, "")
    .replace(/^(?:오늘|일주일|최근7일)/, "")
    .replace(
      /(?:정도)?(?:로|으로)?(?:만|을|를)?(?:하자|해줘|해주세요|보여줘|보여주세요|만들어줘|만들어주세요)?$/,
      "",
    );
  return /^(?:(?:github|깃허브|깃헙)?(?:커밋(?:수|개수)?|병합된PR수?)|걸음수|수면시간|API비용)$/i.test(
    subject,
  );
}

export function localReply(
  sources: MetricCatalogItem[],
  item: HydratedArtifact | undefined,
  request: string,
  previous?: Turn,
  goals?: Record<string, number>,
): { question?: string; recipeJson?: string; additional?: string[]; connectSource?: string } {
  if (
    previous?.answer.startsWith("목표를 얼마로") &&
    /^(?:목표\s*)?\d+(?:\.\d+)?\s*(?:건|개|L|분|잔|보|시간)?$/i.test(request)
  ) {
    request = `${previous.request} 목표 ${request.match(/\d+(?:\.\d+)?/)?.[0]}`;
  }
  const current = item && recipeOf(item);
  const selection = selectionReply(sources, current, request, goals);
  if (selection) return selection;
  if (current?.extraMetrics) {
    const period =
      /^(?:기간(?:을|은)?\s*)?(?:최근\s*)?(오늘|일주일|(\d+)\s*일)(?:로)?(?:\s*(?:바꿔|해)\s*(?:줘|주세요)?)?$/.exec(
        request,
      );
    if (period) {
      const days = period[1] === "오늘" ? 1 : Number(period[2] ?? 7);
      if (days < 1 || days > 365) return { question: "조회 기간은 1~365일로 정해 주세요." };
      return { recipeJson: JSON.stringify({ ...current, days }) };
    }
    const title = request.match(
      /^(?:제목|이름)(?:을|은)?\s+(.+?)(?:으?로\s*(?:바꿔|해)(?:\s*줘)?)?$/,
    )?.[1];
    if (title) return { recipeJson: JSON.stringify({ ...current, title }) };
    return { question: "예를 들어 ‘최근 30일로 바꿔줘’, ‘제목 이번 주 기록’처럼 말씀해 주세요." };
  }
  const resetCondition = /(?:알림|강조|조건)\s*(?:삭제|해제|취소|꺼|없애)/.test(request);
  const rule = readCondition(request);
  if (rule)
    request = request
      .replace(rule.clause, "")
      .replace(/[, ]+$/, "")
      .trim();
  if (resetCondition)
    request = request.replace(/(?:알림|강조|조건)\s*(?:삭제|해제|취소|꺼|없애).*/, "").trim();
  if (/되돌리|실행\s*취소|되돌려/.test(request))
    return {
      question:
        "기록 뒤에 마지막 기록 취소가 자동으로 생겨요. 위젯의 디자인은 버전 기록에서 복원하세요.",
    };
  if (
    !item &&
    previous?.answer.startsWith("직접 기록할까요") &&
    /^(?:직접|버튼|[+-]?\d)/.test(request)
  ) {
    const subject = previous.request
      .replace(/(?:을|를)?\s*(?:위젯|보여|만들|기록|보고 싶).*$/, "")
      .trim();
    if (subject) request = `${subject} 기록 ${request}`;
  }
  const recorded =
    !item || current?.activity ? recordRequest(request, current?.activity) : undefined;
  if (!recorded && /버튼|누르|누를|타이머|알림/.test(request)) {
    return {
      question:
        "버튼 동작을 확인해 주세요. 숫자, 목록, 메모, 날짜, 완료, 타이머를 만들 수 있어요. 시간별 기록은 초기화 대신 마지막 기록을 취소하세요.",
    };
  }
  const clock = /\d+\s*시간/.test(request);
  if (!item && !recorded && clock && /한도|사용량|잔여|이용량/.test(request)) {
    return {
      question:
        "어느 서비스의 어떤 값을 볼까요? 서비스에서 제공하는 수치가 필요해요. 직접 기록하려면 단위와 버튼을 알려 주세요.",
    };
  }
  const metric =
    current?.metric ??
    sources.find((s) => s.connected && s.source !== "activity" && request.includes(s.displayName))
      ?.key ??
    (/(?:^|\s)물(?:\s|을|마|하|목|\d|$)|수분|물\s*마시/.test(request)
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
                  : /커밋/.test(request) ||
                      (/github|깃\s*(허브|헙)/i.test(request) && !/PR|풀리퀘|병합/i.test(request))
                    ? "github.commits.daily"
                    : /\bPR(?![a-z])|풀리퀘|병합/i.test(request)
                      ? "github.prs.merged"
                      : /걸음|(?:만|천|\d)\s*보(?!여)|걷고|걷기/.test(request)
                        ? "health.steps.daily"
                        : /수면|잠/.test(request)
                          ? "health.sleep.duration"
                          : undefined);
  const custom =
    recorded &&
    (!metric ||
      current?.activity ||
      recorded.activity.kind ||
      recorded.activity.notifyAt ||
      /버튼|누르|누를|직접\s*입력|[+-]\d/.test(request) ||
      recorded.activity.hours)
      ? recorded
      : undefined;
  let activity = custom?.activity ?? current?.activity;
  if (activity && (rule || resetCondition)) activity = { ...activity, notifyAt: undefined };
  const source = activity
    ? { key: current?.metric ?? "$new", displayName: activity.name, defaultAggregation: "latest" }
    : sources.find((s) => s.connected && s.key === metric);
  if (!source)
    return {
      connectSource: sources.find((s) => s.key === metric)?.source,
      question: metric
        ? "이 지표의 소스를 먼저 연결해 주세요."
        : "직접 기록할까요, 서비스에서 가져올까요? 버튼에 더할 수치나 연결할 서비스를 알려 주세요.",
    };
  const unit = activity?.unit ?? sources.find((s) => s.key === source.key)?.unit;
  if (rule?.unit && unit && rule.unit !== unit)
    return { question: `조건의 단위를 ${unit}로 입력하세요.` };
  const quota = source.key === "usage.ai.quota.remaining";
  const steps = source.key === "health.steps.daily";
  const period = request.match(/(\d+)\s*일/);
  const goal = custom?.goal ?? spokenGoal(source.key, request);
  const daily = dailyMetricByKey(source.key);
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
          : /링|원형|달성률|목표\s*대비|비율/.test(request) || goal !== undefined
            ? "ring"
            : undefined;
  const title = request.match(
    /제목(?:을|은)?\s*['“"]?(.+?)['”"]?(?:으?로\s*(?:바꿔|해)(?:\s*줘)?)?$/,
  )?.[1];
  const namedTheme = detectThemePrompt(activity ? request.replace(activity.name, "") : request);
  if (
    !explicit &&
    !title &&
    ((/배경|색상|#[0-9a-f]{6}/i.test(request) && !namedTheme) ||
      (layout && /좌표|픽셀|이미지|일러스트|사진|아이콘|그림/.test(request)))
  ) {
    return {
      question: "기기에서 이 디자인을 만들 수 없어요. AI를 연결하거나 다른 배치를 선택해 주세요.",
    };
  }
  const aggregation = /평균/.test(request)
    ? "avg"
    : /합계|총합/.test(request)
      ? "sum"
      : /최대/.test(request)
        ? "max"
        : /최소/.test(request)
          ? "min"
          : /최신값|오늘 값/.test(request)
            ? "latest"
            : undefined;
  const restyle =
    Boolean(namedTheme) ||
    /디자인|꾸며|스타일|밝게|밝은|어둡게|어두운|라이트|다크|예쁘게|미니멀|테마|프리셋/.test(
      request,
    );
  if (
    current &&
    !custom &&
    !rule &&
    !resetCondition &&
    !aggregation &&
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
    (quota || steps ? "ring" : (daily?.chart ?? "stat"));
  const savedGoal = metric ? goals?.[metric] : undefined;
  const target = quota
    ? 100
    : (goal ?? current?.goal ?? savedGoal ?? (steps ? 8000 : daily?.defaultGoal));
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
      title:
        title ??
        current?.title ??
        daily?.title ??
        (metric === "github.commits.daily" && kind === "stat" ? "GitHub 커밋" : source.displayName),
      metric: source.key,
      activity,
      condition: resetCondition ? undefined : (rule?.rule ?? current?.condition),
      aggregation:
        aggregation ??
        current?.aggregation ??
        ((daily || steps) && (kind === "ring" || (kind === "stat" && !period))
          ? "latest"
          : source.defaultAggregation),
      days: kind === "trend" && !period ? Math.max(14, days) : days,
      chart: kind,
      goal: kind === "ring" ? target : undefined,
      compare: kind === "scatter" ? current?.compare : undefined,
      canvas:
        reset || layout || !["stat", "ring"].includes(kind)
          ? undefined
          : restyle || (!current && !daily && !activity)
            ? styledCanvas
            : chart && chart !== current?.chart
              ? undefined
              : current?.canvas,
      layout:
        restyle || reset || kind === "trend" || kind === "scatter"
          ? undefined
          : (layout ?? current?.layout),
    }),
  };
}
