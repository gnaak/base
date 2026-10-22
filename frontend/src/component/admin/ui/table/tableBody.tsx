import Skeleton from "@/component/admin/ui/skeleton";
import type { Column, TableRow } from "./table";

/**
 * `render`가 없을 때의 기본 셀 표시. 객체·배열은 `render`로 직접 그릴 것.
 * 값이 없으면 `-` (DESIGN.md 0장 — 긴 줄표 `—` 가 아니다). `render` 를 쓰는 열도 빈 값은 `-` 로
 */
const defaultCell = (value: unknown): React.ReactNode =>
  value === null || value === undefined || value === "" ? "-" : String(value);

/**
 * TableBody 컴포넌트 Props
 *
 * @property columns       테이블 컬럼 정보 배열
 * @property data          렌더링할 실제 데이터 배열
 * @property rowSizeClass  테이블 행 높이/텍스트 크기 클래스 (Table 컴포넌트에서 계산해 전달)
 * @property striped       줄무늬(지브라) 스타일 적용 여부
 * @property rowCount      불러오는 중 스켈레톤 줄 수. 데이터가 있으면 있는 만큼만 그린다 (빈 줄을 깔지 않는다)
 * @property onRowClick    각 행 클릭 시 호출되는 콜백
 */
interface TableBodyProps<Row extends TableRow> {
  columns: Column<Row>[];
  data: Row[];
  rowSizeClass: string;
  striped: boolean;
  rowCount?: number;
  loading?: boolean;
  onRowClick?: (row: Row) => void;
}

/** 로딩 중 표시할 기본 행 수. */
const SKELETON_ROWS = 8;

/**
 * TableBody 컴포넌트
 *
 * - 컬럼 정의(columns)에 따라 각 셀을 렌더링
 * - render 속성이 있는 경우 커스텀 렌더링 적용
 * - striped 옵션이 true면 홀수 행에 배경색 적용
 * - onRowClick이 전달되면 각 행 클릭 가능
 * - 데이터가 없으면 빈 본문 — EmptyState 는 Table 이 머리줄 아래 flex-1 상자로 그린다
 *
 * @example 기본 사용
 * ```tsx
 * <TableBody
 *   columns={columns}
 *   data={rows}
 *   rowSizeClass="text-sm h-10"
 *   striped
 * />
 * ```
 */
const TableBody = <Row extends TableRow>({
  columns,
  data,
  rowSizeClass,
  striped,
  rowCount,
  loading,
  onRowClick,
}: TableBodyProps<Row>) => {
  // 데이터가 오기 전에 "데이터가 없어요."를 띄우면 행이 들어올 때 화면이 뒤집힌다.
  if (loading && data.length === 0) {
    const rows = rowCount && rowCount > 0 ? rowCount : SKELETON_ROWS;
    return (
      <tbody>
        {Array.from({ length: rows }).map((_, i) => (
          <tr key={`skeleton-${i}`} className={rowSizeClass}>
            {columns.map((col) => (
              <td
                key={col.key}
                className="px-4 first:pl-6 last:pr-6 py-2.5 align-middle bg-bg-card border-b border-line"
              >
                <Skeleton className="h-3 w-full" />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    );
  }

  if (data.length === 0) return <tbody />;

  return (
    <tbody>
      {data.map((row, index) => {
        const stripedClass =
          striped && index % 2 === 1 ? "bg-bg-sub" : "bg-bg-card";
        const clickable = !!onRowClick;
        return (
          <tr
            key={`row-${index}`}
            className={[
              rowSizeClass,
              stripedClass,
              "transition-colors hover:bg-bg-hover",
              clickable ? "cursor-pointer" : "",
            ].join(" ")}
            onClick={() => {
              if (onRowClick) onRowClick(row);
            }}
          >
            {columns.map((col) => {
              // 모든 열 가운데 · 한 칸은 한 줄 — 넘치면 말줄임(…), 기본 칸은 마우스를 올리면 전체 (DESIGN-admin.md 0장 "표").
              // render 로 그린 칸은 title 을 직접 단다
              const plain = col.render ? null : defaultCell(row[col.key]);
              return (
                <td
                  key={col.key}
                  title={typeof plain === "string" && plain !== "-" ? plain : undefined}
                  className={[
                    "px-4 first:pl-6 last:pr-6 py-2.5 align-middle text-center text-text-main",
                    "whitespace-nowrap overflow-hidden text-ellipsis",
                    index < data.length - 1 ? "border-b border-line" : "",
                  ].join(" ")}
                >
                  {col.render ? col.render(row) : plain}
                </td>
              );
            })}
          </tr>
        );
      })}
    </tbody>
  );
};

export default TableBody;
