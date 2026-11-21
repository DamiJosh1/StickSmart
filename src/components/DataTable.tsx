import React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { TableSkeleton } from './Skeleton';
import { EmptyState } from './EmptyState';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right';
  sortable?: boolean;
  render: (row: T) => React.ReactNode;
  mobileLabel?: string;
  hideOnMobile?: boolean;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  data: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  onRowClick?: (row: T) => void;
  sortKey?: string;
  sortDirection?: 'asc' | 'desc';
  onSort?: (key: string) => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
}

export function DataTable<T>({
  columns,
  data,
  rowKey,
  loading = false,
  onRowClick,
  sortKey,
  sortDirection,
  onSort,
  emptyTitle = 'No records found',
  emptyDescription = 'There are no items matching your current view.',
  emptyActionLabel,
  onEmptyAction,
}: DataTableProps<T>) {
  if (loading) {
    return <TableSkeleton rows={5} columns={Math.min(columns.length, 6)} />;
  }

  if (data.length === 0) {
    return (
      <EmptyState
        title={emptyTitle}
        description={emptyDescription}
        actionLabel={emptyActionLabel}
        onAction={onEmptyAction}
      />
    );
  }

  return (
    <>
      {/* Desktop / Tablet Table */}
      <div className="hidden md:block overflow-x-auto rounded-[10px] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)]">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--surface-muted)]">
              {columns.map((col) => {
                const isSorted = sortKey === col.key;
                return (
                  <th
                    key={col.key}
                    scope="col"
                    className={`px-4 py-3 text-[12px] leading-[16px] font-medium text-[var(--text-secondary)] whitespace-nowrap ${
                      col.align === 'right' ? 'text-right' : 'text-left'
                    }`}
                  >
                    {col.sortable && onSort ? (
                      <button
                        type="button"
                        onClick={() => onSort(col.key)}
                        className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <span>{col.header}</span>
                        {isSorted ? (
                          sortDirection === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3.5 w-3.5 text-[var(--text-tertiary)]" aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)] text-[13px] leading-[18px]">
            {data.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={`min-h-[54px] transition-colors ${
                  onRowClick
                    ? 'cursor-pointer hover:bg-[var(--surface-muted)]/60'
                    : ''
                }`}
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={`px-4 py-3.5 align-middle text-[var(--text-primary)] ${
                      col.align === 'right' ? 'text-right' : 'text-left'
                    }`}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile Stacked Cards */}
      <div className="flex flex-col gap-3 md:hidden">
        {data.map((row) => (
          <div
            key={rowKey(row)}
            onClick={onRowClick ? () => onRowClick(row) : undefined}
            className={`rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)] ${
              onRowClick ? 'cursor-pointer active:bg-[var(--surface-muted)]' : ''
            }`}
          >
            <div className="flex flex-col gap-2.5">
              {columns
                .filter((col) => !col.hideOnMobile)
                .map((col, idx) => (
                  <div
                    key={col.key}
                    className={
                      idx === 0
                        ? 'text-[14px] leading-[20px] font-semibold text-[var(--text-primary)]'
                        : 'flex items-center justify-between gap-3 text-[13px] leading-[18px]'
                    }
                  >
                    {idx > 0 && (
                      <span className="text-[12px] text-[var(--text-secondary)]">
                        {col.mobileLabel ?? col.header}
                      </span>
                    )}
                    <div className={idx > 0 ? 'text-right text-[var(--text-primary)]' : ''}>
                      {col.render(row)}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
