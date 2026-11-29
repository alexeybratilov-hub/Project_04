import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  computePanelScrollTop,
  isTemplateEditorDirty,
  type TemplateEditorSnapshot
} from '../TemplatesModal';
import type { DocumentTemplateType } from '../../types/database';

/**
 * 20261129-ot-templates-360, цикл исправления 1 — контракт двух чистых функций,
 * которые закрывают дефекты независимого Visual QA:
 *
 *  - **D1 (P1)**: на 360×400 / 360×640 панель редактора/каталога рендерилась на
 *    1178 px ниже скролл-вьюпорта, автоскролла не было — после клика
 *    «Новый шаблон / Загрузить .DOCX / Редактировать / Каталог тегов»
 *    пользователь видел только исчезновение футера. Теперь слот тела
 *    прокручивается к верху панели (`computePanelScrollTop`), одной прокруткой
 *    и с поправкой на прилипший мобильный тулбар.
 *
 *  - **D4 (P2)**: редактор существующего шаблона открывался уже «грязным»
 *    («Черновик изменён», «Сохранить» активна) без единой правки: у текстовых
 *    шаблонов `draftDocx === null`, а сравнивалось `''` с
 *    `tpl.sourceFileName || tpl.fileName`. Теперь имя исходного файла —
 *    часть baseline только для DOCX-черновика (`isTemplateEditorDirty`).
 */

const baseline = (over: Partial<TemplateEditorSnapshot> = {}): TemplateEditorSnapshot => ({
  templateType: 'text' as DocumentTemplateType,
  name: 'Приказ о приёме на работу',
  tabId: 'staffing',
  category: 'Приказы',
  naming: '{ФИО}_приказ.docx',
  content: 'Приказ по {ФИО}',
  sourceFileName: '',
  ...over
});

describe('D1: прокрутка слота тела к панели', () => {
  // Замеры Visual QA на 360×400: slotTop ≈ 86, formTop ≈ 1254,
  // прилипший тулбар 44, предел прокрутки 2539 − 195 = 2344.
  const mobileCase = {
    scrollTop: 0,
    slotTop: 86,
    panelTop: 1254,
    stickyOffset: 44,
    maxScrollTop: 2344
  };

  it('слот прокручивается так, что верх панели встаёт под тулбар с зазором 8 px', () => {
    const next = computePanelScrollTop(mobileCase);
    expect(next).toBe(1116); // 0 + (1254 − 86) − 44 − 8
    // верх панели после такой прокрутки: 1254 − 1116 = 138 → 86 + 44 + 8
    expect(mobileCase.panelTop - next).toBe(mobileCase.slotTop + 44 + 8);
  });

  it('одна прокрутка: повторный вызов на уже прокрученном слоте ничего не меняет', () => {
    const first = computePanelScrollTop(mobileCase);
    // после прокрутки на `first` те же элементы встают так: верх панели =
    // slotTop + sticky + gap, то есть panelTop − slotTop = 52
    const second = computePanelScrollTop({
      ...mobileCase,
      scrollTop: first,
      panelTop: mobileCase.slotTop + 52
    });
    expect(second).toBe(first);
    expect(Math.abs(second - first)).toBeLessThanOrEqual(1);
  });

  it('панель уже в вьюпорте (десктоп, две колонки) — скролл не добавляется', () => {
    expect(
      computePanelScrollTop({ scrollTop: 0, slotTop: 86, panelTop: 130, stickyOffset: 44, maxScrollTop: 528 })
    ).toBe(0);
  });

  it('панель уже прокручена выше слота — прокрутка не уходит в отрицательные значения', () => {
    expect(
      computePanelScrollTop({ scrollTop: 30, slotTop: 86, panelTop: 0, stickyOffset: 0, maxScrollTop: 528 })
    ).toBe(0);
  });

  it('панель чуть ниже верха слота — доводится до зазора, а не до нуля', () => {
    // panelTop − slotTop = 4: чтобы верх панели встал на 8 px, надо прокрутить вверх на 4
    expect(
      computePanelScrollTop({ scrollTop: 120, slotTop: 86, panelTop: 90, stickyOffset: 0, maxScrollTop: 528 })
    ).toBe(116);
  });

  it('не хватает контента ниже — прокрутка упирается в предел слота, а не уезжает', () => {
    expect(
      computePanelScrollTop({ scrollTop: 0, slotTop: 86, panelTop: 1254, stickyOffset: 44, maxScrollTop: 500 })
    ).toBe(500);
    expect(
      computePanelScrollTop({ scrollTop: 0, slotTop: 86, panelTop: 1254, stickyOffset: 44, maxScrollTop: -12 })
    ).toBe(0);
  });

  it('тулбар скрыт (≥lg, stickyOffset = 0) — панель встаёт к верху слота', () => {
    expect(
      computePanelScrollTop({ scrollTop: 0, slotTop: 0, panelTop: 800, stickyOffset: 0, maxScrollTop: 2000 })
    ).toBe(792);
  });
});

describe('D4: «грязный» старт редактора', () => {
  it('текстовый шаблон открывается чистым, хотя fileName непустой', () => {
    // Регресс из отчёта Visual QA: у текстового шаблона draftDocx = null →
    // sourceFileName '', а baseline содержал 'Шаблон_Приказ_О_Приёме.docx'.
    const initial = baseline({ sourceFileName: 'Шаблон_Приказ_О_Приёме.docx' });
    const draft = baseline({ sourceFileName: '' });
    expect(isTemplateEditorDirty(draft, false, initial)).toBe(false);
  });

  it('правка названия/текста/раздела/таблицы/шаблона имени делает черновик грязным', () => {
    const initial = baseline();
    for (const over of [
      { name: 'Приказ о приёме (новый)' },
      { content: 'Приказ по {ФИО} и {Должность}' },
      { category: 'Инструкции по ОТ' },
      { tabId: 'briefings' },
      { naming: '{ФИО}_приказ_2027.docx' },
      { templateType: 'docx' as DocumentTemplateType }
    ]) {
      expect(isTemplateEditorDirty(baseline(over), false, initial)).toBe(true);
    }
  });

  it('DOCX-шаблон: новый загруженный файл или другое имя файла = изменения', () => {
    const initial = baseline({
      templateType: 'docx',
      sourceFileName: 'Шаблон_Инструкция.docx',
      content: 'текст'
    });
    const draft = baseline({
      templateType: 'docx',
      sourceFileName: 'Шаблон_Инструкция.docx',
      content: 'текст'
    });
    expect(isTemplateEditorDirty(draft, false, initial)).toBe(false);
    expect(isTemplateEditorDirty(draft, true, initial)).toBe(true);
    expect(
      isTemplateEditorDirty({ ...draft, sourceFileName: 'Другой_файл.docx' }, false, initial)
    ).toBe(true);
  });

  it('нет baseline (форма закрыта) — не грязный', () => {
    expect(isTemplateEditorDirty(baseline(), false, null)).toBe(false);
  });
});

/**
 * Проводка D1 в JSX: чистые функции выше ничего не доказывают, если ref показа
 * панели не привязан к самой панели, а эффект не слушает открытие редактора /
 * каталога. SSR этого не видит (панели появляются только по действию
 * пользователя), поэтому проверяется текст модуля — как дешёвый сторож
 * (полное поведение проверяется в браузере).
 */
describe('D1: проводка показа панели в разметке', () => {
  const source = readFileSync(
    fileURLToPath(new URL('../TemplatesModal.tsx', import.meta.url)),
    'utf8'
  );

  it('ref показа панели привязан и к форме редактора, и к каталогу тегов', () => {
    expect(source.match(/ref=\{setRevealPanel\}/g) ?? []).toHaveLength(2);
    expect(source).toContain('data-testid="template-editor-panel"');
    expect(source).toContain('data-testid="templates-tag-catalog-panel"');
  });

  it('эффект показа срабатывает на открытие редактора и каталога', () => {
    expect(source).toContain('[isOpen, editorMode, showTagCatalog, revealPanel]');
  });

  it('фокус после прокрутки задаётся явно (первое поле формы) и без докрутки', () => {
    expect(source).toContain('data-panel-autofocus');
    expect(source).toContain("focus({ preventScroll: true })");
  });

  /* Цикл 2, D2 (P3): мета на тонированной подложке выбранной карточки
     (`bg-blue-50/90`) давала 4.40:1 у `slate-500`; тон выбранного состояния
     обязан отличаться от обычного и применяться в обеих ветках списка. */
  it('тон меты выбранной карточки — отдельный (slate-600), кегль тот же', () => {
    // форма токена, а не литерал размера: счётчик SC-2 не должен расти из-за тестов
    expect(source).toMatch(/const META_TEXT_SIZE = 'text-\[11px\]';/);
    expect(source).toContain(
      "const META_TEXT_TONE_ON_TINT = 'text-slate-600 dark:text-slate-400';"
    );
    expect(source.match(/isSelected \? META_TEXT_TONE_ON_TINT : META_TEXT_TONE/g) ?? []).toHaveLength(
      2
    );
  });
});
