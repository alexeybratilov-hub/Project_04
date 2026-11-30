import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Sidebar } from '../Sidebar';
import { DashboardView } from '../DashboardView';
import { ToastProvider } from '../ui';
import type { DatabaseState, LegalEntity, Tab } from '../../types/database';
import type { DeadlineEventItem } from '../../services/deadlineService';

const makeTabs = (): Tab[] => [
  {
    id: 'tab_positions',
    name: 'Штат (переименован)',
    isMaster: true,
    columns: [{ id: 'c_pos', name: 'Должность', type: 'text', width: 180 }],
    rows: [{ id: 'p1', c_pos: 'Инженер ОТ' }],
    attachedDocs: []
  },
  {
    id: 'tab_custom_journal',
    name: 'Журнал осмотра зданий',
    isMaster: false,
    columns: [{ id: 'c_obj', name: 'Объект', type: 'text', width: 200 }],
    rows: [{ id: 'r1', c_obj: 'Корпус А' }],
    attachedDocs: []
  }
];

describe('P1-4: Sidebar navigation sync & custom tables listing', () => {
  it('displays live renamed module label and renders user custom tables in Таблицы section', () => {
    const html = renderToStaticMarkup(
      React.createElement(Sidebar, {
        collapsed: false,
        activeTabId: 'tab_custom_journal',
        tabs: makeTabs(),
        installedModules: ['staffing'],
        deadlineAttention: 2,
        visualEffects: 'reduced',
        onToggleVisualEffects: vi.fn(),
        onSelectTab: vi.fn(),
        onOpenModules: vi.fn(),
        onOpenWorkspace: vi.fn()
      })
    );

    expect(html).toContain('Штат (переименован)');
    expect(html).not.toContain('>Штатное расписание<');
    expect(html).toContain('Таблицы');
    expect(html).toContain('Журнал осмотра зданий');
  });
});

describe('P1-4: DashboardView direct jump wiring', () => {
  it('renders urgent event row with Перейти action ready to invoke onJumpToEvent', () => {
    const tabs = makeTabs();
    const entity: LegalEntity = {
      id: 'entity_1',
      profile: {
        shortName: 'ООО Альфа',
        fullName: 'ООО Альфа',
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
      tabs,
      templates: [],
      tags: [],
      llmLogs: [],
      generatedDocs: [],
      employeeObligations: [],
      employeeEvents: [],
      createdAt: '2026-06-01T10:00:00.000Z',
      updatedAt: '2026-06-01T10:00:00.000Z'
    };
    const state: DatabaseState = {
      version: '1.4.0',
      lastSaved: '2026-06-01T10:00:00.000Z',
      activeEntityId: 'entity_1',
      entities: [entity],
      tabs,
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
        autoSave: true,
        deadlineSettings: { holidays: [] }
      }
    };
    const event: DeadlineEventItem = {
      eventId: 'e1',
      notificationKey: 'entity_1::tab_custom_journal::r1::c_dl',
      entityId: 'entity_1',
      entityName: 'ООО Альфа',
      tabId: 'tab_custom_journal',
      tabName: 'Журнал осмотра зданий',
      rowId: 'r1',
      rowIdentifier: 'Корпус А',
      columnId: 'c_dl',
      columnName: 'Осмотр',
      evaluation: {
        value: { actualDate: '2025-01-01' },
        config: {
          periodicityValue: 6,
          periodicityUnit: 'months',
          warningValue: 14,
          warningDayType: 'calendar'
        },
        lastExecution: 'performed',
        actualDate: '2025-01-01',
        calculatedNextDate: '2025-07-01',
        effectiveNextDate: '2025-07-01',
        nextDateSource: 'auto',
        status: 'overdue',
        statusLabel: 'Просрочено',
        calendarDaysRemaining: -30,
        workingDaysRemaining: -22,
        daysRemaining: -30,
        isOneTime: false
      }
    };

    const html = renderToStaticMarkup(
      React.createElement(ToastProvider, {
        children: React.createElement(DashboardView, {
          state,
          activeEntity: entity,
          deadlineEvents: [event],
          deadlineSummary: {
            total: 1,
            overdue: 1,
            dueSoon: 0,
            scheduled: 0,
            completed: 0,
            missingData: 0,
            actionable: 1,
            closedOrMissing: 0
          },
          storageMode: 'web-preview',
          todayIso: '2026-06-01',
          employeeObligations: [],
          employeeEvents: [],
          employeesTab: null,
          onSelectTab: vi.fn(),
          onSelectEntity: vi.fn(),
          onOpenDeadlineControl: vi.fn(),
          onOpenTemplates: vi.fn(),
          onOpenGeneratedDocs: vi.fn(),
          onOpenBackup: vi.fn(),
          onOpenWorkspaceModal: vi.fn(),
          onOpenEmployees: vi.fn(),
          onOpenModules: vi.fn(),
          onOpenEmployeeCard: vi.fn(),
          onJumpToEvent: vi.fn()
        })
      })
    );

    expect(html).toContain('Корпус А');
    expect(html).toContain('Журнал осмотра зданий');
    expect(html).toContain('>Перейти</button>');
  });
});
