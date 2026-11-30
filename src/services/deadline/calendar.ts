const MS_PER_DAY = 86_400_000;
const EXCEL_EPOCH_UTC_MS = Date.UTC(1899, 11, 30);

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function pad4(n: number): string {
  return String(n).padStart(4, '0');
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 1:
    case 3:
    case 5:
    case 7:
    case 8:
    case 10:
    case 12:
      return 31;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    case 2:
      return isLeapYear(year) ? 29 : 28;
    default:
      return 0;
  }
}

export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (year < 1000 || year > 9999) return false;
  if (month < 1 || month > 12) return false;
  const maxDay = daysInMonth(year, month);
  return day >= 1 && day <= maxDay;
}

export function formatIsoDateParts(year: number, month: number, day: number): string {
  return `${pad4(year)}-${pad2(month)}-${pad2(day)}`;
}

export function parseIsoDateParts(
  iso: string
): { year: number; month: number; day: number } | null {
  if (typeof iso !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!isValidCalendarDate(year, month, day)) return null;
  return { year, month, day };
}

/**
 * Parse YYYY-MM-DD, DD.MM.YYYY, DD/MM/YYYY, Date, or Excel serial number into ISO YYYY-MM-DD.
 * Rejects invalid calendar dates such as 31.02.2026 or 29.02.2025.
 */
export function parseFlexibleDateToIso(input: unknown): string | undefined {
  if (input === null || input === undefined) return undefined;

  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return undefined;
    const year = input.getFullYear();
    const month = input.getMonth() + 1;
    const day = input.getDate();
    return isValidCalendarDate(year, month, day) ? formatIsoDateParts(year, month, day) : undefined;
  }

  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input < 1 || input > 2_958_465) return undefined;
    const serial = Math.floor(input);
    // Excel 1900 date system phantom leap day (serial 60 = 1900-02-29)
    if (serial === 60) return undefined;
    const adjustedSerial = serial < 60 ? serial + 1 : serial;
    const d = new Date(EXCEL_EPOCH_UTC_MS + adjustedSerial * MS_PER_DAY);
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    return isValidCalendarDate(year, month, day) ? formatIsoDateParts(year, month, day) : undefined;
  }

  if (typeof input !== 'string') return undefined;
  const raw = input.trim();
  if (!raw) return undefined;

  // YYYY-MM-DD (or YYYY-M-D, or ISO datetime YYYY-MM-DDTHH:mm...)
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:T\d{2}:\d{2}.*)?$/.exec(raw);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    return isValidCalendarDate(year, month, day) ? formatIsoDateParts(year, month, day) : undefined;
  }

  // DD.MM.YYYY or DD/MM/YYYY
  const ruMatch = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(raw);
  if (ruMatch) {
    const day = Number(ruMatch[1]);
    const month = Number(ruMatch[2]);
    const year = Number(ruMatch[3]);
    return isValidCalendarDate(year, month, day) ? formatIsoDateParts(year, month, day) : undefined;
  }

  return undefined;
}

export function formatIsoToDisplay(iso?: string): string {
  if (!iso) return '';
  const parts = parseIsoDateParts(iso);
  if (!parts) return '';
  return `${pad2(parts.day)}.${pad2(parts.month)}.${pad4(parts.year)}`;
}

/**
 * Returns today's local calendar date as YYYY-MM-DD without UTC day-shift bugs.
 * Supports an optional controlled test date override on globalThis when `now` is omitted.
 */
export function getTodayIso(now?: Date): string {
  if (!now) {
    const testOverride = (globalThis as { __OT_BAZA_TEST_TODAY_ISO__?: unknown })
      .__OT_BAZA_TEST_TODAY_ISO__;
    if (typeof testOverride === 'string') {
      const parsed = parseIsoDateParts(testOverride);
      if (parsed) {
        return formatIsoDateParts(parsed.year, parsed.month, parsed.day);
      }
    }
  }
  const effectiveNow = now ?? new Date();
  return formatIsoDateParts(
    effectiveNow.getFullYear(),
    effectiveNow.getMonth() + 1,
    effectiveNow.getDate()
  );
}

export function addCalendarDays(iso: string, days: number): string {
  const parts = parseIsoDateParts(iso);
  if (!parts) {
    throw new Error(`Invalid ISO date for addCalendarDays: ${iso}`);
  }
  const intDays = Math.trunc(days);
  const utcMs = Date.UTC(parts.year, parts.month - 1, parts.day) + intDays * MS_PER_DAY;
  const d = new Date(utcMs);
  return formatIsoDateParts(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function addCalendarMonths(iso: string, months: number): string {
  const parts = parseIsoDateParts(iso);
  if (!parts) {
    throw new Error(`Invalid ISO date for addCalendarMonths: ${iso}`);
  }
  const intMonths = Math.trunc(months);
  const totalMonths = parts.year * 12 + (parts.month - 1) + intMonths;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (((totalMonths % 12) + 12) % 12) + 1;
  const targetDay = Math.min(parts.day, daysInMonth(targetYear, targetMonth));
  return formatIsoDateParts(targetYear, targetMonth, targetDay);
}

export function addCalendarYears(iso: string, years: number): string {
  const parts = parseIsoDateParts(iso);
  if (!parts) {
    throw new Error(`Invalid ISO date for addCalendarYears: ${iso}`);
  }
  const targetYear = parts.year + Math.trunc(years);
  const targetDay = Math.min(parts.day, daysInMonth(targetYear, parts.month));
  return formatIsoDateParts(targetYear, parts.month, targetDay);
}

/**
 * Exact signed calendar day difference: toIso - fromIso.
 * Positive => days remaining; 0 => same day; negative => days overdue.
 */
export function diffCalendarDays(fromIso: string, toIso: string): number {
  const from = parseIsoDateParts(fromIso);
  const to = parseIsoDateParts(toIso);
  if (!from || !to) {
    throw new Error(`Invalid ISO date(s) for diffCalendarDays: ${fromIso}, ${toIso}`);
  }
  const fromMs = Date.UTC(from.year, from.month - 1, from.day);
  const toMs = Date.UTC(to.year, to.month - 1, to.day);
  return Math.round((toMs - fromMs) / MS_PER_DAY);
}

export function getDayOfWeek(iso: string): number {
  const parts = parseIsoDateParts(iso);
  if (!parts) {
    throw new Error(`Invalid ISO date for getDayOfWeek: ${iso}`);
  }
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
}

export function isWorkingDay(iso: string, holidaysSet?: Set<string>): boolean {
  const dow = getDayOfWeek(iso);
  if (dow === 0 || dow === 6) return false;
  if (holidaysSet && holidaysSet.has(iso)) return false;
  return true;
}

/**
 * Signed working days difference between fromIso (today) and toIso (effectiveNextDate):
 * - If toIso === fromIso => 0
 * - If toIso > fromIso => count of working days in (fromIso, toIso]
 * - If toIso < fromIso => -count of working days in (toIso, fromIso]
 */
export function diffWorkingDays(
  fromIso: string,
  toIso: string,
  holidays?: Iterable<string> | Set<string>
): number {
  if (!parseIsoDateParts(fromIso) || !parseIsoDateParts(toIso)) {
    throw new Error(`Invalid ISO date(s) for diffWorkingDays: ${fromIso}, ${toIso}`);
  }
  if (toIso === fromIso) return 0;

  const holidaysSet =
    holidays instanceof Set ? holidays : new Set<string>(holidays ? Array.from(holidays) : []);

  if (toIso > fromIso) {
    let count = 0;
    let cursor = addCalendarDays(fromIso, 1);
    while (cursor <= toIso) {
      if (isWorkingDay(cursor, holidaysSet)) {
        count += 1;
      }
      cursor = addCalendarDays(cursor, 1);
    }
    return count;
  }

  let count = 0;
  let cursor = addCalendarDays(toIso, 1);
  while (cursor <= fromIso) {
    if (isWorkingDay(cursor, holidaysSet)) {
      count += 1;
    }
    cursor = addCalendarDays(cursor, 1);
  }
  return count === 0 ? 0 : -count;
}

export function normalizeHolidaysList(raw?: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const unique = new Set<string>();
  for (const item of raw) {
    const iso = parseFlexibleDateToIso(item);
    if (iso) {
      unique.add(iso);
    }
  }
  return Array.from(unique).sort((a, b) => a.localeCompare(b));
}

/**
 * Производственный календарь РФ на 2026 год:
 * нерабочие праздничные дни (ст. 112 ТК РФ) и официальные переносы выходных дней.
 */
export const RF_PRODUCTION_CALENDAR_2026: readonly string[] = [
  '2026-01-01',
  '2026-01-02',
  '2026-01-03',
  '2026-01-04',
  '2026-01-05',
  '2026-01-06',
  '2026-01-07',
  '2026-01-08',
  '2026-01-09',
  '2026-02-23',
  '2026-03-08',
  '2026-03-09',
  '2026-05-01',
  '2026-05-09',
  '2026-05-11',
  '2026-06-12',
  '2026-11-04',
  '2026-12-31'
];

/**
 * Производственный календарь РФ на 2027 год:
 * нерабочие праздничные дни (ст. 112 ТК РФ) и переносы выходных дней, приходящихся на праздники.
 */
export const RF_PRODUCTION_CALENDAR_2027: readonly string[] = [
  '2027-01-01',
  '2027-01-02',
  '2027-01-03',
  '2027-01-04',
  '2027-01-05',
  '2027-01-06',
  '2027-01-07',
  '2027-01-08',
  '2027-02-23',
  '2027-03-08',
  '2027-05-01',
  '2027-05-03',
  '2027-05-09',
  '2027-05-10',
  '2027-06-12',
  '2027-06-14',
  '2027-11-04'
];

export const RF_PRODUCTION_CALENDARS: Record<2026 | 2027, readonly string[]> = {
  2026: RF_PRODUCTION_CALENDAR_2026,
  2027: RF_PRODUCTION_CALENDAR_2027
};

export function mergePresetHolidays(existing: unknown, year: 2026 | 2027): string[] {
  const current = normalizeHolidaysList(existing);
  const preset = RF_PRODUCTION_CALENDARS[year];
  return normalizeHolidaysList([...current, ...preset]);
}
