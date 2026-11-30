import React from 'react';
import { Check, Copy, Edit2, Maximize2 } from 'lucide-react';
import { Column, ColumnType, Row, Tab } from '../../types/database';
import { ColumnRenameImpact } from '../../services/integrityService';
import { DeadlineAnchorRect, DeadlineCellPopover } from '../DeadlineCellPopover';
import { AppButton, AppModal, ConfirmDialog } from '../ui';

export interface CascadeConflictState {
  rowId: string;
  targetColName: string;
  newValue: string;
  clearedFieldsSummary: string;
  patch: Record<string, any>;
}

export interface ViewingCellState {
  rowId: string;
  colId: string;
  colName: string;
  colType: ColumnType;
  rowIndex: number;
  value: string;
}

export interface PendingRenameConfirmState {
  columnId: string;
  oldName: string;
  newName: string;
  impact: ColumnRenameImpact;
}

interface DataGridDialogsProps {
  currentTab: Tab;
  holidays?: string[];
  cascadeConflict: CascadeConflictState | null;
  onConfirmCascadeConflict: () => void;
  onCancelCascadeConflict: () => void;
  pendingRenameConfirm: PendingRenameConfirmState | null;
  onConfirmRename: () => void;
  onCancelRename: () => void;
  viewingCell: ViewingCellState | null;
  copiedFullCell: boolean;
  onCopyFullCell: () => void;
  onEditViewingCell: (row: Row, col: Column) => void;
  onCloseViewingCell: () => void;
  editingCell: { rowId: string; colId: string } | null;
  deadlinePopoverAnchor: DeadlineAnchorRect | null;
  onSaveDeadlinePopover: (rowId: string, colId: string, nextValue: any, opts?: { restoreFocus?: boolean }) => void;
  onCancelDeadlinePopover: (opts?: { restoreFocus?: boolean }) => void;
}

export const DataGridDialogs: React.FC<DataGridDialogsProps> = ({
  currentTab,
  holidays,
  cascadeConflict,
  onConfirmCascadeConflict,
  onCancelCascadeConflict,
  pendingRenameConfirm,
  onConfirmRename,
  onCancelRename,
  viewingCell,
  copiedFullCell,
  onCopyFullCell,
  onEditViewingCell,
  onCloseViewingCell,
  editingCell,
  deadlinePopoverAnchor,
  onSaveDeadlinePopover,
  onCancelDeadlinePopover
}) => {
  const deadlineEditTarget = (() => {
    if (!editingCell) return null;
    const targetCol = currentTab.columns.find(
      (c) => c.id === editingCell.colId && c.type === 'deadline_control'
    );
    if (!targetCol) return null;
    const targetRow = currentTab.rows.find((r) => r.id === editingCell.rowId);
    if (!targetRow) return null;
    return { targetCol, targetRow };
  })();

  return (
    <>
      {/* CASCADE CONFLICT CONFIRMATION DIALOG (prevents silent sibling cell reset) */}
      <ConfirmDialog
        isOpen={Boolean(cascadeConflict)}
        danger
        title="Несовместимость связанных полей"
        description={
          cascadeConflict
            ? `Выбрано «${cascadeConflict.newValue}» в столбце «${cascadeConflict.targetColName}». По мастер-таблице это значение не сочетается с заполненным полем: ${cascadeConflict.clearedFieldsSummary}. Очистить несовместимое значение и применить выбор?`
            : ''
        }
        confirmLabel="Очистить и применить"
        cancelLabel="Отмена"
        onConfirm={onConfirmCascadeConflict}
        onCancel={onCancelCascadeConflict}
      />

      {/* COLUMN RENAME DEPENDENCY WARNING DIALOG */}
      <ConfirmDialog
        isOpen={Boolean(pendingRenameConfirm)}
        title={
          pendingRenameConfirm
            ? `Переименовать столбец «${pendingRenameConfirm.oldName}» в «${pendingRenameConfirm.newName}»?`
            : ''
        }
        description={
          pendingRenameConfirm ? (
            <div className="space-y-2 text-xs leading-relaxed">
              <p>
                С этим столбцом связаны элементы конфигурации. Автоматическое переименование связанных тегов и шаблонов не выполняется — проверьте последствия:
              </p>
              {pendingRenameConfirm.impact.affectedTemplatesByColumnTag.length > 0 && (
                <div className="p-2 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200">
                  <strong>Авто-теги в шаблонах ({pendingRenameConfirm.impact.directTagCandidates.join(', ')}):</strong>{' '}
                  используются в{' '}
                  {pendingRenameConfirm.impact.affectedTemplatesByColumnTag
                    .map((t) => `«${t.name}»`)
                    .join(', ')}
                  . После переименования столбца эти плейсхолдеры не будут подставляться автоматически, пока вы не обновите шаблон или не привяжете тег вручную.
                </div>
              )}
              {pendingRenameConfirm.impact.boundTags.length > 0 && (
                <div className="p-2 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <strong>Привязанные теги ({pendingRenameConfirm.impact.boundTags.map((t) => t.name).join(', ')}):</strong>{' '}
                  сохранят привязку по внутреннему ID столбца и продолжат работать со старым именем тега.
                  {pendingRenameConfirm.impact.affectedTemplatesByBoundTag.length > 0 && (
                    <span>
                      {' '}
                      Используются в шаблонах:{' '}
                      {pendingRenameConfirm.impact.affectedTemplatesByBoundTag
                        .map((t) => `«${t.name}»`)
                        .join(', ')}
                      .
                    </span>
                  )}
                </div>
              )}
              {pendingRenameConfirm.impact.dependentRelationColumns.length > 0 && (
                <div className="p-2 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <strong>Связанные столбцы других таблиц:</strong>{' '}
                  {pendingRenameConfirm.impact.dependentRelationColumns
                    .map((r) => `«${r.tabName}» → «${r.columnName}»`)
                    .join(', ')}
                  . Связь сохранится по ID, но отображаемое название в источнике изменится.
                </div>
              )}
            </div>
          ) : (
            ''
          )
        }
        confirmLabel="Переименовать столбец"
        cancelLabel="Отмена"
        onConfirm={onConfirmRename}
        onCancel={onCancelRename}
      />

      {/* FULL CELL CONTENT VIEWER MODAL */}
      <AppModal
        isOpen={Boolean(viewingCell)}
        onClose={onCloseViewingCell}
        size="xl"
        icon={<Maximize2 className="w-5 h-5" />}
        iconTone="blue"
        title={viewingCell ? `Содержимое ячейки: «${viewingCell.colName}»` : ''}
        subtitle={
          viewingCell ? (
            <>
              Таблица «{currentTab.name}» · Строка №<span className="font-mono tabular-nums">{viewingCell.rowIndex + 1}</span> ·{' '}
              <span className="font-mono tabular-nums">{viewingCell.value.length}</span> симв.
            </>
          ) : undefined
        }
        footer={
          <div className="w-full flex flex-wrap items-center justify-between gap-2">
            <AppButton
              variant="secondary"
              size="sm"
              icon={copiedFullCell ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              onClick={onCopyFullCell}
            >
              {copiedFullCell ? 'Скопировано' : 'Скопировать текст'}
            </AppButton>

            <div className="flex items-center gap-2">
              {viewingCell &&
                viewingCell.colType !== 'relation' &&
                viewingCell.colType !== 'deadline_control' && (
                <AppButton
                  variant="secondary"
                  size="sm"
                  icon={<Edit2 className="w-3.5 h-3.5" />}
                  onClick={() => {
                    const targetRow = currentTab.rows.find((r) => r.id === viewingCell.rowId);
                    const targetCol = currentTab.columns.find((c) => c.id === viewingCell.colId);
                    onCloseViewingCell();
                    if (targetRow && targetCol) {
                      onEditViewingCell(targetRow, targetCol);
                    }
                  }}
                >
                  Редактировать
                </AppButton>
              )}
              <AppButton variant="primary" size="sm" onClick={onCloseViewingCell}>
                Закрыть
              </AppButton>
            </div>
          </div>
        }
      >
        <div className="p-5 overflow-y-auto max-h-[60vh]">
          <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg text-xs leading-relaxed text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words select-text font-sans">
            {viewingCell?.value}
          </div>
        </div>
      </AppModal>

      {/* DEADLINE CONTROL POPOVER EDITOR */}
      {deadlineEditTarget && (
        <DeadlineCellPopover
          column={deadlineEditTarget.targetCol}
          initialValue={deadlineEditTarget.targetRow[deadlineEditTarget.targetCol.id]}
          anchorRect={deadlinePopoverAnchor}
          holidays={holidays}
          onSave={(nextValue, opts) =>
            onSaveDeadlinePopover(
              deadlineEditTarget.targetRow.id,
              deadlineEditTarget.targetCol.id,
              nextValue,
              opts
            )
          }
          onCancel={onCancelDeadlinePopover}
        />
      )}
    </>
  );
};
