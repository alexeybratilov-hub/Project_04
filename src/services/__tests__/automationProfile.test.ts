import { describe, expect, it } from 'vitest';
import { INITIAL_DATABASE_STATE } from '../../data/initialDatabase';
import type { DatabaseState, Row } from '../../types/database';
import {
  buildAutomationTagValues,
  calculateTenureYears,
  normalizeTagLookupKey
} from '../templateContextService';
import { obligationService } from '../obligationService';
import { createRowTagResolver } from '../documentGenerator';
import { BUILT_IN_TEMPLATES } from '../../data/builtInTemplates';
import { base64ToArrayBuffer } from '../docxTemplateService';
import { documentGenerator } from '../documentGenerator';
import { parseAutomationImportWorkbook, applyAutomationImport } from '../automationImportService';
import { buildXlsxArrayBuffer } from '../ooxmlWorkbookService';
import { normalizeDatabaseState } from '../storageService';
import { integrityService } from '../integrityService';

function cloneState(): DatabaseState {
  return JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE)) as DatabaseState;
}

function makeProfileFixture(): { state: DatabaseState; employeesTab: DatabaseState['tabs'][number]; row: Row } {
  const state = cloneState();
  state.settings = { ...state.settings, installedModules: ['staffing', 'employees', 'training'], deadlineSettings: { holidays: [] } };
  const positionsTab = state.tabs.find((t) => t.moduleId === 'staffing')!;
  const employeesTab = state.tabs.find((t) => t.moduleId === 'employees')!;
  positionsTab.rows.push({
    id: 'pos_fixture', pos_title: 'Оператор тестовый', pos_dept: 'Тестовый отдел', pos_category: 'Рабочий',
    pos_eb_group: '3', pos_briefing_program: 'Программа вводного обучения',
    pos_internship_program: 'Программа стажировки оператора', pos_harmfulness: '9',
    pos_med_periodicity: '1 раз в 2 года', pos_psych: '11', pos_sout_card: '12026', pos_risk_card: '1-R'
  });
  employeesTab.rows = [{
    id: 'row_fixture', emp_list_no: 77, emp_fio: 'Тестов Иван Иванович', emp_pos: 'Оператор тестовый',
    emp_dept: 'Тестовый отдел', emp_hire_date: '2026-11-10', emp_birth_date: '2004-04-24',
    emp_manager: 'Руководитель тестового отдела Петров Пётр Петрович', emp_snils: '123-456-789 00',
    emp_phone: '+7 900 000-00-00', emp_gender: 'муж', emp_briefing_date: '2026-11-11',
    emp_knowledge_check: 'да', emp_med_type: 'периодический', emp_pso: 'да',
    emp_med_referral_date: '2026-11-10', emp_med_exam_date: '2026-11-12', emp_eb_group: '3'
  }];
  return { state, employeesTab, row: employeesTab.rows[0] };
}

describe('АВТОМАТИЗАЦИЯ: алиасы тегов и вычисляемые значения', () => {
  it('нормализует {{ФИО}}, {фио} и пробелы в именах', () => {
    expect(normalizeTagLookupKey('{{ФИО}}')).toBe('фио');
    expect(normalizeTagLookupKey('{фио}')).toBe('фио');
    expect(normalizeTagLookupKey('{{ программа   стажировки }}')).toBe('программа_стажировки');
    expect(normalizeTagLookupKey('{{ПРИЁМ}}')).toBe('прием');
  });

  it('считает полные годы стажа и рабочий день стажировки', () => {
    expect(calculateTenureYears('2026-11-10', '2026-12-22')).toBe(0);
    expect(calculateTenureYears('2025-11-10', '2026-11-10')).toBe(1);
    expect(calculateTenureYears('2025-11-11', '2026-11-10')).toBe(0);
    const { state, employeesTab, row } = makeProfileFixture();
    const values = buildAutomationTagValues(row, employeesTab, state.tabs, { todayIso: '2026-12-22' });
    expect(values['№']).toBe('77');
    expect(values['фио']).toBe('Тестов Иван Иванович');
    expect(values['прием']).toBe('10.11.2026');
    expect(values['дата_стажировки']).toBe('11.11.2026');
    expect(values['стаж']).toBe('0');
    expect(values['видмо']).toBe('периодический');
    expect(values['программа_инструктажа']).toBe('Программа вводного обучения');
    expect(values['программа_стажировки']).toBe('Программа стажировки оператора');
    expect(values['факторы']).toBe('9');
    expect(values['соут']).toBe('12026');
    expect(values['риск']).toBe('1-R');
    expect(values['пол']).toBe('муж');
    expect(values['снилс']).toBe('123-456-789 00');
  });

  it('поддерживает двойные и одинарные скобки в резолвере шаблонов', () => {
    const { state, employeesTab, row } = makeProfileFixture();
    const resolver = createRowTagResolver(row, employeesTab, state.tabs, state.tags, state.entities[0].profile, { todayIso: '2026-12-22' });
    expect(resolver.resolveTag('{{ФИО}}')).toMatchObject({ known: true, value: 'Тестов Иван Иванович' });
    expect(resolver.resolveTag('{{фио}}')).toMatchObject({ known: true, value: 'Тестов Иван Иванович' });
    expect(resolver.resolveTag('{{ дата стажировки }}')).toMatchObject({ known: true, value: '11.11.2026' });
    expect(resolver.resolveTag('{{несуществующий}}').known).toBe(false);
    expect(resolver.resolveTag('{ФИО}')).toMatchObject({ known: true, value: 'Тестов Иван Иванович' });
  });

  it('алиасы работают для строки вкладки «Обучение и стажировка» через связанного сотрудника', () => {
    const { state, row } = makeProfileFixture();
    const trainingTab = state.tabs.find((t) => t.moduleId === 'training')!;
    expect(trainingTab).toBeTruthy();
    const trainingRow: Row = {
      id: 'trn_test', trn_worker: row.emp_fio, trn_kind: 'Стажировка', trn_mentor: 'Наставник Другой',
      trn_program: 'Программа стажировки оператора', trn_start_date: '2026-11-10', trn_end_date: '2026-11-11'
    };
    trainingTab.rows = [trainingRow];
    const values = buildAutomationTagValues(trainingRow, trainingTab, state.tabs, { todayIso: '2026-12-22' });
    expect(values['фио']).toBe(row.emp_fio);
    expect(values['прием']).toBe('10.11.2026');
    expect(values['руководитель']).toContain('Руководитель тестового отдела');
    expect(values['руководитель']).not.toContain('Наставник');
    expect(values['дата_стажировки']).toBe('11.11.2026');
    expect(values['программа_стажировки']).toBe('Программа стажировки оператора');
    const tpl = BUILT_IN_TEMPLATES.find((t) => t.id === 'tpl_auto_internship_order')!;
    const rendered = documentGenerator.renderDocxFromBuffer(
      tpl, base64ToArrayBuffer(tpl.dataBase64!), trainingRow, trainingTab, state.tabs, state.tags,
      state.entities[0].profile, { todayIso: '2026-12-22' }
    );
    expect(rendered.unknownTags).toEqual([]);
    expect(rendered.emptyRowTags).toEqual([]);
    expect(rendered.previewText).toContain('10.11.2026');
    expect(rendered.previewText).toContain('Тестов Иван Иванович');
    expect(rendered.fileName).toContain('77_СЛ_');
  });

  it('встраивает DOCX-шаблон СЛ из АВТОМАТИЗАЦИЯ и заполняет даты/профиль без неизвестных тегов', () => {
    const { state, employeesTab, row } = makeProfileFixture();
    const tpl = BUILT_IN_TEMPLATES.find((t) => t.id === 'tpl_auto_internship_order')!;
    expect(tpl?.dataBase64).toBeTruthy();
    const rendered = documentGenerator.renderDocxFromBuffer(
      tpl,
      base64ToArrayBuffer(tpl.dataBase64!),
      row,
      employeesTab,
      state.tabs,
      state.tags,
      state.entities[0].profile,
      { todayIso: '2026-12-22' }
    );
    expect(rendered.unknownTags).toEqual([]);
    expect(rendered.emptyRowTags).toEqual([]);
    expect(rendered.previewText).toContain('10.11.2026');
    expect(rendered.previewText).toContain('11.11.2026');
    expect(rendered.previewText).toContain('Тестов Иван Иванович');
    expect(rendered.previewText).toContain('Программа стажировки оператора');
    expect(rendered.previewText).not.toContain('{{');
    expect(rendered.fileName).toContain('77_СЛ_');
  });
});

describe('АВТОМАТИЗАЦИЯ: профиль должности и обязательства', () => {
  it('читает профиль должности в контекст сотрудника', () => {
    const { state, row } = makeProfileFixture();
    const ctx = obligationService.resolveEmployeeContext(state.tabs, row);
    expect(ctx.internshipProgram).toBe('Программа стажировки оператора');
    expect(ctx.briefingProgram).toBe('Программа вводного обучения');
    expect(ctx.psychCode).toBe('11');
    expect(ctx.medPeriodicityMonths).toBe(24);
    expect(ctx.harmfulness).toBe('9');
    expect(ctx.soutCard).toBe('12026');
    expect(ctx.riskCard).toBe('1-R');
  });

  it('создаёт стажировку и ПСО только при заполненном профиле и учитывает периодичность МО 24 мес.', () => {
    const { state, row } = makeProfileFixture();
    const ctx = obligationService.resolveEmployeeContext(state.tabs, row);
    const created = obligationService.ensureHireObligations([], {
      employeeRowId: 'row_fixture', hireDateIso: '2026-11-10', context: ctx, createdAt: '2026-11-10T00:00:00.000Z'
    });
    const internship = created.find((o) => o.requirementId === 'internship');
    const psych = created.find((o) => o.requirementId === 'psych_exam');
    const periodic = created.find((o) => o.requirementId === 'periodic_med');
    const referral = created.find((o) => o.requirementId === 'med_referral');
    expect(internship).toBeTruthy();
    expect(internship?.moduleId).toBe('training');
    expect(internship?.dueDate).toBe('2026-11-11');
    expect(internship?.templateId).toBe('tpl_auto_internship_order');
    expect(psych).toBeTruthy();
    expect(psych?.dueDate).toBe('2026-11-10');
    expect(periodic?.periodicityMonths).toBe(24);
    expect(periodic?.dueDate).toBe('2028-11-10');
    expect(referral?.periodicityMonths).toBe(24);
    const again = obligationService.ensureHireObligations(created, {
      employeeRowId: 'row_fixture', hireDateIso: '2026-11-10', context: ctx, createdAt: '2026-11-10T00:00:00.000Z'
    });
    expect(again).toHaveLength(created.length);
  });

  it('reschedule не откатывает профильный срок МО и не переносит следующие циклы', () => {
    const { state, row } = makeProfileFixture();
    const ctx = obligationService.resolveEmployeeContext(state.tabs, row);
    const created = obligationService.ensureHireObligations([], {
      employeeRowId: 'row_fixture', hireDateIso: '2026-11-10', context: ctx, createdAt: '2026-11-10T00:00:00.000Z'
    });
    const periodic = created.find((o) => o.requirementId === 'periodic_med')!;
    const rescheduled = obligationService.rescheduleObligationsForHireDate(created, 'row_fixture', '2026-11-10');
    expect(rescheduled.find((o) => o.id === periodic.id)?.dueDate).toBe('2028-11-10');
    const completed = obligationService.completeObligation(rescheduled, periodic.id, '2026-12-01');
    const next = completed.find((o) => o.id.includes('_next_'))!;
    expect(next.dueDate).toBe('2028-12-01');
    const again = obligationService.rescheduleObligationsForHireDate(completed, 'row_fixture', '2026-11-10');
    expect(again.find((o) => o.id === next.id)?.dueDate).toBe('2028-12-01');
  });

  it('без профиля должности состав требований не меняется (старые базы)', () => {
    const created = obligationService.ensureHireObligations([], {
      employeeRowId: 'row_plain', hireDateIso: '2026-11-10', context: { positionTitle: 'Инженер' }
    });
    expect(created.some((o) => o.requirementId === 'internship')).toBe(false);
    expect(created.some((o) => o.requirementId === 'psych_exam')).toBe(false);
    const periodic = created.find((o) => o.requirementId === 'periodic_med');
    expect(periodic?.periodicityMonths).toBe(12);
    expect(periodic?.dueDate).toBe('2027-11-10');
  });
});

function automationWorkbook(): ArrayBuffer {
  const employeesHeader = ['№','сотрудник','подразделение','должность','дата приема','дата рождения','руководитель','ГЕНЕРАЦИЯ','дата инструктажа','Проверка знаний','СНИЛС','Телефон','Вид МО','ПСО','Пол','Дата выдачи направления на МО','Дата проведения МО','Стаж работы','Группа по ЭБ'];
  const employees = [
    employeesHeader,
    [10, 'Тестов Иван Иванович', 'Тестовый отдел', 'Оператор тестовый', '2026-11-10', '2004-04-24', 'Руководитель тестового отдела', '', '2026-11-11', 'да', '123-456-789 00', '+7 900 000-00-00', 'периодический', 'да', 'муж', '2026-11-10', '2026-11-12', 0, '3'],
    [59, 'Тестов Иван Иванович', 'Тестовый отдел', 'Оператор тестовый', '2026-11-20', '2004-04-24', 'Руководитель тестового отдела', 'да', '2026-11-21', 'расписался', '123-456-789 00', '', 'предварительный', 'да', 'муж', '2026-11-20', '', 0, '3'],
    ['', 'Бала', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '']
  ];
  const dataHeader = ['статус','должность','электробезопасность, группа','инструктаж на рабочем месте','стажировка','Вредность','Периодичность МО','Психиатрия','Карта соут','Карта рисков'];
  const data = [
    dataHeader,
    ['Рабочий', 'Оператор тестовый', 3, 'Программа вводного обучения', 'Программа стажировки оператора', '9', '1 раз в 2 года', '11', '12026', '1-R'],
    ['ИТР', 'Руководитель тестовый', 1, 'нет', 'нет', 'нет', 'нет', 'нет', '22026', '2-R']
  ];
  return buildXlsxArrayBuffer([
    { name: 'СПИСОК', matrix: employees },
    { name: 'ДАННЫЕ', matrix: data }
  ]);
}

describe('АВТОМАТИЗАЦИЯ: импорт Exel.xlsm', () => {
  it('читает два листа, склеивает дубли по ФИО+ДР+СНИЛС и пропускает неполные строки', () => {
    const plan = parseAutomationImportWorkbook(automationWorkbook());
    expect(plan.positions).toHaveLength(2);
    expect(plan.positions[0].title).toBe('Оператор тестовый');
    expect(plan.positions[0].internshipProgram).toBe('Программа стажировки оператора');
    expect(plan.positions[0].medPeriodicity).toBe('1 раз в 2 года');
    expect(plan.positions[0].psych).toBe('11');
    expect(plan.employees).toHaveLength(1);
    expect(plan.employees[0].listNo).toBe(59);
    expect(plan.employees[0].generation).toBe(true);
    expect(plan.employees[0].medType).toBe('предварительный');
    expect(plan.warnings.some((w) => w.code === 'duplicate')).toBe(true);
    expect(plan.warnings.some((w) => w.code === 'incomplete_row')).toBe(true);
  });

  it('применяет импорт к состоянию, не удаляет старые строки и идемпотентен', () => {
    const plan = parseAutomationImportWorkbook(automationWorkbook());
    const state = cloneState();
    const beforeEmployees = state.tabs.find((t) => t.moduleId === 'employees')!.rows.length;
    const result = applyAutomationImport(state, plan);
    expect(result.report.createdPositions).toBe(2);
    expect(result.report.createdEmployees).toBe(1);
    expect(result.report.updatedEmployees).toBe(0);
    expect(result.state.settings.installedModules).toContain('training');
    const employeesTab = result.state.tabs.find((t) => t.moduleId === 'employees')!;
    const positionsTab = result.state.tabs.find((t) => t.moduleId === 'staffing')!;
    expect(employeesTab.rows).toHaveLength(beforeEmployees + 1);
    expect(positionsTab.rows).toHaveLength(10);
    const imported = employeesTab.rows.find((r) => r.emp_fio === 'Тестов Иван Иванович')!;
    expect(imported.emp_med_type).toBe('предварительный');
    expect(imported.emp_dept).toBe('Тестовый отдел');
    expect(imported.emp_manager).toContain('Руководитель тестового отдела');
    expect(imported.emp_hire_date).toBe('2026-11-20');
    const second = applyAutomationImport(result.state, plan);
    expect(second.report.createdEmployees).toBe(0);
    expect(second.report.updatedEmployees).toBe(1);
    expect(second.report.createdPositions).toBe(0);
    expect(second.state.tabs.find((t) => t.moduleId === 'employees')!.rows).toHaveLength(beforeEmployees + 1);
  });

  it('аддитивная миграция добавляет новые колонки в старую базу, не теряя строки', () => {
    const state = cloneState();
    const strip = new Set(['emp_list_no','emp_birth_date','emp_manager','emp_phone','emp_gender','emp_briefing_date','emp_knowledge_check','emp_med_type','emp_pso','emp_med_referral_date','emp_med_exam_date','emp_eb_group','emp_note','pos_category','pos_eb_group','pos_briefing_program','pos_internship_program','pos_harmfulness','pos_med_periodicity','pos_psych','pos_sout_card','pos_risk_card','med_kind','med_referral_date','med_exam_date','med_provider']);
    state.tabs.forEach((tab) => { tab.columns = tab.columns.filter((c) => !strip.has(c.id)); });
    state.templates = state.templates.filter((tpl) => !String(tpl.id).startsWith('tpl_auto_'));
    state.entities[0].templates = state.entities[0].templates.filter((tpl) => !String(tpl.id).startsWith('tpl_auto_'));
    const migrated = normalizeDatabaseState(state);
    const employeesTab = migrated.tabs.find((t) => t.moduleId === 'employees')!;
    const positionsTab = migrated.tabs.find((t) => t.moduleId === 'staffing')!;
    expect(employeesTab.columns.some((c) => c.id === 'emp_birth_date')).toBe(true);
    expect(positionsTab.columns.some((c) => c.id === 'pos_psych')).toBe(true);
    expect(migrated.templates.some((tpl) => tpl.id === 'tpl_auto_intro_briefing')).toBe(true);
    expect(migrated.templates.some((tpl) => tpl.id === 'tpl_auto_internship_order')).toBe(true);
    expect(employeesTab.rows).toHaveLength(8);
    expect(employeesTab.rows[0].emp_fio).toBe('Иванов Сергей Петрович');

    // После миграции флаг сохраняется: удалённый пользователем столбец не возвращается.
    const afterUserDelete = JSON.parse(JSON.stringify(migrated)) as DatabaseState;
    const stripDeleted = (tabs: DatabaseState['tabs']) => tabs.forEach((tab) => {
      if (tab.moduleId === 'employees') tab.columns = tab.columns.filter((c) => c.id !== 'emp_note');
    });
    stripDeleted(afterUserDelete.tabs);
    stripDeleted(afterUserDelete.entities[0].tabs);
    const again = normalizeDatabaseState(afterUserDelete);
    expect(again.settings.automationMigrationDone).toBe(true);
    expect(again.tabs.find((t) => t.moduleId === 'employees')!.columns.some((c) => c.id === 'emp_note')).toBe(false);
  });

  it('встроенные DOCX-шаблоны с {{...}} не считаются осиротевшими тегами', () => {
    const state = cloneState();
    const orphans = integrityService.getOrphanedTemplateTags(state.templates, state.tags);
    expect(orphans.filter((tag) => tag.includes('{{'))).toEqual([]);
    expect(orphans).not.toContain('{{ФИО}}');
    expect(orphans).not.toContain('{{прием}}');
  });
});
