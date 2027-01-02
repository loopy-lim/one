export const sourceLabels = [
  ["daily", "일상 기록"],
  ["github", "GitHub"],
  ["health_connect", "Health Connect"],
  ["healthkit", "HealthKit"],
  ["usage", "API 사용량"],
] as const;

const topics: Record<string, RegExp> = {
  github: /github|깃허브|깃헙|깃허부|커밋|저장소/,
  usage: /openrouter|오픈라우터|api사용량|api비용|ai한도|ai잔여/,
  subscriptions: /구독한도|구독잔여/,
  codex: /chatgpt|챗지피티|챗gpt|codex|코덱스/,
  ai: /(?:^|[^a-z])(?:open)?ai(?![a-z])|에이아이|베타|개인서버|클라우드api|ollama|올라마/,
  healthkit: /healthkit|헬스킷|애플건강/,
  health_connect: /healthconnect|헬스커넥트|건강|걸음|수면/,
  appearance: /다크모드|라이트모드|화면|앱테마|앱색|차트색|포인트색/,
  security: /보안|인증정보|api키|에이피아이키|비밀번호|토큰/,
  advanced: /개인정보|고급설정/,
  daily: /일상기록/,
  rules: /목표와예외|예외규칙/,
};

function normalize(text: string) {
  return text.toLowerCase().replace(/[\s.,?!。？！]/g, "");
}

export function subscriptionProvider(text: string) {
  const input = normalize(text);
  if (/gemini|제미나이/.test(input)) return "gemini";
  if (/claude|클로드/.test(input)) return "claude";
  if (topics.codex!.test(input)) return "codex";
}

export function setupDestination(text: string): { page?: string } | undefined {
  const input = normalize(text);
  if (
    (subscriptionProvider(input) || input.includes("구독")) &&
    /한도|잔여|남은|얼마나남|사용량|쿼터|quota|limits?/.test(input) &&
    !/https?:|openrouter|오픈라우터|api(?!로)|직접기록|직접입력|제목/.test(input)
  )
    return { page: "subscriptions" };
  if (!input || /위젯|제목|배치|카드|달력|그래프|링|원형|히트맵|숫자|추이|추세/.test(input)) return;
  if (/만들|그려|요약|목표\d|\d+일|연결해(?:서|주고)|연결하고(?!싶)/.test(input)) return;
  if (
    /^(?:앱|화면|앱화면)?(?:을|를)?(?:다크|라이트)모드(?:로|를)?(?:바꿔|켜|꺼|해|전환해)?(?:줘|주세요|요)?$/.test(
      input,
    )
  )
    return { page: "appearance" };
  if (
    /^(?:앱)?(?:로그인|설정|세팅|계정연결)(?:화면)?(?:하고싶어|해줘|열어줘|보여줘|하기)?요?$/.test(
      input,
    )
  )
    return {};
  if (!/로그인|login|signin|연결|설정|세팅|권한|열어|(?:화면|앱테마|앱색).*바꿔/.test(input))
    return;
  const page = Object.keys(topics).find((key) => topics[key]!.test(input));
  if (page) return { page };
}

export function matchesSetting(query: string, row: { id: string; name: string; hint: string }) {
  const input = normalize(query);
  if (!input) return true;
  const destination = setupDestination(query);
  if (destination?.page) return destination.page === row.id;
  if (normalize(`${row.name} ${row.hint}`).includes(input)) return true;
  if (/^(로그인|login|계정)/.test(input))
    return row.id === "github" || row.id === "security" || row.id === "codex";
  return topics[row.id]?.test(input) ?? false;
}
