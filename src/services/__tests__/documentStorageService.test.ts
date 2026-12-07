import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  __setConnectedHandleForTests,
  type FsDirectoryHandle,
  type FsFileHandle
} from '../workspaceFolderService';
import { documentStorageService } from '../documentStorageService';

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

  async queryPermission(): Promise<PermissionState> {
    return 'granted';
  }

  async requestPermission(): Promise<PermissionState> {
    return 'granted';
  }
}

class FakeFile implements FsFileHandle {
  readonly kind = 'file' as const;
  constructor(public name: string, private dir: FakeDir) {}

  async getFile(): Promise<File> {
    const content = this.dir.files.get(this.name) ?? '';
    return new File([content], this.name);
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

describe('documentStorageService (единый адаптер для документов и шаблонов)', () => {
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

  it('сохраняет, читает, перемещает и удаляет документы в подключённой рабочей папке', async () => {
    expect(documentStorageService.hasDiskStorage()).toBe(true);

    const blob = new Blob(['DOCX-BYTES'], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
    const saveRes = await documentStorageService.saveDocumentBlob('Приказы/order_1.docx', blob);
    expect(saveRes.ok).toBe(true);

    const readActive = await documentStorageService.readDocumentBlob('Приказы/order_1.docx', undefined, 'docx');
    expect(readActive).not.toBeNull();
    expect(await readActive!.text()).toBe('DOCX-BYTES');

    const moveRes = await documentStorageService.moveDocumentBlob(
      'Приказы/order_1.docx',
      '_archive/Приказы/order_1.docx'
    );
    expect(moveRes).toEqual({ ok: true, moved: true });
    expect(await documentStorageService.readDocumentBlob('Приказы/order_1.docx', undefined, 'docx')).toBeNull();

    const readArchived = await documentStorageService.readDocumentBlob(
      '_archive/Приказы/order_1.docx',
      undefined,
      'docx'
    );
    expect(readArchived).not.toBeNull();
    expect(await readArchived!.text()).toBe('DOCX-BYTES');

    expect(await documentStorageService.deleteDocumentBlob('_archive/Приказы/order_1.docx')).toBe(true);
    expect(await documentStorageService.readDocumentBlob('_archive/Приказы/order_1.docx', undefined, 'docx')).toBeNull();
  });

  it('сохраняет, читает и удаляет бинарные файлы шаблонов в templates/', async () => {
    const encoder = new TextEncoder();
    const bytes = encoder.encode('PK\u0003\u0004TEMPLATE');
    const saveRes = await documentStorageService.saveTemplateBuffer('prikaz_template.docx', bytes.buffer);
    expect(saveRes.ok).toBe(true);
    expect(saveRes.safeName).toBe('prikaz_template.docx');

    const loaded = await documentStorageService.readTemplateBuffer('prikaz_template.docx');
    expect(loaded).not.toBeNull();
    expect(new TextDecoder().decode(loaded!)).toBe('PK\u0003\u0004TEMPLATE');

    expect(await documentStorageService.deleteTemplateFile('prikaz_template.docx')).toBe(true);
    expect(await documentStorageService.readTemplateBuffer('prikaz_template.docx')).toBeNull();
  });

  it('использует dataBase64 fallback при отключённой рабочей папке', async () => {
    __setConnectedHandleForTests(null);
    expect(documentStorageService.hasDiskStorage()).toBe(false);

    const sampleBase64 = Buffer.from('HELLO-FALLBACK', 'utf-8').toString('base64');
    const docBlob = await documentStorageService.readDocumentBlob('missing.docx', sampleBase64, 'docx');
    expect(docBlob).not.toBeNull();
    expect(await docBlob!.text()).toBe('HELLO-FALLBACK');

    const tplBuf = await documentStorageService.readTemplateBuffer(undefined, sampleBase64);
    expect(tplBuf).not.toBeNull();
    expect(new TextDecoder().decode(tplBuf!)).toBe('HELLO-FALLBACK');
  });

  it('сохраняет, читает и удаляет нормативные акты в normatives/', async () => {
    const encoder = new TextEncoder();
    const bytes = encoder.encode('PDF-NORMATIVE-ACT');
    const saveRes = await documentStorageService.saveNormativeBuffer('order_29n.pdf', bytes.buffer);
    expect(saveRes.ok).toBe(true);
    expect(saveRes.safeName).toBe('order_29n.pdf');

    const loaded = await documentStorageService.readNormativeBlob('order_29n.pdf');
    expect(loaded).not.toBeNull();
    expect(await loaded!.text()).toBe('PDF-NORMATIVE-ACT');

    expect(await documentStorageService.deleteNormativeFile('order_29n.pdf')).toBe(true);
    expect(await documentStorageService.readNormativeBlob('order_29n.pdf')).toBeNull();
  });
});
