import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { INITIAL_DATABASE_STATE } from '../../data/initialDatabase';
import {
  collectDeadlineEvents,
  resolveSafeRowIdentifier,
  SYSTEM_DEADLINE_TAB_ID
} from '../../services/deadlineService';
import { DatabaseState, Tab } from '../../types/database';
import {
  DeadlineControlView,
  DEFAULT_DEADLINE_VIEW_FILTER,
  formatDeadlineRemainingHint,
  hasActiveDeadlineFilters,
  reconcileDeadlineViewFilter
} from '../DeadlineControlView';
import { StatusBar } from '../StatusBar';
import { TabBar } from '../TabBar';

function buildUiTestDatabase(): DatabaseState {
  const base: DatabaseState = JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE));
  base.settings = {
    ...base.settings,
    deadlineSettings: {
      holidays: ['2026-05-01', '2026-05-09']
    }
  };

  const e1 = base.entities[0];
  e1.id = 'ent_1';
  e1.profile.shortName = 'ООО «Север»';
  e1.tabs = [
    {
      id: 'tab_mo',
      name: 'Медосмотры',
      columns: [
        { id: 'emp_fio', name: 'ФИО работника', type: 'text' },
        {
          id: 'dl_mo',
          name: 'Периодический МО',
          type: 'deadline_control',
          deadlineConfig: {
            periodicityValue: 12,
            periodicityUnit: 'months',
            warningValue: 14,
            warningDayType: 'calendar'
          }
        }
      ],
      rows: [
        {
          id: 'row_over',
          emp_fio: 'Иванов И.И.',
          dl_mo: { actualDate: '2025-04-01', note: 'Срочно направить' }
        },
        {
          id: 'row_soon',
          emp_fio: 'Петров П.П.',
          dl_mo: { actualDate: '2025-05-10' }
        },
        {
          id: 'row_miss',
          emp_fio: 'Кузнецов К.К.',
          dl_mo: {}
        }
      ],
      attachedDocs: []
    },
    {
      id: 'tab_intro',
      name: 'Инструктажи',
      columns: [
        { id: 'emp_fio', name: 'ФИО работника', type: 'text' },
        {
          id: 'dl_intro',
          name: 'Вводный инструктаж',
          type: 'deadline_control',
          deadlineConfig: {
            periodicityValue: 0,
            periodicityUnit: 'months',
            warningValue: 14,
            warningDayType: 'calendar'
          }
        }
      ],
      rows: [
        {
          id: 'row_done',
          emp_fio: 'Новиков Н.Н.',
          dl_intro: { actualDate: '2026-03-10' }
        }
      ],
      attachedDocs: []
    }
  ];
  base.activeEntityId = e1.id;
  base.tabs = e1.tabs;

  const e2 = JSON.parse(JSON.stringify(e1));
  e2.id = 'ent_2';
  e2.profile.shortName = 'АО «Юг-Пром»';
  e2.tabs = [
    {
      id: 'tab_attest',
      name: 'Аттестация',
      columns: [
        { id: 'emp_fio', name: 'ФИО работника', type: 'text' },
        {
          id: 'dl_att',
          name: 'Проверка знаний ОТ',
          type: 'deadline_control',
          deadlineConfig: {
            periodicityValue: 3,
            periodicityUnit: 'years',
            warningValue: 30,
            warningDayType: 'working'
          }
        }
      ],
      rows: [
        {
          id: 'row_sched',
          emp_fio: 'Соколова Е.А.',
          dl_att: {
            actualDate: '2025-01-10',
            manualNextDate: '2027-08-20',
            note: 'Перенос по протоколу №4'
          }
        }
      ],
      attachedDocs: []
    }
  ];
  base.entities.push(e2);
  return base;
}

describe('T-48: DeadlineControlView, TabBar system tab, and StatusBar', () => {
  it('reconciles invalid filter options safely and detects active filters', () => {
    const db = buildUiTestDatabase();
    const events = collectDeadlineEvents(db, { todayIso: '2026-05-01' });

    expect(hasActiveDeadlineFilters(DEFAULT_DEADLINE_VIEW_FILTER)).toBe(false);
    expect(
      hasActiveDeadlineFilters({ ...DEFAULT_DEADLINE_VIEW_FILTER, status: 'overdue' })
    ).toBe(true);

    // Invalid entityId / tabId / rowIdentifier fall back to 'all', while status & search stay intact
    const reconciled = reconcileDeadlineViewFilter(
      {
        entityId: 'deleted_entity',
        tabId: 'tab_attest',
        rowIdentifier: 'Несуществующий',
        status: 'due_soon',
        search: 'Петров'
      },
      events
    );
    expect(reconciled).toEqual({
      entityId: 'all',
      tabId: 'tab_attest',
      rowIdentifier: 'all',
      status: 'due_soon',
      search: 'Петров'
    });

    // Valid entity + incompatible tab from another entity resets incompatible tab
    const mismatchedTab = reconcileDeadlineViewFilter(
      {
        entityId: 'ent_1',
        tabId: 'tab_attest',
        rowIdentifier: 'all',
        status: 'all',
        search: ''
      },
      events
    );
    expect(mismatchedTab.entityId).toBe('ent_1');
    expect(mismatchedTab.tabId).toBe('all');

    const overdueEv = events.find((e) => e.evaluation.status === 'overdue')!;
    expect(formatDeadlineRemainingHint(overdueEv)).toContain('Просрочено на');
    const completedEv = events.find((e) => e.evaluation.status === 'completed')!;
    expect(formatDeadlineRemainingHint(completedEv)).toBe('Разовое выполнено');
  });

  it('renders all 5 statuses, entities, tables, manual marker, notes, and actions without mutating dbState', () => {
    const db = buildUiTestDatabase();
    const snapshotBefore = JSON.stringify(db);

    const html = renderToStaticMarkup(
      React.createElement(DeadlineControlView, {
        dbState: db,
        todayIso: '2026-05-01',
        onJumpToEvent: () => undefined,
        onMarkCompletedToday: () => undefined,
        onUpdateHolidays: () => undefined
      })
    );

    expect(html).toContain('Контроль сроков по всем организациям');
    expect(html).toContain('ООО «Север»');
    expect(html).toContain('АО «Юг-Пром»');
    expect(html).toContain('Медосмотры');
    expect(html).toContain('Инструктажи');
    expect(html).toContain('Аттестация');
    expect(html).toContain('Иванов И.И.');
    expect(html).toContain('Соколова Е.А.');
    expect(html).toContain('Просрочено');
    expect(html).toContain('Скоро');
    expect(html).toContain('Запланировано');
    expect(html).toContain('Выполнено');
    expect(html).toContain('Данные отсутствуют');
    expect(html).toContain('ручн.');
    expect(html).toContain('Перенос по протоколу №4');
    expect(html).toContain('Срочно направить');
    expect(html).toContain('Праздничные дни');
    expect(html).toContain('Перейти');
    expect(html).toContain('Показано: <strong class="text-slate-800 dark:text-slate-200">5</strong> из 5');
    expect(html).not.toContain('[object Object]');

    // Read-only guarantee: rendering system view does not mutate dbState
    expect(JSON.stringify(db)).toBe(snapshotBefore);
  });

  it('renders filtered results with reset button and clean empty-filter state', () => {
    const db = buildUiTestDatabase();

    const filteredHtml = renderToStaticMarkup(
      React.createElement(DeadlineControlView, {
        dbState: db,
        todayIso: '2026-05-01',
        initialFilter: {
          entityId: 'ent_2',
          status: 'scheduled',
          search: 'Соколова'
        },
        onJumpToEvent: () => undefined,
        onMarkCompletedToday: () => undefined,
        onUpdateHolidays: () => undefined
      })
    );

    expect(filteredHtml).toContain('Соколова Е.А.');
    expect(filteredHtml).not.toContain('Иванов И.И.');
    expect(filteredHtml).toContain('Сбросить фильтры');
    expect(filteredHtml).toContain('Показано: <strong class="text-slate-800 dark:text-slate-200">1</strong> из 5');

    const emptyFilterHtml = renderToStaticMarkup(
      React.createElement(DeadlineControlView, {
        dbState: db,
        todayIso: '2026-05-01',
        initialFilter: {
          search: 'Несуществующий_Запрос_XYZ'
        },
        onJumpToEvent: () => undefined,
        onMarkCompletedToday: () => undefined,
        onUpdateHolidays: () => undefined
      })
    );

    expect(emptyFilterHtml).toContain('По заданным фильтрам мероприятий не найдено');
    expect(emptyFilterHtml).toContain('Сбросить фильтры');
  });

  it('renders dedicated empty states when no deadline_control columns exist or columns have 0 rows', () => {
    const noColsDb: DatabaseState = JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE));
    const noColsHtml = renderToStaticMarkup(
      React.createElement(DeadlineControlView, {
        dbState: noColsDb,
        todayIso: '2026-05-01',
        onJumpToEvent: () => undefined,
        onMarkCompletedToday: () => undefined,
        onUpdateHolidays: () => undefined
      })
    );
    expect(noColsHtml).toContain('Нет столбцов контроля сроков');

    const emptyRowsDb: DatabaseState = JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE));
    emptyRowsDb.entities[0].tabs = [
      {
        id: 't_empty',
        name: 'Медосмотры',
        columns: [
          { id: 'fio', name: 'ФИО', type: 'text' },
          { id: 'dl', name: 'Срок', type: 'deadline_control' }
        ],
        rows: [],
        attachedDocs: []
      }
    ];
    emptyRowsDb.tabs = emptyRowsDb.entities[0].tabs;

    const emptyRowsHtml = renderToStaticMarkup(
      React.createElement(DeadlineControlView, {
        dbState: emptyRowsDb,
        todayIso: '2026-05-01',
        onJumpToEvent: () => undefined,
        onMarkCompletedToday: () => undefined,
        onUpdateHolidays: () => undefined
      })
    );
    expect(emptyRowsHtml).toContain('Контролируемых записей пока нет');
  });

  it('считает подписи фильтров по состоянию базы: 1 организация и 7 таблиц без строк (FR-8)', () => {
    const db: DatabaseState = JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE));
    const entity = db.entities[0];
    entity.id = 'ent_only';
    entity.profile.shortName = 'ООО «Единственная»';
    const tabs: Tab[] = Array.from({ length: 7 }, (_, i) => ({
      id: `tab_dl_${i + 1}`,
      name: `Таблица сроков ${i + 1}`,
      columns: [
        { id: 'emp_fio', name: 'ФИО работника', type: 'text' as const },
        {
          id: `dl_${i + 1}`,
          name: `Мероприятие ${i + 1}`,
          type: 'deadline_control' as const
        }
      ],
      rows: [],
      attachedDocs: []
    }));
    entity.tabs = tabs;
    db.entities = [entity];
    db.activeEntityId = entity.id;
    db.tabs = tabs;

    const html = renderToStaticMarkup(
      React.createElement(DeadlineControlView, {
        dbState: db,
        todayIso: '2026-05-01',
        onJumpToEvent: () => undefined,
        onMarkCompletedToday: () => undefined,
        onUpdateHolidays: () => undefined
      })
    );

    // Данных для контроля ещё нет, но опции фильтров не нулевые.
    expect(html).toContain('Контролируемых записей пока нет');
    expect(html).toContain('Все организации (1)');
    expect(html).toContain('Все таблицы (7)');
    expect(html).toContain('Все сотрудники / записи (0)');

    // Подпись и список опций берутся из одного массива: 7 вкладок = 7 опций.
    const tabOptions = html.match(/<option value="tab_dl_\d">/g) || [];
    expect(tabOptions).toHaveLength(7);
    expect(html).toContain('Таблица сроков 7');
  });

  it('подписи фильтров и опции организации не нулевые без столбцов deadline_control (FR-8 fix1)', () => {
    /* Демо-база: 1 юрлицо, 7 вкладок, 0 столбцов `deadline_control`.
       До fix1 подписи были «(0)», а юрлица не было в селекте организации. */
    const db: DatabaseState = JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE));
    const html = renderToStaticMarkup(
      React.createElement(DeadlineControlView, {
        dbState: db,
        todayIso: '2026-05-01',
        onJumpToEvent: () => undefined,
        onMarkCompletedToday: () => undefined,
        onUpdateHolidays: () => undefined
      })
    );

    expect(html).toContain('Все организации (1)');
    expect(html).toContain('Все таблицы (7)');
    expect(html).not.toContain('Все сотрудники / записи (0)');
    expect(html).toMatch(/Все сотрудники \/ записи \(\d+\)/);

    // Юрлицо присутствует в селекте организации.
    const entityId = db.entities[0].id;
    expect(html).toContain(`<option value="${entityId}">`);
    expect(html).toContain(db.entities[0].profile.shortName);

    // Все вкладки доступны в селекте «Исходная таблица».
    db.tabs.forEach((tab) => {
      expect(html).toContain(`<option value="${tab.id}">`);
    });
  });

  it('renders pinned non-draggable/non-deletable system tab in TabBar independently of 20-tab limit and StatusBar summary', () => {
    /* fix1, дефект VQA #6: на 320 активная вкладка была 195 px в ленте 150 px и
       обрезалась на 45 px. Вкладка больше не шире ленты (`max-w-full`), а подписи
       системных вкладок усекаются вместо жёсткого `whitespace-nowrap`. */
    const tabStripHtml = renderToStaticMarkup(
      React.createElement(TabBar, {
        tabs: [{ id: 'tab_a', name: 'Список работников', columns: [], rows: [], attachedDocs: [] }],
        activeTabId: 'tab_a',
        onSelectTab: () => undefined,
        onAddTab: () => undefined,
        onRenameTab: () => undefined,
        onDeleteTab: () => undefined,
        deadlineOverdueCount: 0,
        deadlineDueSoonCount: 0
      })
    );
    expect(tabStripHtml).toMatch(/class="group relative flex max-w-full items-center/);
    expect(tabStripHtml).toContain('truncate min-w-0 max-w-[180px]');
    expect(tabStripHtml).toContain('<span class="truncate min-w-0">Контроль сроков</span>');

    const userTabs: Tab[] = Array.from({ length: 20 }, (_, i) => ({
      id: `tab_${i + 1}`,
      name: `Таблица ${i + 1}`,
      columns: [{ id: 'c1', name: 'Поле', type: 'text' }],
      rows: [],
      attachedDocs: []
    }));

    const tabBarHtml = renderToStaticMarkup(
      React.createElement(TabBar, {
        tabs: userTabs,
        activeTabId: SYSTEM_DEADLINE_TAB_ID,
        onSelectTab: () => undefined,
        onAddTab: () => undefined,
        onRenameTab: () => undefined,
        onDeleteTab: () => undefined,
        deadlineOverdueCount: 2,
        deadlineDueSoonCount: 1
      })
    );

    expect(tabBarHtml).toContain(`data-tab-id="${SYSTEM_DEADLINE_TAB_ID}"`);
    expect(tabBarHtml).toContain('data-system-tab="true"');
    expect(tabBarHtml).toContain('draggable="false"');
    expect(tabBarHtml).toContain('Контроль сроков');
    // Attention badge shows 2 + 1 = 3
    expect(tabBarHtml).toContain('>3<');
    // User tabs still preserve exact 20-tab limit independently of the system tab
    expect(tabBarHtml).toContain('Лимит 20');
    expect(tabBarHtml).toContain('data-user-tab-id="tab_20"');
    // System tab does not render user-tab context menu button
    expect(tabBarHtml).not.toContain('Опции вкладки Контроль сроков');

    const statusBarHtml = renderToStaticMarkup(
      React.createElement(StatusBar, {
        systemTabSummary: {
          label: 'Контроль сроков',
          totalEvents: 5,
          attentionCount: 2
        },
        storageMode: 'web-preview',
        databaseDirectory: './data',
        onOpenPortableModal: () => undefined
      })
    );
    expect(statusBarHtml).toContain('«Контроль сроков»');
    expect(statusBarHtml).toContain('Мероприятий:');
    expect(statusBarHtml).toContain('>5<');
    expect(statusBarHtml).toContain('Требуют внимания:');
    expect(statusBarHtml).toContain('>2<');
  });
});

function optionsOfSelect(html: string, ariaLabel: string): string[] {
  const select = new RegExp(
    `<select[^>]*aria-label="${ariaLabel}"[^>]*>([\\s\\S]*?)</select>`
  ).exec(html);
  expect(select).not.toBeNull();
  return [...select![1].matchAll(/<option value="([^"]*)"/g)].map((match) => match[1]);
}

describe('fix2: фильтр «Исходная таблица» не схлопывается после выбора (D1, P3)', () => {
  /* До fix2 набор опций строился с уже применённым `tabId`, поэтому после выбора
     вкладки в селекте оставались «Все таблицы (1)» и сама выбранная вкладка
     (8 опций → 2): переключиться на другую вкладку напрямую было нельзя. */
  const db: DatabaseState = JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE));
  const selectedTab = db.tabs.find((tab) => tab.rows.length > 0) || db.tabs[0];

  const renderWithTab = (tabId: string) =>
    renderToStaticMarkup(
      React.createElement(DeadlineControlView, {
        dbState: db,
        todayIso: '2026-05-01',
        initialFilter: { tabId },
        onJumpToEvent: () => undefined,
        onMarkCompletedToday: () => undefined,
        onUpdateHolidays: () => undefined
      })
    );

  it('сохраняет все вкладки в списке после выбора одной из них', () => {
    expect(db.tabs.length).toBeGreaterThan(2);
    const html = renderWithTab(selectedTab.id);

    const tabValues = optionsOfSelect(html, 'Исходная таблица');
    // «Все таблицы» + все вкладки организации — выбор не сужает набор.
    expect(tabValues).toHaveLength(db.tabs.length + 1);
    expect(tabValues[0]).toBe('all');
    db.tabs.forEach((tab) => expect(tabValues).toContain(tab.id));
    // Подпись счётчика показывает полный scope, а не «(1)».
    expect(html).toContain(`Все таблицы (${db.tabs.length})`);
    expect(html).not.toContain('Все таблицы (1)');
  });

  it('показывает тот же набор вкладок и без выбора вкладки', () => {
    const withSelection = optionsOfSelect(renderWithTab(selectedTab.id), 'Исходная таблица');
    const withoutSelection = optionsOfSelect(renderWithTab('all'), 'Исходная таблица');
    expect(withSelection).toEqual(withoutSelection);
  });

  it('сужает по выбранной вкладке только список сотрудников / записей', () => {
    const html = renderWithTab(selectedTab.id);
    const expectedIdentifiers = new Set(
      selectedTab.rows
        .map((row, idx) => resolveSafeRowIdentifier(row, selectedTab, idx + 1))
        .filter(Boolean)
    );
    expect(expectedIdentifiers.size).toBeGreaterThan(0);

    const rowValues = optionsOfSelect(html, 'Сотрудник или объект');
    expect(rowValues).toHaveLength(expectedIdentifiers.size + 1);
    expectedIdentifiers.forEach((identifier) =>
      expect(rowValues).toContain(identifier as string)
    );
    expect(html).toContain(`Все сотрудники / записи (${expectedIdentifiers.size})`);
  });
});

/**
 * P1 (VQA delta-3, D6): модалка «Нерабочие и праздничные дни» рендерила тело «сырыми»
 * детьми `AppModal`, у диалога `overflow-y: hidden` и `max-h-[92vh]` (на ≤480 — 100dvh),
 * поэтому на 320×568 терялось 180 px, на 320×640 и 360×640 — 108 px: секция
 * «Добавленные даты» и кнопка «Готово» уходили за нижнюю границу экрана.
 *
 * Структурная гарантия: тело — ровно один прокручиваемый слот `flex-1 min-h-0
 * overflow-y-auto` с паддингом обёртки, шапка и футер — `shrink-0` вне слота,
 * а у внутреннего списка праздников больше нет своего `max-h-48 overflow-y-auto`
 * (второго вложенного скролла нет).
 */
describe('P1 D6: тело модалки праздников прокручивается, «Готово» остаётся в футере', () => {
  const html = renderToStaticMarkup(
    React.createElement(DeadlineControlView, {
      dbState: buildUiTestDatabase(),
      todayIso: '2026-05-01',
      initialHolidaysModalOpen: true,
      onJumpToEvent: () => undefined,
      onMarkCompletedToday: () => undefined,
      onUpdateHolidays: () => undefined
    })
  );

  it('оборачивает тело в единственный слот overflow-y-auto + min-h-0, футер shrink-0 и «Готово»', () => {
    // Модалка — последний узел разметки вида: считаем слоты только внутри диалога.
    const dialogHtml = html.slice(html.indexOf('role="dialog"'));
    // Ровно один прокручиваемый слот и одно ограничение высоты — двойного скролла нет.
    expect(dialogHtml.match(/overflow-y-auto/g)).toHaveLength(1);
    expect(dialogHtml.match(/min-h-0/g)).toHaveLength(1);
    // Внутренний список праздников больше не ограничивает свою высоту.
    expect(dialogHtml).not.toContain('max-h-48');

    // Слот — дочерний узел диалога, контент лежит в нём без собственного паддинга.
    const bodyStart = dialogHtml.indexOf(
      '<div class="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5"><div class="space-y-4 text-xs">'
    );
    expect(bodyStart).toBeGreaterThan(-1);

    // Шапка — до тела, футер — после тела и вне прокручиваемого слота.
    const headerMatch =
      /<div class="flex items-start justify-between px-4 sm:px-6 py-3\.5 sm:py-4 [^"]*shrink-0[^"]*">/.exec(
        dialogHtml
      );
    expect(headerMatch).not.toBeNull();
    expect(headerMatch!.index).toBeLessThan(bodyStart);

    const footerMatch =
      /<div class="flex flex-wrap items-center justify-end gap-3 px-6 py-3\.5 [^"]*shrink-0">/.exec(
        dialogHtml
      );
    expect(footerMatch).not.toBeNull();
    const footerStart = footerMatch!.index;
    expect(footerStart).toBeGreaterThan(bodyStart);
    expect(dialogHtml.slice(footerStart)).toContain('Готово');

    // «Добавленные даты» и «Готово» — по разную сторону от слота: кнопка всегда на экране.
    const addedDatesIndex = dialogHtml.indexOf('Добавленные даты');
    expect(addedDatesIndex).toBeGreaterThan(bodyStart);
    expect(addedDatesIndex).toBeLessThan(footerStart);
    // Высота диалога не тронута — правило «не выше 92vh» сохранено.
    expect(dialogHtml).toContain('max-h-[92vh]');
  });
});
