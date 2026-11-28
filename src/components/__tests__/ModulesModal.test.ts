import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AppModal } from '../ui/AppModal';
import { ModulesModal } from '../ModulesModal';

/**
 * B2a (SPEC 20261129-ot-mobile §10 п.12, дефект SC-4).
 * В проекте нет jsdom, поэтому проверяем только SSR-разметку: наличие слота
 * прокрутки тела и сохранение обратной совместимости при `bodyScroll=false`.
 */
const render = (element: React.ReactElement) => renderToStaticMarkup(element);

const SCROLL_BODY = /<div class="flex-1 min-h-0 overflow-y-auto([^"]*)">/;
const CLOSE_BUTTON = /<button[^>]*aria-label="Закрыть"[^>]*>/;

describe('B2a: ModulesModal — тело прокручивается, футер остаётся на месте', () => {
  const renderModulesModal = () =>
    render(
      React.createElement(ModulesModal, {
        isOpen: true,
        onClose: () => {},
        installed: ['staffing', 'employees'],
        rowCounts: { staffing: 12, briefings: 4 },
        onToggle: vi.fn()
      })
    );

  it('оборачивает список модулей в flex-1 min-h-0 overflow-y-auto и сохраняет шапку/футер shrink-0', () => {
    const markup = renderModulesModal();

    // Тело — единственный прокручиваемый слот внутри диалога
    const body = SCROLL_BODY.exec(markup);
    expect(body).not.toBeNull();
    expect(body![1]).toContain('p-3');

    // Заголовок и кнопка «Закрыть» остались в шапке (позиция не переносилась)
    expect(markup).toMatch(/<h2[^>]*>Модули этапов<\/h2>/);
    const closeButton = CLOSE_BUTTON.exec(markup);
    expect(closeButton).not.toBeNull();
    // на <480 кнопка «Закрыть» не скрывается и не двигается — только размеры/отступы у диалога
    expect(closeButton![0]).not.toContain('hidden');
    expect(closeButton![0]).not.toContain('max-[479px]:');
    expect(markup.indexOf(closeButton![0])).toBeLessThan(body!.index);

    // Шапка не сжимается и не прокручивается
    expect(markup).toMatch(/class="flex items-center justify-between[^"]*shrink-0[^"]*"/);

    // Футер идёт после прокручиваемого тела (значит виден без прокрутки всей модалки)
    const footer = /<div class="flex flex-wrap items-center justify-end[^"]*"\s*>/.exec(markup);
    expect(footer).not.toBeNull();
    expect(footer![0]).toContain('shrink-0');
    expect(footer![0]).not.toContain('overflow-y-auto');
    const footerIndex = markup.indexOf(footer![0]);
    expect(footerIndex).toBeGreaterThan(body!.index);
    expect(markup.slice(footerIndex)).toContain('Готово');

    // Список модулей отрендерен целиком внутри тела
    const bodyInner = markup.slice(body!.index, footerIndex);
    expect(bodyInner).toContain('Штатное расписание');
    expect(bodyInner).toContain('Несчастные случаи');
    expect(bodyInner).toContain('Отключить');
    expect(bodyInner).toContain('Включить');
    expect(bodyInner).not.toContain('Готово');
  });

  it('на <480 диалог становится полноэкранным, не меняя дефолтную высоту 92vh', () => {
    const markup = renderModulesModal();

    // оверлей: внешний отступ снимается
    expect(markup).toMatch(/class="fixed inset-0 [^"]*max-\[479px\]:p-0"/);

    // диалог: absolute inset-0 + max-h-[100dvh] + rounded-none
    expect(markup).toMatch(
      /class="w-full[^"]*max-\[479px\]:absolute max-\[479px\]:inset-0 max-\[479px\]:max-h-\[100dvh\] max-\[479px\]:rounded-none/
    );

    // дефолт высоты не изменён
    expect(markup).toContain('max-h-[92vh]');
  });
});

/**
 * fix1, дефекты VQA #4/#5:
 *  - подзаголовок шапки обрезается `truncate` в AppModal, полный текст обязан быть в `title`;
 *  - на <640 описание модуля получало 145 px (7 строк) при пустой правой половине карточки,
 *    поэтому строка модуля переносится, а кнопка уходит на свою (полную) строку.
 */
describe('fix1: модули этапов — полный текст подзаголовка и переносимая строка модуля', () => {
  const markup = render(
    React.createElement(ModulesModal, {
      isOpen: true,
      onClose: () => {},
      installed: ['staffing'],
      rowCounts: { staffing: 12 },
      onToggle: vi.fn()
    })
  );
  const SUBTITLE =
    'Каждый модуль — отдельный этап или точка контроля со своей вкладкой, шаблонами и сроками';

  it('дублирует полный текст подзаголовка в title (визуально он обрезан)', () => {
    expect(markup).toContain(`title="${SUBTITLE}"`);
    expect(markup).toContain(SUBTITLE);
  });

  it('делает строку модуля flex-wrap и кнопку на всю ширину карточки ниже 640', () => {
    expect(markup).toMatch(/class="flex flex-wrap items-start gap-3[^"]*"/);
    const toggleButton = /<button[^>]*class="[^"]*max-sm:w-full[^"]*"[^>]*>(?:[\s\S]{0,200}?)Отключить<\/button>/.exec(
      markup
    );
    expect(toggleButton).not.toBeNull();
  });
});

describe('B2a: AppModal — обратная совместимость при bodyScroll=false', () => {
  const renderModal = (props: Partial<React.ComponentProps<typeof AppModal>> = {}) =>
    render(
      React.createElement(AppModal, {
        isOpen: true,
        onClose: () => {},
        title: 'Проверочная модалка',
        ...props,
        children: React.createElement('div', { className: 'probe-child' }, 'payload')
      })
    );

  it('рендерит детей напрямую — обёртки прокрутки нет и второй скролл не появляется', () => {
    const markup = renderModal();

    expect(markup).toContain('<div class="probe-child">payload</div>');
    expect(markup).not.toContain('overflow-y-auto');
    expect(markup).not.toContain('min-h-0');
    // дефолт высоты сохранён
    expect(markup).toContain('max-h-[92vh]');
  });

  it('при bodyScroll=true добавляет прокручиваемый слот и применяет bodyClassName', () => {
    const markup = renderModal({ bodyScroll: true, bodyClassName: 'p-4 probe-body' });

    expect(markup).toContain(
      '<div class="flex-1 min-h-0 overflow-y-auto p-4 probe-body"><div class="probe-child">payload</div></div>'
    );
    // ровно один прокручиваемый слот
    expect(markup.match(/overflow-y-auto/g)).toHaveLength(1);
  });

  it('ничего не рендерит при isOpen=false', () => {
    expect(renderModal({ isOpen: false })).toBe('');
  });
});
