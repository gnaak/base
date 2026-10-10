import EmptyState from "@/component/admin/ui/emptyState";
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
 * @property rowHeight     행 높이(px) — 데이터가 없을 때 rowCount 줄만큼 자리를 잡는다
 * @property striped       줄무늬(지브라) 스타일 적용 여부
 * @property rowCount      행 개수
 * @property onRowClick    각 행 클릭 시 호출되는 콜백
 */
interface TableBodyProps<Row extends TableRow> {
  columns: Column<Row>[];
  data: Row[];
  rowSizeClass: string;
  rowHeight: number;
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
 * - 데이터가 없으면 EmptyState(아이콘 + "데이터가 없습니다")를 가운데에 — 높이는 rowCount 줄만큼 그대로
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
  rowHeight,
  striped,
  rowCount,
  loading,
  onRowClick,
}: TableBodyProps<Row>) => {
  const target = rowCount && rowCount > 0 ? rowCount : data.length;
  const emptyCount = Math.max(0, target - data.length);

  // 데이터가 오기 전에 "데이터가 없습니다."를 띄우면 행이 들어올 때 화면이 뒤집힌다.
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

  // 데이터가 없으면 아이콘 + 한 줄을 가운데에. rowCount 가 있으면 그 줄 수만큼 높이를 지켜 페이지가 줄어들지 않게
  if (data.length === 0) {
    const height = rowCount && rowCount > 0 ? rowCount * rowHeight : undefined;
    return (
      <tbody>
        <tr>
          <td colSpan={columns.length} className="p-0 align-middle" style={{ height }}>
            <EmptyState />
          </td>
        </tr>
      </tbody>
    );
  }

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
              // 기본은 가운데 (헤더와 같다). 긴 글 · 금액처럼 꼭 필요한 열만 align 을 준다
              const alignClass =
                col.align === "left"
                  ? "text-left"
                  : col.align === "right"
                    ? "text-right"
                    : "text-center";

              return (
                <td
                  key={col.key}
                  className={[
                    "px-4 first:pl-6 last:pr-6 py-2.5 align-middle text-text-main",
                    alignClass,
                    index < data.length - 1 ? "border-b border-line" : "",
                  ].join(" ")}
                >
                  {col.render ? col.render(row) : defaultCell(row[col.key])}
                </td>
              );
            })}
          </tr>
        );
      })}

      {emptyCount > 0 &&
        Array.from({ length: emptyCount }).map((_, i) => (
          <tr key={`empty-${i}`} className={rowSizeClass}>
            {columns.map((col) => (
              <td
                key={col.key}
                className="px-4 first:pl-6 last:pr-6 py-2.5 bg-bg-card border-b border-line"
              >
                &nbsp;
              </td>
            ))}
          </tr>
        ))}
    </tbody>
  );
};

export default TableBody;
