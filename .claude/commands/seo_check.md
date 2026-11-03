---
name: seo_check
description: 검색·AI 인용이 조용히 0이 되는 사고를 정적으로 점검. 푸시·배포 전에 사용.
---

$ARGUMENTS

검색 · AI 인용 **회귀 검사** — 전체 감사가 아니라 **"조용히 0이 되는 사고"** 몇 가지만 빠르게 본다.
터미널 명령은 쓰지 말고 파일을 Read / Grep 해서 판단한다. `$ARGUMENTS` 에 URL 이 있으면 배포본도 본다 (아래).

## 읽을 파일

`frontend/index.html` (없으면 프론트 구조가 바뀐 것 — 사용자에게 확인), `frontend/public/` 의 `robots.txt` · `sitemap.xml` · `llms.txt` (없으면 경고).

## ❌ 실패 — 조용히 0이 되는 것

1. **`index.html` 에 `noindex`** — `<meta name="robots">` 에 있으면 검색에서 통째로 사라진다 (스테이징 설정이 섞이는 사고)
2. **`robots.txt` 의 `Disallow: /`** — 사이트 전체 차단
3. **AI 크롤러 차단** — `GPTBot` · `ClaudeBot` · `PerplexityBot` · `OAI-SearchBot` 중 `Disallow: /` 가 걸린 것.
   `User-agent:` 블록 단위로 읽는다 — 다음 `User-agent:` 가 나오기 전까지가 한 블록
4. **`Yeti` 차단** — 네이버 봇. 막히면 네이버 노출이 0
5. **`viewport` 없음** — 네이버는 모바일 최적화를 강하게 본다
6. **깨진 JSON-LD** — `application/ld+json` 블록을 JSON 으로 파싱해 본다. 실패하면 구조화 데이터가 통째로 무시된다
7. **자리표시 도메인이 값에 남음** — `example.com` · `example.net` · `localhost` 가 `index.html` 의 `canonical` · `og:url` · `og:image` · JSON-LD `url`,
   `robots.txt` 의 `Sitemap:`, `sitemap.xml` 의 `<loc>`, `llms.txt` 의 링크에 있으면 실패. canonical 이 남의 도메인을 가리키면 이 사이트가 색인에서 빠진다.
   주석 안의 안내 글("example.com 을 바꿀 것")은 세지 않는다. 고치는 건 `/setup`

## ⚠️ 경고

- `robots.txt` / `sitemap.xml` / `llms.txt` 없음
- `<meta name="description">` · OG 태그(`og:title` · `og:description` · `og:image`) · `<html lang>` · JSON-LD 없음
- `<title>` 이 기본값(`BASE`) 그대로
- `robots.txt` 에 `/admin` · `/api` `Disallow` 가 없음 (크롤 예산 낭비)
- `sitemap.xml` 에 `/api/health` 같은 인프라 경로

## 배포본 점검 (URL 이 있을 때만)

```bash
curl -sIL <URL> | grep -i 'x-robots-tag'      # 헤더 레벨 noindex — HTML 만 봐선 못 잡는다
curl -sL <URL> | grep -c '<h1'                 # 크롤러 눈에 본문이 보이는가
curl -sL <URL>/robots.txt
curl -s -o /dev/null -w '%{http_code}' <URL>/없는페이지   # 404 가 404 인가
```

**`h1` 이 0 이거나 없는 페이지가 200 이어도 그 자체로 실패가 아니다** — CSR + SPA fallback 의 정상 동작이다 (`path="*"` 가 NotFound 를 그린다).
판단은 공개 검색 노출이 목표인지에 달렸다 — 먼저 사용자에게 묻는다:

| 성격 | 200 soft 404 · CSR |
| ---- | ------------------ |
| 관리자 · 사내 도구 · 로그인 뒤 서비스 | 그대로 둔다. 크롤러가 올 일이 없다 |
| 공개 랜딩 · 소개 · 블로그 | 프리렌더로 간다 (soft 404 도 같이 풀린다) — `deploy/site.conf` 하단의 절차와 `.claude/skills/seo/SKILL.md` "이 템플릿에서의 출발점" 을 안내 |

## 보고 형식

```
레인별 결과

| 레인 | 상태 | 근거 |
|---|---|---|
| SEO  | ⚠️ | robots.txt·sitemap.xml 없음 (frontend/public/) |
| GEO  | ⚠️ | llms.txt 없음. AI 크롤러 차단은 없음 |
| AEO  | ⚠️ | JSON-LD 0건 |
| NEO  | ✅ | Yeti 차단 없음, viewport 있음 |

실패 N · 경고 M
```

- 실패 · 경고마다 **파일과 줄 번호**를 짚는다
- 마지막에 범위를 적는다:

  > 이 검사는 조용히 0이 되는 사고만 봅니다. 콘텐츠 품질·인용 가능성·LLMO(사이트 밖 신호)는
  > 범위 밖이고, 전체 감사는 `/seo` 스킬이 담당합니다.

## 하지 말 것

- 파일을 임의로 만들거나 고치지 않는다 — 무엇을 어떻게 고칠지 제안하고 승인을 받는다
- `noindex` 를 지울 때는 **왜 있었는지 먼저 묻는다** — 의도적으로 막아둔 스테이징일 수 있다
- `APP_ENV` · 쿠키 설정은 건드리지 않는다 (인증 계약이 깨진다)
