import React, { useState } from 'react';
import {
  AuditLogFieldChange,
  DatabaseState,
  EmployeeEvent,
  EmployeeEventType,
  LegalEntity
} from '../types/database';
import {
  appendAuditLogEntries,
  createAuditLogEntry,
  DatabaseTransitionOptions,
  formatAuditCellValue
} from '../services/storageService';
import { createUniqueId, integrityService } from '../services/integrityService';
import { moduleService } from '../services/moduleService';
import { obligationService } from '../services/obligationService';
import { EMPLOYEE_EVENT_LABELS, MODULE_DEFINITIONS } from '../data/modules';
import { formatIsoToDisplay, resolveSafeRowIdentifier } from '../services/deadlineService';
import { documentGenerator } from '../services/documentGenerator';
import { documentStorageService } from '../services/documentStorageService';
import { portablePackageService } from '../services/portablePackageService';
import { packageFilesAsZip } from '../services/zipExportService';
import { RecordGeneratedDocPayload } from '../components/LLMStudioModal';

type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface UseObligationActionsParams {
  dbState: DatabaseState;
  activeEntity: LegalEntity;
  todayIso: string;
  latestDbRef: React.MutableRefObject<DatabaseState>;
  updateDbState: (
    updater: (prev: DatabaseState) => DatabaseState,
    options?: DatabaseTransitionOptions & { persist?: boolean }
  ) => void;
  setEmployeeCardRowId: React.Dispatch<React.SetStateAction<string | null>>;
  handleRecordGeneratedDoc: (payload: RecordGeneratedDocPayload) => Promise<string>;
  showToast: (message: string, variant?: ToastVariant) => void;
}

export function useObligationActions({
  dbState,
  activeEntity,
  todayIso,
  latestDbRef,
  updateDbState,
  setEmployeeCardRowId,
  handleRecordGeneratedDoc,
  showToast
}: UseObligationActionsParams) {
  const [obligationsWorking, setObligationsWorking] = useState(false);

  const handleToggleModule = (moduleId: string, nextEnabled: boolean) => {
    updateDbState((prev) =>
      nextEnabled
        ? moduleService.installModule(prev, moduleId)
        : moduleService.disableModule(prev, moduleId)
    );
    const module = MODULE_DEFINITIONS.find((item) => item.id === moduleId);
    showToast(
      nextEnabled
        ? `Модуль «${module?.title}» включён: вкладка, шаблоны и сроки добавлены`
        : `Модуль «${module?.title}» отключён — данные сохранены в базе`,
      'info'
    );
  };

  const ensureEmployeePackage = (employeeRowId: string) => {
    updateDbState((prev) => {
      const tab = prev.tabs.find((item) => item.moduleId === 'employees');
      const row = tab?.rows.find((candidate) => candidate.id === employeeRowId);
      if (!tab || !row) return prev;
      if (obligationService.isEmployeeDismissed(prev.employeeEvents, row.id, row)) return prev;
      const hireDate = obligationService.getEmployeeHireDate(row);
      if (!hireDate) return prev;
      const context = obligationService.resolveEmployeeContext(prev.tabs, row);
      const next = obligationService.ensureHireObligations(prev.employeeObligations || [], {
        employeeRowId,
        hireDateIso: hireDate,
        context
      });
      if (next === prev.employeeObligations) return prev;
      return { ...prev, employeeObligations: next };
    });
  };

  const handleUpdateEmployee = (employeeRowId: string, patch: Record<string, any>) => {
    updateDbState((prev) => {
      const employeesTabBefore = prev.tabs.find((tab) => tab.moduleId === 'employees');
      const prevRow = employeesTabBefore?.rows.find((r) => r.id === employeeRowId);
      const changes: AuditLogFieldChange[] = [];
      if (employeesTabBefore && prevRow) {
        Object.keys(patch).forEach((colId) => {
          const oldVal = formatAuditCellValue(prevRow[colId]);
          const newVal = formatAuditCellValue(patch[colId]);
          if (oldVal !== newVal) {
            const colName = employeesTabBefore.columns.find((c) => c.id === colId)?.name || colId;
            changes.push({ field: colName, oldValue: oldVal, newValue: newVal });
          }
        });
      }
      const tabs = employeesTabBefore
        ? integrityService.applyMasterRowCascade(
            prev.tabs,
            employeesTabBefore.id,
            employeeRowId,
            patch
          ).tabs
        : prev.tabs;
      const employeesTabNext = tabs.find((tab) => tab.moduleId === 'employees');
      const updatedRow = employeesTabNext?.rows.find((row) => row.id === employeeRowId);
      let employeeObligations = prev.employeeObligations || [];
      if (updatedRow) {
        const hireDate = obligationService.getEmployeeHireDate(updatedRow);
        const context = obligationService.resolveEmployeeContext(tabs, updatedRow);
        employeeObligations = obligationService.syncEmployeeObligationsForProfileChange(
          employeeObligations,
          {
            employeeRowId,
            hireDateIso: hireDate,
            context,
            dismissed: obligationService.isEmployeeDismissed(
              prev.employeeEvents,
              updatedRow.id,
              updatedRow
            )
          }
        );
      }
      const rowIdentifier =
        employeesTabNext && updatedRow
          ? resolveSafeRowIdentifier(updatedRow, employeesTabNext)
          : undefined;
      return {
        ...prev,
        tabs,
        employeeObligations,
        auditLog:
          changes.length > 0
            ? appendAuditLogEntries(prev.auditLog, [
                createAuditLogEntry({
                  action: 'update',
                  tabId: employeesTabBefore?.id,
                  tabName: employeesTabBefore?.name || 'Сотрудники',
                  rowId: employeeRowId,
                  rowIdentifier,
                  summary: `Обновлена карточка работника ${rowIdentifier || ''}`.trim(),
                  changes
                })
              ])
            : prev.auditLog
      };
    });
    showToast('Данные работника сохранены', 'success');
  };

  const handleEnsureAllEmployeePackages = () => {
    updateDbState((prev) => {
      const tab = prev.tabs.find((item) => item.moduleId === 'employees');
      if (!tab) return prev;
      let obligations = prev.employeeObligations || [];
      tab.rows.forEach((row) => {
        if (obligationService.isEmployeeDismissed(prev.employeeEvents, row.id, row)) return;
        const hireDate = obligationService.getEmployeeHireDate(row);
        if (!hireDate) return;
        const context = obligationService.resolveEmployeeContext(prev.tabs, row);
        obligations = obligationService.ensureHireObligations(obligations, {
          employeeRowId: row.id,
          hireDateIso: hireDate,
          context
        });
      });
      if (obligations === prev.employeeObligations) return prev;
      return { ...prev, employeeObligations: obligations };
    });
    showToast('Пакеты документов рассчитаны для сотрудников с датой приёма', 'success');
  };

  const handleAddEmployee = () => {
    const tab = dbState.tabs.find((item) => item.moduleId === 'employees');
    if (!tab) {
      showToast('Модуль «Сотрудники» не включён — включите его в разделе «Модули этапов»', 'error');
      return;
    }
    const newRow: Record<string, any> = { id: createUniqueId('row_emp') };
    tab.columns.forEach((column) => {
      if (column.type === 'date') newRow[column.id] = column.id === 'emp_hire_date' ? todayIso : '';
      else if (column.type === 'number') newRow[column.id] = '';
      else if (column.type === 'boolean') newRow[column.id] = false;
      else if (column.type === 'deadline_control') newRow[column.id] = {};
      else newRow[column.id] = '';
    });
    if ('emp_hire_date' in newRow) newRow.emp_hire_date = todayIso;

    const context = obligationService.resolveEmployeeContext(dbState.tabs, newRow as any);
    const nextObligations = obligationService.ensureHireObligations(dbState.employeeObligations || [], {
      employeeRowId: newRow.id,
      hireDateIso: todayIso,
      context
    });

    updateDbState((prev) => ({
      ...prev,
      tabs: prev.tabs.map((item) =>
        item.id === tab.id ? { ...item, rows: [newRow as any, ...item.rows] } : item
      ),
      employeeObligations: nextObligations,
      auditLog: appendAuditLogEntries(prev.auditLog, [
        createAuditLogEntry({
          action: 'create',
          tabId: tab.id,
          tabName: tab.name,
          rowId: newRow.id,
          summary: 'Добавлена карточка нового работника'
        })
      ])
    }));

    setEmployeeCardRowId(newRow.id);
    showToast('Сотрудник добавлен: пакет документов и сроки рассчитаны', 'success');
  };

  const handleRegisterEmployeeEvent = (
    employeeRowId: string,
    type: EmployeeEventType,
    dateIso: string,
    note?: string,
    options?: { newPosition?: string; newDepartment?: string }
  ) => {
    const transferSuffix =
      type === 'transfer' && (options?.newPosition || options?.newDepartment)
        ? [options?.newPosition, options?.newDepartment].filter(Boolean).join(' / ')
        : '';
    const combinedNote = [note, transferSuffix].filter(Boolean).join(' · ') || undefined;

    const event: EmployeeEvent = {
      id: createUniqueId('evt'),
      employeeRowId,
      type,
      date: dateIso,
      note: combinedNote,
      createdAt: new Date().toISOString()
    };

    updateDbState((prev) => {
      const employeesTabRef = prev.tabs.find((item) => item.moduleId === 'employees');
      const row = employeesTabRef?.rows.find((candidate) => candidate.id === employeeRowId);
      if (!employeesTabRef || !row) return prev;

      let nextTabs = prev.tabs;
      const changes: AuditLogFieldChange[] = [];

      if (type === 'dismissal') {
        const hasStatusCol = employeesTabRef.columns.some((c) => c.id === 'emp_status');
        if (hasStatusCol) {
          changes.push({
            field: employeesTabRef.columns.find((c) => c.id === 'emp_status')?.name || 'Статус',
            oldValue: formatAuditCellValue(row.emp_status),
            newValue: 'Уволен'
          });
          nextTabs = integrityService.applyMasterRowCascade(
            nextTabs,
            employeesTabRef.id,
            employeeRowId,
            { emp_status: 'Уволен' }
          ).tabs;
        } else {
          nextTabs = nextTabs.map((t) =>
            t.id === employeesTabRef.id
              ? {
                  ...t,
                  rows: t.rows.map((r) => (r.id === employeeRowId ? { ...r, emp_status: 'Уволен' } : r))
                }
              : t
          );
        }
      } else if (type === 'transfer' && (options?.newPosition || options?.newDepartment)) {
        const posColId =
          employeesTabRef.columns.find(
            (c) =>
              c.id === 'emp_pos' ||
              c.id === 'emp_position' ||
              c.relation?.masterColumnId === 'pos_title' ||
              /должность/i.test(c.name)
          )?.id || 'emp_pos';
        const deptColId =
          employeesTabRef.columns.find(
            (c) =>
              c.id === 'emp_dept' ||
              c.relation?.masterColumnId === 'pos_dept' ||
              /подразделение/i.test(c.name)
          )?.id || 'emp_dept';

        const patch: Record<string, any> = {};
        if (options?.newPosition && String(row[posColId] ?? '') !== options.newPosition) {
          patch[posColId] = options.newPosition;
        }
        if (options?.newDepartment !== undefined && String(row[deptColId] ?? '') !== options.newDepartment) {
          patch[deptColId] = options.newDepartment;
        }
        if (Object.keys(patch).length > 0) {
          Object.keys(patch).forEach((colId) => {
            const colName = employeesTabRef.columns.find((c) => c.id === colId)?.name || colId;
            changes.push({
              field: colName,
              oldValue: formatAuditCellValue(row[colId]),
              newValue: formatAuditCellValue(patch[colId])
            });
          });
          nextTabs = integrityService.applyMasterRowCascade(
            nextTabs,
            employeesTabRef.id,
            employeeRowId,
            patch
          ).tabs;
        }
      }

      const nextEmployeesTab = nextTabs.find((item) => item.id === employeesTabRef.id);
      const updatedRow = nextEmployeesTab?.rows.find((candidate) => candidate.id === employeeRowId) || row;
      const context = obligationService.resolveEmployeeContext(nextTabs, updatedRow);
      let obligations = prev.employeeObligations || [];
      if (type === 'hire') {
        obligations = obligationService.ensureHireObligations(obligations, {
          employeeRowId,
          hireDateIso: dateIso,
          context,
          event
        });
      } else {
        if (type === 'transfer') {
          obligations = obligationService.syncEmployeeObligationsForProfileChange(obligations, {
            employeeRowId,
            hireDateIso: obligationService.getEmployeeHireDate(updatedRow),
            context,
            dismissed: obligationService.isEmployeeDismissed(prev.employeeEvents, employeeRowId, updatedRow)
          });
        }
        obligations = obligationService.ensureEventObligations(obligations, {
          employeeRowId,
          event,
          context
        });
        if (type === 'dismissal') {
          obligations = obligationService.skipPendingObligationsForDismissal(
            obligations,
            employeeRowId,
            event.id
          );
        }
      }
      const rowIdentifier = resolveSafeRowIdentifier(updatedRow, nextEmployeesTab || employeesTabRef);
      return {
        ...prev,
        tabs: nextTabs,
        employeeEvents: [...(prev.employeeEvents || []), event],
        employeeObligations: obligations,
        auditLog: appendAuditLogEntries(prev.auditLog, [
          createAuditLogEntry({
            action: 'obligation',
            tabId: employeesTabRef.id,
            tabName: employeesTabRef.name || 'Сотрудники',
            rowId: employeeRowId,
            rowIdentifier,
            summary: `Событие «${EMPLOYEE_EVENT_LABELS[type]}» (${formatIsoToDisplay(dateIso)})`,
            changes: changes.length > 0 ? changes : undefined
          })
        ])
      };
    });

    showToast(
      type === 'dismissal'
        ? 'Событие «Увольнение» зарегистрировано: статус обновлён, сформированы задачи закрытия'
        : `Событие «${EMPLOYEE_EVENT_LABELS[type]}» зарегистрировано: требования и сроки добавлены`,
      'success'
    );
  };

  const handleCompleteObligation = (obligationId: string) => {
    updateDbState((prev) => {
      const target = (prev.employeeObligations || []).find((o) => o.id === obligationId);
      const next = obligationService.completeObligation(
        prev.employeeObligations || [],
        obligationId,
        todayIso
      );
      const nextTabs = target
        ? obligationService.syncDeadlineControlFromObligation(
            prev.tabs,
            target,
            'complete',
            todayIso
          )
        : prev.tabs;
      return {
        ...prev,
        tabs: nextTabs,
        employeeObligations: next,
        auditLog: target
          ? appendAuditLogEntries(prev.auditLog, [
              createAuditLogEntry({
                action: 'obligation',
                rowId: target.employeeRowId,
                summary: `Выполнено обязательство: ${target.title}`
              })
            ])
          : prev.auditLog
      };
    });
  };

  const handleReopenObligation = (obligationId: string) => {
    updateDbState((prev) => {
      const target = (prev.employeeObligations || []).find((o) => o.id === obligationId);
      const next = obligationService.reopenObligation(
        prev.employeeObligations || [],
        obligationId
      );
      const nextTabs = target
        ? obligationService.syncDeadlineControlFromObligation(prev.tabs, target, 'reopen')
        : prev.tabs;
      return {
        ...prev,
        tabs: nextTabs,
        employeeObligations: next,
        auditLog: target
          ? appendAuditLogEntries(prev.auditLog, [
              createAuditLogEntry({
                action: 'obligation',
                rowId: target.employeeRowId,
                summary: `Возобновлено обязательство: ${target.title}`
              })
            ])
          : prev.auditLog
      };
    });
  };

  const generateObligationDocArtifact = async (
    obligationId: string,
    options?: { skipBrowserDownload?: boolean; silentToast?: boolean }
  ): Promise<{ docId: string; fileName: string; blob: Blob; category: string } | null> => {
    const state = latestDbRef.current;
    const obligation = (state.employeeObligations || []).find((item) => item.id === obligationId);
    if (!obligation) return null;
    const employeesTabRef = state.tabs.find((tab) => tab.moduleId === 'employees');
    const employeeRow = employeesTabRef?.rows.find((row) => row.id === obligation.employeeRowId);
    if (!employeesTabRef || !employeeRow) {
      if (!options?.silentToast) showToast('Не найден работник для этого требования', 'error');
      return null;
    }
    const template = obligation.templateId
      ? state.templates.find(
          (item) =>
            !item.isArchived &&
            (item.id === obligation.templateId ||
              item.builtInId === obligation.templateId ||
              item.id.startsWith(`${obligation.templateId}_`))
        )
      : undefined;
    if (!template) {
      if (!options?.silentToast) {
        showToast(
          `Для «${obligation.title}» нет шаблона — включите модуль этапа или добавьте шаблон в разделе «Шаблоны»`,
          'error'
        );
      }
      return null;
    }

    const moduleTab =
      state.tabs.find(
        (tab) => tab.moduleId === obligation.moduleId && tab.id !== employeesTabRef.id
      ) || employeesTabRef;

    let targetRow = obligation.linkedRowId
      ? moduleTab.rows.find((row) => row.id === obligation.linkedRowId)
      : undefined;
    let createdRow: Record<string, any> | null = null;
    if (!targetRow && moduleTab.id !== employeesTabRef.id) {
      const linked = obligationService.buildLinkedRow(
        moduleTab,
        employeesTabRef,
        employeeRow,
        obligationService.getEmployeeHireDate(employeeRow),
        state.tabs
      );
      targetRow = linked;
      createdRow = linked;
    }
    const rowForGeneration = targetRow ?? employeeRow;
    const employeeName = obligationService.getEmployeeDisplayName(employeeRow, employeesTabRef);

    const eventDate = obligation.eventId
      ? (state.employeeEvents || []).find((item) => item.id === obligation.eventId)?.date
      : undefined;
    const safeName =
      `${template.name} — ${employeeName}`.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 120) || template.name;
    let fileName = `${safeName}.docx`;
    const category = template.category || moduleTab.name;
    let blob: Blob;

    if (template.templateType === 'docx') {
      const docxBuffer = await documentStorageService.readTemplateBuffer(
        template.storageFileName,
        template.dataBase64
      );
      if (!docxBuffer || docxBuffer.byteLength === 0) {
        const msg = `Не найден исходный .docx файл шаблона «${template.name}»`;
        if (!options?.silentToast) showToast(msg, 'error');
        return null;
      }
      const rendered = documentGenerator.renderDocxFromBuffer(
        template,
        docxBuffer,
        rowForGeneration,
        moduleTab,
        state.tabs,
        state.tags,
        activeEntity.profile,
        {
          holidays: state.settings.deadlineSettings?.holidays,
          todayIso,
          eventDateIso: eventDate || obligation.dueDate
        }
      );
      blob = rendered.blob;
      if (template.namingPattern && template.namingPattern !== 'Документ_{id}.docx') {
        fileName = rendered.fileName;
      }
    } else {
      const resolved = documentGenerator.resolveTemplateTagsDetailed(
        template.contentTemplate,
        rowForGeneration,
        moduleTab,
        state.tabs,
        state.tags,
        activeEntity.profile,
        {
          holidays: state.settings.deadlineSettings?.holidays,
          todayIso,
          eventDateIso: eventDate || obligation.dueDate
        }
      );
      const resolvedText = resolved.text.replace(
        /\{Дата_события\}/g,
        formatIsoToDisplay(eventDate || obligation.dueDate || todayIso)
      );
      blob = await documentGenerator.generateDocx(template.name, resolvedText);
    }

    const docId = await handleRecordGeneratedDoc({
      title: template.name,
      fileName,
      category,
      format: 'docx',
      blob,
      sourceTabName: moduleTab.name,
      sourceTabId: moduleTab.id,
      rowIdentifier: employeeName,
      skipBrowserDownload: options?.skipBrowserDownload
    });

    updateDbState((prev) => {
      const tabs = createdRow
        ? prev.tabs.map((tab) =>
            tab.id === moduleTab.id
              ? tab.rows.some((r) => r.id === createdRow!.id)
                ? tab
                : { ...tab, rows: [createdRow as any, ...tab.rows] }
              : tab
          )
        : prev.tabs;
      const employeeObligations = (prev.employeeObligations || []).map((item) =>
        item.id === obligationId
          ? { ...item, linkedRowId: rowForGeneration.id, generatedDocId: docId }
          : item
      );
      return { ...prev, tabs, employeeObligations };
    });
    if (!options?.silentToast) {
      showToast(`Документ «${template.name}» сформирован`, 'success');
    }
    return { docId, fileName, blob, category };
  };

  const handleGenerateObligationDocument = async (obligationId: string) => {
    try {
      await generateObligationDocArtifact(obligationId);
    } catch (error: any) {
      showToast(error?.message || 'Не удалось сформировать документ', 'error');
    }
  };

  const handleGenerateEmployeePackage = async (employeeRowId: string) => {
    setObligationsWorking(true);
    try {
      ensureEmployeePackage(employeeRowId);
      const pending = (latestDbRef.current.employeeObligations || []).filter(
        (item) =>
          item.employeeRowId === employeeRowId && item.kind === 'document' && item.status !== 'done'
      );
      for (const item of pending) {
        await generateObligationDocArtifact(item.id);
      }
      if (pending.length === 0) {
        showToast('Все документы пакета уже сформированы', 'info');
      }
    } catch (error: any) {
      showToast(error?.message || 'Не удалось сформировать пакет документов', 'error');
    } finally {
      setObligationsWorking(false);
    }
  };

  const handleDownloadEmployeePackageZip = async (employeeRowId: string) => {
    setObligationsWorking(true);
    try {
      ensureEmployeePackage(employeeRowId);
      const stateSnapshot = latestDbRef.current;
      const employeesTabRef = stateSnapshot.tabs.find((tab) => tab.moduleId === 'employees');
      const empRow = employeesTabRef?.rows.find((r) => r.id === employeeRowId);
      const empName =
        employeesTabRef && empRow
          ? obligationService.getEmployeeDisplayName(empRow, employeesTabRef)
          : 'Сотрудник';

      const docObligations = (stateSnapshot.employeeObligations || []).filter(
        (item) => item.employeeRowId === employeeRowId && item.kind === 'document'
      );

      const entries: Array<{ name: string; data: Blob }> = [];
      for (const item of docObligations) {
        const existingDoc = item.generatedDocId
          ? (latestDbRef.current.generatedDocs || []).find((d) => d.id === item.generatedDocId)
          : undefined;
        if (existingDoc) {
          const blob = await documentStorageService.readDocumentBlob(
            existingDoc.relativePath,
            existingDoc.dataBase64,
            existingDoc.format
          );
          if (blob) {
            entries.push({ name: existingDoc.relativePath || existingDoc.fileName, data: blob });
            continue;
          }
        }
        const artifact = await generateObligationDocArtifact(item.id, {
          skipBrowserDownload: true,
          silentToast: true
        });
        if (artifact) {
          entries.push({
            name: `${artifact.category}/${artifact.fileName}`,
            data: artifact.blob
          });
        }
      }

      if (entries.length === 0) {
        showToast('Нет шаблонов для формирования ZIP-пакета этого сотрудника.', 'warning');
        return;
      }

      const zipBlob = await packageFilesAsZip(entries);
      const safeEmp = empName.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60);
      const zipName = `Пакет_ОТ_${safeEmp}_${formatIsoToDisplay(todayIso)}.zip`;
      portablePackageService.triggerBlobDownload(zipBlob, zipName);
      showToast(`Скачан пакет сотрудника «${zipName}» (${entries.length} файл.)`, 'success');
    } catch (error: any) {
      showToast(error?.message || 'Не удалось упаковать документы сотрудника в ZIP', 'error');
    } finally {
      setObligationsWorking(false);
    }
  };

  return {
    obligationsWorking,
    handleToggleModule,
    ensureEmployeePackage,
    handleUpdateEmployee,
    handleEnsureAllEmployeePackages,
    handleAddEmployee,
    handleRegisterEmployeeEvent,
    handleCompleteObligation,
    handleReopenObligation,
    handleGenerateObligationDocument,
    handleGenerateEmployeePackage,
    handleDownloadEmployeePackageZip
  };
}
