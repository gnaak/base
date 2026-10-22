import { useState } from "react";
import { ArrowUpRight, Clock, Download, TrendingUp, Users } from "lucide-react";

import Button from "@/component/admin/ui/form/button";
import PageHeader from "@/component/admin/ui/pageHeader";
import Pagination from "@/component/admin/ui/pagination";
import Table, { type Column } from "@/component/admin/ui/table/table";
import StatCard from "@/component/admin/ui/statCard";

/**
 * 관리자 대시보드 — **샘플 화면이다.**
 *
 * 프로젝트마다 지우고 다시 쓰는 자리지만, 디자인 시스템을 어떻게 쓰는지
 * 보여주는 본보기이기도 하다:
 *
 * - `StatCard` 로 상단 지표, `loading` 을 넘기면 같은 높이의 스켈레톤이 자리를 잡는다
 *   (0을 먼저 그리면 실제 값으로 바뀔 때 숫자가 튀는 깜빡임이 된다)
 * - `Table` 은 `Row` 제네릭을 받는다 — `render` 의 인자에도 타입이 붙는다
 * - 깊이는 `border` 가 아니라 `shadow-border` 로 준다 (1px 링, 다크모드 자동 전환)
 * - 숫자가 세로로 정렬되는 곳에는 `tabular-nums`
 *
 * 실제 데이터는 `useGet` 으로 받아 `loading` 을 그대로 넘기면 된다:
 *
 *   const { data, isLoading } = useGet<Page<UserOut>>("api/admin/users", ["admin-users"]);
 */

interface RecentUser extends Record<string, unknown> {
  id: number;
  name: string;
  email: string;
  plan: "free" | "pro";
  active: boolean;
  joinedAt: string;
  lastLoginAt: string | null;
}

// 백엔드를 붙이기 전까지 화면을 확인하기 위한 예시 데이터. 상태 · 마지막 로그인은 tb_users 의 active · last_login_at
const SAMPLE_USERS: RecentUser[] = [
  { id: 1, name: "김하늘", email: "haneul@example.com", plan: "pro", active: true, joinedAt: "2026-09-19", lastLoginAt: "2026-10-04 09:12" },
  { id: 2, name: "이도윤", email: "doyun@example.com", plan: "free", active: true, joinedAt: "2026-09-18", lastLoginAt: "2026-10-03 21:40" },
  { id: 3, name: "박서준", email: "seojun@example.com", plan: "pro", active: false, joinedAt: "2026-09-18", lastLoginAt: "2026-09-25 14:03" },
  { id: 4, name: "최유나", email: "yuna@example.com", plan: "free", active: true, joinedAt: "2026-09-17", lastLoginAt: null },
  { id: 5, name: "정민서", email: "minseo@example.com", plan: "free", active: true, joinedAt: "2026-09-16", lastLoginAt: "2026-10-01 08:55" },
];

const planBadge = (plan: RecentUser["plan"]) => (
  <span
    className={[
      "inline-flex items-center rounded-subtle px-1.5 py-0.5 text-[11px] font-medium",
      plan === "pro"
        ? "bg-info-bg text-point-blue"
        : "bg-bg-sub text-text-sub shadow-border",
    ].join(" ")}
  >
    {plan === "pro" ? "Pro" : "Free"}
  </span>
);

const statusBadge = (active: boolean) => (
  <span
    className={[
      "inline-flex items-center rounded-subtle px-1.5 py-0.5 text-[11px] font-medium",
      active ? "bg-success-bg text-point-green" : "bg-error-bg text-point-red",
    ].join(" ")}
  >
    {active ? "활성" : "정지"}
  </span>
);

const dim = (value: string | null) => <span className="whitespace-nowrap tabular-nums text-text-sub">{value ?? "-"}</span>;

// 정렬은 기본(가운데)에 맡긴다 — 헤더 · 본문 · 날짜 열까지 전부. 맨 앞은 ID, 순서는 무엇 → 상태 → 날짜 (DESIGN-admin.md 0장 "표")
// 폭은 모든 열을 px 로 — 합이 본문 폭(약 1100px)에 가깝게. 남는 폭은 열마다 조금씩 나뉜다
// (% 로 나누면 열 사이가 휑하고, 한 열에 몰아주면 그 열만 길어진다)
const columns: Column<RecentUser>[] = [
  { key: "id", header: "ID", width: "72px", render: (row) => dim(String(row.id)) },
  { key: "name", header: "이름", width: "140px" },
  { key: "email", header: "이메일", width: "260px" },
  { key: "plan", header: "플랜", width: "100px", render: (row) => planBadge(row.plan) },
  { key: "active", header: "상태", width: "100px", render: (row) => statusBadge(row.active) },
  { key: "joinedAt", header: "가입일", width: "140px", render: (row) => dim(row.joinedAt) },
  { key: "lastLoginAt", header: "마지막 로그인", width: "200px", render: (row) => dim(row.lastLoginAt) },
];

const AdminMain = () => {
  const [page, setPage] = useState(1);

  // flex-1 — 레이아웃이 남는 높이를 넘긴다. 빈 상태 · 불러오기 실패만 남으면 EmptyState fill 이 그 가운데로
  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8 flex flex-col gap-8">
      {/* 페이지 머리 — 주 동작(등록 · 기간 이동 · 내보내기)은 actions 로 오른쪽 끝에 */}
      <PageHeader
        title="대시보드"
        description={
          <>
            샘플 화면입니다. <code className="font-mono text-[12px]">container/admin/main.tsx</code>
            를 프로젝트에 맞게 바꾸세요.
          </>
        }
        actions={
          <Button variant="sub2" leftIcon={<Download />}>
            내보내기
          </Button>
        }
      />

      {/* 지표 */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          icon={<Users className="w-3.5 h-3.5" />}
          label="전체 사용자"
          value={<span className="tabular-nums">1,284</span>}
          note="지난 7일 +42"
          large
        />
        <StatCard
          icon={<TrendingUp className="w-3.5 h-3.5" />}
          label="활성 세션"
          value={<span className="tabular-nums">312</span>}
          note="동시 접속 기준"
        />
        <StatCard
          icon={<ArrowUpRight className="w-3.5 h-3.5" />}
          label="오늘 가입"
          value={<span className="tabular-nums">18</span>}
        />
        <StatCard
          icon={<Clock className="w-3.5 h-3.5" />}
          label="평균 응답"
          value={<span className="tabular-nums">128ms</span>}
          note="최근 1시간"
          tone="danger"
        />
      </section>

      {/* 목록 — flex-1 까지 이어져야 빈 표가 화면 끝까지 늘어난다 (DESIGN-admin.md 0장 "표") */}
      <section className="flex flex-1 flex-col gap-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-[15px] font-semibold tracking-tight text-text-main">
            최근 가입
          </h2>
          <span className="text-[12px] text-text-sub">최근 5건</span>
        </div>
        <Table columns={columns} data={SAMPLE_USERS} size="md" />
      </section>

      {/* 표가 있으면 한 페이지여도 둔다 — 페이지 맨 바깥에 (기준 상자는 레이아웃) */}
      <Pagination page={page} total={SAMPLE_USERS.length} onChange={setPage} />
    </div>
  );
};

export default AdminMain;
