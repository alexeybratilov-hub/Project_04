import { useEffect, useRef } from 'react';
import {
  isTopMostModal,
  registerOpenModal,
  unregisterOpenModal,
  type OverlayLayerKind
} from './modalStack';

/**
 * Общий focus-trap для оверлеев (SPEC 20261129-ot-mobile §6 FR-9, §10 п.2).
 *
 * Правила:
 * - слой регистрируется в `ui/modalStack.ts` и подчиняется общему LIFO-стеку:
 *   Escape закрывает ровно один — верхний — слой, поэтому drawer (ниже popover и
 *   модалок) не закрывается вместе с ними;
 * - Tab/Shift+Tab циклически ходят внутри контейнера;
 * - фокус возвращается туда, откуда слой открыли (или в явно заданную цель).
 *
 * Список фокусируемых элементов совпадает с тем, что использует `AppModal`,
 * и объявлен здесь как переиспользуемый хелпер: у `AppModal` он остался приватным
 * (файл принадлежит блоку B2), новая копия selector'а в проекте не появляется.
 */

export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not(:disabled)',
  'input:not(:disabled):not([type="hidden"])',
  'select:not(:disabled)',
  'textarea:not(:disabled)',
  '[tabindex]:not([tabindex="-1"])'
].join(', ');

/** Видимые и реально фокусируемые элементы контейнера в DOM-порядке. */
export function getVisibleFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.getClientRects().length > 0 && el.tabIndex !== -1
  );
}

export interface UseFocusTrapOptions {
  /** Слой активен (открыт). */
  active: boolean;
  /** Контейнер слоя; всё остальное на странице недоступно для Tab. */
  containerRef: React.RefObject<HTMLElement | null>;
  /** Тип слоя в общем стеке: 'drawer' не блокирует хоткеи приложения. */
  layerKind?: OverlayLayerKind;
  /** Escape на верхнем слое. */
  onEscape?: () => void;
  /** Куда вернуть фокус при закрытии (по умолчанию — на элемент до открытия). */
  restoreFocusRef?: React.RefObject<HTMLElement | null>;
}

/**
 * Хук применяется только когда слой смонтирован (внутри условного рендера),
 * поэтому при `active === false` он не подписывается ни на что.
 */
export function useFocusTrap({
  active,
  containerRef,
  layerKind = 'modal',
  onEscape,
  restoreFocusRef
}: UseFocusTrapOptions): void {
  const layerIdRef = useRef<symbol | null>(null);
  if (!layerIdRef.current) {
    layerIdRef.current = Symbol('focusTrapLayer');
  }

  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  // Регистрация слоя, начальный фокус и возврат фокуса при закрытии.
  useEffect(() => {
    if (!active) return;
    const layerId = layerIdRef.current!;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    registerOpenModal(layerId, layerKind);

    const rafId = requestAnimationFrame(() => {
      const container = containerRef.current;
      if (!container || !isTopMostModal(layerId)) return;
      if (container.contains(document.activeElement)) return;
      const focusable = getVisibleFocusable(container);
      if (focusable.length > 0) {
        focusable[0].focus();
      } else {
        container.focus();
      }
    });

    return () => {
      cancelAnimationFrame(rafId);
      unregisterOpenModal(layerId);
      const explicitTarget = restoreFocusRef?.current ?? null;
      const target = explicitTarget ?? previouslyFocused;
      if (target && target.isConnected) {
        requestAnimationFrame(() => {
          if (target.isConnected) target.focus();
        });
      }
    };
  }, [active, containerRef, layerKind, restoreFocusRef]);

  // Escape (только верхний слой) и Tab-ловушка.
  useEffect(() => {
    if (!active) return;
    const layerId = layerIdRef.current!;

    const handleKeyDown = (event: KeyboardEvent) => {
      const container = containerRef.current;
      if (!container) return;
      if (!isTopMostModal(layerId)) return;

      if (event.key === 'Escape') {
        if (!onEscapeRef.current || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        onEscapeRef.current();
        return;
      }

      if (event.key !== 'Tab') return;

      const focusable = getVisibleFocusable(container);
      if (focusable.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const activeEl = document.activeElement as HTMLElement | null;

      if (!activeEl || !container.contains(activeEl)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }

      if (event.shiftKey) {
        if (activeEl === first || activeEl === container) {
          event.preventDefault();
          last.focus();
        }
      } else if (activeEl === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [active, containerRef]);
}
