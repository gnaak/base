import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

interface LoadingProps {
  /** 스피너 아래 큰 글 — 무엇을 하는 중인지 (예: "구성안을 만들고 있어요"). 없으면 스피너만 */
  title?: string;
  /** 예상 소요 시간(초) — "약 N초 정도 걸려요" + 지난 시간을 함께 보여 준다 */
  estimateSeconds?: number;
}

/**
 * 화면 전체를 어둡게 덮고 기다리게 하는 로딩 — AI 생성처럼 몇 초 이상 걸리는 일에 쓴다 (DESIGN-admin.md 0장 "흐름 · 기다림").
 * 덮는 동안 뒤 화면은 눌리지 않는다. 확인 창(z-100)보다는 아래에 깐다.
 */
const Loading = ({ title, estimateSeconds }: LoadingProps) => {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    document.body.style.overflow = "hidden";
    const started = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => {
      document.body.style.overflow = "";
      window.clearInterval(timer);
    };
  }, []);

  // 고객 킷 Spinner(md 24px)와 같은 도는 원. 제목이 없어도 카드 상자 안에 띄운다 —
  // 어두운 덮개 위에 바로 두면 라이트 · 다크 모두에서 보이는 글자색 토큰이 없다
  const spinner = (
    <span
      aria-hidden="true"
      className="inline-block h-6 w-6 shrink-0 rounded-full border-2 border-current border-t-transparent text-text-main animate-spin"
    />
  );

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-overlay/50 px-4" role="status" aria-live="polite">
      {title ? (
        <div className="flex w-full max-w-xs flex-col items-center gap-4 rounded-comfy bg-bg-card px-6 py-7 text-center shadow-lg">
          {spinner}
          <div className="flex flex-col gap-1">
            <p className="text-[15px] font-semibold tracking-heading text-text-main">{title}</p>
            {estimateSeconds !== undefined && (
              <p className="text-[13px] text-text-sub">약 {estimateSeconds}초 정도 걸려요</p>
            )}
          </div>
          <p className="text-[12px] tabular-nums text-text-disabled">{elapsed}초 지났어요</p>
        </div>
      ) : (
        <div className="rounded-comfy bg-bg-card p-6 shadow-lg">{spinner}</div>
      )}
    </div>,
    document.body,
  );
};

export default Loading;
