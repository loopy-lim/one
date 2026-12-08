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

## 성장 컴파일러

`소스 & 랩` 탭의 `성장 컴파일러` 카드에서 두 가지 연결 방식을 전환한다.

- `내 주소` (`local`): 휴대폰 로컬 서버나 개인 PC의 OpenAI 호환 주소를 사용한다. `http://192.168.0.7:1234`처럼 호스트만 적으면 `/v1`을 자동으로 붙인다. API 키는 비워 둘 수 있다.
- `BYOK` (`byok`): 본인 API 키로 외부 OpenAI 호환 모델을 호출한다. API 키 입력이 필요하다.

컴파일러 동작 규칙은 다음과 같다.

1. 모델에는 원시 기록을 보내지 않는다(`rawTelemetryIncluded: false`). 연결된 지표의 누적 일수, 최신 값, 7일 평균, 현재 보드 상태, 사용자 정책 요약만 전달한다.
2. `자동 성장` 스위치를 켜면 성장 이벤트가 발생할 때 `/v1/chat/completions`로 새 위젯(`proposed`)이나 업그레이드(`patch_pending`)를 자동 요청한다.
3. 모델이 반환한 JSON은 Rust 엔진이 스키마, 지표 키, 데이터 바인딩, OS 위젯 허용 범위를 검증한다. 검증에 실패하면 오류 사유를 모델에 돌려보내 1회 수정 요청을 수행한다.
4. 설정과 API 키는 기기 내부 SQLite 저장소에만 보관한다.

## 저장소 구조

| 경로 | 역할 |
|---|---|
| `crates/one-core` | SQLite 저장소, 통계(집계, z-score, Pearson r), 4단계 트리거, 컴파일러 설정·이력·검증 엔진 |
| `packages/core-client` | Rustra 브리지 어댑터(Tauri, React Native JSI, Bun FFI)와 OpenAI 호환 컴파일러 클라이언트 |
| `packages/app-ui` | `@unikit-bridge/ui` 기반 단일 소스 UI(보드, 인박스, OS 위젯 미리보기, 소스 & 랩, 7종 데이터 위젯) |
| `apps/desktop` | Tauri v2 + Vite 데스크톱 앱 |
| `apps/mobile` | React Native 0.87 Android · iOS 앱 |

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
| `bun run test:rust` | Rust 단위·통합 테스트 실행 (36개) |
| `bun run test:ts` | `core-client` · `app-ui` 테스트 실행 (27개) |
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
