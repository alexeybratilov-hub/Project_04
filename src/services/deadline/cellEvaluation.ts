import {
  DeadlineCellValue,
  DeadlineColumnConfig,
  DeadlinePeriodicityUnit,
  DeadlineWarningDayType
} from '../../types/database';
import {
  addCalendarDays,
  addCalendarMonths,
  addCalendarYears,
  diffCalendarDays,
  diffWorkingDays,
  formatIsoToDisplay,
  getTodayIso,
  normalizeHolidaysList,
  parseFlexibleDateToIso
} from './calendar';
import {
  DEADLINE_PERIODICITY_PRESETS,
  DEADLINE_STATUS_LABELS,
  DEADLINE_WARNING_PRESETS,
  DEFAULT_DEADLINE_COLUMN_CONFIG,
  DeadlineDisplayMode,
  DeadlineEvaluateOptions,
  DeadlineEvaluation,
  DeadlineLastExecutionStatus,
  DeadlineNextDateSource,
  DeadlinePeriodicityPresetId,
  DeadlineStatus,
  MAX_DEADLINE_PERIODICITY_VALUE
} from './types';

export function normalizeDeadlineColumnConfig(
  raw?: Partial<DeadlineColumnConfig> | null
): DeadlineColumnConfig {
  const validUnits: Set<DeadlinePeriodicityUnit> = new Set(['days', 'months', 'years']);
  const validDayTypes: Set<DeadlineWarningDayType> = new Set(['calendar', 'working']);

  const periodicityUnit: DeadlinePeriodicityUnit =
    raw?.periodicityUnit && validUnits.has(raw.periodicityUnit)
      ? raw.periodicityUnit
      : DEFAULT_DEADLINE_COLUMN_CONFIG.periodicityUnit;

  const rawPeriodicityVal = Number(raw?.periodicityValue);
  const periodicityValue =
    raw?.periodicityValue !== undefined &&
    raw?.periodicityValue !== null &&
    Number.isFinite(rawPeriodicityVal) &&
    rawPeriodicityVal >= 0
      ? Math.floor(rawPeriodicityVal)
      : DEFAULT_DEADLINE_COLUMN_CONFIG.periodicityValue;

  const warningDayType: DeadlineWarningDayType =
    raw?.warningDayType && validDayTypes.has(raw.warningDayType)
      ? raw.warningDayType
      : DEFAULT_DEADLINE_COLUMN_CONFIG.warningDayType;

  const rawWarningVal = Number(raw?.warningValue);
  const warningValue =
    raw?.warningValue !== undefined &&
    raw?.warningValue !== null &&
    Number.isFinite(rawWarningVal) &&
    rawWarningVal >= 0
      ? Math.floor(rawWarningVal)
      : DEFAULT_DEADLINE_COLUMN_CONFIG.warningValue;

  return {
    periodicityValue,
    periodicityUnit,
    warningValue,
    warningDayType
  };
}

export function isDeadlineCellObject(raw: unknown): raw is DeadlineCellValue {
  return Boolean(raw) && typeof raw === 'object' && !Array.isArray(raw) && !(raw instanceof Date);
}

/**
 * Safely normalizes any raw cell value into minimal DeadlineCellValue
 * without `completed`/`completedAt` and without losing unparsed text.
 */
export function normalizeDeadlineCellValue(raw: unknown): DeadlineCellValue {
  if (raw === null || raw === undefined) return {};

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return {};
    const parsed = parseFlexibleDateToIso(trimmed);
    return parsed ? { actualDate: parsed } : { _rawOriginal: trimmed };
  }

  if (typeof raw === 'number') {
    const parsed = parseFlexibleDateToIso(raw);
    return parsed ? { actualDate: parsed } : { _rawOriginal: String(raw) };
  }

  if (raw instanceof Date) {
    const parsed = parseFlexibleDateToIso(raw);
    return parsed ? { actualDate: parsed } : {};
  }

  if (isDeadlineCellObject(raw)) {
    const obj = raw as Record<string, unknown>;
    const out: DeadlineCellValue = {};

    const actualParsed = parseFlexibleDateToIso(obj.actualDate);
    const manualParsed = parseFlexibleDateToIso(obj.manualNextDate);

    if (actualParsed) {
      out.actualDate = actualParsed;
    }
    if (manualParsed) {
      out.manualNextDate = manualParsed;
    }

    if (typeof obj.note === 'string' && obj.note.trim()) {
      out.note = obj.note.trim();
    }

    if (typeof obj._rawOriginal === 'string' && obj._rawOriginal.trim()) {
      out._rawOriginal = obj._rawOriginal.trim();
    } else if (!actualParsed && typeof obj.actualDate === 'string' && obj.actualDate.trim()) {
      out._rawOriginal = obj.actualDate.trim();
    } else if (!manualParsed && typeof obj.manualNextDate === 'string' && obj.manualNextDate.trim()) {
      out._rawOriginal = obj.manualNextDate.trim();
    }

    return out;
  }

  return { _rawOriginal: String(raw) };
}

export function hasAnyDeadlineCellContent(val: DeadlineCellValue): boolean {
  return Boolean(val.actualDate || val.manualNextDate || val.note || val._rawOriginal);
}

export function calculateNextDate(
  actualDate: string,
  rawConfig?: Partial<DeadlineColumnConfig> | null
): string | undefined {
  const iso = parseFlexibleDateToIso(actualDate);
  if (!iso) return undefined;
  const config = normalizeDeadlineColumnConfig(rawConfig);
  if (config.periodicityValue <= 0) return undefined;

  switch (config.periodicityUnit) {
    case 'days':
      return addCalendarDays(iso, config.periodicityValue);
    case 'months':
      return addCalendarMonths(iso, config.periodicityValue);
    case 'years':
      return addCalendarYears(iso, config.periodicityValue);
  }
}

export function evaluateDeadlineCell(
  rawValue: unknown,
  rawConfig?: Partial<DeadlineColumnConfig> | null,
  options?: DeadlineEvaluateOptions
): DeadlineEvaluation {
  const todayIso =
    (options?.todayIso ? parseFlexibleDateToIso(options.todayIso) : undefined) || getTodayIso();
  const holidaysSet =
    options?.holidaysSet ??
    new Set<string>(options?.holidays ? normalizeHolidaysList(options.holidays) : []);

  const config = normalizeDeadlineColumnConfig(rawConfig);
  const value = normalizeDeadlineCellValue(rawValue);
  const actualDate = value.actualDate;
  const manualNextDate = value.manualNextDate;
  const lastExecution: DeadlineLastExecutionStatus = actualDate ? 'performed' : 'none';
  const isOneTime = config.periodicityValue === 0;

  const calculatedNextDate = actualDate ? calculateNextDate(actualDate, config) : undefined;
  const effectiveNextDate = manualNextDate ?? calculatedNextDate;
  const nextDateSource: DeadlineNextDateSource = manualNextDate
    ? 'manual'
    : calculatedNextDate
      ? 'auto'
      : 'none';

  if (!effectiveNextDate) {
    const status: DeadlineStatus = isOneTime && actualDate ? 'completed' : 'missing_data';
    return {
      value,
      config,
      lastExecution,
      actualDate,
      calculatedNextDate,
      manualNextDate,
      effectiveNextDate: undefined,
      nextDateSource: 'none',
      status,
      statusLabel: DEADLINE_STATUS_LABELS[status],
      isOneTime
    };
  }

  const calendarDaysRemaining = diffCalendarDays(todayIso, effectiveNextDate);
  const workingDaysRemaining = diffWorkingDays(todayIso, effectiveNextDate, holidaysSet);
  const daysRemaining =
    config.warningDayType === 'working' ? workingDaysRemaining : calendarDaysRemaining;

  // Overdue check MUST always compare calendar dates (e.g. due Friday, today Saturday => overdue)
  let status: DeadlineStatus;
  if (effectiveNextDate < todayIso) {
    status = 'overdue';
  } else if (daysRemaining <= config.warningValue) {
    status = 'due_soon';
  } else {
    status = 'scheduled';
  }

  return {
    value,
    config,
    lastExecution,
    actualDate,
    calculatedNextDate,
    manualNextDate,
    effectiveNextDate,
    nextDateSource,
    status,
    statusLabel: DEADLINE_STATUS_LABELS[status],
    calendarDaysRemaining,
    workingDaysRemaining,
    daysRemaining,
    isOneTime
  };
}

/**
 * Sets a new actualDate and ALWAYS resets stale manualNextDate
 * unless an explicit new manualNextDate is supplied in the same action.
 */
export function applyActualDateUpdate(
  prevRaw: unknown,
  newActualDate: string | undefined | null,
  options?: { explicitManualNextDate?: string | null; note?: string | null }
): DeadlineCellValue {
  const prev = normalizeDeadlineCellValue(prevRaw);
  const nextActual =
    newActualDate === null || newActualDate === undefined || newActualDate === ''
      ? undefined
      : parseFlexibleDateToIso(newActualDate);

  const nextManual =
    options?.explicitManualNextDate === null ||
    options?.explicitManualNextDate === undefined ||
    options?.explicitManualNextDate === ''
      ? undefined
      : parseFlexibleDateToIso(options.explicitManualNextDate);

  const nextNote =
    options?.note === undefined
      ? prev.note
      : options.note === null || options.note.trim() === ''
        ? undefined
        : options.note.trim();

  const out: DeadlineCellValue = {};
  if (nextActual) out.actualDate = nextActual;
  if (nextManual) out.manualNextDate = nextManual;
  if (nextNote) out.note = nextNote;
  if (prev._rawOriginal) out._rawOriginal = prev._rawOriginal;
  return out;
}

export function markDeadlineCompletedToday(
  prevRaw: unknown,
  todayIso: string = getTodayIso()
): DeadlineCellValue {
  const validToday = parseFlexibleDateToIso(todayIso) || getTodayIso();
  return applyActualDateUpdate(prevRaw, validToday);
}

/**
 * Flexible cell update helper (e.g. for popover edits).
 * If actualDate is changed to a new date and manualNextDate isn't explicitly passed in the patch,
 * old manualNextDate is automatically reset so the next cycle recalculates cleanly.
 */
export function updateDeadlineCellValue(
  prevRaw: unknown,
  patch: {
    actualDate?: string | null;
    manualNextDate?: string | null;
    note?: string | null;
    _rawOriginal?: string | null;
  }
): DeadlineCellValue {
  const prev = normalizeDeadlineCellValue(prevRaw);

  let nextActual = prev.actualDate;
  if (patch.actualDate !== undefined) {
    nextActual =
      patch.actualDate === null || patch.actualDate === ''
        ? undefined
        : parseFlexibleDateToIso(patch.actualDate);
  }

  const actualDateChanged = patch.actualDate !== undefined && nextActual !== prev.actualDate;

  let nextManual = prev.manualNextDate;
  if (patch.manualNextDate !== undefined) {
    nextManual =
      patch.manualNextDate === null || patch.manualNextDate === ''
        ? undefined
        : parseFlexibleDateToIso(patch.manualNextDate);
  } else if (actualDateChanged && nextActual !== undefined) {
    nextManual = undefined;
  }

  let nextNote = prev.note;
  if (patch.note !== undefined) {
    nextNote =
      patch.note === null || patch.note.trim() === '' ? undefined : patch.note.trim();
  }

  let nextRawOriginal = prev._rawOriginal;
  if (patch._rawOriginal !== undefined) {
    nextRawOriginal =
      patch._rawOriginal === null || patch._rawOriginal.trim() === ''
        ? undefined
        : patch._rawOriginal.trim();
  }

  const out: DeadlineCellValue = {};
  if (nextActual) out.actualDate = nextActual;
  if (nextManual) out.manualNextDate = nextManual;
  if (nextNote) out.note = nextNote;
  if (nextRawOriginal) out._rawOriginal = nextRawOriginal;
  return out;
}

/**
 * Unified display formatter for TSV, Excel export, and DOCX/PDF tags
 * preventing [object Object] anywhere a deadline_control cell is serialized.
 */
export function formatDeadlineCellDisplay(
  rawValue: unknown,
  rawConfig?: Partial<DeadlineColumnConfig> | null,
  options?: DeadlineEvaluateOptions & { mode?: DeadlineDisplayMode }
): string {
  const mode: DeadlineDisplayMode = options?.mode ?? 'summary';
  const ev = evaluateDeadlineCell(rawValue, rawConfig, options);

  if (mode === 'status') {
    return ev.statusLabel;
  }

  if (mode === 'actual_date') {
    return formatIsoToDisplay(ev.actualDate);
  }

  if (mode === 'next_date') {
    if (ev.effectiveNextDate) return formatIsoToDisplay(ev.effectiveNextDate);
    if (ev.status === 'completed' && ev.actualDate) return formatIsoToDisplay(ev.actualDate);
    return ev.value._rawOriginal || '';
  }

  const nextDisp = formatIsoToDisplay(ev.effectiveNextDate);
  const actualDisp = formatIsoToDisplay(ev.actualDate);

  if (mode === 'tsv' || mode === 'summary') {
    if (ev.status === 'completed' && actualDisp) {
      return `Выполнено: ${actualDisp}`;
    }
    const parts: string[] = [];
    if (nextDisp) {
      const manualTag = ev.nextDateSource === 'manual' ? ', ручн.' : '';
      parts.push(`План: ${nextDisp} (${ev.statusLabel}${manualTag})`);
    }
    if (actualDisp) {
      parts.push(`Факт: ${actualDisp}`);
    }
    if (parts.length > 0) {
      return parts.join(' | ');
    }
    if (ev.value._rawOriginal) {
      return ev.value._rawOriginal;
    }
    return '';
  }

  return '';
}

/**
 * Lossless single-column Excel serialization for `deadline_control` cells.
 */
export function formatDeadlineCellForExcel(
  rawValue: unknown,
  rawConfig?: Partial<DeadlineColumnConfig> | null,
  options?: DeadlineEvaluateOptions
): string {
  const ev = evaluateDeadlineCell(rawValue, rawConfig, options);
  if (!hasAnyDeadlineCellContent(ev.value)) {
    return '';
  }

  const nextDisp = formatIsoToDisplay(ev.effectiveNextDate);
  const actualDisp = formatIsoToDisplay(ev.actualDate);
  const parts: string[] = [];

  if (ev.status === 'completed' && actualDisp) {
    parts.push(`Выполнено: ${actualDisp}`);
  } else {
    if (nextDisp) {
      const manualTag = ev.nextDateSource === 'manual' ? ', ручн.' : '';
      parts.push(`План: ${nextDisp} (${ev.statusLabel}${manualTag})`);
    }
    if (actualDisp) {
      parts.push(`Факт: ${actualDisp}`);
    }
  }

  const hasDateParts = parts.length > 0;
  if (ev.value._rawOriginal) {
    if (!hasDateParts && !ev.value.note) {
      return ev.value._rawOriginal;
    }
    parts.push(`Исх.: ${ev.value._rawOriginal}`);
  }

  if (ev.value.note) {
    parts.push(`Прим.: ${ev.value.note}`);
  }

  return parts.join(' | ');
}

const KNOWN_STATUS_MARKERS = [
  'просрочено',
  'скоро',
  'запланировано',
  'выполнено',
  'данные отсутствуют'
];

/**
 * Parses Excel/clipboard cell input for a `deadline_control` column back into DeadlineCellValue
 * without losing `actualDate`, `manualNextDate`, `note`, or `_rawOriginal`.
 */
export function parseDeadlineCellFromExcel(raw: unknown): DeadlineCellValue {
  if (raw === null || raw === undefined) return {};

  if (isDeadlineCellObject(raw)) {
    return normalizeDeadlineCellValue(raw);
  }

  if (raw instanceof Date || typeof raw === 'number') {
    const parsed = parseFlexibleDateToIso(raw);
    return parsed ? { actualDate: parsed } : { _rawOriginal: String(raw) };
  }

  if (typeof raw !== 'string') {
    return { _rawOriginal: String(raw) };
  }

  const trimmed = raw.trim();
  if (!trimmed) return {};

  // Check if input uses structured markers exported by OT-Baza (План:/Факт:/Выполнено:/Исх.:/Прим.:)
  const hasStructuredMarker =
    /(?:^|\|\s*)(План(?:\s*\([^)]*\))?|Факт|Выполнено|Исх\.?|Прим\.?)\s*:/i.test(trimmed);

  if (hasStructuredMarker) {
    let working = trimmed;
    let note: string | undefined;
    let rawOriginal: string | undefined;

    // Extract trailing "Прим.:" first so pipes inside note text are preserved intact
    const noteMatch = /(?:^|\|\s*)Прим\.?\s*:\s*([\s\S]*)$/i.exec(working);
    if (noteMatch) {
      const noteText = noteMatch[1].trim();
      if (noteText) note = noteText;
      working = working.slice(0, noteMatch.index).trim();
    }

    // Extract "Исх.:" if present
    const origMatch = /(?:^|\|\s*)Исх\.?\s*:\s*([\s\S]*?)(?=(?:\|\s*(?:План(?:\s*\([^)]*\))?|Факт|Выполнено)\s*:|$))/i.exec(
      working
    );
    if (origMatch) {
      const origText = origMatch[1].trim();
      if (origText) rawOriginal = origText;
      working = (
        working.slice(0, origMatch.index) +
        working.slice(origMatch.index + origMatch[0].length)
      )
        .replace(/^\s*\|\s*|\s*\|\s*$/g, '')
        .trim();
    }

    let actualDate: string | undefined;
    let planDate: string | undefined;
    let planExplicitManual = false;
    let planHasAutoOrStatusTag = false;

    const segments = working
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);

    for (const seg of segments) {
      const segMatch = /^(План(?:\s*\([^)]*\))?|Факт|Выполнено)\s*:\s*(.+)$/i.exec(seg);
      if (!segMatch) {
        if (!rawOriginal) rawOriginal = seg;
        continue;
      }
      const label = segMatch[1].toLowerCase();
      const body = segMatch[2].trim();
      const dateTokenMatch = /^(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[./]\d{1,2}[./]\d{4})(?:\s*(.*))?$/.exec(
        body
      );
      const parsedDate = dateTokenMatch
        ? parseFlexibleDateToIso(dateTokenMatch[1])
        : parseFlexibleDateToIso(body);
      const trailingMeta = `${label} ${dateTokenMatch?.[2] || ''}`.toLowerCase();

      if (!parsedDate) {
        if (!rawOriginal) rawOriginal = seg;
        continue;
      }

      if (label.startsWith('факт') || label.startsWith('выполнено')) {
        actualDate = parsedDate;
      } else if (label.startsWith('план')) {
        planDate = parsedDate;
        if (trailingMeta.includes('ручн')) {
          planExplicitManual = true;
        } else if (
          trailingMeta.includes('авто') ||
          KNOWN_STATUS_MARKERS.some((statusWord) => trailingMeta.includes(statusWord))
        ) {
          planHasAutoOrStatusTag = true;
        }
      }
    }

    let manualNextDate: string | undefined;
    if (planDate) {
      if (planExplicitManual || !planHasAutoOrStatusTag || !actualDate) {
        manualNextDate = planDate;
      }
    }

    const out: DeadlineCellValue = {};
    if (actualDate) out.actualDate = actualDate;
    if (manualNextDate) out.manualNextDate = manualNextDate;
    if (note) out.note = note;
    if (rawOriginal) out._rawOriginal = rawOriginal;

    if (hasAnyDeadlineCellContent(out)) {
      return out;
    }
    return { _rawOriginal: trimmed };
  }

  const plainIso = parseFlexibleDateToIso(trimmed);
  if (plainIso) {
    return { actualDate: plainIso };
  }

  return { _rawOriginal: trimmed };
}

export function detectPeriodicityPreset(
  periodicityValue: number,
  periodicityUnit: DeadlinePeriodicityUnit
): DeadlinePeriodicityPresetId {
  const match = DEADLINE_PERIODICITY_PRESETS.find(
    (p) => p.value === periodicityValue && p.unit === periodicityUnit
  );
  return match ? match.id : 'manual';
}

export function isStandardWarningPreset(warningValue: number): boolean {
  return DEADLINE_WARNING_PRESETS.some((p) => p.value === warningValue);
}

export function validateDeadlinePeriodicityInput(
  rawInput: string | number
): { ok: true; value: number } | { ok: false; error: string } {
  const str = String(rawInput ?? '').trim();
  if (!str) {
    return {
      ok: false,
      error: 'Укажите числовое значение периодичности (0 — разовое мероприятие).'
    };
  }
  if (!/^\d+$/.test(str)) {
    return {
      ok: false,
      error: 'Периодичность должна быть целым неотрицательным числом.'
    };
  }
  const num = Number(str);
  if (!Number.isSafeInteger(num) || num < 0) {
    return {
      ok: false,
      error: 'Периодичность не может быть отрицательной.'
    };
  }
  if (num > MAX_DEADLINE_PERIODICITY_VALUE) {
    return {
      ok: false,
      error: `Максимально допустимое значение периодичности — ${MAX_DEADLINE_PERIODICITY_VALUE}.`
    };
  }
  return { ok: true, value: num };
}

export function formatDeadlineConfigShortSummary(
  rawConfig?: Partial<DeadlineColumnConfig> | null
): string {
  const cfg = normalizeDeadlineColumnConfig(rawConfig);
  const presetId = detectPeriodicityPreset(cfg.periodicityValue, cfg.periodicityUnit);
  const preset = DEADLINE_PERIODICITY_PRESETS.find((p) => p.id === presetId);

  let periodicityLabel: string;
  if (preset) {
    periodicityLabel = preset.label;
  } else if (cfg.periodicityValue === 0) {
    periodicityLabel = 'Разовое (0)';
  } else {
    const unitText =
      cfg.periodicityUnit === 'days'
        ? 'дн.'
        : cfg.periodicityUnit === 'years'
          ? 'г./лет'
          : 'мес.';
    periodicityLabel = `Раз в ${cfg.periodicityValue} ${unitText}`;
  }

  const warningUnit = cfg.warningDayType === 'working' ? 'раб. дн.' : 'кал. дн.';
  return `${periodicityLabel} · предупр. за ${cfg.warningValue} ${warningUnit}`;
}

export function formatDeadlinePeriodicityOnly(
  rawConfig?: Partial<DeadlineColumnConfig> | null
): string {
  const cfg = normalizeDeadlineColumnConfig(rawConfig);
  const presetId = detectPeriodicityPreset(cfg.periodicityValue, cfg.periodicityUnit);
  const preset = DEADLINE_PERIODICITY_PRESETS.find((p) => p.id === presetId);
  if (preset) return preset.label;
  if (cfg.periodicityValue === 0) return 'Разовое';
  const unitText =
    cfg.periodicityUnit === 'days'
      ? 'дн.'
      : cfg.periodicityUnit === 'years'
        ? 'г./лет'
        : 'мес.';
  return `Раз в ${cfg.periodicityValue} ${unitText}`;
}
