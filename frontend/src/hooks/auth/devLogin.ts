import { useNavigate } from "react-router-dom";
import { baseURL } from "@/hooks/common/useAPI";
import { useAuth } from "@/hooks/common/useAuth";
import { safeNext } from "./oauthState";

/**
 * 개발 서버에서 OAuth 키가 비어 있으면 소셜 로그인 버튼이 이걸 부른다 — 로컬 테스트 고객 `test` / `1234` 로 들어간다.
 * 키 발급 전에도 로그인 뒤 화면을 볼 수 있게. 계정은 `/start` 의 `prepare_local admin` 이 로컬 DB 에 만든다.
 *
 * 운영 빌드에서는 `import.meta.env.DEV` 가 false 라 이 길이 통째로 빠진다 (키가 없으면 버튼이 그냥 카카오 · 구글로 간다).
 * 앱이 고객 이메일 로그인을 막는다면 로컬(APP_ENV=local)만은 열어 둘 것 — 아니면 이 버튼이 401 이다.
 */
export const DEV_USER = { email: "test", password: "1234" } as const;

export const useDevLogin = (clientId: string | undefined) => {
  const navigate = useNavigate();
  const { syncAuth } = useAuth();

  if (!import.meta.env.DEV || clientId) return null;

  return async () => {
    const response = await fetch(`${baseURL}/api/auth/login`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...DEV_USER, type: "user" }),
    });
    if (!response.ok) {
      window.alert(
        `개발용 테스트 계정(${DEV_USER.email} / ${DEV_USER.password})으로 들어가지 못했어요 (${response.status}).\n` +
          "backend 에서 uv run python -m scripts.prepare_local admin 을 한 번 돌려 주세요.",
      );
      return;
    }
    syncAuth();
    navigate(safeNext(new URLSearchParams(window.location.search).get("next")) || "/", { replace: true });
  };
};
