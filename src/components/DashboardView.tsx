import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Archive,
  ArrowUpRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Clock3,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  GraduationCap,
  HardDrive,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Users
} from 'lucide-react';
import { DatabaseState, LegalEntity } from '../types/database';
import {
  DeadlineEventItem,
  type DeadlineStatus
} from '../services/deadlineService';
import type { StorageMode } from '../services/localApiClient';
import {
  evaluateGitReadiness,
  exportGitReadinessDocx,
  exportGitReadinessXlsx,
  GIT_READINESS_DISCLAIMER,
  type GitReadinessActionTarget
} from '../services/gitReadinessService';
import {
  buildDashboardScopeMetrics,
  DashboardGapItem,
  DashboardScope,
  DashboardScopeMetrics
} from '../services/dashboardScopeService';
import { AppButton, AppModal, useToast } from './ui';

interface DashboardViewProps {
  state: DatabaseState;
  activeEntity: LegalEntity;
  deadlineEvents: DeadlineEventItem[];
  deadlineSummary: {
    total: number;
    overdue: number;
    dueSoon: number;
    scheduled: number;
    completed: number;
    missingData: number;
    actionable: number;
    closedOrMissing: number;
  };
  storageMode: StorageMode;
  workspaceFolderName?: string | null;
  todayIso: string;
  employeeObligations: NonNullable<DatabaseState['employeeObligations']>;
  employeeEvents: NonNullable<DatabaseState['employeeEvents']>;
  employeesTab: DatabaseState['tabs'][number] | null;
  onSelectTab: (tabId: string) => void;
  onSelectEntity: (entityId: string) => void;
  onOpenDeadlineControl: () => void;
  onOpenTemplates: () => void;
  onOpenGeneratedDocs: () => void;
  onOpenBackup: () => void;
  /** Быстрый экспорт переносного ZIP со всей базой, настройками и документами. */
  onQuickArchive?: () => Promise<void> | void;
  onOpenWorkspaceModal: () => void;
  onOpenEmployees: () => void;
  onOpenModules: () => void;
  onOpenEmployeeCard: (rowId: string) => void;
  onJumpToEvent?: (event: DeadlineEventItem) => void;
  onOpenRelationsAudit?: () => void;
  onOpenEditEntity?: () => void;
  onOpenNormativeDocs?: () => void;
}

const RING_RADIUS = 34;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const STATUS_CHIP: Record<DeadlineStatus, string> = {
  overdue: 'bg-rose-100/90 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
  due_soon: 'bg-amber-100/90 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  scheduled: 'bg-sky-100/90 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
  completed: 'bg-emerald-100/90 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  missing_data: 'bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
};

const STATUS_DOT: Record<DeadlineStatus, string> = {
  overdue: 'bg-rose-500',
  due_soon: 'bg-amber-500',
  scheduled: 'bg-sky-500',
  completed: 'bg-emerald-500',
  missing_data: 'bg-slate-400'
};

function formatSavedTime(iso: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function remainingLabel(event: DeadlineEventItem): string {
  const days = event.evaluation.daysRemaining ?? event.evaluation.calendarDaysRemaining;
  if (typeof days !== 'number') return 'без срока';
  if (days < 0) return 'просрочено на ' + Math.abs(days) + ' дн.';
  if (days === 0) return 'срок сегодня';
  return 'через ' + days + ' дн.';
}

function readinessLabel(percent: number): string {
  if (percent >= 80) return 'Высокая';
  if (percent >= 50) return 'Средняя';
  return 'Низкая';
}

function organizationsCountLabel(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return count + ' организация';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return count + ' организации';
  return count + ' организаций';
}

function stageIcon(moduleId: string) {
  if (moduleId === 'medical') return <Stethoscope className="h-4 w-4" />;
  if (moduleId === 'training') return <GraduationCap className="h-4 w-4" />;
  if (moduleId === 'ppe') return <ShieldCheck className="h-4 w-4" />;
  return <Users className="h-4 w-4" />;
}

const SoftCard: React.FC<{ children: React.ReactNode; className?: string; 'data-testid'?: string }> = ({ children, className, ...rest }) => (
  <div
    {...rest}
    className={
      'rounded-2xl border border-white/80 bg-white/78 shadow-[0_1px_2px_rgba(15,23,42,0.05),0_10px_26px_-18px_rgba(15,23,42,0.28)] dark:border-slate-700/60 dark:bg-slate-900/72 ' +
      (className || '')
    }
  >
    {children}
  </div>
);

const SectionTitle: React.FC<{
  icon: React.ReactNode;
  children: React.ReactNode;
  hint?: string;
  action?: React.ReactNode;
}> = ({ icon, children, hint, action }) => (
  <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
    <div className="min-w-0">
      <h2 className="flex items-center gap-2 text-[13px] font-semibold text-slate-800 dark:text-slate-100">
        <span className="text-slate-400 dark:text-slate-500">{icon}</span>
        <span className="break-words">{children}</span>
      </h2>
      {hint && <p className="mt-1 max-w-[60ch] text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">{hint}</p>}
    </div>
    {action && <div className="shrink-0">{action}</div>}
  </div>
);

const KpiTile: React.FC<{
  label: string;
  value: React.ReactNode;
  hint: React.ReactNode;
  icon: React.ReactNode;
  tone: 'neutral' | 'danger' | 'warn' | 'good';
}> = ({ label, value, hint, icon, tone }) => {
  const accent =
    tone === 'danger'
      ? 'text-rose-600 dark:text-rose-400'
      : tone === 'warn'
        ? 'text-amber-600 dark:text-amber-400'
        : tone === 'good'
          ? 'text-emerald-600 dark:text-emerald-300'
          : 'text-slate-900 dark:text-slate-50';
  return (
    <SoftCard className="flex min-w-0 flex-col p-4">
      <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
        <span className="text-[11px] font-semibold uppercase tracking-[0.08em]">{label}</span>
        <span className="shrink-0">{icon}</span>
      </div>
      <div className={'mt-2 text-[28px] font-semibold leading-none tabular-nums ' + accent}>{value}</div>
      <div className="mt-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">{hint}</div>
    </SoftCard>
  );
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  state,
  activeEntity,
  deadlineEvents,
  storageMode,
  workspaceFolderName,
  todayIso,
  onSelectEntity,
  onSelectTab,
  onOpenDeadlineControl,
  onOpenTemplates,
  onOpenGeneratedDocs,
  onOpenBackup,
  onQuickArchive,
  onOpenEmployees,
  onJumpToEvent,
  onOpenRelationsAudit,
  onOpenEditEntity,
  onOpenNormativeDocs
}) => {
  const { showToast } = useToast();
  const [scope, setScope] = useState<DashboardScope>('entity');
  const [isReadinessModalOpen, setIsReadinessModalOpen] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<'docx' | 'xlsx' | null>(null);
  const [isQuickArchiveBusy, setIsQuickArchiveBusy] = useState(false);

  const metrics: DashboardScopeMetrics = useMemo(
    () => buildDashboardScopeMetrics(state, todayIso, scope, deadlineEvents),
    [state, todayIso, scope, deadlineEvents]
  );
  const totals = metrics.totals;
  const activeMetrics = metrics.entities.find((item) => item.isActive);
  const gitReadiness = activeMetrics ? activeMetrics.readiness : evaluateGitReadiness(state, todayIso);
  const scopeAll = scope === 'all';
  const displayName = scopeAll
    ? 'Все организации'
    : activeEntity.profile.shortName || activeEntity.profile.fullName || 'Организация';
  const displaySubtitle = scopeAll
    ? organizationsCountLabel(totals.entitiesCount) + ' · общий обзор сроков, допусков и готовности'
    : (activeEntity.profile.fullName || '') + (activeEntity.profile.inn ? ' · ИНН ' + activeEntity.profile.inn : '');
  const showAsAllHint = totals.entitiesCount > 1 && scopeAll;

  const focusEntity = (entityId: string) => {
    if (entityId !== state.activeEntityId) onSelectEntity(entityId);
    setScope('entity');
  };

  const handleGitAction = (target?: GitReadinessActionTarget) => {
    if (!target) return;
    setIsReadinessModalOpen(false);
    switch (target.kind) {
      case 'entity':
        onOpenEditEntity?.();
        break;
      case 'relations':
        onOpenRelationsAudit?.();
        break;
      case 'deadlines':
        onOpenDeadlineControl();
        break;
      case 'employees':
        onOpenEmployees();
        break;
      case 'normatives':
        onOpenNormativeDocs?.();
        break;
      case 'tab':
        onSelectTab(target.tabId);
        break;
    }
  };

  const handleExportGitReport = async (fmt: 'docx' | 'xlsx') => {
    setExportingFormat(fmt);
    try {
      if (fmt === 'docx') {
        await exportGitReadinessDocx(gitReadiness);
        showToast('Отчёт готовности ГИТ (.docx) сформирован и скачан', 'success');
      } else {
        exportGitReadinessXlsx(gitReadiness);
        showToast('Отчёт готовности ГИТ (.xlsx) выгружен', 'success');
      }
    } catch (err: any) {
      showToast(err?.message || 'Не удалось сформировать отчёт готовности ГИТ', 'error');
    } finally {
      setExportingFormat(null);
    }
  };

  const handleGapClick = (item: DashboardGapItem) => {
    if (scopeAll) {
      focusEntity(item.entityId);
      return;
    }
    handleGitAction(item.gap.actionTarget);
  };

  const storageChip =
    storageMode === 'native-fs'
      ? { icon: <HardDrive className="h-3.5 w-3.5" />, label: 'Запись на диск (OT-Baza.exe)' }
      : storageMode === 'file-handle'
        ? { icon: <FolderOpen className="h-3.5 w-3.5" />, label: 'Папка: ' + (workspaceFolderName || '—') }
        : { icon: <Database className="h-3.5 w-3.5" />, label: 'Хранение в браузере' };

  const handleQuickArchive = async () => {
    if (!onQuickArchive || isQuickArchiveBusy) return;
    setIsQuickArchiveBusy(true);
    try {
      await onQuickArchive();
    } finally {
      setIsQuickArchiveBusy(false);
    }
  };

  const quickActions = [
    { label: 'Шаблоны', onClick: onOpenTemplates, icon: <FileText className="h-3.5 w-3.5" />, title: 'Открыть шаблоны документов', disabled: false },
    { label: 'Сотрудники', onClick: onOpenEmployees, icon: <Users className="h-3.5 w-3.5" />, title: 'Открыть список сотрудников', disabled: false },
    { label: 'Резервная копия', onClick: onOpenBackup, icon: <Database className="h-3.5 w-3.5" />, title: 'Резервное копирование и обслуживание базы', disabled: false },
    ...(onQuickArchive
      ? [{
          label: isQuickArchiveBusy ? 'Сборка архива...' : 'Архив для переноса',
          onClick: () => void handleQuickArchive(),
          icon: <Archive className="h-3.5 w-3.5" />,
          title: 'Одним нажатием собрать самодостаточный ZIP: клиент EXE, установщик WebView2, база, настройки, шаблоны и документы — распакуйте и работайте',
          disabled: isQuickArchiveBusy
        }]
      : []),
    { label: 'Сроки', onClick: onOpenDeadlineControl, icon: <CalendarClock className="h-3.5 w-3.5" />, title: 'Открыть контроль сроков', disabled: false }
  ];

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="mx-auto w-full max-w-[var(--lg-content-max)] px-3 sm:px-4 lg:px-6 py-4 lg:py-5">
        {/* Header */}
        <header className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">
              <Sparkles className="h-3.5 w-3.5" />
              Главная
            </div>
            <h1 className="mt-1 break-words text-[26px] font-semibold leading-tight tracking-[-0.01em] text-slate-900 dark:text-slate-50">
              {displayName}
            </h1>
            <p className="mt-0.5 break-words text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {displaySubtitle}
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-2 xl:items-end">
            <div
              role="group"
              aria-label="Область дашборда"
              className="inline-flex w-full shrink-0 rounded-xl border border-white/80 bg-white/70 p-1 shadow-sm dark:border-slate-700/60 dark:bg-slate-900/70 sm:w-auto"
            >
              <button
                type="button"
                aria-pressed={!scopeAll}
                onClick={() => setScope('entity')}
                className={
                  'min-h-8 flex-1 whitespace-nowrap rounded-lg px-3 py-1.5 text-[12px] font-semibold transition-colors sm:flex-none ' +
                  (!scopeAll
                    ? 'bg-slate-900 text-white shadow-sm dark:bg-white dark:text-slate-900'
                    : 'text-slate-600 hover:bg-white/75 dark:text-slate-300 dark:hover:bg-slate-800/70')
                }
              >
                Текущее юрлицо
              </button>
              <button
                type="button"
                aria-pressed={scopeAll}
                onClick={() => setScope('all')}
                className={
                  'min-h-8 flex-1 whitespace-nowrap rounded-lg px-3 py-1.5 text-[12px] font-semibold transition-colors sm:flex-none ' +
                  (scopeAll
                    ? 'bg-slate-900 text-white shadow-sm dark:bg-white dark:text-slate-900'
                    : 'text-slate-600 hover:bg-white/75 dark:text-slate-300 dark:hover:bg-slate-800/70')
                }
              >
                Все юрлица <span className="ml-1 tabular-nums opacity-70">{metrics.entities.length}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                {storageChip.icon}
                {storageChip.label}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5" />
                Сохранено: {formatSavedTime(state.lastSaved)}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {quickActions.map((action) => (
                <button
                  key={action.label}
                  type="button"
                  onClick={action.onClick}
                  disabled={action.disabled}
                  title={action.title}
                  aria-busy={action.disabled || undefined}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-white/80 bg-white/65 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 transition-colors hover:bg-white disabled:cursor-wait disabled:opacity-60 dark:border-slate-700/60 dark:bg-slate-900/55 dark:text-slate-200 dark:hover:bg-slate-800/80"
                >
                  {action.icon}
                  {action.label}
                </button>
              ))}
            </div>
          </div>
        </header>

        {/* KPI */}
        <div className="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
          <KpiTile
            label="Сотрудники"
            value={totals.employeesCount}
            icon={<Users className="h-4 w-4" />}
            tone="neutral"
            hint={
              totals.dismissedCount > 0
                ? 'Работают · уволенных: ' + totals.dismissedCount
                : scopeAll
                  ? 'В организациях обзора'
                  : 'Работают в выбранном юрлице'
            }
          />
          <KpiTile
            label="Просрочено"
            value={totals.deadlines.overdue}
            icon={<AlertTriangle className="h-4 w-4" />}
            tone={totals.deadlines.overdue > 0 ? 'danger' : 'neutral'}
            hint={
              totals.obligations.overdue > 0
                ? 'Сроков · обязательств к срочной работе: ' + totals.obligations.overdue
                : 'Контрольные сроки не нарушены'
            }
          />
          <KpiTile
            label="Скоро"
            value={totals.deadlines.dueSoon}
            icon={<Clock3 className="h-4 w-4" />}
            tone={totals.deadlines.dueSoon > 0 ? 'warn' : 'neutral'}
            hint={
              totals.obligations.dueSoon > 0
                ? 'Сроков · обязательств скоро: ' + totals.obligations.dueSoon
                : 'В пределах окна предупреждения'
            }
          />
          <KpiTile
            label="Готовность ГИТ"
            value={totals.readinessPercent + '%'}
            icon={<ClipboardCheck className="h-4 w-4" />}
            tone={totals.readinessPercent >= 80 ? 'good' : totals.readinessPercent >= 50 ? 'warn' : 'danger'}
            hint={
              'Баллов ' + totals.readinessPoints + ' из ' + totals.readinessMaxPoints + ' · самопроверка' +
              (showAsAllHint ? ' по ' + totals.entitiesCount + ' организациям' : '')
            }
          />
        </div>

        <div className="mt-4 grid grid-cols-12 gap-4">
          <div className="col-span-12 flex min-w-0 flex-col gap-4 xl:col-span-7 2xl:col-span-8">
            {/* Attention */}
            <SoftCard className="p-4 sm:p-5">
              <SectionTitle
                icon={<Activity className="h-4 w-4" />}
                hint="Просроченные и наступающие контрольные сроки. Нажмите на строку, чтобы перейти к записи."
                action={
                  <button
                    type="button"
                    onClick={onOpenDeadlineControl}
                    className="inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-blue-700 hover:bg-blue-50 hover:underline dark:text-blue-300 dark:hover:bg-blue-950/40"
                  >
                    Все сроки
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                }
              >
                Требует внимания
                {metrics.attentionEvents.length > 0 && (
                  <span className="ml-1 inline-flex min-w-5 items-center justify-center rounded-full bg-rose-100 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                    {metrics.attentionEvents.length}
                  </span>
                )}
              </SectionTitle>

              {metrics.attentionEvents.length === 0 ? (
                <div className="flex items-start gap-3 rounded-2xl border border-emerald-200/70 bg-emerald-50/60 px-4 py-3.5 text-[12px] leading-relaxed text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/25 dark:text-emerald-200">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <div className="font-semibold">Срочных событий нет</div>
                    <div className="mt-0.5 text-[11px] opacity-80">
                      Просрочек и ближайших контрольных сроков по выбранной области не найдено.
                    </div>
                  </div>
                </div>
              ) : (
                <ul className="space-y-1.5">
                  {metrics.attentionEvents.slice(0, 6).map((event) => (
                    <li key={event.eventId}>
                      <button
                        type="button"
                        onClick={() => (onJumpToEvent ? onJumpToEvent(event) : onOpenDeadlineControl())}
                        className="group flex w-full items-start gap-3 rounded-xl border border-transparent px-2 py-2 text-left transition-colors hover:border-slate-200/80 hover:bg-white/75 dark:hover:border-slate-700/60 dark:hover:bg-slate-800/60"
                      >
                        <span className={'mt-1.5 h-2 w-2 shrink-0 rounded-full ' + STATUS_DOT[event.evaluation.status]} aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block break-words text-[12px] font-semibold leading-snug text-slate-800 dark:text-slate-100">
                            {event.rowIdentifier}
                          </span>
                          <span className="mt-0.5 block break-words text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                            {event.columnName} · {event.tabName}
                            {scopeAll ? ' · ' + event.entityName : ''}
                          </span>
                        </span>
                        <span className="flex shrink-0 flex-col items-end gap-1">
                          <span className={'whitespace-nowrap rounded-md px-2 py-0.5 text-[10px] font-semibold ' + STATUS_CHIP[event.evaluation.status]}>
                            {event.evaluation.statusLabel}
                          </span>
                          <span className="whitespace-nowrap text-[11px] font-medium text-slate-600 dark:text-slate-300">
                            {remainingLabel(event)}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </SoftCard>

            {/* Pipeline */}
            <SoftCard className="p-4 sm:p-5">
              <SectionTitle
                icon={<GraduationCap className="h-4 w-4" />}
                hint="Обязательства сотрудников по этапам: что уже закрыто, что в работе и где есть просрочка."
                action={
                  <button
                    type="button"
                    onClick={onOpenEmployees}
                    className="inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-blue-700 hover:bg-blue-50 hover:underline dark:text-blue-300 dark:hover:bg-blue-950/40"
                  >
                    Открыть сотрудников
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                }
              >
                Конвейер приёма и допуска
              </SectionTitle>

              {totals.obligations.total === 0 ? (
                <div className="flex flex-col gap-3 rounded-2xl border border-dashed border-slate-300/80 px-4 py-4 text-[12px] leading-relaxed text-slate-600 dark:border-slate-700 dark:text-slate-300 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800 dark:text-slate-100">Пакеты обязанностей ещё не рассчитаны</div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {totals.employeesCount === 0
                        ? 'В выбранной области пока нет сотрудников.'
                        : 'Сотрудников без пакета: ' + metrics.employeesWithoutPackage + '. Откройте карточку сотрудника или рассчитайте пакеты для всех.'}
                    </div>
                  </div>
                  {totals.employeesCount > 0 && (
                    <button
                      type="button"
                      onClick={onOpenEmployees}
                      className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:opacity-90 dark:bg-white dark:text-slate-900"
                    >
                      Перейти к сотрудникам
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                    {metrics.pipeline.map((stage) => {
                      const pct = stage.total > 0 ? Math.round((stage.done / stage.total) * 100) : 0;
                      return (
                        <div
                          key={stage.moduleId}
                          className="min-w-0 rounded-2xl border border-slate-200/70 bg-white/70 p-3 dark:border-slate-700/55 dark:bg-slate-900/55"
                        >
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                            <span className="text-slate-400">{stageIcon(stage.moduleId)}</span>
                            <span className="break-words">{stage.title}</span>
                          </div>
                          <div className="mt-2 flex items-baseline gap-1.5">
                            <span className="text-[22px] font-semibold tabular-nums text-slate-900 dark:text-slate-50">{stage.pending}</span>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">в работе</span>
                          </div>
                          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-700/70" aria-hidden="true">
                            <div className="h-full rounded-full bg-emerald-500/80" style={{ width: pct + '%' }} />
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                            <span>готово {stage.done} из {stage.total}</span>
                            {stage.overdue > 0 && (
                              <span className="font-semibold text-rose-600 dark:text-rose-400">просрочено {stage.overdue}</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>Всего обязательств: <strong className="tabular-nums text-slate-700 dark:text-slate-200">{totals.obligations.total}</strong></span>
                    <span>Выполнено: <strong className="tabular-nums text-emerald-700 dark:text-emerald-300">{totals.obligations.done}</strong></span>
                    {metrics.employeesWithoutPackage > 0 && (
                      <span className="font-medium text-amber-700 dark:text-amber-300">Без пакета сотрудников: {metrics.employeesWithoutPackage}</span>
                    )}
                  </div>
                </>
              )}
            </SoftCard>

            {/* Recent documents (left bottom on wide screens) */}
            <SoftCard className="hidden p-4 sm:p-5 xl:block">
              <SectionTitle
                icon={<FileText className="h-4 w-4" />}
                hint="Последние сформированные документы по выбранной области."
                action={
                  <button
                    type="button"
                    onClick={onOpenGeneratedDocs}
                    className="inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-blue-700 hover:bg-blue-50 hover:underline dark:text-blue-300 dark:hover:bg-blue-950/40"
                  >
                    Реестр
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                }
              >
                Недавние документы
              </SectionTitle>
              {metrics.recentDocs.length === 0 ? (
                <p className="text-[12px] leading-relaxed text-slate-500 dark:text-slate-400">
                  Документы ещё не формировались. Начните с раздела «Шаблоны» — документы создаются по тегам и сохраняются локально.
                </p>
              ) : (
                <ul className="divide-y divide-slate-200/70 dark:divide-slate-700/50">
                  {metrics.recentDocs.map((doc) => (
                    <li key={doc.entityId + ':' + doc.id}>
                      <button
                        type="button"
                        onClick={onOpenGeneratedDocs}
                        className="flex w-full items-start justify-between gap-3 rounded-lg px-1 py-2 text-left hover:bg-white/70 dark:hover:bg-slate-800/50"
                      >
                        <span className="min-w-0">
                          <span className="block break-words text-[12px] font-semibold leading-snug text-slate-800 dark:text-slate-100">{doc.title}</span>
                          <span className="mt-0.5 block break-words text-[11px] text-slate-500 dark:text-slate-400">
                            {doc.category} · {doc.dateFormatted}{scopeAll ? ' · ' + doc.entityName : ''}
                          </span>
                        </span>
                        <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </SoftCard>
          </div>

          <aside className="col-span-12 flex min-w-0 flex-col gap-4 xl:col-span-5 2xl:col-span-4">
            {/* Readiness */}
            <SoftCard className="p-4 sm:p-5" data-testid="git-readiness-card">
              <SectionTitle
                icon={<ClipboardCheck className="h-4 w-4" />}
                hint="Самопроверка по данным базы, не заключение ГИТ."
              >
                Готовность к проверке ГИТ
              </SectionTitle>
              <div className="flex flex-wrap items-center gap-4">
                <div className="relative h-20 w-20 shrink-0">
                  <svg viewBox="0 0 80 80" className="h-20 w-20 -rotate-90" aria-hidden="true">
                    <circle cx="40" cy="40" r={RING_RADIUS} fill="none" stroke="currentColor" strokeWidth="7" className="text-slate-200 dark:text-slate-700" />
                    <circle
                      cx="40"
                      cy="40"
                      r={RING_RADIUS}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="7"
                      strokeLinecap="round"
                      strokeDasharray={RING_CIRCUMFERENCE}
                      strokeDashoffset={RING_CIRCUMFERENCE * (1 - Math.min(100, Math.max(0, totals.readinessPercent)) / 100)}
                      className={totals.readinessPercent >= 80 ? 'text-emerald-500' : totals.readinessPercent >= 50 ? 'text-amber-500' : 'text-rose-500'}
                    />
                  </svg>
                  <div className="absolute inset-0 flex items-center justify-center text-[17px] font-semibold tabular-nums text-slate-900 dark:text-slate-50">
                    {totals.readinessPercent}%
                  </div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold text-slate-800 dark:text-slate-100">
                    {scopeAll ? readinessLabel(totals.readinessPercent) + ' готовность' : activeMetrics?.readiness.levelLabel || readinessLabel(totals.readinessPercent)}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                    <span>Баллов: <strong className="tabular-nums text-slate-700 dark:text-slate-200">{totals.readinessPoints} из {totals.readinessMaxPoints}</strong></span>
                    <span>Без замечаний: {totals.passedCount}</span>
                    <span>Предупреждений: {totals.warningCount}</span>
                    <span className={totals.criticalCount > 0 ? 'font-semibold text-rose-600 dark:text-rose-400' : ''}>Критических: {totals.criticalCount}</span>
                  </div>
                  {showAsAllHint && (
                    <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Суммарно по {totals.entitiesCount} организациям</div>
                  )}
                </div>
              </div>

              {metrics.topGaps.length > 0 && (
                <ul className="mt-4 space-y-2">
                  {metrics.topGaps.map((item) => (
                    <li key={item.entityId + ':' + item.gap.id}>
                      <button
                        type="button"
                        onClick={() => handleGapClick(item)}
                        className="flex w-full items-start gap-2 rounded-xl border border-slate-200/70 bg-white/65 px-2.5 py-2 text-left transition-colors hover:bg-white dark:border-slate-700/55 dark:bg-slate-900/50 dark:hover:bg-slate-800/60"
                      >
                        {item.gap.severity === 'critical' ? (
                          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                        ) : (
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                        )}
                        <span className="min-w-0">
                          <span className="block break-words text-[12px] font-semibold leading-snug text-slate-800 dark:text-slate-100">{item.gap.title}</span>
                          {scopeAll && (
                            <span className="mt-0.5 block break-words text-[11px] text-blue-700 dark:text-blue-300">{item.entityName} — открыть юрлицо</span>
                          )}
                          {!scopeAll && item.gap.actionLabel && (
                            <span className="mt-0.5 block text-[11px] text-blue-700 dark:text-blue-300">{item.gap.actionLabel}</span>
                          )}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {!scopeAll ? (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <AppButton variant="primary" size="xs" onClick={() => setIsReadinessModalOpen(true)}>
                    Подробнее ({gitReadiness.checks.length})
                  </AppButton>
                  <AppButton variant="secondary" size="xs" disabled={exportingFormat !== null} icon={<Download className="h-3.5 w-3.5" />} onClick={() => void handleExportGitReport('docx')}>
                    {exportingFormat === 'docx' ? 'DOCX…' : 'DOCX'}
                  </AppButton>
                  <AppButton variant="secondary" size="xs" disabled={exportingFormat !== null} icon={<FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />} onClick={() => void handleExportGitReport('xlsx')}>
                    Excel
                  </AppButton>
                </div>
              ) : (
                <p className="mt-4 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                  Выберите организацию в списке ниже, чтобы открыть чек-лист и выгрузить отчёт по ней.
                </p>
              )}
            </SoftCard>

            {/* Organizations */}
            <SoftCard className="p-4 sm:p-5">
              <SectionTitle icon={<Building2 className="h-4 w-4" />} hint={scopeAll ? 'Показатели каждой организации. Нажмите, чтобы перейти к её дашборду.' : 'Нажмите на организацию, чтобы переключить активное юрлицо.'}>
                Организации
              </SectionTitle>
              <ul className="space-y-1.5">
                {metrics.entities.map((item) => {
                  const active = item.isActive;
                  const activeRow = active && !scopeAll;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => focusEntity(item.id)}
                        className={
                          'flex w-full items-start justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors ' +
                          (activeRow
                            ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                            : 'border border-slate-200/70 bg-white/65 hover:bg-white dark:border-slate-700/55 dark:bg-slate-900/50 dark:hover:bg-slate-800/70')
                        }
                      >
                        <span className="min-w-0">
                          <span className="block break-words text-[12px] font-semibold leading-snug">{item.name}</span>
                          <span className={'mt-0.5 block break-words text-[11px] ' + (activeRow ? 'text-white/70 dark:text-slate-900/70' : 'text-slate-500 dark:text-slate-400')}>
                            {item.employeesCount} сотр. · просрочено {item.deadlines.overdue} · готовность {item.readiness.scorePercent}%
                          </span>
                        </span>
                        {active ? (
                          <span className={'shrink-0 whitespace-nowrap text-[10px] font-semibold uppercase tracking-wide ' + (activeRow ? 'text-white/75 dark:text-slate-900/70' : 'text-slate-500 dark:text-slate-400')}>
                            активна
                          </span>
                        ) : (
                          <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </SoftCard>

            {/* Recent documents for narrow layouts */}
            <SoftCard className="p-4 sm:p-5 xl:hidden">
              <SectionTitle
                icon={<FileText className="h-4 w-4" />}
                action={
                  <button type="button" onClick={onOpenGeneratedDocs} className="inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-blue-700 hover:underline dark:text-blue-300">
                    Реестр <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                }
              >
                Недавние документы
              </SectionTitle>
              {metrics.recentDocs.length === 0 ? (
                <p className="text-[12px] text-slate-500 dark:text-slate-400">Документы ещё не формировались.</p>
              ) : (
                <ul className="divide-y divide-slate-200/70 dark:divide-slate-700/50">
                  {metrics.recentDocs.slice(0, 3).map((doc) => (
                    <li key={doc.entityId + ':' + doc.id} className="py-2">
                      <div className="break-words text-[12px] font-semibold text-slate-800 dark:text-slate-100">{doc.title}</div>
                      <div className="break-words text-[11px] text-slate-500 dark:text-slate-400">{doc.category} · {doc.dateFormatted}{scopeAll ? ' · ' + doc.entityName : ''}</div>
                    </li>
                  ))}
                </ul>
              )}
            </SoftCard>
          </aside>
        </div>
      </div>

      {/* Readiness details — always for the active entity (opened only in entity scope). */}
      <AppModal
        isOpen={isReadinessModalOpen}
        onClose={() => setIsReadinessModalOpen(false)}
        size="3xl"
        heightClass="max-h-[90vh]"
        bodyScroll
        bodyClassName="p-5 space-y-4 text-xs"
        icon={<ClipboardCheck className="h-5 w-5" />}
        iconTone={gitReadiness.level === 'high' ? 'emerald' : gitReadiness.level === 'medium' ? 'amber' : 'red'}
        title={'Готовность к проверке ГИТ — ' + gitReadiness.scorePercent + '%'}
        subtitle={gitReadiness.entityName + (gitReadiness.entityInn ? ' (ИНН ' + gitReadiness.entityInn + ')' : '') + ' · ' + gitReadiness.levelLabel}
        footer={
          <div className="flex flex-wrap items-center justify-between w-full gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <AppButton variant="secondary" size="sm" disabled={exportingFormat !== null} icon={<Download className="h-3.5 w-3.5" />} onClick={() => void handleExportGitReport('docx')}>
                Скачать Word (.docx)
              </AppButton>
              <AppButton variant="secondary" size="sm" disabled={exportingFormat !== null} icon={<FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />} onClick={() => void handleExportGitReport('xlsx')}>
                Выгрузить Excel (.xlsx)
              </AppButton>
            </div>
            <AppButton variant="primary" size="sm" onClick={() => setIsReadinessModalOpen(false)}>Закрыть</AppButton>
          </div>
        }
      >
        <>
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-700/60 bg-white/70 dark:bg-slate-900/50 px-3 py-2.5 leading-relaxed text-slate-600 dark:text-slate-300">
            Итоговый балл: <strong>{gitReadiness.totalPoints} из {gitReadiness.maxPoints}</strong> ({gitReadiness.scorePercent}%). Пройдено разделов: {gitReadiness.passedCount}, замечаний: {gitReadiness.warningCount}, критических пробелов: {gitReadiness.criticalCount}.
          </div>
          <div className="rounded-xl border border-sky-200/70 bg-sky-50/70 px-3 py-2.5 leading-relaxed text-sky-800 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-200">
            {GIT_READINESS_DISCLAIMER}
          </div>
          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Чек-лист по 9 разделам проверки</div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-900">
              {gitReadiness.checks.map((chk) => (
                <div key={chk.id} className="p-3 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {chk.status === 'ok' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    ) : chk.status === 'warning' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold break-words text-slate-800 dark:text-slate-100">{chk.title}</span>
                        <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 tabular-nums">{chk.score}/{chk.maxScore}</span>
                      </div>
                      <div className="break-words leading-relaxed text-slate-600 dark:text-slate-300">{chk.summary}</div>
                      <div className="break-words text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                        {chk.details} · <span className="italic">{chk.legalBasis}</span>
                      </div>
                    </div>
                  </div>
                  {chk.actionTarget && chk.actionLabel && (
                    <AppButton variant="secondary" size="xs" onClick={() => handleGitAction(chk.actionTarget)} className="shrink-0">
                      {chk.actionLabel}
                    </AppButton>
                  )}
                </div>
              ))}
            </div>
          </div>
        </>
      </AppModal>
    </div>
  );
};
