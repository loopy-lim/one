(function () {
  "use strict";

  const ACCENTS = {
    cobalt: {
      name: "코발트",
      hex: "#2050b8",
      soft: "rgba(32, 80, 184, 0.11)",
      border: "rgba(32, 80, 184, 0.30)",
      keywords: ["코발트", "파랑", "파란", "블루", "네이비", "하늘", "기본색", "원래 색", "원래색"]
    },
    green: {
      name: "초록",
      hex: "#15803d",
      soft: "rgba(21, 128, 61, 0.11)",
      border: "rgba(21, 128, 61, 0.30)",
      keywords: ["초록", "녹색", "그린", "민트", "에메랄드", "연두", "숲"]
    },
    coral: {
      name: "코랄",
      hex: "#d9532f",
      soft: "rgba(217, 83, 47, 0.11)",
      border: "rgba(217, 83, 47, 0.30)",
      keywords: ["코랄", "주황", "오렌지", "빨강", "빨간", "레드", "다홍", "따뜻"]
    },
    violet: {
      name: "보라",
      hex: "#6d4aff",
      soft: "rgba(109, 74, 255, 0.11)",
      border: "rgba(109, 74, 255, 0.30)",
      keywords: ["보라", "퍼플", "바이올렛", "라벤더", "자주"]
    },
    teal: {
      name: "청록",
      hex: "#0f766e",
      soft: "rgba(15, 118, 110, 0.11)",
      border: "rgba(15, 118, 110, 0.30)",
      keywords: ["청록", "틸", "시안", "바다"]
    },
    rose: {
      name: "로즈",
      hex: "#be185d",
      soft: "rgba(190, 24, 93, 0.10)",
      border: "rgba(190, 24, 93, 0.28)",
      keywords: ["분홍", "핑크", "로즈"]
    },
    amber: {
      name: "앰버",
      hex: "#b45309",
      soft: "rgba(180, 83, 9, 0.11)",
      border: "rgba(180, 83, 9, 0.30)",
      keywords: ["노랑", "노란", "앰버", "골드", "황금", "머스타드"]
    },
    mono: {
      name: "흑백",
      hex: "#18181b",
      soft: "rgba(24, 24, 27, 0.08)",
      border: "rgba(24, 24, 27, 0.28)",
      keywords: ["흑백", "모노", "검정", "검은", "블랙", "무채색", "회색", "그레이", "차콜"]
    }
  };

  const PRESETS = {
    steps: {
      id: "steps",
      title: "걸음 수",
      todayTitle: "오늘 걸음 수",
      unit: "보",
      decimals: 0,
      goal: 8000,
      today: 6840,
      deltaText: "어제보다 +12%",
      isLimit: false,
      defaultAccent: "cobalt",
      keywords: ["걸음", "만보", "걷기", "보행", "산책", "스텝"],
      series7: [6120, 8450, 7290, 9840, 6430, 8910, 6840],
      series28: [
        5800, 7420, 8190, 6340, 9120, 10240, 6950,
        7210, 8640, 7890, 5420, 8320, 9540, 7180,
        6450, 8910, 9320, 7640, 8110, 10480, 7820,
        6120, 8450, 7290, 9840, 6430, 8910, 6840
      ],
      quickGoal: { label: "목표를 10,000보로", value: 10000 },
      altColor: "초록색으로 바꿔줘",
      altWidget: "수면 시간 위젯 만들어줘"
    },
    sleep: {
      id: "sleep",
      title: "수면 시간",
      todayTitle: "어젯밤 수면",
      unit: "시간",
      decimals: 1,
      goal: 7.5,
      today: 7.2,
      deltaText: "어제보다 +25분",
      isLimit: false,
      defaultAccent: "violet",
      keywords: ["수면", "잠", "취침", "기상", "꿀잠"],
      series7: [6.8, 7.6, 7.1, 8.0, 6.4, 7.9, 7.2],
      series28: [
        7.0, 6.5, 7.4, 7.8, 6.9, 8.1, 7.5,
        6.7, 7.3, 7.6, 7.0, 6.2, 8.0, 7.4,
        7.1, 7.5, 7.9, 6.8, 7.2, 8.2, 7.6,
        6.8, 7.6, 7.1, 8.0, 6.4, 7.9, 7.2
      ],
      quickGoal: { label: "목표를 8시간으로", value: 8 },
      altColor: "청록색으로 바꿔줘",
      altWidget: "물 마시기 위젯 만들어줘"
    },
    water: {
      id: "water",
      title: "물 마시기",
      todayTitle: "오늘 물 마시기",
      unit: "L",
      decimals: 1,
      goal: 2.0,
      today: 1.5,
      deltaText: "오전보다 +0.6L",
      isLimit: false,
      defaultAccent: "teal",
      keywords: ["물", "수분", "마시기", "리터"],
      series7: [1.6, 2.1, 1.8, 2.2, 1.4, 2.0, 1.5],
      series28: [
        1.5, 1.9, 2.1, 1.7, 2.0, 2.3, 1.8,
        1.4, 2.0, 1.9, 2.2, 1.6, 2.1, 1.9,
        1.8, 2.0, 2.4, 1.7, 1.9, 2.1, 1.6,
        1.6, 2.1, 1.8, 2.2, 1.4, 2.0, 1.5
      ],
      quickGoal: { label: "목표를 2.5L로", value: 2.5 },
      altColor: "코발트색으로 바꿔줘",
      altWidget: "독서 위젯 만들어줘"
    },
    reading: {
      id: "reading",
      title: "독서",
      todayTitle: "오늘 독서",
      unit: "분",
      decimals: 0,
      goal: 30,
      today: 24,
      deltaText: "연속 5일째",
      isLimit: false,
      defaultAccent: "amber",
      keywords: ["독서", "책", "읽기", "페이지"],
      series7: [20, 35, 18, 40, 28, 45, 24],
      series28: [
        15, 30, 25, 0, 35, 40, 20,
        30, 22, 35, 15, 0, 45, 30,
        25, 32, 40, 18, 30, 50, 26,
        20, 35, 18, 40, 28, 45, 24
      ],
      quickGoal: { label: "목표를 45분으로", value: 45 },
      altColor: "초록색으로 바꿔줘",
      altWidget: "걸음 수 위젯 만들어줘"
    },
    running: {
      id: "running",
      title: "러닝",
      todayTitle: "오늘 러닝",
      unit: "km",
      decimals: 1,
      goal: 5.0,
      today: 4.2,
      deltaText: "지난주보다 +1.1km",
      isLimit: false,
      defaultAccent: "coral",
      keywords: ["러닝", "달리기", "조깅", "운동", "헬스", "자전거"],
      series7: [3.5, 5.2, 0, 6.0, 4.8, 5.5, 4.2],
      series28: [
        3.0, 0, 4.5, 5.1, 0, 6.2, 4.0,
        0, 5.0, 4.2, 0, 5.6, 6.0, 3.8,
        4.4, 0, 5.4, 5.0, 0, 6.4, 4.6,
        3.5, 5.2, 0, 6.0, 4.8, 5.5, 4.2
      ],
      quickGoal: { label: "목표를 6km로", value: 6 },
      altColor: "초록색으로 바꿔줘",
      altWidget: "걸음 수 위젯 만들어줘"
    },
    coffee: {
      id: "coffee",
      title: "커피",
      todayTitle: "오늘 커피",
      unit: "잔",
      decimals: 0,
      goal: 2,
      today: 1,
      deltaText: "상한 안쪽 유지 중",
      isLimit: true,
      defaultAccent: "mono",
      keywords: ["커피", "카페인", "아메리카노", "에스프레소"],
      series7: [2, 1, 3, 2, 1, 2, 1],
      series28: [
        2, 2, 1, 3, 2, 1, 1,
        2, 1, 2, 2, 3, 1, 2,
        1, 2, 2, 1, 2, 2, 1,
        2, 1, 3, 2, 1, 2, 1
      ],
      quickGoal: { label: "목표를 3잔으로", value: 3 },
      altColor: "앰버색으로 바꿔줘",
      altWidget: "물 마시기 위젯 만들어줘"
    },
    focus: {
      id: "focus",
      title: "집중 시간",
      todayTitle: "오늘 집중 시간",
      unit: "분",
      decimals: 0,
      goal: 90,
      today: 65,
      deltaText: "어제보다 +15분",
      isLimit: false,
      defaultAccent: "cobalt",
      keywords: ["집중", "공부", "학습", "명상", "타이머"],
      series7: [75, 95, 60, 110, 80, 90, 65],
      series28: [
        60, 85, 90, 70, 95, 105, 50,
        80, 90, 75, 65, 100, 85, 60,
        90, 95, 80, 70, 105, 90, 75,
        75, 95, 60, 110, 80, 90, 65
      ],
      quickGoal: { label: "목표를 120분으로", value: 120 },
      altColor: "보라색으로 바꿔줘",
      altWidget: "걸음 수 위젯 만들어줘"
    }
  };

  const WEEKDAYS = ["월", "화", "수", "목", "금", "토", "일"];
  const PERIOD_LABELS = { today: "오늘", "7d": "최근 7일", "30d": "최근 4주" };
  const CHART_LABELS = { ring: "링", trend: "추이 차트", bar: "막대 차트", heatmap: "달력" };

  const INITIAL_PROMPT = "오늘 걸음 수 위젯 만들어줘";

  function makeInitialState() {
    const base = PRESETS.steps;
    return {
      presetId: base.id,
      customData: null,
      title: base.title,
      todayTitle: base.todayTitle,
      unit: base.unit,
      decimals: base.decimals,
      goal: base.goal,
      today: base.today,
      deltaText: base.deltaText,
      isLimit: base.isLimit,
      series7: base.series7.slice(),
      series28: base.series28.slice(),
      accent: base.defaultAccent,
      period: "today",
      chart: "ring",
      density: "standard",
      phase: "create",
      lastPrompt: INITIAL_PROMPT,
      diffText: "오늘의 목표 8,000보",
      isDefault: true
    };
  }

  let state = makeInitialState();
  let historyStack = [];

  const el = {
    form: document.getElementById("prompt-form"),
    input: document.getElementById("prompt-input"),
    chips: document.getElementById("chips"),
    hint: document.getElementById("composer-hint"),
    widgetCard: document.getElementById("widget-card"),
    stepPill: document.getElementById("step-pill"),
    stepQuote: document.getElementById("step-quote"),
    stageDiff: document.getElementById("stage-diff"),
    resetBtn: document.getElementById("reset-btn")
  };

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function withRo(text) {
    if (!text) return text;
    const trimmed = text.trim();
    const lastChar = trimmed.charAt(trimmed.length - 1);
    const code = lastChar.charCodeAt(0);
    if (code >= 0xac00 && code <= 0xd7a3) {
      const jong = (code - 0xac00) % 28;
      return trimmed + (jong === 0 || jong === 8 ? "로" : "으로");
    }
    return trimmed + "로";
  }

  function formatNumber(val, decimals) {
    if (decimals > 0) {
      const fixed = Number(val).toFixed(decimals);
      return fixed.replace(/\.0$/, "");
    }
    return Math.round(val).toLocaleString("ko-KR");
  }

  function formatWithUnit(val, unit, decimals) {
    return formatNumber(val, decimals) + unit;
  }

  function cloneState(s) {
    return {
      ...s,
      series7: s.series7.slice(),
      series28: s.series28.slice()
    };
  }

  function hashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i += 1) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Math.abs(h);
  }

  function buildCustomMetric(rawText, parsedGoal) {
    let cleaned = rawText
      .replace(/위젯(을|를)?/g, " ")
      .replace(/(?:새로|하나|좀|한번|다시)?\s*(?:만들어\s*줘|만들어줘|만들어|만들기|생성해\s*줘|보여\s*줘|보여줘|추가해\s*줘|추적해\s*줘|기록해\s*줘)/g, " ")
      .replace(/(?:매일|하루|오늘|이번\s*주|최근\s*7일|최근\s*30일|한\s*달|한달|일주일|주간|월간)/g, " ")
      .replace(/(?:추이|선\s*차트|라인|꺾은선|막대|바\s*차트|달력|캘린더|히트맵|잔디|원형|게이지)(?:\s*(?:차트|그래프))?(?:로|으로)?/g, " ")
      .replace(/(?:차트|그래프)(?:로|으로)?/g, " ")
      .replace(/(?:색상|색깔|목표를|목표는|목표|이하로|이상으로|까지|바꿔\s*줘|바꿔줘|바꿔|변경|올려\s*줘|낮춰\s*줘)/g, " ");

    Object.values(ACCENTS).forEach((acc) => {
      acc.keywords.forEach((kw) => {
        cleaned = cleaned.replace(new RegExp("(^|\\s)" + kw + "(?:색|색으로|으로|로)?(?=\\s|$)", "g"), " ");
      });
    });

    if (parsedGoal && parsedGoal.matchedText) {
      cleaned = cleaned.replace(parsedGoal.matchedText, " ");
    }

    cleaned = cleaned.replace(/[0-9,.]+(?:\s*(?:보|시간|분|회|개|잔|km|L|ml|kcal|만원|원|페이지))?/gi, " ");
    cleaned = cleaned.replace(/\s+/g, " ").trim();

    if (!cleaned || cleaned.length < 1) return null;
    if (cleaned.length > 14) cleaned = cleaned.slice(0, 14).trim();

    const unit = (parsedGoal && parsedGoal.unit) || "분";
    const goal = (parsedGoal && parsedGoal.value) || (unit === "분" ? 30 : 10);
    const decimals = Number.isInteger(goal) ? 0 : 1;
    const seed = hashString(cleaned);

    const series28 = [];
    for (let i = 0; i < 28; i += 1) {
      const wave = ((seed + i * 37) % 100) / 100;
      const ratio = 0.55 + wave * 0.62;
      const raw = goal * ratio;
      series28.push(decimals > 0 ? Math.round(raw * 10) / 10 : Math.max(1, Math.round(raw)));
    }

    const todayVal = decimals > 0
      ? Math.round(goal * 0.78 * 10) / 10
      : Math.max(1, Math.round(goal * 0.78));
    series28[27] = todayVal;

    return {
      id: "custom:" + cleaned,
      title: cleaned,
      todayTitle: "오늘 " + cleaned,
      unit: unit,
      decimals: decimals,
      goal: goal,
      today: todayVal,
      deltaText: "어제보다 +9%",
      isLimit: /(이하|제한|줄이기|절약|금지)/.test(rawText),
      defaultAccent: "cobalt",
      series7: series28.slice(-7),
      series28: series28
    };
  }

  function detectAccent(text) {
    for (const [key, info] of Object.entries(ACCENTS)) {
      if (info.keywords.some((kw) => text.includes(kw))) {
        return key;
      }
    }
    return null;
  }

  function detectPreset(text) {
    for (const preset of Object.values(PRESETS)) {
      if (preset.keywords.some((kw) => text.includes(kw))) {
        return preset;
      }
    }
    return null;
  }

  function parseGoal(text, currentUnit, currentGoal, currentDecimals) {
    const manMatch = text.match(/(\d+(?:\.\d+)?)\s*만\s*(보|원|걸음)?/);
    if (manMatch) {
      const n = parseFloat(manMatch[1]) * 10000;
      const u = manMatch[2] === "원" ? "원" : "보";
      return { value: n, unit: u, matchedText: manMatch[0] };
    }

    if (/(^|\s)만\s*보/.test(text) || text.includes("만보")) {
      const m = text.match(/만\s*보/);
      return { value: 10000, unit: "보", matchedText: m ? m[0] : "만보" };
    }

    const cheonMatch = text.match(/(\d+(?:\.\d+)?)\s*천\s*(보|원|걸음)?/);
    if (cheonMatch) {
      const n = parseFloat(cheonMatch[1]) * 1000;
      const u = cheonMatch[2] === "원" ? "원" : "보";
      return { value: n, unit: u, matchedText: cheonMatch[0] };
    }

    const mlMatch = text.match(/(\d[\d,]*(?:\.\d+)?)\s*(ml|밀리리터)/i);
    if (mlMatch) {
      const ml = parseFloat(mlMatch[1].replace(/,/g, ""));
      if (ml > 0) {
        return { value: Math.round((ml / 1000) * 10) / 10, unit: "L", matchedText: mlMatch[0] };
      }
    }

    const unitMatch = text.match(/(\d[\d,]*(?:\.\d+)?)\s*(보|시간|분|잔|km|킬로|L|리터|회|개|만원|원|페이지|kcal)/i);
    if (unitMatch) {
      const rawVal = parseFloat(unitMatch[1].replace(/,/g, ""));
      if (rawVal > 0) {
        let u = unitMatch[2];
        if (/^리터$/i.test(u) || /^l$/i.test(u)) u = "L";
        if (/^킬로$/i.test(u) || /^km$/i.test(u)) u = "km";
        return { value: rawVal, unit: u, matchedText: unitMatch[0] };
      }
    }

    const goalKeywordNum = text.match(/목표[^\d]{0,6}(\d[\d,]*(?:\.\d+)?)/);
    if (goalKeywordNum) {
      const val = parseFloat(goalKeywordNum[1].replace(/,/g, ""));
      if (val > 0) {
        return { value: val, unit: currentUnit, matchedText: goalKeywordNum[0] };
      }
    }

    if (/(목표|기준).*(올려|높여|늘려|상향)/.test(text) || /(올려\s*줘|높여\s*줘)/.test(text)) {
      const bumped = currentDecimals > 0
        ? Math.round(currentGoal * 1.2 * 10) / 10
        : Math.max(currentGoal + 1, Math.round((currentGoal * 1.2) / (currentGoal >= 1000 ? 500 : 5)) * (currentGoal >= 1000 ? 500 : 5));
      return { value: bumped, unit: currentUnit, matchedText: "" };
    }

    if (/(목표|기준).*(낮춰|줄여|내려|하향)/.test(text) || /(낮춰\s*줘|줄여\s*줘)/.test(text)) {
      const lowered = currentDecimals > 0
        ? Math.max(0.5, Math.round(currentGoal * 0.8 * 10) / 10)
        : Math.max(1, Math.round((currentGoal * 0.8) / (currentGoal >= 1000 ? 500 : 5)) * (currentGoal >= 1000 ? 500 : 5));
      return { value: lowered, unit: currentUnit, matchedText: "" };
    }

    return null;
  }

  function detectPeriod(text) {
    if (/(30일|한\s*달|한달|월간|이번\s*달|4주|28일)/.test(text)) return "30d";
    if (/(7일|일주일|주간|이번\s*주|요일)/.test(text)) return "7d";
    if (/(오늘|하루|일간|데일리)/.test(text)) return "today";
    return null;
  }

  function detectChart(text) {
    if (/(달력|캘린더|히트맵|잔디|기록\s*맵)/.test(text)) return "heatmap";
    if (/(막대|바\s*차트|바차트|비교|요일별)/.test(text)) return "bar";
    if (/(추이|선\s*차트|선차트|라인|꺾은선|그래프|차트|트렌드)/.test(text)) return "trend";
    if (/(링|원형|게이지|도넛|숫자\s*카드|기본\s*카드)/.test(text)) return "ring";
    return null;
  }

  function detectDensity(text) {
    if (/(간단|심플|미니|작게|컴팩트|요약)/.test(text)) return "compact";
    if (/(자세|상세|크게|넓게)/.test(text)) return "standard";
    return null;
  }

  function applyPresetToState(target, preset) {
    target.presetId = preset.id;
    target.title = preset.title;
    target.todayTitle = preset.todayTitle;
    target.unit = preset.unit;
    target.decimals = preset.decimals;
    target.goal = preset.goal;
    target.today = preset.today;
    target.deltaText = preset.deltaText;
    target.isLimit = preset.isLimit;
    target.series7 = preset.series7.slice();
    target.series28 = preset.series28.slice();
    target.accent = preset.defaultAccent;
    target.period = "today";
    target.chart = "ring";
    target.density = "standard";
  }

  function handlePrompt(raw) {
    const text = raw.trim();
    if (!text) {
      setHint("예시 문구를 누르거나 바꾸고 싶은 내용을 직접 입력해 보세요.", true);
      el.input.focus();
      return;
    }

    if (/^(처음으로|초기화|리셋|원래대로)/.test(text)) {
      resetToDefault();
      return;
    }

    if (/(되돌려|이전으로|방금\s*취소|취소해)/.test(text) && historyStack.length > 0) {
      state = historyStack.pop();
      render("refine");
      setHint("바로 이전 상태로 되돌렸어요.", false);
      return;
    }

    const prev = cloneState(state);
    const next = cloneState(state);

    const hasExplicitCreate = /(만들어|만들기|생성|새로|추가해)/.test(text);
    const matchedPreset = detectPreset(text);
    const parsedAccent = detectAccent(text);
    const parsedChart = detectChart(text);
    const parsedDensity = detectDensity(text);
    const periodOnly = /^(?:기간(?:을|은)?\s*)?(?:최근\s*)?(?:오늘|하루|일간|데일리|7일|일주일|주간|이번\s*주|30일|한\s*달|월간|이번\s*달|4주|28일)(?:치|만)?(?:으?로)?\s*(?:보기|보여|바꿔|변경해|설정해)?\s*(?:줘|주세요)?[.!?]*$/.test(text);
    const parsedPeriod = matchedPreset || hasExplicitCreate || parsedChart || periodOnly
      ? detectPeriod(text) : null;

    let isCreation = false;
    let recognizedAny = Boolean(matchedPreset || parsedAccent || parsedPeriod || parsedChart || parsedDensity);
    const changes = [];

    if (matchedPreset && (matchedPreset.id !== prev.presetId || hasExplicitCreate)) {
      applyPresetToState(next, matchedPreset);
      isCreation = true;
    } else if (!matchedPreset && hasExplicitCreate) {
      const prelimGoal = parseGoal(text, "분", 30, 0);
      const custom = buildCustomMetric(text, prelimGoal);
      if (custom && custom.title.length >= 2) {
        applyPresetToState(next, custom);
        isCreation = true;
        recognizedAny = true;
      }
    }

    const parsedGoal = parseGoal(text, next.unit, next.goal, next.decimals);
    if (parsedGoal && (parsedGoal.value <= 0 || parsedGoal.value > 9999999 || parsedGoal.unit !== next.unit)) {
      setHint(`이 위젯의 목표는 ${next.unit} 단위로 입력해 주세요.`, true);
      return;
    }
    if (parsedGoal) recognizedAny = true;

    if (parsedAccent) {
      if (isCreation || parsedAccent !== prev.accent) {
        next.accent = parsedAccent;
        changes.push(ACCENTS[parsedAccent].name);
      }
    }

    if (parsedGoal) {
      const validForCurrent = isCreation ? parsedGoal.value !== next.goal : parsedGoal.value !== prev.goal;
      if (validForCurrent) {
        if (!Number.isInteger(parsedGoal.value)) {
          next.decimals = Math.max(next.decimals, 1);
        }
        next.goal = parsedGoal.value;
        if (parsedGoal.unit && isCreation) {
          next.unit = parsedGoal.unit;
        }
        changes.push("목표 " + formatWithUnit(next.goal, next.unit, next.decimals));
      }
    }

    if (parsedChart) next.chart = parsedChart;
    else if (parsedPeriod === "today") next.chart = "ring";
    else if (parsedPeriod && next.chart === "ring") next.chart = "trend";

    if (next.chart === "ring") next.period = "today";
    else if (parsedPeriod && parsedPeriod !== "today") next.period = parsedPeriod;
    else if (parsedChart === "heatmap") next.period = "30d";
    else if (next.period === "today") next.period = "7d";

    if (parsedDensity && parsedDensity !== next.density) {
      next.density = parsedDensity;
      changes.push(parsedDensity === "compact" ? "간단한 보기" : "자세한 보기");
    }

    if (!isCreation && (next.period !== prev.period || next.chart !== prev.chart)) {
      changes.push(viewSummary(next.period, next.chart));
    }

    if (!isCreation && changes.length === 0) {
      if (recognizedAny) {
        setHint("이미 같은 설정이 적용되어 있어요. 다른 색상·목표·기간·차트를 말해 보세요.", true);
      } else {
        setHint("이 예시에서는 지원하지 않아요. 수면 시간이나 물 마시기 위젯은 어떠세요?", true);
      }
      return;
    }

    historyStack.push(prev);
    if (historyStack.length > 15) historyStack.shift();

    next.lastPrompt = text;
    next.isDefault = false;

    if (isCreation) {
      next.phase = "create";
      next.diffText =
        PERIOD_LABELS[next.period] +
        " · 목표 " +
        formatWithUnit(next.goal, next.unit, next.decimals) +
        " · " +
        CHART_LABELS[next.chart];
      setHint("이제 색상이나 목표를 바꿔 보세요.", false);
    } else {
      next.phase = "refine";
      if (prev.period !== next.period || prev.chart !== next.chart) {
        const beforeSummary = viewSummary(prev.period, prev.chart);
        const afterSummary = viewSummary(next.period, next.chart);
        const extras = changes.filter((c) => c !== afterSummary);
        next.diffText = extras.length > 0
          ? extras.join(" · ") + " · " + beforeSummary + " → " + afterSummary
          : beforeSummary + " → " + afterSummary;
      } else if (prev.goal !== next.goal && changes.length === 1) {
        next.diffText =
          "목표 " +
          formatWithUnit(prev.goal, prev.unit, prev.decimals) +
          " → " +
          formatWithUnit(next.goal, next.unit, next.decimals);
      } else {
        const lastItem = changes[changes.length - 1];
        const prefix = changes.slice(0, -1);
        const joined = prefix.length > 0 ? prefix.join(" · ") + " · " + withRo(lastItem) : withRo(lastItem);
        next.diffText = joined + " 바꿨어요";
      }
      setHint("이전 모습이 더 좋다면 ‘되돌려줘’라고 입력하세요.", false);
    }

    state = next;
    render(isCreation ? "create" : "refine");
  }

  function resetToDefault() {
    historyStack = [];
    state = makeInitialState();
    render("create");
    setHint("처음 걸음 수 위젯으로 돌아왔어요.", false);
  }

  function setHint(message, isNotice) {
    el.hint.textContent = message;
    el.hint.classList.toggle("is-notice", Boolean(isNotice));
  }

  function applyAccentTokens() {
    const acc = ACCENTS[state.accent] || ACCENTS.cobalt;
    const root = document.documentElement.style;
    root.setProperty("--widget-accent", acc.hex);
    root.setProperty("--widget-accent-soft", acc.soft);
    root.setProperty("--widget-accent-border", acc.border);
  }

  function viewSummary(period, chart) {
    return PERIOD_LABELS[period] + " " + CHART_LABELS[chart];
  }

  function renderRingWidget() {
    const pctRaw = state.goal > 0 ? Math.round((state.today / state.goal) * 100) : 0;
    const clampedPct = Math.max(0, Math.min(100, pctRaw));
    const circumference = 2 * Math.PI * 38;
    const offset = circumference * (1 - clampedPct / 100);

    const diff = state.goal - state.today;
    let footLeft;
    if (state.isLimit) {
      footLeft = diff >= 0
        ? formatWithUnit(diff, state.unit, state.decimals) + " 여유"
        : "상한보다 " + formatWithUnit(Math.abs(diff), state.unit, state.decimals) + " 많음";
    } else {
      footLeft = diff > 0
        ? "목표까지 " + formatWithUnit(diff, state.unit, state.decimals)
        : "오늘 목표를 달성했어요";
    }

    const goalPrefix = state.isLimit ? "하루 상한 " : "목표 ";
    const detailHtml = state.density === "compact"
      ? ""
      : `
        <div class="widget-detail">
          <div class="meter-track" aria-hidden="true">
            <div class="meter-fill" style="width: ${clampedPct}%"></div>
          </div>
          <div class="widget-foot">
            <span>${escapeHtml(footLeft)}</span>
            <span class="widget-delta">${escapeHtml(state.deltaText)}</span>
          </div>
        </div>
      `;

    return `
      <div class="widget-top">
        <div class="widget-title-group">
          <span class="widget-dot" aria-hidden="true"></span>
          <h2 class="widget-title">${escapeHtml(state.todayTitle)}</h2>
        </div>
        <span class="widget-period">${PERIOD_LABELS[state.period]}</span>
      </div>

      <div class="widget-ring-layout">
        <div class="widget-kpi-block">
          <div class="widget-kpi-row">
            <span class="widget-kpi tabular">${escapeHtml(formatNumber(state.today, state.decimals))}</span>
            <span class="widget-unit">${escapeHtml(state.unit)}</span>
          </div>
          <p class="widget-goal">${escapeHtml(goalPrefix + formatWithUnit(state.goal, state.unit, state.decimals))}</p>
        </div>

        <div class="ring-wrap" role="img" aria-label="목표 달성률 ${pctRaw}%">
          <svg class="ring-svg" viewBox="0 0 96 96" width="88" height="88" aria-hidden="true">
            <circle class="ring-track" cx="48" cy="48" r="38"/>
            <circle class="ring-arc" cx="48" cy="48" r="38" stroke-dasharray="${circumference.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"/>
          </svg>
          <span class="ring-pct tabular">${pctRaw}%</span>
        </div>
      </div>
      ${detailHtml}
    `;
  }

  function renderTrendWidget() {
    const isMonth = state.period === "30d";
    const rawSeries = isMonth ? state.series28 : state.series7;
    const pointsData = isMonth ? rawSeries.filter((_, idx) => idx % 2 === 1) : rawSeries;

    const sum = rawSeries.reduce((a, b) => a + b, 0);
    const avg = sum / rawSeries.length;
    const maxVal = Math.max.apply(null, rawSeries);
    const minVal = Math.min.apply(null, rawSeries);
    const hitCount = rawSeries.filter((v) => (state.isLimit ? v <= state.goal : v >= state.goal)).length;

    const w = 360;
    const h = 128;
    const padL = 12;
    const padR = 12;
    const padT = 16;
    const padB = 26;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const domainMax = Math.max(maxVal, state.goal) * 1.12;
    const domainMin = Math.min(minVal, state.goal) * 0.78;
    const span = Math.max(domainMax - domainMin, 1);

    const coords = pointsData.map((v, i) => {
      const x = padL + (plotW * i) / Math.max(pointsData.length - 1, 1);
      const y = padT + plotH - ((v - domainMin) / span) * plotH;
      return { x, y, v };
    });

    const linePath = coords
      .map((p, i) => (i === 0 ? "M" : "L") + p.x.toFixed(1) + "," + p.y.toFixed(1))
      .join(" ");

    const areaPath =
      linePath +
      " L" + coords[coords.length - 1].x.toFixed(1) + "," + (padT + plotH).toFixed(1) +
      " L" + coords[0].x.toFixed(1) + "," + (padT + plotH).toFixed(1) + " Z";

    const goalY = padT + plotH - ((state.goal - domainMin) / span) * plotH;

    const ticks = isMonth
      ? [
          { x: padL + 10, label: "4주 전" },
          { x: padL + plotW * 0.34, label: "3주 전" },
          { x: padL + plotW * 0.67, label: "2주 전" },
          { x: w - padR - 4, label: "오늘" }
        ]
      : WEEKDAYS.map((day, i) => ({
          x: coords[i].x,
          label: day
        }));

    const dotsHtml = coords
      .map((p, i) => {
        const isLast = i === coords.length - 1;
        if (isMonth && !isLast && i % 3 !== 0) return "";
        return isLast
          ? `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5" fill="var(--widget-accent)" stroke="#ffffff" stroke-width="2"/>`
          : `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2.7" fill="var(--widget-accent)"/>`;
      })
      .join("");

    const ticksHtml = ticks
      .map((t) => `<text class="chart-tick" x="${t.x.toFixed(1)}" y="${h - 4}">${t.label}</text>`)
      .join("");

    const detailHtml = state.density === "compact"
      ? ""
      : `
        <div class="widget-foot">
          <span>최고 ${escapeHtml(formatWithUnit(maxVal, state.unit, state.decimals))} · 최저 ${escapeHtml(formatWithUnit(minVal, state.unit, state.decimals))}</span>
          <span>목표 ${escapeHtml(formatWithUnit(state.goal, state.unit, state.decimals))}</span>
        </div>
      `;

    return `
      <div class="widget-top">
        <div class="widget-title-group">
          <span class="widget-dot" aria-hidden="true"></span>
          <h2 class="widget-title">${escapeHtml(state.title)} 추이</h2>
        </div>
        <span class="widget-period">${PERIOD_LABELS[state.period]}</span>
      </div>

      <div class="widget-chart-head">
        <div class="widget-chart-kpi">
          <span class="widget-kpi tabular">${escapeHtml(formatNumber(avg, state.decimals))}</span>
          <span class="widget-unit">${escapeHtml(state.unit)}</span>
          <span class="widget-subtag">일평균</span>
        </div>
        <span class="widget-delta tabular">달성 ${hitCount}/${rawSeries.length}일</span>
      </div>

      <div class="chart-canvas" role="img" aria-label="${escapeHtml(state.title)} ${PERIOD_LABELS[state.period]} 추이 차트, 일평균 ${formatWithUnit(avg, state.unit, state.decimals)}">
        <svg class="chart-svg" viewBox="0 0 ${w} ${h}">
          <defs>
            <linearGradient id="one-trend-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="var(--widget-accent)" stop-opacity="0.18"/>
              <stop offset="100%" stop-color="var(--widget-accent)" stop-opacity="0"/>
            </linearGradient>
          </defs>
          <line class="chart-baseline" x1="${padL}" y1="${goalY.toFixed(1)}" x2="${w - padR}" y2="${goalY.toFixed(1)}"/>
          <text class="chart-baseline-label" x="${w - padR}" y="${Math.max(11, goalY - 5).toFixed(1)}" text-anchor="end">목표 ${escapeHtml(formatNumber(state.goal, state.decimals))}</text>
          <path d="${areaPath}" fill="url(#one-trend-grad)"/>
          <path class="chart-line" d="${linePath}"/>
          ${dotsHtml}
          ${ticksHtml}
        </svg>
      </div>
      ${detailHtml}
    `;
  }

  function renderBarWidget() {
    const isMonth = state.period === "30d";
    const items = isMonth
      ? [0, 1, 2, 3].map((wk) => {
          const slice = state.series28.slice(wk * 7, wk * 7 + 7);
          const avg = slice.reduce((a, b) => a + b, 0) / slice.length;
          return { label: (wk + 1) + "주", value: avg };
        })
      : state.series7.map((v, i) => ({ label: WEEKDAYS[i], value: v }));

    const allVals = items.map((d) => d.value);
    const avg = allVals.reduce((a, b) => a + b, 0) / allVals.length;
    const hitCount = items.filter((d) => (state.isLimit ? d.value <= state.goal : d.value >= state.goal)).length;

    const w = 360;
    const h = 128;
    const padL = 16;
    const padR = 16;
    const padT = 18;
    const padB = 26;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const maxVal = Math.max(Math.max.apply(null, allVals), state.goal) * 1.14;

    const slotW = plotW / items.length;
    const barW = Math.min(36, slotW * 0.56);
    const goalY = padT + plotH - (state.goal / Math.max(maxVal, 1)) * plotH;

    const barsHtml = items
      .map((item, i) => {
        const barH = Math.max(4, (item.value / Math.max(maxVal, 1)) * plotH);
        const cx = padL + slotW * i + slotW / 2;
        const x = cx - barW / 2;
        const y = padT + plotH - barH;
        const isHit = state.isLimit ? item.value <= state.goal : item.value >= state.goal;
        const cls = isHit ? "chart-bar-accent" : "chart-bar-muted";
        return `
          <rect class="${cls}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="5"/>
          <text class="chart-tick" x="${cx.toFixed(1)}" y="${h - 4}">${item.label}</text>
        `;
      })
      .join("");

    const detailHtml = state.density === "compact"
      ? ""
      : `
        <div class="widget-foot">
          <span>${state.isLimit ? "상한 안쪽 기간을 강조했어요" : "목표 이상 달성한 기간을 강조했어요"}</span>
          <span>목표 ${escapeHtml(formatWithUnit(state.goal, state.unit, state.decimals))}</span>
        </div>
      `;

    return `
      <div class="widget-top">
        <div class="widget-title-group">
          <span class="widget-dot" aria-hidden="true"></span>
          <h2 class="widget-title">${escapeHtml(state.title)} 비교</h2>
        </div>
        <span class="widget-period">${PERIOD_LABELS[state.period]}</span>
      </div>

      <div class="widget-chart-head">
        <div class="widget-chart-kpi">
          <span class="widget-kpi tabular">${escapeHtml(formatNumber(avg, state.decimals))}</span>
          <span class="widget-unit">${escapeHtml(state.unit)}</span>
          <span class="widget-subtag">${isMonth ? "주평균" : "일평균"}</span>
        </div>
        <span class="widget-delta tabular">달성 ${hitCount}/${items.length}${isMonth ? "주" : "일"}</span>
      </div>

      <div class="chart-canvas" role="img" aria-label="${escapeHtml(state.title)} ${PERIOD_LABELS[state.period]} 막대 차트">
        <svg class="chart-svg" viewBox="0 0 ${w} ${h}">
          <line class="chart-baseline" x1="${padL}" y1="${goalY.toFixed(1)}" x2="${w - padR}" y2="${goalY.toFixed(1)}"/>
          <text class="chart-baseline-label" x="${w - padR}" y="${Math.max(11, goalY - 5).toFixed(1)}" text-anchor="end">목표 ${escapeHtml(formatNumber(state.goal, state.decimals))}</text>
          ${barsHtml}
        </svg>
      </div>
      ${detailHtml}
    `;
  }

  function renderHeatmapWidget() {
    const series = state.period === "7d" ? state.series7 : state.series28;
    const activeDays = series.filter((v) => v > 0).length;
    const hitDays = series.filter((v) => (state.isLimit ? v <= state.goal : v >= state.goal)).length;
    const avg = series.reduce((a, b) => a + b, 0) / series.length;

    let streak = 0;
    for (let i = series.length - 1; i >= 0; i -= 1) {
      if (series[i] > 0) streak += 1;
      else break;
    }

    const headers = WEEKDAYS.map((d) => `<span class="heatmap-weekday" aria-hidden="true">${d}</span>`).join("");
    const cells = series
      .map((v) => {
        let level = 0;
        if (v > 0) {
          const ratio = v / Math.max(state.goal, 1);
          if (ratio >= 1.05) level = 4;
          else if (ratio >= 0.85) level = 3;
          else if (ratio >= 0.6) level = 2;
          else level = 1;
        }
        return `<span class="heatmap-cell" data-level="${level}" aria-hidden="true"></span>`;
      })
      .join("");

    const detailHtml = state.density === "compact"
      ? ""
      : `
        <div class="widget-foot">
          <span>목표 달성 ${hitDays}일</span>
          <span>일평균 ${escapeHtml(formatWithUnit(avg, state.unit, state.decimals))}</span>
        </div>
      `;

    return `
      <div class="widget-top">
        <div class="widget-title-group">
          <span class="widget-dot" aria-hidden="true"></span>
          <h2 class="widget-title">${escapeHtml(state.title)} 기록</h2>
        </div>
        <span class="widget-period">${PERIOD_LABELS[state.period]}</span>
      </div>

      <div class="widget-chart-head">
        <div class="widget-chart-kpi">
          <span class="widget-kpi tabular">${activeDays}</span>
          <span class="widget-unit">일</span>
          <span class="widget-subtag">${series.length}일 중 기록</span>
        </div>
        <span class="widget-delta tabular">연속 ${streak}일</span>
      </div>

      <div class="heatmap-grid" role="img" aria-label="${escapeHtml(state.title)} ${PERIOD_LABELS[state.period]} 달력, ${series.length}일 중 ${activeDays}일 기록">
        ${headers}
        ${cells}
      </div>
      ${detailHtml}
    `;
  }

  function buildSuggestedChips() {
    const preset = PRESETS[state.presetId] || null;
    const list = [];

    if (preset && preset.quickGoal && state.goal !== preset.quickGoal.value) {
      list.push(preset.quickGoal.label);
    } else if (!preset) {
      list.push("목표 올려줘");
    } else {
      list.push(state.density === "compact" ? "자세히 보여줘" : "간단하게 보여줘");
    }

    if (state.chart === "ring") {
      list.push("7일 추이 차트로 바꿔줘");
    } else if (state.chart === "trend") {
      list.push("막대 차트로 바꿔줘");
    } else if (state.chart === "bar") {
      list.push("달력으로 보여줘");
    } else {
      list.push("오늘 링 카드로 돌아가줘");
    }

    const defaultAccent = preset ? preset.defaultAccent : "cobalt";
    const altColor = (preset && preset.altColor) || "초록색으로 바꿔줘";
    const altWidget = (preset && preset.altWidget) || "걸음 수 위젯 만들어줘";

    if (state.phase === "create" && !state.isDefault) {
      list.push(altColor);
    } else if (state.isDefault) {
      list.push(altWidget);
    } else if (state.accent === defaultAccent) {
      list.push(altColor);
    } else {
      list.push(altWidget);
    }

    return list.slice(0, 3);
  }

  function renderChips() {
    const phrases = buildSuggestedChips();
    el.chips.innerHTML = phrases
      .map((phrase) => `<button type="button" class="chip" data-prompt="${escapeHtml(phrase)}">${escapeHtml(phrase)}</button>`)
      .join("");
  }

  function triggerCardAnimation(mode) {
    const card = el.widgetCard;
    card.classList.remove("is-creating", "is-refining");
    if (!mode) return;
    void card.offsetWidth;
    card.classList.add(mode === "create" ? "is-creating" : "is-refining");
  }

  function render(animMode) {
    applyAccentTokens();

    el.stepPill.textContent = state.phase === "create" ? "1. 만들기" : "2. 다듬기";
    el.stepQuote.textContent = "“" + state.lastPrompt + "”";
    el.stageDiff.textContent = state.diffText;
    el.resetBtn.hidden = state.isDefault;

    el.widgetCard.classList.toggle("is-compact", state.density === "compact");

    if (state.chart === "trend") {
      el.widgetCard.innerHTML = renderTrendWidget();
    } else if (state.chart === "bar") {
      el.widgetCard.innerHTML = renderBarWidget();
    } else if (state.chart === "heatmap") {
      el.widgetCard.innerHTML = renderHeatmapWidget();
    } else {
      el.widgetCard.innerHTML = renderRingWidget();
    }

    renderChips();
    triggerCardAnimation(animMode);
  }

  el.form.addEventListener("submit", function (event) {
    event.preventDefault();
    const value = el.input.value;
    handlePrompt(value);
    if (value.trim()) {
      el.input.value = "";
    }
  });

  el.chips.addEventListener("click", function (event) {
    const btn = event.target.closest(".chip");
    if (!btn) return;
    const promptText = btn.getAttribute("data-prompt") || "";
    el.input.value = "";
    handlePrompt(promptText);
  });

  el.resetBtn.addEventListener("click", function () {
    el.input.value = "";
    resetToDefault();
    el.input.focus();
  });

  render(null);

  const install = document.querySelector('.install');
  const download = document.getElementById('install-download');
  const status = document.getElementById('install-status');

  function detectPlatform() {
    const ua = navigator.userAgent || '';
    if (/android/i.test(ua)) return 'android';
    if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
    if (/macintosh|mac os x/i.test(ua)) return 'macos';
    if (/windows/i.test(ua)) return 'windows';
    return null;
  }

  const currentOs = detectPlatform();
  if (currentOs) {
    const matchingCard = document.querySelector(`.platform-card[data-platform="${currentOs}"]`);
    if (matchingCard) matchingCard.classList.add('is-current');
    const matchingLink = document.querySelector(`.install-link[data-os="${currentOs}"]`);
    if (matchingLink) matchingLink.classList.add('is-recommended');
  }

  async function hydrateReleaseLinks() {
    if (['127.0.0.1', 'localhost'].includes(location.hostname)) return;
    try {
      const res = await fetch('https://api.github.com/repos/loopy-lim/one/releases?per_page=1', {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (!res.ok) return;
      const releases = await res.json();
      const latest = Array.isArray(releases) ? releases[0] : null;
      if (!latest || !Array.isArray(latest.assets)) return;
      const pick = (pattern) =>
        latest.assets.find((asset) => pattern.test(asset.name) && asset.browser_download_url);
      const map = {
        macos: pick(/aarch64\.dmg$/i) || pick(/\.dmg$/i),
        windows: pick(/(?:setup\.exe|\.msi)$/i),
        android: pick(/\.apk$/i),
      };
      Object.entries(map).forEach(([os, asset]) => {
        if (!asset) return;
        const cardBtn = document.querySelector(`.platform-cta[data-asset="${os}"]`);
        if (cardBtn) {
          cardBtn.href = asset.browser_download_url;
          cardBtn.setAttribute('download', '');
        }
        const menuLink = document.querySelector(`.install-link[data-os="${os}"]`);
        if (menuLink) {
          menuLink.href = asset.browser_download_url;
          menuLink.setAttribute('download', '');
        }
      });
    } catch {
      // Keep default release page links when GitHub API is unreachable.
    }
  }
  void hydrateReleaseLinks();

  install.addEventListener('toggle', async () => {
    if (!install.open) return;
    if (!['127.0.0.1', 'localhost'].includes(location.hostname)) return;
    download.hidden = true;
    status.textContent = '로컬 테스트 APK를 확인하고 있어요.';
    try {
      const response = await fetch(download.href, { method: 'HEAD', redirect: 'error', cache: 'no-store' });
      if (!response.ok || response.headers.get('content-type') !== 'application/vnd.android.package-archive') {
        throw new Error('APK unavailable');
      }
      const size = Math.ceil(Number(response.headers.get('content-length')) / 1048576);
      download.textContent = `Android 테스트 APK 내려받기 (${size} MB)`;
      status.textContent = '로컬 개발 서명 APK를 바로 내려받을 수 있어요.';
      download.hidden = false;
    } catch {
      status.textContent = 'macOS · Windows · Android · iOS에서 사용할 수 있습니다.';
    }
  });
  document.addEventListener('click', (event) => {
    if (!install.contains(event.target)) install.open = false;
  });
  document.addEventListener('keydown', (event) => {
    if (install.open && event.key === 'Escape') {
      install.open = false;
      install.querySelector('summary').focus();
    }
  });
})();
