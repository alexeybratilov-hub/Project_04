import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { parseXlsxWorkbook } from '../ooxmlWorkbookService';

describe('OOXML parser: самозакрывающиеся пустые ячейки (регрессия АВТОМАТИЗАЦИЯ)', () => {
  it('не съедает следующую ячейку и не сдвигает столбцы после пустой ячейки', () => {
    const sheet = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>',
      '<row r="1"><c r="A1" t="inlineStr"><is><t>Имя</t></is></c><c r="B1" t="inlineStr"><is><t>Пусто</t></is></c><c r="C1" t="inlineStr"><is><t>Дата</t></is></c></row>',
      '<row r="2"><c r="A2"><v>1</v></c><c r="B2" s="1"/><c r="C2" s="1"><v>45383</v></c></row>',
      '</sheetData></worksheet>'
    ].join('');
    const styles = '<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/></cellXfs></styleSheet>';
    const zip = zipSync({ 'xl/worksheets/sheet1.xml': strToU8(sheet), 'xl/styles.xml': strToU8(styles) });
    const sheets = parseXlsxWorkbook(new Uint8Array(zip).buffer as ArrayBuffer);
    expect(sheets).toHaveLength(1);
    expect(sheets[0].rows[0]).toEqual(['Имя', 'Пусто', 'Дата']);
    expect(sheets[0].rows[1][0]).toBe(1);
    // Раньше здесь оказывалась дата из C2 (регэксп «сьедал» следующую ячейку после B2/>).
    expect(sheets[0].rows[1][1]).toBe('');
    // И стиль даты должен остаться привязан к C2, а не к самозакрывающемуся <xf/>.
    expect(sheets[0].rows[1][2]).toBe('2024-04-01');
  });

  it('сохраняет пустые ячейки между заполненными в строке с 19 колонками', () => {
    const cells = Array.from({ length: 19 }, (_, i) => {
      const col = i < 26 ? String.fromCharCode(65 + i) : '';
      if (i === 7) return '<c r="H1" s="1"/>';
      return '<c r="' + col + '1"><v>' + (i + 1) + '</v></c>';
    }).join('');
    const sheet = '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1">' + cells + '</row></sheetData></worksheet>';
    const zip = zipSync({ 'xl/worksheets/sheet1.xml': strToU8(sheet) });
    const sheets = parseXlsxWorkbook(new Uint8Array(zip).buffer as ArrayBuffer);
    const row = sheets[0].rows[0];
    expect(row).toHaveLength(19);
    expect(row[6]).toBe(7);
    expect(row[7]).toBe('');
    expect(row[8]).toBe(9);
    expect(row[18]).toBe(19);
  });
});
