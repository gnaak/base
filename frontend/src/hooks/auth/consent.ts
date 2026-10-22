import { useState } from "react";

/**
 * 로그인 동의 시트 — **앱 서비스(휴대폰이 메인 · PWA · 스토어 앱)만 켠다.** 웹이 메인인 서비스는 끈 채로(템플릿 기본)
 * 푸터의 이용약관 · 개인정보 처리방침 링크로 충분하다 (DESIGN-app.md · DESIGN-web.md "시작 · 로그인 화면").
 * 켜면 소셜 로그인 버튼을 이 기기에서 처음 누를 때 뜬다 (`component/client/auth/consentSheet`).
 * **항목 · 제목은 프로젝트마다 여기만 고친다.** 카카오 동의항목 심사는 이 시트를 "회원가입 화면" 캡처로 낸다 —
 * 받는 항목 · 필수/선택이 카카오에 신청한 것과 같아야 한다 (처리방침 화면을 내면 반려).
 */
export const CONSENT_SHEET = false;

export interface ConsentItem {
  id: string;
  label: string;
  required: boolean;
  /** "보기" 링크 — 약관 · 처리방침 화면 경로 */
  to?: string;
  /** 줄 아래 작은 글씨 — 개인정보 줄엔 받는 항목 · 필수/선택 · 보유 기간 (심사가 보는 자리) */
  detail?: string;
}

export const CONSENT_TITLE = "시작하기 전에 확인해 주세요";

export const CONSENT_ITEMS: ConsentItem[] = [
  { id: "age", label: "만 14세 이상이에요", required: true },
  { id: "terms", label: "이용약관 동의", required: true, to: "/terms" },
  {
    id: "privacy",
    label: "개인정보 수집 · 이용 동의",
    required: true,
    to: "/privacy",
    detail: "이메일 · 닉네임(필수, 카카오 · 구글에서 받아요) · 탈퇴하면 바로 지워요",
  },
];

// 항목을 바꾸면 숫자를 올린다 — 이미 동의한 기기도 새 항목으로 다시 받는다
const KEY = "consent.v1";

export const hasConsent = (enabled = CONSENT_SHEET) => {
  if (!enabled || !CONSENT_ITEMS.length) return true;
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
};

export const saveConsent = () => {
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    /* 저장을 못 해도 이번 로그인은 간다 — 다음에 한 번 더 묻는다 */
  }
};

/** 로그인 버튼이 쓴다 — 시트가 꺼져 있거나 동의했으면 바로 start, 아니면 시트를 열고 "동의하고 계속하기" 에서 start */
export const useConsentGate = (enabled = CONSENT_SHEET) => {
  const [pending, setPending] = useState<(() => void) | null>(null);
  return {
    open: pending !== null,
    guard: (start: () => void) => (hasConsent(enabled) ? start() : setPending(() => start)),
    agree: () => {
      saveConsent();
      setPending(null);
      pending?.();
    },
    close: () => setPending(null),
  };
};
