import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { TagCatalogDrawer } from '../TagCatalogDrawer';
import type { Row, Tab, Tag } from '../../types/database';

/**
 * 20261129-ot-templates-360, цикл исправления 2 — контракт каталога тегов
 * по дефектам финального Visual QA (`factory/runs/20261129-ot-typography/QA_FINAL.md`):
 *
 *  - **D3 (P3)**: на 360–768 px заголовок «Каталог доступных тегов для Word (.docx)
 *    и текстовых шаблонов» и подзаголовок «Скопируйте тег в 1 клик…» обрезаны
 *    `truncate` и не имели `title` — полный текст был недоступен.
 *  - **D4 (P3)**: на 360 px `break-all` у чипа тега рвал слово внутри
 *    («{Должность (професси / я)}»); перенос обязан идти по пробелам, а не по буквам.
 *
 * В проекте нет jsdom, поэтому проверяется SSR-разметка (как в
 * `TemplatesModalLayoutContract.test.ts`).
 */
const tab: Tab = {
  id: 'staffing',
  name: 'Штатное расписание',
  columns: [{ id: 'fio', name: 'ФИО', type: 'text' }],
  rows: [{ id: 'row-1', fio: 'Иванов Сергей Петрович' }] as Row[],
  attachedDocs: []
};

const tags: Tag[] = [
  { id: 'tag-1', name: '{ФИО}', tabId: 'staffing', columnId: 'fio' },
  { id: 'tag-2', name: '{Должность (профессиональная)}', tabId: 'staffing', columnId: 'fio' }
];

const markup = renderToStaticMarkup(
  React.createElement(TagCatalogDrawer, {
    targetTab: tab,
    allTabs: [tab],
    tags,
    onClose: vi.fn()
  })
);

describe('цикл 2 / D3: усечённые заголовки каталога отдают полный текст', () => {
  it('заголовок: `truncate` + `title` с тем же текстом', () => {
    const title = 'Каталог доступных тегов для Word (.docx) и текстовых шаблонов';
    expect(markup).toContain(`title="${title}"`);
    // тот же узел усечён — иначе подсказка не нужна
    const withTitle = markup.slice(
      Math.max(0, markup.indexOf(`title="${title}"`) - 260),
      markup.indexOf(`title="${title}"`)
    );
    expect(withTitle).toContain('truncate');
  });

  it('подзаголовок: `title` содержит текст вместе с тегом-примером', () => {
    const title = 'Скопируйте тег в 1 клик и вставьте в документ Word в виде {Имя_тега}';
    expect(markup).toContain(`title="${title}"`);
    const withTitle = markup.slice(
      Math.max(0, markup.indexOf(`title="${title}"`) - 260),
      markup.indexOf(`title="${title}"`)
    );
    expect(withTitle).toContain('truncate');
  });

  it('в тёмной теме у подзаголовка и описания есть dark-токен контраста', () => {
    expect(markup).toMatch(/text-slate-500 dark:text-slate-400 truncate" title="Скопируйте/);
    expect(markup).toMatch(
      /class="text-\[11px\] text-slate-500 dark:text-slate-400"[^>]*>[^<]*·/
    );
  });
});

describe('цикл 2 / D4: чип тега переносится по словам, а не по буквам', () => {
  it('у чипа `break-words` и `max-w-full`, `break-all` больше нет', () => {
    const chip = /<code class="([^"]*)"[^>]*>\s*\{ФИО\}/.exec(markup);
    expect(chip).toBeTruthy();
    const classes = chip![1].split(/\s+/);
    expect(classes).toContain('break-words');
    expect(classes).toContain('max-w-full');
    // `shrink-0`: подпись рядом не сжимает чип до разрыва внутри слова
    expect(classes).toContain('shrink-0');
    expect(classes).not.toContain('break-all');
    // кегль чипа не менялся (проверка формы токена, а не значения — SC-2)
    expect(classes.some((cls) => /^text-\[11px\]$/.test(cls))).toBe(true);
    // полный тег доступен по наведению
    expect(markup).toMatch(/title="\{ФИО\}"/);
  });

  it('длинный тег со скобкой присутствует в разметке целиком (перенос — дело CSS)', () => {
    expect(markup).toContain('{Должность (профессиональная)}');
  });

  it('на узких полосах у кнопок действия скрыты подписи (иначе чип не помещается)', () => {
    // подписи кнопок — `hidden sm:inline`, иконка доступна по aria-label/title
    expect(markup).toMatch(/aria-label="Скопировать тег[^"]*"/);
    expect(markup).toMatch(/<span class="hidden sm:inline">Копировать<\/span>/);
  });
});
