import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Database, Download, Upload, HardDrive, ShieldCheck, ArrowRight, Lock, Unlock, Eye, EyeOff, Archive
} from 'lucide-react';
import { DatabaseState } from '../types/database';
import {
  DatabaseImportPreview,
  decryptDatabaseBackup,
  EncryptedBackupEnvelope,
  EncryptedBackupRequiredError,
  inspectDatabaseBackupText,
  MIN_BACKUP_PASSPHRASE_LENGTH,
  SafeRestoreResult,
  storageService,
  summarizeDatabaseState
} from '../services/storageService';
import { localApiClient } from '../services/localApiClient';
import { documentStorageService } from '../services/documentStorageService';
import {
  attachPortableDocumentsToState,
  createPortableArchive,
  inspectPortableArchive,
  PortableArchiveDocument,
  PortableArchiveManifest,
  restorePortableArchiveDocuments
} from '../services/portableArchiveService';
import { portablePackageService } from '../services/portablePackageService';
import {
  AppButton,
  AppInput,
  AppModal,
  ConfirmDialog,
  FileValidationRule,
  StatusBanner,
  useFileDropZone
} from './ui';

const BACKUP_FILE_RULE: FileValidationRule = {
  allowedExtensions: ['.json', '.zip'],
  allowedMimeTypes: [
    'application/json',
    'text/json',
    'text/plain',
    'application/ld+json',
    'application/zip',
    'application/x-zip-compressed',
    'application/octet-stream'
  ],
  formatLabel: '.json или .zip'
};

interface BackupModalProps {
  isOpen: boolean;
  onClose: () => void;
  databaseState: DatabaseState;
  onRestoreDatabase: (state: DatabaseState) => Promise<SafeRestoreResult>;
  onResetDatabase: () => Promise<boolean | void> | void;
}

export const BackupModal: React.FC<BackupModalProps> = ({
  isOpen,
  onClose,
  databaseState,
  onRestoreDatabase,
  onResetDatabase
}) => {
  const [isInspecting, setIsInspecting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isArchiveBuilding, setIsArchiveBuilding] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [pendingArchive, setPendingArchive] = useState<{
    fileName: string;
    manifest: PortableArchiveManifest;
    documents: PortableArchiveDocument[];
  } | null>(null);
  const [includeLlmApiKey, setIncludeLlmApiKey] = useState(false);
  const [encryptBackup, setEncryptBackup] = useState(false);
  const [exportPassphrase, setExportPassphrase] = useState('');
  const [exportPassphraseConfirm, setExportPassphraseConfirm] = useState('');
  const [showExportPassphrase, setShowExportPassphrase] = useState(false);
  const [pendingEncrypted, setPendingEncrypted] = useState<{
    fileName: string;
    envelope: EncryptedBackupEnvelope;
  } | null>(null);
  const [decryptPassphrase, setDecryptPassphrase] = useState('');
  const [showDecryptPassphrase, setShowDecryptPassphrase] = useState(false);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ text: string; isError?: boolean } | null>(null);
  const [pendingImport, setPendingImport] = useState<DatabaseImportPreview | null>(null);
  const [isConfirmResetOpen, setIsConfirmResetOpen] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  const hasConfiguredApiKey = Boolean(databaseState.llmConfig?.apiKey?.trim());

  const currentSummary = useMemo(
    () => summarizeDatabaseState(databaseState),
    [databaseState]
  );

  useEffect(() => {
    if (isOpen) {
      setStatusMessage(null);
      setPendingImport(null);
      setPendingEncrypted(null);
      setIsInspecting(false);
      setIsExporting(false);
      setIsArchiveBuilding(false);
      setIsRestoring(false);
      setPendingArchive(null);
      setIsDecrypting(false);
      setIsConfirmResetOpen(false);
      setIsResetting(false);
      setIncludeLlmApiKey(false);
      setEncryptBackup(false);
      setExportPassphrase('');
      setExportPassphraseConfirm('');
      setDecryptPassphrase('');
      setShowExportPassphrase(false);
      setShowDecryptPassphrase(false);
    }
  }, [isOpen]);

  // Preserve backing out of pendingImport / pendingEncrypted on Escape before closing the modal
  useEffect(() => {
    if (!isOpen || (!pendingImport && !pendingEncrypted)) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isConfirmResetOpen && !isRestoring && !isDecrypting) {
        e.preventDefault();
        if (pendingImport) {
          setPendingImport(null);
          setPendingArchive(null);
        }
        if (pendingEncrypted) {
          setPendingEncrypted(null);
          setDecryptPassphrase('');
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isConfirmResetOpen, isRestoring, isDecrypting, pendingImport, pendingEncrypted]);

  const isNative = localApiClient.isNative();

  const handleExportBackup = async () => {
    const dateStamp = new Date().toISOString().split('T')[0];
    if (!encryptBackup) {
      const filename = `OT_Base_Backup_${dateStamp}.json`;
      storageService.exportDatabaseToFile(databaseState, filename, { includeLlmApiKey });
      const keyNote =
        hasConfiguredApiKey && !includeLlmApiKey
          ? ' (API-ключ LLM исключён по умолчанию)'
          : '';
      setStatusMessage({ text: `Резервная копия «${filename}» успешно выгружена${keyNote}` });
      return;
    }

    if (exportPassphrase.length < MIN_BACKUP_PASSPHRASE_LENGTH) {
      setStatusMessage({
        text: `Для шифрования копии задайте пароль длиной не менее ${MIN_BACKUP_PASSPHRASE_LENGTH} символов.`,
        isError: true
      });
      return;
    }
    if (exportPassphrase !== exportPassphraseConfirm) {
      setStatusMessage({
        text: 'Введённые пароли шифрования не совпадают.',
        isError: true
      });
      return;
    }

    setIsExporting(true);
    setStatusMessage(null);
    try {
      const filename = `OT_Base_Backup_${dateStamp}.enc.json`;
      await storageService.exportEncryptedDatabaseToFile(databaseState, exportPassphrase, filename, {
        includeLlmApiKey
      });
      setExportPassphrase('');
      setExportPassphraseConfirm('');
      setStatusMessage({
        text: `Зашифрованная резервная копия (AES-256-GCM) «${filename}» выгружена`
      });
    } catch (err: any) {
      setStatusMessage({
        text: err?.message || 'Не удалось зашифровать резервную копию',
        isError: true
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleBuildPortableArchive = async () => {
    if (isArchiveBuilding) return;
    setIsArchiveBuilding(true);
    setStatusMessage(null);
    try {
      const result = await createPortableArchive(databaseState);
      portablePackageService.triggerBlobDownload(result.blob, result.fileName);
      const manifest = result.manifest;
      let text =
        'Архив «' + result.fileName + '» собран: организаций — ' + manifest.counts.entities +
        ', строк — ' + manifest.counts.rows +
        ', документов в ZIP — ' + manifest.includedDocuments.length + '.';
      if (manifest.clientIncluded) {
        text += ' Клиент включён: ' + (manifest.clientFileName || 'ОТ-База.exe') +
          (manifest.webView2InstallerIncluded ? ' + установщик WebView2' : '') +
          '. Распакуйте ZIP в любую папку и запустите EXE.';
      } else {
        text += ' ВНИМАНИЕ: клиентский EXE не включён (браузерный режим) — такой архив подходит только для импорта базы и документов.';
      }
      if (manifest.missingDocuments.length > 0) {
        text += ' Недоступно документов: ' + manifest.missingDocuments.length + ' (перечислены в manifest.json).';
      }
      text += ' API-ключ LLM в архив не включён.';
      setStatusMessage({ text });
    } catch (err: any) {
      setStatusMessage({
        text: err?.message || 'Не удалось собрать архив для переноса',
        isError: true
      });
    } finally {
      setIsArchiveBuilding(false);
    }
  };

  const handleDiskSnapshot = async () => {
    const res = await localApiClient.createDiskBackup();
    if (res.ok) {
      setStatusMessage({ text: `Снимок базы сохранен на диск: ./data/backups/${res.fileName}` });
    } else {
      setStatusMessage({ text: res.message || 'Не удалось создать снимок на диске', isError: true });
    }
  };

  const processBackupFile = useCallback(async (file: File) => {
    setIsInspecting(true);
    setStatusMessage(null);
    setPendingImport(null);
    setPendingArchive(null);
    setPendingEncrypted(null);
    setDecryptPassphrase('');
    try {
      const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
      const isZip = file.name.toLowerCase().endsWith('.zip') ||
        (head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b);
      if (isZip) {
        const inspection = inspectPortableArchive(await file.arrayBuffer(), file.name);
        setPendingArchive({
          fileName: file.name,
          manifest: inspection.manifest,
          documents: inspection.documents
        });
        setPendingImport(inspection.preview);
        return;
      }
      const preview = await storageService.inspectDatabaseBackupFile(file);
      setPendingImport(preview);
    } catch (err: any) {
      if (err instanceof EncryptedBackupRequiredError) {
        setPendingEncrypted({
          fileName: file.name,
          envelope: err.envelope
        });
        return;
      }
      setStatusMessage({
        text: err?.message || 'Файл не прошёл проверку структуры или версии',
        isError: true
      });
    } finally {
      setIsInspecting(false);
    }
  }, []);

  const handleDecryptPendingBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingEncrypted) return;
    if (!decryptPassphrase) {
      setStatusMessage({ text: 'Введите пароль для расшифровки файла.', isError: true });
      return;
    }
    setIsDecrypting(true);
    setStatusMessage(null);
    try {
      const plaintext = await decryptDatabaseBackup(pendingEncrypted.envelope, decryptPassphrase);
      const preview = inspectDatabaseBackupText(plaintext, pendingEncrypted.fileName);
      setDecryptPassphrase('');
      setPendingEncrypted(null);
      setPendingArchive(null);
      setPendingImport(preview);
    } catch (err: any) {
      setStatusMessage({
        text: err?.message || 'Неверный пароль или повреждённый зашифрованный файл.',
        isError: true
      });
    } finally {
      setIsDecrypting(false);
    }
  };

  const handleRejectBackupFile = useCallback((message: string) => {
    setPendingImport(null);
    setPendingArchive(null);
    setPendingEncrypted(null);
    setStatusMessage({ text: message, isError: true });
  }, []);

  const { isDragOver, dropZoneProps, handleInputChange } = useFileDropZone({
    rule: BACKUP_FILE_RULE,
    disabled:
      isInspecting ||
      isRestoring ||
      isDecrypting ||
      Boolean(pendingImport) ||
      Boolean(pendingEncrypted) ||
      !isOpen,
    onFileAccepted: processBackupFile,
    onReject: handleRejectBackupFile
  });

  const handleConfirmRestore = async () => {
    if (!pendingImport) return;
    setIsRestoring(true);
    setStatusMessage(null);
    try {
      const archiveDocs = pendingArchive?.documents || [];
      const hasDiskStorage = documentStorageService.hasDiskStorage();
      // В браузере без рабочей папки файлы некуда записать — вкладываем их в записи реестра.
      // На desktop/file-handle документы после восстановления базы пишутся на диск.
      let stateForRestore = pendingImport.normalizedState;
      if (archiveDocs.length > 0 && !hasDiskStorage) {
        stateForRestore = attachPortableDocumentsToState(stateForRestore, archiveDocs);
      }
      const result = await onRestoreDatabase(stateForRestore);
      if (result.ok) {
        const backupNote = result.backupFileName
          ? ` Резервная копия текущей базы: ./data/backups/${result.backupFileName}.`
          : ' Резервная копия текущей базы сохранена перед заменой.';
        let docsNote = '';
        if (archiveDocs.length > 0) {
          if (hasDiskStorage) {
            const docResult = await restorePortableArchiveDocuments(archiveDocs);
            docsNote = ` Документов из архива записано на диск: ${docResult.saved} из ${archiveDocs.length}.`;
            if (docResult.failed.length > 0) {
              docsNote += ` Не удалось записать: ${docResult.failed.length} (${docResult.failed.slice(0, 2).map((f) => f.relativePath).join(', ')}).`;
            }
          } else {
            docsNote = ` Документов из архива приложено к записям реестра: ${archiveDocs.length} (браузерный режим).`;
          }
        }
        setPendingImport(null);
        setPendingArchive(null);
        setStatusMessage({
          text: `База данных успешно восстановлена!${backupNote}${docsNote}`
        });
      } else {
        setStatusMessage({
          text: `${result.error || 'Не удалось восстановить базу'}${result.rolledBack ? ' Исходная база сохранена (выполнен откат).' : ''}`,
          isError: true
        });
      }
    } catch (err: any) {
      setStatusMessage({
        text: err?.message || 'Ошибка при восстановлении базы. Исходная база не изменена.',
        isError: true
      });
    } finally {
      setIsRestoring(false);
    }
  };

  const integrityTotal = pendingImport
    ? pendingImport.integritySummary.brokenRelationsCount +
      pendingImport.integritySummary.orphanedCellsCount +
      pendingImport.integritySummary.brokenTagsCount
    : 0;

  return (
    <>
      <AppModal
        isOpen={isOpen}
        onClose={() => {
          if (!isRestoring && !isDecrypting && !isExporting && !isArchiveBuilding) onClose();
        }}
        closeDisabled={isRestoring || isDecrypting || isExporting || isArchiveBuilding}
        closeOnEscape={!pendingImport && !pendingEncrypted && !isRestoring && !isDecrypting && !isArchiveBuilding}
        size="2xl"
        heightClass="max-h-[90vh]"
        bodyScroll
        bodyClassName="p-6 space-y-4 text-xs"
        icon={<Database className="w-5 h-5" />}
        iconTone="blue"
        title="Резервное копирование и обслуживание базы"
        subtitle="Снимок всех юридических лиц, таблиц, связей, шаблонов и тегов"
        footer={
          <AppButton variant="secondary" onClick={onClose} disabled={isRestoring || isDecrypting || isExporting || isArchiveBuilding}>
            Закрыть
          </AppButton>
        }
      >
        <>
          {statusMessage && (
            <StatusBanner variant={statusMessage.isError ? 'error' : 'success'} compact>
              {statusMessage.text}
            </StatusBanner>
          )}

          {pendingEncrypted ? (
            <form onSubmit={(e) => void handleDecryptPendingBackup(e)} className="space-y-4">
              <StatusBanner
                variant="info"
                icon={<Lock className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />}
                title={`Зашифрованная резервная копия: ${pendingEncrypted.fileName}`}
              >
                <p className="text-[11px]">
                  Файл защищён шифрованием <strong className="font-mono">{pendingEncrypted.envelope.cipher}</strong> (KDF:{' '}
                  <span className="font-mono">{pendingEncrypted.envelope.kdf}</span>). Введите пароль, который использовался при выгрузке.
                </p>
              </StatusBanner>

              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 space-y-3">
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  Пароль расшифровки
                </label>
                <div className="flex items-center gap-2">
                  <AppInput
                    type={showDecryptPassphrase ? 'text' : 'password'}
                    autoFocus
                    value={decryptPassphrase}
                    onChange={(e) => setDecryptPassphrase(e.target.value)}
                    placeholder="Введите пароль от резервной копии..."
                    disabled={isDecrypting}
                  />
                  <AppButton
                    type="button"
                    variant="secondary"
                    size="md"
                    onClick={() => setShowDecryptPassphrase((v) => !v)}
                    title={showDecryptPassphrase ? 'Скрыть пароль' : 'Показать пароль'}
                  >
                    {showDecryptPassphrase ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </AppButton>
                </div>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <AppButton
                    type="button"
                    variant="secondary"
                    size="md"
                    disabled={isDecrypting}
                    onClick={() => {
                      setPendingEncrypted(null);
                      setDecryptPassphrase('');
                      setStatusMessage(null);
                    }}
                  >
                    Отмена
                  </AppButton>
                  <AppButton
                    type="submit"
                    variant="primary"
                    size="md"
                    disabled={isDecrypting || !decryptPassphrase}
                    icon={<Unlock className="w-3.5 h-3.5" />}
                  >
                    {isDecrypting ? 'Расшифровка...' : 'Расшифровать и проверить'}
                  </AppButton>
                </div>
              </div>
            </form>
          ) : pendingImport ? (
            <div className="space-y-4">
              <StatusBanner
                variant="warning"
                title={
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm">Проверка импорта: подтвердите замену текущей базы</span>
                    <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-white/80 dark:bg-slate-900 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-300">
                      v{pendingImport.sourceVersion}
                    </span>
                  </div>
                }
              >
                <p className="text-[11px]">
                  Файл: <strong className="font-mono">{pendingImport.fileName || 'резервная копия'}</strong>{' '}
                  ({pendingImport.sourceFormat === 'multi-entity' ? 'мульти-организация' : 'совместимый формат v1.0'}).
                  Перед заменой автоматически будет создана резервная копия текущей базы; при сбое записи выполнится откат.
                </p>
              </StatusBanner>

              {/* Comparative Summary */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="grid grid-cols-11 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold px-3.5 py-2 text-[11px]">
                  <div className="col-span-3">Параметр</div>
                  <div className="col-span-3 text-right">Текущая база</div>
                  <div className="col-span-1 text-center" />
                  <div className="col-span-4 text-right">Импортируемый файл</div>
                </div>
                <div className="divide-y divide-slate-200/80 dark:divide-slate-800 bg-white dark:bg-slate-900 text-xs">
                  {[
                    ['Организаций', currentSummary.entitiesCount, pendingImport.incomingSummary.entitiesCount],
                    ['Таблиц (вкладок)', currentSummary.tabsCount, pendingImport.incomingSummary.tabsCount],
                    ['Записей (строк)', currentSummary.rowsCount, pendingImport.incomingSummary.rowsCount],
                    ['Шаблонов', currentSummary.templatesCount, pendingImport.incomingSummary.templatesCount],
                    ['Документов в реестре', currentSummary.generatedDocsCount, pendingImport.incomingSummary.generatedDocsCount]
                  ].map(([label, curVal, nextVal]) => (
                    <div key={String(label)} className="grid grid-cols-11 items-center px-3.5 py-2">
                      <div className="col-span-3 text-slate-600 dark:text-slate-300">{label}</div>
                      <div className="col-span-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {curVal}
                      </div>
                      <div className="col-span-1 flex justify-center text-slate-400">
                        <ArrowRight className="w-3.5 h-3.5" />
                      </div>
                      <div className="col-span-4 text-right font-mono tabular-nums font-semibold text-blue-700 dark:text-blue-400">
                        {nextVal}
                      </div>
                    </div>
                  ))}
                  <div className="px-3.5 py-2 text-[11px] text-slate-500 dark:text-slate-400 space-y-1 bg-slate-50/70 dark:bg-slate-800/30">
                    <div>
                      <span className="font-medium text-slate-700 dark:text-slate-300">Текущие организации:</span>{' '}
                      {currentSummary.entityNames.join(', ') || '—'}
                    </div>
                    <div>
                      <span className="font-medium text-slate-700 dark:text-slate-300">В файле:</span>{' '}
                      {pendingImport.incomingSummary.entityNames.join(', ') || '—'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Integrity Audit Result */}
              {integrityTotal === 0 && pendingImport.warnings.length === 0 ? (
                <StatusBanner
                  variant="success"
                  compact
                  icon={<ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />}
                >
                  Проверка формата, версии и ссылочной целостности пройдена без замечаний.
                </StatusBanner>
              ) : (
                <StatusBanner
                  variant="warning"
                  compact
                  title={`Замечания предварительной проверки (${pendingImport.warnings.length}):`}
                >
                  <div className="space-y-1">
                    {pendingImport.warnings.map((w, idx) => (
                      <div key={idx} className="leading-snug">
                        • {w}
                      </div>
                    ))}
                  </div>
                </StatusBanner>
              )}

              {pendingArchive && (
                <StatusBanner variant="info" compact>
                  <div className="text-[11px] leading-snug space-y-1">
                    <div>
                      <strong>Переносной архив:</strong> {pendingArchive.fileName} · документов в ZIP: {pendingArchive.documents.length}.
                      {pendingArchive.manifest.missingDocuments.length > 0 && (
                        <> Не вошло документов при сборке: {pendingArchive.manifest.missingDocuments.length}.</>
                      )}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400">
                      После подтверждения база будет восстановлена, а доступные документы из архива —
                      {documentStorageService.hasDiskStorage()
                        ? ' записаны в рабочую папку приложения.'
                        : ' приложены к записям реестра (браузерный режим).'}
                    </div>
                  </div>
                </StatusBanner>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <AppButton
                  variant="secondary"
                  size="sm"
                  onClick={handleExportBackup}
                  disabled={isRestoring}
                  icon={<Download className="w-3.5 h-3.5" />}
                >
                  Скачать текущую копию (.json)
                </AppButton>

                <div className="flex items-center gap-2">
                  <AppButton
                    variant="secondary"
                    size="md"
                    onClick={() => {
                      setPendingImport(null);
                      setPendingArchive(null);
                    }}
                    disabled={isRestoring}
                  >
                    Отмена
                  </AppButton>
                  <AppButton
                    variant="primary"
                    size="md"
                    onClick={() => void handleConfirmRestore()}
                    disabled={isRestoring}
                    icon={<Upload className="w-3.5 h-3.5" />}
                  >
                    {isRestoring ? 'Создание бэкапа и запись...' : 'Создать бэкап и восстановить'}
                  </AppButton>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/25 p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3 min-w-0">
                  <Archive className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <h3 className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
                      Архив для переноса «одной кнопкой»
                    </h3>
                    <p className="text-[11px] leading-snug text-slate-600 dark:text-slate-300 mt-0.5">
                      Самодостаточный ZIP: клиентский EXE, установщик WebView2, вся база со всеми юрлицами, таблицами, шаблонами, настройками и сгенерированными документами. Распакуйте в любую папку и запустите EXE — импорт не нужен. API-ключ LLM не включается.
                    </p>
                  </div>
                </div>
                <AppButton
                  variant="primary"
                  size="md"
                  onClick={() => void handleBuildPortableArchive()}
                  disabled={isArchiveBuilding || isExporting || isRestoring || isInspecting}
                  icon={<Archive className="w-3.5 h-3.5" />}
                  className="shrink-0"
                >
                  {isArchiveBuilding ? 'Собираю архив...' : 'Собрать архив для переноса'}
                </AppButton>
              </div>

              {isNative && (
                <div className="p-4 bg-emerald-50/70 dark:bg-emerald-950/30 rounded-xl border border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-4">
                  <div>
                    <h3 className="font-semibold text-slate-800 dark:text-slate-200 text-sm">
                      Быстрый снимок на диск (./data/backups/)
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Создает timestamp-копию файла ot_database.json прямо в папке программы.
                    </p>
                  </div>
                  <AppButton
                    variant="success"
                    size="md"
                    onClick={handleDiskSnapshot}
                    icon={<HardDrive className="w-3.5 h-3.5" />}
                    className="shrink-0"
                  >
                    Снимок в папку
                  </AppButton>
                </div>
              )}

              <div className="p-4 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h3 className="font-semibold text-slate-800 dark:text-slate-200 text-sm">
                      Выгрузить полную копию (.JSON)
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                      Организаций: {currentSummary.entitiesCount} · Вкладок: {currentSummary.tabsCount} · Строк: {currentSummary.rowsCount}
                    </p>
                  </div>
                  <AppButton
                    variant="primary"
                    size="md"
                    disabled={isExporting}
                    onClick={() => void handleExportBackup()}
                    icon={encryptBackup ? <Lock className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                    className="shrink-0"
                  >
                    {isExporting
                      ? 'Шифрование...'
                      : encryptBackup
                        ? 'Сохранить зашифрованный (.enc.json)'
                        : 'Сохранить файл'}
                  </AppButton>
                </div>

                {/* Encryption option (PBKDF2-SHA256 + AES-256-GCM) */}
                <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/70 space-y-2">
                  <label className="flex items-center gap-2 text-[11px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={encryptBackup}
                      onChange={(e) => {
                        setEncryptBackup(e.target.checked);
                        setStatusMessage(null);
                      }}
                      className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500"
                    />
                    <span className="flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      Зашифровать копию паролем (AES-256-GCM + PBKDF2, защита ПДн 152-ФЗ)
                    </span>
                  </label>

                  {encryptBackup && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pl-5">
                      <div className="flex items-center gap-1">
                        <AppInput
                          compact
                          type={showExportPassphrase ? 'text' : 'password'}
                          value={exportPassphrase}
                          onChange={(e) => setExportPassphrase(e.target.value)}
                          placeholder={`Пароль (минимум ${MIN_BACKUP_PASSPHRASE_LENGTH} символов)`}
                        />
                      </div>
                      <div className="flex items-center gap-1">
                        <AppInput
                          compact
                          type={showExportPassphrase ? 'text' : 'password'}
                          value={exportPassphraseConfirm}
                          onChange={(e) => setExportPassphraseConfirm(e.target.value)}
                          placeholder="Повторите пароль"
                        />
                        <AppButton
                          type="button"
                          variant="secondary"
                          size="xs"
                          onClick={() => setShowExportPassphrase((v) => !v)}
                          title={showExportPassphrase ? 'Скрыть пароль' : 'Показать пароль'}
                        >
                          {showExportPassphrase ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </AppButton>
                      </div>
                      <p className="sm:col-span-2 text-[11px] text-amber-700 dark:text-amber-300">
                        Пароль не сохраняется в системе — при утере расшифровка файла невозможна.
                      </p>
                    </div>
                  )}
                </div>

                {hasConfiguredApiKey ? (
                  <label className="flex items-center gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-700/70 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeLlmApiKey}
                      onChange={(e) => setIncludeLlmApiKey(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500"
                    />
                    <span>
                      Включить API-ключ LLM в экспортируемый файл (по умолчанию исключён для безопасности)
                    </span>
                  </label>
                ) : (
                  <p className="text-[11px] text-slate-400 dark:text-slate-500 pt-1 border-t border-slate-200/70 dark:border-slate-800">
                    Секреты (API-ключ LLM) не включаются в экспортируемый JSON-файл по умолчанию.
                  </p>
                )}
              </div>

              <label
                data-testid="backup-dropzone"
                data-drag-over={isDragOver ? 'true' : 'false'}
                {...dropZoneProps}
                className={`p-4 rounded-xl border-2 border-dashed flex items-center justify-between gap-4 transition-all ${
                  isInspecting
                    ? 'border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-800/30 cursor-wait opacity-75'
                    : isDragOver
                      ? 'border-blue-500 bg-blue-50/85 dark:bg-blue-950/45 ring-2 ring-blue-500/30 cursor-copy'
                      : 'border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-500 bg-slate-50 dark:bg-slate-800/40 hover:bg-blue-50/30 dark:hover:bg-blue-950/20 cursor-pointer'
                }`}
              >
                <div className="min-w-0 pointer-events-none">
                  <h3 className="font-semibold text-slate-800 dark:text-slate-200 text-sm">
                    {isDragOver
                      ? 'Отпустите .json или .zip файл'
                      : 'Восстановить базу из файла (.JSON или .zip)'}
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Перетащите бэкап .json или переносной архив .zip сюда или нажмите для выбора. Проверяет формат, версию и целостность, показывает сводку и создаёт бэкап перед заменой.
                  </p>
                </div>
                <span className="px-4 py-2 bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700 font-semibold rounded-lg flex items-center gap-1.5 shrink-0 transition-colors pointer-events-none">
                  <Upload className={`w-3.5 h-3.5 ${isDragOver ? 'text-blue-600' : ''}`} />
                  <span>{isInspecting ? 'Проверка...' : 'Выбрать файл'}</span>
                </span>
                <input
                  type="file"
                  accept=".json"
                  onChange={handleInputChange}
                  disabled={isInspecting}
                  className="hidden"
                />
              </label>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-slate-500 text-[11px]">
                  Вернуть демонстрационную базу по умолчанию:
                </span>
                <button
                  type="button"
                  disabled={isResetting || isRestoring}
                  onClick={() => setIsConfirmResetOpen(true)}
                  className="text-red-600 dark:text-red-400 hover:underline text-xs font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isResetting ? 'Сброс базы...' : 'Сброс к исходному состоянию'}
                </button>
              </div>
            </>
          )}
        </>
      </AppModal>

      <ConfirmDialog
        isOpen={isConfirmResetOpen}
        danger
        title="Сброс базы данных"
        description="Вы уверены, что хотите сбросить базу данных к исходному демонстрационному состоянию? Перед сбросом будет автоматически создана резервная копия текущей базы, а активные таблицы заменятся демо-данными."
        confirmLabel={isResetting ? 'Выполняется сброс...' : 'Сбросить базу'}
        onConfirm={() => {
          if (isResetting) return;
          setIsResetting(true);
          void Promise.resolve(onResetDatabase())
            .then((ok) => {
              setIsConfirmResetOpen(false);
              if (ok !== false) {
                onClose();
              }
            })
            .finally(() => {
              setIsResetting(false);
            });
        }}
        onCancel={() => {
          if (!isResetting) setIsConfirmResetOpen(false);
        }}
      />
    </>
  );
};
