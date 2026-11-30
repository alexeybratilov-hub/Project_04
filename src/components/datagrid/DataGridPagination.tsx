import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface DataGridPaginationProps {
  totalFilteredRows: number;
  pageStartIdx: number;
  pageSize: number;
  safePage: number;
  totalPages: number;
  onChangePageSize: (size: number) => void;
  onPrevPage: () => void;
  onNextPage: () => void;
}

export const DataGridPagination: React.FC<DataGridPaginationProps> = ({
  totalFilteredRows,
  pageStartIdx,
  pageSize,
  safePage,
  totalPages,
  onChangePageSize,
  onPrevPage,
  onNextPage
}) => {
  if (totalFilteredRows <= 50) return null;

  return (
    <div className="h-9 px-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300 shrink-0">
      <div className="flex items-center gap-3">
        <span className="font-mono tabular-nums">
          Показаны {pageStartIdx + 1}–{Math.min(pageStartIdx + pageSize, totalFilteredRows)} из{' '}
          <strong>{totalFilteredRows.toLocaleString('ru-RU')}</strong>
        </span>
        <label className="hidden sm:flex items-center gap-1.5 text-slate-500">
          <span>На странице:</span>
          <select
            value={pageSize}
            onChange={(e) => onChangePageSize(Number(e.target.value))}
            className="px-1.5 py-0.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-[11px] font-mono"
          >
            <option value={50}>50</option>
            <option value={100}>100</option>
            <option value={250}>250</option>
            <option value={500}>500</option>
          </select>
        </label>
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={onPrevPage}
          className="p-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
          title="Предыдущая страница"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
        <span className="font-mono tabular-nums px-2">
          {safePage} / {totalPages}
        </span>
        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={onNextPage}
          className="p-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
          title="Следующая страница"
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
