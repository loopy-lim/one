# One — Minimal Monochrome Design System

`One`은 스스로 성장하는 개인 데이터 A2UI 앱으로, **단일 소스 `@one/app-ui` (`@unikit-bridge/ui`)** 위에서 Desktop(Tauri)과 Mobile(Android · iOS)을 함께 구동한다.

## 1. 핵심 시각 원칙

1. **실선 vs 점선 경계 (Committed vs Proposed PR 모델)**
   - **고정 보드(`active`)**: 실선 테두리(`border-border`)와 기본 카드 표면(`bg-card`)을 사용한다. 사용자가 명시적으로 병합·확정한 신뢰 영역이다.
   - **성장 인박스(`proposed`, `patch_pending`)**: 점선 테두리(`border-dashed border-muted-foreground`)와 `bg-card` 표면을 사용하고, 내부 `현재 → 변경 후` 비교 스트립에만 `bg-muted`를 써서 라이트·다크 양쪽에서 점선 경계와 내부 배지 대비를 선명하게 유지한다.
   - **버전 업그레이드(`patch_pending`)**: 카드 상단에 `현재 → 변경 후` 비교 스트립을 배치해 제목과 프리미티브 구성 요소 변화를 함께 보여준다.

2. **단색 시그널 절제 (Pure Zinc Chrome + Single Accent)**
   - 앱 크롬(배경, 레일, 탭, 버튼, 카드, 경계선)은 `@unikit-bridge/ui`의 순수 Zinc 무채색 토큰만 사용한다.
   - 색상은 데이터 시그널에만 절제하여 허용하며, 헤더 토글로 두 가지 시그널 모드를 즉시 전환한다.
     - **`cobalt` (기본값 · 코발트 포인트)**: `@unikit-bridge/ui`의 `--chart-1` 토큰(Light `221 70% 42%`, Dark `217 82% 66%`)을 단일 시그널 색으로 사용한다.
     - **`monochrome` (순수 흑백)**: `@unikit-bridge/ui`의 `--primary` 토큰(Light `240 5.9% 10%`, Dark `0 0% 98%`)을 시그널 색으로 사용한다.
   - **금지 사항**: 무지개 다색 팔레트(`--chart-2`~`--chart-5` 혼용), 카드 그림자 과장, 하드코딩 색상 리터럴(`hsl(...)`, `#hex`), 플랫폼별 분기 파일(`.web.tsx`/`.native.tsx`).
   - **예외 색상**: 이상 징후(`ActionAlertBanner`)와 오류 상태에만 `--destructive` 배지 및 `Alert variant="destructive"`(아이콘·제목 강조)로 제한 사용한다. 둥근 카드에 한쪽 변만 다른 색·두께(`border-l-2`)를 주지 않는다.

3. **기술적 투명성 유지**
   - 자연스러운 한국어 요약을 기본 문구로 쓰되, `Stage 1–4`, 아티팩트 버전(`v1`, `v2`), A2UI 프리미티브 이름, `Z-score`, `Pearson r`, `rawTelemetryIncluded` 등 엔진 메타데이터를 숨기지 않고 정돈된 서브 배지·캡션으로 함께 표시한다.

## 2. 데이터 시각화 규칙 (7 Semantic Primitives)

| 프리미티브 | 표현 규칙 |
|---|---|
| `MetricStatCard` | 큰 숫자 KPI + 단위 + 변화율 배지 + 단일 시그널 스파크라인 |
| `ProgressRing` | 배경 트랙(`--muted`) + 단일 시그널 원형 호 + 달성률·현재/목표 수치 + 선형 진행 바 |
| `TrendAgainstBaseline` | 단일 시그널 영역/선 차트 + `--muted-foreground` 기준선 + 이동 평균/최소·최대 캡션 + 비겹침 4틱 X축 |
| `PeriodComparisonBar` | 기존 항목은 무채색(`--muted-foreground`), 자동 추가(`isNew`) 항목만 단일 시그널 색 + `NEW` 배지로 대비 |
| `ActivityHeatmap` | 다색 금지 — 활성 시그널 색(Cobalt 또는 Zinc)의 단일 색상 5단계 명도 스케일만 사용 (`0`은 `--muted`) |
| `CorrelationScatter` | `--border` 보조선 + 단일 시그널 산점 + `Pearson r` 배지 및 X/Y 범위 캡션 |
| `ActionAlertBanner` | `Alert variant="destructive"` 균일 테두리 카드 + `Z-score` 배지 + 1-tap 정책 조정 버튼 |

## 3. 정보 구조 & 반응형 레이아웃

- **탐색 구조 (4 Surface)**:
  1. `보드` (`pinned`): 확정된 위젯. `md:` 이상에서는 2열 벤토 그리드, 모바일에서는 1열 스택.
  2. `인박스` (`feed`): 성장 제안·버전 업그레이드·이상 징후 PR 검토 + 주간/일간 알림 예산 표시.
  3. `OS 위젯` (`widgets`): 외부 표면 허용 3종(`MetricStatCard`, `ProgressRing`, `ActivityHeatmap`) 미리보기 및 원본 보드 이동.
  4. `소스 & 랩` (`lab`): 데이터 소스 연결, 4단계 성장 시뮬레이터, 컴파일러 프라이버시 경계 검증, 학습된 정책 관리.
- **Desktop (`md:` 이상)**: 좌측 슬림 레일(`w-56`, `One` 워드마크, `Stage` 배지, 세로 내비게이션, 연결된 소스 요약, 하단 시그널·테마 컨트롤) + 우측 콘텐츠 영역.
- **Mobile (`< md`)**: 컴팩트 상단 바(`One` + `Stage`, `코발트`/`순수 흑백` 토글, 작은 원형 하프-서클 대비 SVG 테마 아이콘 버튼 — 유니코드 초승달 `☾` 미사용) + 언더라인 탭 바.

## 4. 단일 소스 & 구현 가드레일

- 모든 UI는 `packages/app-ui/src/**` 단일 소스에 위치하며 `@unikit-bridge/ui`, `@unikit-bridge/ui/primitives`, `@unikit-bridge/ui/chart`만 사용한다.
- `packages/app-ui/tests/a2ui.test.ts`가 플랫폼 분기 파일 금지, HTML 원시 태그 금지, `dark:`/임의 브래킷 클래스 금지, 하드코딩 `hsl()` 금지, 시그널 팔레트 도출을 자동 검증한다.
