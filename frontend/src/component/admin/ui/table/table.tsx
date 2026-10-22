import EmptyState from "@/component/admin/ui/emptyState";
import TableHeader from "./tableHeader";
import TableBody from "./tableBody";

/**
 * 테이블 행 높이 및 텍스트 크기 타입
 */
export type Size = "sm" | "md" | "lg";

/**
 * Table 열(Column) 정의
 *
 * @property key     행 데이터에서 읽을 key
 * @property header  테이블 헤더에 표시될 텍스트
 * @property width   개별 컬럼 가로 너비 — px 로 (DESIGN-admin.md 0장 "표")
 * @property render  셀 커스텀 렌더 함수(row → ReactNode)
 *
 * 정렬 옵션은 없다 — 모든 열이 가운데다 (긴 글 · 금액도)
 */
/** 테이블이 다루는 행. 값의 타입은 자유이고, 표시 방법은 `Column.render`로 정한다. */
export type TableRow = Record<string, unknown>;

export interface Column<Row extends TableRow = TableRow> {
  key: string;
  header: string;
  width?: string;
  render?: (row: Row) => React.ReactNode;
  icon?: React.ReactNode;
}

/** 헤더는 행 데이터를 보지 않으므로 `render`를 뺀 형태만 받는다 (변성 문제 회피). */
export type HeaderColumn = Omit<Column, "render">;

/**
 * Table 컴포넌트 Props
 *
 * @property columns    테이블 컬럼 설정 배열
 * @property data       테이블에 표시할 데이터
 * @property size       행 크기(sm/md/lg)
 * @property striped    홀/짝 줄 배경색 적용 여부
 * @property className  외부 wrapper 커스텀 클래스
 * @property onRowClick 행 클릭 시 호출되는 콜백(row 전달)
 * @property rowCount 데이터가 없을 때 빈 상태의 최소 높이 · 불러오는 중 스켈레톤 줄 수. 데이터가 있으면 있는 만큼만 그린다 — 모자란 줄을 빈 줄로 채우지 않는다
 *                    (선만 있는 빈 줄이 깔려 표가 덜 그려진 것처럼 보인다. 페이지네이션은 레이아웃이 화면 아래에 붙여 둔다)
 * @property loading   데이터 로딩 중이면 빈 상태 대신 스켈레톤 행을 표시
 */
interface TableProps<Row extends TableRow> {
  columns: Column<Row>[];
  data: Row[];
  size?: Size;
  striped?: boolean;
  className?: string;
  onRowClick?: (row: Row) => void;
  rowCount?: number;
  loading?: boolean;
  icon?: React.ReactNode;
  /** 데이터가 없을 때 아이콘 아래 한 줄 — 무엇이 없는지 (예: "아직 등록한 부자재가 없어요"). 기본 "데이터가 없어요" */
  emptyTitle?: React.ReactNode;
  /** 표의 접근성 이름 (예: "주문 목록") — E2E 도 이 이름으로 찾는다 */
  "aria-label"?: string;
}

/**
 * 테이블 행 사이즈별 클래스
 */
const sizeStyles: Record<Size, string> = {
  sm: "text-xs h-8",
  md: "text-sm h-10",
  lg: "text-base h-12",
};

/** 행 높이(px) — 데이터가 없을 때 `rowCount` 줄만큼 자리를 잡는 데 쓴다 (위 h-8 · h-10 · h-12 와 같다) */
const rowHeights: Record<Size, number> = { sm: 32, md: 40, lg: 48 };

/** rowCount 를 안 주면 빈 상태가 차지할 최소 줄 수 */
const DEFAULT_EMPTY_ROWS = 5;

/**
 * 재사용 가능한 Table 컴포넌트
 *
 * - columns 배열을 기반으로 header/body 자동 구성
 * - render 함수로 셀 단위 커스텀 UI 가능
 * - striped 옵션으로 줄무늬 테이블 표현
 * - row 클릭 핸들링(onRowClick) 지원
 *
 * @example 기본 사용
 * ```tsx
 * const columns = [
 *   { key: "name", header: "이름" },
 *   { key: "age", header: "나이", width: "80px" },
 * ];
 *
 * <Table columns={columns} data={rows} />
 * ```
 *
 * @example 커스텀 렌더링
 * ```tsx
 * const columns = [
 *   {
 *     key: "status",
 *     header: "상태",
 *     render: (row) => <StatusTag type={row.status} />,
 *   },
 * ];
 * ```
 */
const Table = <Row extends TableRow>({
  columns,
  data,
  size = "md",
  striped = false,
  className = "",
  onRowClick,
  rowCount,
  loading,
  emptyTitle,
  "aria-label": ariaLabel,
}: TableProps<Row>) => {
  const rowSizeClass = sizeStyles[size];
  // 열 폭이 전부 px 면 그 합 밑으로는 줄이지 않는다 — 좁은 화면에서 열이 뭉개지지 않고 표만 가로로 밀린다
  const pxWidths = columns.map((col) => (col.width?.endsWith("px") ? parseInt(col.width, 10) : NaN));
  const minWidth = pxWidths.length > 0 && pxWidths.every((n) => !Number.isNaN(n)) ? pxWidths.reduce((a, b) => a + b, 0) : undefined;
  // 비었고 로딩이 아니면 머리줄 아래에 빈 상태 상자 — 부모가 flex 높이를 주면 화면 끝까지 늘어난다 (DESIGN-admin.md 0장 "표")
  const isEmpty = data.length === 0 && !loading;
  const emptyMinHeight = (rowCount && rowCount > 0 ? rowCount : DEFAULT_EMPTY_ROWS) * rowHeights[size];
  return (
    <div
      className={[
        "relative w-full flex flex-col overflow-hidden",
        "rounded-xl bg-bg-card ring-1 ring-line",
        isEmpty ? "flex-1" : "",
        className,
      ].join(" ")}
    >
      {/* 가로 스크롤은 표만 — 빈 상태는 이 밖에 둬야 표가 넘쳐도 보이는 폭의 가운데에 온다 */}
      <div className="w-full overflow-x-auto">
        <table aria-label={ariaLabel} className="table-fixed w-full border-collapse" style={minWidth ? { minWidth } : undefined}>
          <TableHeader columns={columns} rowSizeClass={rowSizeClass} />
          <TableBody
            columns={columns}
            data={data}
            rowSizeClass={rowSizeClass}
            striped={striped}
            rowCount={rowCount}
            loading={loading}
            onRowClick={onRowClick}
          />
        </table>
      </div>
      {isEmpty && (
        <div data-testid="table-empty" className="flex flex-1 flex-col justify-center" style={{ minHeight: emptyMinHeight }}>
          <EmptyState title={emptyTitle} />
        </div>
      )}
    </div>
  );
};

export default Table;
