import { User, Lock, Eye, EyeOff, Loader2, ArrowRight } from "lucide-react";
import InputBox from "@/component/admin/ui/form/inputbox";

interface LoginFormProps {
  adminId: string;
  setAdminId: (val: string) => void;
  password: string;
  setPassword: (val: string) => void;
  showPw: boolean;
  setShowPw: (val: boolean) => void;
  onSubmit: (e: React.FormEvent) => void;
  isLoading?: boolean;
}

const LoginForm = ({
  adminId,
  setAdminId,
  password,
  setPassword,
  showPw,
  setShowPw,
  onSubmit,
  isLoading = false,
}: LoginFormProps) => {
  const disabled = !adminId || !password || isLoading;

  // 입력칸은 md — 아래 꽉 찬 로그인 버튼(40px)과 세로로 쌓여 높이를 맞춘다
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <label className="text-[12px] font-medium text-text-sub">
          관리자 ID
        </label>
        <InputBox
          size="md"
          type="text"
          value={adminId}
          placeholder="admin"
          onChange={(val) => setAdminId(val)}
          className="bg-bg-sub/60"
          leftIcon={<User className="w-4 h-4 text-text-disabled" />}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-[12px] font-medium text-text-sub">
          비밀번호
        </label>
        <InputBox
          size="md"
          type={showPw ? "text" : "password"}
          value={password}
          placeholder="••••••••"
          onChange={(val) => setPassword(val)}
          className="bg-bg-sub/60"
          leftIcon={<Lock className="w-4 h-4 text-text-disabled" />}
          onRightIconClick={() => setShowPw(!showPw)}
          rightIcon={
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                setShowPw(!showPw);
              }}
              className="flex items-center justify-center text-text-disabled hover:text-text-sub transition-colors"
              aria-label={showPw ? "비밀번호 숨기기" : "비밀번호 표시"}
            >
              {showPw ? (
                <Eye className="w-4 h-4" />
              ) : (
                <EyeOff className="w-4 h-4" />
              )}
            </button>
          }
        />
      </div>

      <button
        type="submit"
        disabled={disabled}
        className="
          mt-1 inline-flex items-center justify-center gap-1.5 h-10 rounded-xl
          bg-primary text-text-inverse text-[13px] font-medium
          hover:bg-primary/90 active:scale-[0.99]
          disabled:bg-bg-active disabled:text-text-disabled disabled:cursor-not-allowed disabled:active:scale-100
          transition-all
        "
      >
        {isLoading ? (
          <>
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            로그인 중...
          </>
        ) : (
          <>
            로그인
            <ArrowRight className="w-3.5 h-3.5" />
          </>
        )}
      </button>
    </form>
  );
};

export default LoginForm;
