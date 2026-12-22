import { Row, Tab } from '../types/database';
import {
  addCalendarDays,
  formatIsoToDisplay,
  getTodayIso,
  isWorkingDay,
  parseFlexibleDateToIso
} from './deadlineService';

export interface AutomationTagOptions {
  todayIso?: string;
  holidays?: string[];
  rowNumber?: number;
}

/** Normalises {{ФИО}}, {фио} and { программа   стажировки } to one lookup key. */
export function normalizeTagLookupKey(tagName: string): string {
  return String(tagName || '')
    .trim()
    .replace(/^\{+|\}+$/g, '')
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\s+/g, '_');
}

const EMPTY_MARKERS = new Set(['', 'нет', 'no', 'none', '-', '—', 'н/д']);

export function isMeaningfulProfileValue(value: unknown): boolean {
  const normalised = String(value ?? '').trim().toLowerCase();
  return !EMPTY_MARKERS.has(normalised);
}

function text(value: unknown): string {
  return String(value ?? '').trim();
}

function readCell(row: Row, tab: Tab | null | undefined, id: string, nameRegex?: RegExp): string {
  if (!row) return '';
  const direct = text(row[id]);
  if (direct) return direct;
  if (!tab) return '';
  const column = tab.columns.find((c) => c.id === id) || (nameRegex ? tab.columns.find((c) => nameRegex.test(c.name)) : undefined);
  return column ? text(row[column.id]) : '';
}

function displayDate(raw: unknown): string {
  const value = text(raw);
  if (!value) return '';
  const iso = parseFlexibleDateToIso(value);
  return iso ? formatIsoToDisplay(iso) : value;
}

function findPositionsTab(tabs: Tab[]): Tab | undefined {
  return (
    tabs.find((tab) => tab.moduleId === 'staffing' || tab.id === 'tab_positions') ||
    tabs.find((tab) => tab.columns.some((col) => col.id === 'pos_title' || /^должность/i.test(col.name)))
  );
}

function findEmployeesTab(tabs: Tab[]): Tab | undefined {
  return tabs.find((tab) => tab.moduleId === 'employees' || tab.id === 'tab_employees');
}

function addOneWorkingDay(iso: string, holidays?: string[]): string {
  const holidaySet = new Set((holidays || []).map((item) => parseFlexibleDateToIso(item)).filter(Boolean) as string[]);
  let cursor = addCalendarDays(iso, 1);
  for (let guard = 0; guard < 400; guard += 1) {
    if (isWorkingDay(cursor, holidaySet)) return cursor;
    cursor = addCalendarDays(cursor, 1);
  }
  return addCalendarDays(iso, 1);
}

/** How many full years have passed from hire date to today (Excel DATEDIF "Y"). */
export function calculateTenureYears(hireIsoRaw: unknown, todayIsoRaw: string): number | undefined {
  const hire = parseFlexibleDateToIso(hireIsoRaw);
  const today = parseFlexibleDateToIso(todayIsoRaw) || getTodayIso();
  if (!hire || !today) return undefined;
  const [hy, hm, hd] = hire.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  let years = ty - hy;
  if (tm < hm || (tm === hm && td < hd)) years -= 1;
  return years >= 0 ? years : undefined;
}

/**
 * Values for the tags from АВТОМАТИЗАЦИЯ/ТЕГИ.docx. The tag catalogue is intentionally
 * independent from bound tags: {{...}} is only an alias syntax for the same resolver.
 */
export function buildAutomationTagValues(
  row: Row,
  currentTab: Tab,
  allTabs: Tab[],
  options?: AutomationTagOptions
): Record<string, string> {
  const todayIso = parseFlexibleDateToIso(options?.todayIso) || getTodayIso();
  const positionsTab = findPositionsTab(allTabs);
  const employeesTab = findEmployeesTab(allTabs);

  // A row can come from any module tab (training, briefings, medical…). All employee
  // fields must be read from the linked row of the staff registry, never from the module row:
  // otherwise regex fallback can match trn_mentor instead of emp_manager and aliases are empty.
  const isEmployeesTab =
    Boolean(employeesTab) &&
    (currentTab.id === employeesTab!.id || currentTab.moduleId === 'employees');
  let linkedEmployee: Row | undefined = isEmployeesTab ? row : undefined;
  if (!linkedEmployee && employeesTab) {
    const linkedName = ['emp_fio', 'trn_worker', 'inst_worker', 'med_worker', 'siz_worker', 'inc_victim']
      .map((key) => text(row[key]))
      .find(Boolean);
    if (linkedName) {
      const wanted = linkedName.trim().toLowerCase();
      linkedEmployee = employeesTab.rows.find(
        (candidate) => text(candidate.emp_fio).trim().toLowerCase() === wanted
      );
    }
  }
  const employeeSourceRow = linkedEmployee || (isEmployeesTab ? row : undefined);
  const employeeSourceTab = linkedEmployee ? employeesTab : (isEmployeesTab ? currentTab : undefined);
  const readEmployee = (id: string, nameRegex?: RegExp): string =>
    employeeSourceRow ? readCell(employeeSourceRow, employeeSourceTab, id, nameRegex) : '';

  const positionTitle = readEmployee('emp_pos', /должность/i);
  const positionRow =
    positionTitle && positionsTab
      ? positionsTab.rows.find((candidate) => {
          const title = readCell(candidate, positionsTab, 'pos_title', /должность/i);
          return title.trim().toLowerCase() === positionTitle.trim().toLowerCase();
        })
      : undefined;

  const readPos = (id: string, nameRegex: RegExp): string =>
    positionRow && positionsTab ? readCell(positionRow, positionsTab, id, nameRegex) : '';

  const hireIso = parseFlexibleDateToIso(readEmployee('emp_hire_date', /дата\s*прием/i));
  const todayYear = todayIso.slice(0, 4);
  const harmfulness = readPos('pos_harmfulness', /вредность/i);
  const factors = isMeaningfulProfileValue(harmfulness)
    ? harmfulness
    : readPos('pos_factors', /факторы/i);
  const psych = readPos('pos_psych', /психиатр/i);
  const medPeriodicity = readPos('pos_med_periodicity', /периодичность\s*мо/i);
  const medType = readEmployee('emp_med_type', /вид\s*мо/i);
  const instructionType =
    readEmployee('emp_instruction_type', /вид\s*инструктаж/i) || text(row.inst_type) || text(row.trn_kind);

  const values: Record<string, string> = {
    '№': readEmployee('emp_list_no', /^№$|номер\s*по\s*списку/i) || String(options?.rowNumber ?? ''),
    'фио': readEmployee('emp_fio', /^ФИО/i),
    'подразделение': readEmployee('emp_dept', /подразделен/i),
    'должность': positionTitle,
    'прием': displayDate(hireIso),
    'др': displayDate(readEmployee('emp_birth_date', /дата\s*рожд/i)),
    'руководитель': readEmployee('emp_manager', /руководител/i),
    'дата': formatIsoToDisplay(todayIso),
    'дата_стажировки': hireIso ? formatIsoToDisplay(addOneWorkingDay(hireIso, options?.holidays)) : '',
    'снилс': readEmployee('emp_snils', /снилс/i),
    'стаж': (() => {
      const years = calculateTenureYears(hireIso, todayIso);
      return years === undefined ? '' : String(years);
    })(),
    'пол': readEmployee('emp_gender', /^пол$/i),
    'видмо': isMeaningfulProfileValue(medType) ? medType : '',
    'инструктаж': isMeaningfulProfileValue(instructionType) ? instructionType : '',
    'программа_стажировки': isMeaningfulProfileValue(readPos('pos_internship_program', /программ.*стажиров/i))
      ? readPos('pos_internship_program', /программ.*стажиров/i)
      : '',
    'программа_инструктажа': isMeaningfulProfileValue(readPos('pos_briefing_program', /программ.*инструктаж/i))
      ? readPos('pos_briefing_program', /программ.*инструктаж/i)
      : '',
    'факторы': isMeaningfulProfileValue(factors) ? factors : '',
    'соут': readPos('pos_sout_card', /карта\s*соут/i),
    'риск': readPos('pos_risk_card', /карта\s*риск/i),
    'год': todayYear,
    // Auxiliary aliases used only in naming patterns / diagnostics.
    'группа_эб': readEmployee('emp_eb_group', /группа.*эб/i) || readPos('pos_eb_group', /группа.*эб/i),
    'категория': readPos('pos_category', /статус|категори/i),
    'периодичность_мо': isMeaningfulProfileValue(medPeriodicity) ? medPeriodicity : '',
    'психиатрия': isMeaningfulProfileValue(psych) ? psych : '',
    'телефон': readEmployee('emp_phone', /телефон/i),
    'табельный_номер': readEmployee('emp_tab_num', /табельный/i)
  };

  return values;
}

export const AUTOMATION_TAG_ALIAS_KEYS: ReadonlySet<string> = new Set([
  '№', 'фио', 'подразделение', 'должность', 'прием', 'др', 'руководитель', 'дата',
  'дата_стажировки', 'снилс', 'стаж', 'пол', 'видмо', 'инструктаж',
  'программа_стажировки', 'программа_инструктажа', 'факторы', 'соут', 'риск', 'год',
  'группа_эб', 'категория', 'периодичность_мо', 'психиатрия', 'телефон', 'табельный_номер'
]);

/** True for {{...}} aliases that are resolved by the template context and are not orphaned tags. */
export function isAutomationAliasTag(tagName: string): boolean {
  return AUTOMATION_TAG_ALIAS_KEYS.has(normalizeTagLookupKey(tagName));
}
