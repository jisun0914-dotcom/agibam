# 🌙 아기밤

동화 → 아이 이름 잘 자요 → 자장가로 이어지는 아이 재우기 웹앱(PWA).
GitHub Pages: https://jisun0914-dotcom.github.io/agibam/

## 구성
- `index.html` · `styles.css` · `app.js` — 화면과 재생 로직
- `audio/` — 동화 10편 · 자장가 10곡 · 끝 멘트(기본 + 이름 맞춤 `outro-yudam.mp3` · `outro-dami.mp3`) mp3
- `images/` — 동화 10편 펠트 삽화 (800×800 WebP)
- 무료 조합(`v20270101-15`~) — `story-05-train`(꿈나라로 가는 졸졸 기차) + `lullaby-05-rain-piano`(벽난로 현악 자장가) 1조합만 무료, 나머지 99조합은 3,900원 1회 결제(`agibam_full_unlock`)
- `v20270102-16` — ① 상단 안전 여백(상태 표시줄 밑 제목·타이머 버튼 터치 불가 수정): Android 앱 인셋 브리지(`AgibamNative.getInsets()` · `window.__agibamApplyInsets(l,t,r,b,kb)` → CSS `--safe-top` · `--safe-bottom` · `--safe-left/right` · `--kb`), 구 APK(v1.1.0·v1.1.1, UA `AgibamApp/1.1.x`)는 `innerHeight - screen.height` 로 상태 표시줄 높이를 추정해 보정(`html.legacy-apk`, `--apk-bottom-cut`). ② 아이 이름 1~2명: `유안, 유담` · `유안·유담` · `유안 유담` 입력 → 제목 `유안·유담의 아기밤`, 끝 멘트는 `agibam-outro?name=유안, 유담` 실시간 TTS(`유안아, 유담아, ...`). 1명은 기존 그대로(유담·다미는 미리 녹음 mp3).
- `catalog.json` — 음원·삽화 목록(제목·파일명·길이·이미지)
- `manifest.json` · `sw.js` — PWA
- `icons/` — 192 / 512 / apple-touch-icon / favicon
- `og-image.png` — 1200×630 링크 미리보기

## URL 파라미터 (위젯 연동용)
| 파라미터 | 값 | 설명 |
| --- | --- | --- |
| `autoplay` | `1` | 열자마자 동화부터 자동 재생 (브라우저 정책상 사용자 제스처가 없으면 재생 버튼을 눌러야 할 수 있음) |
| `mode` | `once` / `repeat` | `once`: 동화 → 잘 자요 → 자장가 후 정지 · `repeat`: 동화 → 잘 자요 1회 후 자장가 계속 반복 |
| `#paywall` | 해시 | 페이지가 열리면 3,900원 결제 안내 시트를 바로 띄운다 (Android 위젯의 잠긴 버튼 → 앱 직행). 잠금 해제 상태면 열지 않고, 해시는 주소에서 지운다 |

예: `https://jisun0914-dotcom.github.io/agibam/?autoplay=1&mode=repeat&v=20270102-16`

## Android 앱 브리지
- `window.AgibamNative.setSleepTimer(minutes)` — 자동 종료 타이머(0 · 15 · 30 · 60분)를 네이티브 `SharedPreferences('sleep_timer_min')`에 전달한다. 위젯 백그라운드 재생은 이 값이 0보다 크면 해당 시간 뒤 2초 페이드아웃 후 정지한다. 타이머 초기화 때도 저장 값을 보낸다.
- `window.AgibamBilling.purchase()` · `restore()` · `isUnlocked()` — Google Play 인앱 결제(`agibam_full_unlock`, 3,900원 1회성).
- `window.AgibamNative.getInsets()` (v1.1.2+) — 시스템 바·컷아웃·키보드 인셋 CSS px `"left,top,right,bottom,keyboard"`. 페이지는 시작할 때 이 값과 `window.__agibamApplyInsets(l,t,r,b,kb)` 로 안전 영역 변수를 갱신한다 (Android WebView 는 `env(safe-area-inset-*)` 가 늘 0).
- `window.agibamSetUnlocked(boolean)` — 네이티브 결제 완료·복원 시 페이지 잠금을 푼다. `window.agibamOpenPaywall()` — 이미 열린 페이지에서 결제 시트를 바로 띄운다.

## 문서
- `privacy.html` — Google Play 제출용 개인정보처리방침: https://jisun0914-dotcom.github.io/agibam/privacy.html

## 저장 키 (localStorage)
- `agibam.name` — 아이 이름 (1~2명, 예: `다미` · `유안, 유담`)
- `agibam.mode` — 마지막 재생 모드
- `agibam.today` — 오늘의 조합 `{date, story, lullaby}`
- `agibam.last` — 직전에 들은 조합(다음 자동 추천에서 제외)
- `agibam.favs` — 별표 저장한 조합 `[{s, l, ts}]`
- `agibam.timerMin` · `agibam.timerEndsAt` — 자동 종료 타이머 설정(0/15/30/60분)과 종료 시각(ms)
- `agibam.unlocked` — 전체 열기(3,900원) 해금 여부 `'1'`
- `agibam.owner_unlock` — 비공개 창(비밀번호 3712)의 `이 기기 전체 잠금 해제` 토글 `'1'` (실제 결제와 분리, 결제 완료 통계에 잡히지 않음)
