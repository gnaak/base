import React from "react";
import kakao from "@/assets/client/login/kakao.svg";
import ConsentSheet from "@/component/client/auth/consentSheet";
import { useConsentGate } from "./consent";
import { useDevLogin } from "./devLogin";
import { beginOAuth } from "./oauthState";

interface KakaoLoginBtnProps {
  client_id?: string;
  redirect_uri?: string;
  scopeParam?: string;
  className?: string;
  children?: React.ReactNode;
}

const client_id_env = import.meta.env.VITE_APP_PUBLIC_KAKAO_REST_API_KEY;
const redirect_uri_env = import.meta.env.VITE_APP_PUBLIC_KAKAO_REDIRECT_URI;

/**
 * Kakao OAuth2 로그인 버튼 컴포넌트
 *
 * 카카오 인증 페이지(`https://kauth.kakao.com/oauth/authorize`)로
 * 리다이렉트 시켜주는 버튼입니다.
 *
 * @param client_id 카카오 REST API 키 (Kakao Developers에서 발급)
 * @param redirect_uri 로그인 후 리다이렉트될 URI (Kakao Developers에 등록 필요)
 * @param scopeParam 요청할 권한 스코프 (예: "profile_nickname,account_email")
 * @param className 버튼에 적용할 CSS 클래스
 * @param children 버튼 안에 표시할 내용 (텍스트/아이콘 등)
 *
 * @example
 * <KakaoLoginBtn
 *   client_id="카카오RESTAPI키"
 *   redirect_uri="http://localhost:3000/auth/kakao/callback"
 *   scopeParam="profile_nickname,account_email"
 *   className="bg-kakao text-kakao-text px-4 py-2 rounded"
 * >
 *   카카오로 로그인
 * </KakaoLoginBtn>
 */
const KakaoLoginBtn = ({
  client_id = client_id_env,
  redirect_uri = redirect_uri_env,
  scopeParam,
}: KakaoLoginBtnProps) => {
  // 개발 서버에서 키가 비어 있으면 로컬 테스트 고객으로 (devLogin.ts)
  const devLogin = useDevLogin(client_id);
  // 이 기기에서 처음 누르면 동의 시트부터 (consent.ts)
  const gate = useConsentGate();
  const kakaoAuth = () => {
    if (devLogin) return void devLogin();
    // 로그인 뒤 돌아갈 곳. state 에 싣지 않고 sessionStorage 에 둔다 (oauthState.ts)
    const next = new URLSearchParams(window.location.search).get("next");
    const params = new URLSearchParams({
      client_id,
      redirect_uri,
      response_type: "code",
      lang: "ko",
      state: beginOAuth("kakao", next),
      ...(scopeParam ? { scope: scopeParam } : {}),
    });
    window.location.href = `https://kauth.kakao.com/oauth/authorize?${params}`;
  };

  return (
    <>
      <button
        className="w-full py-3.5 rounded-xl flex items-center justify-center gap-3 active:scale-[0.98] transition-all bg-kakao hover:bg-kakao-hover"
        onClick={() => gate.guard(kakaoAuth)}
      >
        <img src={kakao} alt="kakao login" className="w-5 h-5" />
        <span className="text-sm font-semibold text-kakao-text">카카오로 계속하기</span>
      </button>
      <ConsentSheet open={gate.open} onClose={gate.close} onAgree={gate.agree} />
    </>
  );
};

export default KakaoLoginBtn;
