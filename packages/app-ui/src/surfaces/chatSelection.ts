import type { MetricCatalogItem } from "@one/core-client/contract";
import { dailyMetricByKey } from "@one/core-client/daily";
import { recordRequest } from "./activityChat";
import { manualRecipe } from "./manualRecipe";
import { starterOptions, starterRecipe } from "@one/core-client/starters";
import type { recipeOf } from "./widgetChat";

const metricNames = [
  ["daily.water.liters", /^(?:물(?:마시기|섭취량)?|수분)$/],
  ["daily.reading.minutes", /^(?:독서(?:시간)?|책읽기)$/],
  ["daily.focus.minutes", /^(?:집중|공부)(?:시간)?$/],
  ["daily.coffee.cups", /^커피(?:잔수)?$/],
  ["daily.habit.done", /^(?:오늘의)?(?:습관|루틴)$/],
  ["github.commits.daily", /^(?:github|깃허브|깃헙)?(?:일일)?커밋(?:개?수)?$/i],
  ["github.prs.merged", /^(?:github|깃허브|깃헙)?(?:병합된|병합|머지된)?PR(?:개?수)?$/i],
  ["health.steps.daily", /^(?:일일)?걸음(?:수)?$/],
  ["health.sleep.duration", /^수면(?:시간)?$/],
  ["usage.api.cost.daily", /^(?:일일)?API비용$/i],
  ["usage.ai.quota.remaining", /^AI(?:한도잔여율|잔여한도|한도|잔여율)$/i],
] as const;

function metricKey(text: string) {
  const name = text.replace(/\s/g, "");
  return metricNames.find(([, pattern]) => pattern.test(name))?.[0];
}

const separate = /각각|따로|개별(?:로)?|하나씩/;
const count = /(두|세|네|\d+)\s*개(?:의|로)?/;
const period = /^(오늘|일주일|(?:최근\s*)?(\d+)\s*일)(?:간|동안)?\s*/;
const separator = /\s*(?:[,，·、&/\n]|\+(?!\d)|그리고|이랑|랑|하고|및|과|와)\s*/;

export function wantsSeparateWidgets(input: string) {
  return (
    separate.test(input) || /나눠|(?:두|세|네|[2-9])\s*개(?:의|로)?\s*(?:위젯|만들어)/.test(input)
  );
}

export function chatSelection(input: string) {
  const text = input.trim().replace(/[.!?。？！]+$/, "");
  const range = text.match(period);
  const days = range ? (range[1] === "오늘" ? 1 : Number(range[2] ?? 7)) : undefined;
  const body = text.slice(range?.[0].length ?? 0).trim();
  const change = body.match(
    /^(.+?)(?:도|을|를|만)?\s*(추가|넣어|더해|빼|제외|삭제|제거)(?:해)?\s*(?:줘|주세요)?$/,
  );
  if (change) {
    const key = metricKey(change[1]!);
    if (key)
      return {
        keys: [key],
        days,
        action: /빼|제외|삭제|제거/.test(change[2]!) ? ("remove" as const) : ("add" as const),
      };
  }
  const names = body
    .replace(/(?:보여|만들어|묶어|나눠|추가해|표시해|해)(?:\s*(?:줘|주세요))?$/, "")
    .replace(/묶어서|모아서|묶어\s*$/, "")
    .replace(count, "")
    .replace(
      /(?:한|하나의)?\s*(?:위젯|카드)(?:으로|로|에|을|를)?|함께|같이|동시에|한\s*번에|한눈에|각각|따로|개별로|하나씩/g,
      "",
    )
    .trim()
    .replace(/(?:을|를|으?로)$/, "");
  const parts = names.split(separator);
  if (parts.length < 2) return;
  const keys = parts.map(metricKey);
  if (keys.every((key) => key !== undefined)) {
    const separateCards =
      separate.test(body) ||
      /나눠/.test(body) ||
      (count.test(body) && !/묶어|함께|같이|한\s*(위젯|카드)/.test(body));
    return {
      keys: [...new Set(keys)],
      days,
      action: separateCards ? ("split" as const) : ("group" as const),
    };
  }
}

export function widgetSet(input: string, goals?: Record<string, number>) {
  const parts = input
    .replace(/(?:각각|따로|개별로|하나씩)/g, " ")
    .replace(/(?:두|세|네|[2-4])\s*개(?:의)?(?=\s*(?:위젯|만들어|추가해|$))/, "")
    .replace(/(?:위젯(?:으로|을)?\s*)?(?:만들어|추가해)(?:\s*(?:줘|주세요))?[.!?]*$/, "")
    .replace(/(목록|타이머|메모|할\s*일|카운터)[과와]/g, "$1,")
    .trim()
    .split(/\s*(?:[,，/\n]|그리고|이랑|랑|하고|및)\s*/);
  if (parts.length < 2) return;
  const recipes = [];
  for (const part of parts) {
    const name = part.trim().replace(/[을를]$/, "");
    const amount = name.match(/\s*(?:목표\s*)?(\d+(?:\.\d+)?)\s*(L|리터|분|잔|회)(?:\s*목표)?$/i);
    const key = metricKey(name.slice(0, amount?.index));
    if (key) {
      const starter = starterOptions.find((option) => option.key === key);
      if (!starter) return;
      const unit = dailyMetricByKey(key)?.unit;
      if (amount && (!separate.test(input) || amount[2]!.replace(/리터|l/i, "L") !== unit)) return;
      recipes.push(
        starterRecipe({
          ...starter,
          chart: amount ? "ring" : starter.chart,
          goal: amount ? Number(amount[1]) : (goals?.[key] ?? starter.goal),
        }),
      );
      continue;
    }
    const kind = quickKind(name);
    if (kind) {
      recipes.push(manualRecipe(name, kind, "", "", [{ label: "", amount: "1" }]));
      continue;
    }
    const record = recordRequest(name);
    if (!record || (!record.activity.kind && !separate.test(input))) return;
    recipes.push({
      title: record.activity.name,
      metric: "$new",
      activity: record.activity,
      aggregation: "latest",
      days: 7,
      chart: record.goal ? "ring" : "stat",
      goal: record.goal,
    });
  }
  return recipes;
}

function quickKind(name: string) {
  if (name === "메모") return "text";
  if (name === "타이머") return "timer";
  if (/^(?:횟수\s*세기|카운터)$/.test(name)) return "number";
  if (/^(?:할\s*일(?:\s*목록)?|목록)$/.test(name)) return "list";
  if (name === "완료 체크") return "status";
  if (name === "날짜") return "date";
}

export function gridRecipe(metrics: MetricCatalogItem[], days: number, title?: string) {
  const [first, ...others] = metrics;
  if (!first || !others.length || others.length > 3) throw new Error("지표를 2~4개 선택하세요.");
  const names = metrics.map((m) => m.displayName).join(" · ");
  return {
    title: title?.trim() || ([...names].length <= 40 ? names : `지표 ${metrics.length}개`),
    chart: "stats",
    metric: first.key,
    aggregation: first.defaultAggregation,
    days,
    extraMetrics: others.map((m) => m.key),
  };
}

export function separateRecipes(
  metrics: MetricCatalogItem[],
  days: number,
  goals?: Record<string, number>,
) {
  return metrics.map((m) => {
    const starter = starterOptions.find((option) => option.key === m.key);
    if (starter?.source === "daily" && goals) {
      return JSON.stringify(starterRecipe({ ...starter, goal: goals[m.key] ?? starter.goal }));
    }
    return JSON.stringify({
      title: m.displayName,
      metric: m.key,
      chart: "stat",
      days,
      aggregation: m.defaultAggregation,
    });
  });
}

export function selectionReply(
  sources: MetricCatalogItem[],
  current: ReturnType<typeof recipeOf>,
  input: string,
  goals?: Record<string, number>,
) {
  const selection = chatSelection(input);
  const prior = current ? [current.metric, ...(current.extraMetrics ?? [])] : [];
  if (!selection && !current) {
    const batch = widgetSet(input, goals);
    if (!batch) {
      if (wantsSeparateWidgets(input))
        return {
          question:
            "만들 위젯을 구분하지 못했어요. ‘물 마시기, 메모, 타이머 각각 만들어줘’처럼 이름을 나눠 적어 주세요.",
        };
      return;
    }
    if (batch.length > 4) return { question: "위젯은 한 번에 4개까지 만들 수 있어요." };
    for (const { metric } of batch) {
      if (metric === "$new") continue;
      const source = sources.find((m) => m.key === metric);
      if (!source?.connected)
        return { connectSource: source?.source, question: "지표의 데이터 연결을 확인해 주세요." };
    }
    const [first, ...others] = batch.map((recipe) => JSON.stringify(recipe));
    return { recipeJson: first!, additional: others };
  }
  if (current?.activity || current?.compare) return;
  const split =
    selection?.action === "split" ||
    (current?.extraMetrics &&
      /^(?:각각|따로|개별로)\s*(?:만들어|나눠|보여)?\s*(?:줘|주세요)?[.!?]?$/.test(input));
  if (!selection && !split) return;
  let keys: string[] = selection?.keys ?? prior;
  if (current && selection?.action === "add") {
    if (prior.includes(keys[0]!))
      return { question: "이미 포함된 지표예요. 다른 지표를 골라 주세요." };
    keys = [...prior, ...keys];
  } else if (selection?.action === "remove") {
    if (!prior.includes(keys[0]!)) return { question: "현재 위젯에 없는 지표예요." };
    keys = prior.filter((key) => !keys.includes(key));
  } else if (selection?.action === "add") return;
  if (keys.length > 4)
    return { question: "한 번에 최대 4개까지 만들 수 있어요. 어떤 지표를 남길까요?" };
  if (!keys.length || (keys.length === 1 && selection?.action !== "remove"))
    return { question: "서로 다른 지표를 두 개 이상 골라 주세요." };
  const days = selection?.days ?? current?.days ?? 7;
  if (days < 1 || days > 365) return { question: "조회 기간은 1~365일로 정해 주세요." };
  const metrics: MetricCatalogItem[] = [];
  for (const key of keys) {
    const metric = sources.find((m) => m.key === key);
    if (!metric) return { question: "사용할 지표를 찾지 못했어요. 데이터 연결을 확인해 주세요." };
    if (!metric.connected)
      return {
        connectSource: metric.source,
        question: `${metric.displayName} 데이터를 먼저 연결해 주세요.`,
      };
    metrics.push(metric);
  }
  if (split || metrics.length === 1) {
    const recipes = separateRecipes(
      metrics,
      days,
      !selection?.days && !current ? (goals ?? {}) : undefined,
    );
    return { recipeJson: recipes[0]!, additional: recipes.slice(1) };
  }
  const oldName = prior.map((key) => sources.find((m) => m.key === key)?.displayName).join(" · ");
  const title = current?.extraMetrics && current.title !== oldName ? current.title : undefined;
  const grid = gridRecipe(metrics, days, title);
  if (current?.extraMetrics && grid.metric === current.metric)
    grid.aggregation = current.aggregation;
  return { recipeJson: JSON.stringify(grid) };
}
