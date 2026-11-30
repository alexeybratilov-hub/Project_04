import {
  Column,
  ColumnType,
  DeadlineCellValue,
  DeadlineColumnConfig,
  Row,
  Tab
} from '../../types/database';
import { formatIsoToDisplay, parseFlexibleDateToIso } from './calendar';
import {
  evaluateDeadlineCell,
  formatDeadlineCellDisplay,
  hasAnyDeadlineCellContent,
  isDeadlineCellObject,
  normalizeDeadlineCellValue,
  normalizeDeadlineColumnConfig
} from './cellEvaluation';
import {
  DeadlineConversionTargetField,
  DeadlineEvaluateOptions,
  DeadlineLostFieldKey,
  DeadlineReverseExtractMode,
  FromDeadlineConversionPreview,
  ScalarConversionPreview,
  ToDeadlineConversionPreview
} from './types';

function isEmptyScalarCell(raw: unknown): boolean {
  if (raw === null || raw === undefined) return true;
  if (typeof raw === 'string') return raw.trim() === '';
  return false;
}

export function previewConversionToDeadline(
  rows: Row[],
  columnId: string,
  options?: { targetField?: DeadlineConversionTargetField }
): ToDeadlineConversionPreview {
  const targetField: DeadlineConversionTargetField = options?.targetField ?? 'actualDate';
  let recognizedCount = 0;
  let emptyCount = 0;
  let unrecognizedCount = 0;
  const unrecognizedSamples: Array<{ rowId: string; rawValue: string }> = [];

  for (const row of rows) {
    const raw = row[columnId];
    if (isDeadlineCellObject(raw)) {
      const norm = normalizeDeadlineCellValue(raw);
      if (!hasAnyDeadlineCellContent(norm)) {
        emptyCount += 1;
      } else if (norm.actualDate || norm.manualNextDate) {
        recognizedCount += 1;
      } else {
        unrecognizedCount += 1;
        if (unrecognizedSamples.length < 10) {
          unrecognizedSamples.push({
            rowId: row.id,
            rawValue: norm._rawOriginal || norm.note || ''
          });
        }
      }
      continue;
    }

    if (isEmptyScalarCell(raw)) {
      emptyCount += 1;
      continue;
    }

    const parsed = parseFlexibleDateToIso(raw);
    if (parsed) {
      recognizedCount += 1;
    } else {
      unrecognizedCount += 1;
      if (unrecognizedSamples.length < 10) {
        unrecognizedSamples.push({
          rowId: row.id,
          rawValue: String(raw).trim()
        });
      }
    }
  }

  return {
    totalRows: rows.length,
    recognizedCount,
    emptyCount,
    unrecognizedCount,
    unrecognizedSamples,
    targetField,
    canConvert: true
  };
}

export function convertRowsToDeadline(
  rows: Row[],
  columnId: string,
  options?: { targetField?: DeadlineConversionTargetField }
): { rows: Row[]; preview: ToDeadlineConversionPreview } {
  const targetField: DeadlineConversionTargetField = options?.targetField ?? 'actualDate';
  const preview = previewConversionToDeadline(rows, columnId, { targetField });

  const nextRows = rows.map((row) => {
    const raw = row[columnId];
    if (isDeadlineCellObject(raw)) {
      return {
        ...row,
        [columnId]: normalizeDeadlineCellValue(raw)
      };
    }

    if (isEmptyScalarCell(raw)) {
      return {
        ...row,
        [columnId]: {}
      };
    }

    const parsed = parseFlexibleDateToIso(raw);
    if (parsed) {
      const nextVal: DeadlineCellValue =
        targetField === 'manualNextDate' ? { manualNextDate: parsed } : { actualDate: parsed };
      return {
        ...row,
        [columnId]: nextVal
      };
    }

    return {
      ...row,
      [columnId]: { _rawOriginal: String(raw).trim() } satisfies DeadlineCellValue
    };
  });

  return { rows: nextRows, preview };
}

function getFilledDeadlineFields(norm: DeadlineCellValue): DeadlineLostFieldKey[] {
  const fields: DeadlineLostFieldKey[] = [];
  if (norm.actualDate) fields.push('actualDate');
  if (norm.manualNextDate) fields.push('manualNextDate');
  if (norm.note) fields.push('note');
  if (norm._rawOriginal) fields.push('_rawOriginal');
  return fields;
}

function getLostDeadlineFields(
  filledFields: ReadonlyArray<DeadlineLostFieldKey>,
  preservedFields: ReadonlyArray<DeadlineLostFieldKey>
): DeadlineLostFieldKey[] {
  return filledFields.filter((f) => !preservedFields.includes(f));
}

function extractValueFromDeadlineCell(
  raw: unknown,
  targetType: ColumnType,
  extractMode: DeadlineReverseExtractMode,
  config: DeadlineColumnConfig,
  options?: DeadlineEvaluateOptions
): {
  value: any;
  hasContent: boolean;
  lostReason?: string;
  partialLoss?: boolean;
  lostFields: DeadlineLostFieldKey[];
} {
  const norm = normalizeDeadlineCellValue(raw);
  const filledFields = getFilledDeadlineFields(norm);
  const hasContent = filledFields.length > 0;
  if (!hasContent) {
    return {
      value: targetType === 'boolean' ? false : '',
      hasContent: false,
      lostFields: []
    };
  }

  const ev = evaluateDeadlineCell(norm, config, options);

  if (targetType === 'date') {
    const picked =
      extractMode === 'actualDate' ? ev.actualDate : ev.effectiveNextDate;
    if (!picked) {
      return {
        value: '',
        hasContent: true,
        lostReason:
          extractMode === 'actualDate'
            ? 'Отсутствует фактическая дата'
            : 'Отсутствует плановая дата (возможно, сохранён только текст, примечание или факт для разового срока)',
        lostFields: filledFields
      };
    }
    const preserved: DeadlineLostFieldKey[] =
      extractMode === 'actualDate'
        ? ['actualDate']
        : ev.nextDateSource === 'manual'
          ? ['manualNextDate']
          : [];
    const lostFields = getLostDeadlineFields(filledFields, preserved);
    return {
      value: picked,
      hasContent: true,
      partialLoss: lostFields.length > 0,
      lostFields
    };
  }

  if (targetType === 'text') {
    if (extractMode === 'rawOriginal') {
      if (norm._rawOriginal) {
        const lostFields = getLostDeadlineFields(filledFields, ['_rawOriginal']);
        return {
          value: norm._rawOriginal,
          hasContent: true,
          partialLoss: lostFields.length > 0,
          lostFields
        };
      }
      const fallbackIso = ev.effectiveNextDate || ev.actualDate;
      if (fallbackIso) {
        const preserved: DeadlineLostFieldKey[] =
          norm.manualNextDate && fallbackIso === norm.manualNextDate
            ? ['manualNextDate']
            : norm.actualDate && fallbackIso === norm.actualDate
              ? ['actualDate']
              : [];
        const lostFields = getLostDeadlineFields(filledFields, preserved);
        return {
          value: formatIsoToDisplay(fallbackIso),
          hasContent: true,
          partialLoss: lostFields.length > 0,
          lostFields
        };
      }
      if (norm.note) {
        const lostFields = getLostDeadlineFields(filledFields, ['note']);
        return {
          value: norm.note,
          hasContent: true,
          partialLoss: lostFields.length > 0,
          lostFields
        };
      }
      return {
        value: '',
        hasContent: true,
        lostReason: 'Отсутствует исходный текст',
        lostFields: filledFields
      };
    }

    if (extractMode === 'actualDate') {
      const val = formatIsoToDisplay(ev.actualDate);
      if (!val) {
        return {
          value: '',
          hasContent: true,
          lostReason: 'Отсутствует фактическая дата',
          lostFields: filledFields
        };
      }
      const lostFields = getLostDeadlineFields(filledFields, ['actualDate']);
      return {
        value: val,
        hasContent: true,
        partialLoss: lostFields.length > 0,
        lostFields
      };
    }

    if (extractMode === 'effectiveNextDate') {
      const val = formatIsoToDisplay(ev.effectiveNextDate);
      if (!val) {
        return {
          value: '',
          hasContent: true,
          lostReason: 'Отсутствует плановая дата',
          lostFields: filledFields
        };
      }
      const preserved: DeadlineLostFieldKey[] =
        ev.nextDateSource === 'manual' ? ['manualNextDate'] : [];
      const lostFields = getLostDeadlineFields(filledFields, preserved);
      return {
        value: val,
        hasContent: true,
        partialLoss: lostFields.length > 0,
        lostFields
      };
    }

    // 'summary'
    const summaryText = formatDeadlineCellDisplay(norm, config, { ...options, mode: 'summary' });
    if (!summaryText) {
      return {
        value: '',
        hasContent: true,
        lostReason: 'Примечание не входит в краткую сводку (План / Статус / Факт)',
        lostFields: filledFields
      };
    }
    const preserved: DeadlineLostFieldKey[] = [];
    if (ev.status === 'completed' && formatIsoToDisplay(ev.actualDate)) {
      preserved.push('actualDate');
    } else if (ev.effectiveNextDate || ev.actualDate) {
      if (ev.nextDateSource === 'manual' && norm.manualNextDate) {
        preserved.push('manualNextDate');
      }
      if (norm.actualDate) {
        preserved.push('actualDate');
      }
    } else if (norm._rawOriginal) {
      preserved.push('_rawOriginal');
    }
    const lostFields = getLostDeadlineFields(filledFields, preserved);
    return {
      value: summaryText,
      hasContent: true,
      partialLoss: lostFields.length > 0,
      lostFields
    };
  }

  if (targetType === 'number') {
    const candidate = norm._rawOriginal?.trim();
    if (candidate && /^-?\d+(?:[.,]\d+)?$/.test(candidate)) {
      const lostFields = getLostDeadlineFields(filledFields, ['_rawOriginal']);
      return {
        value: Number(candidate.replace(',', '.')),
        hasContent: true,
        partialLoss: lostFields.length > 0,
        lostFields
      };
    }
    return {
      value: '',
      hasContent: true,
      lostReason: 'Значение контроля сроков не является числом',
      lostFields: filledFields
    };
  }

  if (targetType === 'boolean') {
    const rawLower = (norm._rawOriginal || '').trim().toLowerCase();
    if (['да', 'true', '1', 'yes'].includes(rawLower)) {
      const lostFields = getLostDeadlineFields(filledFields, ['_rawOriginal']);
      return {
        value: true,
        hasContent: true,
        partialLoss: lostFields.length > 0,
        lostFields
      };
    }
    if (['нет', 'false', '0', 'no'].includes(rawLower)) {
      const lostFields = getLostDeadlineFields(filledFields, ['_rawOriginal']);
      return {
        value: false,
        hasContent: true,
        partialLoss: lostFields.length > 0,
        lostFields
      };
    }
    return {
      value: false,
      hasContent: true,
      lostReason: 'Даты и статусы нельзя однозначно свести к «Да / Нет»',
      lostFields: filledFields
    };
  }

  if (targetType === 'select' || targetType === 'link') {
    if (norm._rawOriginal) {
      const lostFields = getLostDeadlineFields(filledFields, ['_rawOriginal']);
      return {
        value: norm._rawOriginal,
        hasContent: true,
        partialLoss: lostFields.length > 0,
        lostFields
      };
    }
    return {
      value: '',
      hasContent: true,
      lostReason: `Сложные данные контроля сроков несовместимы с типом «${targetType}»`,
      lostFields: filledFields
    };
  }

  return {
    value: '',
    hasContent: true,
    lostReason: `Несовместимый целевой тип «${targetType}»`,
    lostFields: filledFields
  };
}

export function previewConversionFromDeadline(
  rows: Row[],
  columnId: string,
  targetType: ColumnType,
  options?: DeadlineEvaluateOptions & {
    extractMode?: DeadlineReverseExtractMode;
    config?: Partial<DeadlineColumnConfig> | null;
  }
): FromDeadlineConversionPreview {
  const defaultExtract: DeadlineReverseExtractMode =
    targetType === 'date' ? 'effectiveNextDate' : 'summary';
  const extractMode = options?.extractMode ?? defaultExtract;
  const config = normalizeDeadlineColumnConfig(options?.config);

  let convertedCount = 0;
  let emptyCount = 0;
  let lostDataCount = 0;
  let partialLossCount = 0;
  const lostFieldsSummary: Record<DeadlineLostFieldKey, number> = {
    actualDate: 0,
    manualNextDate: 0,
    note: 0,
    _rawOriginal: 0
  };
  const samplesOfLostData: Array<{ rowId: string; summary: string; reason: string }> = [];

  for (const row of rows) {
    const res = extractValueFromDeadlineCell(row[columnId], targetType, extractMode, config, options);
    if (!res.hasContent) {
      emptyCount += 1;
      continue;
    }
    for (const field of res.lostFields) {
      lostFieldsSummary[field] += 1;
    }
    if (res.lostReason) {
      lostDataCount += 1;
      if (samplesOfLostData.length < 10) {
        const norm = normalizeDeadlineCellValue(row[columnId]);
        const summaryDisplay =
          formatDeadlineCellDisplay(row[columnId], config, { ...options, mode: 'summary' }) ||
          (norm.note ? `Прим.: ${norm.note}` : '');
        samplesOfLostData.push({
          rowId: row.id,
          summary: summaryDisplay,
          reason: res.lostReason
        });
      }
    } else {
      convertedCount += 1;
      if (res.partialLoss) {
        partialLossCount += 1;
      }
    }
  }

  return {
    totalRows: rows.length,
    convertedCount,
    emptyCount,
    lostDataCount,
    partialLossCount,
    lostFieldsSummary,
    samplesOfLostData,
    targetType,
    extractMode
  };
}

export function convertRowsFromDeadline(
  rows: Row[],
  columnId: string,
  targetType: ColumnType,
  options?: DeadlineEvaluateOptions & {
    extractMode?: DeadlineReverseExtractMode;
    config?: Partial<DeadlineColumnConfig> | null;
  }
): { rows: Row[]; preview: FromDeadlineConversionPreview } {
  const defaultExtract: DeadlineReverseExtractMode =
    targetType === 'date' ? 'effectiveNextDate' : 'summary';
  const extractMode = options?.extractMode ?? defaultExtract;
  const config = normalizeDeadlineColumnConfig(options?.config);
  const preview = previewConversionFromDeadline(rows, columnId, targetType, {
    ...options,
    extractMode,
    config
  });

  const nextRows = rows.map((row) => {
    const res = extractValueFromDeadlineCell(row[columnId], targetType, extractMode, config, options);
    return {
      ...row,
      [columnId]: res.value
    };
  });

  return { rows: nextRows, preview };
}

/**
 * Pure, atomic column type conversion on a cloned Tab.
 * Blocks conversions involving `relation` columns to preserve referential integrity.
 */
export function applyColumnTypeConversion(
  tab: Tab,
  columnId: string,
  nextType: ColumnType,
  options?: DeadlineEvaluateOptions & {
    targetField?: DeadlineConversionTargetField;
    extractMode?: DeadlineReverseExtractMode;
    deadlineConfig?: Partial<DeadlineColumnConfig> | null;
    selectOptions?: string[];
  }
): {
  tab: Tab;
  preview: ToDeadlineConversionPreview | FromDeadlineConversionPreview;
} {
  const col = tab.columns.find((c) => c.id === columnId);
  if (!col) {
    throw new Error(`Столбец ${columnId} не найден во вкладке «${tab.name}».`);
  }
  if (col.type === 'relation' || nextType === 'relation') {
    throw new Error(
      'Смена типа столбца со связью (relation) заблокирована. Сначала открепите связь в структуре таблицы.'
    );
  }

  if (nextType === 'deadline_control') {
    const nextConfig = normalizeDeadlineColumnConfig(options?.deadlineConfig ?? col.deadlineConfig);
    const { rows: nextRows, preview } = convertRowsToDeadline(tab.rows, columnId, {
      targetField: options?.targetField
    });
    const nextColumns: Column[] = tab.columns.map((c) => {
      if (c.id !== columnId) return c;
      const { options: _dropOpts, ...rest } = c;
      return {
        ...rest,
        type: 'deadline_control',
        deadlineConfig: nextConfig
      };
    });
    return {
      tab: { ...tab, columns: nextColumns, rows: nextRows },
      preview
    };
  }

  if (col.type === 'deadline_control') {
    const config = normalizeDeadlineColumnConfig(col.deadlineConfig);
    const { rows: nextRows, preview } = convertRowsFromDeadline(tab.rows, columnId, nextType, {
      ...options,
      config
    });
    const nextColumns: Column[] = tab.columns.map((c) => {
      if (c.id !== columnId) return c;
      const { deadlineConfig: _dropDeadline, options: _dropOpts, ...rest } = c;
      if (nextType === 'select') {
        const explicitOpts = Array.from(
          new Set((options?.selectOptions || []).map((s) => s.trim()).filter(Boolean))
        );
        const collectedOpts = Array.from(
          new Set(
            nextRows
              .map((r) => String(r[columnId] ?? '').trim())
              .filter(Boolean)
          )
        );
        const finalOpts =
          explicitOpts.length > 0
            ? explicitOpts
            : collectedOpts.length > 0
              ? collectedOpts
              : ['Значение 1', 'Значение 2'];
        return {
          ...rest,
          type: 'select',
          options: finalOpts
        };
      }
      return {
        ...rest,
        type: nextType
      };
    });
    return {
      tab: { ...tab, columns: nextColumns, rows: nextRows },
      preview
    };
  }

  throw new Error(
    `Конвертация между ${col.type} и ${nextType} не поддерживается сервисом контроля сроков.`
  );
}

function convertScalarCellValue(
  raw: unknown,
  sourceType: ColumnType,
  targetType: ColumnType
): {
  value: any;
  isEmpty: boolean;
  lostReason?: string;
} {
  if (raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '')) {
    return {
      value: targetType === 'boolean' ? false : '',
      isEmpty: true
    };
  }

  if (targetType === 'text' || targetType === 'select' || targetType === 'link') {
    if (typeof raw === 'boolean') {
      return { value: raw ? 'Да' : 'Нет', isEmpty: false };
    }
    if (sourceType === 'date') {
      const iso = parseFlexibleDateToIso(raw);
      return { value: iso || String(raw).trim(), isEmpty: false };
    }
    return { value: String(raw).trim(), isEmpty: false };
  }

  if (targetType === 'date') {
    const parsed = parseFlexibleDateToIso(raw);
    if (parsed) {
      return { value: parsed, isEmpty: false };
    }
    return {
      value: '',
      isEmpty: false,
      lostReason: 'Значение не распознано как календарная дата (ожидается ГГГГ-ММ-ДД или ДД.ММ.ГГГГ)'
    };
  }

  if (targetType === 'number') {
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return { value: raw, isEmpty: false };
    }
    if (typeof raw === 'boolean') {
      return { value: raw ? 1 : 0, isEmpty: false };
    }
    const normalized = String(raw).trim().replace(/\s+/g, '').replace(',', '.');
    if (/^-?\d+(?:\.\d+)?$/.test(normalized)) {
      return { value: Number(normalized), isEmpty: false };
    }
    return {
      value: '',
      isEmpty: false,
      lostReason: 'Значение не является числом'
    };
  }

  if (targetType === 'boolean') {
    if (typeof raw === 'boolean') {
      return { value: raw, isEmpty: false };
    }
    const lower = String(raw).trim().toLowerCase();
    if (['да', 'true', '1', 'yes', '+'].includes(lower)) {
      return { value: true, isEmpty: false };
    }
    if (['нет', 'false', '0', 'no', '-'].includes(lower)) {
      return { value: false, isEmpty: false };
    }
    return {
      value: false,
      isEmpty: false,
      lostReason: 'Текст нельзя однозначно преобразовать в «Да / Нет»'
    };
  }

  return { value: String(raw).trim(), isEmpty: false };
}

export function previewScalarConversion(
  rows: Row[],
  columnId: string,
  sourceType: ColumnType,
  targetType: ColumnType
): ScalarConversionPreview {
  let convertedCount = 0;
  let emptyCount = 0;
  let lostDataCount = 0;
  const samplesOfLostData: Array<{ rowId: string; rawValue: string; reason: string }> = [];

  for (const row of rows) {
    const res = convertScalarCellValue(row[columnId], sourceType, targetType);
    if (res.isEmpty) {
      emptyCount += 1;
    } else if (res.lostReason) {
      lostDataCount += 1;
      if (samplesOfLostData.length < 10) {
        samplesOfLostData.push({
          rowId: row.id,
          rawValue: String(row[columnId] ?? '').trim(),
          reason: res.lostReason
        });
      }
    } else {
      convertedCount += 1;
    }
  }

  return {
    totalRows: rows.length,
    convertedCount,
    emptyCount,
    lostDataCount,
    samplesOfLostData,
    sourceType,
    targetType
  };
}

export function applyScalarColumnTypeConversion(
  tab: Tab,
  columnId: string,
  targetType: ColumnType,
  options?: { selectOptions?: string[] }
): {
  tab: Tab;
  preview: ScalarConversionPreview;
} {
  const col = tab.columns.find((c) => c.id === columnId);
  if (!col) {
    throw new Error(`Столбец ${columnId} не найден во вкладке «${tab.name}».`);
  }
  if (col.type === 'relation' || targetType === 'relation') {
    throw new Error(
      'Смена типа столбца со связью (relation) заблокирована. Сначала открепите связь в структуре таблицы.'
    );
  }
  if (col.type === 'deadline_control' || targetType === 'deadline_control') {
    throw new Error('Для конвертации контроля сроков используйте applyColumnTypeConversion.');
  }

  const preview = previewScalarConversion(tab.rows, columnId, col.type, targetType);
  const nextRows = tab.rows.map((row) => ({
    ...row,
    [columnId]: convertScalarCellValue(row[columnId], col.type, targetType).value
  }));

  const nextColumns: Column[] = tab.columns.map((c) => {
    if (c.id !== columnId) return c;
    const { options: _dropOpts, deadlineConfig: _dropDeadline, ...rest } = c;
    if (targetType === 'select') {
      const explicit = (options?.selectOptions || []).map((s) => s.trim()).filter(Boolean);
      const collected = Array.from(
        new Set(nextRows.map((r) => String(r[columnId] ?? '').trim()).filter(Boolean))
      );
      const finalOpts = explicit.length > 0 ? explicit : collected;
      return {
        ...rest,
        type: 'select',
        options: finalOpts.length > 0 ? finalOpts : ['Значение 1', 'Значение 2']
      };
    }
    return {
      ...rest,
      type: targetType
    };
  });

  return {
    tab: { ...tab, columns: nextColumns, rows: nextRows },
    preview
  };
}
