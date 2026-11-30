import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DatabaseState } from '../types/database';
import {
  evaluateRecoveryState,
  getWebRevision,
  NativeBootstrapResult,
  sanitizeDatabaseForExport,
  SaveStatusState,
  storageService,
  subscribeWebTabChanges
} from '../services/storageService';
import {
  getCurrentRevision,
  localApiClient,
  NativeErrorKind,
  SaveDatabaseResult,
  StorageMode
} from '../services/localApiClient';
import { SYSTEM_DASHBOARD_TAB_ID } from '../services/systemTabs';
import { SYSTEM_DEADLINE_TAB_ID } from '../services/deadlineService';
import { workspaceFolderService, type WorkspaceStatus } from '../services/workspaceFolderService';

type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface UsePersistenceEngineParams {
  latestDbRef: React.MutableRefObject<DatabaseState>;
  setDbState: React.Dispatch<React.SetStateAction<DatabaseState>>;
  setActiveTabId: React.Dispatch<React.SetStateAction<string>>;
  setSelectedRowIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  clearRowHighlight: () => void;
  shownToastKeysRef: React.MutableRefObject<Set<string>>;
  showToast: (message: string, variant?: ToastVariant) => void;
  showThrottledErrorToast: (message: string) => void;
}

export function usePersistenceEngine({
  latestDbRef,
  setDbState,
  setActiveTabId,
  setSelectedRowIds,
  clearRowHighlight,
  shownToastKeysRef,
  showToast,
  showThrottledErrorToast
}: UsePersistenceEngineParams) {
  const [storageMode, setStorageMode] = useState<StorageMode>(() => storageService.getMode());
  const [workspaceFolderName, setWorkspaceFolderName] = useState<string | null>(null);
  const [workspaceStatus, setWorkspaceStatus] = useState<WorkspaceStatus>('disconnected');
  const [isBootstrapping, setIsBootstrapping] = useState<boolean>(() => localApiClient.isNative());

  const [saveStatus, setSaveStatus] = useState<SaveStatusState>('saved');
  const saveStatusRef = useRef<SaveStatusState>('saved');
  saveStatusRef.current = saveStatus;

  const [saveErrorMessage, setSaveErrorMessage] = useState<string | null>(null);
  const [saveErrorKind, setSaveErrorKind] = useState<NativeErrorKind | null>(null);
  const saveErrorKindRef = useRef<NativeErrorKind | null>(null);
  saveErrorKindRef.current = saveErrorKind;

  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);
  const hasUnsavedChangesRef = useRef<boolean>(false);
  const [conflictServerRevision, setConflictServerRevision] = useState<number | null>(null);
  const [pendingForceOverwriteConfirm, setPendingForceOverwriteConfirm] = useState<boolean>(false);
  const [initialLoadFailed, setInitialLoadFailed] = useState<boolean>(false);
  const initialLoadFailedRef = useRef<boolean>(false);
  const [usbDisconnected, setUsbDisconnected] = useState<boolean>(false);
  const [migrationCandidate, setMigrationCandidate] =
    useState<NativeBootstrapResult['migrationCandidate'] | null>(null);

  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const heartbeatBusyRef = useRef<boolean>(false);

  // Sequential persistence engine (prevents concurrent PUT races and revision 409 on rapid edits)
  const persistState = useCallback(
    (
      targetState: DatabaseState,
      notifySuccess = false,
      options?: { expectedRevision?: number; isAutoRecovery?: boolean; deferUnsavedFlag?: boolean }
    ): Promise<SaveDatabaseResult> => {
      if (!options?.deferUnsavedFlag) {
        hasUnsavedChangesRef.current = true;
        setHasUnsavedChanges(true);
      }
      setSaveStatus('saving');
      const runPersist = async (): Promise<SaveDatabaseResult> => {
        if (initialLoadFailedRef.current && options?.expectedRevision === undefined) {
          const guardMsg =
            'Начальная загрузка базы с диска не завершилась успешно. Перезагрузите базу с диска или скачайте JSON-копию перед записью.';
          setSaveStatus('error');
          setSaveErrorKind(saveErrorKindRef.current || 'connection');
          setSaveErrorMessage(guardMsg);
          showThrottledErrorToast(guardMsg);
          return {
            ok: false,
            errorKind: 'connection',
            errorCode: 'INITIAL_LOAD_FAILED',
            message: guardMsg
          };
        }

        const res = await storageService.saveDatabaseAsync(
          targetState,
          options?.expectedRevision !== undefined
            ? { expectedRevision: options.expectedRevision }
            : undefined
        );
        if (res.ok) {
          setSaveStatus('saved');
          setSaveErrorMessage(null);
          setSaveErrorKind(null);
          setUsbDisconnected(false);
          setConflictServerRevision(null);
          initialLoadFailedRef.current = false;
          setInitialLoadFailed(false);
          if (latestDbRef.current === targetState || options?.deferUnsavedFlag) {
            hasUnsavedChangesRef.current = false;
            setHasUnsavedChanges(false);
          }
          if (options?.isAutoRecovery) {
            showToast('Связь с сервером восстановлена, несохранённые изменения записаны на диск.', 'success');
          } else if (notifySuccess) {
            showToast('База данных успешно сохранена.', 'success');
          }
        } else {
          const isUsb = Boolean(res.usbDisconnected || res.errorKind === 'usb');
          const isConflict = Boolean(res.isConflict || res.errorKind === 'conflict');
          const nextStatus: SaveStatusState = isUsb
            ? 'usb_disconnected'
            : isConflict
              ? 'conflict'
              : 'error';
          setSaveStatus(nextStatus);
          setSaveErrorKind(
            res.errorKind ||
              (isUsb ? 'usb' : isConflict ? 'conflict' : 'disk_write')
          );
          setUsbDisconnected(isUsb);
          setConflictServerRevision(
            isConflict ? (res.serverRevision ?? res.revision ?? null) : null
          );
          const msg = res.message || 'Ошибка сохранения базы данных';
          setSaveErrorMessage(msg);
          showThrottledErrorToast(msg);
        }
        return res;
      };

      const nextTask = saveQueueRef.current
        .then(runPersist, runPersist)
        .catch((err: any): SaveDatabaseResult => {
          const errMsg = err?.message || 'Непредвиденная ошибка сохранения';
          setSaveStatus('error');
          setSaveErrorKind('connection');
          setSaveErrorMessage(errMsg);
          return {
            ok: false,
            errorKind: 'connection',
            message: errMsg
          };
        });
      saveQueueRef.current = nextTask.then(() => undefined);
      return nextTask;
    },
    [latestDbRef, showThrottledErrorToast, showToast]
  );

  // Explicit reload from disk (used after load error or when resolving revision conflict in favor of disk)
  const handleReloadFromDisk = useCallback(async () => {
    setSaveStatus('saving');
    const res = await storageService.bootstrapDatabase();
    setStorageMode(res.mode);
    if (res.loadError || res.sessionLost) {
      initialLoadFailedRef.current = true;
      setInitialLoadFailed(true);
      const isUsb = Boolean(res.health?.usbDisconnected || res.loadErrorKind === 'usb');
      setSaveStatus(isUsb ? 'usb_disconnected' : 'error');
      setUsbDisconnected(isUsb);
      setSaveErrorKind(res.loadErrorKind || (isUsb ? 'usb' : 'connection'));
      setSaveErrorMessage(res.loadError || 'Не удалось загрузить базу данных с диска');
      showToast(res.loadError || 'Не удалось загрузить базу данных с диска', 'error');
      return;
    }

    shownToastKeysRef.current.clear();
    setDbState(res.state);
    latestDbRef.current = res.state;
    setActiveTabId((prev) =>
      prev === SYSTEM_DEADLINE_TAB_ID ||
      prev === SYSTEM_DASHBOARD_TAB_ID ||
      res.state.tabs.some((t) => t.id === prev)
        ? prev
        : res.state.tabs[0]?.id || 'tab_positions'
    );
    setSelectedRowIds(new Set());
    clearRowHighlight();
    hasUnsavedChangesRef.current = false;
    setHasUnsavedChanges(false);
    initialLoadFailedRef.current = false;
    setInitialLoadFailed(false);
    setConflictServerRevision(null);
    setSaveErrorKind(null);
    setSaveErrorMessage(null);
    setUsbDisconnected(false);
    setSaveStatus('saved');
    showToast(
      res.mode === 'web-preview'
        ? 'Актуальная база данных загружена из хранилища браузера.'
        : 'Актуальная база данных загружена с диска.',
      'success'
    );
  }, [clearRowHighlight, latestDbRef, setActiveTabId, setDbState, setSelectedRowIds, showToast, shownToastKeysRef]);

  // Smart retry: verifies disk health/revision before saving latest in-memory state
  const handleRetrySave = useCallback(async () => {
    if (storageMode !== 'native-fs') {
      await persistState(latestDbRef.current, true);
      return;
    }

    if (localApiClient.isNativeSessionLost()) {
      setSaveStatus('error');
      setSaveErrorKind('session_lost');
      setSaveErrorMessage(
        'Сессия с сервером OT-Baza.exe потеряна после перезагрузки. Скачайте копию JSON и перезапустите OT-Baza.exe.'
      );
      showToast('Сессия с сервером потеряна. Перезапустите OT-Baza.exe.', 'error');
      return;
    }

    if (initialLoadFailedRef.current) {
      await handleReloadFromDisk();
      return;
    }

    const health = await localApiClient.checkHealth({ syncRevision: false });
    if (!health.ok) {
      const isUsb = Boolean(health.usbDisconnected || health.errorKind === 'usb');
      setSaveStatus(isUsb ? 'usb_disconnected' : 'error');
      setUsbDisconnected(isUsb);
      setSaveErrorKind(health.errorKind || 'connection');
      setSaveErrorMessage(health.message || 'Нет связи с локальным сервером OT-Baza.exe');
      showToast(health.message || 'Сервер OT-Baza.exe всё ещё недоступен.', 'error');
      return;
    }

    const localRev = getCurrentRevision();
    if (localRev > 0 && health.revision > 0 && health.revision !== localRev) {
      setSaveStatus('conflict');
      setSaveErrorKind('conflict');
      setConflictServerRevision(health.revision);
      const conflictMsg = `Обнаружен конфликт версий: на диске ревизия №${health.revision}, а в окне №${localRev}. Загрузите базу с диска или подтвердите перезапись.`;
      setSaveErrorMessage(conflictMsg);
      showToast(conflictMsg, 'warning');
      return;
    }

    await persistState(latestDbRef.current, true);
  }, [handleReloadFromDisk, latestDbRef, persistState, showToast, storageMode]);

  // Bootstrap disk DB + legacy migration check on mount
  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      const res = await storageService.bootstrapDatabase();
      if (cancelled) return;

      setStorageMode(res.mode);
      setWorkspaceFolderName(res.workspaceFolderName ?? null);
      if (res.mode === 'file-handle') {
        setWorkspaceStatus('connected');
      } else if (res.workspaceNeedsPermission) {
        setWorkspaceStatus('needs-permission');
      } else {
        setWorkspaceStatus(workspaceFolderService.isSupported() ? 'disconnected' : 'unsupported');
      }
      if (!res.loadError && !res.sessionLost) {
        setDbState(res.state);
        latestDbRef.current = res.state;
        setActiveTabId((prev) =>
          prev === SYSTEM_DEADLINE_TAB_ID ||
          prev === SYSTEM_DASHBOARD_TAB_ID ||
          res.state.tabs.some((t) => t.id === prev)
            ? prev
            : res.state.tabs[0]?.id || 'tab_positions'
        );
        initialLoadFailedRef.current = false;
        setInitialLoadFailed(false);
      }

      if (res.migrationCandidate) {
        setMigrationCandidate(res.migrationCandidate);
      }
      if (res.health?.restoredFromBackup) {
        showToast(
          'Основной файл ot_database.json был повреждён — данные восстановлены из резервной копии.',
          'warning'
        );
      } else if (res.health?.corruptedWarning || res.loadError || res.sessionLost) {
        initialLoadFailedRef.current = Boolean(res.loadError || res.sessionLost);
        setInitialLoadFailed(Boolean(res.loadError || res.sessionLost));
        const isUsb = Boolean(res.health?.usbDisconnected || res.loadErrorKind === 'usb');
        setSaveStatus(isUsb ? 'usb_disconnected' : 'error');
        setUsbDisconnected(isUsb);
        setSaveErrorKind(res.loadErrorKind || (res.sessionLost ? 'session_lost' : 'disk_write'));
        setSaveErrorMessage(
          res.loadError || res.health?.message || 'Ошибка чтения базы данных с диска'
        );
        showToast(res.loadError || 'Внимание: ошибка чтения файла базы данных.', 'error');
      }

      setIsBootstrapping(false);
    };
    void init();
    return () => {
      cancelled = true;
    };
  }, [latestDbRef, setActiveTabId, setDbState, showToast]);

  // Native heartbeat (detects server drop, USB disconnect, revision drift, and auto-recovers pending edits) + shutdown/unsaved guard
  useEffect(() => {
    if (storageMode !== 'native-fs') return;

    const runHeartbeatCheck = async () => {
      if (heartbeatBusyRef.current) return;
      heartbeatBusyRef.current = true;
      try {
        const hb = await localApiClient.heartbeat();
        const evalRes = evaluateRecoveryState({
          heartbeatOk: hb.ok,
          heartbeatRevision: hb.revision,
          localRevision: getCurrentRevision(),
          hasUnsavedChanges: hasUnsavedChangesRef.current,
          initialLoadFailed: initialLoadFailedRef.current,
          currentSaveStatus: saveStatusRef.current,
          usbDisconnected: hb.usbDisconnected,
          errorKind: hb.errorKind,
          errorMessage: hb.error
        });

        if (evalRes.action === 'server_error') {
          const isUsb = Boolean(evalRes.usbDisconnected);
          setUsbDisconnected(isUsb);
          setSaveStatus(isUsb ? 'usb_disconnected' : 'error');
          setSaveErrorKind(evalRes.errorKind || 'connection');
          setSaveErrorMessage(evalRes.message || 'Потеряна связь с сервером OT-Baza.exe');
        } else if (evalRes.action === 'conflict') {
          setUsbDisconnected(false);
          setSaveStatus('conflict');
          setSaveErrorKind('conflict');
          setConflictServerRevision(evalRes.serverRevision ?? null);
          setSaveErrorMessage(
            evalRes.message || 'Конфликт версий: файл на диске был обновлён.'
          );
        } else if (evalRes.action === 'retry_unsaved') {
          setUsbDisconnected(false);
          await persistState(latestDbRef.current, false, { isAutoRecovery: true });
        } else if (evalRes.action === 'clear_error') {
          setUsbDisconnected(false);
          setSaveStatus('saved');
          setSaveErrorKind(null);
          setSaveErrorMessage(null);
          setConflictServerRevision(null);
        } else if (hb.ok) {
          setUsbDisconnected(false);
        }
      } finally {
        heartbeatBusyRef.current = false;
      }
    };

    const timer = window.setInterval(() => {
      void runHeartbeatCheck();
    }, 4000);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void runHeartbeatCheck();
      }
    };
    const handleOnline = () => {
      void runHeartbeatCheck();
    };
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChangesRef.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    const handlePageHide = () => {
      localApiClient.notifyShutdown();
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('online', handleOnline);
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [latestDbRef, persistState, storageMode]);

  // Web-preview cross-tab lock/conflict listener (BroadcastChannel + storage events)
  useEffect(() => {
    if (storageMode !== 'web-preview') return;
    return subscribeWebTabChanges(({ revision }) => {
      const localRev = getWebRevision();
      setSaveStatus('conflict');
      setSaveErrorKind('conflict');
      setConflictServerRevision(revision);
      const msg = `База в браузере была изменена в другой вкладке (ревизия №${revision}, в текущей вкладке №${localRev}). Загрузите актуальную версию или перезапишите её.`;
      setSaveErrorMessage(msg);
      showThrottledErrorToast(msg);
    });
  }, [showThrottledErrorToast, storageMode]);

  // Workspace Folder (File System Access API) actions
  const handleConnectWorkspace = async (): Promise<boolean> => {
    const res = await workspaceFolderService.connect();
    if (!res.ok) {
      showToast(res.error, 'error');
      return false;
    }
    const snapshot = sanitizeDatabaseForExport(latestDbRef.current);
    const writeRes = await workspaceFolderService.writeDatabaseText(
      JSON.stringify({ ...snapshot, lastSaved: new Date().toISOString() }, null, 2)
    );
    if (!writeRes.ok) {
      showToast(`Папка выбрана, но запись не удалась: ${writeRes.error}`, 'error');
      return false;
    }
    setWorkspaceFolderName(res.folderName);
    setWorkspaceStatus('connected');
    setStorageMode('file-handle');
    showToast(
      `Рабочая папка «${res.folderName}» подключена: база сохраняется в data/ot_database.json`,
      'success'
    );
    return true;
  };

  const handleRequestWorkspaceAccess = async (): Promise<boolean> => {
    const access = await workspaceFolderService.requestAccess();
    if (!access.ok) {
      showToast(access.error || 'Браузер не предоставил доступ к папке', 'error');
      return false;
    }
    const boot = await storageService.bootstrapDatabase();
    setWorkspaceFolderName(boot.workspaceFolderName ?? null);
    if (boot.mode === 'file-handle') {
      setStorageMode('file-handle');
      setWorkspaceStatus('connected');
      setDbState(boot.state);
      latestDbRef.current = boot.state;
      showToast('Доступ к рабочей папке подтверждён — данные читаются с диска', 'success');
      return true;
    }
    setWorkspaceStatus('disconnected');
    showToast(boot.loadError || 'Не удалось прочитать базу из папки', 'error');
    return false;
  };

  const handleDisconnectWorkspace = async (): Promise<void> => {
    const current = latestDbRef.current;
    await workspaceFolderService.disconnect();
    setWorkspaceFolderName(null);
    setWorkspaceStatus(workspaceFolderService.isSupported() ? 'disconnected' : 'unsupported');
    setStorageMode('web-preview');
    await persistState(current, true);
    showToast('Рабочая папка отключена: данные теперь сохраняются в браузере', 'info');
  };

  return {
    storageMode,
    workspaceFolderName,
    workspaceStatus,
    isBootstrapping,
    saveStatus,
    setSaveStatus,
    saveErrorMessage,
    setSaveErrorMessage,
    saveErrorKind,
    setSaveErrorKind,
    hasUnsavedChanges,
    setHasUnsavedChanges,
    hasUnsavedChangesRef,
    conflictServerRevision,
    setConflictServerRevision,
    pendingForceOverwriteConfirm,
    setPendingForceOverwriteConfirm,
    initialLoadFailed,
    setInitialLoadFailed,
    initialLoadFailedRef,
    usbDisconnected,
    setUsbDisconnected,
    migrationCandidate,
    setMigrationCandidate,
    saveQueueRef,
    persistState,
    handleReloadFromDisk,
    handleRetrySave,
    handleConnectWorkspace,
    handleRequestWorkspaceAccess,
    handleDisconnectWorkspace
  };
}
