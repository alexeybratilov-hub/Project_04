import { useEffect, useState } from 'react';

/**
 * Полосы адаптивности оболочки (SPEC 20261129-ot-mobile §3, §10 п.4 и п.10).
 *
 * Здесь живёт единственный источник правды для правила «ширина → конфигурация».
 * Функции чистые (без DOM), поэтому проверяются обычным unit-тестом: в проекте
 * нет jsdom/happy-dom, и адаптивность держится на CSS-классах + этих функциях.
 */

/** Полосы: <480 · 480–767 · 768–1023 · 1024–1279 · ≥1280 (совпадает с md/lg/xl Tailwind). */
export type LayoutBand = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

/** Нижняя граница полосы, px. */
export const LAYOUT_BAND_MIN_WIDTH: Record<LayoutBand, number> = {
  xs: 0,
  sm: 480,
  md: 768,
  lg: 1024,
  xl: 1280
};

/** Порог, ниже которого сайдбар уходит в off-canvas drawer. */
export const NAV_DRAWER_MAX_WIDTH = 1024;

const BANDS_BY_DESCENDING_WIDTH: ReadonlyArray<{ band: LayoutBand; minWidth: number }> = [
  { band: 'xl', minWidth: LAYOUT_BAND_MIN_WIDTH.xl },
  { band: 'lg', minWidth: LAYOUT_BAND_MIN_WIDTH.lg },
  { band: 'md', minWidth: LAYOUT_BAND_MIN_WIDTH.md },
  { band: 'sm', minWidth: LAYOUT_BAND_MIN_WIDTH.sm },
  { band: 'xs', minWidth: LAYOUT_BAND_MIN_WIDTH.xs }
];

/**
 * Ширина вьюпорта → полоса.
 * Некорректная/неизвестная ширина трактуется как desktop-полоса `xl`,
 * чтобы при сомнении не терять пункты меню и не включать drawer.
 */
export function getLayoutBand(width: number): LayoutBand {
  if (!Number.isFinite(width) || width < 0) return 'xl';
  for (const entry of BANDS_BY_DESCENDING_WIDTH) {
    if (width >= entry.minWidth) return entry.band;
  }
  return 'xs';
}

/** true, если на этой полосе навигация живёт в off-canvas drawer (ширина < 1024). */
export function isDrawerBand(band: LayoutBand): boolean {
  return band === 'xs' || band === 'sm' || band === 'md';
}

/** true, если на этой полосе сайдбар — узкий рейл 64 px (1024–1279). */
export function isRailBand(band: LayoutBand): boolean {
  return band === 'lg';
}

/* -------------------------------------------------------------------------- */
/* Меню-бар: какие группы видимы, а какие уезжают в «Ещё» / «Меню»            */
/* -------------------------------------------------------------------------- */

/** Все семь групп меню в порядке приоритета (SPEC §10 п.4). */
export const MENU_KEYS = ['file', 'edit', 'tabs', 'relations', 'docs', 'llm', 'help'] as const;

export type MenuKey = (typeof MENU_KEYS)[number];

/** Пункт-переполнение «Ещё» для полос md/sm. */
export const MENU_OVERFLOW_KEY = 'more' as const;
/** Единственный пункт «Меню» на полосе xs (<480). */
export const MENU_COMPACT_KEY = 'menu' as const;

export type VisibleMenuEntry = MenuKey | typeof MENU_OVERFLOW_KEY | typeof MENU_COMPACT_KEY;

const VISIBLE_MENU_KEYS: Record<LayoutBand, readonly VisibleMenuEntry[]> = {
  // ≥1280 и 1024–1279 — все группы на месте, переполнения нет.
  xl: MENU_KEYS,
  lg: MENU_KEYS,
  // 768–1023: Файл/Правка/Вкладки/Документы (4) + «Ещё» = 5 триггеров.
  md: ['file', 'edit', 'tabs', 'docs', MENU_OVERFLOW_KEY],
  // 480–767: Файл/Правка/Вкладки (3) + «Ещё» = 4 триггера.
  sm: ['file', 'edit', 'tabs', MENU_OVERFLOW_KEY],
  // <480: одна кнопка «Меню».
  xs: [MENU_COMPACT_KEY]
};

/**
 * Список видимых пунктов меню-бара для полосы.
 * Скрытые группы не рендерятся вовсе (не `hidden`-класс), иначе roving-tabindex
 * уводит фокус в `display:none`.
 */
export function getVisibleMenuKeys(band: LayoutBand): VisibleMenuEntry[] {
  return [...VISIBLE_MENU_KEYS[band]];
}

/** Есть ли ключ среди видимых пунктов (без служебных «Ещё»/«Меню»). */
export function isMenuKeyVisible(entries: readonly VisibleMenuEntry[], key: MenuKey): boolean {
  return entries.includes(key);
}

/**
 * Группы, которые попадают в выпадающий список «Ещё»/«Меню».
 * На xs в «Меню» уходит всё семь групп (все команды достижимы на любой ширине),
 * на md/sm — ровно те, что не показаны как отдельные триггеры.
 */
export function getMenuOverflowKeys(band: LayoutBand): MenuKey[] {
  const entries = getVisibleMenuKeys(band);
  if (entries.includes(MENU_COMPACT_KEY)) return [...MENU_KEYS];
  return MENU_KEYS.filter((key) => !entries.includes(key));
}

/* -------------------------------------------------------------------------- */
/* Хук полосы (единственное место, где читается window.innerWidth)              */
/* -------------------------------------------------------------------------- */

/**
 * Текущая полоса по `window.innerWidth` + слушатель `resize`.
 * SSR (renderToStaticMarkup) и любой запуск без window дают `fallback` = 'xl':
 * `useEffect` там не выполняется, поэтому первая отрисовка совпадает с desktop.
 */
export function useLayoutBand(fallback: LayoutBand = 'xl'): LayoutBand {
  const [band, setBand] = useState<LayoutBand>(() =>
    typeof window === 'undefined' ? fallback : getLayoutBand(window.innerWidth)
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncBand = () => setBand(getLayoutBand(window.innerWidth));
    // Синхронизация после монтирования: между SSR и клиентом ширина могла измениться.
    syncBand();
    window.addEventListener('resize', syncBand);
    return () => window.removeEventListener('resize', syncBand);
  }, []);

  return band;
}
