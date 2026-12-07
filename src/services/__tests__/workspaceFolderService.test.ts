import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  __setConnectedHandleForTests,
  createBackup,
  deleteWorkspaceFile,
  isDesktop,
  listWorkspaceFiles,
  moveWorkspaceFile,
  readBinaryFile,
  readDatabaseText,
  writeBinaryFile,
  writeDatabaseText,
  type DesktopBridge,
  type FsDirectoryHandle,
  type FsFileHandle
} from '../workspaceFolderService';

class FakeDir implements FsDirectoryHandle {
  readonly kind = 'directory' as const;
  files = new Map<string, string | Blob>();
  dirs = new Map<string, FakeDir>();

  constructor(public name: string) {}

  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<FsDirectoryHandle> {
    const existing = this.dirs.get(name);
    if (existing) return existing;
    if (!options?.create) throw new Error(`ENOENT: directory ${name}`);
    const created = new FakeDir(name);
    this.dirs.set(name, created);
    return created;
  }

  async getFileHandle(name: string, options?: { create?: boolean }): Promise<FsFileHandle> {
    if (!this.files.has(name)) {
      if (!options?.create) throw new Error(`ENOENT: file ${name}`);
      this.files.set(name, '');
    }
    return new FakeFile(name, this);
  }

  async removeEntry(name: string): Promise<void> {
    if (this.files.delete(name)) return;
    if (this.dirs.delete(name)) return;
    throw new Error(`ENOENT: entry ${name}`);
  }

  async *values(): AsyncIterableIterator<FsFileHandle | FsDirectoryHandle> {
    for (const name of this.files.keys()) yield new FakeFile(name, this) as unknown as FsFileHandle;
    for (const dir of this.dirs.values()) yield dir;
  }

  async queryPermission(): Promise<PermissionState> {
    return 'granted';
  }

  async requestPermission(): Promise<PermissionState> {
    return 'granted';
  }

  getData(path: string[]): FakeDir {
    let dir: FakeDir = this;
    for (const segment of path) {
      const next = dir.dirs.get(segment);
      if (!next) throw new Error(`ENOENT: ${path.join('/')}`);
      dir = next;
    }
    return dir;
  }
}

class FakeFile implements FsFileHandle {
  readonly kind = 'file' as const;
  constructor(public name: string, private dir: FakeDir) {}

  async getFile(): Promise<File> {
    const content = this.dir.files.get(this.name) ?? '';
    return new File([content], this.name, { type: 'application/json' });
  }

  async createWritable() {
    const dir = this.dir;
    const name = this.name;
    return {
      async write(data: BlobPart) {
        dir.files.set(name, typeof data === 'string' ? data : (data as Blob));
      },
      async close() {
        /* no-op */
      }
    };
  }
}

describe('workspaceFolderService (File System Access API без нативного сервера)', () => {
  let root: FakeDir;

  beforeEach(() => {
    root = new FakeDir('OT-Workdir');
    (globalThis as unknown as { window: unknown }).window = {
      isSecureContext: true,
      showDirectoryPicker: async () => root
    };
    __setConnectedHandleForTests(root);
  });

  afterEach(() => {
    __setConnectedHandleForTests(null);
    delete (globalThis as { window?: unknown }).window;
  });

  it('пишет базу в data/ot_database.json и создаёт резервную копию предыдущей версии', async () => {
    const first = await writeDatabaseText('{"version":"1"}');
    expect(first.ok).toBe(true);
    expect(root.getData(['data']).files.get('ot_database.json')).toBe('{"version":"1"}');

    const second = await writeDatabaseText('{"version":"2"}');
    expect(second.ok).toBe(true);
    expect(root.getData(['data', 'backups']).files.get('ot_database_prev.json')).toBe('{"version":"1"}');
    expect(root.getData(['data']).files.get('ot_database.json')).toBe('{"version":"2"}');
  });

  it('читает базу из папки и возвращает null, если файла ещё нет', async () => {
    expect(await readDatabaseText()).toBeNull();

    await writeDatabaseText('{"rows":3}');
    expect(await readDatabaseText()).toBe('{"rows":3}');
  });

  it('пишет и читает бинарные файлы во вложенных каталогах', async () => {
    const blob = new Blob(['PDF-CONTENT'], { type: 'application/pdf' });
    const res = await writeBinaryFile(['documents', 'Приказы', 'prikaz.pdf'], blob);
    expect(res.ok).toBe(true);

    const read = await readBinaryFile(['documents', 'Приказы', 'prikaz.pdf']);
    expect(read).not.toBeNull();
    expect(await read!.text()).toBe('PDF-CONTENT');
  });

  it('удаляет файл и перечисляет содержимое каталога', async () => {
    await writeBinaryFile(['normatives', 'a.pdf'], new Blob(['a']));
    await writeBinaryFile(['normatives', 'b.pdf'], new Blob(['b']));

    expect(await listWorkspaceFiles(['normatives'])).toEqual(['a.pdf', 'b.pdf']);
    expect(await deleteWorkspaceFile(['normatives', 'a.pdf'])).toBe(true);
    expect(await listWorkspaceFiles(['normatives'])).toEqual(['b.pdf']);
  });

  it('перемещает файл между каталогами и возвращает moved: false, если исходного файла нет', async () => {
    await writeBinaryFile(['documents', 'Приказы', 'doc1.docx'], new Blob(['CONTENT']));
    const moveOk = await moveWorkspaceFile(
      ['documents', 'Приказы', 'doc1.docx'],
      ['documents', '_archive', 'Приказы', 'doc1.docx']
    );
    expect(moveOk).toEqual({ ok: true, moved: true });
    expect(await readBinaryFile(['documents', 'Приказы', 'doc1.docx'])).toBeNull();
    const archived = await readBinaryFile(['documents', '_archive', 'Приказы', 'doc1.docx']);
    expect(archived).not.toBeNull();
    expect(await archived!.text()).toBe('CONTENT');

    const moveMissing = await moveWorkspaceFile(
      ['documents', 'Приказы', 'missing.docx'],
      ['documents', '_archive', 'Приказы', 'missing.docx']
    );
    expect(moveMissing).toEqual({ ok: true, moved: false });
  });

  it('возвращает ошибку вместо исключения, если папка отключена', async () => {
    __setConnectedHandleForTests(null);
    const res = await writeDatabaseText('{}');
    expect(res.ok).toBe(false);
  });

  it('создаёт именованный бэкап в data/backups/ через createBackup', async () => {
    await writeDatabaseText('{"version":"1.3.0"}');
    const res = await createBackup('restore');
    expect(res.ok).toBe(true);
    expect(res.fileName).toMatch(/^ot_database_restore_/);
    const backupFiles = Array.from(root.getData(['data', 'backups']).files.keys());
    expect(backupFiles.some((name) => name === res.fileName)).toBe(true);
  });

  it('работает через DesktopBridge (WebView2 без локального сервера)', async () => {
    __setConnectedHandleForTests(null);
    const memFiles = new Map<string, string>();
    let dbJson: string | null = null;
    const fakeBridge: DesktopBridge = {
      async GetRoot() {
        return 'D:\\OT-Baza';
      },
      async IsPortable() {
        return true;
      },
      async OpenRoot() {},
      async ReadDatabase() {
        return dbJson;
      },
      async WriteDatabase(json: string) {
        dbJson = json;
      },
      async CreateBackup() {
        return 'ot_database_before_test.json';
      },
      async WriteBinary(rel: string, b64: string) {
        memFiles.set(rel, b64);
      },
      async ReadBinary(rel: string) {
        return memFiles.get(rel) ?? null;
      },
      async MoveBinary(fromRel: string, toRel: string) {
        const val = memFiles.get(fromRel);
        if (!val) return false;
        memFiles.delete(fromRel);
        memFiles.set(toRel, val);
        return true;
      },
      async List(rel: string) {
        const prefix = rel ? `${rel}/` : '';
        return JSON.stringify(
          Array.from(memFiles.keys())
            .filter((k) => k.startsWith(prefix))
            .map((k) => k.slice(prefix.length))
        );
      },
      async Delete(rel: string) {
        return memFiles.delete(rel);
      }
    };

    (globalThis as unknown as { window: unknown }).window = {
      chrome: { webview: { hostObjects: { otDesktop: fakeBridge } } }
    };

    expect(isDesktop()).toBe(true);
    expect((await writeDatabaseText('{"desktop":true}')).ok).toBe(true);
    expect(await readDatabaseText()).toBe('{"desktop":true}');
    expect(await createBackup('restore')).toEqual({
      ok: true,
      fileName: 'ot_database_before_test.json'
    });

    await writeBinaryFile(['normatives', 'doc.pdf'], new Blob(['NORM']));
    const moveRes = await moveWorkspaceFile(
      ['normatives', 'doc.pdf'],
      ['normatives', 'archive', 'doc.pdf']
    );
    expect(moveRes).toEqual({ ok: true, moved: true });
    expect(await readBinaryFile(['normatives', 'doc.pdf'])).toBeNull();
    const moved = await readBinaryFile(['normatives', 'archive', 'doc.pdf']);
    expect(await moved!.text()).toBe('NORM');
  });
});
