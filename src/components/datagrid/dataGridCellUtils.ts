import { Column, ColumnType } from '../../types/database';
import {
  DEFAULT_DEADLINE_COLUMN_CONFIG,
  DeadlineEvaluation,
  evaluateDeadlineCell,
  formatIsoToDisplay
} from '../../services/deadlineService';
import { createUniqueId } from '../../services/integrityService';
import { getDeadlineStatusToneClasses } from '../DeadlineCellPopover';

export const MIN_COLUMN_WIDTH = 88;
export const MAX_COLUMN_WIDTH = 800;
export const DEFAULT_COLUMN_WIDTH = 180;
export const NARROW_HEADER_BREAKPOINT = 120;
/** SPEC 20261129-ot-mobile §10.6: порог переноса считается по ширине колонки, не контента. */
export const TEXT_WRAP_MIN_WIDTH = 200;

/**
 * Колонки с идентифицирующими данными работника (AGENTS.md §5.1: «ФИО — переносить
 * при необходимости, не допускать потери фамилии», должность и подразделение —
 * переносить по словам). Для них перенос включён всегда при любой ширине, обрезка
 * с многоточием запрещена (SPEC §10.6).
 */
export function isAlwaysWrappedColumn(column: Pick<Column, 'id' | 'name'>): boolean {
  const colId = String(column.id || '').toLowerCase();
  const colName = String(column.name || '').trim().toLowerCase();

  if (/(^|_)(fio|f\.i\.o|worker_name|emp_name)($|_)/.test(colId)) return true;
  if (/(^|_)(position|pos_title|emp_pos|emp_position)($|_)/.test(colId)) return true;
  if (/(^|_)(dept|department|division|podrazdelenie)($|_)/.test(colId)) return true;

  return /^(фио|ф\.\s*и\.\s*о|работник|сотрудник|пострадавш|должност|подразделен|професси)/.test(
    colName
  );
}

export function clampColumnWidth(width?: number): number {
  const raw =
    typeof width === 'number' && Number.isFinite(width) ? width : DEFAULT_COLUMN_WIDTH;
  return Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_COLUMN_WIDTH, Math.round(raw)));
}

export function createQuickAddColumn(
  name: string,
  type: ColumnType,
  id: string = createUniqueId('col')
): Column {
  return {
    id,
    name,
    type,
    width: type === 'deadline_control' ? 210 : 180,
    options: type === 'select' ? ['Вариант 1', 'Вариант 2'] : undefined,
    deadlineConfig:
      type === 'deadline_control' ? { ...DEFAULT_DEADLINE_COLUMN_CONFIG } : undefined
  };
}

export interface DeadlineCellDisplayModel {
  evaluation: DeadlineEvaluation;
  primaryText: string;
  secondaryText: string | null;
  badgeLabel: string;
  badgeToneClasses: string;
  isManual: boolean;
  isEmpty: boolean;
  hasRawOriginal: boolean;
  rawOriginalText?: string;
  noteText?: string;
  tooltip: string;
}

export function getDeadlineCellDisplayModel(
  rawValue: unknown,
  column: Column,
  options?: { todayIso?: string; holidaysSet?: Set<string>; holidays?: string[] }
): DeadlineCellDisplayModel {
  const evaluation = evaluateDeadlineCell(rawValue, column.deadlineConfig, options);
  const nextDisp = formatIsoToDisplay(evaluation.effectiveNextDate);
  const actualDisp = formatIsoToDisplay(evaluation.actualDate);
  const isManual = evaluation.nextDateSource === 'manual';
  const rawOriginalText = evaluation.value._rawOriginal;
  const hasRawOriginal = Boolean(rawOriginalText);
  const noteText = evaluation.value.note;
  const isEmpty = !nextDisp && !actualDisp && !hasRawOriginal && !noteText;

  let primaryText = 'Не задан';
  if (evaluation.status === 'completed' && actualDisp) {
    primaryText = actualDisp;
  } else if (nextDisp) {
    primaryText = nextDisp;
  } else if (actualDisp) {
    primaryText = actualDisp;
  } else if (hasRawOriginal && rawOriginalText) {
    primaryText = rawOriginalText;
  }

  let secondaryText: string | null = null;
  if (evaluation.status === 'completed') {
    secondaryText = noteText || 'Разовое мероприятие';
  } else if (nextDisp && actualDisp) {
    secondaryText = `Факт: ${actualDisp}`;
  } else if (nextDisp && !actualDisp) {
    secondaryText = 'Факт не указан';
  } else if (hasRawOriginal) {
    secondaryText = 'Требует уточнения';
  } else if (noteText) {
    secondaryText = noteText;
  }

  const tooltipParts: string[] = [];
  if (evaluation.status === 'completed' && actualDisp) {
    tooltipParts.push(`Выполнено ${actualDisp} (разовое)`);
  } else {
    if (nextDisp) {
      tooltipParts.push(`Следующий срок: ${nextDisp} (${isManual ? 'вручную' : 'авто'})`);
    }
    if (actualDisp) {
      tooltipParts.push(`Последнее выполнение: ${actualDisp}`);
    }
  }
  tooltipParts.push(`Статус: ${evaluation.statusLabel}`);
  if (rawOriginalText) {
    tooltipParts.push(`Исходный текст: «${rawOriginalText}»`);
  }
  if (noteText) {
    tooltipParts.push(`Примечание: ${noteText}`);
  }
  tooltipParts.push('Двойной клик / F2 / Enter — изменить даты');

  return {
    evaluation,
    primaryText,
    secondaryText,
    badgeLabel: evaluation.statusLabel,
    badgeToneClasses: getDeadlineStatusToneClasses(evaluation.status),
    isManual,
    isEmpty,
    hasRawOriginal,
    rawOriginalText,
    noteText,
    tooltip: tooltipParts.join(' · ')
  };
}

export function getCellSearchableText(
  val: unknown,
  column: Column,
  options?: { todayIso?: string; holidaysSet?: Set<string> }
): string {
  if (column.type === 'deadline_control') {
    const ev = evaluateDeadlineCell(val, column.deadlineConfig, options);
    const parts = [
      ev.actualDate,
      formatIsoToDisplay(ev.actualDate),
      ev.effectiveNextDate,
      formatIsoToDisplay(ev.effectiveNextDate),
      ev.statusLabel,
      ev.value.note,
      ev.value._rawOriginal,
      ev.nextDateSource === 'manual' ? 'ручн вручную' : ''
    ].filter((part): part is string => Boolean(part));
    return parts.join(' ').toLowerCase();
  }
  if (val === undefined || val === null || typeof val === 'object') return '';
  return String(val).toLowerCase();
}

export function compareGridCellValues(
  valA: unknown,
  valB: unknown,
  column: Column | undefined,
  sortDir: 'asc' | 'desc',
  options?: { todayIso?: string; holidaysSet?: Set<string> }
): number {
  if (column?.type === 'deadline_control') {
    const evA = evaluateDeadlineCell(valA, column.deadlineConfig, options);
    const evB = evaluateDeadlineCell(valB, column.deadlineConfig, options);
    const keyA = evA.effectiveNextDate || evA.actualDate || '';
    const keyB = evB.effectiveNextDate || evB.actualDate || '';
    if (keyA === keyB) {
      const fallbackA = (evA.actualDate || evA.value.note || evA.value._rawOriginal || '').toLowerCase();
      const fallbackB = (evB.actualDate || evB.value.note || evB.value._rawOriginal || '').toLowerCase();
      if (fallbackA === fallbackB) return 0;
      if (!fallbackA) return 1;
      if (!fallbackB) return -1;
      return sortDir === 'asc'
        ? fallbackA < fallbackB
          ? -1
          : 1
        : fallbackA < fallbackB
          ? 1
          : -1;
    }
    if (!keyA) return 1;
    if (!keyB) return -1;
    return sortDir === 'asc' ? (keyA < keyB ? -1 : 1) : keyA < keyB ? 1 : -1;
  }

  if (valA === valB) return 0;
  if (valA === undefined || valA === null) return 1;
  if (valB === undefined || valB === null) return -1;

  if (typeof valA === 'number' && typeof valB === 'number') {
    return sortDir === 'asc' ? valA - valB : valB - valA;
  }
  const strA = typeof valA === 'object' ? '' : String(valA).toLowerCase();
  const strB = typeof valB === 'object' ? '' : String(valB).toLowerCase();
  if (strA === strB) return 0;
  if (strA < strB) return sortDir === 'asc' ? -1 : 1;
  return sortDir === 'asc' ? 1 : -1;
}

function isLongCellValue(val: unknown): boolean {
  if (val === undefined || val === null || typeof val === 'object') return false;
  const s = String(val);
  return s.length > 100 || s.includes('\n');
}

export function isCellLikelyTruncated(
  val: unknown,
  colWidth: number,
  alwaysWrapped = false
): boolean {
  if (isLongCellValue(val)) return true;
  if (val === undefined || val === null || typeof val === 'object') return false;
  const str = String(val).trim();
  if (!str) return false;
  if (!alwaysWrapped && colWidth < TEXT_WRAP_MIN_WIDTH) {
    const approxCharsFit = Math.max(12, Math.floor((colWidth - 28) / 7));
    return str.length > approxCharsFit;
  }
  return false;
}

export function formatSafeHref(raw: unknown): string | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const lower = s.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:')
  ) {
    return null;
  }
  if (/^(https?:\/\/|mailto:|tel:)/i.test(s)) {
    return s;
  }
  if (/^[^\s]+\.[a-zа-яё0-9]{2,}(\/[^\s]*)?$/i.test(s) && !s.includes('\\')) {
    return `https://${s}`;
  }
  return null;
}
