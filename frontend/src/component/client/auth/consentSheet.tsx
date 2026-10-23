import { useState } from "react";
import { Link } from "react-router-dom";

import { CONSENT_ITEMS, CONSENT_TITLE, type ConsentItem } from "@/hooks/auth/consent";
import Checkbox from "@/component/client/ui/checkbox";
import Modal from "@/component/client/ui/modal";

interface ConsentSheetProps {
  open: boolean;
  onClose: () => void;
  onAgree: () => void;
  items?: ConsentItem[];
  title?: string;
}

/**
 * 로그인 동의 시트 — 휴대폰은 바텀시트. 전체 동의 + 항목 줄(필수 · 선택), 필수를 다 체크해야 "동의하고 계속하기".
 * 항목은 `hooks/auth/consent.ts` 에서 고친다 (DESIGN-app.md 0장 "시작 · 로그인 화면").
 */
const ConsentSheet = ({ open, onClose, onAgree, items = CONSENT_ITEMS, title = CONSENT_TITLE }: ConsentSheetProps) => {
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const all = items.every((item) => checked[item.id]);
  const ready = items.every((item) => !item.required || checked[item.id]);

  const handleAll = (value: boolean) => setChecked(Object.fromEntries(items.map((item) => [item.id, value])));

  return (
    <Modal
      sheet
      open={open}
      onClose={onClose}
      title={title}
      buttonCount={1}
      primaryText="동의하고 계속하기"
      primaryDisabled={!ready}
      onPrimary={onAgree}
    >
      <Checkbox size="md" checked={all} onChange={handleAll} label={<span className="font-semibold">전체 동의</span>} />
      <div className="my-2 border-t border-line" />
      <ul className="m-0 flex list-none flex-col p-0">
        {items.map((item) => (
          <li key={item.id} className="flex flex-col">
            <div className="flex items-center justify-between gap-3">
              <Checkbox
                size="md"
                checked={Boolean(checked[item.id])}
                onChange={(value) => setChecked((prev) => ({ ...prev, [item.id]: value }))}
                label={`(${item.required ? "필수" : "선택"}) ${item.label}`}
              />
              {item.to && (
                <Link
                  to={item.to}
                  aria-label={`${item.label} 보기`}
                  className="shrink-0 text-[12px] text-text-sub underline underline-offset-2 hover:text-text-main"
                >
                  보기
                </Link>
              )}
            </div>
            {/* 체크 칸(20px) + 간격(10px) 만큼 들여 글자와 줄을 맞춘다 */}
            {item.detail && <p className="m-0 mt-1 pl-[30px] text-[12px] leading-snug text-text-sub">{item.detail}</p>}
          </li>
        ))}
      </ul>
    </Modal>
  );
};

export default ConsentSheet;
