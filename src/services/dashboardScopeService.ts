import {
  DatabaseState,
  EmployeeEvent,
  EmployeeObligation,
  GeneratedDocRecord,
  LegalEntity,
  Tab
} from '../types/database';
import {
  collectDeadlineEvents,
  DeadlineEventItem,
  DeadlineEventsSummary,
  summarizeDeadlineEvents
} from './deadlineService';
import {
  evaluateGitReadiness,
  GitReadinessGap,
  GitReadinessReport
} from './gitReadinessService';
import { isEmployeeDismissed, summarizeObligations } from './obligationService';

export type DashboardScope = 'entity' | 'all';

export interface DashboardObligationSummary {
  total: number;
  done: number;
  pending: number;
  skipped: number;
  overdue: number;
  dueSoon: number;
}

export interface DashboardPipelineStage {
  moduleId: string;
  title: string;
  total: number;
  done: number;
  pending: number;
  overdue: number;
}

export interface DashboardEntityMetrics {
  id: string;
  name: string;
  fullName: string;
  inn: string;
  isActive: boolean;
  employeesCount: number;
  dismissedCount: number;
  tabsCount: number;
  rowsCount: number;
  templatesCount: number;
  documentsCount: number;
  deadlines: DeadlineEventsSummary;
  obligations: DashboardObligationSummary;
  readiness: GitReadinessReport;
}

export interface DashboardScopedDoc {
  id: string;
  title: string;
  fileName: string;
  category: string;
  dateFormatted: string;
  createdAt: string;
  entityId: string;
  entityName: string;
}

export interface DashboardGapItem {
  entityId: string;
  entityName: string;
  gap: GitReadinessGap;
}

export interface DashboardScopeMetrics {
  scope: DashboardScope;
  activeEntityId: string;
  /** Metrics for every entity (used both for the switcher and for "all" scope). */
  entities: DashboardEntityMetrics[];
  scopedEntityIds: string[];
  totals: {
    entitiesCount: number;
    employeesCount: number;
    dismissedCount: number;
    tabsCount: number;
    rowsCount: number;
    templatesCount: number;
    documentsCount: number;
    deadlines: DeadlineEventsSummary;
    obligations: DashboardObligationSummary;
    readinessPoints: number;
    readinessMaxPoints: number;
    readinessPercent: number;
    criticalCount: number;
    warningCount: number;
    passedCount: number;
  };
  attentionEvents: DeadlineEventItem[];
  pipeline: DashboardPipelineStage[];
  employeesWithoutPackage: number;
  recentDocs: DashboardScopedDoc[];
  topGaps: DashboardGapItem[];
}

export const DASHBOARD_PIPELINE_STAGES: ReadonlyArray<{ moduleId: string; title: string }> = [
  { moduleId: 'briefings', title: 'Инструктажи' },
  { moduleId: 'training', title: 'Обучение и стажировка' },
  { moduleId: 'medical', title: 'Медосмотры и ПСО' },
  { moduleId: 'ppe', title: 'СИЗ' }
];

const EMPTY_DEADLINES: DeadlineEventsSummary = {
  total: 0,
  overdue: 0,
  dueSoon: 0,
  scheduled: 0,
  completed: 0,
  missingData: 0,
  actionable: 0,
  closedOrMissing: 0
};

function emptyObligations(): DashboardObligationSummary {
  return { total: 0, done: 0, pending: 0, skipped: 0, overdue: 0, dueSoon: 0 };
}

/** Entity slice that also works for the active entity with its unsynced top-level mirrors. */
export function getEntitySlice(state: DatabaseState, entity: LegalEntity): LegalEntity {
  if (entity.id !== state.activeEntityId) return entity;
  return {
    ...entity,
    tabs: state.tabs,
    tags: state.tags,
    templates: state.templates,
    generatedDocs: state.generatedDocs || [],
    employeeObligations: state.employeeObligations || [],
    employeeEvents: state.employeeEvents || [],
    auditLog: state.auditLog ?? entity.auditLog,
    llmLogs: state.llmLogs
  };
}

export function buildEntityDashboardState(state: DatabaseState, entity: LegalEntity): DatabaseState {
  const slice = getEntitySlice(state, entity);
  return {
    ...state,
    activeEntityId: entity.id,
    tabs: slice.tabs,
    tags: slice.tags,
    templates: slice.templates,
    generatedDocs: slice.generatedDocs || [],
    employeeObligations: slice.employeeObligations || [],
    employeeEvents: slice.employeeEvents || [],
    auditLog: slice.auditLog || [],
    llmLogs: slice.llmLogs || []
  };
}

export function summarizeEntityObligations(
  obligations: EmployeeObligation[],
  todayIso: string
): DashboardObligationSummary {
  const summary = summarizeObligations(obligations, todayIso);
  return {
    total: summary.total,
    done: summary.done,
    pending: summary.pending,
    skipped: obligations.filter((item) => item.status === 'skipped').length,
    overdue: summary.overdue,
    dueSoon: summary.dueSoon
  };
}

export function countEmployees(
  employeesTab: Tab | null | undefined,
  employeeEvents: EmployeeEvent[] | undefined
): { active: number; dismissed: number } {
  if (!employeesTab) return { active: 0, dismissed: 0 };
  const active = employeesTab.rows.filter(
    (row) => !isEmployeeDismissed(employeeEvents || [], row.id, row)
  ).length;
  return { active, dismissed: employeesTab.rows.length - active };
}

function emptyEntityMetrics(entity: LegalEntity, isActive: boolean, readiness: GitReadinessReport): DashboardEntityMetrics {
  return {
    id: entity.id,
    name: entity.profile?.shortName?.trim() || entity.profile?.fullName?.trim() || entity.id,
    fullName: entity.profile?.fullName || '',
    inn: entity.profile?.inn || '',
    isActive,
    employeesCount: 0,
    dismissedCount: 0,
    tabsCount: 0,
    rowsCount: 0,
    templatesCount: 0,
    documentsCount: 0,
    deadlines: { ...EMPTY_DEADLINES },
    obligations: emptyObligations(),
    readiness
  };
}

function sumDeadlineSummaries(items: DeadlineEventsSummary[]): DeadlineEventsSummary {
  return items.reduce<DeadlineEventsSummary>(
    (acc, item) => ({
      total: acc.total + item.total,
      overdue: acc.overdue + item.overdue,
      dueSoon: acc.dueSoon + item.dueSoon,
      scheduled: acc.scheduled + item.scheduled,
      completed: acc.completed + item.completed,
      missingData: acc.missingData + item.missingData,
      actionable: acc.actionable + item.actionable,
      closedOrMissing: acc.closedOrMissing + item.closedOrMissing
    }),
    { ...EMPTY_DEADLINES }
  );
}

function sumObligations(items: DashboardObligationSummary[]): DashboardObligationSummary {
  return items.reduce<DashboardObligationSummary>(
    (acc, item) => ({
      total: acc.total + item.total,
      done: acc.done + item.done,
      pending: acc.pending + item.pending,
      skipped: acc.skipped + item.skipped,
      overdue: acc.overdue + item.overdue,
      dueSoon: acc.dueSoon + item.dueSoon
    }),
    emptyObligations()
  );
}

function eventDays(event: DeadlineEventItem): number {
  const days = event.evaluation.daysRemaining ?? event.evaluation.calendarDaysRemaining;
  return typeof days === 'number' ? days : Number.MAX_SAFE_INTEGER;
}

/**
 * Pure dashboard aggregation. "entity" scopes every total to the active legal entity;
 * "all" sums KPI/deadlines/obligations/readiness across every legal entity. Shared
 * normative documents are not part of these totals, so nothing is double counted.
 */
export function buildDashboardScopeMetrics(
  state: DatabaseState,
  todayIso: string,
  scope: DashboardScope = 'entity',
  precomputedEvents?: DeadlineEventItem[]
): DashboardScopeMetrics {
  const allEvents = precomputedEvents || collectDeadlineEvents(state, { todayIso });
  const entities = Array.isArray(state.entities) ? state.entities : [];
  const activeEntityId = entities.some((entity) => entity.id === state.activeEntityId)
    ? state.activeEntityId
    : entities[0]?.id || state.activeEntityId;

  const metrics: DashboardEntityMetrics[] = entities.map((entity) => {
    const slice = getEntitySlice(state, entity);
    const entityState = buildEntityDashboardState(state, entity);
    const readiness = evaluateGitReadiness(entityState, todayIso);
    const tabs = Array.isArray(slice.tabs) ? slice.tabs : [];
    const employeesTab =
      tabs.find((tab) => tab.moduleId === 'employees') ||
      tabs.find((tab) => tab.id === 'tab_employees') ||
      null;
    const employment = countEmployees(employeesTab, slice.employeeEvents || []);
    const entityDeadlines = summarizeDeadlineEvents(
      allEvents.filter((event) => event.entityId === entity.id)
    );
    const obligations = summarizeEntityObligations(slice.employeeObligations || [], todayIso);

    return {
      ...emptyEntityMetrics(entity, entity.id === activeEntityId, readiness),
      employeesCount: employment.active,
      dismissedCount: employment.dismissed,
      tabsCount: tabs.length,
      rowsCount: tabs.reduce((sum, tab) => sum + (Array.isArray(tab.rows) ? tab.rows.length : 0), 0),
      templatesCount: (slice.templates || []).length,
      documentsCount: (slice.generatedDocs || []).length,
      deadlines: entityDeadlines,
      obligations
    };
  });

  const scopedEntityIds =
    scope === 'all' ? metrics.map((item) => item.id) : metrics.filter((item) => item.isActive).map((item) => item.id);
  const scopedSet = new Set(scopedEntityIds);
  const scopedMetrics = metrics.filter((item) => scopedSet.has(item.id));
  const scopedEntities = entities.filter((entity) => scopedSet.has(entity.id));

  const deadlines = sumDeadlineSummaries(scopedMetrics.map((item) => item.deadlines));
  const obligations = sumObligations(scopedMetrics.map((item) => item.obligations));
  const readinessPoints = scopedMetrics.reduce((sum, item) => sum + item.readiness.totalPoints, 0);
  const readinessMaxPoints = scopedMetrics.reduce((sum, item) => sum + item.readiness.maxPoints, 0);
  const totalEmployees = scopedMetrics.reduce((sum, item) => sum + item.employeesCount, 0);
  const totalDismissed = scopedMetrics.reduce((sum, item) => sum + item.dismissedCount, 0);

  const attentionEvents = allEvents
    .filter(
      (event) =>
        scopedSet.has(event.entityId) &&
        (event.evaluation.status === 'overdue' || event.evaluation.status === 'due_soon')
    )
    .sort((a, b) => eventDays(a) - eventDays(b) || a.rowIdentifier.localeCompare(b.rowIdentifier, 'ru'));

  const pipeline: DashboardPipelineStage[] = DASHBOARD_PIPELINE_STAGES.map((stage) => {
    const relevant = scopedEntities.flatMap((entity) =>
      (getEntitySlice(state, entity).employeeObligations || []).filter(
        (item) => item.moduleId === stage.moduleId && item.status !== 'skipped'
      )
    );
    return {
      moduleId: stage.moduleId,
      title: stage.title,
      total: relevant.length,
      done: relevant.filter((item) => item.status === 'done').length,
      pending: relevant.filter((item) => item.status === 'pending').length,
      overdue: relevant.filter(
        (item) => item.status === 'pending' && Boolean(item.dueDate) && String(item.dueDate) < todayIso
      ).length
    };
  });

  let employeesWithoutPackage = 0;
  for (const entity of scopedEntities) {
    const slice = getEntitySlice(state, entity);
    const tabs = slice.tabs || [];
    const employeesTab =
      tabs.find((tab) => tab.moduleId === 'employees') ||
      tabs.find((tab) => tab.id === 'tab_employees') ||
      null;
    if (!employeesTab) continue;
    const employeeIdsWithPackage = new Set(
      (slice.employeeObligations || []).map((item) => item.employeeRowId)
    );
    employeesWithoutPackage += employeesTab.rows.filter(
      (row) =>
        !isEmployeeDismissed(slice.employeeEvents || [], row.id, row) &&
        !employeeIdsWithPackage.has(row.id)
    ).length;
  }

  const docs: DashboardScopedDoc[] = scopedEntities
    .flatMap((entity) => {
      const slice = getEntitySlice(state, entity);
      const entityName =
        entity.profile?.shortName?.trim() || entity.profile?.fullName?.trim() || entity.id;
      return (slice.generatedDocs || []).map((doc: GeneratedDocRecord) => ({
        id: doc.id,
        title: doc.title || doc.fileName,
        fileName: doc.fileName,
        category: doc.category,
        dateFormatted: doc.dateFormatted,
        createdAt: doc.createdAt,
        entityId: entity.id,
        entityName
      }));
    })
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, 5);

  const severityRank: Record<string, number> = { critical: 0, warning: 1, info: 2 };
  const topGaps: DashboardGapItem[] = scopedMetrics
    .flatMap((metricsItem) => {
      const entity = entities.find((candidate) => candidate.id === metricsItem.id);
      if (!entity) return [];
      return evaluateGitReadiness(buildEntityDashboardState(state, entity), todayIso).gaps.map((gap) => ({
        entityId: metricsItem.id,
        entityName: metricsItem.name,
        gap
      }));
    })
    .sort(
      (a, b) =>
        (severityRank[a.gap.severity] ?? 9) - (severityRank[b.gap.severity] ?? 9) ||
        a.entityName.localeCompare(b.entityName, 'ru')
    )
    .slice(0, 4);

  return {
    scope,
    activeEntityId,
    entities: metrics,
    scopedEntityIds,
    totals: {
      entitiesCount: scopedMetrics.length,
      employeesCount: totalEmployees,
      dismissedCount: totalDismissed,
      tabsCount: scopedMetrics.reduce((sum, item) => sum + item.tabsCount, 0),
      rowsCount: scopedMetrics.reduce((sum, item) => sum + item.rowsCount, 0),
      templatesCount: scopedMetrics.reduce((sum, item) => sum + item.templatesCount, 0),
      documentsCount: scopedMetrics.reduce((sum, item) => sum + item.documentsCount, 0),
      deadlines,
      obligations,
      readinessPoints,
      readinessMaxPoints,
      readinessPercent: readinessMaxPoints > 0 ? Math.round((readinessPoints / readinessMaxPoints) * 100) : 0,
      criticalCount: scopedMetrics.reduce((sum, item) => sum + item.readiness.criticalCount, 0),
      warningCount: scopedMetrics.reduce((sum, item) => sum + item.readiness.warningCount, 0),
      passedCount: scopedMetrics.reduce((sum, item) => sum + item.readiness.passedCount, 0)
    },
    attentionEvents,
    pipeline,
    employeesWithoutPackage,
    recentDocs: docs,
    topGaps
  };
}
