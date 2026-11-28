import React, { useState, useRef, useEffect } from 'react';
import {
  FileText, Download, Upload, Plus, Trash2,
  Search, Link as LinkIcon, Database,
  Settings, HelpCircle, HardDrive, Cpu,
  FileSpreadsheet, ShieldAlert, BookOpen, Layers,
  FolderOpen, AlertCircle, CheckCircle2, AlertTriangle,
  Bell, BellOff, ArrowUpRight, EyeOff, Clock, X, History,
  ChevronDown, Menu
} from 'lucide-react';
import { LLMConfig } from '../types/database';
import { getLLMProviderPreset } from '../data/llmProviders';
import { portablePackageService } from '../services/portablePackageService';
import {
  DeadlineEventItem,
  DeadlineEventsSummary,
  formatIsoToDisplay,
  PopoverDeadlineNotificationsResult
} from '../services/deadlineService';
import { getDeadlineStatusToneClasses } from './DeadlineCellPopover';
import { formatDeadlineRemainingHint } from './DeadlineControlView';
import { Z_INDEX } from './ui/zIndex';
import { useToast } from './ui/ToastProvider';
import {
  getMenuOverflowKeys,
  getVisibleMenuKeys,
  MENU_COMPACT_KEY,
  MENU_OVERFLOW_KEY,
  useLayoutBand,
  type MenuKey,
  type VisibleMenuEntry
} from '../utils/layoutBand';

interface MenuBarProps {
  onSave: () => void;
  onExportExcel: () => void;
  onFullBackup: () => void;
  onRestore: () => void;
  onOpenPortableModal: () => void;
  onOpenWorkspaceModal?: () => void;
  onOpenModules?: () => void;
  onOpenAuditLog?: () => void;
  workspaceFolderName?: string | null;
  onAddRow: () => void;
  onDeleteSelectedRows: () => void;
  selectedRowsCount?: number;
  onFocusSearch: () => void;
  onAddTab: () => void;
  onOpenColumnEditor: () => void;
  onOpenRelationsSchema: () => void;
  onAuditRelations: () => void;
  onOpenTagsModal: () => void;
  onOpenAllTemplates: () => void;
  onOpenGeneratedDocs: () => void;
  generatedDocsCount?: number;
  onOpenNormativeDocs: () => void;
  onOpenLLMStudio: () => void;
  onOpenLLMSettings: () => void;
  llmConfig: LLMConfig;
  onOpenHelp: () => void;
  deadlineSummary?: DeadlineEventsSummary;
  popoverNotifications?: PopoverDeadlineNotificationsResult;
  deadlineNotificationsEnabled?: boolean;
  onJumpToDeadlineEvent?: (event: DeadlineEventItem) => void;
  onSnoozeDeadlineNotification?: (
    notificationKey: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onToggleDeadlineNotifications?: (
    enabled: boolean
  ) => Promise<{ ok: boolean; error?: string }>;
  onOpenDeadlineControlTab?: () => void;
  initialDeadlinePopoverOpen?: boolean;
}

/** Активный слой меню-бара: группа или переполнение «Ещё»/«Меню». */
type ActiveMenu = MenuKey | typeof MENU_OVERFLOW_KEY | typeof MENU_COMPACT_KEY;

/** Подписи групп — один источник для триггеров и секций «Ещё». */
const MENU_SECTION_LABELS: Record<MenuKey, string> = {
  file: 'Файл',
  edit: 'Правка',
  tabs: 'Вкладки',
  relations: 'Связи',
  docs: 'Документы',
  llm: 'LLM-Сервер',
  help: 'Справка'
};

/** Ширина выпадающего списка группы (прежние значения, чтобы ≥1280 не менялся). */
const MENU_WIDTH_CLASSES: Record<MenuKey, string> = {
  file: 'w-64',
  edit: 'w-60',
  tabs: 'w-60',
  relations: 'w-64',
  docs: 'w-72',
  llm: 'w-72',
  help: 'w-64'
};

const EMPTY_DEADLINE_SUMMARY: DeadlineEventsSummary = {
  total: 0,
  overdue: 0,
  dueSoon: 0,
  scheduled: 0,
  completed: 0,
  missingData: 0,
  actionable: 0,
  closedOrMissing: 0
};

const EMPTY_POPOVER_NOTIFICATIONS: PopoverDeadlineNotificationsResult = {
  items: [],
  totalActiveCount: 0,
  snoozedAlertCount: 0,
  overdueAlertCount: 0,
  dueSoonAlertCount: 0
};

export const MenuBar: React.FC<MenuBarProps> = ({
  onSave,
  onExportExcel,
  onFullBackup,
  onRestore,
  onOpenPortableModal,
  onOpenWorkspaceModal,
  onOpenModules,
  onOpenAuditLog,
  workspaceFolderName,
  onAddRow,
  onDeleteSelectedRows,
  selectedRowsCount = 0,
  onFocusSearch,
  onAddTab,
  onOpenColumnEditor,
  onOpenRelationsSchema,
  onAuditRelations,
  onOpenTagsModal,
  onOpenAllTemplates,
  onOpenGeneratedDocs,
  generatedDocsCount = 0,
  onOpenNormativeDocs,
  onOpenLLMStudio,
  onOpenLLMSettings,
  llmConfig,
  onOpenHelp,
  deadlineSummary = EMPTY_DEADLINE_SUMMARY,
  popoverNotifications = EMPTY_POPOVER_NOTIFICATIONS,
  deadlineNotificationsEnabled = true,
  onJumpToDeadlineEvent,
  onSnoozeDeadlineNotification,
  onToggleDeadlineNotifications,
  onOpenDeadlineControlTab,
  initialDeadlinePopoverOpen = false
}) => {
  const { showToast } = useToast();
  const [activeMenu, setActiveMenu] = useState<ActiveMenu | null>(null);
  const [windowsAssets, setWindowsAssets] = useState<{ exe: boolean; zip: boolean }>({
    exe: true,
    zip: true
  });

  // The Windows binaries are built separately (MinGW-w64) and may be absent in a
  // web-only distribution — hide the actions instead of showing dead menu items.
  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      portablePackageService.isAssetAvailable('/download/OT-Baza.exe'),
      portablePackageService.isAssetAvailable('/download/OT-Baza-Windows.zip')
    ]).then(([exe, zip]) => {
      if (!cancelled) setWindowsAssets({ exe, zip });
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const [isDeadlinePopoverOpen, setIsDeadlinePopoverOpen] = useState<boolean>(
    initialDeadlinePopoverOpen
  );
  const [pendingSnoozeKey, setPendingSnoozeKey] = useState<string | null>(null);
  const [isTogglingNotifications, setIsTogglingNotifications] = useState<boolean>(false);
  const [popoverActionError, setPopoverActionError] = useState<string | null>(null);
  const [rovingIndex, setRovingIndex] = useState<number>(0);
  const barRef = useRef<HTMLDivElement>(null);
  const triggerRefs = useRef<Partial<Record<ActiveMenu, HTMLButtonElement | null>>>({});
  const deadlineTriggerRef = useRef<HTMLButtonElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const pendingItemFocusRef = useRef<'first' | 'last' | null>(null);
  const activeMenuRef = useRef<ActiveMenu | null>(activeMenu);
  activeMenuRef.current = activeMenu;
  const isDeadlinePopoverOpenRef = useRef<boolean>(isDeadlinePopoverOpen);
  isDeadlinePopoverOpenRef.current = isDeadlinePopoverOpen;
  const llmPreset = getLLMProviderPreset(llmConfig?.providerId);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setActiveMenu(null);
        setIsDeadlinePopoverOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isDeadlinePopoverOpenRef.current) {
        e.preventDefault();
        setIsDeadlinePopoverOpen(false);
        if (barRef.current?.contains(document.activeElement)) {
          deadlineTriggerRef.current?.focus();
        }
        return;
      }
      if (e.key === 'Escape' && activeMenuRef.current) {
        const current = activeMenuRef.current;
        setActiveMenu(null);
        if (barRef.current?.contains(document.activeElement)) {
          triggerRefs.current[current]?.focus();
        }
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, []);

  useEffect(() => {
    if (!activeMenu || !pendingItemFocusRef.current) return;
    const target = pendingItemFocusRef.current;
    pendingItemFocusRef.current = null;
    const rafId = requestAnimationFrame(() => {
      const items = dropdownRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]:not(:disabled)'
      );
      if (!items || items.length === 0) return;
      if (target === 'last') {
        items[items.length - 1].focus();
      } else {
        items[0].focus();
      }
    });
    return () => cancelAnimationFrame(rafId);
  }, [activeMenu]);

  useEffect(() => {
    if (activeMenu) {
      setIsDeadlinePopoverOpen(false);
    }
  }, [activeMenu]);

  const closeMenu = (restoreFocus = false) => {
    const current = activeMenuRef.current;
    setActiveMenu(null);
    if (restoreFocus && current) {
      triggerRefs.current[current]?.focus();
    }
  };

  const closeDeadlinePopover = (restoreFocus = false) => {
    setIsDeadlinePopoverOpen(false);
    setPopoverActionError(null);
    if (restoreFocus) {
      deadlineTriggerRef.current?.focus();
    }
  };

  const handleSnoozeClick = async (notificationKey: string) => {
    if (!onSnoozeDeadlineNotification || pendingSnoozeKey) return;
    setPopoverActionError(null);
    setPendingSnoozeKey(notificationKey);
    try {
      const res = await onSnoozeDeadlineNotification(notificationKey);
      if (!res.ok) {
        setPopoverActionError(
          res.error || 'Не удалось скрыть уведомление. Проверьте сохранение и повторите попытку.'
        );
      }
    } finally {
      setPendingSnoozeKey(null);
    }
  };

  const handleToggleNotificationsClick = async () => {
    if (!onToggleDeadlineNotifications || isTogglingNotifications) return;
    setPopoverActionError(null);
    setIsTogglingNotifications(true);
    try {
      const res = await onToggleDeadlineNotifications(!deadlineNotificationsEnabled);
      if (!res.ok) {
        setPopoverActionError(
          res.error || 'Не удалось сохранить настройку уведомлений. Повторите попытку.'
        );
      }
    } finally {
      setIsTogglingNotifications(false);
    }
  };

  const band = useLayoutBand();
  const visibleEntries = getVisibleMenuKeys(band);
  const overflowKeys = getMenuOverflowKeys(band);
  const visibleSignature = visibleEntries.join(',');
  // После смены полосы список пунктов меняется: индекс не должен выйти за его границы,
  // иначе в menubar не остаётся ни одного tab-стопа.
  const rovingTarget =
    visibleEntries.length === 0 ? 0 : Math.min(Math.max(rovingIndex, 0), visibleEntries.length - 1);

  useEffect(() => {
    setRovingIndex((prev) => (prev < visibleEntries.length ? prev : 0));
    // Открытый список скрытой группы закрывается, чтобы не осталось «висящего» слоя.
    setActiveMenu((prev) => (prev && !visibleEntries.includes(prev) ? null : prev));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- сигнатура = содержимое списка
  }, [visibleSignature]);

  const entryIndex = (entry: VisibleMenuEntry) => visibleEntries.indexOf(entry);

  const isOverflowEntry = (
    entry: VisibleMenuEntry
  ): entry is typeof MENU_OVERFLOW_KEY | typeof MENU_COMPACT_KEY =>
    entry === MENU_OVERFLOW_KEY || entry === MENU_COMPACT_KEY;

  /* Содержимое выпадающих списков. Тела меню описаны один раз: их переиспользуют
   * отдельный триггер (на широких полосах) и секции «Ещё»/«Меню» (SPEC §10 п.4). */
  const renderMenuItems = (key: MenuKey) => {
    switch (key) {
      case 'file':
        return (
          <>
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => { onSave(); closeMenu(); }}
              className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 focus:bg-blue-50 dark:focus:bg-blue-950/40 text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 focus:text-blue-600 dark:focus:text-blue-400 focus:outline-hidden"
            >
              <span className="flex items-center gap-2">
                <Database className="w-3.5 h-3.5" />
                <span>Сохранить базу</span>
              </span>
              <kbd className="text-[11px] text-slate-400 font-mono">Ctrl+S</kbd>
            </button>

            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => { onExportExcel(); closeMenu(); }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 focus:bg-blue-50 dark:focus:bg-blue-950/40 text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 focus:text-blue-600 dark:focus:text-blue-400 focus:outline-hidden"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span>Экспорт вкладки в Excel (.xlsx)</span>
            </button>

            <div role="separator" className="h-px bg-slate-100 dark:bg-slate-800 my-1" />

            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => { onFullBackup(); closeMenu(); }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 focus:bg-blue-50 dark:focus:bg-blue-950/40 text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 focus:text-blue-600 dark:focus:text-blue-400 focus:outline-hidden"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Резервная копия всей базы...</span>
            </button>

            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => { onRestore(); closeMenu(); }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 focus:bg-blue-50 dark:focus:bg-blue-950/40 text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 focus:text-blue-600 dark:focus:text-blue-400 focus:outline-hidden"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Восстановить из копии...</span>
            </button>

            {onOpenAuditLog && (
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                onClick={() => { onOpenAuditLog(); closeMenu(); }}
                className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 focus:bg-blue-50 dark:focus:bg-blue-950/40 text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 focus:text-blue-600 dark:focus:text-blue-400 focus:outline-hidden"
              >
                <History className="w-3.5 h-3.5 text-blue-600" />
                <span>Журнал изменений (Аудит)...</span>
              </button>
            )}

            <div role="separator" className="h-px bg-slate-100 dark:bg-slate-800 my-1" />

            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => { onOpenWorkspaceModal?.(); closeMenu(); }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 focus:bg-blue-50 dark:focus:bg-blue-950/40 text-slate-700 dark:text-slate-300 font-medium focus:outline-hidden"
            >
              <FolderOpen className="w-3.5 h-3.5 text-amber-600" />
              <span>
                {workspaceFolderName
                  ? `Рабочая папка: ${workspaceFolderName}`
                  : 'Рабочая папка на диске…'}
              </span>
            </button>

            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={!windowsAssets.exe}
              title={windowsAssets.exe ? undefined : 'Windows-сборка отсутствует в этой поставке'}
              onClick={() => {
                closeMenu();
                portablePackageService
                  .downloadExe()
                  .then(() => showToast('OT-Baza.exe проверен и сохранён', 'success'))
                  .catch((err: any) => showToast(err?.message || 'Ошибка скачивания OT-Baza.exe', 'error'));
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 focus:bg-blue-50 dark:focus:bg-blue-950/40 text-blue-600 dark:text-blue-400 font-semibold focus:outline-hidden disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-transparent"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Скачать OT-Baza.exe (.exe файл)</span>
            </button>

            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={!windowsAssets.zip}
              title={windowsAssets.zip ? undefined : 'Windows-сборка отсутствует в этой поставке'}
              onClick={() => {
                closeMenu();
                portablePackageService
                  .downloadZip()
                  .then(() => showToast('OT-Baza-Windows.zip проверен и сохранён', 'success'))
                  .catch((err: any) => showToast(err?.message || 'Ошибка скачивания OT-Baza-Windows.zip', 'error'));
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 focus:bg-blue-50 dark:focus:bg-blue-950/40 text-slate-700 dark:text-slate-300 font-medium focus:outline-hidden disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-transparent"
            >
              <Download className="w-3.5 h-3.5 text-emerald-600" />
              <span>Скачать OT-Baza-Windows.zip (Архив)</span>
            </button>

            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => { onOpenPortableModal(); closeMenu(); }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 focus:bg-emerald-50 dark:focus:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 font-medium focus:outline-hidden"
            >
              <HardDrive className="w-3.5 h-3.5" />
              <span>Параметры папки и Portable...</span>
            </button>
          </>
        );

      case 'edit':
        return (
          <>
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => { onAddRow(); closeMenu(); }}
              className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 focus:bg-blue-50 dark:focus:bg-blue-950/40 text-slate-700 dark:text-slate-300 focus:outline-hidden"
            >
              <span className="flex items-center gap-2">
                <Plus className="w-3.5 h-3.5" />
                <span>Добавить строку</span>
              </span>
              <kbd className="text-[11px] text-slate-400 font-mono">Ctrl+N</kbd>
            </button>

            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={selectedRowsCount === 0}
              onClick={() => { onDeleteSelectedRows(); closeMenu(); }}
              className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-red-50 dark:hover:bg-red-950/40 focus:bg-red-50 dark:focus:bg-red-950/40 text-red-600 dark:text-red-400 disabled:opacity-40 disabled:pointer-events-none focus:outline-hidden"
            >
              <span className="flex items-center gap-2">
                <Trash2 className="w-3.5 h-3.5" />
                <span>Удалить выбранные строки</span>
              </span>
              {selectedRowsCount > 0 && (
                <span className="text-[11px] font-mono tabular-nums font-semibold">
                  ({selectedRowsCount})
                </span>
              )}
            </button>

            <div role="separator" className="h-px bg-slate-100 dark:bg-slate-800 my-1" />

            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => { onFocusSearch(); closeMenu(); }}
              className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 focus:bg-blue-50 dark:focus:bg-blue-950/40 text-slate-700 dark:text-slate-300 focus:outline-hidden"
            >
              <span className="flex items-center gap-2">
                <Search className="w-3.5 h-3.5" />
                <span>Поиск по таблице</span>
              </span>
              <kbd className="text-[11px] text-slate-400 font-mono">Ctrl+F</kbd>
            </button>
          </>
        );

      case 'tabs':
        return (
          <>
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => { onAddTab(); closeMenu(); }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 focus:bg-blue-50 dark:focus:bg-blue-950/40 text-slate-700 dark:text-slate-300 focus:outline-hidden"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Создать новую вкладку (до 20)</span>
            </button>

            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => { onOpenModules?.(); closeMenu(); }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 focus:bg-blue-50 dark:focus:bg-blue-950/40 text-slate-700 dark:text-slate-300 focus:outline-hidden"
            >
              <Layers className="w-3.5 h-3.5 text-indigo-600" />
              <span>Модули этапов…</span>
            </button>

            <div role="separator" className="h-px bg-slate-100 dark:bg-slate-800 my-1" />

            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => { onOpenColumnEditor(); closeMenu(); }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 focus:bg-blue-50 dark:focus:bg-blue-950/40 text-slate-700 dark:text-slate-300 focus:outline-hidden"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Настройка столбцов вкладки...</span>
            </button>
          </>
        );

      case 'relations':
        return (
          <>
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => { onOpenRelationsSchema(); closeMenu(); }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 focus:bg-blue-50 dark:focus:bg-blue-950/40 text-slate-700 dark:text-slate-300 font-medium focus:outline-hidden"
            >
              <LinkIcon className="w-3.5 h-3.5 text-blue-600" />
              <span>Схема связей (Мастер → Зависимые)</span>
            </button>

            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => { onAuditRelations(); closeMenu(); }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 focus:bg-blue-50 dark:focus:bg-blue-950/40 text-slate-700 dark:text-slate-300 focus:outline-hidden"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
              <span>Проверить целостность связей</span>
            </button>
          </>
        );

      case 'docs':
        return (
          <>
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => { onOpenAllTemplates(); closeMenu(); }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 focus:bg-blue-50 dark:focus:bg-blue-950/40 text-slate-700 dark:text-slate-300 font-medium focus:outline-hidden"
            >
              <FileText className="w-3.5 h-3.5 text-blue-600" />
              <span>Шаблоны</span>
            </button>

            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => { onOpenGeneratedDocs(); closeMenu(); }}
              className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 focus:bg-blue-50 dark:focus:bg-blue-950/40 text-slate-700 dark:text-slate-300 font-medium focus:outline-hidden"
            >
              <span className="flex items-center gap-2">
                <FolderOpen className="w-3.5 h-3.5 text-amber-600" />
                <span>Сгенерированные документы</span>
              </span>
              {generatedDocsCount > 0 && (
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  {generatedDocsCount}
                </span>
              )}
            </button>

            <div role="separator" className="h-px bg-slate-100 dark:bg-slate-800 my-1" />

            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => { onOpenTagsModal(); closeMenu(); }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 focus:bg-blue-50 dark:focus:bg-blue-950/40 text-slate-700 dark:text-slate-300 focus:outline-hidden"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Справочник тегов &#123;Имя_тега&#125;</span>
            </button>

            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => { onOpenNormativeDocs(); closeMenu(); }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 focus:bg-blue-50 dark:focus:bg-blue-950/40 text-slate-700 dark:text-slate-300 focus:outline-hidden"
            >
              <BookOpen className="w-3.5 h-3.5 text-purple-600" />
              <span>Нормативные документы (ГОСТ / Приказы)</span>
            </button>
          </>
        );

      case 'llm':
        return (
          <>
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => { onOpenLLMStudio(); closeMenu(); }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 focus:bg-blue-50 dark:focus:bg-blue-950/40 text-slate-700 dark:text-slate-300 font-medium focus:outline-hidden"
            >
              <Cpu className="w-3.5 h-3.5 text-indigo-600" />
              <span>Студия генерации документов (LLM)</span>
            </button>

            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => { onOpenLLMSettings(); closeMenu(); }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 focus:bg-blue-50 dark:focus:bg-blue-950/40 text-slate-700 dark:text-slate-300 focus:outline-hidden"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Провайдер и настройки подключения...</span>
            </button>
          </>
        );

      case 'help':
      default:
        return (
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            onClick={() => { onOpenHelp(); closeMenu(); }}
            className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 focus:bg-blue-50 dark:focus:bg-blue-950/40 text-slate-700 dark:text-slate-300 focus:outline-hidden"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span>О системе «ОТ-База»</span>
          </button>
        );
    }
  };

  const renderMenuSection = (key: MenuKey) => (
    <div role="group" aria-label={MENU_SECTION_LABELS[key]} key={key}>
      <div
        className="px-3 pt-1.5 pb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400 dark:text-slate-500"
        aria-hidden="true"
      >
        {MENU_SECTION_LABELS[key]}
      </div>
      {renderMenuItems(key)}
    </div>
  );

  const topTriggerClass = (entry: ActiveMenu) =>
    `px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-blue-500 transition-colors cursor-pointer whitespace-nowrap ${
      activeMenu === entry ? 'bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white' : ''
    }`;

  const focusTopTrigger = (index: number, openDropdown: boolean, focusItem?: 'first' | 'last') => {
    if (visibleEntries.length === 0) return;
    const normalized = (index + visibleEntries.length) % visibleEntries.length;
    const entry = visibleEntries[normalized];
    setRovingIndex(normalized);
    if (openDropdown) {
      pendingItemFocusRef.current = focusItem ?? null;
      setActiveMenu(entry);
      if (!focusItem) {
        triggerRefs.current[entry]?.focus();
      }
    } else {
      triggerRefs.current[entry]?.focus();
    }
  };

  const handleTriggerKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    entry: ActiveMenu,
    idx: number
  ) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      focusTopTrigger(idx + 1, activeMenu !== null);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      focusTopTrigger(idx - 1, activeMenu !== null);
    } else if (e.key === 'Home') {
      e.preventDefault();
      focusTopTrigger(0, activeMenu !== null);
    } else if (e.key === 'End') {
      e.preventDefault();
      focusTopTrigger(visibleEntries.length - 1, activeMenu !== null);
    } else if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      pendingItemFocusRef.current = 'first';
      setRovingIndex(idx);
      setActiveMenu(entry);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      pendingItemFocusRef.current = 'last';
      setRovingIndex(idx);
      setActiveMenu(entry);
    }
  };

  const handleDropdownKeyDown = (e: React.KeyboardEvent<HTMLDivElement>, idx: number) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeMenu(true);
      return;
    }
    if (e.key === 'Tab') {
      setActiveMenu(null);
      return;
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      focusTopTrigger(idx + 1, true, 'first');
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      focusTopTrigger(idx - 1, true, 'first');
      return;
    }

    const items = Array.from(
      dropdownRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') || []
    );
    if (items.length === 0) return;

    const currentIdx = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = currentIdx === -1 ? 0 : (currentIdx + 1) % items.length;
      items[next].focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = currentIdx <= 0 ? items.length - 1 : currentIdx - 1;
      items[prev].focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0].focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1].focus();
    }
  };

  /* Обычный триггер: на полосах lg/xl у каждой группы свой пункт меню-бара. */
  const renderTopMenu = (key: MenuKey) => {
    const idx = entryIndex(key);
    const label = MENU_SECTION_LABELS[key];
    return (
      <div className="relative shrink-0" key={key}>
        <button
          ref={(el) => { triggerRefs.current[key] = el; }}
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={activeMenu === key}
          aria-controls={`menubar-menu-${key}`}
          tabIndex={rovingTarget === idx ? 0 : -1}
          onClick={() => {
            setRovingIndex(idx);
            setActiveMenu(activeMenu === key ? null : key);
          }}
          onKeyDown={(e) => handleTriggerKeyDown(e, key, idx)}
          className={topTriggerClass(key)}
        >
          {label}
        </button>
        {activeMenu === key && (
          <div
            id={`menubar-menu-${key}`}
            ref={dropdownRef}
            role="menu"
            aria-label={label}
            onKeyDown={(e) => handleDropdownKeyDown(e, idx)}
            className={`absolute top-full left-0 mt-0.5 ${MENU_WIDTH_CLASSES[key]} max-w-[calc(100vw-16px)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl py-1 text-xs z-50 animate-in fade-in-50 duration-100`}
          >
            {renderMenuItems(key)}
          </div>
        )}
      </div>
    );
  };

  /**
   * «Ещё» (768–1023 и 480–767) и «Меню» (<480): седьмой пункт того же
   * `role=menubar`-кольца, внутри — недостающие группы секциями (SPEC §10 п.4).
   */
  const renderOverflowMenu = (entry: typeof MENU_OVERFLOW_KEY | typeof MENU_COMPACT_KEY) => {
    const idx = entryIndex(entry);
    const isCompact = entry === MENU_COMPACT_KEY;
    const label = isCompact ? 'Меню' : 'Ещё';
    const Icon = isCompact ? Menu : ChevronDown;
    const sectionTitles = overflowKeys.map((key) => MENU_SECTION_LABELS[key]).join(', ');
    return (
      // Контейнер не позиционирован намеренно: список «Ещё»/«Меню» выравнивается
      // по левому краю меню-бара, иначе на 360–480 он уезжает за вьюпорт.
      <div className="shrink-0" key={entry}>
        <button
          ref={(el) => { triggerRefs.current[entry] = el; }}
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={activeMenu === entry}
          aria-controls={`menubar-menu-${entry}`}
          tabIndex={rovingTarget === idx ? 0 : -1}
          title={isCompact ? `Все группы меню: ${sectionTitles}` : `Дополнительные группы: ${sectionTitles}`}
          aria-label={isCompact ? 'Меню: все группы' : `Ещё: ${sectionTitles}`}
          onClick={() => {
            setRovingIndex(idx);
            setActiveMenu(activeMenu === entry ? null : entry);
          }}
          onKeyDown={(e) => handleTriggerKeyDown(e, entry, idx)}
          className={`${topTriggerClass(entry)} inline-flex items-center gap-1`}
        >
          <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </button>
        {activeMenu === entry && (
          <div
            id={`menubar-menu-${entry}`}
            ref={dropdownRef}
            role="menu"
            aria-label={isCompact ? 'Меню' : 'Ещё'}
            onKeyDown={(e) => handleDropdownKeyDown(e, idx)}
            className="absolute top-full left-0 mt-0.5 w-72 max-w-[calc(100vw-16px)] max-h-[min(70vh,560px)] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl py-1 text-xs z-50 animate-in fade-in-50 duration-100"
          >
            {overflowKeys.map((key) => renderMenuSection(key))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      ref={barRef}
      className="h-7 bg-white/55 dark:bg-slate-900/55 text-slate-700 dark:text-slate-300 text-xs border-b border-white/60 dark:border-slate-700/60 backdrop-blur-xl flex items-center px-2 select-none relative shrink-0 z-40"
    >
      <div role="menubar" aria-label="Главное меню" className="flex items-center min-w-0">
        {visibleEntries.map((entry) =>
          isOverflowEntry(entry) ? renderOverflowMenu(entry) : renderTopMenu(entry)
        )}
      </div>

      {/* Topbar Visible Deadline & LLM Status Indicators */}
      <div className="ml-auto flex items-center gap-1.5 min-w-0 pl-2">
        {(() => {
          const overdueCount = deadlineSummary.overdue;
          const dueSoonCount = deadlineSummary.dueSoon;
          const actionableCount = deadlineSummary.actionable;
          const tone: 'overdue' | 'due_soon' | 'calm' =
            overdueCount > 0 ? 'overdue' : dueSoonCount > 0 ? 'due_soon' : 'calm';

          const triggerToneClass =
            tone === 'overdue'
              ? 'text-red-700 dark:text-red-300 bg-red-50/90 dark:bg-red-950/50 border-red-200 dark:border-red-800/80 hover:bg-red-100 dark:hover:bg-red-950/80'
              : tone === 'due_soon'
                ? 'text-amber-800 dark:text-amber-300 bg-amber-50/90 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/80 hover:bg-amber-100 dark:hover:bg-amber-950/80'
                : 'text-slate-600 dark:text-slate-300 bg-transparent border-transparent hover:bg-slate-200/80 dark:hover:bg-slate-700/80';

          const badgeToneClass =
            tone === 'overdue'
              ? 'bg-red-600 text-white'
              : tone === 'due_soon'
                ? 'bg-amber-600 text-white'
                : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200';

          return (
            <button
              ref={deadlineTriggerRef}
              type="button"
              data-testid="deadline-indicator-btn"
              data-deadline-tone={tone}
              aria-haspopup="dialog"
              aria-expanded={isDeadlinePopoverOpen}
              aria-controls="menubar-deadline-popover"
              aria-label={
                actionableCount > 0
                  ? `Контроль сроков: просрочено ${overdueCount}, скоро ${dueSoonCount}`
                  : 'Контроль сроков: просроченных и ближайших мероприятий нет'
              }
              onClick={() => {
                setActiveMenu(null);
                setPopoverActionError(null);
                setIsDeadlinePopoverOpen((prev) => !prev);
              }}
              title={
                actionableCount > 0
                  ? `Контроль сроков: просрочено ${overdueCount}, скоро ${dueSoonCount}. Нажмите для просмотра.`
                  : 'Контроль сроков: просроченных и ближайших мероприятий нет.'
              }
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-blue-500 ${triggerToneClass}`}
            >
              <Bell className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline text-[11px] font-medium">Сроки</span>
              <span
                data-testid="deadline-indicator-count"
                className={`px-1.5 py-0 rounded-full text-[10px] font-mono tabular-nums font-bold leading-4 ${badgeToneClass}`}
              >
                {actionableCount}
              </span>
            </button>
          );
        })()}

        <button
          type="button"
          onClick={onOpenLLMSettings}
          aria-label={
            llmConfig.status === 'connected'
              ? `LLM подключена: ${llmPreset.name}, модель ${llmConfig.model}. Открыть настройки`
              : llmConfig.status === 'error'
                ? 'LLM: ошибка подключения. Открыть настройки провайдера'
                : 'LLM не подключена. Открыть настройки провайдера'
          }
          className={`flex items-center gap-1.5 px-2 py-0.5 rounded transition-colors cursor-pointer whitespace-nowrap truncate max-w-[120px] sm:max-w-[220px] lg:max-w-[250px] xl:max-w-[420px] ${
            llmConfig.status === 'connected'
              ? 'text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-950/40'
              : llmConfig.status === 'error'
                ? 'text-red-700 dark:text-red-300 hover:bg-red-100/70 dark:hover:bg-red-950/50 font-medium'
                : 'text-amber-800 dark:text-amber-300 hover:bg-amber-100/70 dark:hover:bg-amber-950/40 font-medium'
          }`}
          title={
            llmConfig.status === 'connected'
              ? `LLM подключена (${llmPreset.name}: ${llmConfig.model}). Нажмите для изменения настроек.`
              : 'LLM не подключена. Нажмите для настройки провайдера. Генерация документов по тегам работает автономно.'
          }
        >
          {llmConfig.status === 'connected' ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              {/* <768 подпись сжимается до «LLM»: полный текст живёт в title/aria-label. */}
              <span className="md:hidden text-[11px] font-medium">LLM</span>
              <span className="hidden md:inline truncate text-[11px]">
                LLM подключена · <span className="font-mono">{llmPreset.id}: {llmConfig.model}</span>
              </span>
            </>
          ) : llmConfig.status === 'error' ? (
            <>
              <AlertCircle className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
              <span className="md:hidden text-[11px] font-medium">LLM: ошибка</span>
              <span className="hidden md:inline truncate text-[11px]">
                LLM: ошибка подключения <span className="hidden xl:inline text-slate-500 dark:text-slate-400 font-normal">· генерация по тегам работает</span>
              </span>
            </>
          ) : (
            <>
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="md:hidden text-[11px] font-medium">LLM: нет</span>
              <span className="hidden md:inline truncate text-[11px]">
                LLM не подключена <span className="hidden xl:inline text-slate-500 dark:text-slate-400 font-normal">· генерация по тегам работает</span>
              </span>
            </>
          )}
        </button>
      </div>

      {/* Deadline Notifications Popover */}
      {isDeadlinePopoverOpen && (
        <div
          id="menubar-deadline-popover"
          data-testid="deadline-notifications-popover"
          role="dialog"
          aria-label="Ближайшие и просроченные события"
          className={`absolute top-full right-2 mt-1 w-[min(440px,calc(100vw-16px))] max-h-[min(560px,calc(100vh-4.5rem))] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden ${Z_INDEX.popover} text-xs select-text`}
        >
          {/* Popover Header */}
          <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/60 flex items-start justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <div className="font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                Ближайшие и просроченные события
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span>
                  Просрочено:{' '}
                  <strong className="font-mono tabular-nums text-red-700 dark:text-red-300">
                    {deadlineSummary.overdue}
                  </strong>
                </span>
                <span>·</span>
                <span>
                  Скоро:{' '}
                  <strong className="font-mono tabular-nums text-amber-700 dark:text-amber-300">
                    {deadlineSummary.dueSoon}
                  </strong>
                </span>
                {popoverNotifications.snoozedAlertCount > 0 && (
                  <>
                    <span>·</span>
                    <span data-testid="popover-snoozed-summary">
                      Скрыто на сегодня:{' '}
                      <strong className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                        {popoverNotifications.snoozedAlertCount}
                      </strong>
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {onToggleDeadlineNotifications && (
                <button
                  type="button"
                  data-testid="popover-toggle-notifications-btn"
                  aria-pressed={deadlineNotificationsEnabled}
                  disabled={isTogglingNotifications}
                  onClick={() => void handleToggleNotificationsClick()}
                  title={
                    deadlineNotificationsEnabled
                      ? 'Всплывающие напоминания при запуске включены. Нажмите, чтобы отключить.'
                      : 'Всплывающие напоминания при запуске отключены. Нажмите, чтобы включить.'
                  }
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                    deadlineNotificationsEnabled
                      ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      : 'bg-slate-200/80 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                  }`}
                >
                  {deadlineNotificationsEnabled ? (
                    <>
                      <Bell className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                      <span>Увед. вкл</span>
                    </>
                  ) : (
                    <>
                      <BellOff className="w-3 h-3" />
                      <span>Без тостов</span>
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => closeDeadlinePopover(true)}
                aria-label="Закрыть панель уведомлений"
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700/70 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {popoverActionError && (
            <div
              role="alert"
              data-testid="popover-action-error"
              className="px-3.5 py-2 bg-red-50 dark:bg-red-950/60 border-b border-red-200 dark:border-red-800 text-[11px] text-red-700 dark:text-red-200 flex items-start gap-2 shrink-0"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span className="break-words">{popoverActionError}</span>
            </div>
          )}

          {/* Popover Body */}
          <div className="flex-1 overflow-y-auto min-h-0 divide-y divide-slate-100 dark:divide-slate-800">
            {popoverNotifications.items.length === 0 ? (
              <div
                data-testid="deadline-popover-empty"
                className="px-4 py-6 text-center space-y-1.5"
              >
                <div className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
                  <Clock className="w-4 h-4" />
                </div>
                {popoverNotifications.snoozedAlertCount > 0 ? (
                  <>
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      Активных напоминаний на сегодня нет
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      Скрытых на сегодня событий: {popoverNotifications.snoozedAlertCount}. Все записи
                      и актуальные статусы по-прежнему отображаются во вкладке «Контроль сроков».
                    </p>
                  </>
                ) : (
                  <>
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      Просроченных и ближайших мероприятий нет
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      Все контролируемые сроки находятся в норме или плановые даты ещё не заданы.
                    </p>
                  </>
                )}
              </div>
            ) : (
              <>
                {popoverNotifications.items.map((ev) => {
                  const toneClasses = getDeadlineStatusToneClasses(ev.evaluation.status);
                  const nextDisp = formatIsoToDisplay(ev.evaluation.effectiveNextDate);
                  const remainingHint = formatDeadlineRemainingHint(ev);
                  const isSnoozing = pendingSnoozeKey === ev.notificationKey;

                  return (
                    <div
                      key={ev.notificationKey}
                      data-testid="deadline-popover-item"
                      data-notification-key={ev.notificationKey}
                      data-event-id={ev.eventId}
                      data-status={ev.evaluation.status}
                      className="px-3.5 py-2.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-semibold text-slate-900 dark:text-slate-100 break-words min-w-0 leading-snug">
                          {ev.columnName}
                        </div>
                        <span
                          className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10.5px] font-semibold leading-none whitespace-nowrap shrink-0 ${toneClasses}`}
                        >
                          {ev.evaluation.statusLabel}
                        </span>
                      </div>

                      <div className="text-[11px] text-slate-600 dark:text-slate-300 break-words leading-snug">
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {ev.rowIdentifier}
                        </span>
                        <span className="text-slate-400 mx-1">·</span>
                        <span>{ev.entityName}</span>
                        <span className="text-slate-400 mx-1">·</span>
                        <span>{ev.tabName}</span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="text-slate-500 dark:text-slate-400">План:</span>
                          <span className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                            {nextDisp || '—'}
                          </span>
                          {ev.evaluation.nextDateSource === 'manual' && (
                            <span className="px-1 py-0 rounded bg-amber-100/80 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[9.5px] font-medium">
                              ручн.
                            </span>
                          )}
                          <span className="text-slate-400">·</span>
                          <span className="text-slate-600 dark:text-slate-300">{remainingHint}</span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
                        {onSnoozeDeadlineNotification && (
                          <button
                            type="button"
                            data-testid="popover-snooze-btn"
                            disabled={Boolean(pendingSnoozeKey)}
                            onClick={() => void handleSnoozeClick(ev.notificationKey)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <EyeOff className="w-3 h-3 text-slate-500 dark:text-slate-400" />
                            <span>{isSnoozing ? 'Сохранение...' : 'Скрыть на сегодня'}</span>
                          </button>
                        )}
                        {onJumpToDeadlineEvent && (
                          <button
                            type="button"
                            data-testid="popover-jump-btn"
                            onClick={() => {
                              closeDeadlinePopover(false);
                              onJumpToDeadlineEvent(ev);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50/80 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-950/70 text-blue-700 dark:text-blue-300 text-[11px] font-semibold transition-colors cursor-pointer"
                          >
                            <ArrowUpRight className="w-3 h-3" />
                            <span>Перейти к записи</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}

                {popoverNotifications.totalActiveCount > popoverNotifications.items.length && (
                  <div
                    data-testid="popover-overflow-note"
                    className="px-3.5 py-2 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-slate-800/30 text-center"
                  >
                    Показаны {popoverNotifications.items.length} самых срочных из{' '}
                    {popoverNotifications.totalActiveCount} активных уведомлений.
                  </div>
                )}
              </>
            )}
          </div>

          {/* Popover Footer */}
          {onOpenDeadlineControlTab && (
            <div className="px-3.5 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/60 shrink-0">
              <button
                type="button"
                data-testid="popover-open-deadline-tab-btn"
                onClick={() => {
                  closeDeadlinePopover(false);
                  onOpenDeadlineControlTab();
                }}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs transition-colors cursor-pointer"
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Открыть вкладку «Контроль сроков»</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
