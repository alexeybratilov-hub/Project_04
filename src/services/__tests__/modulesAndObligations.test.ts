import { describe, it, expect } from 'vitest';
import { INITIAL_DATABASE_STATE } from '../../data/initialDatabase';
import { DEFAULT_INSTALLED_MODULES, MODULE_DEFINITIONS } from '../../data/modules';
import {
  disableModule,
  getInstalledModules,
  getVisibleTabs,
  installModule
} from '../moduleService';
import {
  buildLinkedRow,
  completeObligation,
  detectControlViolations,
  ensureEventObligations,
  ensureHireObligations,
  isEmployeeDismissed,
  removeEventsForEmployees,
  removeObligationsForEmployees,
  resolveEmployeeContext,
  rescheduleObligationsForHireDate,
  skipPendingObligationsForDismissal,
  summarizeObligations,
  syncDeadlineControlFromObligation,
  syncEmployeeObligationsForProfileChange,
  syncObligationsFromDeadlineCell
} from '../obligationService';
import { createIsolatedEmptyEntity } from '../storageService';
import { DatabaseState, Row, Tab } from '../../types/database';

function baseState(): DatabaseState {
  return JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE)) as DatabaseState;
}

const employeesTab = (state: DatabaseState): Tab =>
  state.tabs.find((tab) => tab.moduleId === 'employees') as Tab;

const employeeRow = (overrides?: Partial<Row>): Row => ({
  id: 'row_test_1',
  emp_fio: 'Иванов Иван Иванович',
  emp_tab_num: '0001',
  emp_hire_date: '2026-02-01',
  ...overrides
});

describe('Модульная архитектура этапов', () => {
  it('новая база стартует с двумя базовыми модулями', () => {
    expect(DEFAULT_INSTALLED_MODULES).toEqual(['staffing', 'employees']);
    const state = baseState();
    expect(getInstalledModules(state)).toEqual(['staffing', 'employees']);
    const visible = getVisibleTabs(state).map((tab) => tab.moduleId);
    expect(visible).toEqual(['staffing', 'employees']);
  });

  it('включение модуля добавляет вкладку, шаблоны и видимость', () => {
    const state = baseState();
    const withoutMedical = {
      ...state,
      tabs: state.tabs.filter((tab) => tab.moduleId !== 'medical'),
      templates: state.templates.filter((tpl) => tpl.tabId !== 'tab_med')
    };

    const installed = installModule(withoutMedical, 'medical');
    expect(getInstalledModules(installed)).toContain('medical');
    const medTab = installed.tabs.find((tab) => tab.moduleId === 'medical');
    expect(medTab).toBeTruthy();
    expect(medTab!.columns.length).toBeGreaterThan(0);
    // Канонические ID столбцов сохраняются для корректной привязки тегов
    expect(medTab!.columns.some((col) => col.id === 'med_last_date')).toBe(true);
    expect(medTab!.columns.some((col) => col.id === 'med_worker')).toBe(true);
    const referralTpl = installed.templates.find(
      (tpl) => tpl.id === 'tpl_med_referral' || tpl.builtInId === 'tpl_med_referral'
    );
    expect(referralTpl).toBeTruthy();
    expect(getVisibleTabs(installed).some((tab) => tab.moduleId === 'medical')).toBe(true);
  });

  it('installModule перенастраивает связи и добавляет теги в изолированной организации', () => {
    const base = baseState();
    const isolated = createIsolatedEmptyEntity(base.entities[0].profile);
    const isoState: DatabaseState = {
      ...base,
      activeEntityId: isolated.id,
      entities: [isolated],
      tabs: isolated.tabs,
      tags: isolated.tags,
      templates: isolated.templates,
      settings: { ...base.settings, installedModules: ['staffing', 'employees'] }
    };

    const staffTab = isoState.tabs.find((t) => t.moduleId === 'staffing')!;
    const empTab = isoState.tabs.find((t) => t.moduleId === 'employees')!;

    const withMedical = installModule(isoState, 'medical');
    const medTab = withMedical.tabs.find((t) => t.moduleId === 'medical')!;
    const workerCol = medTab.columns.find((c) => c.id === 'med_worker');
    const posCol = medTab.columns.find((c) => c.id === 'med_pos');
    expect(workerCol?.relation?.masterTabId).toBe(empTab.id);
    expect(posCol?.relation?.masterTabId).toBe(staffTab.id);
    expect(withMedical.tags.some((t) => t.name === '{Дата_последнего_МО}' && t.tabId === medTab.id)).toBe(true);
    expect(withMedical.tags.some((t) => t.name === '{ФИО}' && t.tabId === empTab.id)).toBe(true);
  });

  it('отключение модуля скрывает вкладку, но сохраняет данные', () => {
    const state = baseState();
    const employees = employeesTab(state);
    const withRow = {
      ...state,
      tabs: state.tabs.map((tab) =>
        tab.id === employees.id ? { ...tab, rows: [employeeRow()] } : tab
      )
    };

    const disabled = disableModule(withRow, 'employees');
    expect(getInstalledModules(disabled)).not.toContain('employees');
    expect(getVisibleTabs(disabled).some((tab) => tab.moduleId === 'employees')).toBe(false);
    const stored = disabled.tabs.find((tab) => tab.moduleId === 'employees');
    expect(stored?.rows).toHaveLength(1);
  });

  it('все объявленные модули имеют корректный tabId и описание', () => {
    MODULE_DEFINITIONS.forEach((module) => {
      expect(module.tabId.startsWith('tab_')).toBe(true);
      expect(module.description.length).toBeGreaterThan(20);
    });
  });
});

describe('Движок обязательств', () => {
  it('при приёме создаёт полный пакет по матрице требований (независимо от модулей)', () => {
    const obligations = ensureHireObligations([], {
      employeeRowId: 'row_test_1',
      hireDateIso: '2026-02-01',
      createdAt: '2026-02-01T00:00:00.000Z'
    });

    // employees: приказ; briefings: вводный, первичный, проверка знаний, повторный;
    // medical: направление, периодический; ppe: карточка
    expect(obligations).toHaveLength(8);
    expect(new Set(obligations.map((item) => item.moduleId))).toEqual(
      new Set(['employees', 'briefings', 'medical', 'ppe'])
    );
    const intro = obligations.find((item) => item.requirementId === 'briefing_intro');
    expect(intro?.dueDate).toBe('2026-02-01');
    const initial = obligations.find((item) => item.requirementId === 'briefing_initial');
    expect(initial?.dueDate).toBe('2026-03-03');
    const med = obligations.find((item) => item.requirementId === 'med_referral');
    expect(med?.templateId).toBe('tpl_med_referral');
    expect(med?.periodicityMonths).toBe(12);
  });

  it('повторный расчёт идемпотентен', () => {
    const params = {
      employeeRowId: 'row_test_1',
      hireDateIso: '2026-02-01',
    };
    const first = ensureHireObligations([], params);
    const second = ensureHireObligations(first, params);
    expect(second).toHaveLength(first.length);
    expect(second).toEqual(first);
  });

  it('выполнение периодического требования создаёт следующее', () => {
    const obligations = ensureHireObligations([], {
      employeeRowId: 'row_test_1',
      hireDateIso: '2026-02-01',
    });
    const referral = obligations.find((item) => item.requirementId === 'med_referral');
    expect(referral).toBeTruthy();

    const completed = completeObligation(obligations, referral!.id, '2026-02-10');
    const done = completed.find((item) => item.id === referral!.id);
    expect(done?.status).toBe('done');
    expect(done?.completedAt).toBe('2026-02-10');

    const next = completed.find(
      (item) => item.requirementId === 'med_referral' && item.id !== referral!.id
    );
    expect(next?.status).toBe('pending');
    expect(next?.dueDate).toBe('2027-02-10');
  });

  it('изменение даты приёма сдвигает незакрытые сроки и не трогает выполненные', () => {
    let obligations = ensureHireObligations([], {
      employeeRowId: 'row_test_1',
      hireDateIso: '2026-02-01',
    });
    const initial = obligations.find((item) => item.requirementId === 'briefing_initial')!;
    obligations = completeObligation(obligations, initial.id, '2026-02-05');

    const rescheduled = rescheduleObligationsForHireDate(obligations, 'row_test_1', '2026-04-01');
    const intro = rescheduled.find((item) => item.requirementId === 'briefing_intro')!;
    expect(intro.dueDate).toBe('2026-04-01');
    const done = rescheduled.find((item) => item.id === initial.id)!;
    expect(done.dueDate).toBe(initial.dueDate);
  });

  it('сводка считает просрочки и ближайшие сроки', () => {
    const obligations = ensureHireObligations([], {
      employeeRowId: 'row_test_1',
      hireDateIso: '2026-01-01',
    });
    const summary = summarizeObligations(obligations, '2026-02-20');
    expect(summary.total).toBe(obligations.length);
    expect(summary.overdue).toBeGreaterThan(0);
    expect(summary.nearestDueDate).toBe('2026-01-01');
  });

  it('контрольная точка срабатывает, когда документ не оформлен к сроку', () => {
    const obligations = ensureHireObligations([], {
      employeeRowId: 'row_test_1',
      hireDateIso: '2026-01-01',
    });
    const violations = detectControlViolations(
      obligations,
      [{ row: employeeRow(), tab: undefined }],
      '2026-02-20'
    );
    expect(violations.length).toBeGreaterThan(0);
    expect(violations[0].employeeRowId).toBe('row_test_1');
    expect(violations.every((item) => item.reason.includes('срок'))).toBe(true);
  });

  it('строка модуля создаётся со связью на работника, должность и датой приёма', () => {
    const state = baseState();
    const employees = employeesTab(state);
    const medTab = state.tabs.find((tab) => tab.moduleId === 'medical') as Tab;
    const row = employeeRow({ emp_pos: 'Электрогазосварщик 5 разряда' });

    const linked = buildLinkedRow(medTab, employees, row, '2026-02-01', state.tabs);
    const employeeLinkColumns = medTab.columns.filter(
      (col) => col.relation?.masterTabId === employees.id
    );
    expect(employeeLinkColumns.length).toBeGreaterThan(0);
    employeeLinkColumns.forEach((col) => {
      expect(linked[col.id]).toBe('Иванов Иван Иванович');
    });
    expect(linked.med_pos).toBe('Электрогазосварщик 5 разряда');
    const dateColumn = medTab.columns.find((col) => col.type === 'date');
    if (dateColumn) {
      expect(linked[dateColumn.id]).toBe('2026-02-01');
    }
  });
});

describe('События жизненного цикла', () => {
  const makeEvent = (type: any, date: string, id = 'evt_1') => ({
    id,
    employeeRowId: 'row_test_1',
    type,
    date,
    createdAt: '2026-02-01T00:00:00.000Z'
  });

  it('перевод создаёт приказ, внеплановый инструктаж и проверку знаний', () => {
    const obligations = ensureEventObligations([], {
      employeeRowId: 'row_test_1',
      event: makeEvent('transfer', '2026-05-10')
    });
    expect(obligations).toHaveLength(3);
    const ids = obligations.map((item) => item.requirementId).sort();
    expect(ids).toEqual(['transfer_briefing', 'transfer_knowledge', 'transfer_order']);
    const order = obligations.find((item) => item.requirementId === 'transfer_order');
    expect(order?.dueDate).toBe('2026-05-10');
    expect(order?.eventId).toBe('evt_1');
    expect(order?.eventType).toBe('transfer');
  });

  it('увольнение создаёт приказ, возврат СИЗ и закрытие карточки', () => {
    const obligations = ensureEventObligations([], {
      employeeRowId: 'row_test_1',
      event: makeEvent('dismissal', '2026-06-01', 'evt_2')
    });
    expect(obligations.map((item) => item.requirementId).sort()).toEqual([
      'dismissal_order',
      'personal_card_close',
      'ppe_return'
    ]);
  });

  it('несчастный случай даёт акт, расследование и внеплановый инструктаж', () => {
    const obligations = ensureEventObligations([], {
      employeeRowId: 'row_test_1',
      event: makeEvent('incident', '2026-07-01', 'evt_3')
    });
    expect(obligations.map((item) => item.requirementId).sort()).toEqual([
      'incident_act',
      'incident_briefing',
      'incident_investigation'
    ]);
    const act = obligations.find((item) => item.requirementId === 'incident_act');
    expect(act?.dueDate).toBe('2026-07-02');
  });

  it('повторное событие того же типа не дублирует требования в рамках события, но создаёт новый пакет', () => {
    const first = ensureEventObligations([], {
      employeeRowId: 'row_test_1',
      event: makeEvent('transfer', '2026-05-10', 'evt_1')
    });
    const sameAgain = ensureEventObligations(first, {
      employeeRowId: 'row_test_1',
      event: makeEvent('transfer', '2026-05-10', 'evt_1')
    });
    expect(sameAgain).toHaveLength(first.length);

    const second = ensureEventObligations(sameAgain, {
      employeeRowId: 'row_test_1',
      event: makeEvent('transfer', '2026-09-01', 'evt_4')
    });
    expect(second.length).toBe(first.length * 2);
  });
});

describe('Матрица требований: должность и класс условий труда', () => {
  it('обучение руководителей добавляется только для руководящих должностей', () => {
    const worker = ensureHireObligations([], {
      employeeRowId: 'row_worker',
      hireDateIso: '2026-02-01',
      context: { positionTitle: 'Слесарь-ремонтник', soutClass: '3.1' }
    });
    expect(worker.some((item) => item.requirementId === 'manager_training')).toBe(false);

    const manager = ensureHireObligations([], {
      employeeRowId: 'row_manager',
      hireDateIso: '2026-02-01',
      context: { positionTitle: 'Начальник участка', soutClass: '2.0' }
    });
    const training = manager.find((item) => item.requirementId === 'manager_training');
    expect(training).toBeTruthy();
    expect(training?.periodicityMonths).toBe(36);
  });

  it('периодичность медосмотра зависит от класса условий труда', () => {
    const office = ensureHireObligations([], {
      employeeRowId: 'row_office',
      hireDateIso: '2026-02-01',
      context: { positionTitle: 'Менеджер', soutClass: '2.0' }
    });
    const hazardous = ensureHireObligations([], {
      employeeRowId: 'row_hazard',
      hireDateIso: '2026-02-01',
      context: { positionTitle: 'Сварщик', soutClass: '3.2' }
    });

    expect(office.find((item) => item.requirementId === 'med_referral')?.periodicityMonths).toBe(24);
    expect(
      hazardous.find((item) => item.requirementId === 'med_referral')?.periodicityMonths
    ).toBe(12);
  });

  it('класс условий труда берётся из штатного расписания по полю emp_pos и legacy emp_position', () => {
    const state = baseState();
    const rowEmpPos = { ...employeeRow(), emp_pos: 'Электрогазосварщик 5 разряда' };
    const ctxPrimary = resolveEmployeeContext(state.tabs, rowEmpPos);
    expect(ctxPrimary.positionTitle).toBe('Электрогазосварщик 5 разряда');
    expect(ctxPrimary.soutClass).toBe('3.2');

    const rowLegacy = { ...employeeRow(), emp_position: 'Электрогазосварщик 5 разряда' };
    const ctxLegacy = resolveEmployeeContext(state.tabs, rowLegacy);
    expect(ctxLegacy.positionTitle).toBe('Электрогазосварщик 5 разряда');
    expect(ctxLegacy.soutClass).toBe('3.2');
  });

  it('синхронизирует обязательства при смене должности и удаляет осиротевшие записи при удалении работника', () => {
    const initial = ensureHireObligations([], {
      employeeRowId: 'row_sync_1',
      hireDateIso: '2026-02-01',
      context: { positionTitle: 'Кладовщик', soutClass: '2.0' }
    });
    expect(initial.some((o) => o.requirementId === 'manager_training')).toBe(false);
    expect(initial.find((o) => o.requirementId === 'med_referral')?.periodicityMonths).toBe(24);

    // Повышение до начальника с вредными условиями 3.2
    const promoted = syncEmployeeObligationsForProfileChange(initial, {
      employeeRowId: 'row_sync_1',
      hireDateIso: '2026-02-01',
      context: { positionTitle: 'Начальник цеха', soutClass: '3.2' }
    });
    expect(promoted.some((o) => o.requirementId === 'manager_training')).toBe(true);
    expect(promoted.find((o) => o.requirementId === 'med_referral')?.periodicityMonths).toBe(12);

    // Удаление работника очищает обязательства и события
    const remainingObl = removeObligationsForEmployees(promoted, ['row_sync_1']);
    expect(remainingObl).toHaveLength(0);
    const remainingEvents = removeEventsForEmployees(
      [{ id: 'e1', employeeRowId: 'row_sync_1', type: 'transfer', date: '2026-03-01', createdAt: '' }],
      ['row_sync_1']
    );
    expect(remainingEvents).toHaveLength(0);
  });

  it('связка Должность → Факторы 29н → Нормы СИЗ 766н автозаполняет медосмотр и карточку СИЗ', () => {
    const state = baseState();
    const employees = employeesTab(state);
    const medTab = state.tabs.find((tab) => tab.moduleId === 'medical') as Tab;
    const sizTab = state.tabs.find((tab) => tab.moduleId === 'ppe') as Tab;
    const welderRow = employeeRow({ emp_pos: 'Электрогазосварщик 5 разряда' });

    const ctx = resolveEmployeeContext(state.tabs, welderRow);
    expect(ctx.factorCode29n).toBe('1.1.4');
    expect(ctx.harmfulFactor).toContain('сварочный аэрозоль');
    expect(ctx.defaultPpe?.name).toContain('Костюм сварщика');
    expect(ctx.defaultPpe?.wearMonths).toBe(12);

    const medRow = buildLinkedRow(medTab, employees, welderRow, '2026-02-01', state.tabs);
    expect(medRow.med_factor).toContain('сварочный аэрозоль');
    expect(medRow.med_last_date).toBe('2026-02-01');
    expect(medRow.med_next_date).toBe('2027-02-01');

    const sizRow = buildLinkedRow(sizTab, employees, welderRow, '2026-02-01', state.tabs);
    expect(sizRow.siz_item).toContain('Костюм сварщика');
    expect(sizRow.siz_unit).toBe('комплект');
    expect(sizRow.siz_norm).toBe(1);
    expect(sizRow.siz_wear_months).toBe(12);
    expect(sizRow.siz_next_date).toBe('2027-02-01');
  });
});

describe('P0: увольнение, контрольные точки и двусторонняя синхронизация сроков', () => {
  it('skipPendingObligationsForDismissal переводит старые pending в skipped, но сохраняет пакет самого увольнения', () => {
    const hire = ensureHireObligations([], {
      employeeRowId: 'row_emp_dismiss',
      hireDateIso: '2026-01-10'
    });
    const withDismissal = ensureEventObligations(hire, {
      employeeRowId: 'row_emp_dismiss',
      event: {
        id: 'evt_dismiss_1',
        employeeRowId: 'row_emp_dismiss',
        type: 'dismissal',
        date: '2026-05-01',
        createdAt: '2026-05-01T00:00:00.000Z'
      }
    });

    const skipped = skipPendingObligationsForDismissal(
      withDismissal,
      'row_emp_dismiss',
      'evt_dismiss_1'
    );

    const oldHireItems = skipped.filter((o) => !o.eventId);
    expect(oldHireItems.every((o) => o.status === 'skipped')).toBe(true);
    const dismissalItems = skipped.filter((o) => o.eventId === 'evt_dismiss_1');
    expect(dismissalItems).toHaveLength(3);
    expect(dismissalItems.every((o) => o.status === 'pending')).toBe(true);
  });

  it('isEmployeeDismissed распознаёт статус emp_status="Уволен", а detectControlViolations исключает уволенных', () => {
    const obligations = ensureHireObligations([], {
      employeeRowId: 'row_emp_fired',
      hireDateIso: '2026-01-01'
    });
    const firedRow = employeeRow({ id: 'row_emp_fired', emp_status: 'Уволен' });
    expect(isEmployeeDismissed([], 'row_emp_fired', firedRow)).toBe(true);

    const violationsByStatus = detectControlViolations(
      obligations,
      [{ row: firedRow, tab: undefined }],
      '2026-02-20'
    );
    expect(violationsByStatus).toHaveLength(0);

    const activeRow = employeeRow({ id: 'row_emp_fired', emp_status: 'Работает' });
    const violationsByEvent = detectControlViolations(
      obligations,
      [{ row: activeRow, tab: undefined }],
      '2026-02-20',
      {
        events: [
          {
            id: 'evt_d',
            employeeRowId: 'row_emp_fired',
            type: 'dismissal',
            date: '2026-02-01',
            createdAt: ''
          }
        ]
      }
    );
    expect(violationsByEvent).toHaveLength(0);
  });

  it('syncDeadlineControlFromObligation и syncObligationsFromDeadlineCell синхронизируют статус в обе стороны', () => {
    const state = baseState();
    const baseMedTab = state.tabs.find((t) => t.moduleId === 'medical') as Tab;
    const deadlineColId = 'med_deadline_ctrl';
    const medTab: Tab = {
      ...baseMedTab,
      columns: [
        ...baseMedTab.columns,
        {
          id: deadlineColId,
          name: 'Контроль срока МО',
          type: 'deadline_control',
          deadlineConfig: {
            periodicityValue: 365,
            periodicityUnit: 'days',
            warningValue: 14,
            warningDayType: 'calendar'
          }
        }
      ]
    };
    const deadlineCol = medTab.columns.find((c) => c.id === deadlineColId)!;

    const linkedRow: Row = {
      id: 'row_med_sync_1',
      med_worker: 'Иванов Иван Иванович',
      [deadlineCol.id]: {
        actualDate: '2026-01-10',
        manualNextDate: '2027-01-10'
      }
    };
    const tabsWithMed: Tab[] = state.tabs.map((t) =>
      t.id === medTab.id ? { ...medTab, rows: [linkedRow] } : t
    );

    const obligations = ensureHireObligations([], {
      employeeRowId: 'row_test_1',
      hireDateIso: '2026-01-10'
    }).map((o) =>
      o.moduleId === 'medical' && o.requirementId === 'med_referral'
        ? { ...o, linkedRowId: 'row_med_sync_1' }
        : o
    );
    const medObl = obligations.find((o) => o.requirementId === 'med_referral')!;

    const tabsCompleted = syncDeadlineControlFromObligation(
      tabsWithMed,
      medObl,
      'complete',
      '2026-03-15'
    );
    const updatedMedRow = tabsCompleted
      .find((t) => t.id === medTab.id)!
      .rows.find((r) => r.id === 'row_med_sync_1')!;
    expect((updatedMedRow[deadlineCol!.id] as any).actualDate).toBe('2026-03-15');

    const tabsReopened = syncDeadlineControlFromObligation(
      tabsCompleted,
      { ...medObl, completedAt: '2026-03-15' },
      'reopen'
    );
    const reopenedMedRow = tabsReopened
      .find((t) => t.id === medTab.id)!
      .rows.find((r) => r.id === 'row_med_sync_1')!;
    expect((reopenedMedRow[deadlineCol!.id] as any).actualDate).toBeUndefined();

    // Обратная синхронизация: из таблицы deadline_control (без linkedRowId, через связь ФИО работника)
    const empTab = employeesTab(state);
    const tabsWithEmpAndMed = tabsWithMed.map((t) =>
      t.id === empTab.id ? { ...t, rows: [employeeRow({ id: 'row_test_1' })] } : t
    );
    const unlinkedObls = obligations.map((o) =>
      o.id === medObl.id ? { ...o, linkedRowId: undefined } : o
    );
    const syncedBack = syncObligationsFromDeadlineCell({
      obligations: unlinkedObls,
      tabs: tabsWithEmpAndMed,
      tabId: medTab.id,
      rowId: 'row_med_sync_1',
      completedAtIso: '2026-04-20'
    });
    const completedMedObl = syncedBack.find((o) => o.id === medObl.id)!;
    expect(completedMedObl.status).toBe('done');
    expect(completedMedObl.completedAt).toBe('2026-04-20');
    expect(completedMedObl.linkedRowId).toBe('row_med_sync_1');
    // Должно создаться ровно одно следующее периодическое обязательство
    const nextMedObl = syncedBack.find(
      (o) => o.requirementId === 'med_referral' && o.id !== medObl.id
    );
    expect(nextMedObl?.status).toBe('pending');
  });
});
