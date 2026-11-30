/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Usb, AlertTriangle, RefreshCw, Download, Users, Menu as MenuIcon, X } from 'lucide-react';
import { TitleBar } from './components/TitleBar';
import { MenuBar } from './components/MenuBar';
import { TabBar } from './components/TabBar';
import { DataGrid } from './components/DataGrid';
import { DeadlineControlView } from './components/DeadlineControlView';
import { DashboardView } from './components/DashboardView';
import { NAV_DRAWER_ID, Sidebar } from './components/Sidebar';
import { EmployeesView } from './components/EmployeesView';
import { EmployeeCardModal } from './components/EmployeeCardModal';
import { ModulesModal } from './components/ModulesModal';
import { SYSTEM_DASHBOARD_TAB_ID } from './services/systemTabs';
import { moduleService } from './services/moduleService';
import { MODULE_DEFINITIONS, EMPLOYEE_EVENT_LABELS } from './data/modules';
import { obligationService } from './services/obligationService';
import { StatusBar } from './components/StatusBar';
import { MasterJumpDialog } from './components/MasterJumpDialog';
import { ExcelImportModal } from './components/ExcelImportModal';
import { RelationsSchemaModal } from './components/RelationsSchemaModal';
import { TagsModal } from './components/TagsModal';
import { TemplatesModal, TemplatesModalScope } from './components/TemplatesModal';
import { NormativeDocsModal } from './components/NormativeDocsModal';
import { LLMStudioModal } from './components/LLMStudioModal';
import { WindowsPortableModal } from './components/WindowsPortableModal';
import { WorkspaceFolderModal } from './components/WorkspaceFolderModal';
import { ColumnEditorModal } from './components/ColumnEditorModal';
import { BackupModal } from './components/BackupModal';
import { HelpModal } from './components/HelpModal';
import { AuditLogModal } from './components/AuditLogModal';
import { NewTabModal } from './components/NewTabModal';
import { MasterDependenciesModal } from './components/MasterDependenciesModal';
import { LegalEntityModal, LegalEntityModalMode } from './components/LegalEntityModal';
import { GeneratedDocsModal } from './components/GeneratedDocsModal';
import { RecordGeneratedDocPayload } from './components/LLMStudioModal';
import {
  AppButton,
  AppModal,
  ConfirmDialog,
  hasFilesInDataTransfer,
  StatusBanner,
  useToast
} from './components/ui';
import { getOpenModalCount } from './components/ui/modalStack';
import { Z_INDEX } from './components/ui/zIndex';
import { isDrawerBand, isRailBand, useLayoutBand } from './utils/layoutBand';
import {
  MasterJumpAttemptCounts,
  masterJumpAttemptKey,
  registerMasterJumpAttempt,
  resetMasterJumpAttempts
} from './utils/masterJumpAttempts';

import { AuditLogFieldChange, Column, DatabaseState, EmployeeEvent, EmployeeEventType, LegalEntity, LegalEntityProfile, Row, Tab } from './types/database';
import {
  CloneEntityMode,
  DatabaseTransitionOptions,
  evaluateRecoveryState,
  NativeBootstrapResult,
  SaveStatusState,
  appendAuditLogEntries,
  applyDatabaseTransition,
  cloneLegalEntity,
  createAuditLogEntry,
  createIsolatedEmptyEntity,
  executeColumnsUpdateTransaction,
  formatAuditCellValue,
  sanitizeDatabaseForExport,
  storageService
} from './services/storageService';
import {
  getCurrentRevision,
  localApiClient,
  NativeErrorKind,
  SaveDatabaseResult,
  StorageMode
} from './services/localApiClient';
import { createUniqueId, integrityService } from './services/integrityService';
import { portablePackageService } from './services/portablePackageService';
import { packageFilesAsZip } from './services/zipExportService';
import {
  applyDeadlineCompletedTodayInState,
  applyDeadlineNotificationsEnabledInState,
  applyDeadlineSnoozeInState,
  applyPruneSnoozedNotificationsInSettings,
  collectDeadlineEvents,
  DeadlineEventItem,
  evaluateSessionToastNotifications,
  formatIsoToDisplay,
  getTodayIso,
  normalizeDeadlineCellValue,
  normalizeHolidaysList,
  parseFlexibleDateToIso,
  resolveDeadlineEventTarget,
  resolveSafeRowIdentifier,
  selectTopPopoverNotifications,
  summarizeDeadlineEvents,
  SYSTEM_DEADLINE_TAB_ID
} from './services/deadlineService';
import { excelService } from './services/excelService';
import { documentGenerator } from './services/documentGenerator';
import {
  archiveExistingDocManually,
  formatBytesReadable,
  isGeneratedDocFromTab,
  registerGeneratedDocument,
  restoreArchivedDocument
} from './services/generatedDocsService';
import { reorderArray, reorderTabColumns } from './utils/reorderUtils';
import {
  workspaceFolderService,
  type WorkspaceStatus
} from './services/workspaceFolderService';
import { documentStorageService } from './services/documentStorageService';

export default function App() {
  const { showToast } = useToast();

  const [storageMode, setStorageMode] = useState<StorageMode>(() => storageService.getMode());
  const [workspaceFolderName, setWorkspaceFolderName] = useState<string | null>(null);
  const [workspaceStatus, setWorkspaceStatus] = useState<WorkspaceStatus>('disconnected');
  const [isWorkspaceModalOpen, setIsWorkspaceModalOpen] = useState<boolean>(false);
  const [isBootstrapping, setIsBootstrapping] = useState<boolean>(() => localApiClient.isNative());
  const [dbState, setDbState] = useState<DatabaseState>(() => storageService.loadDatabase());
  const [activeTabId, setActiveTabId] = useState<string>(
    () => SYSTEM_DASHBOARD_TAB_ID
  );
  const [highlightedRowId, setHighlightedRowId] = useState<string | null>(null);

  // Selection & Grid action signals (used by MenuBar & Ctrl+F)
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(new Set());
  const [focusSearchSignal, setFocusSearchSignal] = useState(0);
  const [focusDeadlineSearchSignal, setFocusDeadlineSearchSignal] = useState(0);
  const [deleteSelectedSignal, setDeleteSelectedSignal] = useState(0);

  // Disk persistence tracking & recovery banner state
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

  const latestDbRef = useRef<DatabaseState>(dbState);
  latestDbRef.current = dbState;
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const deadlineSettingsQueueRef = useRef<Promise<void>>(Promise.resolve());
  const docRecordQueueRef = useRef<Promise<void>>(Promise.resolve());
  const highlightTimerRef = useRef<number | null>(null);
  const heartbeatBusyRef = useRef<boolean>(false);
  const lastErrorToastRef = useRef<{ message: string; at: number } | null>(null);
  const shownToastKeysRef = useRef<Set<string>>(new Set());
  const [todayIso, setTodayIso] = useState<string>(() => getTodayIso());

  // ===================== ОБОЛОЧКА И НАВИГАЦИЯ (SPEC §10 п.1–3) =====================
  // Полоса вьюпорта: единственное место в App, где читается ширина окна.
  const layoutBand = useLayoutBand();
  // Off-canvas навигация для <1024. Единственный ключ localStorage — `ot_nav_drawer`.
  const [navDrawerOpen, setNavDrawerOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ot_nav_drawer') === '1';
    } catch {
      return false;
    }
  });
  // Раскрытие рейла 64 → 236 на полосе 1024–1279: транзиентное, не сохраняется.
  const [railExpanded, setRailExpanded] = useState<boolean>(false);
  const navHamburgerRef = useRef<HTMLButtonElement | null>(null);
  const navDrawerVisible = navDrawerOpen && isDrawerBand(layoutBand);

  useEffect(() => {
    // Пишем только осмысленное для drawer'а состояние (<1024), чтобы не затирать
    // последнюю настройку при работе на широком экране.
    if (!isDrawerBand(layoutBand)) return;
    try {
      localStorage.setItem('ot_nav_drawer', navDrawerOpen ? '1' : '0');
    } catch {
      // приватный режим / файловые политики — состояние живёт только в памяти
    }
  }, [navDrawerOpen, layoutBand]);

  const closeNavDrawer = useCallback(() => {
    setNavDrawerOpen(false);
    // Страховка на случай, если focus-trap слоя уже размонтирован.
    requestAnimationFrame(() => navHamburgerRef.current?.focus());
  }, []);

  useEffect(() => {
    const syncTestToday = () => {
      setTodayIso(getTodayIso());
    };
    window.addEventListener('ot-baza-test-date-change', syncTestToday);
    return () => {
      window.removeEventListener('ot-baza-test-date-change', syncTestToday);
    };
  }, []);

  const clearRowHighlight = useCallback(() => {
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
    setHighlightedRowId(null);
  }, []);

  const highlightRowTemporarily = useCallback((rowId: string) => {
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    setHighlightedRowId(rowId);
    highlightTimerRef.current = window.setTimeout(() => {
      highlightTimerRef.current = null;
      setHighlightedRowId(null);
    }, 3500);
  }, []);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = null;
      }
    };
  }, []);

  // Modals state
  const [isExcelImportOpen, setIsExcelImportOpen] = useState(false);
  const [isRelationsSchemaOpen, setIsRelationsSchemaOpen] = useState(false);
  const [isRelationsAuditMode, setIsRelationsAuditMode] = useState(false);
  const [isTagsModalOpen, setIsTagsModalOpen] = useState(false);
  const [isTemplatesModalOpen, setIsTemplatesModalOpen] = useState(false);
  const [templatesModalScope, setTemplatesModalScope] = useState<TemplatesModalScope>('tab');
  const [isGeneratedDocsOpen, setIsGeneratedDocsOpen] = useState(false);
  const [templateSelectedRowIds, setTemplateSelectedRowIds] = useState<string[] | undefined>(undefined);
  const [isNormativeDocsOpen, setIsNormativeDocsOpen] = useState(false);
  const [isLLMStudioOpen, setIsLLMStudioOpen] = useState(false);
  const [llmInitialSubTab, setLlmInitialSubTab] = useState<'generate' | 'settings' | 'history'>('generate');
  const [llmTargetRowId, setLlmTargetRowId] = useState<string | undefined>(undefined);
  const [isWindowsPortableOpen, setIsWindowsPortableOpen] = useState(false);
  const [isColumnEditorOpen, setIsColumnEditorOpen] = useState(false);
  const [isBackupOpen, setIsBackupOpen] = useState(false);
  const [isModulesOpen, setIsModulesOpen] = useState(false);
  const [employeeCardRowId, setEmployeeCardRowId] = useState<string | null>(null);
  const [obligationsWorking, setObligationsWorking] = useState(false);
  const [employeesViewMode, setEmployeesViewMode] = useState<'cards' | 'grid'>('cards');
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isAuditLogOpen, setIsAuditLogOpen] = useState(false);
  const [isNewTabModalOpen, setIsNewTabModalOpen] = useState(false);
  const [masterDepsTabId, setMasterDepsTabId] = useState<string | null>(null);
  const [pendingDeleteTabId, setPendingDeleteTabId] = useState<string | null>(null);
  const [pendingMasterRowDelete, setPendingMasterRowDelete] = useState<{
    tabId: string;
    rowIds: string[];
    summary: string;
  } | null>(null);

  // Legal Entity Modal state (create / edit card / clone)
  const [entityModalState, setEntityModalState] = useState<{
    isOpen: boolean;
    mode: LegalEntityModalMode;
    targetEntity: LegalEntity | null;
  }>({
    isOpen: false,
    mode: 'create',
    targetEntity: null
  });

  // Master jump dialog state
  const [masterJumpInfo, setMasterJumpInfo] = useState<{
    isOpen: boolean;
    masterTab?: Tab;
    columnName: string;
    currentValue: any;
    targetMasterRowId?: string;
    targetMasterTabId?: string;
    attemptCount: number;
  }>({
    isOpen: false,
    columnName: '',
    currentValue: '',
    attemptCount: 0
  });
  // Ephemeral (session-only) attempt counters of the master jump dialog, keyed by
  // `activeEntityId:relationColumnId` (column ids repeat across legal entities). Never persisted:
  // not part of DatabaseState.
  const masterJumpAttemptCountsRef = useRef<MasterJumpAttemptCounts>({});

  const showThrottledErrorToast = useCallback(
    (msg: string) => {
      const now = Date.now();
      const prev = lastErrorToastRef.current;
      if (prev && prev.message === msg && now - prev.at < 8000) {
        return;
      }
      lastErrorToastRef.current = { message: msg, at: now };
      showToast(msg, 'error');
    },
    [showToast]
  );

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
    [showThrottledErrorToast, showToast]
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
      prev === SYSTEM_DEADLINE_TAB_ID || prev === SYSTEM_DASHBOARD_TAB_ID || res.state.tabs.some((t) => t.id === prev)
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
    showToast('Актуальная база данных загружена с диска.', 'success');
  }, [clearRowHighlight, showToast]);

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
  }, [handleReloadFromDisk, persistState, showToast, storageMode]);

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
          prev === SYSTEM_DEADLINE_TAB_ID || prev === SYSTEM_DASHBOARD_TAB_ID || res.state.tabs.some((t) => t.id === prev)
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
  }, [showToast]);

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
  }, [persistState, storageMode]);

  const activeEntity =
    dbState.entities.find((e) => e.id === dbState.activeEntityId) || dbState.entities[0];

  // Unified database state updater + optional disk persistence (pure state transition, no side effects inside React updater)
  const updateDbState = useCallback(
    (
      updater: (prev: DatabaseState) => DatabaseState,
      options?: DatabaseTransitionOptions & { persist?: boolean }
    ) => {
      const nextState = applyDatabaseTransition(latestDbRef.current, updater, {
        touchTimestamp: options?.touchTimestamp
      });
      if (nextState === latestDbRef.current) {
        return;
      }
      latestDbRef.current = nextState;
      setDbState(nextState);
      if (options?.persist !== false) {
        void persistState(nextState);
      }
    },
    [persistState]
  );

  /** Очистка журнала аудита: только по явному подтверждению в модалке. */
  const handleClearAuditLog = useCallback(() => {
    updateDbState((prev) => ({
      ...prev,
      auditLog: [],
      entities: prev.entities.map((entity) =>
        entity.id === prev.activeEntityId ? { ...entity, auditLog: [] } : entity
      )
    }));
    showToast('Журнал изменений очищен', 'success');
  }, [showToast, updateDbState]);

  // Sync theme with document element
  useEffect(() => {
    if (dbState.settings.theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [dbState.settings.theme]);

  // Sync visual effects mode (glass / reduced) with document element
  useEffect(() => {
    document.documentElement.setAttribute(
      'data-visual-effects',
      dbState.settings.visualEffects === 'reduced' ? 'reduced' : 'glass'
    );
  }, [dbState.settings.visualEffects]);

  const isSystemDeadlineTab = activeTabId === SYSTEM_DEADLINE_TAB_ID;
  const isSystemDashboardTab = activeTabId === SYSTEM_DASHBOARD_TAB_ID;
  const isAnySystemTab = isSystemDeadlineTab || isSystemDashboardTab;
  const visibleTabs = React.useMemo(
    () => moduleService.getVisibleTabs(dbState),
    [dbState.tabs, dbState.settings.installedModules]
  );
  const currentTab = visibleTabs.find((t) => t.id === activeTabId) || visibleTabs[0];
  const employeesTab = React.useMemo(
    () => dbState.tabs.find((tab) => tab.moduleId === 'employees') || null,
    [dbState.tabs]
  );
  const employeeObligations = dbState.employeeObligations || [];
  const employeeEvents = dbState.employeeEvents || [];
  const isEmployeesModuleTab = Boolean(
    currentTab && currentTab.moduleId === 'employees' && currentTab.id !== SYSTEM_DEADLINE_TAB_ID
  );

  // Если активная вкладка принадлежит отключённому модулю — переключаемся на первую доступную.
  React.useEffect(() => {
    if (isAnySystemTab) return;
    if (visibleTabs.some((tab) => tab.id === activeTabId)) return;
    setActiveTabId(visibleTabs[0]?.id ?? SYSTEM_DASHBOARD_TAB_ID);
  }, [visibleTabs, activeTabId, isAnySystemTab]);

  const deadlineEvents = React.useMemo(
    () => collectDeadlineEvents(dbState, { todayIso }),
    [dbState, todayIso]
  );
  const deadlineSummary = React.useMemo(
    () => summarizeDeadlineEvents(deadlineEvents),
    [deadlineEvents]
  );
  const totalRowsCount = React.useMemo(
    () => dbState.tabs.reduce((sum, tab) => sum + tab.rows.length, 0),
    [dbState.tabs]
  );
  const popoverNotifications = React.useMemo(
    () =>
      selectTopPopoverNotifications(deadlineEvents, dbState.settings?.deadlineSettings, {
        todayIso
      }),
    [deadlineEvents, dbState.settings?.deadlineSettings, todayIso]
  );

  // Session-deduplicated deadline notifications (one aggregated toast for newly unseen overdue/due_soon keys)
  useEffect(() => {
    if (isBootstrapping || initialLoadFailed) return;

    const evalRes = evaluateSessionToastNotifications({
      events: deadlineEvents,
      shownKeys: shownToastKeysRef.current,
      deadlineSettings: dbState.settings?.deadlineSettings,
      todayIso
    });
    if (!evalRes.shouldShowToast) return;

    evalRes.newKeys.forEach((key) => shownToastKeysRef.current.add(key));
    showToast(evalRes.message, evalRes.variant, {
      action: {
        label: 'Открыть «Контроль сроков»',
        onClick: () => setActiveTabId(SYSTEM_DEADLINE_TAB_ID)
      },
      durationMs: 7000
    });
  }, [
    isBootstrapping,
    initialLoadFailed,
    deadlineEvents,
    dbState.settings?.deadlineSettings,
    todayIso,
    showToast
  ]);

  // ===================== CRUD OPERATIONS =====================

  const handleAddRow = useCallback(() => {
    if (isAnySystemTab || !currentTab) return;
    const newRowId = createUniqueId('row');
    const newRow: Row = { id: newRowId };

    currentTab.columns.forEach((col) => {
      if (col.type === 'boolean') newRow[col.id] = false;
      else if (col.type === 'number') newRow[col.id] = 0;
      else if (col.type === 'date') newRow[col.id] = new Date().toISOString().split('T')[0];
      else if (col.type === 'deadline_control') newRow[col.id] = {};
      else newRow[col.id] = '';
    });

    updateDbState((prev) => ({
      ...prev,
      tabs: prev.tabs.map((t) => (t.id === currentTab.id ? { ...t, rows: [newRow, ...t.rows] } : t)),
      auditLog: appendAuditLogEntries(prev.auditLog, [
        createAuditLogEntry({
          action: 'create',
          tabId: currentTab.id,
          tabName: currentTab.name,
          rowId: newRowId,
          summary: `Добавлена новая строка во вкладке «${currentTab.name}»`
        })
      ])
    }));
  }, [currentTab, isAnySystemTab, updateDbState]);

  // Global Keyboard Shortcuts (Ctrl+S, Ctrl+N, Ctrl+F) — layout independent (e.code)
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      if (!el) return false;
      if (el.isContentEditable) return true;
      const tag = el.tagName?.toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select';
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      // Хоткеи глохнут только из-за настоящего модального слоя (SPEC §10 п.2):
      // drawer навигации и popover'ы живут в общем стеке слоёв, но модалками не являются.
      if (getOpenModalCount('modal') > 0) return;

      const key = e.key.toLowerCase();
      const isS = e.code === 'KeyS' || key === 's' || key === 'ы';
      const isN = e.code === 'KeyN' || key === 'n' || key === 'т';
      const isF = e.code === 'KeyF' || key === 'f' || key === 'а';

      if (isS) {
        e.preventDefault();
        void handleRetrySave();
        return;
      }
      // Ctrl+N / Ctrl+F must not fire while typing in a field
      if (isTypingTarget(e.target)) return;
      if (isN) {
        e.preventDefault();
        handleAddRow();
      } else if (isF) {
        e.preventDefault();
        if (activeTabId === SYSTEM_DEADLINE_TAB_ID) {
          setFocusDeadlineSearchSignal((n) => n + 1);
        } else {
          setFocusSearchSignal((n) => n + 1);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTabId, handleAddRow, handleRetrySave]);

  // Global guard: prevent browser from opening/navigating to files dropped outside modal dropzones
  useEffect(() => {
    const handleWindowDrag = (e: DragEvent) => {
      if (!hasFilesInDataTransfer(e.dataTransfer)) return;
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'none';
      }
    };
    const handleWindowDrop = (e: DragEvent) => {
      if (!hasFilesInDataTransfer(e.dataTransfer)) return;
      e.preventDefault();
    };

    window.addEventListener('dragenter', handleWindowDrag);
    window.addEventListener('dragover', handleWindowDrag);
    window.addEventListener('drop', handleWindowDrop);
    return () => {
      window.removeEventListener('dragenter', handleWindowDrag);
      window.removeEventListener('dragover', handleWindowDrag);
      window.removeEventListener('drop', handleWindowDrop);
    };
  }, []);

  // Update single or multiple cells on a row with strict full-tuple Master cascade
  const applyRowUpdateWithCascade = (rowId: string, patch: Record<string, any>) => {
    if (!currentTab) return;

    const previewCascade = integrityService.applyMasterRowCascade(
      latestDbRef.current.tabs,
      currentTab.id,
      rowId,
      patch
    );

    const isEmployeesEdit =
      currentTab.moduleId === 'employees' || currentTab.id === 'tab_employees';
    const isStaffingEdit =
      currentTab.moduleId === 'staffing' ||
      currentTab.id === 'tab_positions' ||
      (currentTab.isMaster &&
        currentTab.columns.some((col) => col.id === 'pos_title' || col.id === 'pos_sout_class'));

    updateDbState((prev) => {
      const cascadedTabs = integrityService.applyMasterRowCascade(
        prev.tabs,
        currentTab.id,
        rowId,
        patch
      ).tabs;
      let employeeObligations = prev.employeeObligations || [];

      if (isEmployeesEdit) {
        const empTab = cascadedTabs.find(
          (tab) => tab.moduleId === 'employees' || tab.id === currentTab.id
        );
        const updatedEmp = empTab?.rows.find((r) => r.id === rowId);
        if (updatedEmp) {
          const context = obligationService.resolveEmployeeContext(cascadedTabs, updatedEmp);
          const hireDateIso = obligationService.getEmployeeHireDate(updatedEmp);
          employeeObligations = obligationService.syncEmployeeObligationsForProfileChange(
            employeeObligations,
            {
              employeeRowId: rowId,
              hireDateIso,
              context,
              dismissed: obligationService.isEmployeeDismissed(
                prev.employeeEvents,
                updatedEmp.id,
                updatedEmp
              )
            }
          );
        }
      } else if (isStaffingEdit) {
        const empTab = cascadedTabs.find(
          (tab) => tab.moduleId === 'employees' || tab.id === 'tab_employees'
        );
        if (empTab) {
          empTab.rows.forEach((empRow) => {
            const context = obligationService.resolveEmployeeContext(cascadedTabs, empRow);
            const hireDateIso = obligationService.getEmployeeHireDate(empRow);
            employeeObligations = obligationService.syncEmployeeObligationsForProfileChange(
              employeeObligations,
              {
                employeeRowId: empRow.id,
                hireDateIso,
                context,
                dismissed: obligationService.isEmployeeDismissed(
                  prev.employeeEvents,
                  empRow.id,
                  empRow
                )
              }
            );
          });
        }
      }

      const targetTab = prev.tabs.find((t) => t.id === currentTab.id);
      const targetRow = targetTab?.rows.find((r) => r.id === rowId);
      const changes: AuditLogFieldChange[] = [];
      let syncedCompletedDate: string | undefined;
      if (targetTab && targetRow) {
        Object.keys(patch).forEach((colId) => {
          const oldVal = formatAuditCellValue(targetRow[colId]);
          const newVal = formatAuditCellValue(patch[colId]);
          if (oldVal !== newVal) {
            const colName = targetTab.columns.find((c) => c.id === colId)?.name || colId;
            changes.push({ field: colName, oldValue: oldVal, newValue: newVal });
          }
          const col = targetTab.columns.find((c) => c.id === colId);
          if (col?.type === 'deadline_control') {
            const nextActual = parseFlexibleDateToIso(
              normalizeDeadlineCellValue(patch[colId]).actualDate
            );
            const prevActual = parseFlexibleDateToIso(
              normalizeDeadlineCellValue(targetRow[colId]).actualDate
            );
            if (nextActual && nextActual !== prevActual) {
              syncedCompletedDate = nextActual;
            }
          }
        });
      }
      if (syncedCompletedDate) {
        employeeObligations = obligationService.syncObligationsFromDeadlineCell({
          obligations: employeeObligations,
          tabs: cascadedTabs,
          tabId: currentTab.id,
          rowId,
          completedAtIso: syncedCompletedDate
        });
      }
      const rowIdentifier =
        targetTab && targetRow ? resolveSafeRowIdentifier(targetRow, targetTab) : undefined;

      return {
        ...prev,
        tabs: cascadedTabs,
        employeeObligations,
        auditLog:
          changes.length > 0
            ? appendAuditLogEntries(prev.auditLog, [
                createAuditLogEntry({
                  action: 'update',
                  tabId: currentTab.id,
                  tabName: currentTab.name,
                  rowId,
                  rowIdentifier,
                  summary: `Изменены поля (${changes.length}) в записи ${rowIdentifier || rowId}`,
                  changes
                })
              ])
            : prev.auditLog
      };
    });

    if (previewCascade.ambiguousItems.length > 0) {
      const first = previewCascade.ambiguousItems[0];
      const updatedNote =
        previewCascade.updatedRowsCount > 0
          ? ` Однозначно обновлено строк: ${previewCascade.updatedRowsCount}.`
          : '';
      showToast(
        `Каскад не выполнен для ${previewCascade.ambiguousItems.length} строк (напр. «${first.tabName}», стр. №${first.rowNumber}): найдено ${first.matchCount} совпадений в «${currentTab.name}».${updatedNote}`,
        'warning'
      );
    } else if (previewCascade.skippedIncompatibleCount > 0) {
      const updatedNote =
        previewCascade.updatedRowsCount > 0
          ? ` Однозначно обновлено строк: ${previewCascade.updatedRowsCount}.`
          : '';
      showToast(
        `Пропущено зависимых строк с несовпадением полного набора связей: ${previewCascade.skippedIncompatibleCount}.${updatedNote}`,
        'warning'
      );
    } else if (previewCascade.updatedRowsCount > 0) {
      showToast(
        `Каскадно обновлено зависимых строк: ${previewCascade.updatedRowsCount}`,
        'info'
      );
    }
  };

  const handleUpdateCell = (rowId: string, columnId: string, newValue: any) => {
    applyRowUpdateWithCascade(rowId, { [columnId]: newValue });
  };

  // Update multiple cells on a single row
  const handleUpdateRowMulti = (rowId: string, patch: Record<string, any>) => {
    applyRowUpdateWithCascade(rowId, patch);
  };

  // Insert rows from inline Excel paste at clicked row offset (shifting lower rows down)
  const handleInsertBulkRows = (newRows: Row[], insertIndex?: number) => {
    if (!currentTab || newRows.length === 0) return;
    const isEmployeesTarget =
      currentTab.moduleId === 'employees' || currentTab.id === 'tab_employees';
    updateDbState((prev) => {
      const nextTabs = prev.tabs.map((t) => {
        if (t.id !== currentTab.id) return t;
        const idx =
          insertIndex !== undefined
            ? Math.max(0, Math.min(t.rows.length, insertIndex))
            : t.rows.length;
        const nextRows = [...t.rows];
        nextRows.splice(idx, 0, ...newRows);
        return { ...t, rows: nextRows };
      });

      let nextObligations = prev.employeeObligations || [];
      if (isEmployeesTarget) {
        newRows.forEach((empRow) => {
          if (obligationService.isEmployeeDismissed(prev.employeeEvents, empRow.id, empRow)) return;
          const hireDate = obligationService.getEmployeeHireDate(empRow);
          if (!hireDate) return;
          const context = obligationService.resolveEmployeeContext(nextTabs, empRow);
          nextObligations = obligationService.ensureHireObligations(nextObligations, {
            employeeRowId: empRow.id,
            hireDateIso: hireDate,
            context
          });
        });
      }

      return {
        ...prev,
        tabs: nextTabs,
        employeeObligations: nextObligations,
        auditLog: appendAuditLogEntries(prev.auditLog, [
          createAuditLogEntry({
            action: 'import',
            tabId: currentTab.id,
            tabName: currentTab.name,
            summary: `Массовая вставка строк в «${currentTab.name}»: добавлено ${newRows.length}`
          })
        ])
      };
    });
    showToast(`Вставлено строк из Excel: ${newRows.length}`, 'success');
  };

  // Execute row deletion directly
  const executeRowDelete = (tabId: string, rowIds: string[]) => {
    const rowIdSet = new Set(rowIds);
    updateDbState((prev) => {
      const targetTab = prev.tabs.find((t) => t.id === tabId);
      const isEmployeesTab =
        targetTab?.moduleId === 'employees' || targetTab?.id === 'tab_employees';
      const deletedIdentifiers = targetTab
        ? targetTab.rows
            .filter((r) => rowIdSet.has(r.id))
            .slice(0, 5)
            .map((r) => resolveSafeRowIdentifier(r, targetTab))
        : [];
      const rowIdentSummary =
        deletedIdentifiers.length > 0
          ? `${deletedIdentifiers.join(', ')}${rowIds.length > 5 ? ` и ещё ${rowIds.length - 5}` : ''}`
          : `${rowIds.length} шт.`;
      return {
        ...prev,
        tabs: prev.tabs.map((t) =>
          t.id === tabId ? { ...t, rows: t.rows.filter((r) => !rowIdSet.has(r.id)) } : t
        ),
        ...(isEmployeesTab
          ? {
              employeeObligations: obligationService.removeObligationsForEmployees(
                prev.employeeObligations,
                rowIds
              ),
              employeeEvents: obligationService.removeEventsForEmployees(
                prev.employeeEvents,
                rowIds
              )
            }
          : {}),
        auditLog: appendAuditLogEntries(prev.auditLog, [
          createAuditLogEntry({
            action: 'delete',
            tabId,
            tabName: targetTab?.name,
            rowIdentifier: rowIdentSummary,
            summary: `Удалено записей (${rowIds.length}) из «${targetTab?.name || tabId}»`
          })
        ]),
        settings: applyPruneSnoozedNotificationsInSettings(prev.settings, {
          entityId: prev.activeEntityId,
          tabId,
          rowIds
        })
      };
    });
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      rowIds.forEach((id) => next.delete(id));
      return next;
    });
  };

  // Delete rows with Master reference impact check
  const handleDeleteRows = (rowIds: string[]) => {
    if (!currentTab || rowIds.length === 0) return;

    const impact = integrityService.getRowDeleteImpact(currentTab, rowIds, dbState.tabs);
    if (impact.totalAffectedRows > 0) {
      const summary = impact.affectedTabs
        .map((t) => `«${t.tabName}» (${t.affectedRowCount} строк)`)
        .join(', ');
      setPendingMasterRowDelete({ tabId: currentTab.id, rowIds, summary });
      return;
    }

    executeRowDelete(currentTab.id, rowIds);
  };

  // Open New Tab wizard modal
  const handleAddTab = () => {
    if (dbState.tabs.length >= 20) {
      showToast('Достигнут лимит вкладок (максимум 20).', 'warning');
      return;
    }
    setIsNewTabModalOpen(true);
  };

  // Create new tab from NewTabModal
  const handleCreateTabFromModal = ({
    name,
    isMaster,
    columns,
    openMasterDepsAfter
  }: {
    name: string;
    isMaster: boolean;
    columns: Column[];
    openMasterDepsAfter?: boolean;
  }) => {
    const newTabId = createUniqueId('tab');
    const newTab: Tab = {
      id: newTabId,
      name,
      isMaster,
      columns,
      rows: [],
      attachedDocs: []
    };

    updateDbState((prev) => ({
      ...prev,
      tabs: [...prev.tabs, newTab]
    }));
    setActiveTabId(newTabId);
    if (openMasterDepsAfter) {
      setMasterDepsTabId(newTabId);
    }
  };

  // Reorder tabs via drag & drop
  const handleReorderTabs = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex) return;
    updateDbState((prev) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.tabs.length ||
        toIndex >= prev.tabs.length
      ) {
        return prev;
      }
      return { ...prev, tabs: reorderArray(prev.tabs, fromIndex, toIndex) };
    });
  };

  // Reorder columns inside a tab via drag & drop
  const handleReorderColumns = (tabId: string, fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex) return;
    updateDbState((prev) => {
      const targetTab = prev.tabs.find((t) => t.id === tabId);
      if (!targetTab) return prev;
      const nextColumns = reorderTabColumns(targetTab.columns, fromIndex, toIndex);
      const changed =
        nextColumns.length === targetTab.columns.length &&
        nextColumns.some((col, idx) => col !== targetTab.columns[idx]);
      if (!changed) return prev;
      return {
        ...prev,
        tabs: prev.tabs.map((t) => (t.id === tabId ? { ...t, columns: nextColumns } : t))
      };
    });
  };

  // Rename tab
  const handleRenameTab = (tabId: string, newName: string) => {
    updateDbState((prev) => ({
      ...prev,
      tabs: prev.tabs.map((t) => (t.id === tabId ? { ...t, name: newName } : t))
    }));
  };

  // Request delete tab (system tab cannot be deleted)
  const handleDeleteTab = (tabId: string) => {
    if (tabId === SYSTEM_DEADLINE_TAB_ID) return;
    if (dbState.tabs.length <= 1) {
      showToast('В базе должна оставаться хотя бы одна вкладка.', 'warning');
      return;
    }
    setPendingDeleteTabId(tabId);
  };

  const confirmExecuteDeleteTab = async (mode: 'archive' | 'purge') => {
    if (!pendingDeleteTabId) return;
    const tabId = pendingDeleteTabId;
    setPendingDeleteTabId(null);

    const snapshot = latestDbRef.current;
    const tabToDel = snapshot.tabs.find((t) => t.id === tabId);
    const remainingBeforeUpdate = snapshot.tabs.filter((t) => t.id !== tabId);

    // Handle generatedDocs attached to deleted tab (archive into АРХИВ/<dd.mm.yyyy>/ or delete physically)
    let nextGeneratedDocs = snapshot.generatedDocs || [];
    if (tabToDel) {
      const matchingDocs = nextGeneratedDocs.filter((d) => isGeneratedDocFromTab(d, tabToDel));
      if (mode === 'archive') {
        for (const doc of matchingDocs) {
          if (!doc.isArchived) {
            const archived = archiveExistingDocManually(nextGeneratedDocs, doc.id);
            nextGeneratedDocs = archived.nextDocs;
            if (archived.transition && documentStorageService.hasDiskStorage()) {
              await documentStorageService.moveDocumentBlob(
                archived.transition.fromPath,
                archived.transition.toPath
              );
            }
          }
        }
      } else {
        for (const doc of matchingDocs) {
          if (documentStorageService.hasDiskStorage()) {
            await documentStorageService.deleteDocumentBlob(doc.relativePath);
          }
        }
        const doomedTemplates = (snapshot.templates || []).filter(
          (tpl) => tpl.tabId === tabId && tpl.storageFileName
        );
        const remainingTemplates = (snapshot.templates || []).filter((tpl) => tpl.tabId !== tabId);
        for (const tpl of doomedTemplates) {
          if (
            documentStorageService.hasDiskStorage() &&
            tpl.storageFileName &&
            !remainingTemplates.some((rt) => rt.storageFileName === tpl.storageFileName)
          ) {
            await documentStorageService.deleteTemplateFile(tpl.storageFileName);
          }
        }
        nextGeneratedDocs = nextGeneratedDocs.filter((d) => !isGeneratedDocFromTab(d, tabToDel));
      }
    }

    updateDbState((prev) => {
      const filtered = prev.tabs.filter((t) => t.id !== tabId);
      const cleanedTabs = integrityService.cleanReferencesAfterTabDelete(filtered, tabId);
      const cleanedTags = integrityService.pruneOrphanedTags(prev.tags, cleanedTabs);
      const nextTemplates =
        mode === 'archive'
          ? integrityService.archiveTabTemplates(prev.templates, tabId, tabToDel?.name || 'Удалённая вкладка')
          : integrityService.deleteTabTemplates(prev.templates, tabId);

      // Recompute the document registry from the freshest state (never from the
      // snapshot taken before the awaited file moves) so concurrent changes survive.
      let nextDocs = prev.generatedDocs || [];
      if (tabToDel) {
        if (mode === 'archive') {
          const idsToArchive = nextDocs
            .filter((d) => !d.isArchived && isGeneratedDocFromTab(d, tabToDel))
            .map((d) => d.id);
          for (const docId of idsToArchive) {
            nextDocs = archiveExistingDocManually(nextDocs, docId).nextDocs;
          }
        } else {
          nextDocs = nextDocs.filter((d) => !isGeneratedDocFromTab(d, tabToDel));
        }
      }

      return {
        ...prev,
        tabs: cleanedTabs,
        tags: cleanedTags,
        templates: nextTemplates,
        generatedDocs: nextDocs,
        settings: applyPruneSnoozedNotificationsInSettings(prev.settings, {
          entityId: prev.activeEntityId,
          tabId
        })
      };
    });

    if (remainingBeforeUpdate.length > 0 && activeTabId === tabId) {
      setActiveTabId(remainingBeforeUpdate[0].id);
    }
    showToast(
      mode === 'archive'
        ? 'Вкладка удалена, связанные шаблоны и документы перенесены в архив.'
        : 'Вкладка, привязанные шаблоны и связанные данные удалены.',
      'info'
    );
  };

  // Apply Master table status and push/sync column links across target tables
  const handleApplyMasterDependencies = (
    masterTabId: string,
    linksByTargetTab: Record<string, string[]>
  ) => {
    updateDbState((prev) => {
      const masterTab = prev.tabs.find((t) => t.id === masterTabId);
      if (!masterTab) return prev;

      const updatedTabs = prev.tabs.map((t) => {
        if (t.id === masterTabId) {
          return { ...t, isMaster: true };
        }

        const chosenMasterColIds = linksByTargetTab[t.id] || [];
        let updatedCols = [...t.columns];
        let updatedRows = [...t.rows];

        updatedCols = updatedCols.map((col) => {
          if (
            col.type === 'relation' &&
            col.relation?.masterTabId === masterTabId &&
            !chosenMasterColIds.includes(col.relation.masterColumnId)
          ) {
            const { relation: _removed, ...rest } = col;
            return { ...rest, type: 'text' as const };
          }
          return col;
        });

        chosenMasterColIds.forEach((mColId) => {
          const mCol = masterTab.columns.find((mc) => mc.id === mColId);
          if (!mCol) return;

          const alreadyLinked = updatedCols.some(
            (c) =>
              c.type === 'relation' &&
              c.relation?.masterTabId === masterTabId &&
              c.relation?.masterColumnId === mColId
          );
          if (alreadyLinked) return;

          const sameNameIdx = updatedCols.findIndex(
            (c) => c.name.trim().toLowerCase() === mCol.name.trim().toLowerCase()
          );

          if (sameNameIdx !== -1) {
            updatedCols[sameNameIdx] = {
              ...updatedCols[sameNameIdx],
              name: mCol.name,
              type: 'relation',
              width: updatedCols[sameNameIdx].width || mCol.width || 190,
              relation: { masterTabId, masterColumnId: mColId }
            };
          } else {
            const newColId = createUniqueId('col');
            updatedCols.push({
              id: newColId,
              name: mCol.name,
              type: 'relation',
              width: mCol.width || 190,
              relation: { masterTabId, masterColumnId: mColId }
            });
            updatedRows = updatedRows.map((r) => ({ ...r, [newColId]: '' }));
          }
        });

        return { ...t, columns: updatedCols, rows: updatedRows };
      });

      return { ...prev, tabs: updatedTabs };
    });
  };

  // Direct Add Column to Tab helper
  const handleAddColumnToTab = (tabId: string, newCol: Column) => {
    updateDbState((prev) => {
      const nextTabs = prev.tabs.map((t) => {
        if (t.id !== tabId) return t;
        const newCols = [...t.columns, newCol];
        const updatedRows = t.rows.map((r) => ({
          ...r,
          [newCol.id]:
            r[newCol.id] !== undefined
              ? r[newCol.id]
              : newCol.type === 'boolean'
                ? false
                : newCol.type === 'number'
                  ? 0
                  : newCol.type === 'deadline_control'
                    ? {}
                    : ''
        }));
        return {
          ...t,
          columns: newCols,
          rows: updatedRows
        };
      });
      const targetTab = prev.tabs.find((t) => t.id === tabId);
      return {
        ...prev,
        tabs: nextTabs,
        auditLog: appendAuditLogEntries(prev.auditLog, [
          createAuditLogEntry({
            action: 'structure',
            tabId,
            tabName: targetTab?.name,
            summary: `Добавлен столбец «${newCol.name}» во вкладке «${targetTab?.name || tabId}»`
          })
        ])
      };
    });
  };

  // Update a single column (name, width, etc.)
  const handleUpdateColumn = (tabId: string, columnId: string, patch: Partial<Column>) => {
    updateDbState((prev) => ({
      ...prev,
      tabs: prev.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              columns: t.columns.map((c) => (c.id === columnId ? { ...c, ...patch } : c))
            }
          : t
      )
    }));
  };

  // ===================== RELATION NAVIGATION =====================

  const handleAttemptEditRelation = (column: Column, row: Row) => {
    if (!column.relation) return;
    const masterTab = dbState.tabs.find((t) => t.id === column.relation?.masterTabId);
    const currentValue = row[column.id];

    let targetMasterRowId: string | undefined;
    if (masterTab && currentValue) {
      const match = masterTab.rows.find(
        (r) => String(r[column.relation!.masterColumnId] ?? '').toLowerCase() === String(currentValue).toLowerCase()
      );
      if (match) targetMasterRowId = match.id;
    }

    // Attempt counter is per relation column of the current legal entity and lives for the whole
    // session: reopening the dialog (the previous one is already closed by "Нет, остаться"/Esc) must
    // keep growing, so the reinforced warning becomes reachable on the 2nd attempt. Column ids are
    // the same in every legal entity, so the counter key must include the entity
    // (20261129-ot-masterjump-attempt).
    const attempt = registerMasterJumpAttempt(
      masterJumpAttemptCountsRef.current,
      masterJumpAttemptKey(dbState.activeEntityId, column.id)
    );
    masterJumpAttemptCountsRef.current = attempt.counts;

    setMasterJumpInfo({
      isOpen: true,
      masterTab,
      columnName: column.name,
      currentValue,
      targetMasterRowId,
      targetMasterTabId: masterTab?.id,
      attemptCount: attempt.attemptCount
    });
  };

  const handleConfirmJumpToMaster = () => {
    if (masterJumpInfo.targetMasterTabId) {
      setActiveTabId(masterJumpInfo.targetMasterTabId);
      if (masterJumpInfo.targetMasterRowId) {
        highlightRowTemporarily(masterJumpInfo.targetMasterRowId);
      }
    }
    // Confirmed jump means the user went to the master tab: attempt counters start over.
    masterJumpAttemptCountsRef.current = resetMasterJumpAttempts();
    setMasterJumpInfo((prev) => ({ ...prev, isOpen: false }));
  };

  // ===================== EXCEL IMPORT COMMITS =====================

  const handleCommitImportNewTab = (sheetName: string, columns: Column[], rows: Record<string, any>[]) => {
    const newTabId = createUniqueId('tab_imp');
    const newTab: Tab = {
      id: newTabId,
      name: sheetName.slice(0, 30),
      columns,
      rows: rows as Row[],
      attachedDocs: []
    };

    updateDbState((prev) => ({
      ...prev,
      tabs: [...prev.tabs, newTab],
      auditLog: appendAuditLogEntries(prev.auditLog, [
        createAuditLogEntry({
          action: 'import',
          tabId: newTabId,
          tabName: newTab.name,
          summary: `Импортирована новая вкладка «${newTab.name}» (${rows.length} строк)`
        })
      ])
    }));
    setActiveTabId(newTabId);
    showToast(`Импортирована новая вкладка «${newTab.name}» (${rows.length} строк).`, 'success');
  };

  const handleCommitImportExistingTab = (tabId: string, rows: Record<string, any>[]) => {
    updateDbState((prev) => {
      const targetTab = prev.tabs.find((t) => t.id === tabId);
      const isEmployeesTarget =
        targetTab?.moduleId === 'employees' || targetTab?.id === 'tab_employees';
      const nextTabs = prev.tabs.map((t) =>
        t.id === tabId ? { ...t, rows: [...t.rows, ...(rows as Row[])] } : t
      );
      let nextObligations = prev.employeeObligations || [];
      if (isEmployeesTarget) {
        (rows as Row[]).forEach((empRow) => {
          if (obligationService.isEmployeeDismissed(prev.employeeEvents, empRow.id, empRow)) return;
          const hireDate = obligationService.getEmployeeHireDate(empRow);
          if (!hireDate) return;
          const context = obligationService.resolveEmployeeContext(nextTabs, empRow);
          nextObligations = obligationService.ensureHireObligations(nextObligations, {
            employeeRowId: empRow.id,
            hireDateIso: hireDate,
            context
          });
        });
      }
      return {
        ...prev,
        tabs: nextTabs,
        employeeObligations: nextObligations,
        auditLog: appendAuditLogEntries(prev.auditLog, [
          createAuditLogEntry({
            action: 'import',
            tabId,
            tabName: targetTab?.name,
            summary: `Импорт Excel во вкладку «${targetTab?.name || tabId}»: добавлено строк ${rows.length}`
          })
        ])
      };
    });
    showToast(`Добавлено строк из Excel: ${rows.length}`, 'success');
  };

  const handleCommitOneCZupImport = (payload: { createdPositions: Row[]; employeeRows: Row[] }) => {
    const { createdPositions, employeeRows } = payload;
    updateDbState((prev) => {
      const positionsTab =
        prev.tabs.find((t) => t.moduleId === 'staffing' || t.id === 'tab_positions') ||
        prev.tabs.find(
          (t) => t.isMaster && t.columns.some((c) => c.id === 'pos_title' || /должност/i.test(c.name))
        );
      const employeesTabRef =
        prev.tabs.find((t) => t.moduleId === 'employees' || t.id === 'tab_employees') ||
        prev.tabs.find((t) => t.id === currentTab.id);

      const nextTabs = prev.tabs.map((t) => {
        if (positionsTab && t.id === positionsTab.id && createdPositions.length > 0) {
          return { ...t, rows: [...t.rows, ...createdPositions] };
        }
        if (employeesTabRef && t.id === employeesTabRef.id) {
          return { ...t, rows: [...t.rows, ...employeeRows] };
        }
        return t;
      });

      let nextObligations = prev.employeeObligations || [];
      employeeRows.forEach((empRow) => {
        const hireDate = obligationService.getEmployeeHireDate(empRow);
        if (!hireDate) return;
        const ctx = obligationService.resolveEmployeeContext(nextTabs, empRow);
        nextObligations = obligationService.ensureHireObligations(nextObligations, {
          employeeRowId: empRow.id,
          hireDateIso: hireDate,
          context: ctx
        });
      });

      return {
        ...prev,
        tabs: nextTabs,
        employeeObligations: nextObligations,
        auditLog: appendAuditLogEntries(prev.auditLog, [
          createAuditLogEntry({
            action: 'import',
            tabId: employeesTabRef?.id,
            tabName: employeesTabRef?.name || 'Сотрудники',
            summary: `Импорт 1С:ЗУП: сотрудников ${employeeRows.length}, создано должностей ${createdPositions.length}`
          })
        ])
      };
    });

    const posNote =
      createdPositions.length > 0
        ? `, создано должностей в штатке: ${createdPositions.length}`
        : '';
    showToast(
      `Импорт 1С:ЗУП: добавлено сотрудников ${employeeRows.length}${posNote}, пакеты обязательств рассчитаны.`,
      'success'
    );
  };

  // ===================== LEGAL ENTITIES OPERATIONS =====================

  const handleSelectEntity = (entityId: string) => {
    const target = latestDbRef.current.entities.find((e) => e.id === entityId);
    if (!target || target.id === latestDbRef.current.activeEntityId) return;

    updateDbState(
      (prev) => {
        const nextTarget = prev.entities.find((e) => e.id === entityId);
        if (!nextTarget) return prev;
        return {
          ...prev,
          activeEntityId: nextTarget.id,
          tabs: nextTarget.tabs,
          tags: nextTarget.tags,
          templates: nextTarget.templates,
          generatedDocs: nextTarget.generatedDocs || [],
          employeeObligations: nextTarget.employeeObligations || [],
          employeeEvents: nextTarget.employeeEvents || [],
          auditLog: nextTarget.auditLog || [],
          llmLogs: nextTarget.llmLogs || []
        };
      },
      { persist: false, touchTimestamp: false }
    );

    if (activeTabId !== SYSTEM_DEADLINE_TAB_ID && activeTabId !== SYSTEM_DASHBOARD_TAB_ID) {
      setActiveTabId(target.tabs[0]?.id || SYSTEM_DASHBOARD_TAB_ID);
    }
    clearRowHighlight();
    setPendingDeleteTabId(null);
    setMasterDepsTabId(null);
    setSelectedRowIds(new Set());
  };

  // ===================== DEADLINE CONTROL SYSTEM TAB HANDLERS =====================

  const handleJumpToDeadlineEvent = (event: DeadlineEventItem) => {
    const resolution = resolveDeadlineEventTarget(latestDbRef.current, event);
    if (!resolution.ok) {
      showToast(resolution.message, 'warning');
      return;
    }

    if (resolution.entity.id !== latestDbRef.current.activeEntityId) {
      const targetEntityId = resolution.entity.id;
      updateDbState(
        (prev) => {
          const nextTarget = prev.entities.find((e) => e.id === targetEntityId);
          if (!nextTarget) return prev;
          return {
            ...prev,
            activeEntityId: nextTarget.id,
            tabs: nextTarget.tabs,
            tags: nextTarget.tags,
            templates: nextTarget.templates,
            generatedDocs: nextTarget.generatedDocs || [],
            employeeObligations: nextTarget.employeeObligations || [],
            employeeEvents: nextTarget.employeeEvents || [],
            auditLog: nextTarget.auditLog || [],
            llmLogs: nextTarget.llmLogs || []
          };
        },
        { persist: false, touchTimestamp: false }
      );
      setPendingDeleteTabId(null);
      setMasterDepsTabId(null);
    }

    setActiveTabId(resolution.tab.id);
    setSelectedRowIds(new Set());
    highlightRowTemporarily(resolution.row.id);
  };

  const handleMarkDeadlineEventCompletedToday = (event: DeadlineEventItem) => {
    const resolution = resolveDeadlineEventTarget(latestDbRef.current, event);
    if (!resolution.ok) {
      showToast(resolution.message, 'warning');
      return;
    }

    updateDbState((prev) => {
      const next = applyDeadlineCompletedTodayInState(prev, event, todayIso).state;
      let nextObligations = next.employeeObligations || [];
      let nextEntities = next.entities;

      if (event.entityId === next.activeEntityId) {
        nextObligations = obligationService.syncObligationsFromDeadlineCell({
          obligations: nextObligations,
          tabs: next.tabs,
          tabId: event.tabId,
          rowId: event.rowId,
          completedAtIso: todayIso
        });
      } else {
        nextEntities = (next.entities || []).map((ent) => {
          if (ent.id !== event.entityId) return ent;
          return {
            ...ent,
            employeeObligations: obligationService.syncObligationsFromDeadlineCell({
              obligations: ent.employeeObligations || [],
              tabs: ent.tabs || [],
              tabId: event.tabId,
              rowId: event.rowId,
              completedAtIso: todayIso
            })
          };
        });
      }

      return {
        ...next,
        employeeObligations: nextObligations,
        entities: nextEntities,
        auditLog: appendAuditLogEntries(next.auditLog, [
          createAuditLogEntry({
            action: 'update',
            tabId: event.tabId,
            tabName: event.tabName,
            rowId: event.rowId,
            rowIdentifier: resolution.rowIdentifier,
            summary: `Срок «${event.columnName}» отмечен выполненным (${formatIsoToDisplay(todayIso)})`
          })
        ])
      };
    });
    showToast(
      `Мероприятие «${event.columnName}» (${resolution.rowIdentifier}) отмечено выполненным сегодня.`,
      'success'
    );
  };

  const handleUpdateDeadlineHolidays = (nextHolidays: string[]) => {
    const normalized = normalizeHolidaysList(nextHolidays);
    updateDbState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        deadlineSettings: {
          ...prev.settings.deadlineSettings,
          holidays: normalized
        }
      }
    }));
  };

  const handleSnoozeDeadlineNotification = useCallback(
    (notificationKey: string): Promise<{ ok: boolean; error?: string }> => {
      const run = async (): Promise<{ ok: boolean; error?: string }> => {
        const snapshotBefore = latestDbRef.current;
        const nextState = applyDatabaseTransition(
          snapshotBefore,
          (prev) => applyDeadlineSnoozeInState(prev, notificationKey, todayIso),
          { touchTimestamp: true }
        );
        if (nextState === snapshotBefore) {
          return { ok: true };
        }
        const res = await persistState(nextState, false, { deferUnsavedFlag: true });
        if (!res.ok) {
          return {
            ok: false,
            error:
              res.message ||
              'Не удалось сохранить отложенное уведомление. Проверьте сохранение и повторите попытку.'
          };
        }
        latestDbRef.current = nextState;
        setDbState(nextState);
        hasUnsavedChangesRef.current = false;
        setHasUnsavedChanges(false);
        showToast('Напоминание скрыто на сегодня.', 'info');
        return { ok: true };
      };

      const task = deadlineSettingsQueueRef.current.then(run, run);
      deadlineSettingsQueueRef.current = task.then(
        () => undefined,
        () => undefined
      );
      return task;
    },
    [persistState, showToast, todayIso]
  );

  const handleToggleDeadlineNotifications = useCallback(
    (enabled: boolean): Promise<{ ok: boolean; error?: string }> => {
      const run = async (): Promise<{ ok: boolean; error?: string }> => {
        const snapshotBefore = latestDbRef.current;
        const nextState = applyDatabaseTransition(
          snapshotBefore,
          (prev) => applyDeadlineNotificationsEnabledInState(prev, enabled, todayIso),
          { touchTimestamp: true }
        );
        const res = await persistState(nextState, false, { deferUnsavedFlag: true });
        if (!res.ok) {
          return {
            ok: false,
            error:
              res.message ||
              'Не удалось сохранить настройку уведомлений. Повторите попытку.'
          };
        }
        latestDbRef.current = nextState;
        setDbState(nextState);
        hasUnsavedChangesRef.current = false;
        setHasUnsavedChanges(false);
        showToast(
          enabled
            ? 'Всплывающие напоминания о сроках включены.'
            : 'Всплывающие напоминания отключены (панель и вкладка «Контроль сроков» остаются активны).',
          'info'
        );
        return { ok: true };
      };

      const task = deadlineSettingsQueueRef.current.then(run, run);
      deadlineSettingsQueueRef.current = task.then(
        () => undefined,
        () => undefined
      );
      return task;
    },
    [persistState, showToast, todayIso]
  );

  const handleSaveLegalEntity = ({
    mode,
    entityId,
    profile,
    sourceEntityId,
    cloneMode
  }: {
    mode: LegalEntityModalMode;
    entityId?: string;
    profile: LegalEntityProfile;
    sourceEntityId?: string;
    cloneMode?: CloneEntityMode;
  }) => {
    if (mode === 'edit' && entityId) {
      updateDbState((prev) => ({
        ...prev,
        entities: prev.entities.map((ent) =>
          ent.id === entityId
            ? { ...ent, profile, updatedAt: new Date().toISOString() }
            : ent
        )
      }));
      showToast(`Реквизиты «${profile.shortName}» обновлены.`, 'success');
      return;
    }

    let newEntity: LegalEntity;
    if (mode === 'clone') {
      const source =
        dbState.entities.find((e) => e.id === sourceEntityId) || activeEntity;
      newEntity = cloneLegalEntity(source, profile, cloneMode || 'structure_only');
    } else {
      newEntity = createIsolatedEmptyEntity(profile);
    }

    updateDbState((prev) => ({
      ...prev,
      activeEntityId: newEntity.id,
      entities: [...prev.entities, newEntity],
      tabs: newEntity.tabs,
      tags: newEntity.tags,
      templates: newEntity.templates,
      generatedDocs: newEntity.generatedDocs || [],
      employeeObligations: newEntity.employeeObligations || [],
      employeeEvents: newEntity.employeeEvents || [],
      auditLog: newEntity.auditLog || [],
      llmLogs: newEntity.llmLogs
    }));
    setActiveTabId(newEntity.tabs[0]?.id || SYSTEM_DASHBOARD_TAB_ID);
    clearRowHighlight();
    setSelectedRowIds(new Set());
    showToast(`Организация «${profile.shortName}» добавлена.`, 'success');
  };

  const handleDeleteEntity = (entityId: string) => {
    if (dbState.entities.length <= 1) return;
    const remaining = dbState.entities.filter((e) => e.id !== entityId);
    const nextActive =
      dbState.activeEntityId === entityId
        ? remaining[0]
        : remaining.find((e) => e.id === dbState.activeEntityId) || remaining[0];

    updateDbState((prev) => ({
      ...prev,
      activeEntityId: nextActive.id,
      entities: remaining,
      tabs: nextActive.tabs,
      tags: nextActive.tags,
      templates: nextActive.templates,
      generatedDocs: nextActive.generatedDocs || [],
      employeeObligations: nextActive.employeeObligations || [],
      employeeEvents: nextActive.employeeEvents || [],
      auditLog: nextActive.auditLog || [],
      llmLogs: nextActive.llmLogs,
      settings: applyPruneSnoozedNotificationsInSettings(prev.settings, {
        deletedEntityId: entityId
      })
    }));

    if (dbState.activeEntityId === entityId) {
      setActiveTabId(nextActive.tabs[0]?.id || SYSTEM_DASHBOARD_TAB_ID);
      setSelectedRowIds(new Set());
    }
    showToast('Юридическое лицо удалено из базы.', 'info');
  };

  // ===================== GENERATED DOCS & ARCHIVE LIFECYCLE =====================

  const handleRecordGeneratedDoc = (payload: RecordGeneratedDocPayload): Promise<string> => {
    const run = docRecordQueueRef.current.then(async () => {
      const dataBase64 =
        !localApiClient.isNative() && payload.blob.size <= 1_500_000
          ? await documentGenerator.blobToBase64(payload.blob)
          : undefined;

      const regResult = registerGeneratedDocument(latestDbRef.current.generatedDocs || [], {
        id: createUniqueId('gdoc'),
        title: payload.title,
        fileName: payload.fileName,
        category: payload.category,
        format: payload.format,
        sourceTabName: payload.sourceTabName,
        sourceTabId: payload.sourceTabId,
        rowIdentifier: payload.rowIdentifier,
        sizeFormatted: formatBytesReadable(payload.blob.size),
        dataBase64
      });

      if (documentStorageService.hasDiskStorage()) {
        for (const transition of regResult.archivedTransitions) {
          const moveRes = await documentStorageService.moveDocumentBlob(
            transition.fromPath,
            transition.toPath
          );
          if (!moveRes.ok) {
            showToast(
              moveRes.message || `Не удалось перенести старую версию в ${transition.toPath}`,
              'warning'
            );
          }
        }
      }

      if (payload.skipBrowserDownload) {
        if (localApiClient.isNative()) {
          await localApiClient.saveFileToBucket(
            'documents',
            regResult.newRecord.relativePath,
            payload.blob
          );
        }
      } else {
        await documentGenerator.saveAndDownloadBlob(
          payload.blob,
          regResult.newRecord.fileName,
          true,
          regResult.newRecord.relativePath
        );
      }

      // Рабочая папка подключена (не native HTTP): дублируем документ на диск (documents/<Категория>/<файл>)
      if (!localApiClient.isNative() && workspaceFolderService.isConnected()) {
        const writeRes = await documentStorageService.saveDocumentBlob(
          regResult.newRecord.relativePath,
          payload.blob
        );
        if (!writeRes.ok) {
          showToast(
            `Документ сформирован, но не сохранён в рабочую папку: ${writeRes.message || 'ошибка записи'}`,
            'warning'
          );
        }
      }

      updateDbState((prev) => {
        // Merge by id instead of replacing the whole registry: the snapshot used to
        // compute regResult is stale after the awaited file operations.
        const prevDocs = prev.generatedDocs || [];
        const transitionedIds = new Set(regResult.archivedTransitions.map((t) => t.archivedRecord.id));
        const merged = new Map(prevDocs.map((doc) => [doc.id, doc] as const));
        regResult.nextDocs.forEach((doc) => {
          if (
            doc.id === regResult.newRecord.id ||
            transitionedIds.has(doc.id) ||
            merged.has(doc.id)
          ) {
            merged.set(doc.id, doc);
          }
        });
        const rest = Array.from(merged.values()).filter((doc) => doc.id !== regResult.newRecord.id);
        return { ...prev, generatedDocs: [regResult.newRecord, ...rest] };
      });
      await saveQueueRef.current;

      if (regResult.archivedTransitions.length > 0) {
        const folder = regResult.archivedTransitions[0].archivedRecord.archiveDateFolder;
        showToast(
          `Предыдущая версия перенесена в «${payload.category}/АРХИВ/${folder}»`,
          'info'
        );
      }

      return regResult.newRecord.id;
    });

    docRecordQueueRef.current = run.then(() => undefined).catch(() => undefined);
    return run;
  };

  const handleArchiveDoc = async (docId: string) => {
    const result = archiveExistingDocManually(latestDbRef.current.generatedDocs || [], docId);
    if (!result.transition) return;

    if (documentStorageService.hasDiskStorage()) {
      const moveRes = await documentStorageService.moveDocumentBlob(
        result.transition.fromPath,
        result.transition.toPath
      );
      if (!moveRes.ok) {
        showToast(moveRes.message || 'Не удалось перенести файл в папку АРХИВ на диске', 'error');
        return;
      }
    }

    updateDbState((prev) => ({
      ...prev,
      generatedDocs: result.nextDocs
    }));
    showToast(
      `Документ перенесён в «${result.transition.archivedRecord.category}/АРХИВ/${result.transition.archivedRecord.archiveDateFolder}»`,
      'info'
    );
  };

  const handleRestoreDoc = async (docId: string) => {
    const result = restoreArchivedDocument(latestDbRef.current.generatedDocs || [], docId);
    if (!result.restoreTransition) return;

    if (documentStorageService.hasDiskStorage()) {
      const movedDisplaced: Array<{ fromPath: string; toPath: string }> = [];
      for (const transition of result.displacedArchiveTransitions) {
        const moveRes = await documentStorageService.moveDocumentBlob(
          transition.fromPath,
          transition.toPath
        );
        if (!moveRes.ok) {
          showToast(
            moveRes.message || 'Не удалось перенести текущую версию в АРХИВ перед восстановлением',
            'error'
          );
          return;
        }
        movedDisplaced.push({ fromPath: transition.fromPath, toPath: transition.toPath });
      }

      const restoreMoveRes = await documentStorageService.moveDocumentBlob(
        result.restoreTransition.fromPath,
        result.restoreTransition.toPath
      );
      if (!restoreMoveRes.ok) {
        for (const moved of movedDisplaced) {
          await documentStorageService.moveDocumentBlob(moved.toPath, moved.fromPath);
        }
        showToast(
          restoreMoveRes.message || 'Не удалось восстановить файл из папки АРХИВ на диске',
          'error'
        );
        return;
      }
    }

    updateDbState((prev) => ({
      ...prev,
      generatedDocs: result.nextDocs
    }));

    const restored = result.restoreTransition.restoredRecord;
    if (result.displacedArchiveTransitions.length > 0) {
      showToast(
        `Документ «${restored.fileName}» восстановлен в «${restored.category}» (предыдущая актуальная версия перенесена в АРХИВ)`,
        'success'
      );
    } else {
      showToast(
        `Документ «${restored.fileName}» восстановлен в «${restored.category}»`,
        'success'
      );
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    const target = (latestDbRef.current.generatedDocs || []).find((d) => d.id === docId);
    if (target && documentStorageService.hasDiskStorage()) {
      const deleted = await documentStorageService.deleteDocumentBlob(target.relativePath);
      if (!deleted) {
        showToast('Не удалось удалить файл с диска; запись удалена из реестра.', 'warning');
      }
    }
    updateDbState((prev) => ({
      ...prev,
      generatedDocs: (prev.generatedDocs || []).filter((d) => d.id !== docId)
    }));
    showToast('Документ удалён из реестра', 'info');
  };

  // ===================== WORKSPACE FOLDER (File System Access API) =====================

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

  // ===================== МОДУЛИ ЭТАПОВ И ОБЯЗАТЕЛЬСТВА =====================

  const handleToggleModule = (moduleId: string, nextEnabled: boolean) => {
    updateDbState((prev) =>
      nextEnabled
        ? moduleService.installModule(prev, moduleId)
        : moduleService.disableModule(prev, moduleId)
    );
    const module = MODULE_DEFINITIONS.find((item) => item.id === moduleId);
    showToast(
      nextEnabled
        ? `Модуль «${module?.title}» включён: вкладка, шаблоны и сроки добавлены`
        : `Модуль «${module?.title}» отключён — данные сохранены в базе`,
      'info'
    );
  };

  const ensureEmployeePackage = (employeeRowId: string) => {
    updateDbState((prev) => {
      const tab = prev.tabs.find((item) => item.moduleId === 'employees');
      const row = tab?.rows.find((candidate) => candidate.id === employeeRowId);
      if (!tab || !row) return prev;
      if (obligationService.isEmployeeDismissed(prev.employeeEvents, row.id, row)) return prev;
      const hireDate = obligationService.getEmployeeHireDate(row);
      if (!hireDate) return prev;
      const context = obligationService.resolveEmployeeContext(prev.tabs, row);
      const next = obligationService.ensureHireObligations(prev.employeeObligations || [], {
        employeeRowId,
        hireDateIso: hireDate,
        context
      });
      if (next === prev.employeeObligations) return prev;
      return { ...prev, employeeObligations: next };
    });
  };

  const handleUpdateEmployee = (employeeRowId: string, patch: Record<string, any>) => {
    updateDbState((prev) => {
      const employeesTabBefore = prev.tabs.find((tab) => tab.moduleId === 'employees');
      const prevRow = employeesTabBefore?.rows.find((r) => r.id === employeeRowId);
      const changes: AuditLogFieldChange[] = [];
      if (employeesTabBefore && prevRow) {
        Object.keys(patch).forEach((colId) => {
          const oldVal = formatAuditCellValue(prevRow[colId]);
          const newVal = formatAuditCellValue(patch[colId]);
          if (oldVal !== newVal) {
            const colName = employeesTabBefore.columns.find((c) => c.id === colId)?.name || colId;
            changes.push({ field: colName, oldValue: oldVal, newValue: newVal });
          }
        });
      }
      const tabs = employeesTabBefore
        ? integrityService.applyMasterRowCascade(
            prev.tabs,
            employeesTabBefore.id,
            employeeRowId,
            patch
          ).tabs
        : prev.tabs;
      const employeesTabNext = tabs.find((tab) => tab.moduleId === 'employees');
      const updatedRow = employeesTabNext?.rows.find((row) => row.id === employeeRowId);
      let employeeObligations = prev.employeeObligations || [];
      if (updatedRow) {
        const hireDate = obligationService.getEmployeeHireDate(updatedRow);
        const context = obligationService.resolveEmployeeContext(tabs, updatedRow);
        employeeObligations = obligationService.syncEmployeeObligationsForProfileChange(
          employeeObligations,
          {
            employeeRowId,
            hireDateIso: hireDate,
            context,
            dismissed: obligationService.isEmployeeDismissed(
              prev.employeeEvents,
              updatedRow.id,
              updatedRow
            )
          }
        );
      }
      const rowIdentifier =
        employeesTabNext && updatedRow
          ? resolveSafeRowIdentifier(updatedRow, employeesTabNext)
          : undefined;
      return {
        ...prev,
        tabs,
        employeeObligations,
        auditLog:
          changes.length > 0
            ? appendAuditLogEntries(prev.auditLog, [
                createAuditLogEntry({
                  action: 'update',
                  tabId: employeesTabBefore?.id,
                  tabName: employeesTabBefore?.name || 'Сотрудники',
                  rowId: employeeRowId,
                  rowIdentifier,
                  summary: `Обновлена карточка работника ${rowIdentifier || ''}`.trim(),
                  changes
                })
              ])
            : prev.auditLog
      };
    });
    showToast('Данные работника сохранены', 'success');
  };

  const handleEnsureAllEmployeePackages = () => {
    updateDbState((prev) => {
      const tab = prev.tabs.find((item) => item.moduleId === 'employees');
      if (!tab) return prev;
      let obligations = prev.employeeObligations || [];
      tab.rows.forEach((row) => {
        if (obligationService.isEmployeeDismissed(prev.employeeEvents, row.id, row)) return;
        const hireDate = obligationService.getEmployeeHireDate(row);
        if (!hireDate) return;
        const context = obligationService.resolveEmployeeContext(prev.tabs, row);
        obligations = obligationService.ensureHireObligations(obligations, {
          employeeRowId: row.id,
          hireDateIso: hireDate,
          context
        });
      });
      if (obligations === prev.employeeObligations) return prev;
      return { ...prev, employeeObligations: obligations };
    });
    showToast('Пакеты документов рассчитаны для сотрудников с датой приёма', 'success');
  };

  const handleAddEmployee = () => {
    const tab = dbState.tabs.find((item) => item.moduleId === 'employees');
    if (!tab) {
      showToast('Модуль «Сотрудники» не включён — включите его в разделе «Модули этапов»', 'error');
      return;
    }
    const newRow: Record<string, any> = { id: createUniqueId('row_emp') };
    tab.columns.forEach((column) => {
      if (column.type === 'date') newRow[column.id] = column.id === 'emp_hire_date' ? todayIso : '';
      else if (column.type === 'number') newRow[column.id] = '';
      else if (column.type === 'boolean') newRow[column.id] = false;
      else if (column.type === 'deadline_control') newRow[column.id] = {};
      else newRow[column.id] = '';
    });
    if ('emp_hire_date' in newRow) newRow.emp_hire_date = todayIso;

    const context = obligationService.resolveEmployeeContext(dbState.tabs, newRow as any);
    const nextObligations = obligationService.ensureHireObligations(dbState.employeeObligations || [], {
      employeeRowId: newRow.id,
      hireDateIso: todayIso,
      context
    });

    updateDbState((prev) => ({
      ...prev,
      tabs: prev.tabs.map((item) =>
        item.id === tab.id ? { ...item, rows: [newRow as any, ...item.rows] } : item
      ),
      employeeObligations: nextObligations,
      auditLog: appendAuditLogEntries(prev.auditLog, [
        createAuditLogEntry({
          action: 'create',
          tabId: tab.id,
          tabName: tab.name,
          rowId: newRow.id,
          summary: 'Добавлена карточка нового работника'
        })
      ])
    }));

    setEmployeeCardRowId(newRow.id);
    showToast('Сотрудник добавлен: пакет документов и сроки рассчитаны', 'success');
  };

  const handleRegisterEmployeeEvent = (
    employeeRowId: string,
    type: EmployeeEventType,
    dateIso: string,
    note?: string,
    options?: { newPosition?: string; newDepartment?: string }
  ) => {
    const transferSuffix =
      type === 'transfer' && (options?.newPosition || options?.newDepartment)
        ? [options?.newPosition, options?.newDepartment].filter(Boolean).join(' / ')
        : '';
    const combinedNote = [note, transferSuffix].filter(Boolean).join(' · ') || undefined;

    const event: EmployeeEvent = {
      id: createUniqueId('evt'),
      employeeRowId,
      type,
      date: dateIso,
      note: combinedNote,
      createdAt: new Date().toISOString()
    };

    updateDbState((prev) => {
      const employeesTabRef = prev.tabs.find((item) => item.moduleId === 'employees');
      const row = employeesTabRef?.rows.find((candidate) => candidate.id === employeeRowId);
      if (!employeesTabRef || !row) return prev;

      let nextTabs = prev.tabs;
      const changes: AuditLogFieldChange[] = [];

      if (type === 'dismissal') {
        const hasStatusCol = employeesTabRef.columns.some((c) => c.id === 'emp_status');
        if (hasStatusCol) {
          changes.push({
            field: employeesTabRef.columns.find((c) => c.id === 'emp_status')?.name || 'Статус',
            oldValue: formatAuditCellValue(row.emp_status),
            newValue: 'Уволен'
          });
          nextTabs = integrityService.applyMasterRowCascade(
            nextTabs,
            employeesTabRef.id,
            employeeRowId,
            { emp_status: 'Уволен' }
          ).tabs;
        } else {
          nextTabs = nextTabs.map((t) =>
            t.id === employeesTabRef.id
              ? {
                  ...t,
                  rows: t.rows.map((r) => (r.id === employeeRowId ? { ...r, emp_status: 'Уволен' } : r))
                }
              : t
          );
        }
      } else if (type === 'transfer' && (options?.newPosition || options?.newDepartment)) {
        const posColId =
          employeesTabRef.columns.find(
            (c) =>
              c.id === 'emp_pos' ||
              c.id === 'emp_position' ||
              c.relation?.masterColumnId === 'pos_title' ||
              /должность/i.test(c.name)
          )?.id || 'emp_pos';
        const deptColId =
          employeesTabRef.columns.find(
            (c) =>
              c.id === 'emp_dept' ||
              c.relation?.masterColumnId === 'pos_dept' ||
              /подразделение/i.test(c.name)
          )?.id || 'emp_dept';

        const patch: Record<string, any> = {};
        if (options?.newPosition && String(row[posColId] ?? '') !== options.newPosition) {
          patch[posColId] = options.newPosition;
        }
        if (options?.newDepartment !== undefined && String(row[deptColId] ?? '') !== options.newDepartment) {
          patch[deptColId] = options.newDepartment;
        }
        if (Object.keys(patch).length > 0) {
          Object.keys(patch).forEach((colId) => {
            const colName = employeesTabRef.columns.find((c) => c.id === colId)?.name || colId;
            changes.push({
              field: colName,
              oldValue: formatAuditCellValue(row[colId]),
              newValue: formatAuditCellValue(patch[colId])
            });
          });
          nextTabs = integrityService.applyMasterRowCascade(
            nextTabs,
            employeesTabRef.id,
            employeeRowId,
            patch
          ).tabs;
        }
      }

      const nextEmployeesTab = nextTabs.find((item) => item.id === employeesTabRef.id);
      const updatedRow = nextEmployeesTab?.rows.find((candidate) => candidate.id === employeeRowId) || row;
      const context = obligationService.resolveEmployeeContext(nextTabs, updatedRow);
      let obligations = prev.employeeObligations || [];
      if (type === 'hire') {
        obligations = obligationService.ensureHireObligations(obligations, {
          employeeRowId,
          hireDateIso: dateIso,
          context,
          event
        });
      } else {
        if (type === 'transfer') {
          obligations = obligationService.syncEmployeeObligationsForProfileChange(obligations, {
            employeeRowId,
            hireDateIso: obligationService.getEmployeeHireDate(updatedRow),
            context,
            dismissed: obligationService.isEmployeeDismissed(prev.employeeEvents, employeeRowId, updatedRow)
          });
        }
        obligations = obligationService.ensureEventObligations(obligations, {
          employeeRowId,
          event,
          context
        });
        if (type === 'dismissal') {
          obligations = obligationService.skipPendingObligationsForDismissal(
            obligations,
            employeeRowId,
            event.id
          );
        }
      }
      const rowIdentifier = resolveSafeRowIdentifier(updatedRow, nextEmployeesTab || employeesTabRef);
      return {
        ...prev,
        tabs: nextTabs,
        employeeEvents: [...(prev.employeeEvents || []), event],
        employeeObligations: obligations,
        auditLog: appendAuditLogEntries(prev.auditLog, [
          createAuditLogEntry({
            action: 'obligation',
            tabId: employeesTabRef.id,
            tabName: employeesTabRef.name || 'Сотрудники',
            rowId: employeeRowId,
            rowIdentifier,
            summary: `Событие «${EMPLOYEE_EVENT_LABELS[type]}» (${formatIsoToDisplay(dateIso)})`,
            changes: changes.length > 0 ? changes : undefined
          })
        ])
      };
    });

    showToast(
      type === 'dismissal'
        ? 'Событие «Увольнение» зарегистрировано: статус обновлён, сформированы задачи закрытия'
        : `Событие «${EMPLOYEE_EVENT_LABELS[type]}» зарегистрировано: требования и сроки добавлены`,
      'success'
    );
  };

  const handleCompleteObligation = (obligationId: string) => {
    updateDbState((prev) => {
      const target = (prev.employeeObligations || []).find((o) => o.id === obligationId);
      const next = obligationService.completeObligation(
        prev.employeeObligations || [],
        obligationId,
        todayIso
      );
      const nextTabs = target
        ? obligationService.syncDeadlineControlFromObligation(
            prev.tabs,
            target,
            'complete',
            todayIso
          )
        : prev.tabs;
      return {
        ...prev,
        tabs: nextTabs,
        employeeObligations: next,
        auditLog: target
          ? appendAuditLogEntries(prev.auditLog, [
              createAuditLogEntry({
                action: 'obligation',
                rowId: target.employeeRowId,
                summary: `Выполнено обязательство: ${target.title}`
              })
            ])
          : prev.auditLog
      };
    });
  };

  const handleReopenObligation = (obligationId: string) => {
    updateDbState((prev) => {
      const target = (prev.employeeObligations || []).find((o) => o.id === obligationId);
      const next = obligationService.reopenObligation(
        prev.employeeObligations || [],
        obligationId
      );
      const nextTabs = target
        ? obligationService.syncDeadlineControlFromObligation(prev.tabs, target, 'reopen')
        : prev.tabs;
      return {
        ...prev,
        tabs: nextTabs,
        employeeObligations: next,
        auditLog: target
          ? appendAuditLogEntries(prev.auditLog, [
              createAuditLogEntry({
                action: 'obligation',
                rowId: target.employeeRowId,
                summary: `Возобновлено обязательство: ${target.title}`
              })
            ])
          : prev.auditLog
      };
    });
  };

  const generateObligationDocArtifact = async (
    obligationId: string,
    options?: { skipBrowserDownload?: boolean; silentToast?: boolean }
  ): Promise<{ docId: string; fileName: string; blob: Blob; category: string } | null> => {
    const state = latestDbRef.current;
    const obligation = (state.employeeObligations || []).find((item) => item.id === obligationId);
    if (!obligation) return null;
    const employeesTabRef = state.tabs.find((tab) => tab.moduleId === 'employees');
    const employeeRow = employeesTabRef?.rows.find((row) => row.id === obligation.employeeRowId);
    if (!employeesTabRef || !employeeRow) {
      if (!options?.silentToast) showToast('Не найден работник для этого требования', 'error');
      return null;
    }
    const template = obligation.templateId
      ? state.templates.find(
          (item) =>
            !item.isArchived &&
            (item.id === obligation.templateId ||
              item.builtInId === obligation.templateId ||
              item.id.startsWith(`${obligation.templateId}_`))
        )
      : undefined;
    if (!template) {
      if (!options?.silentToast) {
        showToast(
          `Для «${obligation.title}» нет шаблона — включите модуль этапа или добавьте шаблон в разделе «Шаблоны»`,
          'error'
        );
      }
      return null;
    }

    const moduleTab =
      state.tabs.find(
        (tab) => tab.moduleId === obligation.moduleId && tab.id !== employeesTabRef.id
      ) || employeesTabRef;

    let targetRow = obligation.linkedRowId
      ? moduleTab.rows.find((row) => row.id === obligation.linkedRowId)
      : undefined;
    let createdRow: Record<string, any> | null = null;
    if (!targetRow && moduleTab.id !== employeesTabRef.id) {
      const linked = obligationService.buildLinkedRow(
        moduleTab,
        employeesTabRef,
        employeeRow,
        obligationService.getEmployeeHireDate(employeeRow),
        state.tabs
      );
      targetRow = linked;
      createdRow = linked;
    }
    const rowForGeneration = targetRow ?? employeeRow;
    const employeeName = obligationService.getEmployeeDisplayName(employeeRow, employeesTabRef);

    const eventDate = obligation.eventId
      ? (state.employeeEvents || []).find((item) => item.id === obligation.eventId)?.date
      : undefined;
    const safeName =
      `${template.name} — ${employeeName}`.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 120) || template.name;
    let fileName = `${safeName}.docx`;
    const category = template.category || moduleTab.name;
    let blob: Blob;

    if (template.templateType === 'docx') {
      const docxBuffer = await documentStorageService.readTemplateBuffer(
        template.storageFileName,
        template.dataBase64
      );
      if (!docxBuffer || docxBuffer.byteLength === 0) {
        const msg = `Не найден исходный .docx файл шаблона «${template.name}»`;
        if (!options?.silentToast) showToast(msg, 'error');
        return null;
      }
      const rendered = documentGenerator.renderDocxFromBuffer(
        template,
        docxBuffer,
        rowForGeneration,
        moduleTab,
        state.tabs,
        state.tags,
        activeEntity.profile,
        {
          holidays: state.settings.deadlineSettings?.holidays,
          todayIso,
          eventDateIso: eventDate || obligation.dueDate
        }
      );
      blob = rendered.blob;
      if (template.namingPattern && template.namingPattern !== 'Документ_{id}.docx') {
        fileName = rendered.fileName;
      }
    } else {
      const resolved = documentGenerator.resolveTemplateTagsDetailed(
        template.contentTemplate,
        rowForGeneration,
        moduleTab,
        state.tabs,
        state.tags,
        activeEntity.profile,
        {
          holidays: state.settings.deadlineSettings?.holidays,
          todayIso,
          eventDateIso: eventDate || obligation.dueDate
        }
      );
      const resolvedText = resolved.text.replace(
        /\{Дата_события\}/g,
        formatIsoToDisplay(eventDate || obligation.dueDate || todayIso)
      );
      blob = await documentGenerator.generateDocx(template.name, resolvedText);
    }

    const docId = await handleRecordGeneratedDoc({
      title: template.name,
      fileName,
      category,
      format: 'docx',
      blob,
      sourceTabName: moduleTab.name,
      sourceTabId: moduleTab.id,
      rowIdentifier: employeeName,
      skipBrowserDownload: options?.skipBrowserDownload
    });

    updateDbState((prev) => {
      const tabs = createdRow
        ? prev.tabs.map((tab) =>
            tab.id === moduleTab.id
              ? tab.rows.some((r) => r.id === createdRow!.id)
                ? tab
                : { ...tab, rows: [createdRow as any, ...tab.rows] }
              : tab
          )
        : prev.tabs;
      const employeeObligations = (prev.employeeObligations || []).map((item) =>
        item.id === obligationId
          ? { ...item, linkedRowId: rowForGeneration.id, generatedDocId: docId }
          : item
      );
      return { ...prev, tabs, employeeObligations };
    });
    if (!options?.silentToast) {
      showToast(`Документ «${template.name}» сформирован`, 'success');
    }
    return { docId, fileName, blob, category };
  };

  const handleGenerateObligationDocument = async (obligationId: string) => {
    try {
      await generateObligationDocArtifact(obligationId);
    } catch (error: any) {
      showToast(error?.message || 'Не удалось сформировать документ', 'error');
    }
  };

  const handleGenerateEmployeePackage = async (employeeRowId: string) => {
    setObligationsWorking(true);
    try {
      ensureEmployeePackage(employeeRowId);
      const pending = (latestDbRef.current.employeeObligations || []).filter(
        (item) =>
          item.employeeRowId === employeeRowId && item.kind === 'document' && item.status !== 'done'
      );
      for (const item of pending) {
        await generateObligationDocArtifact(item.id);
      }
      if (pending.length === 0) {
        showToast('Все документы пакета уже сформированы', 'info');
      }
    } catch (error: any) {
      showToast(error?.message || 'Не удалось сформировать пакет документов', 'error');
    } finally {
      setObligationsWorking(false);
    }
  };

  const handleDownloadEmployeePackageZip = async (employeeRowId: string) => {
    setObligationsWorking(true);
    try {
      ensureEmployeePackage(employeeRowId);
      const stateSnapshot = latestDbRef.current;
      const employeesTabRef = stateSnapshot.tabs.find((tab) => tab.moduleId === 'employees');
      const empRow = employeesTabRef?.rows.find((r) => r.id === employeeRowId);
      const empName =
        employeesTabRef && empRow
          ? obligationService.getEmployeeDisplayName(empRow, employeesTabRef)
          : 'Сотрудник';

      const docObligations = (stateSnapshot.employeeObligations || []).filter(
        (item) => item.employeeRowId === employeeRowId && item.kind === 'document'
      );

      const entries: Array<{ name: string; data: Blob }> = [];
      for (const item of docObligations) {
        const existingDoc = item.generatedDocId
          ? (latestDbRef.current.generatedDocs || []).find((d) => d.id === item.generatedDocId)
          : undefined;
        if (existingDoc) {
          const blob = await documentStorageService.readDocumentBlob(
            existingDoc.relativePath,
            existingDoc.dataBase64,
            existingDoc.format
          );
          if (blob) {
            entries.push({ name: existingDoc.relativePath || existingDoc.fileName, data: blob });
            continue;
          }
        }
        const artifact = await generateObligationDocArtifact(item.id, {
          skipBrowserDownload: true,
          silentToast: true
        });
        if (artifact) {
          entries.push({
            name: `${artifact.category}/${artifact.fileName}`,
            data: artifact.blob
          });
        }
      }

      if (entries.length === 0) {
        showToast('Нет шаблонов для формирования ZIP-пакета этого сотрудника.', 'warning');
        return;
      }

      const zipBlob = await packageFilesAsZip(entries);
      const safeEmp = empName.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60);
      const zipName = `Пакет_ОТ_${safeEmp}_${formatIsoToDisplay(todayIso)}.zip`;
      portablePackageService.triggerBlobDownload(zipBlob, zipName);
      showToast(`Скачан пакет сотрудника «${zipName}» (${entries.length} файл.)`, 'success');
    } catch (error: any) {
      showToast(error?.message || 'Не удалось упаковать документы сотрудника в ZIP', 'error');
    } finally {
      setObligationsWorking(false);
    }
  };

  if (isBootstrapping) {
    return (
      <div className="flex flex-col items-center justify-center h-screen w-screen bg-slate-900 text-slate-200 gap-3 text-xs">
        <RefreshCw className="w-6 h-6 animate-spin text-blue-400" />
        <div className="font-semibold text-sm">Загрузка базы данных ОТ-База...</div>
        <div className="text-slate-400 font-mono">./data/ot_database.json</div>
      </div>
    );
  }

  /**
   * Общие пропсы навигации: одну и ту же панель рендерит либо поток (≥1024),
   * либо off-canvas drawer (<1024) — разметка пунктов не дублируется.
   * Выбор раздела/модуля/папки в режиме drawer сразу закрывает слой (FR-1).
   */
  const sidebarSharedProps = {
    activeTabId,
    tabs: visibleTabs,
    installedModules: moduleService.getInstalledModules(dbState),
    deadlineAttention: deadlineSummary.actionable,
    visualEffects:
      dbState.settings.visualEffects === 'reduced' ? ('reduced' as const) : ('glass' as const),
    onToggleVisualEffects: () =>
      updateDbState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          visualEffects: prev.settings.visualEffects === 'reduced' ? 'glass' : 'reduced'
        }
      })),
    onSelectTab: (tabId: string) => {
      setActiveTabId(tabId);
      if (isDrawerBand(layoutBand)) closeNavDrawer();
    },
    onOpenModules: () => {
      setIsModulesOpen(true);
      if (isDrawerBand(layoutBand)) closeNavDrawer();
    },
    onOpenWorkspace: () => {
      setIsWorkspaceModalOpen(true);
      if (isDrawerBand(layoutBand)) closeNavDrawer();
    }
  };

  return (
    <div className="flex flex-col h-screen w-screen bg-transparent text-slate-800 dark:text-slate-100 overflow-hidden font-sans">
      {/* 1. Header with Legal Entity Switcher & Save Status */}
      <TitleBar
        settings={dbState.settings}
        onUpdateSettings={(newSettings) => updateDbState((p) => ({ ...p, settings: { ...p.settings, ...newSettings } }))}
        onOpenPortableModal={() => setIsWindowsPortableOpen(true)}
        lastSaved={dbState.lastSaved}
        saveStatus={saveStatus}
        saveErrorKind={saveErrorKind}
        hasUnsavedChanges={hasUnsavedChanges}
        storageMode={storageMode}
        onRetrySave={() => void handleRetrySave()}
        entities={dbState.entities}
        activeEntity={activeEntity}
        onSelectEntity={handleSelectEntity}
        onOpenCreateEntity={() => setEntityModalState({ isOpen: true, mode: 'create', targetEntity: null })}
        onOpenEditEntity={(ent) => setEntityModalState({ isOpen: true, mode: 'edit', targetEntity: ent })}
        onOpenCloneEntity={(ent) => setEntityModalState({ isOpen: true, mode: 'clone', targetEntity: ent })}
        onDeleteEntity={handleDeleteEntity}
        leading={
          <button
            ref={navHamburgerRef}
            type="button"
            data-testid="nav-hamburger"
            onClick={() => setNavDrawerOpen((prev) => !prev)}
            aria-label={navDrawerVisible ? 'Закрыть навигацию по разделам' : 'Открыть навигацию по разделам'}
            aria-expanded={navDrawerVisible}
            aria-controls={NAV_DRAWER_ID}
            title={navDrawerVisible ? 'Закрыть навигацию по разделам' : 'Навигация по разделам'}
            className="lg:hidden inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-200 hover:bg-slate-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            {navDrawerVisible ? <X className="w-4 h-4" /> : <MenuIcon className="w-4 h-4" />}
          </button>
        }
      />

      <div className="flex flex-1 min-h-0">
        {/* ≥1024: панель в потоке. 1024–1279 — рейл 64 с раскрытием 236, ≥1280 — как раньше. */}
        {!isDrawerBand(layoutBand) && (
          <Sidebar
            {...sidebarSharedProps}
            variant={isRailBand(layoutBand) ? 'rail' : 'inline'}
            isRailExpanded={railExpanded}
            collapsed={
              isRailBand(layoutBand) ? !railExpanded : Boolean(dbState.settings.sidebarCollapsed)
            }
            onToggleCollapsed={() => {
              if (isRailBand(layoutBand)) {
                setRailExpanded((prev) => !prev);
                return;
              }
              updateDbState((prev) => ({
                ...prev,
                settings: {
                  ...prev.settings,
                  sidebarCollapsed: !prev.settings.sidebarCollapsed
                }
              }));
            }}
          />
        )}

        {/* <1024: off-canvas drawer + затемнение. Фон инертится ниже, TitleBar — нет. */}
        {navDrawerVisible && (
          <>
            <div
              data-testid="nav-drawer-overlay"
              aria-hidden="true"
              onClick={closeNavDrawer}
              className={`fixed inset-0 ${Z_INDEX.navOverlay} bg-slate-900/45 backdrop-blur-[2px]`}
            />
            <Sidebar
              {...sidebarSharedProps}
              variant="drawer"
              collapsed={false}
              onRequestClose={closeNavDrawer}
            />
          </>
        )}

        {/*
          Колонка контента (меню, вкладки, рабочая область, статус-бар) на время
          открытого drawer'а недоступна: `aria-hidden` + `inert` с фолбэком.
          Гамбургер живёт в TitleBar и остаётся вне инертируемого поддерева (SPEC §10 п.2).
        */}
        <div
          className="flex flex-1 flex-col min-w-0 min-h-0"
          aria-hidden={navDrawerVisible ? true : undefined}
          inert={navDrawerVisible ? true : undefined}
        >
      {/* 2. Menu Bar */}
      <MenuBar
        onSave={() => void handleRetrySave()}
        onExportExcel={() => {
          if (isAnySystemTab) {
            showToast('Для экспорта таблицы в Excel откройте нужную пользовательскую вкладку.', 'info');
            return;
          }
          excelService.exportTabToXlsx(currentTab, dbState.tabs, undefined, {
            holidays: dbState.settings.deadlineSettings?.holidays
          });
        }}
        onFullBackup={() => setIsBackupOpen(true)}
        onRestore={() => setIsBackupOpen(true)}
        onOpenPortableModal={() => setIsWindowsPortableOpen(true)}
        onOpenWorkspaceModal={() => setIsWorkspaceModalOpen(true)}
        onOpenModules={() => setIsModulesOpen(true)}
        onOpenAuditLog={() => setIsAuditLogOpen(true)}
        workspaceFolderName={workspaceFolderName}
        onAddRow={() => {
          if (isAnySystemTab) {
            showToast('Для добавления строки откройте пользовательскую вкладку таблицы.', 'info');
            return;
          }
          handleAddRow();
        }}
        onDeleteSelectedRows={() => {
          if (isAnySystemTab) return;
          setDeleteSelectedSignal((n) => n + 1);
        }}
        selectedRowsCount={isAnySystemTab ? 0 : selectedRowIds.size}
        onFocusSearch={() => {
          if (isSystemDeadlineTab) {
            setFocusDeadlineSearchSignal((n) => n + 1);
          } else if (isSystemDashboardTab) {
            showToast('Поиск по таблице доступен на вкладках с данными.', 'info');
          } else {
            setFocusSearchSignal((n) => n + 1);
          }
        }}
        onAddTab={handleAddTab}
        onOpenColumnEditor={() => {
          if (isAnySystemTab) {
            showToast('Для настройки столбцов откройте пользовательскую вкладку таблицы.', 'info');
            return;
          }
          setIsColumnEditorOpen(true);
        }}
        onOpenRelationsSchema={() => {
          setIsRelationsAuditMode(false);
          setIsRelationsSchemaOpen(true);
        }}
        onAuditRelations={() => {
          setIsRelationsAuditMode(true);
          setIsRelationsSchemaOpen(true);
        }}
        onOpenTagsModal={() => setIsTagsModalOpen(true)}
        onOpenAllTemplates={() => {
          setTemplateSelectedRowIds(undefined);
          setTemplatesModalScope('all');
          setIsTemplatesModalOpen(true);
        }}
        onOpenGeneratedDocs={() => setIsGeneratedDocsOpen(true)}
        generatedDocsCount={dbState.generatedDocs.length}
        onOpenNormativeDocs={() => setIsNormativeDocsOpen(true)}
        onOpenLLMStudio={() => {
          setLlmTargetRowId(undefined);
          setLlmInitialSubTab('generate');
          setIsLLMStudioOpen(true);
        }}
        onOpenLLMSettings={() => {
          setLlmTargetRowId(undefined);
          setLlmInitialSubTab('settings');
          setIsLLMStudioOpen(true);
        }}
        llmConfig={dbState.llmConfig}
        onOpenHelp={() => setIsHelpOpen(true)}
        deadlineSummary={deadlineSummary}
        popoverNotifications={popoverNotifications}
        deadlineNotificationsEnabled={
          dbState.settings.deadlineSettings?.notificationsEnabled !== false
        }
        onJumpToDeadlineEvent={handleJumpToDeadlineEvent}
        onSnoozeDeadlineNotification={handleSnoozeDeadlineNotification}
        onToggleDeadlineNotifications={handleToggleDeadlineNotifications}
        onOpenDeadlineControlTab={() => setActiveTabId(SYSTEM_DEADLINE_TAB_ID)}
      />

      {/* Persistent Recovery Banner for Connection Loss / USB Disconnect / Write Error / Revision Conflict */}
      {(saveStatus === 'usb_disconnected' || saveStatus === 'error' || saveStatus === 'conflict') && (
        <div
          role="alert"
          className={`px-4 py-2 text-white text-xs flex flex-wrap items-center justify-between gap-2 shrink-0 z-30 ${
            saveStatus === 'conflict'
              ? 'bg-amber-700'
              : 'bg-red-600'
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
            {(saveStatus === 'conflict' || initialLoadFailed) && storageMode === 'native-fs' && (
              <button
                type="button"
                onClick={() => void handleReloadFromDisk()}
                className="px-2.5 py-1 bg-white text-slate-900 hover:bg-slate-100 rounded font-semibold flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Загрузить с диска</span>
              </button>
            )}
            {saveStatus === 'conflict' && conflictServerRevision !== null && (
              <button
                type="button"
                onClick={() => setPendingForceOverwriteConfirm(true)}
                className="px-2.5 py-1 bg-amber-950/70 hover:bg-amber-950 text-white rounded font-semibold flex items-center gap-1 cursor-pointer"
              >
                <span>Перезаписать диск моими данными</span>
              </button>
            )}
            {saveStatus !== 'conflict' && saveErrorKind !== 'session_lost' && (
              <button
                type="button"
                onClick={() => void handleRetrySave()}
                className="px-2.5 py-1 bg-white text-red-700 hover:bg-red-50 rounded font-semibold flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Повторить запись</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => storageService.exportDatabaseToFile(latestDbRef.current)}
              className="px-2.5 py-1 bg-black/25 hover:bg-black/40 text-white rounded font-medium flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3 h-3" />
              <span>Скачать копию JSON</span>
            </button>
          </div>
        </div>
      )}

      {/* 3. Multi-Tab Navigation Bar */}
      <TabBar
        tabs={visibleTabs}
        activeTabId={activeTabId}
        tabBarMode={dbState.settings.tabBarMode || 'single'}
        onChangeTabBarMode={(mode) =>
          updateDbState((p) => ({
            ...p,
            settings: { ...p.settings, tabBarMode: mode }
          }))
        }
        onSelectTab={(tabId) => setActiveTabId(tabId)}
        onAddTab={handleAddTab}
        onRenameTab={handleRenameTab}
        onDeleteTab={handleDeleteTab}
        onReorderTabs={handleReorderTabs}
        onToggleMaster={(tabId) => {
          updateDbState((p) => ({
            ...p,
            tabs: p.tabs.map((t) => (t.id === tabId ? { ...t, isMaster: !t.isMaster } : t))
          }));
        }}
        onConfigureMasterDeps={(tabId) => setMasterDepsTabId(tabId)}
        onOpenColumnEditor={() => setIsColumnEditorOpen(true)}
        deadlineOverdueCount={deadlineSummary.overdue}
        deadlineDueSoonCount={deadlineSummary.dueSoon}
      />

      {/* 4. Active Workspace: «Главная» (bento) / «Контроль сроков» / User DataGrid */}
      {isSystemDashboardTab ? (
        <DashboardView
          state={dbState}
          activeEntity={activeEntity}
          deadlineEvents={deadlineEvents}
          deadlineSummary={deadlineSummary}
          storageMode={storageMode}
          workspaceFolderName={workspaceFolderName}
          todayIso={todayIso}
          employeeObligations={employeeObligations}
          employeeEvents={employeeEvents}
          employeesTab={employeesTab}
          onOpenEmployees={() =>
            setActiveTabId(employeesTab?.id ?? SYSTEM_DASHBOARD_TAB_ID)
          }
          onOpenModules={() => setIsModulesOpen(true)}
          onOpenEmployeeCard={(rowId) => setEmployeeCardRowId(rowId)}
          onJumpToEvent={handleJumpToDeadlineEvent}
          onSelectTab={(tabId) => setActiveTabId(tabId)}
          onSelectEntity={handleSelectEntity}
          onOpenDeadlineControl={() => setActiveTabId(SYSTEM_DEADLINE_TAB_ID)}
          onOpenTemplates={() => {
            setTemplatesModalScope('all');
            setIsTemplatesModalOpen(true);
          }}
          onOpenGeneratedDocs={() => setIsGeneratedDocsOpen(true)}
          onOpenBackup={() => setIsBackupOpen(true)}
          onOpenWorkspaceModal={() => setIsWorkspaceModalOpen(true)}
          onOpenRelationsAudit={() => {
            setIsRelationsAuditMode(true);
            setIsRelationsSchemaOpen(true);
          }}
          onOpenEditEntity={() =>
            setEntityModalState({
              isOpen: true,
              mode: 'edit',
              targetEntity: activeEntity
            })
          }
          onOpenNormativeDocs={() => setIsNormativeDocsOpen(true)}
        />
      ) : isSystemDeadlineTab ? (
        <DeadlineControlView
          dbState={dbState}
          todayIso={todayIso}
          focusSearchSignal={focusDeadlineSearchSignal}
          onJumpToEvent={handleJumpToDeadlineEvent}
          onMarkCompletedToday={handleMarkDeadlineEventCompletedToday}
          onUpdateHolidays={handleUpdateDeadlineHolidays}
        />
      ) : isEmployeesModuleTab && employeesTab && employeesViewMode === 'cards' ? (
        <EmployeesView
          employeesTab={employeesTab}
          obligations={employeeObligations}
          todayIso={todayIso}
          onOpenCard={(rowId) => setEmployeeCardRowId(rowId)}
          onAddEmployee={handleAddEmployee}
          onGeneratePackage={(rowId) => void handleGenerateEmployeePackage(rowId)}
          onEnsureAllPackages={handleEnsureAllEmployeePackages}
          employeeEvents={employeeEvents}
          onOpenGrid={() => setEmployeesViewMode('grid')}
        />
      ) : (
        <>
          {isEmployeesModuleTab && employeesViewMode === 'grid' && (
            <div className="flex items-center justify-between gap-3 px-4 py-1.5 text-[11px] text-slate-600 dark:text-slate-300 bg-white/50 dark:bg-slate-900/50 border-b border-white/60 dark:border-slate-700/60 backdrop-blur-xl shrink-0">
              <span>
                Модуль «Сотрудники» · режим таблицы: доступны все столбцы, связи и массовые действия
              </span>
              <button
                type="button"
                onClick={() => setEmployeesViewMode('cards')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300/80 dark:border-slate-700 px-2 py-1 font-medium text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800"
              >
                <Users className="w-3.5 h-3.5" />
                Карточки и пакеты
              </button>
            </div>
          )}
          {currentTab && (
          <DataGrid
            currentTab={currentTab}
            allTabs={dbState.tabs}
            sharedNormativeCount={dbState.normativeDocs.length}
            tabTemplatesCount={
              dbState.templates.filter((tpl) => !tpl.isArchived && tpl.tabId === currentTab.id).length
            }
            selectedRowIds={selectedRowIds}
            onSelectedRowIdsChange={setSelectedRowIds}
            focusSearchSignal={focusSearchSignal}
            deleteSelectedSignal={deleteSelectedSignal}
            rowDensity={dbState.settings.rowDensity || 'compact'}
            onChangeRowDensity={(rowDensity) =>
              updateDbState((p) => ({
                ...p,
                settings: { ...p.settings, rowDensity }
              }))
            }
            pageSize={dbState.settings.pageSize || 100}
            onChangePageSize={(pageSize) =>
              updateDbState((p) => ({
                ...p,
                settings: { ...p.settings, pageSize }
              }))
            }
            onAddRow={handleAddRow}
            onInsertBulkRows={handleInsertBulkRows}
            onUpdateCell={handleUpdateCell}
            onUpdateRowMulti={handleUpdateRowMulti}
            onDeleteRows={handleDeleteRows}
            onOpenExcelImport={() => setIsExcelImportOpen(true)}
            onExportExcel={() =>
              excelService.exportTabToXlsx(currentTab, dbState.tabs, undefined, {
                holidays: dbState.settings.deadlineSettings?.holidays
              })
            }
            onOpenColumnEditor={() => setIsColumnEditorOpen(true)}
            onOpenNormativeDocs={() => setIsNormativeDocsOpen(true)}
            onOpenTemplates={(ids) => {
              setTemplateSelectedRowIds(ids);
              setTemplatesModalScope('tab');
              setIsTemplatesModalOpen(true);
            }}
            onOpenLLMStudio={(rowId) => {
              setLlmTargetRowId(rowId);
              setLlmInitialSubTab('generate');
              setIsLLMStudioOpen(true);
            }}
            onAttemptEditRelation={handleAttemptEditRelation}
            onAddColumn={(newCol) => handleAddColumnToTab(currentTab.id, newCol)}
            onUpdateColumn={(colId, patch) => handleUpdateColumn(currentTab.id, colId, patch)}
            onReorderColumns={(fromIndex, toIndex) =>
              handleReorderColumns(currentTab.id, fromIndex, toIndex)
            }
            tags={dbState.tags}
            templates={dbState.templates}
            highlightedRowId={highlightedRowId}
            holidays={dbState.settings.deadlineSettings?.holidays}
          />
          )}
        </>
      )}

      {/* 5. Desktop Status Bar */}
      {(isAnySystemTab || currentTab) && (
        <StatusBar
          currentTab={isAnySystemTab ? undefined : currentTab}
          systemTabSummary={
            isSystemDashboardTab
              ? {
                  label: 'Главная',
                  totalEvents: totalRowsCount,
                  attentionCount: deadlineSummary.actionable,
                  metricLabel: 'Записей'
                }
              : isSystemDeadlineTab
                ? {
                    label: 'Контроль сроков',
                    totalEvents: deadlineSummary.total,
                    attentionCount: deadlineSummary.actionable
                  }
                : null
          }
          entityName={activeEntity.profile.shortName || activeEntity.profile.fullName}
          storageMode={storageMode}
          usbDisconnected={usbDisconnected}
          databaseDirectory={dbState.settings.databaseDirectory}
          workspaceFolderName={workspaceFolderName}
          onOpenWorkspaceModal={() => setIsWorkspaceModalOpen(true)}
          llmConfig={dbState.llmConfig}
          onOpenLLMStudio={() => {
            setLlmInitialSubTab('settings');
            setIsLLMStudioOpen(true);
          }}
          onOpenPortableModal={() => setIsWindowsPortableOpen(true)}
        />
      )}
        </div>
      </div>

      {/* ===================== MODALS ===================== */}

      <MasterJumpDialog
        isOpen={masterJumpInfo.isOpen}
        onClose={() => setMasterJumpInfo((prev) => ({ ...prev, isOpen: false }))}
        onConfirmJump={handleConfirmJumpToMaster}
        masterTab={masterJumpInfo.masterTab}
        columnName={masterJumpInfo.columnName}
        currentValue={masterJumpInfo.currentValue}
        attemptCount={masterJumpInfo.attemptCount}
      />

      <ExcelImportModal
        isOpen={isExcelImportOpen}
        onClose={() => setIsExcelImportOpen(false)}
        currentTab={currentTab}
        allTabs={dbState.tabs}
        onCommitImportNewTab={handleCommitImportNewTab}
        onCommitImportExistingTab={handleCommitImportExistingTab}
        onCommitOneCZupImport={handleCommitOneCZupImport}
      />

      <RelationsSchemaModal
        isOpen={isRelationsSchemaOpen}
        onClose={() => setIsRelationsSchemaOpen(false)}
        tabs={dbState.tabs}
        tags={dbState.tags}
        initialAuditOpen={isRelationsAuditMode}
        onSelectTab={(tabId, rowId) => {
          setActiveTabId(tabId);
          if (rowId) {
            highlightRowTemporarily(rowId);
          }
        }}
        onRepairReferences={() => {
          updateDbState((p) => {
            const repaired = integrityService.repairBrokenReferences(p.tabs, p.tags);
            return { ...p, tabs: repaired.tabs, tags: repaired.tags };
          });
          showToast('Разорванные связи переведены в текст, битые теги очищены.', 'success');
        }}
      />

      <TagsModal
        isOpen={isTagsModalOpen}
        onClose={() => setIsTagsModalOpen(false)}
        tags={dbState.tags}
        tabs={dbState.tabs}
        templates={dbState.templates}
        onSaveTags={(newTags) => updateDbState((p) => ({ ...p, tags: newTags }))}
      />

      <TemplatesModal
        isOpen={isTemplatesModalOpen}
        onClose={() => setIsTemplatesModalOpen(false)}
        initialScope={templatesModalScope}
        templates={dbState.templates}
        currentTab={currentTab}
        allTabs={dbState.tabs}
        tags={dbState.tags}
        entityProfile={activeEntity.profile}
        selectedRowIds={templateSelectedRowIds}
        onOpenTagsModal={() => {
          setIsTemplatesModalOpen(false);
          setIsTagsModalOpen(true);
        }}
        onSaveTemplates={(newTemplates) => updateDbState((p) => ({ ...p, templates: newTemplates }))}
        onRecordGeneratedDoc={handleRecordGeneratedDoc}
      />

      <GeneratedDocsModal
        isOpen={isGeneratedDocsOpen}
        onClose={() => setIsGeneratedDocsOpen(false)}
        generatedDocs={dbState.generatedDocs}
        entityProfile={activeEntity.profile}
        onArchiveDoc={handleArchiveDoc}
        onRestoreDoc={handleRestoreDoc}
        onDeleteDoc={handleDeleteDoc}
        onOpenTemplates={() => {
          setTemplateSelectedRowIds(undefined);
          setTemplatesModalScope('all');
          setIsTemplatesModalOpen(true);
        }}
      />

      <NormativeDocsModal
        isOpen={isNormativeDocsOpen}
        onClose={() => setIsNormativeDocsOpen(false)}
        currentTab={currentTab}
        normativeDocs={dbState.normativeDocs}
        onUpdateNormativeDocs={(newDocs) =>
          updateDbState((p) => ({ ...p, normativeDocs: newDocs }))
        }
      />

      <LLMStudioModal
        isOpen={isLLMStudioOpen}
        initialSubTab={llmInitialSubTab}
        onClose={() => setIsLLMStudioOpen(false)}
        currentTab={currentTab}
        allTabs={dbState.tabs}
        tags={dbState.tags}
        entityProfile={activeEntity.profile}
        sharedNormativeDocs={dbState.normativeDocs}
        llmConfig={dbState.llmConfig}
        llmLogs={dbState.llmLogs}
        selectedRowId={llmTargetRowId}
        onSaveLLMConfig={(newConfig) => updateDbState((p) => ({ ...p, llmConfig: newConfig }))}
        onAddLLMLog={(newLog) => updateDbState((p) => ({ ...p, llmLogs: [newLog, ...p.llmLogs] }))}
        onRecordGeneratedDoc={handleRecordGeneratedDoc}
      />

      <ModulesModal
        isOpen={isModulesOpen}
        onClose={() => setIsModulesOpen(false)}
        installed={moduleService.getInstalledModules(dbState)}
        rowCounts={Object.fromEntries(
          MODULE_DEFINITIONS.map((module) => [module.id, moduleService.countModuleRows(dbState, module)])
        )}
        onToggle={handleToggleModule}
      />

      <EmployeeCardModal
        isOpen={Boolean(employeeCardRowId)}
        onClose={() => setEmployeeCardRowId(null)}
        employeeRow={
          employeeCardRowId
            ? employeesTab?.rows.find((row) => row.id === employeeCardRowId) || null
            : null
        }
        employeesTab={employeesTab || ({ id: '', name: '', columns: [], rows: [], attachedDocs: [] } as any)}
        allTabs={dbState.tabs}
        obligations={
          employeeCardRowId
            ? employeeObligations.filter((item) => item.employeeRowId === employeeCardRowId)
            : []
        }
        todayIso={todayIso}
        isWorking={obligationsWorking}
        onEnsurePackage={ensureEmployeePackage}
        onGenerateDocument={handleGenerateObligationDocument}
        onGeneratePackage={handleGenerateEmployeePackage}
        onDownloadPackageZip={handleDownloadEmployeePackageZip}
        onCompleteObligation={handleCompleteObligation}
        onReopenObligation={handleReopenObligation}
        onUpdateEmployee={handleUpdateEmployee}
        employeeEvents={employeeEvents}
        onRegisterEvent={handleRegisterEmployeeEvent}
      />

      <WorkspaceFolderModal
        isOpen={isWorkspaceModalOpen}
        onClose={() => setIsWorkspaceModalOpen(false)}
        status={workspaceStatus}
        folderName={workspaceFolderName}
        onConnect={handleConnectWorkspace}
        onRequestAccess={handleRequestWorkspaceAccess}
        onDisconnect={handleDisconnectWorkspace}
      />

      <WindowsPortableModal
        isOpen={isWindowsPortableOpen}
        onClose={() => setIsWindowsPortableOpen(false)}
        databaseState={dbState}
        onUpdateSettings={(newSettings) => updateDbState((p) => ({ ...p, settings: { ...p.settings, ...newSettings } }))}
      />

      <ColumnEditorModal
        isOpen={isColumnEditorOpen}
        onClose={() => setIsColumnEditorOpen(false)}
        currentTab={currentTab}
        allTabs={dbState.tabs}
        tags={dbState.tags}
        holidays={dbState.settings.deadlineSettings?.holidays}
        onUpdateColumns={async (tabId, newCols, updatedRows, options) => {
          const snapshotBeforeUpdate = latestDbRef.current;
          const nextState = applyDatabaseTransition(snapshotBeforeUpdate, (p) => {
            const withDefaults = p.tabs.map((t) => {
              if (t.id !== tabId) return t;
              const baseRows = updatedRows ?? t.rows;
              const normalizedRows = baseRows.map((r) => {
                const rowCopy = { ...r };
                newCols.forEach((col) => {
                  if (rowCopy[col.id] === undefined) {
                    rowCopy[col.id] =
                      col.type === 'boolean'
                        ? false
                        : col.type === 'number'
                          ? 0
                          : col.type === 'deadline_control'
                            ? {}
                            : '';
                  }
                });
                return rowCopy;
              });
              return { ...t, columns: newCols, rows: normalizedRows };
            });

            const cleanedTabs = integrityService.cleanReferencesAfterColumnsUpdate(
              withDefaults,
              tabId,
              newCols
            );
            const cleanedTags = integrityService.pruneOrphanedTags(p.tags, cleanedTabs);
            const targetTab = p.tabs.find((t) => t.id === tabId);

            return {
              ...p,
              tabs: cleanedTabs,
              tags: cleanedTags,
              auditLog: appendAuditLogEntries(p.auditLog, [
                createAuditLogEntry({
                  action: 'structure',
                  tabId,
                  tabName: targetTab?.name,
                  summary: `Обновлена структура столбцов вкладки «${targetTab?.name || tabId}» (столбцов: ${newCols.length})`
                })
              ])
            };
          });

          const txRes = await executeColumnsUpdateTransaction({
            currentState: snapshotBeforeUpdate,
            nextState,
            hasNonEmptyRowConversions: options?.hasNonEmptyRowConversions,
            createBackup: (state) => storageService.createPreConversionBackup(state),
            persistNextState: (target) => persistState(target, false, { deferUnsavedFlag: true })
          });

          if (!txRes.ok) {
            const errMsg =
              txRes.error ||
              'Не удалось сохранить изменения столбцов. Исходная база данных не изменена.';
            showThrottledErrorToast(errMsg);
            return { ok: false, error: errMsg };
          }

          if (txRes.committedState && txRes.committedState !== snapshotBeforeUpdate) {
            latestDbRef.current = txRes.committedState;
            setDbState(txRes.committedState);
            hasUnsavedChangesRef.current = false;
            setHasUnsavedChanges(false);
          }

          if (options?.hasTypeConversions) {
            const backupNote = txRes.backupFileName
              ? ` (резервная копия: ${txRes.backupFileName})`
              : '';
            showToast(`Структура и тип столбцов обновлены${backupNote}`, 'success');
          }

          return { ok: true, backupFileName: txRes.backupFileName };
        }}
      />

      <BackupModal
        isOpen={isBackupOpen}
        onClose={() => setIsBackupOpen(false)}
        databaseState={dbState}
        onRestoreDatabase={async (nextState) => {
          // Flush pending queued saves first: otherwise a task queued before the restore
          // can land after it and silently revert the restored database.
          await saveQueueRef.current;
          const stateWithRestoreAudit: DatabaseState = {
            ...nextState,
            auditLog: appendAuditLogEntries(nextState.auditLog, [
              createAuditLogEntry({
                action: 'restore',
                summary: 'База данных восстановлена из резервной копии'
              })
            ])
          };
          const res = await storageService.restoreDatabaseSafely(
            latestDbRef.current,
            stateWithRestoreAudit
          );
          if (res.ok) {
            shownToastKeysRef.current.clear();
            setDbState(res.state);
            latestDbRef.current = res.state;
            setActiveTabId(res.state.tabs[0]?.id || '');
            setSelectedRowIds(new Set());
            clearRowHighlight();
            hasUnsavedChangesRef.current = false;
            setHasUnsavedChanges(false);
            initialLoadFailedRef.current = false;
            setInitialLoadFailed(false);
            setConflictServerRevision(null);
            setSaveErrorKind(null);
            setUsbDisconnected(false);
            setSaveStatus('saved');
            setSaveErrorMessage(null);
            const backupNote = res.backupFileName ? ` (бэкап: ${res.backupFileName})` : '';
            showToast(`База данных восстановлена${backupNote}`, 'success');
          } else {
            showToast(
              res.error || 'Не удалось восстановить базу данных. Исходная база сохранена.',
              'error'
            );
          }
          return res;
        }}
        onResetDatabase={async () => {
          // Same reasoning as restore: a queued save must not overwrite the reset database.
          await saveQueueRef.current;
          const { state, saveResult, backupFileName } = await storageService.resetDatabaseAsync(
            latestDbRef.current
          );
          if (saveResult.ok) {
            shownToastKeysRef.current.clear();
            setDbState(state);
            latestDbRef.current = state;
            if (state.tabs[0]) setActiveTabId(state.tabs[0].id);
            setSelectedRowIds(new Set());
            clearRowHighlight();
            hasUnsavedChangesRef.current = false;
            setHasUnsavedChanges(false);
            initialLoadFailedRef.current = false;
            setInitialLoadFailed(false);
            setConflictServerRevision(null);
            setSaveErrorKind(null);
            setUsbDisconnected(false);
            setSaveStatus('saved');
            setSaveErrorMessage(null);
            const backupNote = backupFileName ? ` (бэкап: ${backupFileName})` : '';
            showToast(`База данных сброшена к исходному состоянию${backupNote}.`, 'info');
            return true;
          } else {
            showToast(saveResult.message || 'Не удалось сбросить файл базы', 'error');
            return false;
          }
        }}
      />

      <HelpModal
        isOpen={isHelpOpen}
        onClose={() => setIsHelpOpen(false)}
      />

      <AuditLogModal
        isOpen={isAuditLogOpen}
        onClose={() => setIsAuditLogOpen(false)}
        entityName={activeEntity.profile.shortName || activeEntity.profile.fullName}
        entries={dbState.auditLog || []}
        onClear={handleClearAuditLog}
      />

      <LegalEntityModal
        isOpen={entityModalState.isOpen}
        mode={entityModalState.mode}
        onClose={() => setEntityModalState((prev) => ({ ...prev, isOpen: false }))}
        entities={dbState.entities}
        targetEntity={entityModalState.targetEntity}
        onSaveEntity={handleSaveLegalEntity}
      />

      <NewTabModal
        isOpen={isNewTabModalOpen}
        onClose={() => setIsNewTabModalOpen(false)}
        existingTabs={dbState.tabs}
        onCreateTab={handleCreateTabFromModal}
      />

      <MasterDependenciesModal
        isOpen={Boolean(masterDepsTabId)}
        onClose={() => setMasterDepsTabId(null)}
        masterTab={dbState.tabs.find((t) => t.id === masterDepsTabId) || null}
        allTabs={dbState.tabs}
        onApplyDependencies={handleApplyMasterDependencies}
      />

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
            executeRowDelete(pendingMasterRowDelete.tabId, pendingMasterRowDelete.rowIds);
          }
          setPendingMasterRowDelete(null);
        }}
        onCancel={() => setPendingMasterRowDelete(null)}
      />

      {/* Force Overwrite Confirmation on Revision Conflict */}
      <ConfirmDialog
        isOpen={pendingForceOverwriteConfirm}
        danger
        title="Перезаписать файл базы на диске?"
        description={
          conflictServerRevision !== null
            ? `Файл ./data/ot_database.json на диске имеет более новую ревизию №${conflictServerRevision} (в текущем окне ревизия №${getCurrentRevision()}). Если продолжить, изменения из этого окна перезапишут дисковую версию, а предыдущая версия будет сохранена в ./data/backups.`
            : 'Файл на диске изменился. Перезаписать его текущими данными из этого окна?'
        }
        confirmLabel="Перезаписать диск"
        cancelLabel="Отмена"
        onConfirm={() => {
          const rev = conflictServerRevision ?? getCurrentRevision();
          setPendingForceOverwriteConfirm(false);
          void persistState(latestDbRef.current, true, {
            expectedRevision: rev > 0 ? rev : undefined
          });
        }}
        onCancel={() => setPendingForceOverwriteConfirm(false)}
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
        onConfirm={() => {
          if (migrationCandidate) {
            const legacyState = migrationCandidate.legacyState;
            setDbState(legacyState);
            latestDbRef.current = legacyState;
            if (legacyState.tabs[0]) {
              setActiveTabId(legacyState.tabs[0].id);
            }
            setMigrationCandidate(null);
            void persistState(legacyState, true).then((res) => {
              if (res.ok) {
                // Drop the browser copy only after the disk write is confirmed.
                storageService.clearLegacyLocalStorageMarker();
                showToast('Данные перенесены из браузера на диск', 'success');
                return;
              }
              showToast(
                'Не удалось записать перенесённые данные на диск. Копия в кэше браузера сохранена — устраните ошибку и повторите перенос.',
                'error'
              );
            });
            return;
          }
          storageService.clearLegacyLocalStorageMarker();
          setMigrationCandidate(null);
        }}
        onCancel={() => {
          storageService.clearLegacyLocalStorageMarker();
          setMigrationCandidate(null);
          showToast('Используется единая база на диске ./data/ot_database.json', 'info');
        }}
      />

      {/* Non-blocking Tab Delete Confirmation Modal with Relations, Templates & Archive/Delete Choice */}
      {pendingDeleteTabId && (() => {
        const tabToDel = dbState.tabs.find((t) => t.id === pendingDeleteTabId);
        if (!tabToDel) return null;
        const impact = integrityService.getTabDeleteImpact(
          pendingDeleteTabId,
          dbState.tabs,
          dbState.tags,
          dbState.templates,
          dbState.generatedDocs
        );
        return (
          <AppModal
            isOpen={Boolean(tabToDel)}
            onClose={() => setPendingDeleteTabId(null)}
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
            /* P1 (20261129-ot-modal-scroll, цикл 1): список потерь (связи, шаблоны, теги,
               документы) длиннее диалога — на 360×400 контент выше корня на 149 px, ни одного
               скролл-элемента, все три кнопки футера вне экрана. `bodyScroll` даёт ровно один
               слот прокрутки, отступы переехали с контента на него. */
            bodyScroll
            bodyClassName="p-5 space-y-4"
            footer={
              <>
                <AppButton variant="secondary" size="sm" onClick={() => setPendingDeleteTabId(null)}>
                  Отмена
                </AppButton>
                <AppButton
                  variant="danger"
                  size="sm"
                  onClick={() => void confirmExecuteDeleteTab('purge')}
                >
                  Нет — удалить всё
                </AppButton>
                <AppButton
                  variant="primary"
                  size="sm"
                  onClick={() => void confirmExecuteDeleteTab('archive')}
                >
                  Да — переместить в архив
                </AppButton>
              </>
            }
          >
            <div className="text-xs space-y-4">
              <div className="text-slate-600 dark:text-slate-300 leading-relaxed space-y-2 bg-slate-50 dark:bg-slate-800/40 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800">
                {impact.affectedTabs.length > 0 && (
                  <p className="text-red-700 dark:text-red-300 font-medium">
                    • Потеря связей: таблица используется как мастер для{' '}
                    <strong>{impact.affectedTabs.map((t) => `${t.tabName} (${t.affectedRowCount} зап.)`).join(', ')}</strong>.
                    Связанные столбцы станут обычным текстом.
                  </p>
                )}

                {(impact.affectedTemplatesCount ?? 0) > 0 ? (
                  <p className="text-red-700 dark:text-red-300 font-medium">
                    • Привязанные шаблоны ({impact.affectedTemplatesCount} шт.):{' '}
                    <strong>{impact.affectedTemplateNames?.join(', ')}</strong> — помимо потери связей, будут удалены или архивированы.
                  </p>
                ) : (
                  <p>
                    • Помимо возможных связей с другими вкладками, к этой таблице могут быть привязаны шаблоны и сформированные документы.
                  </p>
                )}

                {impact.affectedTagsCount > 0 && (
                  <p className="text-amber-700 dark:text-amber-300">
                    • Теги шаблонов ({impact.affectedTagsCount} шт.) этой таблицы будут очищены.
                  </p>
                )}

                {(impact.affectedDocsCount ?? 0) > 0 && (
                  <p className="text-slate-700 dark:text-slate-300">
                    • Сформированные документы по этой таблице: <strong className="font-mono tabular-nums">{impact.affectedDocsCount}</strong> шт.
                  </p>
                )}
              </div>

              <StatusBanner variant="warning" compact>
                Удалить все связанные данные или переместить в архив?
              </StatusBanner>
            </div>
          </AppModal>
        );
      })()}
    </div>
  );
}
