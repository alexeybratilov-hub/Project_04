import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { DatabaseState } from '../../types/database';
import { AppButton, AppModal, ConfirmDialog, StatusBanner } from '../ui';
import { integrityService } from '../../services/integrityService';
import { getWebRevision, NativeBootstrapResult } from '../../services/storageService';
import { getCurrentRevision, StorageMode } from '../../services/localApiClient';

export interface PendingMasterRowDelete {
  tabId: string;
  rowIds: string[];
  summary: string;
}

export interface AppConfirmDialogsProps {
  dbState: DatabaseState;
  storageMode: StorageMode;
  conflictServerRevision: number | null;
  pendingMasterRowDelete: PendingMasterRowDelete | null;
  onConfirmMasterRowDelete: (pending: PendingMasterRowDelete) => void;
  onCancelMasterRowDelete: () => void;
  pendingForceOverwriteConfirm: boolean;
  onConfirmForceOverwrite: (expectedRevision: number | undefined) => void;
  onCancelForceOverwrite: () => void;
  migrationCandidate: NativeBootstrapResult['migrationCandidate'] | null;
  onConfirmMigration: () => void;
  onCancelMigration: () => void;
  pendingDeleteTabId: string | null;
  onCancelDeleteTab: () => void;
  onExecuteDeleteTab: (mode: 'archive' | 'purge') => void;
}

export const AppConfirmDialogs: React.FC<AppConfirmDialogsProps> = ({
  dbState,
  storageMode,
  conflictServerRevision,
  pendingMasterRowDelete,
  onConfirmMasterRowDelete,
  onCancelMasterRowDelete,
  pendingForceOverwriteConfirm,
  onConfirmForceOverwrite,
  onCancelForceOverwrite,
  migrationCandidate,
  onConfirmMigration,
  onCancelMigration,
  pendingDeleteTabId,
  onCancelDeleteTab,
  onExecuteDeleteTab
}) => {
  const tabToDel = pendingDeleteTabId
    ? dbState.tabs.find((t) => t.id === pendingDeleteTabId)
    : undefined;
  const tabDeleteImpact = tabToDel
    ? integrityService.getTabDeleteImpact(
        pendingDeleteTabId!,
        dbState.tabs,
        dbState.tags,
        dbState.templates,
        dbState.generatedDocs
      )
    : null;

  return (
    <>
      {/* Master Row Delete Impact Confirmation */}
      <ConfirmDialog
        isOpen={Boolean(pendingMasterRowDelete)}
        danger
        title="Удаление записей из мастер-таблицы"
        description={
          pendingMasterRowDelete
            ? `Вы удаляете записи мастер-справочника, на которые ссылаются зависимые таблицы: ${pendingMasterRowDelete.summary}. После удаления в этих ячейках потребуется выбрать актуальное значение. Продолжить?`
            : ''
        }
        confirmLabel="Удалить записи"
        cancelLabel="Отмена"
        onConfirm={() => {
          if (pendingMasterRowDelete) {
            onConfirmMasterRowDelete(pendingMasterRowDelete);
          }
          onCancelMasterRowDelete();
        }}
        onCancel={onCancelMasterRowDelete}
      />

      {/* Force Overwrite Confirmation on Revision Conflict */}
      <ConfirmDialog
        isOpen={pendingForceOverwriteConfirm}
        danger
        title={
          storageMode === 'web-preview'
            ? 'Перезаписать базу в браузере?'
            : 'Перезаписать файл базы на диске?'
        }
        description={
          storageMode === 'web-preview'
            ? conflictServerRevision !== null
              ? `Другая вкладка браузера обновила базу до ревизии №${conflictServerRevision} (в текущей вкладке ревизия №${getWebRevision()}). Если продолжить, изменения из этого окна перезапишут сохранённые данные.`
              : 'База в браузере изменилась в другой вкладке. Перезаписать её текущими данными из этого окна?'
            : conflictServerRevision !== null
              ? `Файл ./data/ot_database.json на диске имеет более новую ревизию №${conflictServerRevision} (в текущем окне ревизия №${getCurrentRevision()}). Если продолжить, изменения из этого окна перезапишут дисковую версию, а предыдущая версия будет сохранена в ./data/backups.`
              : 'Файл на диске изменился. Перезаписать его текущими данными из этого окна?'
        }
        confirmLabel={storageMode === 'web-preview' ? 'Перезаписать' : 'Перезаписать диск'}
        cancelLabel="Отмена"
        onConfirm={() => {
          const rev =
            conflictServerRevision ??
            (storageMode === 'web-preview' ? getWebRevision() : getCurrentRevision());
          onConfirmForceOverwrite(rev > 0 ? rev : undefined);
        }}
        onCancel={onCancelForceOverwrite}
      />

      {/* Legacy localStorage -> Disk Migration Dialog */}
      <ConfirmDialog
        isOpen={Boolean(migrationCandidate)}
        title="Обнаружены данные в кэше браузера"
        description={
          migrationCandidate
            ? `На диске (./data/ot_database.json) найдено записей: ${migrationCandidate.diskRowsCount}, а в кэше браузера от предыдущей веб-версии — ${migrationCandidate.legacyRowsCount}. Перенести данные из браузера на диск (с заменой файла) или использовать файл с диска?`
            : ''
        }
        confirmLabel="Перенести из браузера на диск"
        cancelLabel="Оставить файл с диска"
        onConfirm={onConfirmMigration}
        onCancel={onCancelMigration}
      />

      {/* Non-blocking Tab Delete Confirmation Modal with Relations, Templates & Archive/Delete Choice */}
      {tabToDel && tabDeleteImpact && (
        <AppModal
          isOpen={Boolean(tabToDel)}
          onClose={onCancelDeleteTab}
          size="lg"
          layer="nested"
          icon={<AlertTriangle className="w-5 h-5" />}
          iconTone="red"
          title={`Удаление таблицы «${tabToDel.name}»`}
          subtitle={
            <>
              Записей в таблице: <span className="font-mono tabular-nums">{tabToDel.rows.length}</span>
            </>
          }
          bodyScroll
          bodyClassName="p-5 space-y-4"
          footer={
            <>
              <AppButton variant="secondary" size="sm" onClick={onCancelDeleteTab}>
                Отмена
              </AppButton>
              <AppButton
                variant="danger"
                size="sm"
                onClick={() => onExecuteDeleteTab('purge')}
              >
                Нет — удалить всё
              </AppButton>
              <AppButton
                variant="primary"
                size="sm"
                onClick={() => onExecuteDeleteTab('archive')}
              >
                Да — переместить в архив
              </AppButton>
            </>
          }
        >
          <div className="text-xs space-y-4">
            <div className="text-slate-600 dark:text-slate-300 leading-relaxed space-y-2 bg-slate-50 dark:bg-slate-800/40 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800">
              {tabDeleteImpact.affectedTabs.length > 0 && (
                <p className="text-red-700 dark:text-red-300 font-medium">
                  • Потеря связей: таблица используется как мастер для{' '}
                  <strong>
                    {tabDeleteImpact.affectedTabs
                      .map((t) => `${t.tabName} (${t.affectedRowCount} зап.)`)
                      .join(', ')}
                  </strong>
                  . Связанные столбцы станут обычным текстом.
                </p>
              )}

              {(tabDeleteImpact.affectedTemplatesCount ?? 0) > 0 ? (
                <p className="text-red-700 dark:text-red-300 font-medium">
                  • Привязанные шаблоны ({tabDeleteImpact.affectedTemplatesCount} шт.):{' '}
                  <strong>{tabDeleteImpact.affectedTemplateNames?.join(', ')}</strong> — помимо потери
                  связей, будут удалены или архивированы.
                </p>
              ) : (
                <p>
                  • Помимо возможных связей с другими вкладками, к этой таблице могут быть привязаны
                  шаблоны и сформированные документы.
                </p>
              )}

              {tabDeleteImpact.affectedTagsCount > 0 && (
                <p className="text-amber-700 dark:text-amber-300">
                  • Теги шаблонов ({tabDeleteImpact.affectedTagsCount} шт.) этой таблицы будут очищены.
                </p>
              )}

              {(tabDeleteImpact.affectedDocsCount ?? 0) > 0 && (
                <p className="text-slate-700 dark:text-slate-300">
                  • Сформированные документы по этой таблице:{' '}
                  <strong className="font-mono tabular-nums">
                    {tabDeleteImpact.affectedDocsCount}
                  </strong>{' '}
                  шт.
                </p>
              )}
            </div>

            <StatusBanner variant="warning" compact>
              Удалить все связанные данные или переместить в архив?
            </StatusBanner>
          </div>
        </AppModal>
      )}
    </>
  );
};
