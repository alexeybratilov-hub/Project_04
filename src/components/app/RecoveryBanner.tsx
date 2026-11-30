import React from 'react';
import { Usb, AlertTriangle, RefreshCw, Download } from 'lucide-react';
import { SaveStatusState } from '../../services/storageService';
import { NativeErrorKind, StorageMode } from '../../services/localApiClient';

export interface RecoveryBannerProps {
  saveStatus: SaveStatusState;
  saveErrorKind: NativeErrorKind | null;
  saveErrorMessage: string | null;
  hasUnsavedChanges: boolean;
  initialLoadFailed: boolean;
  storageMode: StorageMode;
  conflictServerRevision: number | null;
  onReloadFromDisk: () => void;
  onRequestForceOverwrite: () => void;
  onRetrySave: () => void;
  onExportBackupJson: () => void;
}

export const RecoveryBanner: React.FC<RecoveryBannerProps> = ({
  saveStatus,
  saveErrorKind,
  saveErrorMessage,
  hasUnsavedChanges,
  initialLoadFailed,
  storageMode,
  conflictServerRevision,
  onReloadFromDisk,
  onRequestForceOverwrite,
  onRetrySave,
  onExportBackupJson
}) => {
  if (saveStatus !== 'usb_disconnected' && saveStatus !== 'error' && saveStatus !== 'conflict') {
    return null;
  }

  return (
    <div
      role="alert"
      className={`px-4 py-2 text-white text-xs flex flex-wrap items-center justify-between gap-2 shrink-0 z-30 ${
        saveStatus === 'conflict' ? 'bg-amber-700' : 'bg-red-600'
      }`}
    >
      <div className="flex items-center gap-2 font-medium min-w-0">
        {saveStatus === 'usb_disconnected' ? (
          <Usb className="w-4 h-4 shrink-0" />
        ) : (
          <AlertTriangle className="w-4 h-4 shrink-0" />
        )}
        <span className="truncate sm:whitespace-normal">
          <strong className="mr-1.5">
            {saveStatus === 'conflict'
              ? 'Конфликт ревизий:'
              : saveStatus === 'usb_disconnected'
                ? 'Носитель отключён:'
                : saveErrorKind === 'connection'
                  ? 'Потеряна связь с сервером:'
                  : saveErrorKind === 'session_lost'
                    ? 'Сессия потеряна:'
                    : saveErrorKind === 'validation'
                      ? 'Ошибка проверки данных:'
                      : 'Ошибка записи на диск:'}
          </strong>
          {saveErrorMessage || 'Ошибка записи на диск. Подключите носитель и повторите сохранение.'}
          {hasUnsavedChanges && ' (В окне есть несохранённые изменения — их можно выгрузить в JSON.)'}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {(saveStatus === 'conflict' || initialLoadFailed) &&
          (storageMode === 'native-fs' || storageMode === 'web-preview') && (
            <button
              type="button"
              onClick={onReloadFromDisk}
              className="px-2.5 py-1 bg-white text-slate-900 hover:bg-slate-100 rounded font-semibold flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>
                {storageMode === 'web-preview' ? 'Загрузить актуальную версию' : 'Загрузить с диска'}
              </span>
            </button>
          )}
        {saveStatus === 'conflict' && conflictServerRevision !== null && (
          <button
            type="button"
            onClick={onRequestForceOverwrite}
            className="px-2.5 py-1 bg-amber-950/70 hover:bg-amber-950 text-white rounded font-semibold flex items-center gap-1 cursor-pointer"
          >
            <span>
              {storageMode === 'web-preview'
                ? 'Перезаписать моими данными'
                : 'Перезаписать диск моими данными'}
            </span>
          </button>
        )}
        {saveStatus !== 'conflict' && saveErrorKind !== 'session_lost' && (
          <button
            type="button"
            onClick={onRetrySave}
            className="px-2.5 py-1 bg-white text-red-700 hover:bg-red-50 rounded font-semibold flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Повторить запись</span>
          </button>
        )}
        <button
          type="button"
          onClick={onExportBackupJson}
          className="px-2.5 py-1 bg-black/25 hover:bg-black/40 text-white rounded font-medium flex items-center gap-1 cursor-pointer"
        >
          <Download className="w-3 h-3" />
          <span>Скачать копию JSON</span>
        </button>
      </div>
    </div>
  );
};
