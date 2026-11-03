import { useGet } from "@/hooks/common/useAPI";
import { UserDetail } from "@/types/user";
import { Outlet } from "react-router-dom";
import { useAuth } from "@/hooks/common/useAuth";
import Spinner from "@/component/client/ui/spinner";
import { useScrollTop } from "@/hooks/common/useScrollTop";

/**
 * 고객 레이아웃. 최상단 `.theme-client` 가 고객 화면 테마의 범위다 —
 * phase 1 "디자인 기반" 이 여기에 `data-theme="{기본 테마}"` 를 달고, index.css 의
 * `.theme-client[data-theme="x"]` 가 색·모양·글꼴 토큰을 덮어쓴다 (DESIGN-client.md "고객 화면 킷").
 * 글자색·배경을 여기서 다시 잡는 이유: body 의 값은 :root 토큰으로 계산돼 내려와 테마가 닿지 않는다.
 */
const ClientLayOut = () => {
  const { user, isLoading } = useAuth();
  const { data: meData } = useGet<UserDetail>("api/user/me", ["me"], !!user);
  useScrollTop();

  // min-h-svh-safe — 화면 한 장 (min-h-full 은 부모 높이가 없어 내용 높이에서 끊기고 아래가 :root 색으로 비었다).
  // 그 안을 화면이 flex-1 로 채운다 — 머리 · 본문 · 바닥만 있는 화면은 스크롤 없이 한 장, 본문은 `PageContainer fill`.
  // 바닥(footer)을 레이아웃에 두면 아래 flex-1 칸 다음에 둔다
  return (
    <div className="theme-client relative flex min-h-svh-safe flex-col bg-bg text-text-main">
      {isLoading ? (
        <div className="flex w-full flex-1 items-center justify-center text-primary">
          <Spinner size="lg" label="불러오는 중" />
        </div>
      ) : (
        <div className="flex w-full flex-1 flex-col">
          <Outlet context={{ user, meData }} />
        </div>
      )}
    </div>
  );
};
export default ClientLayOut;
