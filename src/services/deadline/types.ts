import {
  Column,
  ColumnType,
  DeadlineColumnConfig,
  DeadlineCellValue,
  DeadlinePeriodicityUnit,
  LegalEntity,
  Row,
  Tab
} from '../../types/database';

export const SYSTEM_DEADLINE_TAB_ID = '__system_deadline_control__';

export const DEFAULT_DEADLINE_COLUMN_CONFIG: DeadlineColumnConfig = {
  periodicityValue: 12,
  periodicityUnit: 'months',
  warningValue: 14,
  warningDayType: 'calendar'
};

export type DeadlineStatus =
  | 'completed'
  | 'missing_data'
  | 'overdue'
  | 'due_soon'
  | 'scheduled';

export const DEADLINE_STATUS_LABELS: Record<DeadlineStatus, string> = {
  completed: 'Выполнено',
  missing_data: 'Данные отсутствуют',
  overdue: 'Просрочено',
  due_soon: 'Скоро',
  scheduled: 'Запланировано'
};

export const STATUS_SORT_WEIGHT: Record<DeadlineStatus, number> = {
  overdue: 0,
  due_soon: 1,
  scheduled: 2,
  missing_data: 3,
  completed: 4
};

export type DeadlineLastExecutionStatus = 'performed' | 'none';
export type DeadlineNextDateSource = 'manual' | 'auto' | 'none';

export interface DeadlineEvaluation {
  value: DeadlineCellValue;
  config: DeadlineColumnConfig;
  lastExecution: DeadlineLastExecutionStatus;
  actualDate?: string;
  calculatedNextDate?: string;
  manualNextDate?: string;
  effectiveNextDate?: string;
  nextDateSource: DeadlineNextDateSource;
  status: DeadlineStatus;
  statusLabel: string;
  calendarDaysRemaining?: number;
  workingDaysRemaining?: number;
  daysRemaining?: number;
  isOneTime: boolean;
}

export interface DeadlineEvaluateOptions {
  todayIso?: string;
  holidays?: string[];
  holidaysSet?: Set<string>;
}

export interface DeadlineEventItem {
  eventId: string;
  notificationKey: string;
  entityId: string;
  entityName: string;
  tabId: string;
  tabName: string;
  rowId: string;
  rowIdentifier: string;
  columnId: string;
  columnName: string;
  evaluation: DeadlineEvaluation;
}

export interface DeadlineEventFilter {
  entityId?: string;
  tabId?: string;
  rowIdentifier?: string;
  status?: DeadlineStatus | 'all' | 'actionable' | 'closed_or_missing';
  search?: string;
}

export type DeadlineConversionTargetField = 'actualDate' | 'manualNextDate';
export type DeadlineReverseExtractMode =
  | 'effectiveNextDate'
  | 'actualDate'
  | 'summary'
  | 'rawOriginal';

export interface ToDeadlineConversionPreview {
  totalRows: number;
  recognizedCount: number;
  emptyCount: number;
  unrecognizedCount: number;
  unrecognizedSamples: Array<{ rowId: string; rawValue: string }>;
  targetField: DeadlineConversionTargetField;
  canConvert: boolean;
}

export type DeadlineLostFieldKey = 'actualDate' | 'manualNextDate' | 'note' | '_rawOriginal';

export interface FromDeadlineConversionPreview {
  totalRows: number;
  convertedCount: number;
  emptyCount: number;
  lostDataCount: number;
  partialLossCount: number;
  lostFieldsSummary: Record<DeadlineLostFieldKey, number>;
  samplesOfLostData: Array<{ rowId: string; summary: string; reason: string }>;
  targetType: ColumnType;
  extractMode: DeadlineReverseExtractMode;
}

export type DeadlineDisplayMode = 'summary' | 'next_date' | 'actual_date' | 'tsv' | 'status';

export interface SnoozePruneFilter {
  entityId?: string;
  tabId?: string;
  rowIds?: string[];
  deletedEntityId?: string;
}

export type DeadlinePeriodicityPresetId = '5y' | '3y' | '6m' | '3m' | '1m' | 'manual';

export interface DeadlinePeriodicityPreset {
  id: Exclude<DeadlinePeriodicityPresetId, 'manual'>;
  label: string;
  value: number;
  unit: DeadlinePeriodicityUnit;
}

export const DEADLINE_PERIODICITY_PRESETS: readonly DeadlinePeriodicityPreset[] = [
  { id: '5y', label: '1 раз в 5 лет', value: 5, unit: 'years' },
  { id: '3y', label: '1 раз в 3 года', value: 3, unit: 'years' },
  { id: '6m', label: '1 раз в полгода', value: 6, unit: 'months' },
  { id: '3m', label: '1 раз в квартал', value: 3, unit: 'months' },
  { id: '1m', label: 'Ежемесячно', value: 1, unit: 'months' }
] as const;

export interface DeadlineWarningPreset {
  value: number;
  label: string;
}

export const DEADLINE_WARNING_PRESETS: readonly DeadlineWarningPreset[] = [
  { value: 180, label: 'За полгода (180 дней)' },
  { value: 30, label: 'За 30 дней' },
  { value: 14, label: 'За 14 дней' },
  { value: 7, label: 'За 7 дней' },
  { value: 3, label: 'За 3 дня' }
] as const;

export const MAX_DEADLINE_PERIODICITY_VALUE = 36500;

export interface ScalarConversionPreview {
  totalRows: number;
  convertedCount: number;
  emptyCount: number;
  lostDataCount: number;
  samplesOfLostData: Array<{ rowId: string; rawValue: string; reason: string }>;
  sourceType: ColumnType;
  targetType: ColumnType;
}

export interface DeadlineEventsSummary {
  total: number;
  overdue: number;
  dueSoon: number;
  scheduled: number;
  completed: number;
  missingData: number;
  actionable: number;
  closedOrMissing: number;
}

export interface DeadlineFilterOptions {
  entities: Array<{ id: string; name: string }>;
  tabs: Array<{ id: string; name: string }>;
  rowIdentifiers: string[];
}

export type DeadlineEventTargetResolution =
  | {
      ok: true;
      entity: LegalEntity;
      tab: Tab;
      row: Row;
      rowIndex: number;
      rowIdentifier: string;
      column?: Column;
    }
  | {
      ok: false;
      reason: 'entity_missing' | 'tab_missing' | 'row_missing' | 'column_missing';
      message: string;
    };

export const MAX_POPOVER_DEADLINE_NOTIFICATIONS = 10;

export interface PopoverDeadlineNotificationsResult {
  items: DeadlineEventItem[];
  totalActiveCount: number;
  snoozedAlertCount: number;
  overdueAlertCount: number;
  dueSoonAlertCount: number;
}

export interface SessionToastEvaluation {
  shouldShowToast: boolean;
  newKeys: string[];
  unseenEvents: DeadlineEventItem[];
  overdueCount: number;
  dueSoonCount: number;
  variant: 'error' | 'warning';
  message: string;
}
