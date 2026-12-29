export function creationError(cause: unknown, pasted = false) {
  if (cause && typeof cause === "object" && "code" in cause && typeof cause.code === "string") {
    const status = /^codex_http_([3-5]\d\d)$/.exec(cause.code)?.[1];
    if (status) {
      if (status === "403")
        return "이 계정에서 Codex 요청이 거부됐어요. 이용 권한을 확인해 주세요. (HTTP 403)";
      if (status.startsWith("5"))
        return `Codex 서버 오류예요. 잠시 후 다시 보내 주세요. (HTTP ${status})`;
      return `Codex가 요청을 처리하지 못했어요. (HTTP ${status})`;
    }
  }
  const message = cause instanceof Error ? cause.message : String(cause);
  if (/무료 베타 AI 한도/.test(message))
    return "오늘 무료 사용량을 다 썼어요. 내일 다시 시도하거나 AI 없이 직접 만들어 보세요.";
  if (/429|요청 한도/.test(message)) return "요청 한도에 도달했어요. 잠시 후 다시 시도해 주세요.";
  if (/401|403|expired|재로그인|다시 로그인|이용 권한/.test(message))
    return "설정에서 AI 로그인 상태와 이용 권한을 확인해 주세요.";
  if (/timeout|timed out|시간을 초과/i.test(message))
    return "응답이 늦어 요청을 중단했어요. 잠시 후 다시 보내 주세요.";
  if (/network|fetch failed|failed to fetch|네트워크|연결하지 못|서버 오류|ECONN/i.test(message))
    return "서버에 연결하지 못했어요. 인터넷 연결과 설정의 서버 주소를 확인해 주세요.";
  if (pasted)
    return "붙여넣은 내용을 읽지 못했어요. 응답의 { } 안팎이 잘리지 않게 JSON 전체를 복사해 주세요.";
  if (/연결되지 않은 지표/.test(message))
    return "연결된 데이터에서 해당 지표를 찾지 못했어요. 사용할 서비스를 확인해 주세요.";
  if (/위젯 형식 오류|디자인 요소|자유 디자인|자유 배치/.test(message))
    return "위젯 형식이나 배치를 적용하지 못했어요. 기본 카드로 다시 요청해 주세요.";
  if (/JSON|모델 응답|생성을 마치지|응답이 중단|설정을 받지/.test(message))
    return "AI 응답을 위젯으로 바꾸지 못했어요. 원하는 기록과 버튼을 한 문장으로 다시 보내 주세요.";
  if (
    message === "새 연결은 새 대화에서 만들어 주세요." ||
    message === "새 기록의 버튼과 단위를 지정한 뒤 공유 여부를 선택해 주세요."
  )
    return message;
  return "미리보기를 만들지 못했어요. 이름과 기록 방식을 확인하고 다시 시도해 주세요.";
}
