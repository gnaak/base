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

  const NEEDLES = 10; // 막대 수 (12개면 표준 로딩 느낌)
  const SIZE = title ? 44 : 72;
  const THICK = title ? 5 : 8; // 막대 두께
  const LEN = 32; // 막대 길이
  const INNER_OFFSET = 58; // 이 값이 '간격'에 가장 큰 영향 줌 (낮출수록 간격 커짐)

  const spinner = (
    <div className="relative" style={{ width: SIZE, height: SIZE }} aria-hidden="true">
      {Array.from({ length: NEEDLES }).map((_, i) => (
        <span
          key={i}
          className="
            absolute left-1/2 top-1/2
            rounded-full origin-bottom
            bg-primary
            animate-needle-fade
          "
          style={{
            width: THICK,
            height: `${LEN}%`,
            transform: `rotate(${(360 / NEEDLES) * i}deg) translateY(-${INNER_OFFSET}%)`,
            animationDelay: `${(i * 1.2) / NEEDLES}s`,
            // primary 는 라이트에서 거의 검정, 다크에서 거의 흰색 — 어느 쪽 스크림 위에서도 보인다
            background:
              "linear-gradient(to bottom, rgb(var(--primary) / 0.25), rgb(var(--primary)))",
          }}
        />
      ))}
    </div>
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
        spinner
      )}
    </div>,
    document.body,
  );
};

export default Loading;
