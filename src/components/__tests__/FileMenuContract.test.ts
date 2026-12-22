import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const source = fs.readFileSync(fileURLToPath(new URL('../MenuBar.tsx', import.meta.url)), 'utf8');

describe('File menu cleanup contract', () => {
  it('не содержит мёртвых загрузок EXE/ZIP и старой отдельной строки про папку', () => {
    expect(source).not.toContain('Скачать OT-Baza.exe');
    expect(source).not.toContain('Скачать OT-Baza-Windows.zip');
    expect(source).not.toContain('Параметры папки и Portable...');
    expect(source).not.toContain('Рабочая папка на диске…');
    expect(source).not.toContain('windowsAssets');
  });

  it('оставляет одну объединённую строку «Рабочая папка и Portable…», открывающую Portable-окно', () => {
    expect(source).toContain('Рабочая папка и Portable…');
    const idx = source.indexOf('Рабочая папка и Portable…');
    const fragment = source.slice(idx - 700, idx + 100);
    expect(fragment).toContain('onOpenPortableModal()');
  });

  it('сохраняет основные действия в меню Файл', () => {
    for (const label of [
      'Сохранить базу',
      'Экспорт вкладки в Excel (.xlsx)',
      'Резервная копия всей базы...',
      'Восстановить из копии...',
      'Журнал изменений (Аудит)...'
    ]) {
      expect(source).toContain(label);
    }
  });
});
