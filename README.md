# One

One은 개인 데이터 기록이 쌓일수록 위젯 구성을 스스로 제안하고 업그레이드하는 대시보드 앱이다. SQLite 기반 Rust 코어(`one-core`)와 단일 소스 UI(`@one/app-ui`) 위에서 Desktop(Tauri)과 Mobile(Android, iOS)을 함께 구동한다.

연결 방법은 [one.ll3.kr/connect.html](https://one.ll3.kr/connect.html)에서 기록과 키가 기기를 떠나는지 기준으로 비교하고 앱에서 누를 순서를 확인할 수 있다. 화면의 문구와 단계는 `@one/app-ui`의 실제 라벨을 따르므로 앱 라벨이 바뀌면 `apps/site/connect.html`을 함께 갱신한다.

## 동작 방식

데이터 소스를 연결하거나 기록이 누적되면 엔진이 성장 이벤트를 평가해 `인박스`에 점선 드래프트 카드를 올린다. 사용자가 `보드에 추가`를 선택한 위젯만 `보드`에 실선 카드로 고정된다.

| 단계 | 조건 | 제안 내용 |
|---|---|---|
| Stage 1 | 소스 연결 | 시작 위젯 제안 (`MetricStatCard`, `PeriodComparisonBar`, `ActivityHeatmap`, `ProgressRing`) |
| Stage 2 | 지표 14일 누적 | 활성 `MetricStatCard`를 `TrendAgainstBaseline`으로 교체하는 `patch_pending` 업그레이드 제안 |
| Stage 3 | 두 도메인 교차 또는 이상치(`\|z\| >= 2.0`) | 상관 산점도(`CorrelationScatter`) 또는 1-tap 정책 조정 버튼이 달린 이상 알림(`ActionAlertBanner`) 제안 |
| Stage 4 | 월간 회고 실행 | 최근 30일 지표를 묶은 월간 회고 뷰 합성 |

- 보드의 `버전 기록`에서 이전 디자인을 확인하고 원하는 버전을 복원한다. 예를 들어 v3에서 v1을 복원하면 v4가 생기며, v2와 v3도 기록에 남는다. 미리보기는 현재 데이터로 그리며, 복원해도 데이터 원본이나 계정 설정은 바뀌지 않는다.
- 인박스에서 `목표/예외 정책`을 저장하거나 `이 패턴 제안 끄기`를 선택하면 이후 트리거와 컴파일러 요약에 반영된다.
- 자동 제안은 주간 3건, 이상 알림은 일간 3건으로 상한을 제한한다.
- 외부 OS 위젯 표면에는 `MetricStatCard`, `ProgressRing`, `ActivityHeatmap` 3종만 허용한다.

## 내 기록으로 시작하기

1. 보드가 비어 있으면 `만들기`가 먼저 열린다. `할 일 목록`·`메모`·`횟수 세기`·`타이머`는 AI에 보내지 않고 바로 미리 볼 수 있다. 다른 기록은 “물 마시기”처럼 입력해 보내거나 `AI 없이 직접 만들기`에서 이름과 기록 방식을 정한다. 미리보기를 확인한 뒤 `보드에 추가`한다.
2. `+0.25L`로 한 잔을 더하거나 `직접 입력`으로 오늘의 합계를 고친다. 기기 날짜가 바뀌면 오늘의 수치는 0부터 시작하고 이전 기록은 남는다.
3. 보드 오른쪽 위 `+`는 `만들기` 채팅을 연다. 옆의 인박스 아이콘에서는 새 제안을 확인한다. GitHub, API 사용량, Health Connect는 연결한 화면에서 미리보기를 보고 `보드에 추가`한다. 이미 추가한 기본 카드는 `보드에서 보기`로 연다.
4. `만들기` 입력창에 “물 하루 2.5리터 마실래”, “내 깃허브 활동 보여줘”, “매일 만 보 걷고 싶어”처럼 입력한다. 처음 쓰는 일상 기록은 샘플 없이 시작한다. 서비스가 필요하면 연결 화면으로 이동하고, 연결이 끝나면 요청한 위젯을 미리 보여 준다. 로그인, 권한 승인, 보드 추가는 직접 결정한다.

기본 물 마시기·독서 위젯은 기록 전에는 목표를 크게 보여주고, 기록을 시작하면 현재 값과 남은 양을 보여준다. 목표를 채우면 완료 표시로 바뀐다. 최근 7일 중 3일 이상 기록하면 날짜별 막대와 목표 달성 일수가 나타난다. 직접 입력으로 값을 고치면 표시도 다시 계산한다. 직접 지정한 캔버스나 배치는 바꾸지 않는다. 이 변화는 기기에서 계산하며 AI 연결이나 인박스 승인이 필요 없다.

## 로그인과 설정 찾기

One 자체 계정은 필요 없다. `설정` 맨 위에서 서비스 이름, 로그인, 다크 모드 등을 검색할 수 있다. `만들기`의 첫 요청에도 “깃허브 로그인하고 싶어”, “AI 설정해 줘”, “다크 모드로 바꿔 줘”라고 입력하거나 키보드로 받아쓸 수 있다. `설정 열기`가 표시되면 One은 해당 요청을 AI로 보내지 않고 설정 화면만 연다. `보내기`라면 일반 위젯 요청으로 처리되므로 비밀번호나 인증 코드는 입력하지 않는다.

## Android에서 Codex 연결하기 (실험 기능)

`설정 → ChatGPT → ChatGPT로 로그인`을 누르면 기기 코드가 발급된다. `OpenAI에서 승인`으로 공식 페이지(`https://auth.openai.com/codex/device`)를 열고 본인이 방금 요청한 코드만 입력한 뒤 One으로 돌아온다. ChatGPT 보안 설정에서 기기 코드 로그인이 허용되어야 하며, 조직 계정은 관리자 승인이 필요할 수 있다. 이 코드는 다른 사람에게 공유하지 않는다.

연결 후 `Codex에 전송`이 보이면 위젯 요청은 One 베타 서버를 거치지 않는다. Android에서 [Codex의 기기 코드 절차](https://github.com/openai/codex/blob/main/codex-rs/login/src/device_code_auth.rs)와 ChatGPT의 Codex Responses 경로를 사용하는 비공식 클라이언트 구현이다. 별도 PC나 API 키는 필요하지 않다. 공개 API 호환성을 보장하는 방식이 아니며 계정 권한·모델 지원·서비스 변경에 따라 실패할 수 있다. 위젯 생성에만 적용되고 기존 자동 제안 설정과 사용량 조회는 별개다.

`설정 → ChatGPT → 이 기기에서 연결 해제`로 이 기기에 저장된 인증을 삭제한다. 서버에서 계정 세션 전체를 해지하지는 않는다. 기존 AI 설정은 유지되므로 연결 해제 후 보내기 전에 전송 대상을 확인한다.

## 대화로 위젯 만들고 수정하기

`AI 없이 직접 만들기`에서는 숫자·목록·메모·날짜·완료 체크·타이머를 선택한다. 숫자는 단위와 목표를 정하고 증감 버튼을 5개까지 추가할 수 있다. 연필로 버튼 이름을 수정하고 디자인을 바꾼다. 직접 만든 초안은 기기 모드에서 시작한다.

보드의 `+`로 만들기를 연다. “물 마시기랑 독서, 커피 같이 보여줘”라고 보내면 채팅에 세 지표가 한 위젯으로 나타난다. 저장 전에는 “커피 빼줘”, “집중도 추가해줘”, “최근 30일로 바꿔줘”처럼 이어서 수정할 수 있다. 각각의 위젯이 필요하면 “따로 만들어줘”라고 하거나 처음부터 “물, 메모, 타이머 각각 만들어줘”처럼 요청한다. `추가하고 다음`은 현재 위젯만 저장하고, `건너뛰기`는 저장하지 않고 다음 초안을 보여 준다.

`여러 지표 묶기`에서도 지표 2~4개를 선택해 `한 위젯에` 또는 `각각 만들기`로 미리 볼 수 있다. 지표가 부족하면 일상 기록이나 GitHub 설정을 열고, 연결한 뒤 왼쪽 위 `여러 지표 묶기`로 돌아온다. 채팅 미리보기의 `위젯 편집`을 누르면 `직접 수정`으로 이름과 버튼을 바꾸거나 `대화로 수정`에서 요청을 이어간다. 숫자 기록은 계수기와 펀치 티켓으로, 목록·날짜·메모는 메모지로 꾸밀 수 있다. 보드에서 `더보기`나 `항목 편집`은 기록을 다룬다. 제목만 바꿀 때는 `⋯ → 이름 변경`에서 바로 저장한다. 묶음 카드의 `오늘 기록`에서 일상 지표를 고르면 값을 더하거나 오늘 합계를 직접 바꿀 수 있다. 기간 합계를 덮어쓰지 않는다.

예를 들어 `도예 작업 목표 100g, "한 스푼" +12.5g, "덜기" -3g 버튼과 초기화`를 보내고, `왼쪽에 링 오른쪽에 숫자 아래에 날짜`로 배치를 바꿀 수 있다. 미리보기의 버튼은 체험용이다. 기존 위젯을 수정하면서 눌러 보거나 위젯을 보드에 추가해도 체험 값은 남지 않는다. 새 위젯은 이름이 같아도 기록을 따로 시작한다. 이름·단위·종류와 일별/시간별 방식이 같은 위젯이 있으면 해당 기록을 골라 공유할 수 있다. 이전 버전에서 이미 공유하던 기록은 유지된다.

- `activity`는 항목 이름과 단위, 최대 6개의 버튼을 정의한다. `add`는 증가·차감, `set`은 오늘 합계 지정, `input`은 직접 입력이다. 수치는 소수 둘째 자리까지 지원한다. `버튼을 위로`로 위치를 바꿀 수 있다. Android 홈은 첫 동작이 더하기·차감 또는 완료일 때 바로 기록할 수 있다. 타이머에는 시작과 정지를 번갈아 표시한다.
- 목록·메모·날짜는 항목을 추가하고 수정하거나 삭제한다. 목록 숫자는 미완료 항목 수다. 완료 상태는 일별로 기록한다. 타이머를 시작한 뒤 앱을 닫아도 시작 시각은 남고, 정지할 때 경과 시간을 그날의 분 단위 합계에 더한다.
- 보드에서 `최근 기록`을 열거나 `마지막 기록 취소`로 직전 변경을 되돌린다. 공유한 기록은 취소도 함께 반영된다. `버전 기록`에서 디자인과 버튼을 복원해도 기록 값은 바뀌지 않는다. 업데이트 이전에 저장한 값은 유지하지만 당시의 버튼 이력은 소급해 만들지 않는다.
- `반죽 목표 30g, +5g 버튼, 10g 이상이면 초록색으로 표시하고 알림`처럼 쓴다. 기간 합계·평균, 목표 대비 비율과 기준값 비교를 지원한다. 조건이 충족되면 강조점과 문구를 표시한다. 알림은 앱에서 조건이 거짓에서 참으로 바뀔 때 표시하며 잠금 화면 푸시가 아니다. `조건 해제`로 없앨 수 있다.
- `최근 3시간 필름 2장씩 기록`처럼 시간 범위(1~168시간)를 지정하면 각 입력을 별도 사건으로 기록하고 최근 합계를 표시한다. 일별 기록과는 분리되며 `set`은 지원하지 않는다. 외부 서비스의 실제 사용량을 측정하는 기능은 아니다. 외부 값은 연결된 지표나 승인한 숫자 API에서만 가져온다. 승인한 API는 보드에서 직접 새로고침할 수 있다. 앱은 실행 중 5분마다 설정한 갱신 주기(수동·2시간·6시간·하루)가 지났는지 확인한다.

받아쓰기를 지원하는 휴대폰에서는 요청 칸을 누르고 키보드의 마이크로 말한 다음 문장을 확인하고 `보내기`를 누른다. 보드에 물 마시기를 추가한 뒤라면 “물 마시기 목표 2리터로 만들어 줘”로 AI 없이도 미리보기를 만들 수 있다. “물 한 잔 마셨어”처럼 말해도 기록은 저장되지 않는다. 마신 양은 보드에서 기록한다. 음성 인식과 마이크 권한은 One이 아니라 키보드의 설정과 개인정보 처리 방침을 따른다.

`만들기`에서 연결한 모델이나 외부 AI와 대화를 시작한다. 기존 지표를 사용하려면 `설정 → 데이터 연결`에서 데이터를 연결한 뒤 대화에서 “AI 잔여 한도를 링으로 보여줘”라고 요청한다. 미리보기를 보며 “숫자로 바꿔줘”, “최근 30일로 해줘”처럼 이어서 수정한다. `보드에 추가`를 눌러야 저장된다. 기존 카드는 `보드 → 카드의 ⋯ → 대화로 수정 → 수정 적용`으로 같은 지표와 자리를 유지하며 교체한다. 이전 디자인은 버전 기록에서 복원할 수 있다. 추세·상관관계는 앱에서만 표시된다.

- AI 연결 전에는 기기에서 간단한 한국어 요청을 규칙으로 처리한다. `AI 연결`에서 모델을 설정하면 자연어로 기록 동작과 디자인을 함께 요청할 수 있다. 모델은 위젯 설정만 제안할 수 있고 임의의 코드를 실행할 수 없다.
- 미리보기에서 연필 아이콘(`직접 수정`)을 누르면 AI를 호출하지 않고 제목·링 목표·버튼 이름·변화량을 고칠 수 있다. `미리보기에 반영`한 뒤 보드에 저장한다. 무료 베타는 개인 PC 없이 사용하며 `설정 → 베타 AI 및 서버`를 열기만 해서는 활성화되지 않는다.
- `만들기`에서 `AI 연결` 또는 연결된 AI 이름을 펼치고 `외부 AI 복사`를 누른다. 이 방법은 ChatGPT 구독으로 One에 로그인하는 기능이 아니다. 안내문을 공유하거나 복사해 Claude, ChatGPT, Gemini 등에 보내고 응답 JSON을 붙여넣는다.

AI 안내문에는 이번 요청, 최근 대화 최대 6회, 현재 위젯의 제목과 설정, 연결된 지표의 키·이름·단위·기본 집계 방식이 포함된다. 원본 기록이나 소스 키는 넣지 않는다. 대화에 직접 적은 내용은 전송되므로 비밀키를 입력하지 않는다.

응답 예시: `{"title":"커밋 달력","metric":"github.commits.daily","aggregation":"sum","days":30,"chart":"calendar"}`. `stat`, `stats`(첫 지표 외에 `extraMetrics`로 1~3개 추가), `calendar`, `ring`(`goal` 필요, 0보다 크고 4,294,967,295 이하의 수), `trend`, `scatter`(다른 지표 `compare` 필요)를 지원한다. 추세와 상관관계는 14일 이상이어야 한다. Rust 코어가 연결 상태와 형식을 검증하고 로컬 템플릿으로 미리보기를 만든다. 자동 생성 제안은 대화와 별개로 인박스에서 승인한다.

## 홈 화면에 추가하기

모바일 하단 `홈 위젯`에서 카드 오른쪽 위의 집 모양 추가 아이콘을 누른다. 연결된 카드는 파란 체크로 표시된다. 카드 본문을 누르면 보드에서 원본을 연다. 여러 카드를 동시에 표시할 수 있다. 홈 화면에는 기기를 보는 다른 사람도 읽을 수 있는 정보만 올린다.

- Android: 런처의 추가 창을 확인한다. 빈 One 위젯이 있으면 그 자리를 먼저 사용한다. 추가 창을 지원하지 않는 런처에서는 홈 화면을 길게 눌러 `위젯 → One`으로 빈 위젯을 추가하고 앱에서 카드를 다시 선택한다.
- iOS: 홈 화면을 길게 누르고 `편집 → 위젯 추가 → One`에서 크기를 선택한다. 각 위젯을 길게 눌러 `위젯 편집 → 표시할 카드`를 고른다. 서명 시 앱과 확장에 같은 App Group `group.kr.ll3.one.widget`이 필요하다.
- 연결된 카드를 길게 누르거나 파란 체크를 눌러 관리 메뉴를 연다. `새로고침`은 해당 카드만 갱신한다. `연결 해제`는 해당 카드의 홈 표시 데이터만 지운다. 위젯 자리 자체는 홈 화면에서 제거한다. 마지막 카드의 표시를 중지하면 갱신 예약도 취소된다.
- 백그라운드에서 여러 GitHub 카드는 한 번 수집한 데이터를 나눠 쓴다. 네트워크 오류가 발생해도 로컬 기록을 사용하는 다른 카드는 갱신된다.

앱에서 기록이 바뀌면 카드를 다시 보낸다. Android WorkManager와 iOS 앱 새로 고침은 약 2시간 간격으로 갱신을 요청하며 실행 시각은 OS가 정한다. GitHub와 OpenRouter는 해당 소스의 실제 연결과 자동 동기화가 모두 켜진 경우에만 새 기록을 조회한다. 통신 실패 시 이전 표시를 유지한다. 건강 기록은 백그라운드 읽기 권한을 요청하지 않고 앱에서 수집한 데이터만 다시 집계한다. 위젯에 표시되는 날짜는 마지막 기록일이며, 앱의 토큰이나 원본 DB는 위젯에 공유하지 않는다.

Android에서 일상 홈 위젯 하단 버튼을 누르면 앱을 띄우지 않고 오늘 값에 더한다. 물은 0.25 L, 독서는 15분, 집중은 25분, 커피는 1잔, 습관은 1회다. 위젯 본문을 누르면 보드 순서는 그대로 두고 해당 카드로 이동한다. 외부 데이터 조회에 실패하면 홈 위젯에 `갱신 실패 · 이전 값`을 표시하고, 다음 갱신에 성공하면 표시를 지운다. 잘못 눌렀다면 보드의 `마지막 기록 취소`로 되돌리거나 `직접 입력`에서 오늘 합계를 고친다.

### 대화로 레이아웃 배치하기

보드의 `⋯ → 디자인`에서 7가지 스타일과 기본 카드를 미리 보고 `수정 적용`으로 저장한다. `대화로 수정`에서는 AI 없이도 행·열 배치를 바꿀 수 있다. 임의의 색과 좌표는 캔버스가 필요하다. 직접 드래그하는 편집기는 아니다.

숫자·링·달력 카드에서 `왼쪽에 숫자, 오른쪽에 그래프를 크게` 또는 `위에 그래프 아래에 숫자와 증감`처럼 요청한다. 직접 배치하려면 `배치: 숫자, 차트×2 / "이번 달", 증감, 날짜`처럼 입력한다. 쉼표는 같은 행, `/`는 다음 행, `×2`는 같은 행의 다른 기본 칸보다 두 배 넓은 칸을 뜻한다. `기본 배치`로 원래 템플릿을 복원할 수 있다.

AI는 행과 열에 맞출 필요 없이 `canvas`의 360×200 좌표 공간에 요소를 자유롭게 배치한다. 배경색 `background`와 순서대로 그릴 `layers`를 지정한다. 각 요소는 `kind`, 위치와 크기(`x`, `y`, `w`, `h`), `color`(#RRGGBB)를 갖는다. 숫자·단위·증감률·날짜·선·막대·링(`value`, `unit`, `delta`, `date`, `line`, `bars`, `ring`)은 기록에 따라 갱신된다. 문구(`text`)와 도형(`rect`)도 지원하며 적용한 문구는 홈 화면에도 표시된다. 기존 행 기반 `layout`도 읽을 수 있다. 렌더링 비용을 제한하기 위해 카드당 요소는 최대 128개다.

## API 비용과 AI 잔여 한도

`설정 → 데이터 연결 → API 사용량`에서 연결하면 인박스에 일일 비용 그래프와 잔여율 링을 제안한다. 보드에 추가한 뒤 하단 `홈 위젯`에서 각각 홈 화면에 추가한다. 자연어 요청이나 외부 AI 안내문에서도 `usage.api.cost.daily`(USD), `usage.ai.quota.remaining`(%)을 사용할 수 있다.

- `샘플 연결`은 7일치 예시이며 실제 과금이나 구독 정보가 아니다.
- `직접 입력`은 서비스에서 확인한 하루 비용과 남은 한도 비율을 저장한다. UTC 날짜별로 마지막 입력이 남는다. ChatGPT·Claude 구독 계정에 자동으로 접근하지 않는다.
- `OpenRouter 연결`은 지출 상한을 설정한 키가 필요하다. [공식 API](https://openrouter.ai/docs/api/reference/limits)의 `GET /api/v1/key`에서 `usage_daily`와 `limit_remaining / limit × 100`을 읽는다. 키의 한도는 계정 전체 잔액이나 모델 호출 횟수가 아니다. 무제한 키는 잔여율을 계산할 수 없어 연결하지 않는다. 자동 동기화는 기본값이 꺼져 있으며 켜면 앱을 열 때와 해당 홈 위젯 갱신 시 조회한다.

사용량 연결에 승인한 키는 OpenRouter 조회에 쓴다. 해당 키를 변경·해제하면 이전 키의 기록을 지운다. 위젯에는 표시 데이터만 전달되며, 성장 컴파일러를 사용하면 다른 연결 지표처럼 사용량 요약도 전송된다.

## 성장 컴파일러

`설정 → 베타 AI 및 서버`에서 세 가지 연결 방식을 전환한다. 처음에는 `One 베타 AI`가 선택되어 있지만 `무료 베타 AI 켜기`를 누르기 전에는 연결하지 않는다. 서버와 모델을 바꾸거나 자동 제안을 켜려면 `고급`을 펼친다.

- `One 베타 AI` (`managed`): 무료 공개 베타 기간 동안 별도 API 키 없이 `https://api.one.ll3.kr/v1` 프록시 서버(`apps/api`)를 통해 대화형 위젯 디자인을 사용한다. 일일 무료 호출 한도를 적용하며 원본 일일 기록은 전송하지 않는다.
- `개인 서버` (`local`): 휴대폰 로컬 서버나 개인 PC의 OpenAI 호환 주소를 사용한다. `http://192.168.0.7:1234`처럼 호스트만 적으면 `/v1`을 자동으로 붙인다. API 키는 비워 둘 수 있다.
- `클라우드 API` (`byok`): 본인 API 키로 외부 OpenAI 호환 모델을 호출한다. API 키 입력이 필요하다.

주소는 `GET /models`와 `POST /chat/completions`에 응답하는 OpenAI 호환 서버라면 어느 것이든 된다(llama.cpp `llama-server`, llama-swap, LM Studio, Ollama). 모델 이름은 그 서버 모델 목록의 id다. 저장 뒤 `연결 확인`으로 `서버가 응답했습니다 · 모델 N개`가 뜨는지 먼저 확인한다. 폰에서 PC의 LAN 포트로 직접 접근할 수 없으면 Tailscale 같은 VPN 주소(`https://…`)를 주소로 쓴다.

컴파일러 동작 규칙은 다음과 같다.

1. 모델에는 원시 기록을 보내지 않는다(`rawTelemetryIncluded: false`). 연결된 지표의 누적 일수, 최신 값, 7일 평균, 현재 보드 상태, 사용자 정책 요약만 전달한다.
2. `위젯 자동 제안` 스위치를 켜면 성장 이벤트가 발생할 때 `/v1/chat/completions`로 새 위젯(`proposed`)이나 업그레이드(`patch_pending`)를 자동 요청한다.
3. 모델이 반환한 JSON은 Rust 엔진이 스키마, 지표 키, 데이터 바인딩, OS 위젯 허용 범위를 검증한다. 검증에 실패하면 오류 사유를 모델에 돌려보내 1회 수정 요청을 수행한다.
4. 앱은 API 주소에 묶인 AES-GCM 암호문을 SQLite에 보관한다. 기기 키는 Android Keystore, iOS Keychain, 데스크톱은 IndexedDB의 내보낼 수 없는 WebCrypto 키로 관리한다. 기존 평문 키는 시작할 때 변환하며 실패하면 사용을 차단하고 다음 시작 때 재시도한다. HTTP 주소에서는 키를 사용할 수 없다. `설정 → 화면 → 기본 차트 색상` 선택도 같은 저장소에 보관된다.

### 대화에서 새 API 연결하기

연결된 데이터가 없어도 `만들기`에서 서비스와 원하는 값을 설명할 수 있다. 내부 모델과 외부 AI 모두 같은 형식으로 질문하거나 연결을 제안한다. 기기 프리셋은 API를 찾아내지 않는다. API 문서를 확인할 수 없으면 공개 문서나 민감 정보를 지운 응답 예시를 제공한다. **키는 대화나 URL에 넣지 않고** 앱이 표시하는 승인 카드에서만 입력한다.

```json
{"connection":{"name":"주문액","unit":"USD","baseUrl":"https://orders.example.org/v2","path":"/orders?range=today","field":"data.*.cents","reduce":"sum","scale":0.01,"auth":"x-api-key","intervalMinutes":120},"recipe":{"title":"오늘 주문액","metric":"$api","days":7,"aggregation":"latest","chart":"stat"}}
```

위 주소는 형식 예시다. 공식 도메인, 전체 경로와 조회 권한을 직접 확인한다. GET이라고 해서 서비스가 부작용이나 비용이 없음을 보장하지 않는다. 미리보기 전에 각 주소, 계산식과 데이터 요청 횟수 상한을 검토한다. OAuth 승인과 토큰 갱신 요청은 이 횟수와 별도다. 보드 추가를 확정해야 연결과 암호화 인증, 하루의 마지막 값, 디자인을 함께 저장한다. `설정 → 보안`에서 수동 갱신·연결 해제·키 삭제가 가능하다. 해제해도 기존 기록은 남는다.

데이터 조회는 공개 HTTPS GET, 응답당 JSON 1 MiB 이하, 인증 없음·Bearer·x-api-key·브라우저 OAuth·OAuth 기기 인증, 버전 헤더를 지원한다. `field`는 점으로 구분하며 배열 인덱스와 `*`를 지원한다. `reduce`는 single/sum/avg/min/max, 계산은 집계값 × scale + offset이다. 임의 코드는 실행하지 않는다. 자동 갱신은 끄거나 2·6·24시간을 선택한다. 앱 시작 및 해당 홈 위젯의 OS 예약 실행 시 간격을 확인하며 정확한 시각은 보장하지 않는다.

### OAuth 앱 자동 연결

사용자가 직접 클라이언트 ID를 발급하는 대신 One이 배포 시 등록된 앱 → 기기에 보관한 등록 정보 → 서비스의 공개 동적 등록 순으로 찾는다. 주소가 서로 다르면 확인 스위치를 켜야 한다. 로그인을 누르기 전에는 등록하지 않는다. 본인이 이미 등록한 앱을 쓰려면 `고급 · 직접 등록한 앱 사용`을 연다. 비밀 키나 인증 코드는 대화에 넣지 않는다.

AI는 공식 인증 서버만 알면 `auth: "oauth"`, `oauth: {"issuer":"https://accounts.example.org","scope":"metrics.read"}`를 제안할 수 있다. `로그인 정보 확인`은 RFC 8414 또는 OpenID Connect 공개 문서를 읽고 권한 요청·토큰 주소를 표시한다. 브라우저 PKCE를 우선하고 기기 코드도 지원한다. 로그인 시 공개 클라이언트(`none`)와 요청한 인증 방식을 명시적으로 지원하는지 확인한 뒤, 발급자와 같은 호스트의 공식 `registration_endpoint`에만 RFC 7591 등록을 요청한다. 등록에는 앱 이름, 인증 방식, 권한 범위, 필요한 경우 고정 콜백이 포함된다. 등록된 공개 ID는 재사용하므로 로그인이나 위젯 추가를 취소해도 남을 수 있다. 서비스가 사전 심사나 초기 등록 토큰을 요구하면 자동 등록할 수 없다.

**배포자 설정**: 사전 등록이 필요한 서비스는 `packages/core-client/src/oauthRegistry.json` 배열에 아래 형식으로 공개 ID를 추가하고 앱을 빌드한다. 기본 목록에는 One Widgets의 GitHub 기기 인증 등록 정보가 있다. 실제 서비스에서 발급받은 One 전용 ID만 사용하고, 비밀 키는 절대 넣지 않는다. API 기본 주소, 발급자, 인증·토큰 주소, 플랫폼 콜백이 일치하며 요청 권한이 `scopes` 범위 안에 있어야 재사용한다. 기기 인증은 `authorizationEndpoint`와 `redirectUri` 대신 `deviceEndpoint`와 필요 시 `verificationOrigin`을 지정한다.

```json
[{"baseUrl":"https://api.example.org/v1","issuer":"https://accounts.example.org","authorizationEndpoint":"https://accounts.example.org/authorize","tokenEndpoint":"https://tokens.example.org/token","redirectUri":"kr.ll3.one://oauth/callback","scopes":["metrics.read"],"clientId":"EXAMPLE_ONLY"}]
```

- **브라우저 OAuth 로그인**: 공개 클라이언트용 Authorization Code + PKCE(S256)를 지원하는 서비스는 `auth: "oauth"`, `oauth: {"authorizationOrigin":"https://accounts.example.org","authorizationPath":"/authorize","tokenOrigin":"https://tokens.example.org","tokenPath":"/token","scope":"metrics.read"}`를 사용한다. `authorizationOrigin`의 기본값은 데이터 API 호스트, `tokenOrigin`의 기본값은 권한 요청 호스트다. `브라우저로 로그인`을 누르고 서비스에서 승인한다. 모바일은 `kr.ll3.one://oauth/callback`, Tauri는 `http://127.0.0.1:48673/one/oauth`, 개발 웹은 현재 출처의 `/oauth-callback.html`을 사용한다. 개발 웹은 팝업을 허용해야 한다. 데스크톱과 웹은 서비스가 앱 출처의 CORS 요청을 허용해야 한다. 서비스 비밀 키가 필요한 클라이언트는 지원하지 않는다. 콜백 주소나 인증 코드를 대화로 전달하지 않는다. 매번 일회용 state와 PKCE 검증값을 생성하며, 로그인 시도는 5분 뒤 만료된다. 취소하거나 앱이 종료되면 다시 시작한다. 로그인 성공 후에도 데이터 미리보기와 보드 저장은 별도로 승인한다.
- **OAuth 2.0 기기 인증**: RFC 8628을 지원하면 데이터 API, 코드 요청, 토큰 발급·갱신, 브라우저 로그인에 서로 다른 공개 HTTPS 호스트를 쓸 수 있다. 예: `auth: "oauth"`, `oauth: {"deviceOrigin":"https://auth.example.org","devicePath":"/oauth/device/code","tokenOrigin":"https://tokens.example.org","tokenPath":"/oauth/token","verificationOrigin":"https://login.example.org","scope":"metrics.read"}`. `deviceOrigin`은 생략하면 API 호스트, 나머지 두 Origin은 생략하면 코드 요청 호스트를 따른다. Origin에는 경로, 포트, 쿼리를 넣지 않는다. 호스트가 다르면 공식 문서와 대조하고 데이터 및 인증 주소를 확인해야 코드 발급이 가능하다. 서비스가 다른 로그인 호스트를 반환하면 중단한다. `기기 코드로 로그인`을 누른 뒤 브라우저에서 주소와 권한을 확인하고 승인한다. client_secret이나 비밀번호를 입력하지 않는다. Bearer 토큰과 갱신 토큰은 암호화한다. 만료 시간과 갱신 토큰을 제공하면 자동 갱신한다. 서비스에서 권한을 철회하거나 갱신할 수 없다면 다시 승인해야 한다. 연결 해제는 기기 내 연결을 지우며 서비스의 승인 취소는 해당 서비스에서 한다.
- **여러 API 조합**: 첫 `connection`에 `"combine":[{"op":"divide","source":{"name":"예산","baseUrl":"https://quota.example.org","path":"/budget","field":"total","auth":"none"}}]`을 추가한다. 총 4개까지 각각 인증·집계·단위 변환 후 add/subtract/multiply/divide를 왼쪽부터 적용한다. 첫 연결에 최종 단위와 갱신 간격을 지정한다. 분모가 0이거나 한 조회라도 실패하면 기존 위젯 값을 유지한다.
- **페이지 순회**: `"pagination":{"param":"cursor","next":"meta.next_cursor","maxPages":5}`는 응답의 커서 값을 같은 경로의 쿼리 값으로만 전달한다. `start`를 0 또는 1로 지정하면 페이지 번호를 증가시키고 `next`는 다음 페이지 존재 여부를 나타내는 불리언 경로가 된다. 마지막 페이지는 null·생략·false로 표시한다. 한 API당 2~10페이지, 총 숫자 1만 개까지 지원한다. 전체 페이지의 값을 모은 후 집계하며 single은 사용할 수 없다. 반복 커서나 한도 초과 시 부분 결과를 저장하지 않는다.

## 데이터 소스: 샘플과 실제

`설정 → 데이터 연결`에서 소스마다 두 방식을 고른다.

- `샘플 연결`: 7일치 가상 기록을 즉시 넣어 성장 흐름을 시험한다.
- GitHub는 `GitHub으로 로그인` 또는 `로그인 없이 연결`, Health Connect는 `실제 연결`로 시작한다. 설정 화면을 여는 것만으로는 인증을 시작하거나 건강 데이터 권한을 요청하지 않는다.

한 소스에 샘플 기록과 실제 기록이 섞이지 않는다. 실제 연결로 전환하면 그 소스의 샘플 기록을 지우고, 다시 샘플로 연결하면 실제 기록을 지운다.

| 소스 | 실제 연결 방식 |
|---|---|
| GitHub | 사용자명(또는 조직)과 저장소 목록을 저장한다. 저장소를 비워두면 최근에 push한 공개 저장소 6개를 추적한다. 기본 브랜치 커밋과 병합된 PR을 저장소별·하루 단위로 집계해 `github.commits.daily`, `github.prs.merged`에 넣는다. 공개 저장소는 토큰 없이 연결할 수 있다(GitHub API는 IP당 시간당 60회 제한). 비공개 저장소는 이름을 직접 적고 해당 저장소에만 접근할 수 있는 토큰을 입력한다. |
| Health Connect | Android에서만 쓸 수 있다. `걸음 수`와 `수면 세션` 읽기 권한을 요청한 뒤, 하루 걸음 합계와 수면 시간(세션 종료일 기준)을 `health.steps.daily`, `health.sleep.duration`에 넣는다. |
| HealthKit | 실제 연결은 아직 없다. |

- **GitHub 토큰:** GitHub 설정에서 fine-grained personal access token을 만든다. 필요한 저장소만 선택하고 `Contents`와 `Pull requests`에 읽기 권한을 준다. 토큰은 앱의 `로그인 없이 연결 → 저장소 · 토큰 → GitHub 토큰 (선택)`에 직접 입력한다. 앱은 암호화한 토큰을 기기의 로컬 DB에 보관한다.
- **GitHub 로그인(모바일 빌드 옵션):** 모바일 앱도 공용 레지스트리에서 GitHub API와 기기 인증 주소가 일치하는 공개 ID를 사용한다. 별도 배포 시에는 자체 OAuth App을 등록하고 `Enable Device Flow`를 켠 뒤 레지스트리의 ID를 교체해 빌드한다. 앱은 Client Secret을 사용하지 않는다. `GitHub으로 로그인`을 누르고 코드가 나타나면 `GitHub 승인 페이지 열기`로 이동한다. 브라우저에서 코드를 승인하고 앱으로 돌아와 `저장하고 동기화`를 누른다. 이 로그인은 비공개 저장소 권한을 요청하지 않는다. Client ID가 없으면 사용자명과 선택 토큰으로 연결한다.
- **Health Connect 개인정보:** 원시 기록은 보관하거나 전송하지 않는다. 하루 합계는 기기에 저장하며, 성장 컴파일러를 실행하거나 자동 성장을 켜면 요약 통계를 설정한 모델 서버로 보낸다. Health Connect 설정에서 읽기 권한을 철회할 수 있다.

자동 동기화를 켜면 앱을 열 때마다 실제 연결된 소스를 동기화한다. 마지막 동기화 시각과 결과는 소스 아래에 표시되고 저장소에 남는다. iOS에는 Health Connect 커넥터가 없어 실제 연결 단추가 나타나지 않는다.

## 저장소 구조

| 경로 | 역할 |
|---|---|
| `crates/one-core` | SQLite 저장소, 통계(집계, z-score, Pearson r), 4단계 트리거, 컴파일러 설정·이력·검증 엔진, 소스별 실제 데이터 설정·동기화 이력 |
| `packages/core-client` | Rustra 브리지 어댑터(Tauri, React Native JSI, Bun FFI), OpenAI 호환 컴파일러 클라이언트, GitHub 수집기(`github.ts`)와 소스 동기화(`sources.ts`) |
| `packages/app-ui` | `@unikit-bridge/ui` 기반 단일 소스 UI(보드, 대화, 인박스, 홈 위젯, 설정, 7종 데이터 위젯) |
| `apps/desktop` | Tauri v2 + Vite 데스크톱 앱 (macOS · Windows · Linux 번들 패키징 포함) |
| `apps/mobile` | React Native 0.87 Android · iOS 앱. `health/`와 `android/app/.../health/`는 Health Connect TurboModule이다. |
| `apps/site` | [one.ll3.kr](https://one.ll3.kr) 공개 베타 소개·체험·다운로드 사이트, 연결 가이드(`connect.html`) 및 개인정보 처리방침(`privacy.html`) |
| `apps/api` | [api.one.ll3.kr](https://api.one.ll3.kr) Cloudflare Workers 무료 베타 AI 프록시 및 추후 로그인·결제 확장용 D1 스키마·웹훅 검증기 |

시각 규칙과 컴포넌트 구성은 [DESIGN.md](DESIGN.md)에 정리되어 있다.

## 개발 및 검증

### 사전 준비

- Rust (`rust-toolchain.toml` 기준 툴체인)
- Bun 1.4 이상
- 로컬 `rustra` 워크스페이스 (`unikit.json`과 `package.json`은 `../../unikit/rustra` 경로를 참조한다)

### 소개 사이트에서 Android 테스트 앱 설치

`apps/mobile/android`에서 `./gradlew :app:assembleRelease`로 APK를 만든 뒤 저장소 루트에서 `bun run dev:site`를 실행한다. [로컬 사이트](http://127.0.0.1:4174)의 **앱 설치**에서 APK를 내려받아 Android 8.0 이상(arm64 또는 x86_64) 기기에서 연다. USB 디버깅으로 연결한 기기에서는 `adb -s <기기ID> reverse tcp:4174 tcp:4174`로 같은 주소를 열 수 있다. 사용 후 `adb -s <기기ID> reverse --remove tcp:4174`로 해제한다.

현재 APK는 개발용 서명이다. 로컬 개발 서버에서만 제공하며 `apps/site`에 복사하거나 공개 배포하지 않는다. 설치는 사용자가 Android에서 확인해야 한다. 웹 체험의 예시 데이터는 앱으로 옮겨지지 않는다.

### 설치와 코드젠

`packages/core-client/generated/`와 `apps/mobile/modules/unikit-jsi/`의 자동 생성 파일은 `.gitignore`에 포함되어 있다. 저장소를 클론한 뒤 아래 순서로 초기화한다.

```bash
bun install
bun run codegen
```

### 주요 명령어

| 명령어 | 설명 |
|---|---|
| `bun run check` | Rust fmt·clippy, Rust 테스트, codegen 검증, TypeScript 타입체크, TS·API 테스트 전체 실행 |
| `bun run test:rust` | Rust 단위·통합 테스트 실행 |
| `bun run test:ts` | `core-client` · `app-ui` · `api` 테스트 실행 |
| `bun run dev:site` | [One 소개 사이트](http://127.0.0.1:4174) 실행 |
| `bun run dev:api` | 로컬 Cloudflare Worker(`api.one.ll3.kr`) 실행 |
| `bun run deploy:site` | Cloudflare Workers에 `one.ll3.kr` 정적 사이트 배포 |
| `bun run deploy:api` | Cloudflare Workers에 `api.one.ll3.kr` 베타 AI 프록시 배포 (`UPSTREAM_API_KEY` 시크릿 필요) |
| `bun run build:desktop` | Tauri 데스크톱 릴리스 설치 파일(`.dmg` · `.exe` · `.AppImage`) 빌드 |
| `bun run dev:desktop` | 데스크톱 웹 프리뷰 실행 |
| `bun run tauri:desktop` | Tauri 데스크톱 앱 실행 |
| `bun run android` | Android 앱 실행 |
| `bun run ios` | iOS 앱 실행 |

### 공개 베타 배포 및 릴리스 체크리스트

1. **Cloudflare API 시크릿 등록**: `bunx wrangler secret put UPSTREAM_API_KEY --config wrangler.api.jsonc` 후 `bun run deploy:api` 및 `bun run deploy:site` 실행 (선택: `RATE_LIMIT_KV` 바인딩 추가).
2. **Android 릴리스 서명**: `ONE_UPLOAD_STORE_FILE`, `ONE_UPLOAD_STORE_PASSWORD`, `ONE_UPLOAD_KEY_ALIAS`, `ONE_UPLOAD_KEY_PASSWORD` 환경변수를 설정해 `./gradlew :app:assembleRelease :app:bundleRelease` 실행.
3. **자동 멀티 플랫폼 릴리스**: `.github/workflows/release.yml`은 `v*.*.*` 태그 푸시 시 macOS/Windows/Linux 데스크톱 설치 파일, Android APK/AAB, iOS 아카이브 및 Cloudflare 배포를 실행한다.

Android 릴리스 APK를 직접 빌드할 때는 네이티브 Rust 라이브러리를 먼저 생성한다.

```bash
cd apps/mobile
bun run rust:android
cd android && ./gradlew assembleRelease
```

ARM64 휴대폰에 직접 전달할 소형 APK는 저장소 루트에서 다음과 같이 만든다. `oneCompactApk`는 R8과 리소스 축소를 켜고 네이티브 라이브러리와 JS 번들을 압축한다. 설치 시 라이브러리를 풀기 때문에 설치 공간은 APK 크기보다 크다. 일반 빌드와 최적화 옵션을 바꿀 때는 Rust 빌드도 다시 실행한다.

```bash
cd apps/mobile/android
CARGO_PROFILE_RELEASE_OPT_LEVEL=z CARGO_PROFILE_RELEASE_LTO=fat \
CARGO_PROFILE_RELEASE_CODEGEN_UNITS=1 CARGO_PROFILE_RELEASE_DEBUG=0 \
./gradlew :unikit-jsi:buildRustAndroid --rerun :app:assembleRelease \
  -PoneCompactApk=true -PreactNativeArchitectures=arm64-v8a
```
