import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  appendAuditLogEntries,
  applyDatabaseTransition,
  cloneLegalEntity,
  createAuditLogEntry,
  createIsolatedEmptyEntity,
  decryptDatabaseBackup,
  encryptDatabaseBackup,
  EncryptedBackupRequiredError,
  executeColumnsUpdateTransaction,
  formatAuditCellValue,
  getWebRevision,
  inspectDatabaseBackupText,
  MAX_AUDIT_LOG_ENTRIES,
  MIN_BACKUP_PASSPHRASE_LENGTH,
  normalizeDatabaseState,
  PRE_RESTORE_BACKUP_KEY,
  resetWebRevisionForTests,
  sanitizeDatabaseForExport,
  STORAGE_KEY,
  storageService,
  subscribeWebTabChanges,
  summarizeDatabaseState,
  WEB_REVISION_KEY
} from '../storageService';
import { localApiClient } from '../localApiClient';
import { INITIAL_DATABASE_STATE } from '../../data/initialDatabase';
import { DatabaseState, LegalEntityProfile } from '../../types/database';

const SAMPLE_PROFILE: LegalEntityProfile = {
  fullName: 'Общество с ограниченной ответственностью «Тест-Пром»',
  shortName: 'ООО «Тест-Пром»',
  inn: '7701999888',
  kpp: '770101001',
  ogrn: '1157746000111',
  okpo: '12345678',
  okved: '71.12',
  bankDetails: 'р/с 40702810000000000001',
  bankIn: 'ПАО Сбербанк',
  legalAddress: '101000, г. Москва, ул. Покровка, д. 1',
  email: 'info@testprom.ru',
  phone: '+7 (495) 111-22-33',
  directorFio: 'Смирнов А. В.'
};

describe('storageService', () => {
  it('migrates legacy v1 tabs state into multi-entity format without data loss and collects attachedDocs', () => {
    const legacyRaw = {
      version: '1.0.0',
      tabs: [
        {
          id: 'tab_custom',
          name: 'Тестовая вкладка',
          columns: [{ id: 'c1', name: 'ФИО', type: 'text' }],
          rows: [{ id: 'r1', c1: 'Петров И.И.' }],
          attachedDocs: [
            {
              id: 'doc_legacy_1',
              title: 'ГОСТ 12.0.004-2015',
              docType: 'gost',
              fileName: 'gost.pdf',
              fileSize: '120 КБ',
              uploadedAt: '2026-01-01T00:00:00Z'
            }
          ]
        }
      ],
      tags: [{ id: 't1', name: '{ФИО}', tabId: 'tab_custom', columnId: 'c1' }]
    };

    const normalized = normalizeDatabaseState(legacyRaw);
    expect(normalized.entities.length).toBe(1);
    expect(normalized.tabs.length).toBe(1);
    expect(normalized.tabs[0].rows[0].c1).toBe('Петров И.И.');
    expect(normalized.normativeDocs.some((d) => d.id === 'doc_legacy_1')).toBe(true);
    expect(normalized.tags).toHaveLength(1);
  });

  it('creates an isolated new legal entity with empty rows and separate IDs', () => {
    const ent = createIsolatedEmptyEntity(SAMPLE_PROFILE);
    expect(ent.profile.shortName).toBe('ООО «Тест-Пром»');
    expect(ent.tabs.length).toBeGreaterThanOrEqual(2);
    expect(ent.tabs.every((t) => t.rows.length === 0)).toBe(true);
    const staffTab = ent.tabs.find((t) => t.isMaster);
    expect(staffTab).toBeDefined();
    expect(staffTab?.moduleId).toBe('staffing');
    const empTab = ent.tabs.find((t) => !t.isMaster);
    expect(empTab?.moduleId).toBe('employees');
    expect(empTab?.columns.some((c) => c.type === 'relation' && c.relation?.masterTabId === staffTab?.id)).toBe(true);
  });

  it('clones an entity cleanly across structure_only, structure_and_masters, and full_copy modes without mutating source', () => {
    const source = INITIAL_DATABASE_STATE.entities[0];
    const clonedStruct = cloneLegalEntity(source, SAMPLE_PROFILE, 'structure_only');
    expect(clonedStruct.id).not.toBe(source.id);
    expect(clonedStruct.tabs.length).toBe(source.tabs.length);
    expect(clonedStruct.tabs.every((t) => t.rows.length === 0)).toBe(true);

    const clonedMasters = cloneLegalEntity(source, SAMPLE_PROFILE, 'structure_and_masters');
    const masterTabsInClone = clonedMasters.tabs.filter((t) => t.isMaster);
    const nonMasterTabsInClone = clonedMasters.tabs.filter((t) => !t.isMaster);
    expect(masterTabsInClone.some((t) => t.rows.length > 0)).toBe(true);
    expect(nonMasterTabsInClone.every((t) => t.rows.length === 0)).toBe(true);

    const clonedFull = cloneLegalEntity(source, SAMPLE_PROFILE, 'full_copy');
    expect(clonedFull.tabs[0].rows.length).toBe(source.tabs[0].rows.length);
    // Mutation isolation check
    clonedFull.tabs[0].rows[0].col_title = 'ИЗМЕНЕНО';
    expect(source.tabs[0].rows[0].col_title).not.toBe('ИЗМЕНЕНО');
  });

  describe('T-26: multi-step database backup inspection and safe restore with rollback', () => {
    const store = new Map<string, string>();
    const mockLocalStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear()
    };

    beforeEach(() => {
      store.clear();
      vi.stubGlobal('localStorage', mockLocalStorage);
    });

    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });

    it('rejects malformed JSON, incompatible major version, and broken tab structure', () => {
      expect(() => inspectDatabaseBackupText('{bad json')).toThrow(/корректным JSON/i);
      expect(() => inspectDatabaseBackupText('[]')).toThrow(/JSON-объектом/i);
      expect(() =>
        inspectDatabaseBackupText(
          JSON.stringify({ version: '2.0.0', entities: INITIAL_DATABASE_STATE.entities })
        )
      ).toThrow(/несовместима/i);
      expect(() =>
        inspectDatabaseBackupText(
          JSON.stringify({ version: '1.3.0', entities: [{ id: 'e1', tabs: [{ id: 't1', name: 'T', columns: 'broken', rows: [] }] }] })
        )
      ).toThrow(/массив столбцов/i);
    });

    it('summarizes valid backup and flags integrity issues without touching storage', () => {
      const brokenBackup = {
        version: '1.3.0',
        entities: [
          {
            ...INITIAL_DATABASE_STATE.entities[0],
            tabs: [
              {
                id: 't_child',
                name: 'Работники',
                columns: [
                  { id: 'fio', name: 'ФИО', type: 'text' },
                  {
                    id: 'pos',
                    name: 'Должность',
                    type: 'relation',
                    relation: { masterTabId: 'missing_master', masterColumnId: 'c1' }
                  }
                ],
                rows: [{ id: 'r1', fio: 'Иванов', pos: 'Сварщик' }],
                attachedDocs: []
              }
            ],
            tags: []
          }
        ]
      };

      const preview = inspectDatabaseBackupText(JSON.stringify(brokenBackup), 'backup.json');
      expect(preview.sourceFormat).toBe('multi-entity');
      expect(preview.incomingSummary.rowsCount).toBe(1);
      expect(preview.integritySummary.brokenRelationsCount).toBe(1);
      expect(preview.warnings.length).toBeGreaterThan(0);
      expect(store.size).toBe(0);
    });

    it('creates pre-restore backup and rolls back cleanly when save fails', async () => {
      const currentState: DatabaseState = JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE));
      const nextState: DatabaseState = {
        ...createIsolatedEmptyEntity(SAMPLE_PROFILE),
        version: '1.3.0',
        lastSaved: new Date().toISOString(),
        activeEntityId: 'entity_new',
        entities: [createIsolatedEmptyEntity(SAMPLE_PROFILE)],
        normativeDocs: [],
        tabs: [],
        tags: [],
        templates: [],
        generatedDocs: [],
        llmConfig: currentState.llmConfig,
        llmLogs: [],
        settings: currentState.settings
      } as DatabaseState;
      nextState.entities[0].id = 'entity_new';
      nextState.tabs = nextState.entities[0].tabs;

      store.set(STORAGE_KEY, JSON.stringify(currentState));

      const saveSpy = vi.spyOn(storageService, 'saveDatabaseAsync').mockResolvedValueOnce({
        ok: false,
        errorCode: 'QUOTA_EXCEEDED',
        message: 'Искусственный сбой записи'
      });

      const failedRes = await storageService.restoreDatabaseSafely(currentState, nextState);
      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(failedRes.ok).toBe(false);
      expect(failedRes.rolledBack).toBe(true);
      expect(summarizeDatabaseState(failedRes.state).rowsCount).toBe(
        summarizeDatabaseState(currentState).rowsCount
      );
      // Pre-restore backup was saved and main STORAGE_KEY rolled back to currentState
      expect(store.has(PRE_RESTORE_BACKUP_KEY)).toBe(true);
      const storedAfterRollback = JSON.parse(store.get(STORAGE_KEY)!);
      expect(summarizeDatabaseState(storedAfterRollback).rowsCount).toBe(
        summarizeDatabaseState(currentState).rowsCount
      );

      // Native-mode failure on pre-restore disk backup aborts before saveDatabase
      vi.spyOn(localApiClient, 'isNative').mockReturnValue(true);
      const diskBackupSpy = vi
        .spyOn(localApiClient, 'createDiskBackup')
        .mockResolvedValueOnce({ ok: false, message: 'Нет места на USB' });
      const nativeSaveSpy = vi.spyOn(localApiClient, 'saveDatabase');

      const abortedNative = await storageService.restoreDatabaseSafely(currentState, nextState);
      expect(diskBackupSpy).toHaveBeenCalledTimes(1);
      expect(nativeSaveSpy).not.toHaveBeenCalled();
      expect(abortedNative.ok).toBe(false);
      expect(abortedNative.rolledBack).toBe(true);
      expect(abortedNative.error).toContain('Нет места на USB');

      // Native-mode successful restore creates disk backup first and returns its name
      diskBackupSpy.mockResolvedValueOnce({ ok: true, fileName: 'ot_backup_pre.json' });
      vi.spyOn(storageService, 'saveDatabaseAsync').mockResolvedValueOnce({ ok: true, revision: 12 });
      const okNative = await storageService.restoreDatabaseSafely(currentState, nextState);
      expect(okNative.ok).toBe(true);
      expect(okNative.rolledBack).toBe(false);
      expect(okNative.backupFileName).toBe('ot_backup_pre.json');
      expect(summarizeDatabaseState(okNative.state).entityNames).toContain('ООО «Тест-Пром»');
    });
  });

  describe('T-27: pure state transitions, entity-switch no-churn, and FIFO save serialization', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('applyDatabaseTransition preserves timestamps on entity switch (touchTimestamp: false) and syncs active entity on edits', () => {
      const ent1 = createIsolatedEmptyEntity(SAMPLE_PROFILE);
      ent1.id = 'ent_1';
      ent1.updatedAt = '2026-01-01T00:00:00.000Z';
      const ent2 = createIsolatedEmptyEntity({ ...SAMPLE_PROFILE, shortName: 'ООО «Вторая»' });
      ent2.id = 'ent_2';
      ent2.updatedAt = '2026-01-02T00:00:00.000Z';

      const base: DatabaseState = {
        ...JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE)),
        lastSaved: '2026-01-03T10:00:00.000Z',
        activeEntityId: ent1.id,
        entities: [ent1, ent2],
        tabs: ent1.tabs,
        tags: ent1.tags,
        templates: ent1.templates,
        generatedDocs: ent1.generatedDocs,
        llmLogs: ent1.llmLogs
      };

      // No-op returns exact reference
      expect(applyDatabaseTransition(base, (prev) => prev)).toBe(base);

      // Entity switch with touchTimestamp: false keeps timestamps untouched
      const switched = applyDatabaseTransition(
        base,
        (prev) => ({
          ...prev,
          activeEntityId: ent2.id,
          tabs: ent2.tabs,
          tags: ent2.tags,
          templates: ent2.templates,
          generatedDocs: ent2.generatedDocs || [],
          llmLogs: ent2.llmLogs || []
        }),
        { touchTimestamp: false }
      );

      expect(switched.activeEntityId).toBe('ent_2');
      expect(switched.lastSaved).toBe('2026-01-03T10:00:00.000Z');
      expect(switched.entities[0].updatedAt).toBe('2026-01-01T00:00:00.000Z');
      expect(switched.entities[1].updatedAt).toBe('2026-01-02T00:00:00.000Z');

      // Real data edit syncs active entity and bumps timestamps
      const edited = applyDatabaseTransition(switched, (prev) => ({
        ...prev,
        tags: [{ id: 't_new', name: '{Тег}', tabId: ent2.tabs[0].id, columnId: ent2.tabs[0].columns[0].id }]
      }));

      expect(edited.lastSaved).not.toBe('2026-01-03T10:00:00.000Z');
      expect(edited.entities[1].tags).toHaveLength(1);
      expect(edited.entities[1].updatedAt).toBe(edited.lastSaved);
      expect(edited.entities[0].tags).toHaveLength(0);
    });

    it('serializes concurrent saveDatabaseAsync calls in strict FIFO order without overlapping writes', async () => {
      vi.spyOn(localApiClient, 'isNative').mockReturnValue(true);

      const events: string[] = [];
      let releaseFirst!: () => void;
      const firstGate = new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });

      vi.spyOn(localApiClient, 'saveDatabase').mockImplementation(async (state) => {
        const tagCount = state.tags.length;
        events.push(`start:${tagCount}`);
        if (tagCount === 1) {
          await firstGate;
        }
        events.push(`end:${tagCount}`);
        return { ok: true, revision: tagCount };
      });

      const state1: DatabaseState = {
        ...JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE)),
        tags: [{ id: 't1', name: '{Один}', tabId: 't', columnId: 'c' }]
      };
      const state2: DatabaseState = {
        ...JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE)),
        tags: [
          { id: 't1', name: '{Один}', tabId: 't', columnId: 'c' },
          { id: 't2', name: '{Два}', tabId: 't', columnId: 'c' }
        ]
      };

      const p1 = storageService.saveDatabaseAsync(state1);
      const p2 = storageService.saveDatabaseAsync(state2);

      // Wait a microtask tick to ensure p1 started and p2 is queued (not overlapped!)
      await Promise.resolve();
      await Promise.resolve();
      expect(events).toEqual(['start:1']);

      releaseFirst();
      const [res1, res2] = await Promise.all([p1, p2]);

      expect(res1.ok).toBe(true);
      expect(res2.ok).toBe(true);
      expect(events).toEqual(['start:1', 'end:1', 'start:2', 'end:2']);
    });
  });

  describe('T-28: export secret sanitization', () => {
    it('strips LLM API key from database export by default without mutating live state, and preserves when explicitly opted in', () => {
      const stateWithSecret: DatabaseState = {
        ...JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE)),
        llmConfig: {
          ...INITIAL_DATABASE_STATE.llmConfig,
          providerId: 'openai',
          model: 'gpt-4o-mini',
          apiKey: 'sk-live-secret-987654'
        }
      };

      const defaultExport = sanitizeDatabaseForExport(stateWithSecret);
      expect(defaultExport.llmConfig.apiKey).toBe('');
      expect(defaultExport.llmConfig.providerId).toBe('openai');
      expect(defaultExport.llmConfig.model).toBe('gpt-4o-mini');
      // Live state must remain intact
      expect(stateWithSecret.llmConfig.apiKey).toBe('sk-live-secret-987654');

      const explicitExport = sanitizeDatabaseForExport(stateWithSecret, { includeLlmApiKey: true });
      expect(explicitExport.llmConfig.apiKey).toBe('sk-live-secret-987654');
    });

    it('strips LLM API key on saveDatabaseAsync, saveDatabase, and normalizeDatabaseState without mutating live RAM state', async () => {
      const store = new Map<string, string>();
      vi.stubGlobal('localStorage', {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k)
      });
      vi.spyOn(localApiClient, 'isNative').mockReturnValue(false);

      const liveState: DatabaseState = {
        ...JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE)),
        llmConfig: {
          ...INITIAL_DATABASE_STATE.llmConfig,
          providerId: 'openai',
          apiKey: 'sk-session-only-key'
        }
      };

      const asyncRes = await storageService.saveDatabaseAsync(liveState);
      expect(asyncRes.ok).toBe(true);
      const savedAsync = JSON.parse(store.get(STORAGE_KEY)!);
      expect(savedAsync.llmConfig.apiKey).toBe('');
      expect(liveState.llmConfig.apiKey).toBe('sk-session-only-key');

      store.clear();
      const syncRes = storageService.saveDatabase(liveState);
      expect(syncRes.ok).toBe(true);
      const savedSync = JSON.parse(store.get(STORAGE_KEY)!);
      expect(savedSync.llmConfig.apiKey).toBe('');

      const legacyNormalized = normalizeDatabaseState(liveState);
      expect(legacyNormalized.llmConfig.apiKey).toBe('');

      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });
  });

  describe('T-30: AppSettings tabBarMode normalization', () => {
    it('defaults missing tabBarMode to single-row and preserves explicit auto mode', () => {
      const legacy = JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE));
      delete legacy.settings.tabBarMode;

      const normalizedDefault = normalizeDatabaseState(legacy);
      expect(normalizedDefault.settings.tabBarMode).toBe('single');

      const withAuto = {
        ...legacy,
        settings: { ...legacy.settings, tabBarMode: 'auto' as const }
      };
      const normalizedAuto = normalizeDatabaseState(withAuto);
      expect(normalizedAuto.settings.tabBarMode).toBe('auto');
    });
  });

  describe('T-31: AppSettings rowDensity and pageSize normalization', () => {
    it('defaults missing or invalid rowDensity/pageSize and preserves valid values', () => {
      const legacy = JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE));
      delete legacy.settings.rowDensity;
      delete legacy.settings.pageSize;

      const normalizedDefault = normalizeDatabaseState(legacy);
      expect(normalizedDefault.settings.rowDensity).toBe('compact');
      expect(normalizedDefault.settings.pageSize).toBe(100);

      for (const pageSize of [50, 100, 250, 500]) {
        const normalizedValid = normalizeDatabaseState({
          ...legacy,
          settings: { ...legacy.settings, rowDensity: 'normal', pageSize }
        });
        expect(normalizedValid.settings.rowDensity).toBe('normal');
        expect(normalizedValid.settings.pageSize).toBe(pageSize);
      }

      const normalizedInvalid = normalizeDatabaseState({
        ...legacy,
        settings: { ...legacy.settings, rowDensity: 'huge', pageSize: 999 }
      });
      expect(normalizedInvalid.settings.rowDensity).toBe('compact');
      expect(normalizedInvalid.settings.pageSize).toBe(100);
    });
  });

  describe('T-35: pre-reset backup safety in web and native modes', () => {
    const store = new Map<string, string>();
    const mockLocalStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear()
    };

    beforeEach(() => {
      store.clear();
      vi.stubGlobal('localStorage', mockLocalStorage);
    });

    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });

    it('snapshots existing browser database into PRE_RESTORE_BACKUP_KEY before resetting', async () => {
      vi.spyOn(localApiClient, 'isNative').mockReturnValue(false);
      const customState: DatabaseState = {
        ...JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE)),
        tags: [{ id: 'custom_tag', name: '{МойТег}', tabId: 't1', columnId: 'c1' }]
      };
      store.set(STORAGE_KEY, JSON.stringify(customState));

      const res = await storageService.resetDatabaseAsync(customState);
      expect(res.saveResult.ok).toBe(true);
      expect(store.has(STORAGE_KEY)).toBe(false);
      expect(store.has(PRE_RESTORE_BACKUP_KEY)).toBe(true);
      const savedSnapshot = JSON.parse(store.get(PRE_RESTORE_BACKUP_KEY)!);
      expect(savedSnapshot.tags).toHaveLength(1);
      expect(savedSnapshot.tags[0].id).toBe('custom_tag');
    });

    it('creates native disk backup before reset and aborts reset without saving if backup fails', async () => {
      vi.spyOn(localApiClient, 'isNative').mockReturnValue(true);
      const customState: DatabaseState = {
        ...JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE)),
        tags: [{ id: 'native_tag', name: '{НативТег}', tabId: 't1', columnId: 'c1' }]
      };

      const backupSpy = vi
        .spyOn(localApiClient, 'createDiskBackup')
        .mockResolvedValueOnce({ ok: false, message: 'Диск защищён от записи' });
      const saveSpy = vi.spyOn(localApiClient, 'saveDatabase');

      const aborted = await storageService.resetDatabaseAsync(customState);
      expect(backupSpy).toHaveBeenCalledTimes(1);
      expect(saveSpy).not.toHaveBeenCalled();
      expect(aborted.saveResult.ok).toBe(false);
      expect(aborted.saveResult.message).toContain('Диск защищён от записи');
      expect(aborted.state.tags[0].id).toBe('native_tag');

      backupSpy.mockResolvedValueOnce({ ok: true, fileName: 'ot_backup_pre_reset.json' });
      saveSpy.mockResolvedValueOnce({ ok: true, revision: 99 });

      const succeeded = await storageService.resetDatabaseAsync(customState);
      expect(succeeded.saveResult.ok).toBe(true);
      expect(succeeded.backupFileName).toBe('ot_backup_pre_reset.json');
      expect(saveSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('T-45: deadline_control backward compatibility and backup normalization', () => {
    it('loads legacy databases without deadline_control or deadlineSettings identically without mutating existing tabs/rows', () => {
      const legacySnapshot = JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE));
      delete legacySnapshot.settings.deadlineSettings;

      const normalized = normalizeDatabaseState(legacySnapshot);
      // Нормализация добавляет пустые реестры обязательств, событий и журнала аудита — остальная структура не меняется
      expect(
        normalized.entities.map(
          ({ employeeObligations: _obligations, employeeEvents: _events, auditLog: _auditLog, ...rest }) => rest
        )
      ).toEqual(legacySnapshot.entities);
      expect(normalized.auditLog).toEqual([]);
      expect(normalized.tabs).toEqual(legacySnapshot.tabs);
      expect(normalized.settings.deadlineSettings).toEqual({
        holidays: [],
        snoozedNotificationKeys: {},
        notificationsEnabled: true
      });

      const backupPreview = inspectDatabaseBackupText(JSON.stringify(legacySnapshot), 'legacy_v130.json');
      expect(backupPreview.incomingSummary.rowsCount).toBe(
        summarizeDatabaseState(INITIAL_DATABASE_STATE).rowsCount
      );
      expect(backupPreview.warnings).toHaveLength(0);
    });

    it('normalizes deadline_control columns, cell values, holidays, and snooze entries in backups safely', () => {
      const futureDate = '2099-01-15';
      const pastDate = '2020-01-01';
      const backupWithDeadlines = {
        version: '1.3.0',
        entities: [
          {
            ...INITIAL_DATABASE_STATE.entities[0],
            tabs: [
              {
                id: 'tab_dl',
                name: 'Сроки ОТ',
                columns: [
                  { id: 'fio', name: 'ФИО', type: 'text' },
                  {
                    id: 'dl_col',
                    name: 'Медосмотр',
                    type: 'deadline_control',
                    deadlineConfig: { periodicityValue: 6, periodicityUnit: 'months' }
                  }
                ],
                rows: [
                  { id: 'r1', fio: 'Иванов', dl_col: '10.05.2026' },
                  {
                    id: 'r2',
                    fio: 'Петров',
                    dl_col: {
                      actualDate: '2026-04-01',
                      manualNextDate: '2026-10-15',
                      note: '  Уточнить  ',
                      completed: true
                    }
                  },
                  { id: 'r3', fio: 'Сидоров', dl_col: 'освобождён' }
                ],
                attachedDocs: []
              }
            ],
            tags: []
          }
        ],
        settings: {
          theme: 'light',
          deadlineSettings: {
            holidays: ['09.05.2026', '2026-05-01', '2026-05-01', 'invalid-date'],
            snoozedNotificationKeys: {
              old_key: pastDate,
              active_key: futureDate
            },
            notificationsEnabled: true
          }
        }
      };

      const preview = inspectDatabaseBackupText(
        JSON.stringify(backupWithDeadlines),
        'with_deadlines.json'
      );
      expect(preview.warnings).toHaveLength(0);
      expect(preview.incomingSummary.rowsCount).toBe(3);

      const dlTab = preview.normalizedState.tabs[0];
      expect(dlTab.columns[1].deadlineConfig).toEqual({
        periodicityValue: 6,
        periodicityUnit: 'months',
        warningValue: 14,
        warningDayType: 'calendar'
      });
      expect(dlTab.rows[0].dl_col).toEqual({ actualDate: '2026-05-10' });
      expect(dlTab.rows[1].dl_col).toEqual({
        actualDate: '2026-04-01',
        manualNextDate: '2026-10-15',
        note: 'Уточнить'
      });
      expect('completed' in dlTab.rows[1].dl_col).toBe(false);
      expect(dlTab.rows[2].dl_col).toEqual({ _rawOriginal: 'освобождён' });

      expect(preview.normalizedState.settings.deadlineSettings).toEqual({
        holidays: ['2026-05-01', '2026-05-09'],
        snoozedNotificationKeys: { active_key: futureDate },
        notificationsEnabled: true
      });
    });

    it('creates pre-conversion backup in web-preview and aborts safely when native disk backup fails', async () => {
      const store = new Map<string, string>();
      vi.stubGlobal('localStorage', {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k)
      });

      const isNativeSpy = vi.spyOn(localApiClient, 'isNative').mockReturnValue(false);
      const webRes = await storageService.createPreConversionBackup(INITIAL_DATABASE_STATE);
      expect(webRes.ok).toBe(true);
      expect(store.get(PRE_RESTORE_BACKUP_KEY)).toBeTruthy();

      isNativeSpy.mockReturnValue(true);
      const diskBackupSpy = vi
        .spyOn(localApiClient, 'createDiskBackup')
        .mockResolvedValue({ ok: false, message: 'USB отключён' });
      const failRes = await storageService.createPreConversionBackup(INITIAL_DATABASE_STATE);
      expect(failRes.ok).toBe(false);
      expect(failRes.message).toContain('USB');

      diskBackupSpy.mockResolvedValue({ ok: true, fileName: 'ot_db_prev.json' });
      const okNativeRes = await storageService.createPreConversionBackup(INITIAL_DATABASE_STATE);
      expect(okNativeRes).toEqual({ ok: true, backupFileName: 'ot_db_prev.json' });

      isNativeSpy.mockRestore();
      diskBackupSpy.mockRestore();
      vi.unstubAllGlobals();
    });

    it('fails pre-conversion backup when localStorage.setItem throws and blocks DB save on any backup error', async () => {
      vi.spyOn(localApiClient, 'isNative').mockReturnValue(false);
      vi.stubGlobal('localStorage', {
        getItem: () => null,
        setItem: () => {
          const err = new Error('QuotaExceededError');
          err.name = 'QuotaExceededError';
          throw err;
        },
        removeItem: () => undefined
      });

      const webFail = await storageService.createPreConversionBackup(INITIAL_DATABASE_STATE);
      expect(webFail.ok).toBe(false);
      expect(webFail.message).toMatch(/QuotaExceeded|резервную копию/i);

      const nextState: DatabaseState = {
        ...JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE)),
        tags: [{ id: 't_new', name: '{Новый}', tabId: 'tab_positions', columnId: 'col_title' }]
      };
      const persistSpy = vi.fn().mockResolvedValue({ ok: true });

      const abortedByWebBackup = await executeColumnsUpdateTransaction({
        currentState: INITIAL_DATABASE_STATE,
        nextState,
        hasNonEmptyRowConversions: true,
        persistNextState: persistSpy
      });
      expect(abortedByWebBackup.ok).toBe(false);
      expect(abortedByWebBackup.committedState).toBeUndefined();
      expect(persistSpy).not.toHaveBeenCalled();

      // Native backup failure also aborts persistNextState
      vi.spyOn(localApiClient, 'isNative').mockReturnValue(true);
      vi.spyOn(localApiClient, 'createDiskBackup').mockResolvedValueOnce({
        ok: false,
        message: 'Диск переполнен'
      });
      const abortedByNativeBackup = await executeColumnsUpdateTransaction({
        currentState: INITIAL_DATABASE_STATE,
        nextState,
        hasNonEmptyRowConversions: true,
        persistNextState: persistSpy
      });
      expect(abortedByNativeBackup.ok).toBe(false);
      expect(abortedByNativeBackup.error).toContain('Диск переполнен');
      expect(persistSpy).not.toHaveBeenCalled();

      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });

    it('waits for confirmed async save before returning ok, rolls back/rejects on write error, and supports retry', async () => {
      const currentState: DatabaseState = JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE));
      const nextState: DatabaseState = {
        ...JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE)),
        tags: [{ id: 't_retry', name: '{Повтор}', tabId: 'tab_positions', columnId: 'col_title' }]
      };

      const callOrder: string[] = [];
      let resolveSave!: (res: { ok: boolean; message?: string }) => void;
      const persistDeferred = vi.fn(
        () =>
          new Promise<{ ok: boolean; message?: string }>((resolve) => {
            callOrder.push('persist_start');
            resolveSave = resolve;
          })
      );
      const backupMock = vi.fn(async () => {
        callOrder.push('backup_done');
        return { ok: true, backupFileName: 'ot_backup_1.json' };
      });

      let settled = false;
      const txPromise = executeColumnsUpdateTransaction({
        currentState,
        nextState,
        hasNonEmptyRowConversions: true,
        createBackup: backupMock,
        persistNextState: persistDeferred
      }).then((res) => {
        settled = true;
        return res;
      });

      // Let backup microtask finish and persist start; transaction MUST NOT settle yet
      await Promise.resolve();
      await Promise.resolve();
      expect(callOrder).toEqual(['backup_done', 'persist_start']);
      expect(settled).toBe(false);

      // Simulate disk write failure
      resolveSave({ ok: false, message: 'USB-накопитель отключён при записи' });
      const failedTx = await txPromise;
      expect(failedTx.ok).toBe(false);
      expect(failedTx.committedState).toBeUndefined();
      expect(failedTx.error).toContain('USB-накопитель отключён');

      // Retry after reconnecting drive -> backup then persist succeeds and commits nextState
      const persistRetry = vi.fn(async () => ({ ok: true, revision: 42 }));
      const retryTx = await executeColumnsUpdateTransaction({
        currentState,
        nextState,
        hasNonEmptyRowConversions: true,
        createBackup: backupMock,
        persistNextState: persistRetry
      });
      expect(retryTx.ok).toBe(true);
      expect(retryTx.committedState).toBe(nextState);
      expect(retryTx.backupFileName).toBe('ot_backup_1.json');
    });
  });

  describe('B2B hardening: AES-256-GCM encrypted backups, prototype guard & audit log', () => {
    it('encrypts and decrypts database backups with PBKDF2-SHA256 + AES-256-GCM and rejects wrong passphrase', async () => {
      const envelope = await encryptDatabaseBackup(INITIAL_DATABASE_STATE, 'SecretPass_2026!');
      expect(envelope.format).toBe('ot-baza-encrypted-backup');
      expect(envelope.cipher).toBe('AES-256-GCM');
      expect(envelope.kdf).toBe('PBKDF2-SHA256');
      expect(envelope.iterations).toBeGreaterThanOrEqual(210_000);
      expect(JSON.stringify(envelope)).not.toContain('SecretPass_2026!');

      // inspectDatabaseBackupText signals EncryptedBackupRequiredError on encrypted envelopes
      let caught: unknown;
      try {
        inspectDatabaseBackupText(JSON.stringify(envelope), 'backup.enc.json');
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(EncryptedBackupRequiredError);

      // Wrong passphrase must reject cleanly
      await expect(decryptDatabaseBackup(envelope, 'WrongPass')).rejects.toThrow(/Неверный пароль/i);

      // Correct passphrase decrypts and passes inspectDatabaseBackupText
      const preview = await storageService.decryptAndInspectDatabaseBackupText(
        JSON.stringify(envelope),
        'SecretPass_2026!',
        'backup.enc.json'
      );
      expect(preview.incomingSummary.entitiesCount).toBe(INITIAL_DATABASE_STATE.entities.length);
      expect(preview.normalizedState.tabs.length).toBe(INITIAL_DATABASE_STATE.tabs.length);
    });

    it('rejects backup JSON containing prototype-pollution keys (__proto__/constructor)', () => {
      const maliciousJson = '{"version":"1.3.0","__proto__":{"polluted":true},"entities":[]}';
      expect(() => inspectDatabaseBackupText(maliciousJson)).toThrow(/недопустимый ключ/i);
    });

    it('creates, formats, appends, caps at 1000, and preserves auditLog across transitions & normalization', () => {
      expect(formatAuditCellValue(undefined)).toBe('—');
      expect(formatAuditCellValue(true)).toBe('Да');
      expect(formatAuditCellValue({ actualDate: '2026-02-01', note: 'ОК' })).toContain('2026-02-01');

      const entry = createAuditLogEntry({
        action: 'update',
        tabId: 'tab_employees',
        tabName: 'Список работников',
        rowId: 'r1',
        rowIdentifier: 'Иванов И.И.',
        summary: 'Обновлена строка',
        changes: [{ field: 'Должность', oldValue: 'Слесарь', newValue: 'Мастер' }]
      });
      const many = Array.from({ length: MAX_AUDIT_LOG_ENTRIES + 50 }, (_, idx) =>
        createAuditLogEntry({ action: 'create', summary: `Запись ${idx}` })
      );
      const capped = appendAuditLogEntries([entry], many);
      expect(capped).toHaveLength(MAX_AUDIT_LOG_ENTRIES);

      const updated = applyDatabaseTransition(INITIAL_DATABASE_STATE, (prev) => ({
        ...prev,
        auditLog: appendAuditLogEntries(prev.auditLog, [entry])
      }));
      expect(updated.auditLog?.[0].summary).toBe('Обновлена строка');
      expect(updated.entities[0].auditLog?.[0].summary).toBe('Обновлена строка');

      const renormalized = normalizeDatabaseState(JSON.parse(JSON.stringify(updated)));
      expect(renormalized.auditLog).toHaveLength(1);
      expect(renormalized.auditLog?.[0].changes?.[0].newValue).toBe('Мастер');
    });

    it('enforces MIN_BACKUP_PASSPHRASE_LENGTH (6) on encrypt while keeping legacy decrypt compatible', async () => {
      expect(MIN_BACKUP_PASSPHRASE_LENGTH).toBe(6);
      await expect(encryptDatabaseBackup(INITIAL_DATABASE_STATE, '12345')).rejects.toThrow(/минимум 6/i);

      // Verify decryptDatabaseBackup accepts any non-empty passphrase (no forced length block on legacy files)
      await expect(
        decryptDatabaseBackup(
          {
            format: 'ot-baza-encrypted-backup',
            version: 1,
            kdf: 'PBKDF2-SHA256',
            iterations: 210_000,
            cipher: 'AES-256-GCM',
            saltB64: 'AAAAAAAAAAAAAAAAAAAAAA==',
            ivB64: 'AAAAAAAAAAAAAAAA',
            ciphertextB64: 'AAAA',
            createdAt: new Date().toISOString()
          },
          '1234'
        )
      ).rejects.toThrow(/Неверный пароль/i);
    });

    it('detects web-preview cross-tab revision conflicts, supports expectedRevision overwrite, and notifies subscribers', async () => {
      const store = new Map<string, string>();
      vi.stubGlobal('localStorage', {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, String(v)),
        removeItem: (k: string) => store.delete(k)
      });
      vi.spyOn(localApiClient, 'isNative').mockReturnValue(false);
      vi.spyOn(localApiClient, 'isNativeSessionLost').mockReturnValue(false);
      resetWebRevisionForTests();

      const listeners = new Map<string, Set<(e: any) => void>>();
      vi.stubGlobal('window', {
        addEventListener: (ev: string, fn: (e: any) => void) => {
          if (!listeners.has(ev)) listeners.set(ev, new Set());
          listeners.get(ev)!.add(fn);
        },
        removeEventListener: (ev: string, fn: (e: any) => void) => {
          listeners.get(ev)?.delete(fn);
        }
      });

      const base = JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE)) as DatabaseState;
      const save1 = await storageService.saveDatabaseAsync(base);
      expect(save1.ok).toBe(true);
      expect(save1.revision).toBe(1);
      expect(getWebRevision()).toBe(1);

      const events: Array<{ revision: number; source: string }> = [];
      const unsubscribe = subscribeWebTabChanges((ev) => events.push(ev));

      // Simulate another browser tab writing revision 2
      store.set(WEB_REVISION_KEY, '2');
      for (const fn of listeners.get('storage') ?? []) {
        fn({ key: WEB_REVISION_KEY });
      }
      expect(events).toEqual([{ revision: 2, source: 'storage' }]);

      // Saving from this stale tab (known rev 1 vs stored rev 2) must return conflict
      const conflictRes = await storageService.saveDatabaseAsync(base);
      expect(conflictRes.ok).toBe(false);
      expect(conflictRes.isConflict).toBe(true);
      expect(conflictRes.errorKind).toBe('conflict');
      expect(conflictRes.errorCode).toBe('WEB_TAB_CONFLICT');
      expect(conflictRes.serverRevision).toBe(2);

      // Force overwrite passing expectedRevision: 2 succeeds and bumps to 3
      const overwriteRes = await storageService.saveDatabaseAsync(base, { expectedRevision: 2 });
      expect(overwriteRes.ok).toBe(true);
      expect(overwriteRes.revision).toBe(3);
      expect(getWebRevision()).toBe(3);

      // Reloading via loadDatabase syncs knownWebRevision to stored revision (e.g. 5 from another tab)
      store.set(WEB_REVISION_KEY, '5');
      storageService.loadDatabase();
      expect(getWebRevision()).toBe(5);

      unsubscribe();
      resetWebRevisionForTests();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });
  });
});
