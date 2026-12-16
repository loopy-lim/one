# One

One은 개인 데이터 기록이 쌓일수록 위젯 구성을 스스로 제안하고 업그레이드하는 대시보드 앱이다. SQLite 기반 Rust 코어(`one-core`)와 단일 소스 UI(`@one/app-ui`) 위에서 Desktop(Tauri)과 Mobile(Android, iOS)을 함께 구동한다.

## 동작 방식

데이터 소스를 연결하거나 기록이 누적되면 엔진이 성장 이벤트를 평가해 `인박스`에 점선 드래프트 카드를 올린다. 사용자가 `보드에 병합`을 선택한 위젯만 `보드`에 실선 카드로 고정된다.

| 단계 | 조건 | 제안 내용 |
|---|---|---|
| Stage 1 | 소스 연결 | 시작 위젯 제안 (`MetricStatCard`, `PeriodComparisonBar`, `ActivityHeatmap`, `ProgressRing`) |
| Stage 2 | 지표 14일 누적 | 활성 `MetricStatCard`를 `TrendAgainstBaseline`으로 교체하는 `patch_pending` 업그레이드 제안 |
| Stage 3 | 두 도메인 교차 또는 이상치(`\|z\| >= 2.0`) | 상관 산점도(`CorrelationScatter`) 또는 1-tap 정책 조정 버튼이 달린 이상 알림(`ActionAlertBanner`) 제안 |
| Stage 4 | 월간 회고 실행 | 최근 30일 지표를 묶은 월간 회고 뷰 합성 |

- 병합한 업그레이드 카드는 `이전 버전 롤백`으로 직전 버전으로 되돌릴 수 있다.
- 인박스에서 `목표/예외 정책`을 저장하거나 `이 패턴 제안 끄기`를 선택하면 이후 트리거와 컴파일러 요약에 반영된다.
- 자동 제안은 주간 3건, 이상 알림은 일간 3건으로 상한을 제한한다.
- 외부 OS 위젯 표면에는 `MetricStatCard`, `ProgressRing`, `ActivityHeatmap` 3종만 허용한다.

## 요청으로 위젯 만들기

먼저 `소스 & 랩`에서 데이터를 연결한 뒤 `OS 위젯` 탭에서 원하는 내용을 입력한다. 예: “지난 30일간 커밋을 달력으로 보여줘”.

- `One에서 생성`: 성장 컴파일러에 저장한 OpenAI 호환 모델로 요청한다.
- `외부 AI에서 가져오기`: 안내문을 모바일에서 공유하거나 데스크톱에서 복사해 Claude, ChatGPT, Gemini 등에 보낸 뒤, 응답 JSON을 붙여넣는다. One에 API 키를 등록할 필요가 없다.

두 경로 모두 요청 문구와 연결된 지표의 키·이름·단위·기본 집계 방식만 안내문에 넣는다. 요청에 직접 적은 개인정보는 그대로 포함된다. 자동 성장의 통계 요약과는 별개다.

응답 예시: `{"title":"커밋 달력","metric":"github.commits.daily","aggregation":"sum","days":30,"chart":"calendar"}`. `stat`, `calendar`, `ring`(양의 정수 `goal` 필요), `trend`, `scatter`(다른 지표 `compare` 필요)를 지원한다. 추세와 상관관계는 14일 이상이어야 한다. Rust 코어가 연결 상태와 형식을 검증하고 로컬 템플릿으로 제안을 만든다. `인박스`에서 승인하면 보드에 추가된다.

## 홈 화면에 추가하기

모바일 `OS 위젯` 탭에서 승인한 단일 지표 카드·목표 링·활동 달력마다 `홈 화면에 표시`를 누른다. 여러 카드를 동시에 표시할 수 있다. 홈 화면에는 기기를 보는 다른 사람도 읽을 수 있는 정보만 올린다.

- Android: 런처의 추가 창을 확인한다. 빈 One 위젯이 있으면 그 자리를 먼저 사용한다. 추가 창을 지원하지 않는 런처에서는 홈 화면을 길게 눌러 `위젯 → One`으로 빈 위젯을 추가하고 앱에서 카드를 다시 선택한다.
- iOS: 홈 화면을 길게 누르고 `편집 → 위젯 추가 → One`에서 크기를 선택한다. 각 위젯을 길게 눌러 `위젯 편집 → 표시할 카드`를 고른다. 서명 시 앱과 확장에 같은 App Group `group.kr.ll3.one.widget`이 필요하다.
- `새로고침`은 해당 카드만 갱신한다. `홈 화면 표시 중지`는 해당 카드의 표시 데이터를 지운다. 위젯 자리 자체는 홈 화면에서 제거한다. 마지막 카드의 표시를 중지하면 갱신 예약도 취소된다.
- 백그라운드에서 여러 GitHub 카드는 한 번 수집한 데이터를 나눠 쓴다. 네트워크 오류가 발생해도 로컬 기록을 사용하는 다른 카드는 갱신된다.

앱에서 기록이 바뀌면 카드를 다시 보낸다. Android WorkManager와 iOS 앱 새로 고침은 약 2시간 간격으로 갱신을 요청하며 실행 시각은 OS가 정한다. GitHub 실제 연결과 `GitHub 자동 동기화`가 모두 켜진 경우에만 GitHub 카드의 새 기록을 조회한다. 통신 실패 시 이전 표시를 유지한다. 건강 기록은 백그라운드 읽기 권한을 요청하지 않고 앱에서 수집한 데이터만 다시 집계한다. 위젯에 표시되는 날짜는 마지막 기록일이며, 앱의 토큰이나 원본 DB는 위젯에 공유하지 않는다.

## 성장 컴파일러

`소스 & 랩` 탭의 `성장 컴파일러` 카드에서 두 가지 연결 방식을 전환한다.

- `내 주소` (`local`): 휴대폰 로컬 서버나 개인 PC의 OpenAI 호환 주소를 사용한다. `http://192.168.0.7:1234`처럼 호스트만 적으면 `/v1`을 자동으로 붙인다. API 키는 비워 둘 수 있다.
- `BYOK` (`byok`): 본인 API 키로 외부 OpenAI 호환 모델을 호출한다. API 키 입력이 필요하다.

주소는 `GET /models`와 `POST /chat/completions`에 응답하는 OpenAI 호환 서버라면 어느 것이든 된다(llama.cpp `llama-server`, llama-swap, LM Studio, Ollama). 모델 이름은 그 서버 모델 목록의 id다. 저장 뒤 `연결 확인`으로 `서버가 응답했습니다 · 모델 N개`가 뜨는지 먼저 확인한다. 폰에서 PC의 LAN 포트로 직접 접근할 수 없으면 Tailscale 같은 VPN 주소(`https://…`)를 주소로 쓴다.

컴파일러 동작 규칙은 다음과 같다.

1. 모델에는 원시 기록을 보내지 않는다(`rawTelemetryIncluded: false`). 연결된 지표의 누적 일수, 최신 값, 7일 평균, 현재 보드 상태, 사용자 정책 요약만 전달한다.
2. `자동 성장` 스위치를 켜면 성장 이벤트가 발생할 때 `/v1/chat/completions`로 새 위젯(`proposed`)이나 업그레이드(`patch_pending`)를 자동 요청한다.
3. 모델이 반환한 JSON은 Rust 엔진이 스키마, 지표 키, 데이터 바인딩, OS 위젯 허용 범위를 검증한다. 검증에 실패하면 오류 사유를 모델에 돌려보내 1회 수정 요청을 수행한다.
4. 설정과 API 키는 기기 내부 SQLite 저장소에만 보관한다. `차트 시그널 색` 선택도 같은 저장소에 보관된다.

## 데이터 소스: 샘플과 실제

`소스 & 랩` 탭의 `데이터 소스 연결` 카드에서 소스마다 두 방식을 고른다.

- `샘플 연결`: 7일치 가상 기록을 즉시 넣어 성장 흐름을 시험한다.
- `실제 연결`: 실제 기록을 읽어 같은 지표 키로 넣는다. 계정·건강 데이터 권한은 이 버튼을 누를 때만 요청한다.

한 소스에 샘플 기록과 실제 기록이 섞이지 않는다. 실제 연결로 전환하면 그 소스의 샘플 기록을 지우고, 다시 샘플로 연결하면 실제 기록을 지운다.

| 소스 | 실제 연결 방식 |
|---|---|
| GitHub | 사용자명(또는 조직)과 저장소 목록을 저장한다. 저장소를 비워두면 최근에 push한 공개 저장소 6개를 추적한다. 기본 브랜치 커밋과 병합된 PR을 저장소별·하루 단위로 집계해 `github.commits.daily`, `github.prs.merged`에 넣는다. 공개 저장소는 토큰 없이 연결할 수 있다(GitHub API는 IP당 시간당 60회 제한). 비공개 저장소는 이름을 직접 적고 해당 저장소에만 접근할 수 있는 토큰을 입력한다. |
| Health Connect | Android에서만 쓸 수 있다. `걸음 수`와 `수면 세션` 읽기 권한을 요청한 뒤, 하루 걸음 합계와 수면 시간(세션 종료일 기준)을 `health.steps.daily`, `health.sleep.duration`에 넣는다. |
| HealthKit | 실제 연결은 아직 없다. |

- **GitHub 토큰:** GitHub 설정에서 fine-grained personal access token을 만든다. 필요한 저장소만 선택하고 `Contents`와 `Pull requests`에 읽기 권한을 준다. 토큰은 앱의 `GitHub 토큰` 칸에 직접 입력한다. 앱은 토큰을 기기의 로컬 DB에 보관한다.
- **GitHub 로그인(모바일 빌드 옵션):** GitHub에서 OAuth App을 등록하고 `Enable Device Flow`를 켠 뒤, 공개 Client ID를 `apps/mobile/appConfig.ts`에 설정해서 다시 빌드한다. 앱은 Client Secret을 사용하지 않는다. `GitHub으로 로그인`으로 나온 코드를 브라우저에서 승인하고, 앱에서 `저장하고 동기화`를 누른다. 이 로그인은 비공개 저장소 권한을 요청하지 않는다. Client ID가 없으면 사용자명과 선택 토큰으로 연결한다.
- **Health Connect 개인정보:** 원시 기록은 보관하거나 전송하지 않는다. 하루 합계는 기기에 저장하며, 성장 컴파일러를 실행하거나 자동 성장을 켜면 요약 통계를 설정한 모델 서버로 보낸다. Health Connect 설정에서 읽기 권한을 철회할 수 있다.

자동 동기화를 켜면 앱을 열 때마다 실제 연결된 소스를 동기화한다. 마지막 동기화 시각과 결과는 소스 아래에 표시되고 저장소에 남는다. iOS에는 Health Connect 커넥터가 없어 실제 연결 단추가 나타나지 않는다.

## 저장소 구조

| 경로 | 역할 |
|---|---|
| `crates/one-core` | SQLite 저장소, 통계(집계, z-score, Pearson r), 4단계 트리거, 컴파일러 설정·이력·검증 엔진, 소스별 실제 데이터 설정·동기화 이력 |
| `packages/core-client` | Rustra 브리지 어댑터(Tauri, React Native JSI, Bun FFI), OpenAI 호환 컴파일러 클라이언트, GitHub 수집기(`github.ts`)와 소스 동기화(`sources.ts`) |
| `packages/app-ui` | `@unikit-bridge/ui` 기반 단일 소스 UI(보드, 인박스, OS 위젯 미리보기, 소스 & 랩, 7종 데이터 위젯) |
| `apps/desktop` | Tauri v2 + Vite 데스크톱 앱 |
| `apps/mobile` | React Native 0.87 Android · iOS 앱. `health/`와 `android/app/.../health/`는 Health Connect TurboModule이다. |

시각 규칙과 컴포넌트 구성은 [DESIGN.md](DESIGN.md)에 정리되어 있다.

## 개발 및 검증

### 사전 준비

- Rust (`rust-toolchain.toml` 기준 툴체인)
- Bun 1.4 이상
- 로컬 `rustra` 워크스페이스 (`unikit.json`과 `package.json`은 `../../unikit/rustra` 경로를 참조한다)

### 설치와 코드젠

`packages/core-client/generated/`와 `apps/mobile/modules/unikit-jsi/`의 자동 생성 파일은 `.gitignore`에 포함되어 있다. 저장소를 클론한 뒤 아래 순서로 초기화한다.

```bash
bun install
bun run codegen
```

### 주요 명령어

| 명령어 | 설명 |
|---|---|
| `bun run check` | Rust fmt·clippy, Rust 테스트, codegen 검증, TypeScript 타입체크, TS 테스트 전체 실행 |
| `bun run test:rust` | Rust 단위·통합 테스트 실행 (39개) |
| `bun run test:ts` | `core-client` · `app-ui` 테스트 실행 (57개) |
| `bun run dev:desktop` | 데스크톱 웹 프리뷰 실행 |
| `bun run tauri:desktop` | Tauri 데스크톱 앱 실행 |
| `bun run android` | Android 앱 실행 |
| `bun run ios` | iOS 앱 실행 |

Android 릴리스 APK를 직접 빌드할 때는 네이티브 Rust 라이브러리를 먼저 생성한다.

```bash
cd apps/mobile
bun run rust:android
cd android && ./gradlew assembleRelease
```
