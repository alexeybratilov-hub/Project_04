import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  MasterJumpAttemptCounts,
  masterJumpAttemptKey,
  registerMasterJumpAttempt,
  resetMasterJumpAttempts
} from '../masterJumpAttempts';
import { MasterJumpDialog } from '../../components/MasterJumpDialog';
import { createIsolatedEmptyEntity } from '../../services/storageService';
import { DEFAULT_LEGAL_ENTITY_PROFILE } from '../../data/initialDatabase';
import type { LegalEntity, Tab } from '../../types/database';

/**
 * 20261129-ot-masterjump-attempt: усиленное предупреждение диалога «Связанные данные»
 * было недостижимо, потому что счётчик попыток вычислялся от `isOpen` диалога, а к моменту
 * следующей попытки диалог уже закрыт. Здесь проверяется счётчик по столбцу в пределах юрлица
 * (2-я попытка даёт усиленный режим, попытки не перетекают между юрлицами с одинаковыми id
 * столбцов), сброс после подтверждённого перехода и то, что App.tsx не вернулся к прежнему
 * условию и считает попытки по ключу «юрлицо:столбец».
 */

const MASTER_TAB = {
  id: 'staffing',
  name: 'Штатное расписание',
  columns: [],
  rows: [],
  attachedDocs: []
} as Tab;

const COLUMN_POSITION = 'col_position';
const COLUMN_DEPARTMENT = 'col_department';
const ENTITY_A_ID = 'entity_a';
const ENTITY_B_ID = 'entity_b';

const renderDialog = (attemptCount: number) =>
  renderToStaticMarkup(
    React.createElement(MasterJumpDialog, {
      isOpen: true,
      onClose: () => {},
      onConfirmJump: () => {},
      masterTab: MASTER_TAB,
      columnName: 'Должность',
      currentValue: 'Инженер',
      attemptCount
    })
  );

/** Открывает диалог для ключа N раз подряд, возвращая счётчики и номер последней попытки. */
const openAttempts = (
  counts: MasterJumpAttemptCounts,
  key: string,
  times: number
): { counts: MasterJumpAttemptCounts; attemptCount: number } => {
  let current = counts;
  let attemptCount = 0;
  for (let i = 0; i < times; i += 1) {
    const attempt = registerMasterJumpAttempt(current, key);
    current = attempt.counts;
    attemptCount = attempt.attemptCount;
  }
  return { counts: current, attemptCount };
};

/** Попытки в конкретном юрлице: ключ счётчика включает юрлицо (`activeEntityId:columnId`). */
const openAttemptsFor = (
  counts: MasterJumpAttemptCounts,
  entityId: string,
  columnId: string,
  times: number
) => openAttempts(counts, masterJumpAttemptKey(entityId, columnId), times);

/** Стартовый столбец-связь «Должность» из `createIsolatedEmptyEntity` (id фиксирован: `emp_pos`). */
const staffRelationColumnId = (entity: LegalEntity): string => {
  const employeesTab = entity.tabs.find((tab) => tab.moduleId === 'employees');
  const relationColumn = employeesTab?.columns.find((column) => column.type === 'relation');
  if (!relationColumn) {
    throw new Error('Ожидался стартовый столбец-связь в юрлице из createIsolatedEmptyEntity');
  }
  return relationColumn.id;
};

describe('20261129-ot-masterjump-attempt: счётчик попыток ведётся по столбцу в пределах юрлица', () => {
  it('первая попытка для столбца даёт 1', () => {
    const attempt = registerMasterJumpAttempt(
      resetMasterJumpAttempts(),
      masterJumpAttemptKey(ENTITY_A_ID, COLUMN_POSITION)
    );

    expect(attempt.attemptCount).toBe(1);
  });

  it('повторное открытие для того же столбца даёт 2 и 3 — счётчик не зависит от isOpen', () => {
    const first = openAttemptsFor(resetMasterJumpAttempts(), ENTITY_A_ID, COLUMN_POSITION, 1);
    // Диалог закрыт кнопкой «Нет, остаться» — счётчик всё равно продолжает расти.
    const second = openAttemptsFor(first.counts, ENTITY_A_ID, COLUMN_POSITION, 1);
    const third = openAttemptsFor(second.counts, ENTITY_A_ID, COLUMN_POSITION, 1);

    expect(second.attemptCount).toBe(2);
    expect(third.attemptCount).toBe(3);
  });

  it('смена столбца начинает отсчёт заново с 1, счётчик другого столбца сохраняется', () => {
    const positionTwice = openAttemptsFor(resetMasterJumpAttempts(), ENTITY_A_ID, COLUMN_POSITION, 2);
    const department = openAttemptsFor(positionTwice.counts, ENTITY_A_ID, COLUMN_DEPARTMENT, 1);
    const positionAgain = openAttemptsFor(department.counts, ENTITY_A_ID, COLUMN_POSITION, 1);

    expect(department.attemptCount).toBe(1);
    expect(positionAgain.attemptCount).toBe(3);
  });

  it('не мутирует входную карту счётчиков', () => {
    const counts = resetMasterJumpAttempts();
    const attempt = registerMasterJumpAttempt(counts, masterJumpAttemptKey(ENTITY_A_ID, COLUMN_POSITION));

    expect(counts).toEqual({});
    expect(attempt.counts).not.toBe(counts);
  });

  it('подтверждённый переход в мастер-вкладку обнуляет счётчики всех юрлиц и столбцов', () => {
    const grew = openAttemptsFor(
      openAttemptsFor(resetMasterJumpAttempts(), ENTITY_A_ID, COLUMN_POSITION, 2).counts,
      ENTITY_B_ID,
      COLUMN_POSITION,
      2
    ).counts;
    const afterJump = openAttemptsFor(resetMasterJumpAttempts(), ENTITY_A_ID, COLUMN_POSITION, 1);

    expect(grew).toEqual({
      [masterJumpAttemptKey(ENTITY_A_ID, COLUMN_POSITION)]: 2,
      [masterJumpAttemptKey(ENTITY_B_ID, COLUMN_POSITION)]: 2
    });
    expect(afterJump.attemptCount).toBe(1);
  });
});

describe('20261129-ot-masterjump-attempt: усиленное предупреждение достижимо', () => {
  it('вторая попытка для столбца включает усиленное предупреждение', () => {
    const second = openAttemptsFor(resetMasterJumpAttempts(), ENTITY_A_ID, COLUMN_POSITION, 2);
    const markup = renderDialog(second.attemptCount);

    expect(markup).toContain('Блокировка редактирования связанного поля');
    expect(markup).toContain('Усиленное предупреждение системы контроля целостности');
    expect(markup).toContain('Повторная попытка изменения данных');
  });

  it('первая попытка показывает обычный диалог без усиленного предупреждения', () => {
    const first = openAttemptsFor(resetMasterJumpAttempts(), ENTITY_A_ID, COLUMN_POSITION, 1);
    const markup = renderDialog(first.attemptCount);

    expect(markup).toContain('Связанные данные');
    expect(markup).not.toContain('Блокировка редактирования связанного поля');
    expect(markup).not.toContain('Усиленное предупреждение системы контроля целостности');
  });
});

describe('20261129-ot-masterjump-attempt: счётчик не перетекает между юрлицами', () => {
  // Предпосылка дефекта P1: id столбцов детерминированы и повторяются в каждом юрлице
  // (`createIsolatedEmptyEntity`, `cloneLegalEntity` — src/services/storageService.ts),
  // поэтому ключ только по `column.id` давал ложное усиленное предупреждение на первой же
  // попытке в другом юрлице.
  const entityA = createIsolatedEmptyEntity({ ...DEFAULT_LEGAL_ENTITY_PROFILE, shortName: 'ООО «А»' });
  const entityB = createIsolatedEmptyEntity({ ...DEFAULT_LEGAL_ENTITY_PROFILE, shortName: 'ООО «Б»' });

  it('у двух разных юрлиц совпадает id столбца-связи — предпосылка дефекта', () => {
    expect(entityA.id).not.toBe(entityB.id);
    expect(staffRelationColumnId(entityB)).toBe(staffRelationColumnId(entityA));
  });

  it('две попытки в ООО «А» не видны в ООО «Б» — первая попытка там даёт 1', () => {
    const columnId = staffRelationColumnId(entityA);
    const inEntityA = openAttemptsFor(resetMasterJumpAttempts(), entityA.id, columnId, 2);
    const firstInEntityB = openAttemptsFor(inEntityA.counts, entityB.id, columnId, 1);

    expect(firstInEntityB.attemptCount).toBe(1);
  });

  it('первая попытка в другом юрлице показывает обычный диалог без усиленного предупреждения', () => {
    const columnId = staffRelationColumnId(entityA);
    const inEntityA = openAttemptsFor(resetMasterJumpAttempts(), entityA.id, columnId, 2);
    const firstInEntityB = openAttemptsFor(inEntityA.counts, entityB.id, columnId, 1);
    const markup = renderDialog(firstInEntityB.attemptCount);

    expect(markup).toContain('Связанные данные');
    expect(markup).not.toContain('Усиленное предупреждение системы контроля целостности');
  });

  it('возврат в прежнее юрлицо продолжает его собственный отсчёт', () => {
    const columnId = staffRelationColumnId(entityA);
    const inEntityA = openAttemptsFor(resetMasterJumpAttempts(), entityA.id, columnId, 2);
    const inEntityB = openAttemptsFor(inEntityA.counts, entityB.id, columnId, 1);
    const backInEntityA = openAttemptsFor(inEntityB.counts, entityA.id, columnId, 1);

    expect(backInEntityA.attemptCount).toBe(3);
  });

  it('ключ попытки различается у юрлиц с одинаковым столбцом', () => {
    const entityAColumn = staffRelationColumnId(entityA);
    const entityBColumn = staffRelationColumnId(entityB);

    expect(masterJumpAttemptKey(entityA.id, entityAColumn)).not.toBe(
      masterJumpAttemptKey(entityB.id, entityBColumn)
    );
  });
});

describe('20261129-ot-masterjump-attempt: подключение счётчика в App.tsx', () => {
  // В проекте нет jsdom/testing-library, поэтому App не монтируется в тесте:
  // поведение счётчика покрыто выше, а здесь фиксируется само подключение —
  // регресс вернул бы условие «считать от isOpen/columnName» или ключ без юрлица.
  const appSource = () =>
    readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8');
  // Нормализация пробелов: перенос строки не должен красить тест при неизменном поведении.
  const normalizedAppSource = () => appSource().replace(/\s+/g, ' ');

  it('открытие диалога считает попытку по ключу «юрлицо:столбец»', () => {
    expect(normalizedAppSource()).toContain(
      'registerMasterJumpAttempt( masterJumpAttemptCountsRef.current, masterJumpAttemptKey(dbState.activeEntityId, column.id) )'
    );
  });

  it('счётчик не привязан к isOpen/columnName и сбрасывается при подтверждённом переходе', () => {
    const source = normalizedAppSource();

    expect(source).not.toMatch(/prev\.isOpen\s*&&\s*prev\.columnName/);
    expect(source).toContain('masterJumpAttemptCountsRef.current = resetMasterJumpAttempts()');
  });
});
