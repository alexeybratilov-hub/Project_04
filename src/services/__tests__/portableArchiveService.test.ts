import { describe, expect, it, vi, afterEach } from 'vitest';
import { strFromU8, unzipSync, zipSync, strToU8 } from 'fflate';
import { INITIAL_DATABASE_STATE } from '../../data/initialDatabase';
import type { DatabaseState, GeneratedDocRecord } from '../../types/database';
import {
  attachPortableDocumentsToState,
  createPortableArchive,
  inspectPortableArchive,
  restorePortableArchiveDocuments
} from '../portableArchiveService';
import { documentStorageService } from '../documentStorageService';

function archiveState(): DatabaseState {
  const state = JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE)) as DatabaseState;
  state.llmConfig = { ...state.llmConfig, apiKey: 'sk-test-secret' };
  const base = {
    title: 'Тестовый приказ', fileName: 'test.docx', category: 'Приказы', format: 'docx' as const,
    createdAt: '2026-12-22T10:00:00.000Z', dateFormatted: '22.12.2026', relativePath: 'Приказы/test.docx',
    isArchived: false, sizeFormatted: '1 КБ'
  };
  const withBytes: GeneratedDocRecord = { ...base, id: 'doc_archive_1', dataBase64: btoa('DOCX-TEST-CONTENT') };
  const missing: GeneratedDocRecord = { ...base, id: 'doc_archive_missing', fileName: 'missing.docx', relativePath: 'Приказы/missing.docx' };
  const docs = [withBytes, missing];
  state.generatedDocs = docs;
  state.entities = state.entities.map((entity, index) => (index === 0 ? { ...entity, generatedDocs: docs } : entity));
  return state;
}

describe('portableArchiveService', () => {
  afterEach(() => vi.restoreAllMocks());

  it('собирает один ZIP: база, настройки, manifest, README и доступные документы; без API-ключа', async () => {
    const state = archiveState();
    const now = new Date(2026, 11, 22, 15, 30);
    const result = await createPortableArchive(state, now);
    expect(result.fileName).toBe('OT-Baza_Archive_2026-12-22_15-30.zip');
    expect(result.manifest.format).toBe('ot-baza-portable-archive');
    expect(result.manifest.includedDocuments).toHaveLength(1);
    expect(result.manifest.missingDocuments).toHaveLength(1);
    expect(result.manifest.includesLlmApiKey).toBe(false);
    const files = unzipSync(new Uint8Array(await result.blob.arrayBuffer()));
    expect(Object.keys(files)).toEqual(expect.arrayContaining(['manifest.json','ot_database.json','settings.json','README.txt']));
    const db = JSON.parse(strFromU8(files['ot_database.json']));
    expect(db.llmConfig.apiKey).toBe('');
    const settings = JSON.parse(strFromU8(files['settings.json']));
    expect(settings.llmConfig.apiKey).toBe('');
    expect(settings.settings).toBeTruthy();
    const archivePath = result.manifest.includedDocuments[0].archivePath;
    expect(archivePath).toContain('documents/');
    expect(strFromU8(files[archivePath])).toBe('DOCX-TEST-CONTENT');
    expect(strFromU8(files['README.txt'])).toContain('Как восстановить');
    expect(result.manifest.missingDocuments[0].relativePath).toContain('missing.docx');
  });

  it('разбирает ZIP обратно в предпросмотр базы и документы', async () => {
    const state = archiveState();
    const built = await createPortableArchive(state, new Date(2026, 11, 22, 15, 30));
    const inspection = inspectPortableArchive(await built.blob.arrayBuffer(), built.fileName);
    expect(inspection.manifest.counts.entities).toBe(1);
    expect(inspection.preview.normalizedState.entities.length).toBe(1);
    expect(inspection.documents).toHaveLength(1);
    expect(new TextDecoder().decode(inspection.documents[0].data)).toBe('DOCX-TEST-CONTENT');
    expect(inspection.documents[0].relativePath).toBe('Приказы/test.docx');
    expect(inspection.preview.fileName).toBe(built.fileName);
  });

  it('отклоняет битый ZIP, ZIP без manifest.json и неизвестный формат', () => {
    expect(() => inspectPortableArchive(new Uint8Array(strToU8('not a zip')).buffer as ArrayBuffer)).toThrow(/ZIP/);
    const noManifest = zipSync({ 'readme.txt': strToU8('x') }).buffer as ArrayBuffer;
    expect(() => inspectPortableArchive(noManifest)).toThrow(/manifest\.json/);
    const badManifest = zipSync({ 'manifest.json': strToU8('{"format":"other","version":1}') }).buffer as ArrayBuffer;
    expect(() => inspectPortableArchive(badManifest)).toThrow(/формат архива/);
  });

  it('не принимает документ с path traversal из manifest', async () => {
    const state = archiveState();
    const built = await createPortableArchive(state, new Date(2026, 11, 22, 15, 30));
    const files = unzipSync(new Uint8Array(await built.blob.arrayBuffer()));
    const manifest = JSON.parse(strFromU8(files['manifest.json']));
    manifest.includedDocuments = [{ ...manifest.includedDocuments[0], archivePath: '../evil.docx' }];
    files['manifest.json'] = strToU8(JSON.stringify(manifest));
    const evilZip = zipSync(files).buffer as ArrayBuffer;
    const inspection = inspectPortableArchive(evilZip);
    expect(inspection.documents).toHaveLength(0);
    expect(inspection.warnings.some((w) => /недопустимым путём/.test(w))).toBe(true);
  });

  it('в браузерном режиме документы не записываются на диск, но могут быть приложены как dataBase64', async () => {
    const state = archiveState();
    const built = await createPortableArchive(state, new Date(2026, 11, 22, 15, 30));
    const inspection = inspectPortableArchive(await built.blob.arrayBuffer(), built.fileName);
    const browserResult = await restorePortableArchiveDocuments(inspection.documents);
    expect(browserResult.mode).toBe('browser');
    expect(browserResult.saved).toBe(0);
    const stateless = JSON.parse(JSON.stringify(inspection.preview.normalizedState)) as DatabaseState;
    stateless.entities[0].generatedDocs = stateless.entities[0].generatedDocs.map((doc) => ({ ...doc, dataBase64: undefined }));
    stateless.generatedDocs = stateless.entities[0].generatedDocs;
    const attached = attachPortableDocumentsToState(stateless, inspection.documents);
    const record = attached.entities[0].generatedDocs.find((doc) => doc.relativePath === 'Приказы/test.docx')!;
    expect(record.dataBase64).toBe(btoa('DOCX-TEST-CONTENT'));
  });

  it('в режиме с диском документы из архива сохраняются через documentStorageService', async () => {
    const state = archiveState();
    const built = await createPortableArchive(state, new Date(2026, 11, 22, 15, 30));
    const inspection = inspectPortableArchive(await built.blob.arrayBuffer(), built.fileName);
    vi.spyOn(documentStorageService, 'hasDiskStorage').mockReturnValue(true);
    const saveSpy = vi.spyOn(documentStorageService, 'saveDocumentBlob').mockResolvedValue({ ok: true });
    const result = await restorePortableArchiveDocuments(inspection.documents);
    expect(result.mode).toBe('disk');
    expect(result.saved).toBe(1);
    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(saveSpy.mock.calls[0][0]).toBe('Приказы/test.docx');
  });
});
