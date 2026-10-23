import { useState, useRef } from "react";
import { ChevronDown } from "lucide-react";
import Popover from "@/component/admin/ui/form/popover";

interface ComboBoxProps {
  value: string;
  onChange: (value: string) => void;
  options: string[];
  placeholder?: string;
  disabled?: boolean;
}

const ComboBox = ({ value, onChange, options, placeholder = "입력하거나 선택하세요", disabled = false }: ComboBoxProps) => {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  const filtered = options.filter((o) => o.toLowerCase().includes(value.toLowerCase()));

  return (
    <div ref={boxRef} className="relative w-full">
      <div
        className={`flex items-center h-8 px-3 gap-2 rounded-md border bg-input-bg transition-colors hover:border-line-strong ${
          disabled ? "opacity-40 cursor-not-allowed" : ""
        } ${open ? "border-line-strong" : "border-input-border"}`}
      >
        <input
          type="text"
          value={value}
          onChange={(e) => { onChange(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          placeholder={placeholder}
          disabled={disabled}
          className="flex-1 outline-none bg-transparent text-sm placeholder:text-text-placeholder"
        />
        <button
          type="button"
          onClick={() => !disabled && setOpen((v) => !v)}
          disabled={disabled}
          className="shrink-0"
        >
          <ChevronDown className={`w-4 h-4 text-text-disabled transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      </div>

      {/* 목록 — Popover 라 모달 끝에 잘리지 않고 밖으로 나온다 */}
      <Popover
        open={open && filtered.length > 0}
        anchorRef={boxRef}
        onClose={() => setOpen(false)}
        gap={4}
        matchWidth="exact"
        label="선택지"
        className="bg-bg-card border border-line rounded-md shadow-lg py-1.5 overflow-y-auto"
        style={{ maxHeight: "148px" }}
      >
        {filtered.map((opt) => (
          <button
            key={opt}
            type="button"
            onClick={() => { onChange(opt); setOpen(false); }}
            className={`w-full text-center h-8 text-sm px-3 ${
              value === opt ? "bg-primary/80 text-text-inverse" : "hover:bg-bg-hover"
            }`}
          >
            {opt}
          </button>
        ))}
      </Popover>
    </div>
  );
};

export default ComboBox;
