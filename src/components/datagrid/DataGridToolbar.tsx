import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Check,
  Columns,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Plus,
  Rows3,
  Search,
  Trash2,
  X
} from 'lucide-react';
import { Column, GridRowDensity } from '../../types/database';
import { ValidationDiscrepancy } from '../../services/excelService';
import { GridSelection, SelectionBounds } from '../dataGridSelection';
import { StatusBanner } from '../ui';

interface DataGridToolbarProps {
  tabName: string;
  totalRowCount: number;
  columns: Column[];
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  hasDeadlineCols: boolean;
  deadlineFilter: 'all' | 'attention' | 'overdue' | 'due_soon' | 'missing';
  onDeadlineFilterChange: (value: 'all' | 'attention' | 'overdue' | 'due_soon' | 'missing') => void;
  brokenRelationsCount: number;
  onlyBrokenRelations: boolean;
  onToggleOnlyBrokenRelations: () => void;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
  rowDensity: GridRowDensity;
  onToggleRowDensity: () => void;
  sharedNormativeCount?: number;
  attachedDocsCount: number;
  tabTemplatesCount: number;
  selectedRowIds: Set<string>;
  onAddRow: () => void;
  onOpenExcelImport: () => void;
  onExportExcel: () => void;
  onOpenColumnEditor: () => void;
  onOpenNormativeDocs: () => void;
  onOpenTemplates: (selectedRowIds?: string[]) => void;
  inlinePasteAlert: { error: string; discrepancies: ValidationDiscrepancy[] } | null;
  onCloseInlinePasteAlert: () => void;
  renameError: string | null;
  onCloseRenameError: () => void;
  confirmDeleteBulk: boolean;
  onSetConfirmDeleteBulk: (value: boolean) => void;
  onDeleteSelectedRows: () => void;
  onClearSelectedRows: () => void;
  gridSelection: GridSelection | null;
  selectionBounds: SelectionBounds | null;
  copiedFeedback: { cellCount: number; rowCount: number; colCount: number } | null;
  onCopySelectionToClipboard: () => void;
  onClearGridSelection: () => void;
}

export const DataGridToolbar: React.FC<DataGridToolbarProps> = ({
  tabName,
  totalRowCount,
  columns,
  searchInputRef,
  searchQuery,
  onSearchQueryChange,
  hasDeadlineCols,
  deadlineFilter,
  onDeadlineFilterChange,
  brokenRelationsCount,
  onlyBrokenRelations,
  onToggleOnlyBrokenRelations,
  hasActiveFilters,
  onResetFilters,
  rowDensity,
  onToggleRowDensity,
  sharedNormativeCount,
  attachedDocsCount,
  tabTemplatesCount,
  selectedRowIds,
  onAddRow,
  onOpenExcelImport,
  onExportExcel,
  onOpenColumnEditor,
  onOpenNormativeDocs,
  onOpenTemplates,
  inlinePasteAlert,
  onCloseInlinePasteAlert,
  renameError,
  onCloseRenameError,
  confirmDeleteBulk,
  onSetConfirmDeleteBulk,
  onDeleteSelectedRows,
  onClearSelectedRows,
  gridSelection,
  selectionBounds,
  copiedFeedback,
  onCopySelectionToClipboard,
  onClearGridSelection
}) => {
  return (
    <>
      {/* Grid Toolbar */}
      <div className="min-h-10 px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0 bg-[color:var(--lg-data-surface-strong)] text-xs">
        {/* Left: Search + Quick Filters */}
        <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-[220px]">
          <div className="relative w-full max-w-[260px]">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder={`Поиск в «${tabName}»... (Ctrl+F)`}
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              className="w-full pl-8 pr-2.5 py-1 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-hidden focus:border-blue-500 transition-colors"
            />
          </div>

          {hasDeadlineCols && (
            <select
              aria-label="Фильтр по срокам"
              value={deadlineFilter}
              onChange={(e) =>
                onDeadlineFilterChange(
                  e.target.value as 'all' | 'attention' | 'overdue' | 'due_soon' | 'missing'
                )
              }
              className="px-2 py-1 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-700 dark:text-slate-200 focus:outline-hidden focus:border-blue-500 cursor-pointer"
              title="Быстрый фильтр по статусу сроков"
            >
              <option value="all">Сроки: все</option>
              <option value="attention">Требуют внимания</option>
              <option value="overdue">Только просроченные</option>
              <option value="due_soon">Скоро срок</option>
              <option value="missing">Без данных</option>
            </select>
          )}

          {brokenRelationsCount > 0 && (
            <button
              type="button"
              onClick={onToggleOnlyBrokenRelations}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                onlyBrokenRelations
                  ? 'bg-amber-600 text-white border-amber-700'
                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800 hover:bg-amber-100'
              }`}
              title="Показать только строки с ненайденными значениями связей"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="tabular-nums">Битые связи · {brokenRelationsCount}</span>
            </button>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 shrink-0 cursor-pointer px-1.5 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Сбросить
            </button>
          )}
        </div>

        {/* Right: Actions + Density (labels always visible, wraps cleanly on narrow/scaled viewports) */}
        <div className="flex flex-wrap items-center gap-1.5 max-w-full">
          <button
            type="button"
            onClick={onAddRow}
            className="flex items-center gap-1.5 px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium text-xs shadow-xs transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>Добавить запись</span>
          </button>

          <button
            type="button"
            onClick={onOpenExcelImport}
            className="flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
            title="Загрузка данных из Excel (.xlsx / .csv)"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>Импорт Excel</span>
          </button>

          <button
            type="button"
            onClick={onExportExcel}
            className="flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
            title="Выгрузить текущую вкладку в файл Excel (.xlsx)"
          >
            <Download className="w-3.5 h-3.5 text-blue-600 shrink-0" />
            <span>Экспорт</span>
          </button>

          <button
            type="button"
            onClick={onOpenColumnEditor}
            className="flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
            title="Управление структурой столбцов, шириной, названиями и связями"
          >
            <Columns className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span>Столбцы</span>
          </button>

          <button
            type="button"
            onClick={onToggleRowDensity}
            className="flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
            title={
              rowDensity === 'compact'
                ? 'Плотность строк: Компактно (нажмите для обычной)'
                : 'Плотность строк: Обычная (нажмите для компактной)'
            }
          >
            <Rows3 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span>{rowDensity === 'compact' ? 'Компактно' : 'Обычный'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenNormativeDocs}
            className="relative flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
            title="Прикрепленные нормативные документы (ГОСТ / Приказы Минтруда)"
          >
            <BookOpen className="w-3.5 h-3.5 text-purple-600 shrink-0" />
            <span>Нормативы</span>
            {(sharedNormativeCount ?? attachedDocsCount) > 0 && (
              <span className="text-[11px] text-purple-700 dark:text-purple-300 font-mono tabular-nums font-semibold">
                · {sharedNormativeCount ?? attachedDocsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onOpenTemplates(selectedRowIds.size > 0 ? Array.from(selectedRowIds) : undefined)}
            className="flex items-center gap-1.5 px-2.5 py-1 bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/60 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
            title="Шаблоны, привязанные к этой таблице (DOCX и PDF)"
          >
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span>Шаблоны</span>
            {tabTemplatesCount > 0 && (
              <span className="text-[11px] font-mono tabular-nums font-semibold opacity-80">
                · {tabTemplatesCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Inline Paste Error Banner */}
      {inlinePasteAlert && (
        <div className="px-4 py-2.5 bg-red-50 dark:bg-red-950/50 border-b border-red-200 dark:border-red-800 text-xs text-red-900 dark:text-red-200 shrink-0 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold">
              <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
              <span>{inlinePasteAlert.error}</span>
            </div>
            <button
              type="button"
              onClick={onCloseInlinePasteAlert}
              className="p-0.5 text-red-600 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/50 rounded cursor-pointer"
              title="Закрыть предупреждение"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {inlinePasteAlert.discrepancies.length > 0 && (
            <div className="pl-6 space-y-0.5 max-h-28 overflow-y-auto text-[11px] font-mono">
              {inlinePasteAlert.discrepancies.slice(0, 8).map((d, idx) => (
                <div key={idx}>
                  Строка {d.rowNumber}: {d.reason || `несовпадение в «${d.columnName}» (${String(d.value)})`}
                </div>
              ))}
              {inlinePasteAlert.discrepancies.length > 8 && (
                <div className="italic">...и ещё {inlinePasteAlert.discrepancies.length - 8} расхождений.</div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Inline Column Rename Validation Error Banner */}
      {renameError && (
        <div className="px-4 py-2 bg-red-50 dark:bg-red-950/60 border-b border-red-200 dark:border-red-900">
          <StatusBanner variant="error" role="alert" compact>
            <div className="flex items-center justify-between gap-3">
              <span>{renameError}</span>
              <button
                type="button"
                onClick={onCloseRenameError}
                className="p-0.5 text-red-600 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/50 rounded cursor-pointer shrink-0"
                title="Закрыть предупреждение"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </StatusBanner>
        </div>
      )}

      {/* Selected Rows Action Banner */}
      {selectedRowIds.size > 0 && (
        <div className="px-4 py-2 bg-blue-50 dark:bg-blue-950/40 border-b border-blue-100 dark:border-blue-900/40 flex flex-wrap items-center justify-between gap-2 text-xs animate-in fade-in-50 duration-100">
          <span className="text-blue-900 dark:text-blue-200 font-medium">
            Выбрано строк: <strong className="font-mono tabular-nums">{selectedRowIds.size}</strong> из {totalRowCount}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenTemplates(Array.from(selectedRowIds))}
              className="flex items-center gap-1 px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded font-medium transition-colors"
            >
              <FileText className="w-3 h-3" />
              <span>Шаблоны ({selectedRowIds.size})</span>
            </button>

            {confirmDeleteBulk ? (
              <div className="flex items-center gap-1.5 bg-red-100 dark:bg-red-950 px-2 py-1 rounded border border-red-300 dark:border-red-800">
                <span className="text-red-800 dark:text-red-200 font-medium">Удалить {selectedRowIds.size} строк?</span>
                <button
                  type="button"
                  onClick={onDeleteSelectedRows}
                  className="px-2 py-0.5 bg-red-600 text-white rounded font-semibold hover:bg-red-700"
                >
                  Да
                </button>
                <button
                  type="button"
                  onClick={() => onSetConfirmDeleteBulk(false)}
                  className="px-2 py-0.5 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded"
                >
                  Нет
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onSetConfirmDeleteBulk(true)}
                className="flex items-center gap-1 px-2.5 py-1 bg-red-100 hover:bg-red-200 text-red-700 dark:bg-red-950 dark:text-red-300 rounded font-medium transition-colors"
              >
                <Trash2 className="w-3 h-3" />
                <span>Удалить выбранные</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClearSelectedRows}
              className="text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 ml-1"
            >
              Снять выбор
            </button>
          </div>
        </div>
      )}

      {/* Cell / Range / Column Selection Status Bar */}
      {(selectionBounds || copiedFeedback) && (
        <div
          data-testid="grid-selection-bar"
          className="px-4 py-1.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0"
        >
          <div className="flex flex-wrap items-center gap-2 text-slate-700 dark:text-slate-300">
            {selectionBounds && (
              <>
                <span className="font-medium text-blue-700 dark:text-blue-300">
                  {gridSelection?.mode === 'column'
                    ? selectionBounds.colCount === 1
                      ? `Выделен столбец «${columns[selectionBounds.minCol]?.name}» (${selectionBounds.rowCount} яч.)`
                      : `Выделены столбцы: ${selectionBounds.colCount} (${selectionBounds.cellCount} яч.)`
                    : selectionBounds.cellCount === 1
                      ? `Выделена ячейка: «${columns[selectionBounds.minCol]?.name}», строка #${selectionBounds.minRow + 1}`
                      : `Выделен диапазон: ${selectionBounds.rowCount} × ${selectionBounds.colCount} (${selectionBounds.cellCount} яч.)`}
                </span>
                <span className="text-slate-400 hidden sm:inline">
                  · Двойной клик / F2 / Enter — редактировать · Ctrl+C — копировать (TSV)
                </span>
              </>
            )}
            {copiedFeedback && (
              <span
                role="status"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 font-medium border border-emerald-200 dark:border-emerald-800"
              >
                <Check className="w-3 h-3" />
                Скопировано в буфер (TSV): {copiedFeedback.cellCount} яч.
              </span>
            )}
          </div>
          {selectionBounds && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onCopySelectionToClipboard}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-blue-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium cursor-pointer transition-colors"
                title="Скопировать выделение в буфер обмена в формате TSV для Excel (Ctrl+C)"
              >
                <Copy className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                <span>Копировать TSV</span>
              </button>
              <button
                type="button"
                onClick={onClearGridSelection}
                className="text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                Сбросить
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
};
