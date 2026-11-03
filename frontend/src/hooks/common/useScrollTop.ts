import { useEffect } from "react";
import { useLocation } from "react-router-dom";

/**
 * 페이지(경로)가 바뀌면 맨 위에서 시작한다 — SPA 는 앞 페이지의 스크롤 위치가 그대로 남아 새 페이지가 중간에서 열린다.
 * "/#contact" 처럼 칸을 정한 주소는 건드리지 않는다 (그 페이지가 직접 그 칸으로 내려간다). 레이아웃에서 한 번 부른다
 */
export const useScrollTop = () => {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    // html 의 scroll-behavior: smooth 를 따르면 위로 미끄러지는 모습이 보인다 — 페이지가 바뀔 때는 바로 맨 위
    if (!hash) window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [pathname, hash]);
};
