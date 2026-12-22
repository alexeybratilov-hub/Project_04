/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { RefreshCw, Users, Menu as MenuIcon, X } from 'lucide-react';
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
import { MODULE_DEFINITIONS } from './data/modules';
import { obligationService } from './services/obligationService';
import { applyAutomationImport, parseAutomationImportWorkbook, type AutomationImportReport } from './services/automationImportService';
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
import { RecoveryBanner } from './components/app/RecoveryBanner';
import { AppConfirmDialogs, PendingMasterRowDelete } from './components/app/AppConfirmDialogs';
import { usePersistenceEngine } from './hooks/usePersistenceEngine';
import { useGeneratedDocsActions } from './hooks/useGeneratedDocsActions';
import { useObligationActions } from './hooks/useObligationActions';
import { hasFilesInDataTransfer, useToast } from './components/ui';
import { getOpenModalCount } from './components/ui/modalStack';
import { Z_INDEX } from './components/ui/zIndex';
import { isDrawerBand, isRailBand, useLayoutBand } from './utils/layoutBand';
import {
  MasterJumpAttemptCounts,
  masterJumpAttemptKey,
  registerMasterJumpAttempt,
  resetMasterJumpAttempts
} from './utils/masterJumpAttempts';

import {
  AuditLogFieldChange,
  Column,
  DatabaseState,
  LegalEntity,
  LegalEntityProfile,
  Row,
  Tab
} from './types/database';
import {
  CloneEntityMode,
  DatabaseTransitionOptions,
  appendAuditLogEntries,
  applyDatabaseTransition,
  cloneLegalEntity,
  createAuditLogEntry,
  createIsolatedEmptyEntity,
  executeColumnsUpdateTransaction,
  formatAuditCellValue,
  storageService
} from './services/storageService';
import { createUniqueId, integrityService } from './services/integrityService';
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
import { archiveExistingDocManually, isGeneratedDocFromTab } from './services/generatedDocsService';
import { reorderArray, reorderTabColumns } from './utils/reorderUtils';
import { documentStorageService } from './services/documentStorageService';
import { portablePackageService } from './services/portablePackageService';
import { createPortableArchive } from './services/portableArchiveService';

export default function App() {
  const { showToast } = useToast();

  const [isWorkspaceModalOpen, setIsWorkspaceModalOpen] = useState<boolean>(false);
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

  const latestDbRef = useRef<DatabaseState>(dbState);
  latestDbRef.current = dbState;
  const deadlineSettingsQueueRef = useRef<Promise<void>>(Promise.resolve());
  const highlightTimerRef = useRef<number | null>(null);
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
  const [employeesViewMode, setEmployeesViewMode] = useState<'cards' | 'grid'>('cards');
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isAuditLogOpen, setIsAuditLogOpen] = useState(false);
  const [isNewTabModalOpen, setIsNewTabModalOpen] = useState(false);
  const [masterDepsTabId, setMasterDepsTabId] = useState<string | null>(null);
  const [pendingDeleteTabId, setPendingDeleteTabId] = useState<string | null>(null);
  const [pendingMasterRowDelete, setPendingMasterRowDelete] =
    useState<PendingMasterRowDelete | null>(null);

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

  const {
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
  } = usePersistenceEngine({
    latestDbRef,
    setDbState,
    setActiveTabId,
    setSelectedRowIds,
    clearRowHighlight,
    shownToastKeysRef,
    showToast,
    showThrottledErrorToast
  });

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

  const handleCommitAutomationImport = async (file: File) => {
    let importedReport: AutomationImportReport | undefined;
    try {
      const plan = parseAutomationImportWorkbook(await file.arrayBuffer());
      updateDbState((prev) => {
        const res = applyAutomationImport(prev, plan);
        importedReport = res.report;
        return res.state;
      });
    } catch (err: any) {
      showToast(err?.message || 'Не удалось импортировать книгу АВТОМАТИЗАЦИЯ', 'error');
      throw err;
    }
    if (importedReport) {
      const r = importedReport;
      showToast(
        `АВТОМАТИЗАЦИЯ: должности +${r.createdPositions} / обновлено ${r.updatedPositions}, сотрудники +${r.createdEmployees} / обновлено ${r.updatedEmployees}. Дублей в источнике: ${r.warnings.filter((w) => w.code === 'duplicate').length}.`,
        'success'
      );
      if (r.warnings.length > 0) {
        showToast(`Импорт завершён с предупреждениями: ${r.warnings.length}. Подробности — в консоли браузера.`, 'info');
        console.info('[АВТОМАТИЗАЦИЯ import]', r.warnings);
      }
      setIsExcelImportOpen(false);
    }
  };

  const handleQuickPortableArchive = async () => {
    try {
      const result = await createPortableArchive(latestDbRef.current);
      portablePackageService.triggerBlobDownload(result.blob, result.fileName);
      const manifest = result.manifest;
      let text =
        `Архив «${result.fileName}» собран: организаций — ${manifest.counts.entities}, ` +
        `строк — ${manifest.counts.rows}, документов — ${manifest.includedDocuments.length}.`;
      if (manifest.clientIncluded) {
        text += ` Клиент включён: ${manifest.clientFileName || 'ОТ-База.exe'} (распакуйте ZIP и запустите EXE).`;
      } else {
        text += ' ВНИМАНИЕ: архив без клиентского EXE (браузерный режим) — только для импорта.';
      }
      if (manifest.missingDocuments.length > 0) {
        text += ` Недоступно документов: ${manifest.missingDocuments.length} (см. manifest.json).`;
      }
      showToast(text, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Не удалось собрать архив для переноса', 'error');
    }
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

  const {
    handleRecordGeneratedDoc,
    handleArchiveDoc,
    handleRestoreDoc,
    handleDeleteDoc
  } = useGeneratedDocsActions({
    latestDbRef,
    saveQueueRef,
    updateDbState,
    showToast
  });

  const {
    obligationsWorking,
    handleToggleModule,
    ensureEmployeePackage,
    handleUpdateEmployee,
    handleEnsureAllEmployeePackages,
    handleAddEmployee,
    handleRegisterEmployeeEvent,
    handleCompleteObligation,
    handleReopenObligation,
    handleGenerateObligationDocument,
    handleGenerateEmployeePackage,
    handleDownloadEmployeePackageZip
  } = useObligationActions({
    dbState,
    activeEntity,
    todayIso,
    latestDbRef,
    updateDbState,
    setEmployeeCardRowId,
    handleRecordGeneratedDoc,
    showToast
  });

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

      <RecoveryBanner
        saveStatus={saveStatus}
        saveErrorKind={saveErrorKind}
        saveErrorMessage={saveErrorMessage}
        hasUnsavedChanges={hasUnsavedChanges}
        initialLoadFailed={initialLoadFailed}
        storageMode={storageMode}
        conflictServerRevision={conflictServerRevision}
        onReloadFromDisk={() => void handleReloadFromDisk()}
        onRequestForceOverwrite={() => setPendingForceOverwriteConfirm(true)}
        onRetrySave={() => void handleRetrySave()}
        onExportBackupJson={() => storageService.exportDatabaseToFile(latestDbRef.current)}
      />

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
          onQuickArchive={handleQuickPortableArchive}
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
        onCommitAutomationImport={handleCommitAutomationImport}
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

      <AppConfirmDialogs
        dbState={dbState}
        storageMode={storageMode}
        conflictServerRevision={conflictServerRevision}
        pendingMasterRowDelete={pendingMasterRowDelete}
        onConfirmMasterRowDelete={(pending) => executeRowDelete(pending.tabId, pending.rowIds)}
        onCancelMasterRowDelete={() => setPendingMasterRowDelete(null)}
        pendingForceOverwriteConfirm={pendingForceOverwriteConfirm}
        onConfirmForceOverwrite={(expectedRevision) => {
          setPendingForceOverwriteConfirm(false);
          void persistState(latestDbRef.current, true, { expectedRevision });
        }}
        onCancelForceOverwrite={() => setPendingForceOverwriteConfirm(false)}
        migrationCandidate={migrationCandidate}
        onConfirmMigration={() => {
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
        onCancelMigration={() => {
          storageService.clearLegacyLocalStorageMarker();
          setMigrationCandidate(null);
          showToast('Используется единая база на диске ./data/ot_database.json', 'info');
        }}
        pendingDeleteTabId={pendingDeleteTabId}
        onCancelDeleteTab={() => setPendingDeleteTabId(null)}
        onExecuteDeleteTab={(mode) => void confirmExecuteDeleteTab(mode)}
      />
    </div>
  );
}
