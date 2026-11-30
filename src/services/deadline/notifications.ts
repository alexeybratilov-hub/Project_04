import {
  AppSettings,
  Column,
  DatabaseState,
  DeadlineAppSettings,
  Row,
  Tab
} from '../../types/database';
import {
  addCalendarDays,
  formatIsoToDisplay,
  getTodayIso,
  normalizeHolidaysList,
  parseFlexibleDateToIso
} from './calendar';
import { evaluateDeadlineCell, markDeadlineCompletedToday } from './cellEvaluation';
import {
  DeadlineEventFilter,
  DeadlineEventItem,
  DeadlineEventsSummary,
  DeadlineEventTargetResolution,
  DeadlineFilterOptions,
  DeadlineStatus,
  MAX_POPOVER_DEADLINE_NOTIFICATIONS,
  PopoverDeadlineNotificationsResult,
  SessionToastEvaluation,
  SnoozePruneFilter,
  STATUS_SORT_WEIGHT
} from './types';

export function normalizeSnoozedNotificationKeys(
  raw?: unknown,
  todayIso: string = getTodayIso()
): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    const cleanKey = String(key || '').trim();
    if (!cleanKey) continue;
    const hideUntil = parseFlexibleDateToIso(val);
    if (hideUntil && todayIso < hideUntil) {
      out[cleanKey] = hideUntil;
    }
  }
  return out;
}

export function normalizeDeadlineAppSettings(
  raw?: Partial<DeadlineAppSettings> | null,
  todayIso: string = getTodayIso()
): DeadlineAppSettings {
  return {
    holidays: normalizeHolidaysList(raw?.holidays),
    snoozedNotificationKeys: normalizeSnoozedNotificationKeys(raw?.snoozedNotificationKeys, todayIso),
    notificationsEnabled: raw?.notificationsEnabled === false ? false : true
  };
}

export function buildDeadlineNotificationKey(params: {
  entityId: string;
  tabId: string;
  rowId: string;
  columnId: string;
  effectiveNextDate?: string;
  status: DeadlineStatus;
}): string {
  return `${params.entityId}::${params.tabId}::${params.rowId}::${params.columnId}::${params.effectiveNextDate || ''}::${params.status}`;
}

export function isNotificationSnoozed(
  notificationKey: string,
  deadlineSettings?: DeadlineAppSettings | null,
  todayIso: string = getTodayIso()
): boolean {
  const hideUntilRaw = deadlineSettings?.snoozedNotificationKeys?.[notificationKey];
  if (!hideUntilRaw) return false;
  const hideUntil = parseFlexibleDateToIso(hideUntilRaw);
  if (!hideUntil) return false;
  return todayIso < hideUntil;
}

export function createSnoozeMapForNotification(
  currentMap: Record<string, string> | undefined,
  notificationKey: string,
  todayIso: string = getTodayIso()
): Record<string, string> {
  const validToday = parseFlexibleDateToIso(todayIso) || getTodayIso();
  const nextMap = normalizeSnoozedNotificationKeys(currentMap, validToday);
  nextMap[notificationKey] = addCalendarDays(validToday, 1);
  return nextMap;
}

export function pruneSnoozedNotificationKeys(
  snoozedMap: Record<string, string> | undefined,
  filter: SnoozePruneFilter
): Record<string, string> | undefined {
  if (!snoozedMap) return snoozedMap;
  const entries = Object.entries(snoozedMap);
  if (entries.length === 0) return snoozedMap;

  const rowIdSet = filter.rowIds ? new Set(filter.rowIds) : null;
  let removedAny = false;
  const next: Record<string, string> = {};

  for (const [key, hideUntil] of entries) {
    const [kEntityId, kTabId, kRowId] = key.split('::');
    const matchesEntityDeletion = Boolean(
      filter.deletedEntityId && kEntityId === filter.deletedEntityId
    );
    const matchesTabDeletion = Boolean(
      filter.entityId &&
        filter.tabId &&
        !rowIdSet &&
        kEntityId === filter.entityId &&
        kTabId === filter.tabId
    );
    const matchesRowDeletion = Boolean(
      filter.entityId &&
        filter.tabId &&
        rowIdSet &&
        rowIdSet.size > 0 &&
        kEntityId === filter.entityId &&
        kTabId === filter.tabId &&
        rowIdSet.has(kRowId)
    );

    if (matchesEntityDeletion || matchesTabDeletion || matchesRowDeletion) {
      removedAny = true;
    } else {
      next[key] = hideUntil;
    }
  }

  return removedAny ? next : snoozedMap;
}

export function applyPruneSnoozedNotificationsInSettings(
  settings: AppSettings,
  filter: SnoozePruneFilter
): AppSettings {
  const prevDeadline = settings.deadlineSettings;
  if (!prevDeadline?.snoozedNotificationKeys) return settings;
  const nextMap = pruneSnoozedNotificationKeys(prevDeadline.snoozedNotificationKeys, filter);
  if (nextMap === prevDeadline.snoozedNotificationKeys) return settings;
  return {
    ...settings,
    deadlineSettings: {
      ...prevDeadline,
      snoozedNotificationKeys: nextMap
    }
  };
}

export function resolveSafeRowIdentifier(
  row: Row,
  tab?: Tab,
  fallbackRowNumber?: number
): string {
  const nonDeadlineCols = (tab?.columns || []).filter((c) => c.type !== 'deadline_control');
  const semanticCol = nonDeadlineCols.find((c) =>
    /^(фио|ф\.и\.о|работник|сотрудник|пострадавш|должност|наименован)/i.test(c.name.trim())
  );

  const candidates = [
    row.emp_fio,
    row.pos_title,
    row.fac_name,
    row.med_worker,
    row.siz_item,
    row.inst_worker,
    row.inc_victim,
    semanticCol ? row[semanticCol.id] : undefined,
    nonDeadlineCols[0] ? row[nonDeadlineCols[0].id] : undefined,
    nonDeadlineCols[1] ? row[nonDeadlineCols[1].id] : undefined
  ];

  for (const val of candidates) {
    if (val === null || val === undefined) continue;
    if (typeof val === 'object') continue;
    const trimmed = String(val).trim();
    if (trimmed) return trimmed;
  }

  return fallbackRowNumber ? `Строка #${fallbackRowNumber} (${row.id})` : String(row.id || 'Без ID');
}

export function collectDeadlineEvents(
  dbState: DatabaseState,
  options?: { todayIso?: string }
): DeadlineEventItem[] {
  const todayIso =
    (options?.todayIso ? parseFlexibleDateToIso(options.todayIso) : undefined) || getTodayIso();
  const holidays = normalizeHolidaysList(dbState.settings?.deadlineSettings?.holidays);
  const holidaysSet = new Set<string>(holidays);

  const events: DeadlineEventItem[] = [];
  const entities = Array.isArray(dbState.entities) ? dbState.entities : [];

  for (const entity of entities) {
    const entityName = entity.profile?.shortName || entity.profile?.fullName || entity.id;
    // Active entity mirrors in dbState.tabs may contain the newest in-memory edits before sync
    const entityTabs =
      entity.id === dbState.activeEntityId && Array.isArray(dbState.tabs)
        ? dbState.tabs
        : Array.isArray(entity.tabs)
          ? entity.tabs
          : [];

    for (const tab of entityTabs) {
      const deadlineCols = (tab.columns || []).filter((c) => c.type === 'deadline_control');
      if (deadlineCols.length === 0) continue;

      const rows = Array.isArray(tab.rows) ? tab.rows : [];
      rows.forEach((row, rowIdx) => {
        const rowIdentifier = resolveSafeRowIdentifier(row, tab, rowIdx + 1);
        for (const col of deadlineCols) {
          const evaluation = evaluateDeadlineCell(row[col.id], col.deadlineConfig, {
            todayIso,
            holidaysSet
          });
          const notificationKey = buildDeadlineNotificationKey({
            entityId: entity.id,
            tabId: tab.id,
            rowId: row.id,
            columnId: col.id,
            effectiveNextDate: evaluation.effectiveNextDate,
            status: evaluation.status
          });
          events.push({
            eventId: `${entity.id}::${tab.id}::${row.id}::${col.id}`,
            notificationKey,
            entityId: entity.id,
            entityName,
            tabId: tab.id,
            tabName: tab.name,
            rowId: row.id,
            rowIdentifier,
            columnId: col.id,
            columnName: col.name,
            evaluation
          });
        }
      });
    }
  }

  events.sort((a, b) => {
    const wa = STATUS_SORT_WEIGHT[a.evaluation.status];
    const wb = STATUS_SORT_WEIGHT[b.evaluation.status];
    if (wa !== wb) return wa - wb;

    const da = a.evaluation.daysRemaining ?? a.evaluation.calendarDaysRemaining;
    const db = b.evaluation.daysRemaining ?? b.evaluation.calendarDaysRemaining;
    if (da !== undefined && db !== undefined && da !== db) {
      return da - db;
    }

    const calA = a.evaluation.calendarDaysRemaining;
    const calB = b.evaluation.calendarDaysRemaining;
    if (calA !== undefined && calB !== undefined && calA !== calB) {
      return calA - calB;
    }

    if (a.evaluation.actualDate && b.evaluation.actualDate && a.evaluation.actualDate !== b.evaluation.actualDate) {
      return b.evaluation.actualDate.localeCompare(a.evaluation.actualDate);
    }

    return a.rowIdentifier.localeCompare(b.rowIdentifier, 'ru');
  });

  return events;
}

export function getActiveAlertDeadlineEvents(
  events: DeadlineEventItem[],
  deadlineSettings?: DeadlineAppSettings | null,
  todayIso: string = getTodayIso()
): DeadlineEventItem[] {
  const validToday = parseFlexibleDateToIso(todayIso) || getTodayIso();
  return events.filter((ev) => {
    if (ev.evaluation.status !== 'overdue' && ev.evaluation.status !== 'due_soon') {
      return false;
    }
    return !isNotificationSnoozed(ev.notificationKey, deadlineSettings, validToday);
  });
}

export function filterDeadlineEvents(
  events: DeadlineEventItem[],
  filter: DeadlineEventFilter
): DeadlineEventItem[] {
  const search = String(filter.search || '').trim().toLowerCase();

  return events.filter((ev) => {
    if (filter.entityId && filter.entityId !== 'all' && ev.entityId !== filter.entityId) {
      return false;
    }
    if (filter.tabId && filter.tabId !== 'all' && ev.tabId !== filter.tabId) {
      return false;
    }
    if (
      filter.rowIdentifier &&
      filter.rowIdentifier !== 'all' &&
      ev.rowIdentifier !== filter.rowIdentifier
    ) {
      return false;
    }
    if (filter.status && filter.status !== 'all') {
      if (filter.status === 'actionable') {
        if (ev.evaluation.status !== 'overdue' && ev.evaluation.status !== 'due_soon') return false;
      } else if (filter.status === 'closed_or_missing') {
        if (ev.evaluation.status !== 'completed' && ev.evaluation.status !== 'missing_data') {
          return false;
        }
      } else if (ev.evaluation.status !== filter.status) {
        return false;
      }
    }
    if (search) {
      const hay = [
        ev.entityName,
        ev.tabName,
        ev.rowIdentifier,
        ev.columnName,
        ev.evaluation.statusLabel,
        formatIsoToDisplay(ev.evaluation.actualDate),
        formatIsoToDisplay(ev.evaluation.effectiveNextDate),
        ev.evaluation.value.note || ''
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });
}

export function summarizeDeadlineEvents(events: DeadlineEventItem[]): DeadlineEventsSummary {
  let overdue = 0;
  let dueSoon = 0;
  let scheduled = 0;
  let completed = 0;
  let missingData = 0;

  for (const ev of events) {
    switch (ev.evaluation.status) {
      case 'overdue':
        overdue += 1;
        break;
      case 'due_soon':
        dueSoon += 1;
        break;
      case 'scheduled':
        scheduled += 1;
        break;
      case 'completed':
        completed += 1;
        break;
      case 'missing_data':
        missingData += 1;
        break;
    }
  }

  return {
    total: events.length,
    overdue,
    dueSoon,
    scheduled,
    completed,
    missingData,
    actionable: overdue + dueSoon,
    closedOrMissing: completed + missingData
  };
}

function collectDeadlineFilterOptionsFromState(
  dbState: DatabaseState,
  filter?: Pick<DeadlineEventFilter, 'entityId' | 'tabId'>
): DeadlineFilterOptions {
  const entitiesMap = new Map<string, string>();
  const tabsMap = new Map<string, string>();
  const rowIdentifiersSet = new Set<string>();

  const matchesEntity =
    !filter?.entityId || filter.entityId === 'all'
      ? () => true
      : (entityId: string) => entityId === filter.entityId;

  const dbEntities = Array.isArray(dbState.entities) ? dbState.entities : [];
  for (const entity of dbEntities) {
    const entityTabs =
      entity.id === dbState.activeEntityId && Array.isArray(dbState.tabs)
        ? dbState.tabs
        : Array.isArray(entity.tabs)
          ? entity.tabs
          : [];

    if (!entitiesMap.has(entity.id)) {
      entitiesMap.set(
        entity.id,
        entity.profile?.shortName || entity.profile?.fullName || entity.id
      );
    }
    if (!matchesEntity(entity.id)) continue;

    for (const tab of entityTabs) {
      const matchesTab = !filter?.tabId || filter.tabId === 'all' || filter.tabId === tab.id;
      if (matchesTab && !tabsMap.has(tab.id)) {
        tabsMap.set(tab.id, tab.name);
      }
      if (!matchesTab) continue;

      const rows = Array.isArray(tab.rows) ? tab.rows : [];
      rows.forEach((row, rowIdx) => {
        const identifier = resolveSafeRowIdentifier(row, tab, rowIdx + 1);
        if (identifier) rowIdentifiersSet.add(identifier);
      });
    }
  }

  const entities = Array.from(entitiesMap.entries())
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'));

  const tabs = Array.from(tabsMap.entries())
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'));

  const rowIdentifiers = Array.from(rowIdentifiersSet).sort((a, b) => a.localeCompare(b, 'ru'));

  return { entities, tabs, rowIdentifiers };
}

export function getDeadlineFilterOptions(
  events: DeadlineEventItem[],
  filter?: Pick<DeadlineEventFilter, 'entityId' | 'tabId'>,
  dbState?: DatabaseState
): DeadlineFilterOptions {
  if (dbState) {
    return collectDeadlineFilterOptionsFromState(dbState, filter);
  }

  const entitiesMap = new Map<string, string>();
  const tabsMap = new Map<string, string>();
  const rowIdentifiersSet = new Set<string>();

  for (const ev of events) {
    if (!entitiesMap.has(ev.entityId)) {
      entitiesMap.set(ev.entityId, ev.entityName);
    }

    const matchesEntity =
      !filter?.entityId || filter.entityId === 'all' || ev.entityId === filter.entityId;
    if (matchesEntity && !tabsMap.has(ev.tabId)) {
      tabsMap.set(ev.tabId, ev.tabName);
    }

    const matchesTab = !filter?.tabId || filter.tabId === 'all' || ev.tabId === filter.tabId;
    if (matchesEntity && matchesTab && ev.rowIdentifier) {
      rowIdentifiersSet.add(ev.rowIdentifier);
    }
  }

  const entities = Array.from(entitiesMap.entries())
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'));

  const tabs = Array.from(tabsMap.entries())
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'));

  const rowIdentifiers = Array.from(rowIdentifiersSet).sort((a, b) => a.localeCompare(b, 'ru'));

  return { entities, tabs, rowIdentifiers };
}

export function hasAnyDeadlineControlColumn(dbState: DatabaseState): boolean {
  const entities = Array.isArray(dbState.entities) ? dbState.entities : [];
  for (const entity of entities) {
    const entityTabs =
      entity.id === dbState.activeEntityId && Array.isArray(dbState.tabs)
        ? dbState.tabs
        : Array.isArray(entity.tabs)
          ? entity.tabs
          : [];
    for (const tab of entityTabs) {
      if ((tab.columns || []).some((c) => c.type === 'deadline_control')) {
        return true;
      }
    }
  }
  return false;
}

export function resolveDeadlineEventTarget(
  dbState: DatabaseState,
  target: {
    entityId: string;
    tabId: string;
    rowId: string;
    columnId?: string;
    tabName?: string;
    rowIdentifier?: string;
    columnName?: string;
  }
): DeadlineEventTargetResolution {
  const entity = (dbState.entities || []).find((e) => e.id === target.entityId);
  if (!entity) {
    return {
      ok: false,
      reason: 'entity_missing',
      message: 'Исходная организация больше не найдена в базе данных.'
    };
  }

  const entityTabs =
    entity.id === dbState.activeEntityId && Array.isArray(dbState.tabs)
      ? dbState.tabs
      : Array.isArray(entity.tabs)
        ? entity.tabs
        : [];

  const tab = entityTabs.find((t) => t.id === target.tabId);
  if (!tab) {
    return {
      ok: false,
      reason: 'tab_missing',
      message: `Исходная таблица «${target.tabName || target.tabId}» больше не существует.`
    };
  }

  const rowIndex = (tab.rows || []).findIndex((r) => r.id === target.rowId);
  if (rowIndex === -1) {
    return {
      ok: false,
      reason: 'row_missing',
      message: `Исходная запись «${target.rowIdentifier || target.rowId}» не найдена (возможно, строка была удалена).`
    };
  }

  const row = tab.rows[rowIndex];
  let column: Column | undefined;
  if (target.columnId) {
    column = (tab.columns || []).find(
      (c) => c.id === target.columnId && c.type === 'deadline_control'
    );
    if (!column) {
      return {
        ok: false,
        reason: 'column_missing',
        message: `Контролируемый столбец «${target.columnName || target.columnId}» был удалён или изменил тип.`
      };
    }
  }

  return {
    ok: true,
    entity,
    tab,
    row,
    rowIndex,
    rowIdentifier: resolveSafeRowIdentifier(row, tab, rowIndex + 1),
    column
  };
}

export function applyDeadlineCompletedTodayInState(
  state: DatabaseState,
  target: {
    entityId: string;
    tabId: string;
    rowId: string;
    columnId: string;
  },
  todayIso: string = getTodayIso()
): { state: DatabaseState; updated: boolean } {
  const validToday = parseFlexibleDateToIso(todayIso) || getTodayIso();
  const resolution = resolveDeadlineEventTarget(state, target);
  if (!resolution.ok) {
    return { state, updated: false };
  }

  const updateTabs = (tabs: Tab[]): Tab[] =>
    tabs.map((tab) => {
      if (tab.id !== target.tabId) return tab;
      return {
        ...tab,
        rows: tab.rows.map((row) => {
          if (row.id !== target.rowId) return row;
          return {
            ...row,
            [target.columnId]: markDeadlineCompletedToday(row[target.columnId], validToday)
          };
        })
      };
    });

  if (target.entityId === state.activeEntityId) {
    const nextTabs = updateTabs(state.tabs);
    return {
      state: {
        ...state,
        tabs: nextTabs
      },
      updated: true
    };
  }

  const nextEntities = (state.entities || []).map((ent) =>
    ent.id === target.entityId
      ? {
          ...ent,
          tabs: updateTabs(ent.tabs || []),
          updatedAt: new Date().toISOString()
        }
      : ent
  );

  return {
    state: {
      ...state,
      entities: nextEntities
    },
    updated: true
  };
}

function compareUrgentDeadlineEvents(a: DeadlineEventItem, b: DeadlineEventItem): number {
  const wa = STATUS_SORT_WEIGHT[a.evaluation.status];
  const wb = STATUS_SORT_WEIGHT[b.evaluation.status];
  if (wa !== wb) return wa - wb;

  const da = a.evaluation.daysRemaining ?? a.evaluation.calendarDaysRemaining;
  const db = b.evaluation.daysRemaining ?? b.evaluation.calendarDaysRemaining;
  if (da !== undefined && db !== undefined && da !== db) {
    return da - db;
  }

  const calA = a.evaluation.calendarDaysRemaining;
  const calB = b.evaluation.calendarDaysRemaining;
  if (calA !== undefined && calB !== undefined && calA !== calB) {
    return calA - calB;
  }

  return a.rowIdentifier.localeCompare(b.rowIdentifier, 'ru');
}

export function selectTopPopoverNotifications(
  events: DeadlineEventItem[],
  deadlineSettings?: DeadlineAppSettings | null,
  options?: { todayIso?: string; limit?: number }
): PopoverDeadlineNotificationsResult {
  const validToday =
    (options?.todayIso ? parseFlexibleDateToIso(options.todayIso) : undefined) || getTodayIso();
  const limit = Math.max(1, options?.limit ?? MAX_POPOVER_DEADLINE_NOTIFICATIONS);

  const allAlerts = events.filter(
    (ev) => ev.evaluation.status === 'overdue' || ev.evaluation.status === 'due_soon'
  );
  const activeAlerts = getActiveAlertDeadlineEvents(allAlerts, deadlineSettings, validToday).sort(
    compareUrgentDeadlineEvents
  );

  let overdueAlertCount = 0;
  let dueSoonAlertCount = 0;
  for (const ev of allAlerts) {
    if (ev.evaluation.status === 'overdue') overdueAlertCount += 1;
    else if (ev.evaluation.status === 'due_soon') dueSoonAlertCount += 1;
  }

  return {
    items: activeAlerts.slice(0, limit),
    totalActiveCount: activeAlerts.length,
    snoozedAlertCount: Math.max(0, allAlerts.length - activeAlerts.length),
    overdueAlertCount,
    dueSoonAlertCount
  };
}

export function evaluateSessionToastNotifications(params: {
  events: DeadlineEventItem[];
  shownKeys: ReadonlySet<string>;
  deadlineSettings?: DeadlineAppSettings | null;
  todayIso?: string;
}): SessionToastEvaluation {
  const { events, shownKeys, deadlineSettings, todayIso } = params;

  if (deadlineSettings?.notificationsEnabled === false) {
    return {
      shouldShowToast: false,
      newKeys: [],
      unseenEvents: [],
      overdueCount: 0,
      dueSoonCount: 0,
      variant: 'warning',
      message: ''
    };
  }

  const validToday = (todayIso ? parseFlexibleDateToIso(todayIso) : undefined) || getTodayIso();
  const activeAlerts = getActiveAlertDeadlineEvents(events, deadlineSettings, validToday).sort(
    compareUrgentDeadlineEvents
  );
  const unseenEvents = activeAlerts.filter((ev) => !shownKeys.has(ev.notificationKey));

  if (unseenEvents.length === 0) {
    return {
      shouldShowToast: false,
      newKeys: [],
      unseenEvents: [],
      overdueCount: 0,
      dueSoonCount: 0,
      variant: 'warning',
      message: ''
    };
  }

  const overdueCount = unseenEvents.filter((ev) => ev.evaluation.status === 'overdue').length;
  const dueSoonCount = unseenEvents.filter((ev) => ev.evaluation.status === 'due_soon').length;
  const variant: 'error' | 'warning' = overdueCount > 0 ? 'error' : 'warning';

  let message: string;
  if (unseenEvents.length === 1) {
    const single = unseenEvents[0];
    const prefix = single.evaluation.status === 'overdue' ? 'Просрочен срок' : 'Приближается срок';
    message = `${prefix}: «${single.columnName}» (${single.rowIdentifier}, ${single.entityName}).`;
  } else {
    const summaryParts: string[] = [];
    if (overdueCount > 0) summaryParts.push(`просрочено: ${overdueCount}`);
    if (dueSoonCount > 0) summaryParts.push(`скоро: ${dueSoonCount}`);
    message = `Контроль сроков — ${summaryParts.join(', ')} (всего ${unseenEvents.length}).`;
  }

  return {
    shouldShowToast: true,
    newKeys: unseenEvents.map((ev) => ev.notificationKey),
    unseenEvents,
    overdueCount,
    dueSoonCount,
    variant,
    message
  };
}

export function applyDeadlineSnoozeInState(
  state: DatabaseState,
  notificationKey: string,
  todayIso: string = getTodayIso()
): DatabaseState {
  const cleanKey = String(notificationKey || '').trim();
  if (!cleanKey) return state;

  const validToday = parseFlexibleDateToIso(todayIso) || getTodayIso();
  const prevDeadlineSettings = state.settings?.deadlineSettings;
  const nextSnoozedMap = createSnoozeMapForNotification(
    prevDeadlineSettings?.snoozedNotificationKeys,
    cleanKey,
    validToday
  );

  return {
    ...state,
    settings: {
      ...state.settings,
      deadlineSettings: {
        holidays: normalizeHolidaysList(prevDeadlineSettings?.holidays),
        snoozedNotificationKeys: nextSnoozedMap,
        notificationsEnabled: prevDeadlineSettings?.notificationsEnabled === false ? false : true
      }
    }
  };
}

export function applyDeadlineNotificationsEnabledInState(
  state: DatabaseState,
  enabled: boolean,
  todayIso: string = getTodayIso()
): DatabaseState {
  const validToday = parseFlexibleDateToIso(todayIso) || getTodayIso();
  const prevDeadlineSettings = state.settings?.deadlineSettings;

  return {
    ...state,
    settings: {
      ...state.settings,
      deadlineSettings: {
        holidays: normalizeHolidaysList(prevDeadlineSettings?.holidays),
        snoozedNotificationKeys: normalizeSnoozedNotificationKeys(
          prevDeadlineSettings?.snoozedNotificationKeys,
          validToday
        ),
        notificationsEnabled: enabled
      }
    }
  };
}
