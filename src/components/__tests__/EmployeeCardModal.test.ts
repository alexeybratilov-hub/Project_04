import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { EmployeeCardModal } from '../EmployeeCardModal';
import { Tab } from '../../types/database';

/**
 * P0 (VQA delta-1, D2): карточка сотрудника валила приложение —
 * `React has detected a change in the order of Hooks`, `Rendered more hooks than
 * during the previous render` (`EmployeeCardModal.tsx`). Причина: ранний
 * `if (!employeeRow) return null;` стоял ДО `useMemo` контекста по должности,
 * поэтому при первом рендере без сотрудника хук не вызывался, а при втором —
 * вызывался, и React падал в ErrorBoundary.
 *
 * Признак исправления в структурном виде: публичный `EmployeeCardModal` — тонкая
 * обёртка без собственных хуков (`!isOpen || !employeeRow` → `null`), а всё тело
 * живёт в `EmployeeCardBody` с ОБЯЗАТЕЛЬНЫМ `employeeRow`, где раннего выхода
 * перед хуками нет по построению (проп не может быть пустым).
 */
const employeesTab: Tab = {
  id: 'tab_employees',
  name: 'Список работников',
  columns: [
    { id: 'emp_fio', name: 'ФИО работника', type: 'text' },
    { id: 'emp_pos', name: 'Должность', type: 'text' },
    { id: 'emp_hire_date', name: 'Дата приема', type: 'date' }
  ],
  rows: [
    {
      id: 'r_1',
      emp_fio: 'Иванов Иван Иванович',
      emp_pos: 'Машинист крана',
      emp_hire_date: '2024-01-10'
    }
  ],
  attachedDocs: []
};

const baseProps = {
  onClose: vi.fn(),
  employeesTab,
  allTabs: [employeesTab],
  obligations: [],
  todayIso: '2026-11-29',
  isWorking: false,
  onEnsurePackage: vi.fn(),
  onGenerateDocument: vi.fn(),
  onGeneratePackage: vi.fn(),
  onCompleteObligation: vi.fn(),
  onReopenObligation: vi.fn(),
  onUpdateEmployee: vi.fn(),
  employeeEvents: [],
  onRegisterEvent: vi.fn()
};

const render = (overrides: Record<string, unknown>) =>
  renderToStaticMarkup(
    React.createElement(EmployeeCardModal, { ...baseProps, ...overrides } as any)
  );

describe('P0 D2: карточка сотрудника не нарушает порядок хуков', () => {
  it('не рендерит ничего, если сотрудник не выбран (первый рендер без данных)', () => {
    expect(render({ isOpen: true, employeeRow: null })).toBe('');
  });

  it('не рендерит ничего при закрытой карточке даже с выбранным сотрудником', () => {
    expect(render({ isOpen: false, employeeRow: employeesTab.rows[0] })).toBe('');
  });

  it('рендерит карточку с ФИО и заголовком, когда сотрудник выбран', () => {
    const html = render({ isOpen: true, employeeRow: employeesTab.rows[0] });

    // Заголовок карточки — ФИО сотрудника.
    expect(html).toMatch(
      /<h2[^>]*class="text-base font-semibold[^"]*"[^>]*>Иванов Иван Иванович<\/h2>/
    );
    // Тело карточки отрисовано, а не заменено пустым состоянием/ошибкой.
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('ФИО');
    expect(html).toContain('Дата приёма');
    expect(html).toContain('События');
    expect(html).toContain('Закрыть');
    expect(html).not.toContain('[object Object]');
    expect(html).not.toContain('Приложение остановлено');
  });

  it('держит один и тот же результат при повторном рендере с теми же пропами', () => {
    const first = render({ isOpen: true, employeeRow: employeesTab.rows[0] });
    const second = render({ isOpen: true, employeeRow: employeesTab.rows[0] });
    expect(second).toBe(first);
  });
});

/**
 * P1 (VQA delta-2, D4): карточка сотрудника обрезала свой низ — диалог `max-h-[92vh]`
 * + `overflow-y: hidden`, тело без прокручиваемой обёртки. На 320×640 терялось 632 px,
 * на 360×800 — 433 px, на 1280×900 — 124 px: «Рассчитать пакет», «Скачать пакет .ZIP»,
 * «Сформировать пакет» и «Закрыть» были недоступны мышью/тачем.
 *
 * Структурная гарантия: тело рендерится внутри ровно одного прокручиваемого слота
 * (`flex-1 min-h-0 overflow-y-auto`), шапка и футер — `shrink-0`, поэтому кнопки
 * действий не уезжают за экран, а второй скролл не появляется.
 */
describe('P1 D4: тело карточки прокручивается, шапка и футер не уезжают', () => {
  const html = render({ isOpen: true, employeeRow: employeesTab.rows[0] });

  it('оборачивает тело в единственный прокручиваемый слот с min-h-0', () => {
    // Ровно один прокручиваемый контейнер в диалоге — двойного скролла нет.
    expect(html.match(/overflow-y-auto/g)).toHaveLength(1);
    expect(html.match(/min-h-0/g)).toHaveLength(1);
    // Слот идёт дочерним узлом диалога и содержит контент карточки без своей прокрутки.
    expect(html).toContain(
      '<div class="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5"><div class="space-y-4">'
    );
  });

  it('держит шапку и футер вне прокручиваемого слота (shrink-0)', () => {
    const bodyStart = html.indexOf('<div class="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5">');
    expect(bodyStart).toBeGreaterThan(-1);

    // Футер — отдельный shrink-0 слот после тела; в нём живут кнопки действий и «Закрыть».
    const footerMatch =
      /<div class="flex flex-wrap items-center justify-end gap-3 px-6 py-3\.5 [^"]*shrink-0">/.exec(
        html
      );
    expect(footerMatch).not.toBeNull();
    const footerStart = footerMatch!.index;
    expect(footerStart).toBeGreaterThan(bodyStart);

    const footer = html.slice(footerStart);
    expect(footer).toContain('Закрыть');
    expect(footer).toContain('Сформировать пакет');

    // Шапка (заголовок + кнопка-крестик) — до тела, тоже shrink-0.
    const headerMatch = /<div class="flex items-start justify-between px-4 sm:px-6 py-3\.5 sm:py-4 [^"]*shrink-0[^"]*">/.exec(html);
    expect(headerMatch).not.toBeNull();
    expect(headerMatch!.index).toBeLessThan(bodyStart);
  });

  it('оставляет в прокручиваемом теле кнопку «Рассчитать пакет» и не меняет max-h диалога', () => {
    const bodyStart = html.indexOf('<div class="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5">');
    const footerStart = html.indexOf('<div class="flex flex-wrap items-center justify-end');
    const calcIndex = html.indexOf('Рассчитать пакет');

    expect(bodyStart).toBeGreaterThan(-1);
    // Кнопка пустого пакета — внутри слота, значит достижима прокруткой, а не за экраном.
    expect(calcIndex).toBeGreaterThan(bodyStart);
    expect(calcIndex).toBeLessThan(footerStart);
    // Высота диалога не тронута — правило «карточка не выше 92vh» сохранено.
    expect(html).toContain('max-h-[92vh]');
  });

  it('P0: рендерит поля перевода (должность и подразделение) и унифицированные поля формы', () => {
    expect(html).toContain('Новая должность при переводе');
    expect(html).toContain('Новое подразделение');
    expect(html).toContain('ФИО');
    expect(html).toContain('Дата');
  });
});
