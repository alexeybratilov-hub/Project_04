/**
 * Общий стек открытых оверлеев (LIFO).
 *
 * Порядок регистрации = порядок наложения слоёв, поэтому верхний слой — последний
 * зарегистрированный. Escape-обработчики (модалки, drawer) обязаны закрывать только
 * верхний слой (`isTopMostModal`), иначе один Escape закрывает два окна сразу.
 *
 * `kind` отделяет навигационный drawer от настоящих модальных окон: пока открыт
 * только drawer, глобальные хоткеи приложения (Ctrl+S/N/F) должны продолжать
 * работать — их гейт спрашивает `getOpenModalCount('modal')`.
 */

export type OverlayLayerKind = 'modal' | 'drawer';

interface OpenOverlayLayer {
  id: symbol;
  kind: OverlayLayerKind;
}

const openModalStack: OpenOverlayLayer[] = [];

export function registerOpenModal(id: symbol, kind: OverlayLayerKind = 'modal'): void {
  if (openModalStack.some((layer) => layer.id === id)) return;
  openModalStack.push({ id, kind });
}

export function unregisterOpenModal(id: symbol): void {
  const idx = openModalStack.findIndex((layer) => layer.id === id);
  if (idx !== -1) {
    openModalStack.splice(idx, 1);
  }
}

export function isTopMostModal(id: symbol): boolean {
  return openModalStack.length > 0 && openModalStack[openModalStack.length - 1].id === id;
}

/**
 * Сколько слоёв открыто: без аргумента — все, с `kind` — только этого типа.
 * Верхний слой при этом доступен через `isTopMostModal`.
 */
export function getOpenModalCount(kind?: OverlayLayerKind): number {
  if (!kind) return openModalStack.length;
  return openModalStack.filter((layer) => layer.kind === kind).length;
}
