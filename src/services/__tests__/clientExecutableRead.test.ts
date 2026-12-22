import { afterEach, describe, expect, it } from 'vitest';
import { readClientExecutable, readWebView2Installer } from '../workspaceFolderService';

describe('desktop bridge: client executable for portable archive', () => {
  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window;
  });

  it('читает имя и байты запущенного EXE, а также установщик WebView2 из корня', async () => {
    const fakeBridge = {
      GetRoot: async () => 'C:/OT-Baza',
      GetClientFileName: async () => 'OT-Baza.exe',
      GetClientExecutableBase64: async () => btoa('MZ-CLIENT-BYTES'),
      ReadBinary: async (relativePath: string) =>
        relativePath === 'WebView2-Runtime/MicrosoftEdgeWebView2Setup.exe'
          ? btoa('MZ-WEBVIEW2-INSTALLER')
          : null
    };
    (globalThis as unknown as { window: unknown }).window = {
      chrome: { webview: { hostObjects: { otDesktop: fakeBridge } } }
    };
    const client = await readClientExecutable();
    expect(client?.fileName).toBe('OT-Baza.exe');
    expect(await client!.blob.text()).toBe('MZ-CLIENT-BYTES');
    const installer = await readWebView2Installer();
    expect(await installer!.text()).toBe('MZ-WEBVIEW2-INSTALLER');
  });

  it('возвращает null, если мост не умеет отдать клиентский EXE', async () => {
    (globalThis as unknown as { window: unknown }).window = {
      chrome: { webview: { hostObjects: { otDesktop: { GetRoot: async () => 'C:/OT-Baza', ReadBinary: async () => null } } } }
    };
    expect(await readClientExecutable()).toBeNull();
  });
});
