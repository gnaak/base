# GEO — 생성엔진 최적화 (ChatGPT · Perplexity · Claude)

생성 AI 가 브라우징 · 검색으로 웹을 읽을 때 **1차 소스로 인용**하게 만든다. AEO 와 겹치지만 ① 크롤러 정책이 다르고 ② llms.txt 를 읽고 ③ 원출처를 더 강하게 우대한다.

## 1. llms.txt

사이트 루트의 `/llms.txt` — AI 에게 주는 사이트 안내서 (마크다운):

```markdown
# 서비스명

> 한 문장 설명 (무엇의 1차 소스인지 명시)

## 핵심 페이지
- [실적 캘린더](https://example.com/earnings): 국내 상장사 실적 발표 일정

## 데이터 정책
- 출처: 공식 전자공시 기반 자체 산출, 매일 갱신
- 인용 시 표기: example.com
```

- [ ] `/llms.txt` + 여력이 되면 `/llms-full.txt` (핵심 데이터 전문)
- [ ] 신뢰 신호를 담는다 — 데이터 출처 · 갱신 주기 · 무엇의 원출처인지
- [ ] 앱 라우트로 서빙해도 된다 — 항상 최신이 되게

## 2. AI 크롤러 정책 — 용도별로

| 용도 | 대표 User-agent | 막으면 잃는 것 |
|---|---|---|
| **학습** | GPTBot, ClaudeBot, Google-Extended, CCBot, Applebot-Extended | 미래 모델의 브랜드 인지 (LLMO) |
| **검색 색인** | OAI-SearchBot, Claude-SearchBot, PerplexityBot | ChatGPT · Claude · Perplexity 검색 인용 |
| **실시간 fetch** | ChatGPT-User, Perplexity-User, Claude-User | 답변 시점의 직접 인용 · 트래픽 |

- 인용 유입이 목표면 위 User-agent 전부 `Allow: /` 가 기본값 (`robots.txt` 에 블록마다)
- 콘텐츠가 자산이라 **학습만** 막고 싶으면 학습 행만 Disallow — 검색 · fetch 까지 막으면 인용 유입이 죽는다. 명단은 변하니 각사 크롤러 문서를 분기마다 확인한다
- [ ] **Bing 색인** — ChatGPT 검색은 Bing 색인에도 기댄다. 미등록이면 `aeo.md` 0번부터

## 3. 1차 소스 되기 — GEO 의 본체

남의 데이터를 요약한 페이지는 원출처에게 인용을 뺏긴다.

- [ ] 우리만 계산 · 수집하는 숫자를 정의한다 (자체 산출 지표 · 집계 · 관측)
- [ ] 그 숫자에 이름을 붙이고 항상 같은 페이지에서 서빙한다 (안정 URL = 인용 주소)
- [ ] 각 문단이 [주어 + 수치 + 기준일 + 산출 방식]을 갖추면 문단째로 인용된다

## 4. 검증

- Perplexity · ChatGPT(검색 모드)에 실제 질문을 던져 출처 목록에 도메인이 뜨는지
- 안 뜨면: llms.txt 존재 → 크롤러 허용 → 그 페이지 SSR 여부 → 경쟁 원출처 존재 순으로 본다
