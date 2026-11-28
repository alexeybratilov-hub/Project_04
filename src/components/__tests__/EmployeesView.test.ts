import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { EmployeesView } from '../EmployeesView';
import { Tab } from '../../types/database';

/**
 * fix1, дефект VQA #1 (P1 / SC-1): на 320/360/480 тулбар модуля «Сотрудники» был
 * 606 px в контейнере 278 px, из-за чего горизонтально прокручивалась вся страница,
 * а «Добавить сотрудника» оказывалась за вьюпортом. Проверяем SSR-разметку:
 * строка переносится, поиск сжимается, второстепенные действия на узких ширинах —
 * иконки с `aria-label`/`title`, главная кнопка всегда с подписью.
 */
const employeesTab: Tab = {
  id: 'tab_employees',
  name: 'Список работников',
  columns: [
    { id: 'emp_fio', name: 'ФИО работника', type: 'text' },
    { id: 'emp_hire_date', name: 'Дата приема', type: 'date' }
  ],
  rows: [{ id: 'r1', emp_fio: 'Иванов Иван Иванович', emp_hire_date: '2024-01-10' }],
  attachedDocs: []
};

const render = () =>
  renderToStaticMarkup(
    React.createElement(EmployeesView, {
      employeesTab,
      obligations: [],
      todayIso: '2026-11-29',
      onOpenCard: vi.fn(),
      onAddEmployee: vi.fn(),
      onGeneratePackage: vi.fn(),
      onEnsureAllPackages: vi.fn(),
      employeeEvents: [],
      onOpenGrid: vi.fn()
    })
  );

describe('fix1: тулбар «Сотрудники» переносится и не переполняет контейнер (SC-1)', () => {
  it('делает строку тулбара flex-wrap с min-w-0 и не фиксирует ширину поиска', () => {
    const html = render();
    // контейнер действий: переносится и может сжиматься уже своего содержимого
    expect(html).toMatch(/class="flex min-w-0 flex-wrap items-center gap-2"/);
    // поиск тянется по доступной ширине на узких ширинах (фиксированные 256 px — только ≥640)
    expect(html).toMatch(/class="[^"]*w-full min-w-0[^"]*sm:w-64[^"]*"[^>]*aria-label="Поиск по сотрудникам"/);
    expect(html).toContain('min-w-[120px]');
  });

  it('оставляет главную кнопку «Добавить сотрудника» с подписью и без скрытия', () => {
    const html = render();
    const labelIndex = html.indexOf('Добавить сотрудника</button>');
    expect(labelIndex).toBeGreaterThan(-1);
    const start = html.lastIndexOf('<button', labelIndex);
    expect(start).toBeGreaterThan(-1);
    const addButton = html.slice(start, labelIndex + 'Добавить сотрудника</button>'.length);
    // подпись не скрывается на узких ширинах (в отличие от второстепенных действий)
    expect(addButton).not.toContain('hidden sm:inline');
    expect(addButton).toContain('shrink-0');
  });

  it('делает второстепенные действия иконками с aria-label/title и хит-областью 36×36 ниже 640', () => {
    const html = render();
    for (const label of ['Таблица', 'Рассчитать пакеты']) {
      const button = new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`).exec(html);
      expect(button).not.toBeNull();
      expect(button![0]).toContain(`title="`);
      // 36×36 ниже 640 (h-9 w-9), на ≥640 — с подписью
      expect(button![0]).toContain('h-9');
      expect(button![0]).toContain('w-9');
      expect(button![0]).toContain('sm:w-auto');
      expect(button![0]).toContain('shrink-0');
    }
    // подписи второстепенных действий скрыты только ниже 640
    expect(html).toContain('<span class="hidden sm:inline">Таблица</span>');
  });
});

describe('fix2: таблица «Сотрудники» прокручивается внутри карточки (D3, P2)', () => {
  /* На 320/360/480 таблица шире карточки (min-content ≈755 px), а `.lg-card`
     обрезала её без прокрутки: недостижимы были 4 из 6 колонок. Назначенный
     горизонтальный скролл должен стоять на карточке-контейнере, а не на
     странице (`document.documentElement.scrollWidth === clientWidth`). */
  it('вешает overflow-x-auto на карточку-контейнер таблицы вместо overflow-hidden', () => {
    const html = render();
    const cardMatch = /<div class="lg-card[^"]*"[^>]*>/.exec(html);
    expect(cardMatch).not.toBeNull();
    expect(cardMatch![0]).toContain('overflow-x-auto');
    expect(cardMatch![0]).toContain('min-w-0');
    expect(html).not.toContain('class="lg-card overflow-hidden"');
  });

  it('сохраняет все 6 колонок таблицы внутри скроллера', () => {
    const html = render();
    const tableStart = html.indexOf('<table');
    expect(tableStart).toBeGreaterThan(-1);
    expect(html.indexOf('</table>')).toBeGreaterThan(tableStart);
    for (const header of [
      'Сотрудник',
      'Должность / подразделение',
      'Дата приёма',
      'Пакет документов',
      'Ближайший срок',
      'Действия'
    ]) {
      expect(html).toContain(`>${header}<`);
    }
  });
});
