# 🌙 아기밤

동화 → 자장가 → 끝 멘트로 이어지는 아이 재우기 웹앱(PWA).
GitHub Pages: https://jisun0914-dotcom.github.io/agibam/

## 구성
- `index.html` · `styles.css` · `app.js` — 화면과 재생 로직
- `audio/` — 동화 8편 · 자장가 5곡 · 끝 멘트(기본 + 이름 맞춤 `outro-yudam.mp3` · `outro-dami.mp3`) mp3
- `images/` — 동화 8편 펠트 삽화 (800×800 WebP)
- `catalog.json` — 음원·삽화 목록(제목·파일명·길이·이미지)
- `manifest.json` · `sw.js` — PWA
- `icons/` — 192 / 512 / apple-touch-icon / favicon
- `og-image.png` — 1200×630 링크 미리보기

## URL 파라미터 (위젯 연동용)
| 파라미터 | 값 | 설명 |
| --- | --- | --- |
| `autoplay` | `1` | 열자마자 동화부터 자동 재생 (브라우저 정책상 사용자 제스처가 없으면 재생 버튼을 눌러야 할 수 있음) |
| `mode` | `once` / `repeat` | `once`: 동화 → 자장가 → 끝 멘트 후 정지 · `repeat`: 동화 후 자장가 계속 반복 |

예: `https://jisun0914-dotcom.github.io/agibam/?autoplay=1&mode=repeat&v=20261227-10`

## 저장 키 (localStorage)
- `agibam.name` — 아이 이름
- `agibam.mode` — 마지막 재생 모드
- `agibam.today` — 오늘의 조합 `{date, story, lullaby}`
- `agibam.last` — 직전에 들은 조합(다음 자동 추천에서 제외)
- `agibam.favs` — 별표 저장한 조합 `[{s, l, ts}]`
