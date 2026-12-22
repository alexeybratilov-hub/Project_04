import { describe, expect, it } from 'vitest';
import { INITIAL_DATABASE_STATE } from '../../data/initialDatabase';
import type { DatabaseState, EmployeeObligation, LegalEntity, Row } from '../../types/database';
import { buildDashboardScopeMetrics, countEmployees, summarizeEntityObligations } from '../dashboardScopeService';

function cloneState(): DatabaseState {
  return JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE)) as DatabaseState;
}

function obligation(
  id: string,
  employeeRowId: string,
  moduleId: string,
  status: EmployeeObligation['status'],
  dueDate?: string
): EmployeeObligation {
  return {
    id,
    employeeRowId,
    moduleId,
    requirementId: 'req_test',
    title: 'Тестовое требование',
    kind: 'deadline',
    status,
    dueDate,
    createdAt: '2026-01-01T00:00:00.000Z'
  };
}

function employeesTabOf(entity: LegalEntity) {
  return entity.tabs.find((tab) => tab.moduleId === 'employees') || entity.tabs.find((tab) => tab.id === 'tab_employees')!;
}

function addSecondEntity(state: DatabaseState): LegalEntity {
  const second = JSON.parse(JSON.stringify(state.entities[0])) as LegalEntity;
  second.id = 'entity_second';
  second.profile = {
    ...second.profile,
    shortName: 'ООО «Второе»',
    fullName: 'Общество с ограниченной ответственностью «Второе»',
    inn: '7700000002'
  };
  second.employeeObligations = [];
  second.employeeEvents = [];
  second.generatedDocs = [];
  state.entities.push(second);
  return second;
}

describe('dashboardScopeMetrics', () => {
  it('entity scope returns only the active entity while keeping the full entity list', () => {
    const state = cloneState();
    const second = addSecondEntity(state);
    const metrics = buildDashboardScopeMetrics(state, '2026-12-22', 'entity');
    expect(metrics.entities).toHaveLength(2);
    expect(metrics.scopedEntityIds).toEqual([state.activeEntityId]);
    expect(metrics.totals.entitiesCount).toBe(1);
    const active = metrics.entities.find((item) => item.isActive)!;
    expect(metrics.totals.employeesCount).toBe(active.employeesCount);
    expect(metrics.totals.readinessPoints).toBe(active.readiness.totalPoints);
    expect(metrics.entities.find((item) => item.id === second.id)?.isActive).toBe(false);
  });

  it('all scope sums employees, obligations, documents and readiness across entities', () => {
    const state = cloneState();
    const second = addSecondEntity(state);
    const activeTab = state.tabs.find((tab) => tab.moduleId === 'employees')!;
    const secondTab = employeesTabOf(second);
    const activeRowId = activeTab.rows[0].id;
    const secondRowId = 'row_second_1';
    secondTab.rows = [{ ...(secondTab.rows[0] as Row), id: secondRowId }];
    second.employeeObligations = [obligation('obl_2', secondRowId, 'briefings', 'pending', '2020-01-01')];
    const activeObligations = [
      obligation('obl_1', activeRowId, 'briefings', 'pending', '2020-01-01'),
      obligation('obl_2', activeRowId, 'medical', 'done', '2024-01-01')
    ];
    state.employeeObligations = activeObligations;
    state.entities[0].employeeObligations = activeObligations;
    state.entities[0].employeeEvents = [];

    const metrics = buildDashboardScopeMetrics(state, '2026-12-22', 'all');
    const activeMetrics = metrics.entities.find((item) => item.id === state.activeEntityId)!;
    const secondMetrics = metrics.entities.find((item) => item.id === second.id)!;
    expect(metrics.scopedEntityIds).toHaveLength(2);
    expect(metrics.totals.entitiesCount).toBe(2);
    expect(metrics.totals.employeesCount).toBe(metrics.entities.reduce((sum, item) => sum + item.employeesCount, 0));
    expect(metrics.totals.employeesCount).toBeGreaterThan(0);
    expect(metrics.totals.obligations.total).toBe(3);
    expect(metrics.totals.obligations.pending).toBe(2);
    expect(metrics.totals.obligations.overdue).toBe(2);
    expect(metrics.totals.obligations.done).toBe(1);
    expect(metrics.totals.readinessPoints).toBe(activeMetrics.readiness.totalPoints + secondMetrics.readiness.totalPoints);
    expect(metrics.totals.readinessMaxPoints).toBe(activeMetrics.readiness.maxPoints + secondMetrics.readiness.maxPoints);
    expect(metrics.totals.documentsCount).toBe((state.generatedDocs || []).length + (second.generatedDocs || []).length);
    const briefing = metrics.pipeline.find((stage) => stage.moduleId === 'briefings')!;
    expect(briefing.total).toBe(2);
    expect(briefing.overdue).toBe(2);
  });

  it('excludes dismissed employees from the active headcount and counts them separately', () => {
    const state = cloneState();
    const second = addSecondEntity(state);
    const tab = employeesTabOf(second);
    const first = tab.rows[0];
    tab.rows = [
      { ...first, id: 'row_active', emp_status: '' },
      { ...first, id: 'row_dismissed', emp_status: 'Уволен' }
    ];
    second.employeeEvents = [];
    const metrics = buildDashboardScopeMetrics(state, '2026-12-22', 'all');
    const secondMetrics = metrics.entities.find((item) => item.id === second.id)!;
    expect(secondMetrics.employeesCount).toBe(1);
    expect(secondMetrics.dismissedCount).toBe(1);
    expect(countEmployees(tab, [])).toEqual({ active: 1, dismissed: 1 });
    expect(metrics.totals.employeesCount).toBe(metrics.entities.reduce((sum, item) => sum + item.employeesCount, 0));
  });

  it('keeps scoped totals empty-safe for an entity without employees', () => {
    const state = cloneState();
    const second = addSecondEntity(state);
    const tab = employeesTabOf(second);
    tab.rows = [];
    const metrics = buildDashboardScopeMetrics(state, '2026-12-22', 'all');
    const secondMetrics = metrics.entities.find((item) => item.id === second.id)!;
    expect(secondMetrics.employeesCount).toBe(0);
    expect(secondMetrics.dismissedCount).toBe(0);
    expect(secondMetrics.obligations).toEqual(summarizeEntityObligations([], '2026-12-22'));
  });

  it('top gaps and recent documents are scoped', () => {
    const state = cloneState();
    const second = addSecondEntity(state);
    second.generatedDocs = [{
      id: 'doc_second', title: 'Второй документ', fileName: 'second.docx', category: 'Приказы', format: 'docx',
      createdAt: '2026-12-20T10:00:00.000Z', dateFormatted: '20.12.2026', relativePath: 'Приказы/second.docx',
      isArchived: false, sizeFormatted: '1 КБ'
    }];
    const all = buildDashboardScopeMetrics(state, '2026-12-22', 'all');
    expect(all.recentDocs[0]?.id).toBe('doc_second');
    expect(all.recentDocs[0]?.entityId).toBe(second.id);
    const entity = buildDashboardScopeMetrics(state, '2026-12-22', 'entity');
    expect(entity.recentDocs.every((doc) => doc.entityId === state.activeEntityId)).toBe(true);
    expect(all.topGaps.every((item) => all.scopedEntityIds.includes(item.entityId))).toBe(true);
    expect(entity.topGaps.every((item) => item.entityId === state.activeEntityId)).toBe(true);
  });
});
