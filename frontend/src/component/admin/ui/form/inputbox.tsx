import { useState } from "react";

type Size = "sm" | "md" | "lg";

type InputType =
  | "text"
  | "password"
  | "email"
  | "number"
  | "tel"
  | "url"
  | "search";

interface InputBoxProps {
  value?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  type?: InputType;
  className?: string;
  size?: Size;
  disabled?: boolean;
  success?: boolean;
  error?: boolean;
  errorMessage?: string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  onLeftIconClick?: () => void;
  onRightIconClick?: () => void;
  full?: boolean;
  width?: number; // ✅ 추가
  onBlur?: () => void;
  iconWidth?: number;
}

const InputBox = ({
  value = "",
  onChange,
  placeholder = "입력하세요",
  type = "text",
  className = "",
  size = "sm",
  disabled = false,
  success = false,
  error = false,
  errorMessage = "",
  leftIcon,
  rightIcon,
  full = true,
  width,
  onBlur,
  iconWidth = 4,
}: InputBoxProps) => {
  const [focused, setFocused] = useState(false);

  const sizeStyles = {
    // 기본 — 버튼 sm 과 같은 32px, 글자는 14px (DESIGN.md 0장 "크기 · 입력")
    sm: {
      wrapper: "h-8 text-sm px-3 gap-2",
      input: "text-sm",
      icon: "w-4 h-4",
    },
    md: {
      wrapper: "h-10 text-sm px-3 gap-2",
      input: "text-sm",
      icon: `w-${iconWidth} h-4`,
    },
    lg: {
      wrapper: "h-12 text-base px-3 gap-3",
      input: "text-base",
      icon: "w-5 h-5",
    },
  }[size];

  const borderColor = (() => {
    if (error) return "border-point-red";
    if (success) return "border-point-green";
    if (focused) return "border-line-strong";
    return "border-input-border hover:border-line-strong";
  })();

  const widthStyle = full ? "w-full" : width ? undefined : "inline-flex";

  const baseBg = className.includes("bg-") ? "" : "bg-input-bg";

  return (
    <>
      <div
        className={`
        flex items-center rounded-md border
        transition-colors
        ${baseBg}
        ${widthStyle}
        ${sizeStyles.wrapper}
        ${borderColor}
        ${disabled ? "opacity-40 cursor-not-allowed" : "cursor-text"}
        ${className}
        `}
        style={!full && width ? { width: `${width}px` } : undefined}
        onClick={() => !disabled && setFocused(true)}
      >
        {leftIcon && (
          <div
            className={`
          flex items-center justify-center
          ${sizeStyles.icon}
          leading-none shrink-0
          `}
          >
            {leftIcon}
          </div>
        )}

        <input
          type={type}
          value={value}
          onChange={(e) => onChange?.(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            onBlur?.();
          }}
          className={`
          flex-1 min-w-0 outline-none bg-transparent placeholder:text-text-placeholder
          ${sizeStyles.input}
          `}
        />

        {rightIcon && (
          <div
            className={`
            flex items-center justify-center
            ${sizeStyles.icon}
            leading-none shrink-0
            `}
          >
            {error ? (
              <div className="flex cursor-none rounded-full bg-point-red w-4 h-4 items-center justify-center text-text-inverse">
                <span>!</span>
              </div>
            ) : (
              rightIcon
            )}
          </div>
        )}
      </div>
      {error && (
        <span className="text-[12px] text-point-red">{errorMessage}</span>
      )}
    </>
  );
};

export default InputBox;
