import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AppModal } from '../ui/AppModal';
import { ToastProvider } from '../ui/ToastProvider';
import { WorkspaceFolderModal } from '../WorkspaceFolderModal';
import { MasterJumpDialog } from '../MasterJumpDialog';
import { HelpModal } from '../HelpModal';
import { NewTabModal } from '../NewTabModal';
import { LegalEntityModal } from '../LegalEntityModal';
import { MasterDependenciesModal } from '../MasterDependenciesModal';
import { BackupModal } from '../BackupModal';
import { TagsModal } from '../TagsModal';
import { ColumnEditorModal } from '../ColumnEditorModal';
import type { DatabaseState, Tab } from '../../types/database';

/**
 * 20261129-ot-modal-scroll: контракт прокрутки тела модалки.
 * В проекте нет jsdom, поэтому проверяется SSR-разметка (как в `ModulesModal.test.ts`):
 * ровно один прокручиваемый слот `flex-1 min-h-0 overflow-y-auto`, отступы из
 * `bodyClassName` на нём, и ни одного `overflow-y-auto` без `flex-1`/`min-h-0`
 * (такой элемент не ограничивает высоту и обрезается вместе с футером диалога).
 */
const render = (element: React.ReactElement) => renderToStaticMarkup(element);

/** Первый слот `bodyScroll` (без флага `g`, чтобы `exec` не зависел от прошлых вызовов). */
const SLOT = /<div class="flex-1 min-h-0 overflow-y-auto([^"]*)">/;
const SLOT_COUNT = /flex-1 min-h-0 overflow-y-auto/g;
const OVERFLOW_OWNER = /<[a-z]+[^>]*class="([^"]*overflow-y-auto[^"]*)"/g;

const slotCount = (markup: string) => [...markup.matchAll(SLOT_COUNT)].length;

/** Классы всех элементов со `overflow-y-auto` — чтобы поймать скролл без ограничения высоты. */
const overflowOwners = (markup: string) =>
  [...markup.matchAll(OVERFLOW_OWNER)].map((match) => match[1]);

/** Контракт «не обрезаем тело»: каждый скролл-элемент обязан быть слотом `bodyScroll`. */
const expectOnlyBodyScrollSlots = (markup: string) => {
  const owners = overflowOwners(markup);
  expect(owners).toHaveLength(1);
  expect(owners[0]).toContain('flex-1');
  expect(owners[0]).toContain('min-h-0');
};

const renderWorkspaceModal = () =>
  render(
    React.createElement(WorkspaceFolderModal, {
      isOpen: true,
      onClose: () => {},
      status: 'needs-permission',
      folderName: 'ОТ-База',
      onConnect: vi.fn(async () => true),
      onRequestAccess: vi.fn(async () => true),
      onDisconnect: vi.fn(async () => {})
    })
  );

const LONG_COLUMN = 'Должность ответственного за охрану труда на площадке';

const renderMasterJumpDialog = (attemptCount: number) =>
  render(
    React.createElement(MasterJumpDialog, {
      isOpen: true,
      onClose: () => {},
      onConfirmJump: () => {},
      masterTab: {
        id: 'staffing',
        name: 'Штатное расписание',
        columns: [],
        rows: [],
        attachedDocs: []
      } as Tab,
      columnName: LONG_COLUMN,
      currentValue: 'Инженер',
      attemptCount
    })
  );

describe('20261129-ot-modal-scroll: AppModal — контракт прокручиваемого тела', () => {
  const renderAppModal = (props: Partial<React.ComponentProps<typeof AppModal>> = {}) =>
    render(
      React.createElement(AppModal, {
        isOpen: true,
        onClose: () => {},
        title: 'Проверочная модалка',
        ...props,
        children: React.createElement('div', { className: 'probe-child' }, 'payload')
      })
    );

  it('bodyScroll даёт ровно один слот flex-1 min-h-0 overflow-y-auto и применяет bodyClassName', () => {
    const markup = renderAppModal({ bodyScroll: true, bodyClassName: 'p-4 probe-body' });

    expect(markup).toContain(
      '<div class="flex-1 min-h-0 overflow-y-auto p-4 probe-body"><div class="probe-child">payload</div></div>'
    );
    expect(slotCount(markup)).toBe(1);
    expect(markup.match(/overflow-y-auto/g)).toHaveLength(1);
  });

  it('без bodyScroll слот не появляется — своя прокрутка детей не дублируется', () => {
    const markup = renderAppModal();

    expect(markup).toContain('<div class="probe-child">payload</div>');
    expect(markup).not.toContain('overflow-y-auto');
    expect(markup).not.toContain('min-h-0');
  });

  it('строковый subtitle переносится (без truncate), полный текст доступен в title', () => {
    const full = 'Веб-версия может хранить базу прямо в файле — без установки OT-Baza.exe';
    const markup = renderAppModal({ subtitle: full });

    const subtitleTag = /<p class="[^"]*break-words[^"]*"[^>]*>/.exec(markup);
    expect(subtitleTag).not.toBeNull();
    expect(subtitleTag![0]).not.toContain('truncate');
    expect(subtitleTag![0]).toContain(`title="${full}"`);
    expect(markup).toContain(full);
  });

  it('ReactNode-subtitle переносится и не получает title (строка неизвестна)', () => {
    const markup = renderAppModal({
      subtitle: React.createElement('span', { title: 'вложенный' }, 'текст')
    });

    const subtitleTag = /<p class="[^"]*break-words[^"]*"[^>]*>/.exec(markup);
    expect(subtitleTag).not.toBeNull();
    expect(subtitleTag![0]).not.toContain('title=');
  });

  it('строковый title переносится (без truncate), полный текст доступен в title', () => {
    const full = 'Блокировка редактирования связанного поля';
    const markup = renderAppModal({ title: full });

    const headingTag = /<h2[^>]*>/.exec(markup);
    expect(headingTag).not.toBeNull();
    expect(headingTag![0]).toContain(`title="${full}"`);
    expect(headingTag![0]).toContain('break-words');
    expect(headingTag![0]).not.toContain('truncate');
    expect(markup).toContain(`>${full}</h2>`);
  });

  it('ReactNode-title переносится и не получает title (строка неизвестна)', () => {
    const markup = renderAppModal({
      title: React.createElement('span', null, 'составной заголовок')
    });

    const headingTag = /<h2[^>]*>/.exec(markup);
    expect(headingTag).not.toBeNull();
    expect(headingTag![0]).not.toContain('title=');
  });

  it('высокий ребёнок при bodyScroll остаётся в одном слоте — второго скролла нет', () => {
    const markup = render(
      React.createElement(AppModal, {
        isOpen: true,
        onClose: () => {},
        title: 'Удаление таблицы',
        bodyScroll: true,
        bodyClassName: 'p-5 space-y-4',
        footer: React.createElement('button', { type: 'button' }, 'Отмена'),
        children: React.createElement(
          'div',
          { className: 'tall-content', style: { height: 900 } },
          'длинный список потерь'
        )
      })
    );

    const slot = SLOT.exec(markup);
    expect(slot).not.toBeNull();
    expect(slot![1]).toContain('p-5');
    // весь контент — внутри слота, футер идёт после него
    const body = markup.slice(slot!.index);
    expect(body).toContain('<div class="tall-content"');
    expect(body.indexOf('>Отмена</button>')).toBeGreaterThan(body.indexOf('длинный список потерь'));
    // контракт «не обрезаем тело»: скролл-элемент один и он с ограничением высоты
    expectOnlyBodyScrollSlots(markup);
  });
});

describe('20261129-ot-modal-scroll: WorkspaceFolderModal — тело прокручивается', () => {
  it('рендерит единственный слот прокрутки с отступами p-4 sm:p-5', () => {
    const markup = renderWorkspaceModal();

    const slot = SLOT.exec(markup);
    expect(slot).not.toBeNull();
    expect(slotCount(markup)).toBe(1);
    expect(slot![1]).toContain('p-4');
    expect(slot![1]).toContain('sm:p-5');
    expectOnlyBodyScrollSlots(markup);
  });

  it('не оставляет второго overflow-y-auto и держит футер вне слота', () => {
    const markup = renderWorkspaceModal();
    const slot = SLOT.exec(markup);

    expect(slot).not.toBeNull();
    // Кнопка футера «Закрыть» идёт после слота — футер shrink-0 виден без прокрутки диалога
    // (в шапке есть одноимённая иконка-кнопка с `aria-label="Закрыть"`, поэтому ищем текст кнопки)
    const footerIndex = markup.indexOf('>Закрыть</button>');
    expect(footerIndex).toBeGreaterThan(slot!.index);
    // внутри слота (после его открывающего тега) второго скролла нет
    expect(markup.slice(slot!.index + slot![0].length, footerIndex)).not.toContain('overflow-y-auto');

    // Внешний контейнер контента сохранён и больше не несёт отступов (они на слоте)
    expect(markup).toContain('<div class="space-y-4">');
  });
});

describe('20261129-ot-modal-scroll: MasterJumpDialog — тело прокручивается (AC-3)', () => {
  it('при attemptCount ≥ 2 и длинном столбце даёт единственный слот с p-5', () => {
    const markup = renderMasterJumpDialog(2);

    const slot = SLOT.exec(markup);
    expect(slot).not.toBeNull();
    expect(slotCount(markup)).toBe(1);
    expect(slot![1]).toContain('p-5');
    expectOnlyBodyScrollSlots(markup);
  });

  it('усиленное предупреждение и кнопки футера остаются достижимыми', () => {
    const markup = renderMasterJumpDialog(2);

    expect(markup).toContain('Усиленное предупреждение системы контроля целостности');
    expect(markup).toContain(LONG_COLUMN);
    // Обе кнопки футера идут после слота прокрутки — они не уезжают в тело
    const slot = SLOT.exec(markup);
    expect(slot).not.toBeNull();
    expect(markup.indexOf('Нет, остаться')).toBeGreaterThan(slot!.index);
    expect(markup.indexOf('перейти в')).toBeGreaterThan(slot!.index);
  });
});

describe('P1-3: единый слот прокрутки в мигрированных модалках', () => {
  const sampleTab: Tab = {
    id: 't1',
    name: 'Основная',
    isMaster: true,
    columns: [{ id: 'c1', name: 'ФИО', type: 'text', width: 200 }],
    rows: [{ id: 'r1', c1: 'Иванов' }],
    attachedDocs: []
  };
  const sampleState: DatabaseState = {
    version: '1.4.0',
    lastSaved: '2026-06-01T10:00:00.000Z',
    activeEntityId: 'e1',
    entities: [
      {
        id: 'e1',
        profile: {
          shortName: 'ООО Тест',
          fullName: 'ООО Тест',
          inn: '7701000001',
          kpp: '',
          ogrn: '',
          okpo: '',
          okved: '',
          bankDetails: '',
          bankIn: '',
          legalAddress: '',
          email: '',
          phone: '',
          directorFio: ''
        },
        tabs: [sampleTab],
        templates: [],
        tags: [],
        llmLogs: [],
        generatedDocs: [],
        employeeObligations: [],
        employeeEvents: [],
        createdAt: '2026-06-01T10:00:00.000Z',
        updatedAt: '2026-06-01T10:00:00.000Z'
      }
    ],
    tabs: [sampleTab],
    templates: [],
    tags: [],
    auditLog: [],
    generatedDocs: [],
    normativeDocs: [],
    llmConfig: {
      providerId: 'local_ollama',
      providerKind: 'local',
      apiFormat: 'ollama',
      endpoint: 'http://localhost:11434',
      model: 'llama3',
      timeoutMs: 30000,
      temperature: 0.2,
      status: 'idle'
    },
    llmLogs: [],
    settings: {
      databaseDirectory: '',
      portableMode: true,
      theme: 'light',
      autoSave: true
    }
  };

  it('HelpModal, NewTabModal, LegalEntityModal, MasterDependenciesModal, BackupModal, TagsModal, ColumnEditorModal имеют ровно один bodyScroll слот', () => {
    const cases: Array<[string, React.ReactElement]> = [
      ['HelpModal', React.createElement(HelpModal, { isOpen: true, onClose: () => {} })],
      [
        'NewTabModal',
        React.createElement(NewTabModal, {
          isOpen: true,
          onClose: () => {},
          existingTabs: [sampleTab],
          onCreateTab: () => {}
        })
      ],
      [
        'LegalEntityModal',
        React.createElement(LegalEntityModal, {
          isOpen: true,
          mode: 'create',
          onClose: () => {},
          entities: sampleState.entities,
          onSaveEntity: () => {}
        })
      ],
      [
        'MasterDependenciesModal',
        React.createElement(MasterDependenciesModal, {
          isOpen: true,
          onClose: () => {},
          masterTab: sampleTab,
          allTabs: [sampleTab],
          onApplyDependencies: () => {}
        })
      ],
      [
        'BackupModal',
        React.createElement(BackupModal, {
          isOpen: true,
          onClose: () => {},
          databaseState: sampleState,
          onRestoreDatabase: async () => ({ ok: true, state: sampleState, rolledBack: false }),
          onResetDatabase: () => {}
        })
      ],
      [
        'TagsModal',
        React.createElement(ToastProvider, {
          children: React.createElement(TagsModal, {
            isOpen: true,
            onClose: () => {},
            tags: [],
            tabs: [sampleTab],
            templates: [],
            onSaveTags: () => {}
          })
        })
      ],
      [
        'ColumnEditorModal',
        React.createElement(ColumnEditorModal, {
          isOpen: true,
          onClose: () => {},
          currentTab: sampleTab,
          allTabs: [sampleTab],
          tags: [],
          holidays: [],
          onUpdateColumns: () => {}
        })
      ]
    ];

    for (const [name, el] of cases) {
      const markup = render(el);
      const owners = overflowOwners(markup);
      expect(owners, `${name} overflow owners`).toHaveLength(1);
      expect(owners[0], `${name} missing flex-1`).toContain('flex-1');
      expect(owners[0], `${name} missing min-h-0`).toContain('min-h-0');
    }
  });
});
