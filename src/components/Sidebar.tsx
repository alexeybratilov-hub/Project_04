import React, { useRef } from 'react';
import {
  Activity,
  Blocks,
  Briefcase,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FolderOpen,
  GraduationCap,
  HeartPulse,
  Key,
  LayoutGrid,
  ShieldCheck,
  Sparkles,
  Table2,
  Users,
  X
} from 'lucide-react';
import { ModuleDefinition } from '../data/modules';
import { Tab } from '../types/database';
import { SYSTEM_DEADLINE_TAB_ID } from '../services/deadlineService';
import { SYSTEM_DASHBOARD_TAB_ID } from '../services/systemTabs';
import { Z_INDEX } from './ui/zIndex';
import { useFocusTrap } from './ui/useFocusTrap';

/** id слоя навигации: на него ссылается `aria-controls` гамбургера в шапке. */
export const NAV_DRAWER_ID = 'ot-nav-drawer';

/**
 * Режим сайдбара (SPEC 20261129-ot-mobile §10 п.1–3, FR-1):
 * - `inline` — в потоке (≥1280): поведение прежнее, ширина 64/236 по настройке;
 * - `rail`   — узкий рейл 64 px с раскрытием до 236 (1024–1279);
 * - `drawer` — off-canvas слой (<1024): `role="dialog"`, focus-trap, Escape LIFO.
 */
export type SidebarVariant = 'inline' | 'rail' | 'drawer';

interface SidebarProps {
  collapsed: boolean;
  /** Переключение свёрнутости рейла (не нужно в режиме drawer). */
  onToggleCollapsed?: () => void;
  activeTabId: string;
  tabs: Tab[];
  installedModules: string[];
  deadlineAttention: number;
  visualEffects: 'glass' | 'reduced';
  onToggleVisualEffects: () => void;
  onSelectTab: (tabId: string) => void;
  onOpenModules: () => void;
  onOpenWorkspace: () => void;
  /** Режим сайдбара; по умолчанию — прежний `inline`. */
  variant?: SidebarVariant;
  /** `rail`: раскрыт ли рейл с 64 до 236 px. */
  isRailExpanded?: boolean;
  /** `drawer`: запрос на закрытие (Escape / крестик / выбор раздела). */
  onRequestClose?: () => void;
}

const MODULE_ICONS: Record<ModuleDefinition['icon'], React.ReactNode> = {
  staffing: <Briefcase className="w-[18px] h-[18px]" />,
  employees: <Users className="w-[18px] h-[18px]" />,
  briefings: <ClipboardCheck className="w-[18px] h-[18px]" />,
  training: <GraduationCap className="w-[18px] h-[18px]" />,
  medical: <HeartPulse className="w-[18px] h-[18px]" />,
  ppe: <ShieldCheck className="w-[18px] h-[18px]" />,
  sout: <Activity className="w-[18px] h-[18px]" />,
  incidents: <Blocks className="w-[18px] h-[18px]" />
};

export const Sidebar: React.FC<SidebarProps> = ({
  collapsed,
  onToggleCollapsed,
  activeTabId,
  tabs,
  installedModules,
  deadlineAttention,
  visualEffects,
  onToggleVisualEffects,
  onSelectTab,
  onOpenModules,
  onOpenWorkspace,
  variant = 'inline',
  isRailExpanded = false,
  onRequestClose
}) => {
  const isDrawer = variant === 'drawer';
  const isRail = variant === 'rail';
  // Единственный источник состояния рейла — `AppSettings.sidebarCollapsed`;
  // раскрытие рейла на 1024–1279 приходит снаружи (`isRailExpanded`).
  const isCollapsed = isDrawer ? false : isRail ? !isRailExpanded : collapsed;
  const drawerRef = useRef<HTMLElement | null>(null);

  useFocusTrap({
    active: isDrawer,
    containerRef: drawerRef,
    layerKind: 'drawer',
    onEscape: isDrawer ? onRequestClose : undefined
  });

  const moduleTabs = installedModules
    .map((moduleId) => {
      const icon = MODULE_ICONS[moduleId as ModuleDefinition['icon']];
      return icon ? { moduleId, icon } : null;
    })
    .filter(Boolean) as Array<{ moduleId: string; icon: React.ReactNode }>;

  const tabById = new Map(tabs.map((tab) => [tab.id, tab]));
  const items = [
    {
      id: SYSTEM_DASHBOARD_TAB_ID,
      label: 'Главная',
      icon: <LayoutGrid className="w-[18px] h-[18px]" />,
      badge: 0,
      available: true
    },
    {
      id: SYSTEM_DEADLINE_TAB_ID,
      label: 'Контроль сроков',
      icon: <CalendarClock className="w-[18px] h-[18px]" />,
      badge: deadlineAttention,
      available: true
    }
  ];

  const moduleEntries = [
    { id: 'staffing', label: 'Штатное расписание', icon: MODULE_ICONS.staffing, tabId: 'tab_positions' },
    { id: 'employees', label: 'Сотрудники', icon: MODULE_ICONS.employees, tabId: 'tab_employees' },
    { id: 'briefings', label: 'Инструктажи', icon: MODULE_ICONS.briefings, tabId: 'tab_instructions' },
    { id: 'medical', label: 'Медосмотры', icon: MODULE_ICONS.medical, tabId: 'tab_med' },
    { id: 'ppe', label: 'СИЗ', icon: MODULE_ICONS.ppe, tabId: 'tab_siz' },
    { id: 'sout', label: 'СОУТ', icon: MODULE_ICONS.sout, tabId: 'tab_factors' },
    { id: 'incidents', label: 'Несчастные случаи', icon: MODULE_ICONS.incidents, tabId: 'tab_incidents' }
  ]
    .filter(
      (entry) =>
        installedModules.includes(entry.id) &&
        tabById.has(entry.tabId) &&
        moduleTabs.some((module) => module.moduleId === entry.id)
    )
    .map((entry) => ({
      ...entry,
      label: tabById.get(entry.tabId)?.name || entry.label
    }));

  const moduleTabIdSet = new Set(moduleEntries.map((entry) => entry.tabId));
  const customTabs = tabs.filter((tab) => !moduleTabIdSet.has(tab.id));

  const renderItem = (
    key: string,
    label: string,
    icon: React.ReactNode,
    isActive: boolean,
    onClick: () => void,
    badge?: number
  ) => (
    <button
      key={key}
      type="button"
      onClick={onClick}
      title={isCollapsed ? label : undefined}
      aria-current={isActive ? 'page' : undefined}
      className={`group relative w-full flex items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-[12px] transition-colors ${
        isCollapsed ? 'justify-center px-0' : ''
      } ${
        isActive
          ? 'bg-slate-900/90 text-white shadow-xs dark:bg-white/90 dark:text-slate-900'
          : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800/70'
      }`}
    >
      <span className={isActive ? '' : 'text-slate-400 dark:text-slate-500'}>{icon}</span>
      {!isCollapsed && <span className="truncate font-medium">{label}</span>}
      {!isCollapsed && Boolean(badge) && (
        <span
          className={`ml-auto rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
            isActive
              ? 'bg-white/20 text-white dark:bg-slate-900/15 dark:text-slate-900'
              : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
          }`}
        >
          {badge}
        </span>
      )}
      {isCollapsed && Boolean(badge) && (
        <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-rose-500" aria-hidden="true" />
      )}
    </button>
  );

  const containerClassName = isDrawer
    ? `lg-chrome ${Z_INDEX.navDrawer} fixed inset-y-0 left-0 flex h-full w-[236px] max-w-[88vw] flex-col gap-0.5 overflow-y-auto no-scrollbar rounded-r-2xl border-r border-white/60 px-2.5 py-2.5 shadow-2xl outline-none dark:border-slate-700/60`
    : `lg-chrome relative ${Z_INDEX.sticky} flex shrink-0 flex-col gap-0.5 overflow-y-auto no-scrollbar border-r border-white/60 py-2.5 transition-[width] duration-150 dark:border-slate-700/60 ${
        isCollapsed ? 'w-[64px] px-1.5' : 'w-[236px] px-2.5'
      }`;

  const toggleLabel = isDrawer
    ? 'Закрыть навигацию'
    : isCollapsed
      ? 'Развернуть навигацию'
      : 'Свернуть навигацию';

  return (
    <aside
      ref={drawerRef}
      id={isDrawer ? NAV_DRAWER_ID : undefined}
      role={isDrawer ? 'dialog' : undefined}
      aria-modal={isDrawer ? true : undefined}
      aria-label="Навигация по разделам"
      tabIndex={isDrawer ? -1 : undefined}
      className={containerClassName}
    >
      <div className={`flex items-center ${isCollapsed ? 'justify-center' : 'justify-between'} px-1 pb-1`}>
        {!isCollapsed && (
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
              ОТ-База
            </div>
            <div
              className="truncate text-[11px] font-semibold tracking-[0.08em] text-[color:var(--lg-text-micro)] dark:text-[color:var(--lg-text-muted)]"
              title="рабочее пространство"
            >
              рабочее пространство
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={isDrawer ? (onRequestClose ?? onToggleCollapsed) : onToggleCollapsed}
          className="rounded-lg p-1.5 text-slate-500 hover:bg-white/70 dark:text-slate-400 dark:hover:bg-slate-800/70"
          title={toggleLabel}
          aria-label={toggleLabel}
        >
          {isDrawer ? (
            <X className="w-4 h-4" />
          ) : isCollapsed ? (
            <ChevronRight className="w-4 h-4" />
          ) : (
            <ChevronLeft className="w-4 h-4" />
          )}
        </button>
      </div>

      {!isCollapsed && (
        <div className="px-1 pb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[color:var(--lg-text-micro)] dark:text-[color:var(--lg-text-muted)]">
          Обзор
        </div>
      )}
      {items.map((item) =>
        renderItem(
          item.id,
          item.label,
          item.icon,
          activeTabId === item.id,
          () => onSelectTab(item.id),
          item.badge
        )
      )}

      {!isCollapsed && (
        <div className="px-1 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[color:var(--lg-text-micro)] dark:text-[color:var(--lg-text-muted)]">
          Этапы
        </div>
      )}
      {moduleEntries.map((entry) =>
        renderItem(
          entry.id,
          entry.label,
          entry.icon,
          activeTabId === entry.tabId,
          () => onSelectTab(entry.tabId)
        )
      )}

      {customTabs.length > 0 && (
        <>
          {!isCollapsed && (
            <div className="px-1 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[color:var(--lg-text-micro)] dark:text-[color:var(--lg-text-muted)]">
              Таблицы
            </div>
          )}
          {customTabs.map((tab) =>
            renderItem(
              `custom-${tab.id}`,
              tab.name,
              tab.isMaster ? <Key className="w-[18px] h-[18px]" /> : <Table2 className="w-[18px] h-[18px]" />,
              activeTabId === tab.id,
              () => onSelectTab(tab.id)
            )
          )}
        </>
      )}

      <div className="mt-auto space-y-1 pt-2">
        <div className={`${isCollapsed ? '' : 'px-1'} mb-1 h-px bg-slate-200/70 dark:bg-slate-700/60`} />
        {renderItem(
          'modules',
          'Модули этапов',
          <Blocks className="w-[18px] h-[18px]" />,
          false,
          onOpenModules
        )}
        {renderItem(
          'workspace',
          'Рабочая папка',
          <FolderOpen className="w-[18px] h-[18px]" />,
          false,
          onOpenWorkspace
        )}
        <button
          type="button"
          onClick={onToggleVisualEffects}
          title={
            visualEffects === 'glass'
              ? 'Облегчённые эффекты (без размытия)'
              : 'Включить стеклянные эффекты'
          }
          aria-label={
            visualEffects === 'glass'
              ? 'Облегчённые эффекты (без размытия)'
              : 'Включить стеклянные эффекты'
          }
          className={`w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[12px] text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800/70 ${
            isCollapsed ? 'justify-center px-0' : ''
          }`}
        >
          <Sparkles
            className={`w-[18px] h-[18px] ${
              visualEffects === 'glass' ? 'text-blue-500' : 'text-slate-400'
            }`}
          />
          {!isCollapsed && (
            <span className="truncate font-medium">
              {visualEffects === 'glass' ? 'Стекло включено' : 'Облегчённый режим'}
            </span>
          )}
        </button>
      </div>
    </aside>
  );
};
