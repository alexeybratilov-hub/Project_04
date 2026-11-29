import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  CURRENT_APP_DB_VERSION,
  inspectDatabaseBackupText,
  sanitizeDatabaseForExport
} from '../storageService';
import { DatabaseState, LegalEntity, Tab } from '../../types/database';

// `public/initial_db.json` — стартовая база проекта, то есть реальный образец
// файла базы, а не синтетика: нативный клиент встраивает её в EXE
// (/resource:initial_db.json) и записывает как первый data/ot_database.json.
const SEED_URL = new URL('../../../public/initial_db.json', import.meta.url);

function readSeedText(): string {
  return readFileSync(SEED_URL, 'utf8');
}

/** Состояние так, как его держит веб-версия в localStorage (сырой JSON). */
function readSeedState(): DatabaseState {
  return JSON.parse(readSeedText()) as DatabaseState;
}

function countTabRows(tabs: Tab[] | undefined): number {
  return (tabs || []).reduce((sum, tab) => sum + (tab.rows?.length || 0), 0);
}

function countEntityRows(entities: LegalEntity[] | undefined): number {
  return (entities || []).reduce((sum, entity) => sum + countTabRows(entity.tabs), 0);
}

function countEntityTabs(entities: LegalEntity[] | undefined): number {
  return (entities || []).reduce((sum, entity) => sum + (entity.tabs?.length || 0), 0);
}

describe('перенос базы: совместимость файла web-версии и портативного клиента', () => {
  it('принимает стартовую базу проекта как файл базы и считает сводку без искажений', () => {
    const state = readSeedState();
    const preview = inspectDatabaseBackupText(readSeedText(), 'initial_db.json');

    expect(preview.fileName).toBe('initial_db.json');
    expect(preview.sourceFormat).toBe('multi-entity');
    expect(preview.sourceVersion).toBe(state.version);
    expect(preview.sourceVersion).toBe(CURRENT_APP_DB_VERSION);
    expect(preview.incomingSummary.entitiesCount).toBe((state.entities || []).length);
    expect(preview.incomingSummary.tabsCount).toBe(countEntityTabs(state.entities));
    expect(preview.incomingSummary.rowsCount).toBe(countEntityRows(state.entities));
    expect(preview.incomingSummary.entityNames).toEqual(
      (state.entities || []).map(
        (entity) => entity.profile?.shortName || entity.profile?.fullName || entity.id
      )
    );
    expect(preview.normalizedState.entities.length).toBe((state.entities || []).length);
    expect(preview.integritySummary.brokenRelationsCount).toBe(0);
  });

  it('принимает объект, собранный как экспорт веб-версии, и видит добавленную строку', () => {
    const state = readSeedState();
    const withExtraRow: DatabaseState = {
      ...state,
      entities: state.entities.map((entity, entityIndex) =>
        entityIndex === 0
          ? {
              ...entity,
              tabs: entity.tabs.map((tab, tabIndex) =>
                tabIndex === 0
                  ? { ...tab, rows: [...tab.rows, { ...tab.rows[0], id: 'row_transfer_probe' }] }
                  : tab
              )
            }
          : entity
      )
    };

    const exported = sanitizeDatabaseForExport(withExtraRow);
    const preview = inspectDatabaseBackupText(JSON.stringify(exported, null, 2), 'web-export.json');

    expect(preview.incomingSummary.rowsCount).toBe(countEntityRows(state.entities) + 1);
    expect(preview.normalizedState.entities[0].tabs[0].rows.map((row) => row.id)).toContain(
      'row_transfer_probe'
    );
    expect(exported.llmConfig.apiKey).toBe('');
  });

  it('принимает базу, записанную нативным клиентом (компактный JSON с зеркалами активной организации)', () => {
    const state = readSeedState();
    const activeEntity =
      state.entities.find((entity) => entity.id === state.activeEntityId) || state.entities[0];

    // native/Store.cs, Store.Save: зеркала активной организации в корне файла
    // и компактная запись одним JSON-объектом (File.WriteAllText + JavaScriptSerializer).
    const nativeDatabase = {
      ...state,
      tabs: activeEntity.tabs,
      tags: activeEntity.tags,
      templates: activeEntity.templates,
      generatedDocs: activeEntity.generatedDocs,
      employeeObligations: activeEntity.employeeObligations || [],
      employeeEvents: activeEntity.employeeEvents || []
    };

    const nativeText = `\uFEFF${JSON.stringify(nativeDatabase)}`;
    // Браузер снимает BOM при чтении файла (Blob.text / readAsText), поэтому
    // валидатор получает текст без него — именно так идёт импорт из «Резервных копий».
    const asBrowserReads = nativeText.replace(/^\uFEFF/, '');
    const preview = inspectDatabaseBackupText(asBrowserReads, 'ot_database.json');

    expect(preview.sourceFormat).toBe('multi-entity');
    expect(preview.incomingSummary.rowsCount).toBe(countEntityRows(state.entities));
    expect(preview.normalizedState.activeEntityId).toBe(state.activeEntityId);
    // Текст с BOM валидатор не разбирает: JSON.parse такой строки не принимает.
    expect(() => inspectDatabaseBackupText(nativeText)).toThrow(/корректным JSON/);
  });

  it('отклоняет не-JSON', () => {
    expect(() => inspectDatabaseBackupText('это не JSON { tabs: []')).toThrow(
      /не является корректным JSON/
    );
  });

  it('отклоняет JSON без version и tabs — в нём нет структуры базы', () => {
    expect(() => inspectDatabaseBackupText('{"settings":{"theme":"light"}}')).toThrow(
      /не содержит корректных таблиц/
    );
  });

  it('отклоняет массив вместо объекта базы', () => {
    expect(() => inspectDatabaseBackupText('[]')).toThrow(/должна быть JSON-объектом/);
    expect(() => inspectDatabaseBackupText('[{"version":"1.3.0"}]')).toThrow(
      /должна быть JSON-объектом/
    );
  });

  it('отклоняет пустой объект', () => {
    expect(() => inspectDatabaseBackupText('{}')).toThrow(/не содержит корректных таблиц/);
  });

  it('отклоняет вкладку без колонок и строк', () => {
    const broken = { version: '1.3.0', tabs: [{ id: 'tab_broken', name: 'Таблица' }] };
    expect(() => inspectDatabaseBackupText(JSON.stringify(broken))).toThrow(
      /отсутствует массив столбцов/
    );
  });

  it('принимает legacy-формат v1 (tabs без version) с предупреждением о миграции', () => {
    const legacy = {
      tabs: [
        {
          id: 'tab_legacy',
          name: 'Старая база',
          columns: [{ id: 'c1', name: 'ФИО', type: 'text' }],
          rows: [{ id: 'r1', c1: 'Петров И.И.' }]
        }
      ]
    };

    const preview = inspectDatabaseBackupText(JSON.stringify(legacy));

    expect(preview.sourceFormat).toBe('legacy-v1');
    expect(preview.incomingSummary.rowsCount).toBe(1);
    expect(preview.warnings.some((warning) => warning.includes('не указана версия'))).toBe(true);
  });
});
