import { describe, expect, it } from 'vitest';
import { isAlwaysWrappedColumn, TEXT_WRAP_MIN_WIDTH } from '../DataGrid';

/**
 * SPEC 20261129-ot-mobile §10.6 и AGENTS.md §5.1: ФИО, должность и подразделение
 * переносятся всегда (обрезка с многоточием запрещена), остальные колонки — по
 * порогу ширины TEXT_WRAP_MIN_WIDTH.
 */
describe('DataGrid column wrap semantics (SPEC §10.6 / AGENTS.md §5.1)', () => {
  it('keeps the wrap threshold at 200 px and does not touch the sizing constants', () => {
    expect(TEXT_WRAP_MIN_WIDTH).toBe(200);
  });

  it('always wraps ФИО, должность and подразделение columns', () => {
    expect(isAlwaysWrappedColumn({ id: 'emp_fio', name: 'ФИО работника' })).toBe(true);
    expect(isAlwaysWrappedColumn({ id: 'fio', name: 'ФИО' })).toBe(true);
    expect(isAlwaysWrappedColumn({ id: 'c_1', name: 'ФИО инструктора' })).toBe(true);
    expect(isAlwaysWrappedColumn({ id: 'emp_pos', name: 'Должность (профессия)' })).toBe(true);
    expect(isAlwaysWrappedColumn({ id: 'emp_position', name: 'Должность' })).toBe(true);
    expect(isAlwaysWrappedColumn({ id: 'pos_title', name: 'Должность (профессия)' })).toBe(true);
    expect(isAlwaysWrappedColumn({ id: 'emp_dept', name: 'Подразделение' })).toBe(true);
    expect(isAlwaysWrappedColumn({ id: 'c_2', name: 'Подразделение / участок' })).toBe(true);
  });

  it('does not turn other columns of the staffing table into always-wrapped ones (pos_* prefix is not "должность")', () => {
    expect(isAlwaysWrappedColumn({ id: 'pos_code', name: 'Код ОКПДТР' })).toBe(false);
    expect(isAlwaysWrappedColumn({ id: 'pos_salary', name: 'Тариф/Оклад (руб)' })).toBe(false);
    expect(isAlwaysWrappedColumn({ id: 'pos_sout_class', name: 'Класс условий труда' })).toBe(false);
    expect(isAlwaysWrappedColumn({ id: 'pos_factors', name: 'Вредные факторы (29н)' })).toBe(false);
    expect(isAlwaysWrappedColumn({ id: 'pos_ppe_norm', name: 'Норма СИЗ (766н)' })).toBe(false);
    expect(isAlwaysWrappedColumn({ id: 'emp_tab_num', name: 'Табельный №' })).toBe(false);
    expect(isAlwaysWrappedColumn({ id: 'c_note', name: 'Примечание' })).toBe(false);
  });
});
