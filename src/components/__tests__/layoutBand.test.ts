import { describe, expect, it } from 'vitest';
import {
  getLayoutBand,
  getMenuOverflowKeys,
  getVisibleMenuKeys,
  isDrawerBand,
  isRailBand,
  MENU_COMPACT_KEY,
  MENU_KEYS,
  MENU_OVERFLOW_KEY,
  type LayoutBand
} from '../../utils/layoutBand';

/**
 * Конфигурация оболочки «ширина → полоса → пункты меню» (SPEC 20261129-ot-mobile
 * §3, §10 п.4 и п.10). В проекте нет jsdom, поэтому адаптивность проверяется на
 * чистых функциях: они — единственный источник правды для меню-бара и навигации.
 */
describe('getLayoutBand: пороги 480 / 768 / 1024 / 1280', () => {
  it.each([
    [320, 'xs'],
    [360, 'xs'],
    [479, 'xs'],
    [480, 'sm'],
    [767, 'sm'],
    [768, 'md'],
    [1023, 'md'],
    [1024, 'lg'],
    [1279, 'lg'],
    [1280, 'xl'],
    [1920, 'xl']
  ] as Array<[number, LayoutBand]>)('ширина %ipx → %s', (width, expected) => {
    expect(getLayoutBand(width)).toBe(expected);
  });

  it('границы полос не пересекаются: каждая ширина попадает ровно в одну полосу', () => {
    const seen = new Map<number, LayoutBand>();
    for (let width = 0; width <= 2000; width += 1) {
      seen.set(width, getLayoutBand(width));
    }
    // Монотонность: полоса может только расти вместе с шириной.
    const order: LayoutBand[] = ['xs', 'sm', 'md', 'lg', 'xl'];
    let previousRank = 0;
    for (const [, band] of seen) {
      const rank = order.indexOf(band);
      expect(rank).toBeGreaterThanOrEqual(previousRank);
      previousRank = rank;
    }
  });

  it('некорректная ширина не включает мобильные полосы (безопасный desktop-фолбэк)', () => {
    expect(getLayoutBand(Number.NaN)).toBe('xl');
    expect(getLayoutBand(Number.POSITIVE_INFINITY)).toBe('xl');
    expect(getLayoutBand(-1)).toBe('xl');
  });

  it('производные предикаты совпадают с полосами', () => {
    expect([isDrawerBand('xs'), isDrawerBand('sm'), isDrawerBand('md')]).toEqual([true, true, true]);
    expect([isDrawerBand('lg'), isDrawerBand('xl')]).toEqual([false, false]);
    expect([isRailBand('xs'), isRailBand('sm'), isRailBand('md'), isRailBand('lg'), isRailBand('xl')]).toEqual([
      false,
      false,
      false,
      true,
      false
    ]);
  });
});

describe('getVisibleMenuKeys: состав и число пунктов по полосам', () => {
  it('≥1280 и 1024–1279 — все семь групп без «Ещё»', () => {
    for (const band of ['xl', 'lg'] as LayoutBand[]) {
      const visible = getVisibleMenuKeys(band);
      expect(visible).toHaveLength(7);
      expect(visible).toEqual([...MENU_KEYS]);
      expect(visible).not.toContain(MENU_OVERFLOW_KEY);
      expect(visible).not.toContain(MENU_COMPACT_KEY);
    }
  });

  it('768–1023 — Файл/Правка/Вкладки/Документы + «Ещё» (5 триггеров)', () => {
    const visible = getVisibleMenuKeys('md');
    expect(visible).toHaveLength(5);
    expect(visible).toEqual(['file', 'edit', 'tabs', 'docs', MENU_OVERFLOW_KEY]);
  });

  it('480–767 — Файл/Правка/Вкладки + «Ещё» (4 триггера)', () => {
    const visible = getVisibleMenuKeys('sm');
    expect(visible).toHaveLength(4);
    expect(visible).toEqual(['file', 'edit', 'tabs', MENU_OVERFLOW_KEY]);
  });

  it('<480 — единственный пункт «Меню»', () => {
    const visible = getVisibleMenuKeys('xs');
    expect(visible).toHaveLength(1);
    expect(visible).toEqual([MENU_COMPACT_KEY]);
  });

  it('порядок пунктов повторяет приоритет Файл → Правка → Вкладки → Документы', () => {
    const visible = getVisibleMenuKeys('md');
    expect(visible.indexOf('file')).toBeLessThan(visible.indexOf('edit'));
    expect(visible.indexOf('edit')).toBeLessThan(visible.indexOf('tabs'));
    expect(visible.indexOf('tabs')).toBeLessThan(visible.indexOf('docs'));
    expect(visible.indexOf('docs')).toBeLessThan(visible.indexOf(MENU_OVERFLOW_KEY));
  });

  it('возвращает новый массив: вызывающий код не может испортить таблицу полос', () => {
    const first = getVisibleMenuKeys('md');
    first.push('help');
    expect(getVisibleMenuKeys('md')).toEqual(['file', 'edit', 'tabs', 'docs', MENU_OVERFLOW_KEY]);
  });
});

describe('getMenuOverflowKeys: все семь групп достижимы на любой ширине', () => {
  it('768–1023: в «Ещё» уезжают Связи, LLM-Сервер, Справка (3 группы)', () => {
    const overflow = getMenuOverflowKeys('md');
    expect(overflow).toHaveLength(3);
    expect(overflow).toEqual(['relations', 'llm', 'help']);
  });

  it('480–767: в «Ещё» дополнительно Документы (4 группы, порядок MENU_KEYS)', () => {
    const overflow = getMenuOverflowKeys('sm');
    expect(overflow).toHaveLength(4);
    expect(overflow).toEqual(['relations', 'docs', 'llm', 'help']);
  });

  it('<480: в «Меню» все семь групп', () => {
    const overflow = getMenuOverflowKeys('xs');
    expect(overflow).toHaveLength(7);
    expect(overflow).toEqual([...MENU_KEYS]);
  });

  it('≥1024: переполнения нет', () => {
    expect(getMenuOverflowKeys('xl')).toEqual([]);
    expect(getMenuOverflowKeys('lg')).toEqual([]);
  });

  it('видимые + переполнение = все семь групп, без пересечений', () => {
    for (const band of ['xs', 'sm', 'md', 'lg', 'xl'] as LayoutBand[]) {
      const visible = getVisibleMenuKeys(band).filter(
        (entry) => entry !== MENU_OVERFLOW_KEY && entry !== MENU_COMPACT_KEY
      );
      const overflow = getMenuOverflowKeys(band);
      expect([...visible, ...overflow].sort()).toEqual([...MENU_KEYS].sort());
      expect(visible.filter((entry) => overflow.includes(entry as never))).toEqual([]);
    }
  });
});
