import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { TemplatesModal } from '../TemplatesModal';
import type { DocumentTemplate, Tab, Tag } from '../../types/database';

/**
 * 20261129-ot-templates-360: контракт компоновки модалки «Документы → Шаблоны».
 *
 * Дефект (независимый Visual QA 20261129-ot-modal-scroll, 360×400): `h-[90vh]`
 * оставлял полосу подложки 40 px, широкий ряд действий в шапке (880 px) сжимал
 * заголовок до 0 px, а внутри диалога было два вложенных скролла (список и
 * предпросмотр по 24/40 px высоты).
 *
 * В проекте нет jsdom, поэтому проверяется SSR-разметка (как в
 * `AppModalScrollContract.test.ts`): один слот прокрутки `bodyScroll`, модель
 * высоты `max-h`, действия формирования — в `shrink-0`-футере, широкий ряд
 * действий шапки скрыт на <lg (заголовок получает приоритет), обе панели —
 * в теле диалога.
 *
 * CODE_REVIEW 20261129-ot-templates-360 (P2-1, P2-2): разметка разбирается на
 * элементы, а проверки идут по **токенам классов и вложенности**, не по точной
 * строке и не по порядку атрибутов — иначе безобидный рефакторинг (`items-center
 * flex-wrap`, `role` перед `class`) краснил тест при неизменном поведении.
 * Проверка «на <480 full-screen» заменена на то, что реально даёт правка:
 * у диалога **нет** собственной фиксированной высоты, а потолок `max-h` не
 * дублируется в `heightClass` (иначе токен встречается дважды).
 */
const render = (element: React.ReactElement) => renderToStaticMarkup(element);

type ParsedElement = {
  tag: string;
  attrs: string;
  classes: string[];
  start: number;
  end: number;
  inner: string;
};

const VOID_TAGS = new Set(['br', 'img', 'input', 'hr', 'meta', 'link', 'source', 'col', 'area']);

/** Плоский список элементов SSR-разметки с границами и innerHTML. */
const parseElements = (markup: string): ParsedElement[] => {
  const out: ParsedElement[] = [];
  const stack: ParsedElement[] = [];
  const openLength = new WeakMap<ParsedElement, number>();
  const tagRe = /<(\/?)([a-z][a-z0-9-]*)([^>]*?)(\/?)>/gi;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(markup))) {
    const [full, closing, rawName, attrs, selfClose] = match;
    const tag = rawName.toLowerCase();
    if (closing) {
      const open = stack.pop();
      if (!open) continue;
      open.end = match.index;
      open.inner = markup.slice(open.start + (openLength.get(open) ?? full.length), match.index);
      out.push(open);
      continue;
    }
    const classes = (/class="([^"]*)"/.exec(attrs)?.[1] ?? '').split(/\s+/).filter(Boolean);
    const element: ParsedElement = {
      tag,
      attrs,
      classes,
      start: match.index,
      end: match.index + full.length,
      inner: ''
    };
    openLength.set(element, full.length);
    if (selfClose || VOID_TAGS.has(tag)) {
      out.push(element);
      continue;
    }
    stack.push(element);
  }
  for (const open of stack) {
    open.end = markup.length;
    open.inner = markup.slice(open.start + (openLength.get(open) ?? 0));
    out.push(open);
  }
  return out.sort((a, b) => a.start - b.start);
};

const attrsOf = (elements: ParsedElement[], testId: string) =>
  elements.find((el) => new RegExp(`data-testid="${testId}"`).test(el.attrs));

const tab: Tab = {
  id: 'staffing',
  name: 'Штатное расписание',
  columns: [{ id: 'fio', name: 'ФИО', type: 'text' }],
  rows: [{ id: 'row-1', fio: 'Иванов Сергей Петрович' }],
  attachedDocs: []
};

const otherTab: Tab = { ...tab, id: 'briefings', name: 'Инструктажи по ОТ' };

const templates: DocumentTemplate[] = [
  {
    id: 'tpl-1',
    name: 'Приказ о назначении ответственного',
    tabId: 'staffing',
    category: 'Приказы',
    fileName: 'prikaz.docx',
    namingPattern: '{ФИО}_приказ.docx',
    contentTemplate: 'Приказ по {ФИО}',
    templateType: 'text'
  },
  {
    id: 'tpl-2',
    name: 'Групповой лист ознакомления',
    tabId: 'briefings',
    category: 'Инструкции по ОТ',
    fileName: 'list.docx',
    namingPattern: '{ФИО}_лист.docx',
    contentTemplate: 'Лист {ФИО}',
    templateType: 'text'
  }
];

const tags: Tag[] = [{ id: 'tag-1', name: '{ФИО}', tabId: 'staffing', columnId: 'fio' }];

const renderTemplatesModal = (initialScope: 'tab' | 'all' | 'archive' = 'all') =>
  render(
    React.createElement(TemplatesModal, {
      isOpen: true,
      onClose: () => {},
      initialScope,
      templates,
      currentTab: tab,
      allTabs: [tab, otherTab],
      tags,
      onOpenTagsModal: vi.fn(),
      onSaveTemplates: vi.fn()
    })
  );

describe('20261129-ot-templates-360: тема — один скролл и высота по контенту', () => {
  const markup = renderTemplatesModal();
  const elements = parseElements(markup);
  const dialogs = elements.filter((el) => /role="dialog"/.test(el.attrs));
  const scrollSlots = elements.filter((el) => el.classes.includes('overflow-y-auto'));

  it('диалог не фиксирует высоту: потолок задаёт max-h, а heightClass не дублирует дефолт AppModal', () => {
    expect(dialogs).toHaveLength(1);
    const dialogClasses = dialogs[0].classes;

    // 1) Никакой фиксированной высоты: `h-[90vh]` (и любой другой `h-[…]`) возвращал
    //    полосу подложки на 360×400.
    expect(dialogClasses.filter((cls) => /^h-\[/.test(cls))).toEqual([]);

    // 2) Потолок высоты есть. На <480 `AppModal` превращает диалог в full-screen sheet
    //    (`max-[479px]:max-h-[100dvh]` + `inset-0`) — здесь проверяется, что модалка
    //    не приносит собственных копий: дубликат токена = вернувшийся `heightClass`.
    expect(dialogClasses.filter((cls) => cls === 'max-h-[92vh]')).toHaveLength(1);
    expect(dialogClasses.filter((cls) => cls === 'max-[479px]:max-h-[100dvh]')).toHaveLength(1);
  });

  it('тело — единственный overflow-y-auto слот, вложенных скроллов нет', () => {
    expect(scrollSlots).toHaveLength(1);
    // и он ограничивает высоту — иначе содержимое обрезается вместе с футером
    expect(scrollSlots[0].classes).toEqual(expect.arrayContaining(['flex-1', 'min-h-0', 'bg-slate-50/40']));
  });

  it('две панели (список + предпросмотр) остаются в теле диалога', () => {
    const body = scrollSlots[0].inner;
    expect(body).toContain('md:col-span-5');
    expect(body).toContain('md:col-span-7');
    expect(body).toContain('Приказ о назначении ответственного');
    expect(body).toContain('Групповой лист ознакомления');
  });

  it('широкий ряд действий шапки скрыт на <lg — заголовок не сжимается до нуля', () => {
    const heading = elements.find((el) => el.tag === 'h2');
    expect(heading).toBeTruthy();
    expect(markup).toContain('Шаблоны документов');
    // Заголовок шапки не спрятан
    expect(heading!.classes).not.toContain('hidden');
    // Ряд действий (переключатель области + 3 кнопки) доступен только с lg:
    // ищем контейнер по токенам классов и по содержимому, а не по точной строке.
    const actions = elements.find(
      (el) =>
        el.classes.includes('hidden') &&
        el.classes.includes('lg:flex') &&
        /data-testid="toggle-tag-catalog"/.test(el.inner)
    );
    expect(actions).toBeTruthy();
  });

  it('на <lg те же команды есть в тулбаре тела (sticky) — функциональность не потеряна', () => {
    const toolbar = attrsOf(elements, 'templates-mobile-toolbar');
    expect(toolbar).toBeTruthy();
    expect(toolbar!.classes).toEqual(expect.arrayContaining(['lg:hidden', 'sticky']));
    expect(toolbar!.start).toBeGreaterThan(scrollSlots[0].start);

    // Команды ищем ВНУТРИ тулбара: вынос кнопки из тулбара (или дубль в шапке)
    // больше не может пройти незамеченным.
    const inToolbar = elements.filter((el) => el.start > toolbar!.start && el.start < toolbar!.end);
    for (const id of [
      'templates-scope-select',
      'toggle-tag-catalog-mobile',
      'upload-docx-template-btn-mobile',
      'new-template-btn-mobile'
    ]) {
      expect(attrsOf(inToolbar, id)).toBeTruthy();
    }

    // Подписи части кнопок скрыты на <640 (`hidden sm:inline`) — иконки обязаны
    // иметь доступное имя (CODE_REVIEW P2-2).
    for (const id of ['toggle-tag-catalog-mobile', 'upload-docx-template-btn-mobile', 'new-template-btn-mobile']) {
      expect(/aria-label="[^"]+"/.test(attrsOf(inToolbar, id)!.attrs)).toBe(true);
    }
  });

  it('кнопки формирования — в shrink-0-футере после слота прокрутки', () => {
    const footer = elements.find(
      (el) =>
        el.classes.includes('shrink-0') &&
        el.classes.includes('justify-end') &&
        el.inner.includes('Сформировать .DOCX')
    );
    expect(footer).toBeTruthy();
    expect(footer!.start).toBeGreaterThan(scrollSlots[0].start);
    expect(footer!.inner).not.toContain('Сформировать .PDF');
    // в теле кнопок формирования больше нет (иначе они уезжают в скролл)
    expect(markup.slice(scrollSlots[0].start, footer!.start)).not.toContain('Сформировать .DOCX');
  });
});

/**
 * Цикл исправления 1 (независимый Visual QA `QA_REVIEW.md`, D2/D3/D5/D6).
 *
 * Все четыре дефекта — про текст, который обрезан или плохо читается, поэтому
 * контракт проверяется по атрибутам и токенам классов: полный текст обязан быть
 * в `title`, у меты строки обязан быть зазор и сжимаемый левый блок, а мелкий
 * текст на тёмной теме не может оставаться на `text-slate-500`.
 */
describe('20261129-ot-templates-360, цикл 1: контраст и доступ к обрезанному тексту', () => {
  const markupAll = renderTemplatesModal();
  const elementsAll = parseElements(markupAll);
  const markupTab = renderTemplatesModal('tab');
  const elementsTab = parseElements(markupTab);

  const descendantsOf = (root: ParsedElement, all: ParsedElement[]) =>
    all.filter((el) => el.start > root.start && el.end < root.end);

  it('D5: заголовок шапки — строка, поэтому AppModal ставит title с полным текстом', () => {
    const heading = elementsAll.find((el) => el.tag === 'h2');
    expect(heading).toBeTruthy();
    expect(heading!.attrs).toContain('title="Шаблоны документов"');
  });

  it('D6: усечённые имена шаблонов отдают полный текст через title', () => {
    for (const name of ['Приказ о назначении ответственного', 'Групповой лист ознакомления']) {
      const named = elementsAll.filter(
        (el) => el.classes.includes('truncate') && el.attrs.includes(`title="${name}"`)
      );
      expect(named.length).toBeGreaterThan(0);
    }
    // имя в заголовке предпросмотра тоже усечено — тоже с title
    expect(markupAll).toContain('title="Приказ о назначении ответственного"');
  });

  it('D3 (разделы): у меты строки есть зазор, сжимаемый левый блок и title у обеих подписей', () => {
    const metaRow = elementsAll.find(
      (el) =>
        el.classes.includes('justify-between') &&
        el.classes.includes('text-[11px]') &&
        el.inner.includes('Таблица:')
    );
    expect(metaRow).toBeTruthy();
    expect(metaRow!.classes).toEqual(
      expect.arrayContaining(['gap-2', 'dark:text-slate-400', 'text-slate-500'])
    );

    const left = descendantsOf(metaRow!, elementsAll).find((el) => el.classes.includes('flex-1'));
    expect(left).toBeTruthy();
    expect(left!.classes).toEqual(expect.arrayContaining(['min-w-0', 'flex-1']));
    // у левой подписи — полный текст в title (она же обрезается)
    expect(left!.inner).toContain('title="Таблица:');

    const right = descendantsOf(metaRow!, elementsAll).find((el) =>
      el.classes.includes('max-w-[140px]')
    );
    expect(right).toBeTruthy();
    expect(right!.classes).toEqual(expect.arrayContaining(['truncate', 'shrink-0']));
    // шаблон имени файла тоже усечён (max-w-[140px]) — полный текст в title
    expect(right!.attrs).toMatch(/title="\{ФИО\}_(приказ|лист)\.docx"/);
  });

  it('D3 (вкладка/раздел): та же мета — зазор, min-w-0, title, без opacity-75', () => {
    const metaRow = elementsTab.find(
      (el) => el.classes.includes('justify-between') && el.classes.includes('mt-1.5')
    );
    expect(metaRow).toBeTruthy();
    expect(metaRow!.classes).toEqual(
      expect.arrayContaining(['gap-2', 'dark:text-slate-400'])
    );
    const blocks = descendantsOf(metaRow!, elementsTab).filter((el) =>
      el.classes.includes('truncate')
    );
    expect(blocks.length).toBe(2);
    for (const block of blocks) {
      expect(/title="[^"]+"/.test(block.attrs)).toBe(true);
      expect(block.classes).not.toContain('opacity-75');
    }
    expect(blocks.some((el) => el.classes.includes('min-w-0'))).toBe(true);
  });

  it('D2: подпись футера получила dark-токен контраста (≥4.5:1) и не потеряла размер', () => {
    const caption = elementsAll.find(
      (el) => el.classes.includes('text-[11px]') && el.inner.includes('Формат:')
    );
    expect(caption).toBeTruthy();
    expect(caption!.classes).toEqual(
      expect.arrayContaining(['text-slate-500', 'dark:text-slate-400'])
    );
  });

  it('D1: прилипший тулбар помечен как оверлей скролл-слота (поправка прокрутки)', () => {
    const toolbar = attrsOf(elementsAll, 'templates-mobile-toolbar');
    expect(toolbar).toBeTruthy();
    expect(toolbar!.attrs).toContain('data-scroll-overlay');
  });

  it('цикл 2 / D1: подпись «Разделы шаблонов» не на `text-slate-400` (2.63:1 на белом)', () => {
    const heading = elementsAll.find(
      (el) => el.classes.includes('tracking-wider') && el.inner.includes('Разделы шаблонов')
    );
    expect(heading).toBeTruthy();
    expect(heading!.classes).toEqual(
      expect.arrayContaining(['text-slate-500', 'dark:text-slate-400'])
    );
    // именно провальный токен, а не `dark:text-slate-400` (там он корректен)
    expect(heading!.classes).not.toContain('text-slate-400');
  });
});
