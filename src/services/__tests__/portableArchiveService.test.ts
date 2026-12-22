import { describe, expect, it, vi, afterEach } from 'vitest';
import { strFromU8, unzipSync, zipSync, strToU8 } from 'fflate';
import { INITIAL_DATABASE_STATE } from '../../data/initialDatabase';
import type { DatabaseState, GeneratedDocRecord } from '../../types/database';
import {
  attachPortableDocumentsToState,
  createPortableArchive,
  inspectPortableArchive,
  PORTABLE_ARCHIVE_FOLDER_NAME,
  restorePortableArchiveDocuments
} from '../portableArchiveService';
import { documentStorageService } from '../documentStorageService';

const FOLDER = PORTABLE_ARCHIVE_FOLDER_NAME + '/';
const CLIENT_BYTES = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 1, 2, 3]);
const INSTALLER_BYTES = new Uint8Array([0x4d, 0x5a, 0x91, 0x00]);
const BUILD_OPTIONS = {
  client: { fileName: 'ОТ-База.exe', bytes: CLIENT_BYTES },
  webView2Installer: INSTALLER_BYTES
};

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

  it('собирает самодостаточную папку v2: EXE, WebView2, база, настройки, manifest, README и документы', async () => {
    const state = archiveState();
    const now = new Date(2026, 11, 22, 15, 30);
    const result = await createPortableArchive(state, now, BUILD_OPTIONS);
    expect(result.fileName).toBe('OT-Baza_Archive_2026-12-22_15-30.zip');
    expect(result.manifest.format).toBe('ot-baza-portable-archive');
    expect(result.manifest.version).toBe(2);
    expect(result.manifest.folderName).toBe(PORTABLE_ARCHIVE_FOLDER_NAME);
    expect(result.manifest.clientIncluded).toBe(true);
    expect(result.manifest.clientFileName).toBe('ОТ-База.exe');
    expect(result.manifest.clientSizeBytes).toBe(CLIENT_BYTES.byteLength);
    expect(result.manifest.webView2InstallerIncluded).toBe(true);
    expect(result.manifest.includedDocuments).toHaveLength(1);
    expect(result.manifest.missingDocuments).toHaveLength(1);
    expect(result.manifest.includesLlmApiKey).toBe(false);
    const files = unzipSync(new Uint8Array(await result.blob.arrayBuffer()));
    const keys = Object.keys(files);
    expect(keys).toEqual(expect.arrayContaining([
      FOLDER + 'ОТ-База.exe',
      FOLDER + 'WebView2-Runtime/MicrosoftEdgeWebView2Setup.exe',
      FOLDER + 'manifest.json',
      FOLDER + 'data/ot_database.json',
      FOLDER + 'settings.json',
      FOLDER + 'README.txt',
      FOLDER + 'documents/Приказы/test.docx'
    ]));
    expect(keys.every((k) => k.startsWith(FOLDER))).toBe(true);
    const db = JSON.parse(strFromU8(files[FOLDER + 'data/ot_database.json']));
    expect(db.llmConfig.apiKey).toBe('');
    const settings = JSON.parse(strFromU8(files[FOLDER + 'settings.json']));
    expect(settings.llmConfig.apiKey).toBe('');
    expect(settings.settings).toBeTruthy();
    expect(Array.from(files[FOLDER + 'ОТ-База.exe'])).toEqual(Array.from(CLIENT_BYTES));
    expect(Array.from(files[FOLDER + 'WebView2-Runtime/MicrosoftEdgeWebView2Setup.exe'])).toEqual(Array.from(INSTALLER_BYTES));
    const archivePath = result.manifest.includedDocuments[0].archivePath;
    expect(archivePath).toBe(FOLDER + 'documents/Приказы/test.docx');
    expect(strFromU8(files[archivePath])).toBe('DOCX-TEST-CONTENT');
    expect(strFromU8(files[FOLDER + 'README.txt'])).toContain('Как начать работу');
    expect(strFromU8(files[FOLDER + 'README.txt'])).toContain('импорт не нужен');
    expect(result.manifest.missingDocuments[0].relativePath).toContain('missing.docx');
  });

  it('без доступного клиента собирает архив базы и явно предупреждает, что он не самодостаточен', async () => {
    const state = archiveState();
    const result = await createPortableArchive(state, new Date(2026, 11, 22, 15, 30), {
      client: null,
      webView2Installer: null
    });
    expect(result.manifest.clientIncluded).toBe(false);
    expect(result.manifest.clientFileName).toBeNull();
    expect(result.manifest.webView2InstallerIncluded).toBe(false);
    expect(result.manifest.warnings?.some((w) => /EXE не включён|Клиентский EXE не включён/.test(w))).toBe(true);
    const files = unzipSync(new Uint8Array(await result.blob.arrayBuffer()));
    expect(Object.keys(files).some((k) => k.endsWith('.exe'))).toBe(false);
    const inspection = inspectPortableArchive(await result.blob.arrayBuffer(), result.fileName);
    expect(inspection.warnings.some((w) => /нет клиентского EXE/i.test(w))).toBe(true);
    expect(inspection.documents).toHaveLength(1);
  });

  it('разбирает ZIP обратно в предпросмотр базы и документы (v2, manifest внутри папки)', async () => {
    const state = archiveState();
    const built = await createPortableArchive(state, new Date(2026, 11, 22, 15, 30), BUILD_OPTIONS);
    const inspection = inspectPortableArchive(await built.blob.arrayBuffer(), built.fileName);
    expect(inspection.manifest.counts.entities).toBe(1);
    expect(inspection.manifest.folderName).toBe(PORTABLE_ARCHIVE_FOLDER_NAME);
    expect(inspection.preview.normalizedState.entities.length).toBe(1);
    expect(inspection.documents).toHaveLength(1);
    expect(new TextDecoder().decode(inspection.documents[0].data)).toBe('DOCX-TEST-CONTENT');
    expect(inspection.documents[0].relativePath).toBe('Приказы/test.docx');
    expect(inspection.preview.fileName).toBe(built.fileName);
  });

  it('документы других юрлиц не перезаписывают документы активного', async () => {
    const state = archiveState();
    const other = JSON.parse(JSON.stringify(state.entities[0]));
    other.id = 'entity_other';
    other.profile = { ...other.profile, shortName: 'ООО «Другое»', fullName: 'ООО «Другое»' };
    other.generatedDocs = [{
      id: 'doc_other_1', title: 'Чужой приказ', fileName: 'test.docx', category: 'Приказы', format: 'docx',
      createdAt: '2026-12-22T11:00:00.000Z', dateFormatted: '22.12.2026', relativePath: 'Приказы/test.docx',
      isArchived: false, sizeFormatted: '1 КБ', dataBase64: btoa('OTHER-ENTITY-CONTENT')
    }];
    state.entities.push(other);
    const built = await createPortableArchive(state, new Date(2026, 11, 22, 15, 30), BUILD_OPTIONS);
    const files = unzipSync(new Uint8Array(await built.blob.arrayBuffer()));
    expect(strFromU8(files[FOLDER + 'documents/Приказы/test.docx'])).toBe('DOCX-TEST-CONTENT');
    expect(strFromU8(files[FOLDER + 'documents/_entities/entity_other/Приказы/test.docx'])).toBe('OTHER-ENTITY-CONTENT');
    const inspection = inspectPortableArchive(await built.blob.arrayBuffer());
    const otherDoc = inspection.documents.find((doc) => doc.entityId === 'entity_other');
    expect(otherDoc?.relativePath).toBe('Приказы/test.docx');
    expect(new TextDecoder().decode(otherDoc!.data)).toBe('OTHER-ENTITY-CONTENT');
  });

  it('понимает старые архивы v1 с файлами в корне ZIP', async () => {
    const state = archiveState();
    const built = await createPortableArchive(state, new Date(2026, 11, 22, 15, 30), BUILD_OPTIONS);
    const files = unzipSync(new Uint8Array(await built.blob.arrayBuffer()));
    const manifest = JSON.parse(strFromU8(files[FOLDER + 'manifest.json']));
    manifest.version = 1;
    delete manifest.folderName;
    manifest.databaseFile = 'ot_database.json';
    manifest.includedDocuments = [{ ...manifest.includedDocuments[0], archivePath: 'documents/Приказы/test.docx' }];
    const v1 = zipSync({
      'manifest.json': strToU8(JSON.stringify(manifest)),
      'ot_database.json': files[FOLDER + 'data/ot_database.json'],
      'settings.json': files[FOLDER + 'settings.json'],
      'README.txt': files[FOLDER + 'README.txt'],
      'documents/Приказы/test.docx': files[FOLDER + 'documents/Приказы/test.docx']
    });
    const inspection = inspectPortableArchive(v1.buffer as ArrayBuffer, 'legacy.zip');
    expect(inspection.manifest.version).toBe(1);
    expect(inspection.preview.normalizedState.entities.length).toBe(1);
    expect(inspection.documents).toHaveLength(1);
    expect(inspection.documents[0].relativePath).toBe('Приказы/test.docx');
  });

  it('отклоняет битый ZIP, ZIP без manifest.json и неизвестный формат', () => {
    expect(() => inspectPortableArchive(new Uint8Array(strToU8('not a zip')).buffer as ArrayBuffer)).toThrow(/ZIP/);
    const noManifest = zipSync({ 'readme.txt': strToU8('x') }).buffer as ArrayBuffer;
    expect(() => inspectPortableArchive(noManifest)).toThrow(/manifest\.json/);
    const badManifest = zipSync({ 'manifest.json': strToU8('{"format":"other","version":1}') }).buffer as ArrayBuffer;
    expect(() => inspectPortableArchive(badManifest)).toThrow(/формат архива/);
    const unsupported = zipSync({
      [FOLDER + 'manifest.json']: strToU8(JSON.stringify({ format: 'ot-baza-portable-archive', version: 99 }))
    }).buffer as ArrayBuffer;
    expect(() => inspectPortableArchive(unsupported)).toThrow(/версия архива/);
  });

  it('не принимает документ с path traversal из manifest', async () => {
    const state = archiveState();
    const built = await createPortableArchive(state, new Date(2026, 11, 22, 15, 30), BUILD_OPTIONS);
    const files = unzipSync(new Uint8Array(await built.blob.arrayBuffer()));
    const manifest = JSON.parse(strFromU8(files[FOLDER + 'manifest.json']));
    manifest.includedDocuments = [{ ...manifest.includedDocuments[0], archivePath: '../evil.docx' }];
    files[FOLDER + 'manifest.json'] = strToU8(JSON.stringify(manifest));
    const evilZip = zipSync(files).buffer as ArrayBuffer;
    const inspection = inspectPortableArchive(evilZip);
    expect(inspection.documents).toHaveLength(0);
    expect(inspection.warnings.some((w) => /недопустимым путём/.test(w))).toBe(true);
  });

  it('в браузерном режиме документы не записываются на диск, но могут быть приложены как dataBase64', async () => {
    const state = archiveState();
    const built = await createPortableArchive(state, new Date(2026, 11, 22, 15, 30), BUILD_OPTIONS);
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
    const built = await createPortableArchive(state, new Date(2026, 11, 22, 15, 30), BUILD_OPTIONS);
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
