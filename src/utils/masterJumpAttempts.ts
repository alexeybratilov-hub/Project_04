/**
 * 20261129-ot-masterjump-attempt: эфемерный счётчик попыток редактирования связанного поля.
 *
 * Диалог «Связанные данные» (`MasterJumpDialog`) показывает усиленное предупреждение
 * при `attemptCount >= 2`. Счётчик живёт только в состоянии React (в `DatabaseState`
 * не пишется) и ведётся по столбцу-связи **в пределах юрлица** и сессии: повторное открытие
 * диалога для того же столбца увеличивает значение, смена столбца или юрлица начинает отсчёт
 * заново с 1, подтверждённый переход в мастер-вкладку сбрасывает счётчики.
 *
 * Важно: значение не зависит от `isOpen` диалога. К моменту следующей попытки диалог
 * уже закрыт («Нет, остаться»/Esc), поэтому привязка счётчика к `isOpen` не давала ему
 * вырасти выше 1 и усиленное предупреждение было недостижимо в живом UI.
 */
export type MasterJumpAttemptCounts = Readonly<Record<string, number>>;

/**
 * Ключ счётчика попыток: активное юрлицо + столбец-связь.
 *
 * Идентификаторы столбцов в проекте детерминированы и повторяются в каждом юрлице:
 * `createIsolatedEmptyEntity` (`services/storageService.ts`) создаёт любому новому юрлицу
 * стартовые столбцы с фиксированными id (`emp_pos`, `pos_dept`, …), а `cloneLegalEntity`
 * копирует столбцы с теми же id. Поэтому ключ только по `column.id` переносил бы попытки
 * из одного юрлица в другое и давал ложное усиленное предупреждение на первой же попытке
 * в ООО «Б». Составной ключ закрывает все пути смены активного юрлица (выбор, создание,
 * клонирование, удаление, загрузка другой базы) без отдельного сброса счётчиков.
 */
export function masterJumpAttemptKey(entityId: string, columnId: string): string {
  return `${entityId}:${columnId}`;
}

/** Сброс всех счётчиков (подтверждённый переход в мастер-вкладку). */
export function resetMasterJumpAttempts(): MasterJumpAttemptCounts {
  return {};
}

/**
 * Регистрирует очередную попытку для столбца `columnId` и возвращает новую карту
 * счётчиков вместе с номером этой попытки. Входное состояние не мутируется.
 */
export function registerMasterJumpAttempt(
  counts: MasterJumpAttemptCounts,
  columnId: string
): { counts: MasterJumpAttemptCounts; attemptCount: number } {
  const attemptCount = (counts[columnId] ?? 0) + 1;
  return { counts: { ...counts, [columnId]: attemptCount }, attemptCount };
}
