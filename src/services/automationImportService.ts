import { DatabaseState, Row, Tab } from '../types/database';
import {
  ParsedWorkbookSheetMatrix,
  excelSerialToIsoDate,
  parseXlsxWorkbook
} from './ooxmlWorkbookService';
import { parseFlexibleDateToIso } from './deadlineService';
import { moduleService } from './moduleService';

export interface AutomationImportWarning {
  row?: number;
  code: 'duplicate' | 'missing_name' | 'incomplete_row' | 'bad_date' | 'unmatched_position' | 'sheet' | 'position_duplicate';
  message: string;
}

export interface AutomationPositionDraft {
  title: string;
  category: string;
  ebGroup: string;
  briefingProgram: string;
  internshipProgram: string;
  harmfulness: string;
  medPeriodicity: string;
  psych: string;
  soutCard: string;
  riskCard: string;
}

export interface AutomationEmployeeDraft {
  sourceRow: number;
  listNo: number | '';
  fio: string;
  dept: string;
  position: string;
  hireDate: string;
  birthDate: string;
  manager: string;
  generation: boolean;
  briefingDate: string;
  knowledgeCheck: string;
  snils: string;
  phone: string;
  medType: string;
  pso: string;
  gender: string;
  medReferralDate: string;
  medExamDate: string;
  ebGroup: string;
}

export interface AutomationImportPlan {
  positions: AutomationPositionDraft[];
  employees: AutomationEmployeeDraft[];
  warnings: AutomationImportWarning[];
  stats: {
    positionRows: number;
    employeeRows: number;
    employees: number;
    skippedRows: number;
    duplicatesMerged: number;
  };
}

export interface AutomationImportReport {
  createdPositions: number;
  updatedPositions: number;
  createdEmployees: number;
  updatedEmployees: number;
  warnings: AutomationImportWarning[];
  totals: { positions: number; employees: number };
}

const NONE_VALUES = new Set(['', 'нет', 'no', 'none', '-', '—']);

function text(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'да' : 'нет';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  return String(value).trim();
}

function norm(value: unknown): string {
  return text(value).replace(/\s+/g, ' ').trim();
}

function normKey(value: unknown): string {
  return norm(value).toLowerCase().replace(/ё/g, 'е');
}

function meaningful(value: unknown): string {
  const v = norm(value);
  return NONE_VALUES.has(v.toLowerCase()) ? '' : v;
}

function normHeader(value: unknown): string {
  return normKey(value).replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
}

function makeHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function normDateCell(value: unknown): { iso: string; warning?: string } {
  if (value === null || value === undefined) return { iso: '' };
  if (typeof value === 'number') {
    const iso = excelSerialToIsoDate(value);
    return iso ? { iso } : { iso: '', warning: 'Некорректная дата Excel: ' + value };
  }
  const raw = norm(value);
  if (!raw || NONE_VALUES.has(raw.toLowerCase())) return { iso: '' };
  const parsed = parseFlexibleDateToIso(raw);
  if (parsed) return { iso: parsed };
  if (/^\d{5}$/.test(raw)) {
    const iso = excelSerialToIsoDate(Number(raw));
    if (iso) return { iso };
  }
  return { iso: '', warning: 'Не распознана дата: ' + raw };
}

function normalizePsoCell(value: unknown): string {
  const raw = norm(value);
  if (!raw) return '';
  if (raw === 'нет' || raw === 'да') return raw.toLowerCase();
  const date = normDateCell(value);
  if (date.iso) return date.iso;
  return raw;
}

function normalizeMedType(value: unknown): string {
  const raw = normKey(value);
  if (['нет', 'предварительный', 'периодический', 'внеочередной'].includes(raw)) return raw;
  return norm(value);
}

function findHeaderIndex(rows: unknown[][], marker: (normed: string) => boolean): number {
  const limit = Math.min(rows.length, 12);
  for (let i = 0; i < limit; i += 1) {
    if (rows[i].some((cell) => marker(normHeader(cell)))) return i;
  }
  return 0;
}

function columnFinder(header: unknown[]) {
  const heads = header.map(normHeader);
  return (patterns: RegExp[], fallback: number): number => {
    for (const rx of patterns) {
      const found = heads.findIndex((h) => rx.test(h));
      if (found >= 0) return found;
    }
    return fallback;
  };
}

function parsePositions(rows: unknown[][], warnings: AutomationImportWarning[]): AutomationPositionDraft[] {
  if (rows.length === 0) return [];
  const headerIdx = findHeaderIndex(rows, (h) => h.includes('должност') && (h.includes('статус') || h.includes('вредност')));
  const header = rows[headerIdx];
  const col = columnFinder(header);
  const idx = {
    category: col([/^статус$/], 0),
    title: col([/^должность$/], 1),
    ebGroup: col([/электробезопасност/], 2),
    briefing: col([/инструктаж/], 3),
    internship: col([/стажировк/], 4),
    harmfulness: col([/вредност/], 5),
    medPeriodicity: col([/периодичност/], 6),
    psych: col([/психиатр/], 7),
    soutCard: col([/соут/], 8),
    riskCard: col([/риск/], 9)
  };

  const byTitle = new Map<string, AutomationPositionDraft>();
  for (let i = headerIdx + 1; i < rows.length; i += 1) {
    const row = rows[i];
    const title = norm(row[idx.title]);
    if (!title) continue;
    const draft: AutomationPositionDraft = {
      title,
      category: norm(row[idx.category]),
      ebGroup: norm(row[idx.ebGroup]),
      briefingProgram: meaningful(row[idx.briefing]),
      internshipProgram: meaningful(row[idx.internship]),
      harmfulness: meaningful(row[idx.harmfulness]),
      medPeriodicity: norm(row[idx.medPeriodicity]) || 'нет',
      psych: meaningful(row[idx.psych]),
      soutCard: norm(row[idx.soutCard]),
      riskCard: norm(row[idx.riskCard])
    };
    const key = normKey(title);
    if (byTitle.has(key)) {
      warnings.push({ row: i + 1, code: 'position_duplicate', message: 'Должность «' + title + '» встречается в листе ДАННЫЕ повторно — применена последняя строка.' });
    }
    byTitle.set(key, draft);
  }
  return Array.from(byTitle.values());
}

function parseEmployees(
  rows: unknown[][],
  positions: AutomationPositionDraft[],
  warnings: AutomationImportWarning[]
): AutomationEmployeeDraft[] {
  if (rows.length === 0) return [];
  const headerIdx = findHeaderIndex(rows, (h) => h.includes('сотрудник') || h === 'фио');
  const header = rows[headerIdx];
  const col = columnFinder(header);
  const idx = {
    listNo: col([/^№$/], 0),
    fio: col([/сотрудник|^фио/], 1),
    dept: col([/подразделен/], 2),
    position: col([/должност/], 3),
    hire: col([/дата\s*прием/], 4),
    birth: col([/дата\s*рожд/], 5),
    manager: col([/руководител/], 6),
    generation: col([/генерац/], 7),
    briefingDate: col([/дата\s*инструктаж/], 8),
    knowledge: col([/проверка\s*знаний/], 9),
    snils: col([/снилс/], 10),
    phone: col([/телефон/], 11),
    medType: col([/вид\s*мо/], 12),
    pso: col([/^псо$/], 13),
    gender: col([/^пол$/], 14),
    medReferral: col([/выдач.*направлен|дата\s*выдачи\s*направлен/], 15),
    medExam: col([/дата\s*проведения\s*мо/], 16),
    tenure: col([/стаж/], 17),
    ebGroup: col([/группа\s*по\s*эб/], 18)
  };

  const posKeys = new Set(positions.map((p) => normKey(p.title)));
  const drafts: Array<AutomationEmployeeDraft & { rawRow: number }> = [];
  const seen = new Map<string, AutomationEmployeeDraft & { rawRow: number }>();
  const duplicates: Array<{ key: string; chosen: AutomationEmployeeDraft; other: AutomationEmployeeDraft }> = [];
  let skipped = 0;

  for (let i = headerIdx + 1; i < rows.length; i += 1) {
    const row = rows[i] || [];
    if (row.length === 0) continue;
    const fio = norm(row[idx.fio]);
    if (!fio) {
      if (row.some((cell) => norm(cell))) {
        skipped += 1;
        warnings.push({ row: i + 1, code: 'missing_name', message: 'Строка без ФИО сотрудника пропущена.' });
      }
      continue;
    }
    const position = norm(row[idx.position]);
    const hire = normDateCell(row[idx.hire]);
    if (!position && !hire.iso && !norm(row[idx.snils])) {
      skipped += 1;
      warnings.push({ row: i + 1, code: 'incomplete_row', message: 'Строка «' + fio + '» неполная (нет должности, даты приёма и СНИЛС) — пропущена.' });
      continue;
    }
    if (hire.warning) warnings.push({ row: i + 1, code: 'bad_date', message: 'Дата приёма: ' + hire.warning });
    const birth = normDateCell(row[idx.birth]);
    if (birth.warning) warnings.push({ row: i + 1, code: 'bad_date', message: 'Дата рождения: ' + birth.warning });
    const briefing = normDateCell(row[idx.briefingDate]);
    const referral = normDateCell(row[idx.medReferral]);
    const exam = normDateCell(row[idx.medExam]);
    const rawListNo = row[idx.listNo];
    const listNo = typeof rawListNo === 'number' && Number.isFinite(rawListNo) ? rawListNo : Number.isFinite(Number(norm(rawListNo))) && norm(rawListNo) !== '' ? Number(norm(rawListNo)) : '';
    const draft: AutomationEmployeeDraft & { rawRow: number } = {
      rawRow: i + 1,
      sourceRow: i + 1,
      listNo,
      fio,
      dept: norm(row[idx.dept]),
      position,
      hireDate: hire.iso,
      birthDate: birth.iso,
      manager: norm(row[idx.manager]),
      generation: normKey(row[idx.generation]) === 'да',
      briefingDate: briefing.iso,
      knowledgeCheck: norm(row[idx.knowledge]),
      snils: norm(row[idx.snils]),
      phone: norm(row[idx.phone]),
      medType: normalizeMedType(row[idx.medType]),
      pso: normalizePsoCell(row[idx.pso]),
      gender: normKey(row[idx.gender]),
      medReferralDate: referral.iso,
      medExamDate: exam.iso,
      ebGroup: norm(row[idx.ebGroup])
    };
    if (!position || !posKeys.has(normKey(position))) {
      warnings.push({ row: i + 1, code: 'unmatched_position', message: 'Должность «' + (position || '—') + '» сотрудника «' + fio + '» отсутствует на листе ДАННЫЕ — создан пустой профиль должности.' });
      if (position) {
        posKeys.add(normKey(position));
        positions.push({ title: position, category: '', ebGroup: '', briefingProgram: '', internshipProgram: '', harmfulness: '', medPeriodicity: 'нет', psych: '', soutCard: '', riskCard: '' });
      }
    }
    const key = normKey(fio) + '|' + (draft.birthDate || '') + '|' + draft.snils.replace(/\D/g, '');
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, draft);
      drafts.push(draft);
      continue;
    }
    // Duplicate person (the source workbook has Зубарев twice: old Техник row and new Ведущий техник row).
    const preferNew =
      (draft.generation && !existing.generation) ||
      (draft.generation === existing.generation && draft.hireDate > existing.hireDate) ||
      (draft.generation === existing.generation && draft.hireDate === existing.hireDate && draft.rawRow > existing.rawRow);
    const chosen = preferNew ? draft : existing;
    const other = preferNew ? existing : draft;
    duplicates.push({ key, chosen, other });
    // Merge missing personal fields from the other occurrence into the chosen one, keep job/date fields of chosen.
    chosen.birthDate = chosen.birthDate || other.birthDate;
    chosen.snils = chosen.snils || other.snils;
    chosen.phone = chosen.phone || other.phone;
    chosen.manager = chosen.manager || other.manager;
    chosen.gender = chosen.gender || other.gender;
    if (preferNew) {
      const idxD = drafts.findIndex((d) => d === existing);
      if (idxD >= 0) drafts[idxD] = draft;
      seen.set(key, draft);
    }
  }

  for (const dup of duplicates) {
    const chosen = dup.chosen as AutomationEmployeeDraft & { rawRow?: number };
    const other = dup.other as AutomationEmployeeDraft & { rawRow?: number };
    warnings.push({
      code: 'duplicate',
      message: 'Дубликат сотрудника «' + chosen.fio + '»: строки ' + other.rawRow + ' и ' + chosen.rawRow + '. Оставлена запись ' + chosen.rawRow + (chosen.generation ? ' (ГЕНЕРАЦИЯ = да)' : ' (более поздняя по дате приёма)') + '.'
    });
  }

  return drafts.map((item) => {
    const copy: AutomationEmployeeDraft = { ...item };
    delete (copy as AutomationEmployeeDraft & { rawRow?: number }).rawRow;
    return copy;
  });
}

/** Parses an already read workbook (both sheets required: СПИСОК + ДАННЫЕ). */
export function parseAutomationImportSheets(sheets: ParsedWorkbookSheetMatrix[]): AutomationImportPlan {
  const warnings: AutomationImportWarning[] = [];
  const employeesSheet = sheets.find((s) => normKey(s.name).includes('список'));
  const dataSheet = sheets.find((s) => normKey(s.name).includes('данные'));
  if (!employeesSheet) {
    throw new Error('В книге нет листа «СПИСОК». Ожидаются листы «СПИСОК» и «ДАННЫЕ».');
  }
  if (!dataSheet) {
    throw new Error('В книге нет листа «ДАННЫЕ» — без него нельзя заполнить профили должностей.');
  }
  const positions = parsePositions(dataSheet.rows, warnings);
  const employees = parseEmployees(employeesSheet.rows, positions, warnings);
  return {
    positions,
    employees,
    warnings,
    stats: {
      positionRows: dataSheet.rows.length - 1,
      employeeRows: employeesSheet.rows.length - 1,
      employees: employees.length,
      skippedRows: warnings.filter((w) => w.code === 'incomplete_row' || w.code === 'missing_name').length,
      duplicatesMerged: warnings.filter((w) => w.code === 'duplicate').length
    }
  };
}

export function parseAutomationImportWorkbook(arrayBuffer: ArrayBuffer): AutomationImportPlan {
  const sheets = parseXlsxWorkbook(arrayBuffer);
  return parseAutomationImportSheets(sheets);
}

function ensureColumn(columns: Tab['columns'], id: string, name: string, type: 'text' | 'date' | 'number' | 'select'): void {
  if (columns.some((c) => c.id === id)) return;
  columns.push({ id, name, type, width: 140 });
}

/**
 * Applies the parsed workbook to a database state. Existing positions are matched by title,
 * existing employees by deterministic id or ФИО+дата рождения. Nothing is deleted; rows not
 * present in the workbook are kept untouched. Idempotent for repeated imports.
 */
export function applyAutomationImport(
  state: DatabaseState,
  plan: AutomationImportPlan
): { state: DatabaseState; report: AutomationImportReport } {
  let working = moduleService.installModule(state, 'training');
  const employeesTab = working.tabs.find((t) => t.moduleId === 'employees' || t.id === 'tab_employees');
  const positionsTab = working.tabs.find((t) => t.moduleId === 'staffing' || t.id === 'tab_positions');
  if (!employeesTab || !positionsTab) {
    throw new Error('В базе нет вкладок «Штатное расписание» и/или «Список работников».');
  }

  // Defensive column creation for databases that bypassed normalizeDatabaseState.
  const empCols = [...employeesTab.columns];
  [
    ['emp_list_no', '№ по списку', 'number'], ['emp_birth_date', 'Дата рождения', 'date'],
    ['emp_manager', 'Руководитель', 'text'], ['emp_phone', 'Телефон', 'text'],
    ['emp_gender', 'Пол', 'text'], ['emp_briefing_date', 'Дата инструктажа', 'date'],
    ['emp_knowledge_check', 'Проверка знаний', 'text'], ['emp_med_type', 'Вид МО', 'text'],
    ['emp_pso', 'ПСО', 'text'], ['emp_med_referral_date', 'Дата выдачи направления на МО', 'date'],
    ['emp_med_exam_date', 'Дата проведения МО', 'date'], ['emp_eb_group', 'Группа по ЭБ', 'text'],
    ['emp_note', 'Примечание', 'text']
  ].forEach(([id, name, type]) => ensureColumn(empCols, id as string, name as string, type as 'text' | 'date' | 'number' | 'select'));
  const posCols = [...positionsTab.columns];
  [
    ['pos_category', 'Статус (ИТР / Офис / Рабочий)', 'text'], ['pos_eb_group', 'Группа по ЭБ', 'text'],
    ['pos_briefing_program', 'Программа инструктажа на РМ', 'text'], ['pos_internship_program', 'Программа стажировки', 'text'],
    ['pos_harmfulness', 'Вредность (по данным организации)', 'text'], ['pos_med_periodicity', 'Периодичность МО', 'text'],
    ['pos_psych', 'Психиатрия (код/основание)', 'text'], ['pos_sout_card', 'Карта СОУТ', 'text'], ['pos_risk_card', 'Карта риска', 'text']
  ].forEach(([id, name, type]) => ensureColumn(posCols, id as string, name as string, type as 'text' | 'date' | 'number' | 'select'));

  // Derive each position's department from the employee sheet (the ДАННЫЕ sheet has no department).
  const deptByPosition = new Map<string, string>();
  for (const employee of plan.employees) {
    const key = normKey(employee.position);
    if (key && employee.dept && !deptByPosition.has(key)) deptByPosition.set(key, employee.dept);
  }
  const posByKey = new Map<string, Row>();
  const nextPositionRows = positionsTab.rows.map((row) => ({ ...row }));
  nextPositionRows.forEach((row) => posByKey.set(normKey(row.pos_title), row));

  let createdPositions = 0;
  let updatedPositions = 0;
  const deptOptions = new Set(positionsTab.columns.find((c) => c.id === 'pos_dept')?.options || []);
  for (const draft of plan.positions) {
    const key = normKey(draft.title);
    if (!key) continue;
    const existing = posByKey.get(key);
    const dept = deptByPosition.get(key) || '';
    if (dept) deptOptions.add(dept);
    const patch: Partial<Row> = {
      pos_title: draft.title,
      pos_category: draft.category,
      pos_eb_group: draft.ebGroup,
      pos_briefing_program: draft.briefingProgram,
      pos_internship_program: draft.internshipProgram,
      pos_harmfulness: draft.harmfulness,
      pos_med_periodicity: draft.medPeriodicity || 'нет',
      pos_psych: draft.psych,
      pos_sout_card: draft.soutCard,
      pos_risk_card: draft.riskCard
    };
    if (existing) {
      Object.assign(existing, patch);
      if (dept && !norm(existing.pos_dept)) existing.pos_dept = dept;
      else if (dept) patch.pos_dept = existing.pos_dept;
      updatedPositions += 1;
    } else {
      const row: Row = { ...patch, id: 'pos_auto_' + makeHash(key) };
      if (dept) row.pos_dept = dept;
      nextPositionRows.push(row);
      posByKey.set(key, row);
      createdPositions += 1;
    }
  }
  const nextPositionsTab: Tab = {
    ...positionsTab,
    rows: nextPositionRows,
    columns: posCols.map((c) => (c.id === 'pos_dept' ? { ...c, options: Array.from(deptOptions) } : c))
  };

  const nextEmployeeRows = employeesTab.rows.map((row) => ({ ...row }));
  let createdEmployees = 0;
  let updatedEmployees = 0;
  for (const draft of plan.employees) {
    // Stable source identity: list number + birth date + SNILS. Unlike ФИО it survives a later
    // correction of the name, so repeated imports do not create a duplicate employee.
    const sourceIdentity = [
      draft.listNo === '' ? normKey(draft.fio) : String(draft.listNo),
      draft.birthDate || '',
      draft.snils.replace(/\D/g, '')
    ].join('|');
    const id = 'emp_auto_' + makeHash(sourceIdentity);
    const existing =
      nextEmployeeRows.find((row) => row.id === id) ||
      nextEmployeeRows.find(
        (row) =>
          draft.listNo !== '' &&
          String(row.emp_list_no) === String(draft.listNo) &&
          norm(row.emp_birth_date) === draft.birthDate &&
          draft.snils.replace(/\D/g, '') !== '' &&
          norm(row.emp_snils).replace(/\D/g, '') === draft.snils.replace(/\D/g, '')
      ) ||
      nextEmployeeRows.find((row) => normKey(row.emp_fio) === normKey(draft.fio) && norm(row.emp_birth_date) === draft.birthDate);
    const patch: Partial<Row> = {
      emp_list_no: draft.listNo === '' ? '' : draft.listNo,
      emp_fio: draft.fio,
      emp_dept: draft.dept,
      emp_pos: draft.position,
      emp_hire_date: draft.hireDate,
      emp_birth_date: draft.birthDate,
      emp_manager: draft.manager,
      emp_briefing_date: draft.briefingDate,
      emp_knowledge_check: draft.knowledgeCheck,
      emp_snils: draft.snils,
      emp_phone: draft.phone,
      emp_med_type: draft.medType,
      emp_pso: draft.pso,
      emp_gender: draft.gender,
      emp_med_referral_date: draft.medReferralDate,
      emp_med_exam_date: draft.medExamDate,
      emp_eb_group: draft.ebGroup
    };
    if (existing) {
      Object.assign(existing, patch);
      updatedEmployees += 1;
    } else {
      nextEmployeeRows.push({ ...patch, id });
      createdEmployees += 1;
    }
  }
  const nextEmployeesTab: Tab = { ...employeesTab, columns: empCols, rows: nextEmployeeRows };

  working = {
    ...working,
    tabs: working.tabs.map((tab) => {
      if (tab.id === nextEmployeesTab.id) return nextEmployeesTab;
      if (tab.id === nextPositionsTab.id) return nextPositionsTab;
      return tab;
    })
  };
  // Sync the active entity mirrors immediately (the hook does it again in applyDatabaseTransition).
  const activeId = working.activeEntityId;
  working = {
    ...working,
    entities: working.entities.map((entity) =>
      entity.id === activeId
        ? {
            ...entity,
            tabs: working.tabs,
            tags: working.tags,
            templates: working.templates,
            generatedDocs: working.generatedDocs,
            employeeObligations: working.employeeObligations || [],
            employeeEvents: working.employeeEvents || [],
            auditLog: working.auditLog || [],
            llmLogs: working.llmLogs
          }
        : entity
    )
  };

  return {
    state: working,
    report: {
      createdPositions,
      updatedPositions,
      createdEmployees,
      updatedEmployees,
      warnings: plan.warnings,
      totals: { positions: nextPositionRows.length, employees: nextEmployeeRows.length }
    }
  };
}
