import React, { useEffect, useRef, useState } from 'react';
import { SyncStatus, Employee, Holiday, JornadaSettings, OfficialScheduleSnapshot, ProtectedDaysMap, AuditLogEntry } from '../types';
import { isEmployeeActiveOnDay, PLACEHOLDER_EMPLOYEE_ID } from '../constants';
import { Icon } from './Icon';
import { useDialog } from '../contexts/DialogContext';
import { apiStore, CloudEmployeeHistoryEntry } from '../src/gas-api';
import { STORAGE_KEYS } from '../src/infrastructure/storage/storageKeys';
import { markKeyDirty, updateGlobalSync } from '../hooks/useLocalStorage';
import { setKeyCloudStamp } from '../src/services/syncVersionControl';
import { toLocalISODate } from '../src/utils/date';
import { copyToClipboard } from '../src/utils/clipboard';
import { APPS_SCRIPT_CODE } from '../src/constants/appsScriptCode';
import {
  fetchCombinedRollingBackups,
  loadLocalRollingBackups,
  recordRollingBackup,
  RollingBackupSnapshot,
} from '../src/services/syncVersionControl';
import { computeEmployeeSaveDiffs, summarizeSaveDiffs } from '../src/services/saveChangeTracker';
import {
  buildPontoExportPayload,
  getDefaultPayrollClosingMonth,
  getPayrollPeriodDates,
} from '../src/utils/pontoExport';

interface DataManagerProps {
  syncStatus: SyncStatus;
  employees: Employee[];
  setEmployees: (val: Employee[] | ((prev: Employee[]) => Employee[])) => void;
  validatedMonths: Record<string, boolean>;
  setValidatedMonths: (val: Record<string, boolean> | ((prev: Record<string, boolean>) => Record<string, boolean>)) => void;
  officialSnapshots?: Record<string, OfficialScheduleSnapshot>;
  setOfficialSnapshots?: (val: Record<string, OfficialScheduleSnapshot> | ((prev: Record<string, OfficialScheduleSnapshot>) => Record<string, OfficialScheduleSnapshot>)) => void;
  jornadaSettings?: JornadaSettings;
  setJornadaSettings?: (val: JornadaSettings | ((prev: JornadaSettings) => JornadaSettings)) => void;
  customHolidays?: Holiday[];
  setCustomHolidays?: (val: Holiday[] | ((prev: Holiday[]) => Holiday[])) => void;
  deletedNationalHolidays?: string[];
  setDeletedNationalHolidays?: (val: string[] | ((prev: string[]) => string[])) => void;
  monthNotes?: Record<string, string>;
  setMonthNotes?: (val: Record<string, string> | ((prev: Record<string, string>) => Record<string, string>)) => void;
  trackingStartDate?: string;
  setTrackingStartDate?: (val: string | ((prev: string) => string)) => void;
  sectionAssignments?: Record<string, any>;
  setSectionAssignments?: (val: Record<string, any> | ((prev: Record<string, any>) => Record<string, any>)) => void;
  protectedDaysMap?: ProtectedDaysMap;
  setProtectedDaysMap?: (val: any) => void;
  auditLogs?: AuditLogEntry[];
  setAuditLogs?: (val: AuditLogEntry[] | ((prev: AuditLogEntry[]) => AuditLogEntry[])) => void;
  onExportScheduleCsv?: () => void;
  onClose: () => void;
  role: 'admin' | 'viewer';
}

export const DataManager: React.FC<DataManagerProps> = ({ 
  syncStatus, 
  employees, 
  setEmployees, 
  validatedMonths, 
  setValidatedMonths, 
  officialSnapshots,
  setOfficialSnapshots,
  jornadaSettings,
  setJornadaSettings,
  customHolidays,
  setCustomHolidays,
  deletedNationalHolidays,
  setDeletedNationalHolidays,
  monthNotes,
  setMonthNotes,
  trackingStartDate,
  setTrackingStartDate,
  sectionAssignments,
  setSectionAssignments,
  protectedDaysMap,
  setProtectedDaysMap,
  auditLogs,
  setAuditLogs,
  onExportScheduleCsv,
  onClose, 
  role 
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { showDialog } = useDialog();
  const [isUpdatingPass, setIsUpdatingPass] = useState(false);
  const [passForm, setPassForm] = useState({ role: 'admin' as 'admin' | 'viewer', currentAdminPassword: '', password: '' });
  const [pontoClosingMonth, setPontoClosingMonth] = useState<string>(() => getDefaultPayrollClosingMonth());
  const [rollingBackups, setRollingBackups] = useState<RollingBackupSnapshot[]>(() => loadLocalRollingBackups());
  const [isScanningHistory, setIsScanningHistory] = useState(false);
  const [cloudHistoryVersions, setCloudHistoryVersions] = useState<CloudEmployeeHistoryEntry[]>([]);
  const [rescuedCandidates, setRescuedCandidates] = useState<
    Array<{ employee: Employee; lastSeenLabel: string; source: string; monthCount: number }>
  >([]);
  const [historyScanNotice, setHistoryScanNotice] = useState<string>('');
  const [copiedAppsScript, setCopiedAppsScript] = useState(false);
  const [isMigratingRelational, setIsMigratingRelational] = useState(false);
  const [migrationStatusMsg, setMigrationStatusMsg] = useState<string>('');

  const handleRunRelationalMigration = async () => {
    setIsMigratingRelational(true);
    setMigrationStatusMsg('');
    try {
      const res = await apiStore.migrateRelational(employees);
      if (res.success) {
        const prefix = res.migratedNow
          ? 'Migração concluída agora!'
          : 'Abas relacionais já estão ativas e sincronizadas!';
        setMigrationStatusMsg(
          `${prefix} Aba "Colaboradores": ${res.totalEmployees ?? 0} cadastro(s) por ID • Aba "Escalas_Mensais": ${res.totalMonthRows ?? 0} mês(es)/colaborador.`
        );
      } else {
        setMigrationStatusMsg(res.error || 'Não foi possível verificar as abas relacionais.');
      }
    } finally {
      setIsMigratingRelational(false);
    }
  };

  const handleCopyUpdatedAppsScript = async () => {
    const ok = await copyToClipboard(APPS_SCRIPT_CODE);
    if (ok) {
      setCopiedAppsScript(true);
      setTimeout(() => setCopiedAppsScript(false), 3500);
    } else {
      await showDialog({
        title: 'Aviso',
        message: 'Não foi possível copiar automaticamente. Verifique as permissões da área de transferência.',
        type: 'alert',
      });
    }
  };

  const handleScanMissingEmployees = async () => {
    setIsScanningHistory(true);
    setHistoryScanNotice('');
    try {
      const [cloudHist, combinedBackups] = await Promise.all([
        apiStore.getHistory('riHappyEmployeesData'),
        fetchCombinedRollingBackups(),
      ]);
      setRollingBackups(combinedBackups);
      if (cloudHist.versions.length > 0) {
        setCloudHistoryVersions(cloudHist.versions);
      }

      const activeIds = new Set(
        employees
          .filter((e) => e.id !== PLACEHOLDER_EMPLOYEE_ID && !e.deletedAt)
          .map((e) => e.id)
      );
      const activeMatriculas = new Set(
        employees
          .filter((e) => e.id !== PLACEHOLDER_EMPLOYEE_ID && !e.deletedAt && e.matricula?.trim())
          .map((e) => e.matricula!.trim())
      );

      const candidateMap = new Map<
        string,
        { employee: Employee; lastSeenLabel: string; source: string; monthCount: number }
      >();

      const inspectSnapshot = (list: Employee[], seenLabel: string, source: string) => {
        if (!Array.isArray(list)) return;
        for (const emp of list) {
          if (!emp || !emp.id || emp.id === PLACEHOLDER_EMPLOYEE_ID || !emp.name) continue;
          const mat = emp.matricula?.trim();
          if (activeIds.has(emp.id) || (mat && activeMatriculas.has(mat))) continue;
          const dedupKey = mat ? `mat:${mat}` : `id:${emp.id}`;
          const monthCount = Object.keys(emp.shifts || {}).length;
          const existing = candidateMap.get(dedupKey);
          // Mantém a versão com mais meses de escala preservados (ou a primeira mais recente encontrada)
          if (!existing || monthCount > existing.monthCount) {
            candidateMap.set(dedupKey, {
              employee: { ...emp, deletedAt: undefined, deletedReason: undefined },
              lastSeenLabel: seenLabel,
              source,
              monthCount,
            });
          }
        }
      };

      for (const ver of cloudHist.versions) {
        const dtLabel = ver.updatedAt
          ? new Date(ver.updatedAt).toLocaleString('pt-BR')
          : 'Histórico da Planilha';
        inspectSnapshot(ver.employees as Employee[], dtLabel, ver.source);
      }

      for (const bkp of combinedBackups) {
        inspectSnapshot(bkp.employees, bkp.timestamp, 'Auto-Backup');
      }

      // Inclui também colaboradores atualmente na Lixeira local
      for (const emp of employees) {
        if (emp.id !== PLACEHOLDER_EMPLOYEE_ID && emp.deletedAt) {
          const dedupKey = emp.matricula?.trim() ? `mat:${emp.matricula.trim()}` : `id:${emp.id}`;
          if (!candidateMap.has(dedupKey)) {
            candidateMap.set(dedupKey, {
              employee: { ...emp, deletedAt: undefined, deletedReason: undefined },
              lastSeenLabel: emp.deletedAt.slice(0, 10),
              source: 'Lixeira Local',
              monthCount: Object.keys(emp.shifts || {}).length,
            });
          }
        }
      }

      const found = Array.from(candidateMap.values());
      setRescuedCandidates(found);

      if (cloudHist.legacyBackend) {
        setHistoryScanNotice(
          found.length > 0
            ? `Encontrados ${found.length} cadastro(s) nos backups! Dica: atualize o Código.gs v2.2 abaixo para vasculhar também todas as linhas antigas da aba Database da planilha.`
            : 'Nenhum colaborador ausente nos backups locais. Atualize o Código.gs v2.2 abaixo para liberar a leitura direta das linhas antigas da aba Database na planilha.'
        );
      } else {
        setHistoryScanNotice(
          found.length > 0
            ? `Encontrados ${found.length} colaborador(es) no histórico que não estão na equipe atual!`
            : `Varredura concluída (${cloudHist.versions.length} versões na planilha + ${combinedBackups.length} pontos de backup): nenhum colaborador faltando na equipe atual.`
        );
      }
    } finally {
      setIsScanningHistory(false);
    }
  };

  const handleRescueSingleCandidate = (empToRescue: Employee) => {
    recordRollingBackup({
      employees,
      reason: 'pre_restore',
      label: `Backup antes de resgatar ${empToRescue.name}`,
      syncToCloud: true,
    });
    setEmployees((prev) => {
      const cleanPrev = prev.filter((e) => e.id !== PLACEHOLDER_EMPLOYEE_ID);
      const idx = cleanPrev.findIndex(
        (e) =>
          e.id === empToRescue.id ||
          (Boolean(empToRescue.matricula?.trim()) && e.matricula?.trim() === empToRescue.matricula?.trim())
      );
      if (idx >= 0) {
        const copy = [...cleanPrev];
        copy[idx] = { ...empToRescue, deletedAt: undefined, deletedReason: undefined };
        return copy;
      }
      return [...cleanPrev, { ...empToRescue, deletedAt: undefined, deletedReason: undefined }];
    });
    setRescuedCandidates((prev) => prev.filter((c) => c.employee.id !== empToRescue.id));
  };

  const handleRescueAllCandidates = () => {
    if (rescuedCandidates.length === 0) return;
    recordRollingBackup({
      employees,
      reason: 'pre_restore',
      label: `Backup antes de resgatar ${rescuedCandidates.length} colaborador(es)`,
      syncToCloud: true,
    });
    setEmployees((prev) => {
      const next = [...prev.filter((e) => e.id !== PLACEHOLDER_EMPLOYEE_ID)];
      for (const item of rescuedCandidates) {
        const emp = { ...item.employee, deletedAt: undefined, deletedReason: undefined };
        const idx = next.findIndex(
          (e) =>
            e.id === emp.id ||
            (Boolean(emp.matricula?.trim()) && e.matricula?.trim() === emp.matricula?.trim())
        );
        if (idx >= 0) next[idx] = emp;
        else next.push(emp);
      }
      return next;
    });
    setRescuedCandidates([]);
  };

  useEffect(() => {
    let active = true;
    void fetchCombinedRollingBackups().then((list) => {
      if (active) setRollingBackups(list);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleRestoreRollingBackup = async (bkp: RollingBackupSnapshot) => {
    const diffs = computeEmployeeSaveDiffs(employees, bkp.employees);
    const pills = summarizeSaveDiffs(diffs);
    const summaryText =
      pills.length > 0
        ? `\n\nDiferenças que serão restauradas:\n• ${pills.join('\n• ')}`
        : '\n\nEste ponto de restauração possui o mesmo conteúdo da versão atual.';

    const confirmed = await showDialog({
      title: `Restaurar Versão #${bkp.versionHash.slice(0, 6)} (${bkp.timestamp})`,
      message: `Deseja restaurar a equipe/escala para este ponto salvo automaticamente? Um backup da versão atual será guardado antes da restauração.${summaryText}`,
      type: 'confirm',
      confirmText: 'Restaurar Agora',
      cancelText: 'Cancelar',
    });

    if (!confirmed) return;

    recordRollingBackup({
      employees,
      reason: 'pre_restore',
      label: `Backup automático antes de restaurar #${bkp.versionHash.slice(0, 6)}`,
      syncToCloud: true,
    });
    setEmployees(bkp.employees);
    setRollingBackups(loadLocalRollingBackups());
    await showDialog({
      title: 'Versão Restaurada',
      message: `A escala de ${bkp.timestamp} (#${bkp.versionHash.slice(0, 6)}) foi restaurada com sucesso!`,
      type: 'alert',
    });
  };

  const pontoPeriodPreview = (() => {
    const [yStr, mStr] = pontoClosingMonth.split('-');
    const y = parseInt(yStr, 10);
    const m = parseInt(mStr, 10);
    if (!y || !m) return null;
    const days = getPayrollPeriodDates(y, m);
    return {
      inicio: days[0]?.br || '',
      fim: days[days.length - 1]?.br || '',
      inicioISO: days[0]?.iso || '',
      fimISO: days[days.length - 1]?.iso || '',
    };
  })();

  const handleExportPontoSinergy = () => {
    const [yStr, mStr] = pontoClosingMonth.split('-');
    const y = parseInt(yStr, 10);
    const m = parseInt(mStr, 10);
    if (!y || !m) return;

    const payload = buildPontoExportPayload(employees, y, m);
    const dataStr = JSON.stringify(payload, null, 2);
    const dataBlob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(dataBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `escala_ponto_${payload.periodo.inicioISO}_a_${payload.periodo.fimISO}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportBackup = () => {
    const backupData = {
      system: "rhescala",
      version: "2.1",
      exportedAt: new Date().toISOString(),
      employees,
      validatedMonths,
      officialSnapshots,
      jornadaSettings,
      customHolidays,
      deletedNationalHolidays,
      monthNotes,
      trackingStartDate,
      sectionAssignments,
      protectedDaysMap,
      auditLogs
    };
    const dataStr = JSON.stringify(backupData, null, 2);
    const dataBlob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(dataBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `rhescala_backup_${toLocalISODate()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportSalesSchedule = () => {
    const escalas: Array<{ colaborador: string; data: string; posicao: string }> = [];

    employees.forEach(emp => {
      if (emp.id === PLACEHOLDER_EMPLOYEE_ID || emp.deletedAt || emp.status === 'inactive' || emp.isHidden) return;

      const keysSet = new Set<string>();
      if (emp.shifts) Object.keys(emp.shifts).forEach(k => keysSet.add(k));
      if (emp.tacticalPositions) Object.keys(emp.tacticalPositions).forEach(k => keysSet.add(k));

      keysSet.forEach(mKey => {
        const parts = mKey.split('-');
        if (parts.length !== 2) return;

        const shiftsArr = emp.shifts?.[mKey] || [];
        const tactArr = emp.tacticalPositions?.[mKey] || [];
        const maxDays = Math.max(shiftsArr.length, tactArr.length);

        for (let d = 1; d <= maxDays; d++) {
          const idx = d - 1;
          const dayStr = String(d).padStart(2, '0');
          const fullDate = `${mKey}-${dayStr}`;

          const tactPos = tactArr[idx];
          const shiftVal = shiftsArr[idx];

          let pos = 'NONE';
          if (!isEmployeeActiveOnDay(emp, fullDate, mKey, idx) || shiftVal === 'N/A') {
            pos = 'N/A';
          } else if (tactPos && typeof tactPos === 'string' && tactPos.trim()) {
            pos = tactPos.trim();
          } else if (shiftVal && typeof shiftVal === 'string' && shiftVal.trim()) {
            pos = shiftVal.trim();
          }

          escalas.push({
            colaborador: emp.name,
            data: fullDate,
            posicao: pos
          });
        }
      });
    });

    const exportData = {
      system: "rhescala",
      version: "1.0",
      exportedAt: new Date().toISOString(),
      escalas
    };

    const dataStr = JSON.stringify(exportData, null, 2);
    const dataBlob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(dataBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `escala_vendas_${toLocalISODate()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (role !== 'admin') return;
    const file = event.target.files?.[0];
    if (!file) return;

    const maxBytes = 10 * 1024 * 1024; // 10 MB
    if (file.size > maxBytes || !file.name.toLowerCase().endsWith('.json')) {
      showDialog({
        title: 'Arquivo Inválido',
        message: 'Selecione um arquivo .json válido com tamanho máximo de 10 MB.',
        type: 'alert'
      });
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const importedData = JSON.parse(e.target?.result as string);
        const empList = Array.isArray(importedData) ? importedData : importedData?.employees;
        const hasValidEmployees =
          Array.isArray(empList) &&
          empList.every(
            (emp: unknown) =>
              emp &&
              typeof emp === 'object' &&
              typeof (emp as Employee).id === 'string' &&
              typeof (emp as Employee).name === 'string'
          );

        if (hasValidEmployees) {
          const confirm = await showDialog({
            title: 'Importar Backup',
            message: 'Atenção: Isso irá substituir a escala e configurações pelos dados do arquivo. Deseja continuar?',
            type: 'confirm'
          });

          if (confirm) {
            const entriesToPersist: Array<{ key: string; value: unknown; allowShrink?: boolean; apply: () => void }> = [];

            if (importedData.employees && Array.isArray(importedData.employees)) {
              entriesToPersist.push({
                key: STORAGE_KEYS.employees,
                value: importedData.employees,
                allowShrink: true,
                apply: () => setEmployees(importedData.employees),
              });
              if (importedData.validatedMonths && setValidatedMonths) {
                entriesToPersist.push({
                  key: STORAGE_KEYS.validatedMonths,
                  value: importedData.validatedMonths,
                  apply: () => setValidatedMonths(importedData.validatedMonths),
                });
              }
              if (importedData.officialSnapshots && setOfficialSnapshots) {
                entriesToPersist.push({
                  key: STORAGE_KEYS.officialSnapshots,
                  value: importedData.officialSnapshots,
                  apply: () => setOfficialSnapshots(importedData.officialSnapshots),
                });
              }
              if (importedData.jornadaSettings && setJornadaSettings) {
                entriesToPersist.push({
                  key: STORAGE_KEYS.jornadaSettings,
                  value: importedData.jornadaSettings,
                  apply: () => setJornadaSettings(importedData.jornadaSettings),
                });
              }
              if (importedData.customHolidays && setCustomHolidays) {
                entriesToPersist.push({
                  key: STORAGE_KEYS.customHolidays,
                  value: importedData.customHolidays,
                  apply: () => setCustomHolidays(importedData.customHolidays),
                });
              }
              if (importedData.deletedNationalHolidays && setDeletedNationalHolidays) {
                entriesToPersist.push({
                  key: STORAGE_KEYS.deletedNationalHolidays,
                  value: importedData.deletedNationalHolidays,
                  apply: () => setDeletedNationalHolidays(importedData.deletedNationalHolidays),
                });
              }
              if (importedData.monthNotes && setMonthNotes) {
                entriesToPersist.push({
                  key: STORAGE_KEYS.monthNotes,
                  value: importedData.monthNotes,
                  apply: () => setMonthNotes(importedData.monthNotes),
                });
              }
              if (importedData.trackingStartDate && setTrackingStartDate) {
                entriesToPersist.push({
                  key: STORAGE_KEYS.trackingStart,
                  value: importedData.trackingStartDate,
                  apply: () => setTrackingStartDate(importedData.trackingStartDate),
                });
              }
              if (importedData.sectionAssignments && setSectionAssignments) {
                entriesToPersist.push({
                  key: STORAGE_KEYS.sectionAssignments,
                  value: importedData.sectionAssignments,
                  apply: () => setSectionAssignments(importedData.sectionAssignments),
                });
              }
              if (importedData.protectedDaysMap && setProtectedDaysMap) {
                entriesToPersist.push({
                  key: STORAGE_KEYS.protectedDays,
                  value: importedData.protectedDaysMap,
                  apply: () => setProtectedDaysMap(importedData.protectedDaysMap),
                });
              }
              if (importedData.auditLogs && setAuditLogs) {
                entriesToPersist.push({
                  key: STORAGE_KEYS.auditLogs,
                  value: importedData.auditLogs,
                  apply: () => setAuditLogs(importedData.auditLogs),
                });
              }
            } else if (Array.isArray(importedData)) {
              entriesToPersist.push({
                key: STORAGE_KEYS.employees,
                value: importedData,
                allowShrink: true,
                apply: () => setEmployees(importedData),
              });
            }

            updateGlobalSync('syncing', STORAGE_KEYS.employees, 'Gravando Backup na Planilha...', false);
            const failedKeys: string[] = [];
            for (const entry of entriesToPersist) {
              try {
                await apiStore.set(
                  entry.key,
                  entry.value,
                  entry.allowShrink ? { allowShrink: true, forceFullSync: true } : undefined
                );
                setKeyCloudStamp(entry.key, JSON.stringify(entry.value));
                markKeyDirty(entry.key, false);
                window.dispatchEvent(new CustomEvent('sync-external-cloud-commit', {
                  detail: { key: entry.key, value: entry.value }
                }));
                entry.apply();
              } catch (saveErr) {
                console.error(`Falha ao gravar ${entry.key} do backup na nuvem:`, saveErr);
                failedKeys.push(entry.key);
              }
            }

            if (failedKeys.length > 0) {
              updateGlobalSync('error', failedKeys[0], `Falha em ${failedKeys.length} chave(s) do backup`, false);
              await showDialog({
                title: 'Aviso na Restauração',
                message: `Alguns itens não puderam ser gravados na planilha (${failedKeys.join(', ')}). Verifique a conexão e tente novamente.`,
              });
            } else {
              updateGlobalSync('synced', STORAGE_KEYS.employees, 'Backup Salvo na Planilha', false);
              await showDialog({
                title: 'Sucesso',
                message: 'Backup restaurado e gravado diretamente na planilha Google com sucesso!',
              });
            }
          }
        } else {
          throw new Error('Formato inválido');
        }
      } catch (err) {
        await showDialog({ title: 'Erro', message: 'Falha ao ler o arquivo de backup. Verifique se o arquivo é válido.' });
      }
      if (fileInputRef.current) fileInputRef.current.value = '';
    };
    reader.readAsText(file);
  };

  const handleUpdatePassword = async () => {
    if (role !== 'admin' || !passForm.password || !passForm.currentAdminPassword) return;
    
    const confirm = await showDialog({
      title: 'Alterar Senha',
      message: `Deseja realmente alterar a senha de ${passForm.role === 'admin' ? 'Administrador' : 'Visualizador'}?`,
      type: 'confirm'
    });

    if (!confirm) return;

    setIsUpdatingPass(true);
    try {
      const result = await apiStore.updatePassword(passForm.role, passForm.password, passForm.currentAdminPassword);
      if (result.success) {
        await showDialog({ title: 'Sucesso', message: 'Senha atualizada na planilha com sucesso!' });
        setPassForm({ ...passForm, currentAdminPassword: '', password: '' });
      } else {
        await showDialog({ title: 'Erro', message: result.error || 'Falha ao atualizar senha.' });
      }
    } catch (err) {
      await showDialog({ title: 'Erro', message: 'Erro de conexão.' });
    } finally {
      setIsUpdatingPass(false);
    }
  };

  const getStatusColor = (state: string) => {
    if (state === 'synced') return 'text-emerald-500 bg-emerald-100 dark:bg-emerald-900/30';
    if (state === 'syncing') return 'text-blue-500 bg-blue-100 dark:bg-blue-900/30';
    if (state === 'error') return 'text-red-500 bg-red-100 dark:bg-red-900/30';
    return 'text-slate-500 bg-slate-100 dark:bg-slate-800';
  };

  return (
    <div className="bg-white dark:bg-slate-900 p-8 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xl max-w-4xl mx-auto mt-6 animate-fade-in overflow-y-auto max-h-[85vh] custom-scrollbar">
      <div className="flex justify-between items-center mb-8 pb-6 border-b border-slate-100 dark:border-slate-800">
        <div>
          <h2 className="text-2xl font-black uppercase text-slate-800 dark:text-slate-100">Gerenciamento do Sistema</h2>
          <p className="text-sm font-bold text-slate-400 mt-1">Nuvem, Backups e Segurança</p>
        </div>
        <button onClick={onClose} className="px-6 py-2 bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl font-bold uppercase text-xs tracking-widest transition-colors">
          Voltar
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {/* Lado Esquerdo: Status e Segurança */}
        <div className="space-y-6">
          <div className="bg-slate-50 dark:bg-slate-800/50 p-6 rounded-2xl border border-slate-100 dark:border-slate-800">
            <h3 className="text-[11px] font-black text-slate-400 uppercase tracking-widest mb-4">Status do Banco de Dados</h3>
            <div className="flex items-center gap-4">
              <div className={`w-14 h-14 rounded-2xl flex items-center justify-center ${getStatusColor(syncStatus.state)}`}>
                <Icon name={syncStatus.state === 'synced' ? 'cloud_done' : syncStatus.state === 'syncing' ? 'cloud_sync' : syncStatus.state === 'error' ? 'cloud_off' : 'cloud'} className="text-3xl" />
              </div>
              <div>
                <p className="text-lg font-black text-slate-800 dark:text-slate-100 capitalize">
                  {syncStatus.state === 'synced' ? 'Sincronizado' : syncStatus.state === 'syncing' ? 'Sincronizando...' : syncStatus.state === 'error' ? 'Erro de Conexão' : 'Aguardando'}
                </p>
                <p className="text-xs font-bold text-slate-500 mt-1">Última atualização: {syncStatus.lastSync || 'Desconhecida'}</p>
              </div>
            </div>
          </div>

          {/* Gerenciamento de Senhas - Apenas Admin */}
          {role === 'admin' && (
            <div className="bg-slate-900 dark:bg-slate-950 p-6 rounded-2xl border border-slate-800 shadow-inner">
              <h3 className="text-[11px] font-black text-orange-500 uppercase tracking-widest mb-4">Configurações de Acesso</h3>
              <p className="text-[11px] text-slate-400 mb-4 font-medium">Altere as senhas armazenadas na sua planilha Google.</p>
              
              <div className="space-y-4">
                <div className="flex bg-slate-800 rounded-xl p-1">
                  <button 
                    onClick={() => setPassForm({...passForm, role: 'admin'})}
                    className={`flex-1 py-2 text-[11px] font-black uppercase tracking-widest rounded-lg transition-all ${passForm.role === 'admin' ? 'bg-orange-500 text-white shadow-lg' : 'text-slate-500 hover:text-slate-300'}`}
                  >
                    Admin
                  </button>
                  <button 
                    onClick={() => setPassForm({...passForm, role: 'viewer'})}
                    className={`flex-1 py-2 text-[11px] font-black uppercase tracking-widest rounded-lg transition-all ${passForm.role === 'viewer' ? 'bg-orange-500 text-white shadow-lg' : 'text-slate-500 hover:text-slate-300'}`}
                  >
                    Viewer
                  </button>
                </div>
                
                <div className="relative">
                  <input 
                    type="password" 
                    placeholder="Senha Atual de Admin"
                    value={passForm.currentAdminPassword}
                    onChange={(e) => setPassForm({...passForm, currentAdminPassword: e.target.value})}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl p-3 text-white text-sm font-bold outline-none focus:border-orange-500 transition-colors"
                  />
                </div>

                <div className="relative">
                  <input 
                    type="password" 
                    placeholder="Nova Senha (mín. 4 caracteres)"
                    value={passForm.password}
                    onChange={(e) => setPassForm({...passForm, password: e.target.value})}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl p-3 text-white text-sm font-bold outline-none focus:border-orange-500 transition-colors"
                  />
                </div>

                <button 
                  onClick={handleUpdatePassword}
                  disabled={isUpdatingPass || !passForm.password || !passForm.currentAdminPassword}
                  className="w-full py-3 bg-white text-slate-900 rounded-xl font-black uppercase text-[11px] tracking-widest hover:scale-[1.02] active:scale-[0.98] transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isUpdatingPass ? (
                    <div className="w-4 h-4 border-2 border-slate-300 border-t-slate-900 rounded-full animate-spin" />
                  ) : 'Atualizar na Planilha'}
                </button>
                
                <p className="text-[11px] text-slate-500 text-center italic mt-2">As senhas são armazenadas com hash criptográfico (SHA-256 + salt) na aba "Config".</p>
              </div>
            </div>
          )}
        </div>

        {/* Lado Direito: Histórico e Backup */}
        <div className="space-y-6">
          <div className="bg-slate-50 dark:bg-slate-800/50 p-6 rounded-2xl border border-slate-100 dark:border-slate-800">
            <h3 className="text-[11px] font-black text-slate-400 uppercase tracking-widest mb-4">Arquivos e Backups</h3>
            <div className="flex flex-col gap-3">
              <button onClick={handleExportBackup} className="flex items-center justify-center gap-2 w-full py-3 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl font-bold uppercase text-[11px] tracking-widest transition-colors shadow-sm">
                <Icon name="download" className="text-base" />
                Backup Local (.json)
              </button>
              <button onClick={handleExportSalesSchedule} className="flex items-center justify-center gap-2 w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold uppercase text-[11px] tracking-widest transition-colors shadow-sm">
                <Icon name="analytics" className="text-base" />
                Exportar Escala para Vendas (.json)
              </button>

              {/* Exportação de Conferência de Ponto (SinergyRH / Tampermonkey) */}
              <div className="p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800/60 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <Icon name="schedule" className="text-base text-teal-600 dark:text-teal-400" />
                    <span className="text-[11px] font-black uppercase tracking-wider text-teal-800 dark:text-teal-300">
                      Conferência de Ponto (16 a 15)
                    </span>
                  </div>
                  <input
                    type="month"
                    aria-label="Mês de fechamento da folha"
                    value={pontoClosingMonth}
                    onChange={(e) => setPontoClosingMonth(e.target.value)}
                    className="bg-white dark:bg-slate-900 border border-teal-200 dark:border-teal-700 rounded-lg px-2 py-1 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
                {pontoPeriodPreview && (
                  <p className="text-[11px] font-bold text-teal-700/80 dark:text-teal-300/80">
                    Período da folha: <strong>{pontoPeriodPreview.inicio}</strong> até <strong>{pontoPeriodPreview.fim}</strong>
                  </p>
                )}
                <button
                  onClick={handleExportPontoSinergy}
                  disabled={!pontoPeriodPreview}
                  className="flex items-center justify-center gap-2 w-full py-2.5 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white rounded-xl font-bold uppercase text-[11px] tracking-widest transition-colors shadow-sm"
                >
                  <Icon name="fact_check" className="text-base" />
                  Exportar Ponto SinergyRH (.json)
                </button>
              </div>
              
              {onExportScheduleCsv && (
                <button onClick={onExportScheduleCsv} className="flex items-center justify-center gap-2 w-full py-3 bg-slate-900 hover:bg-black dark:bg-zinc-800 dark:hover:bg-zinc-700 text-white rounded-xl font-bold uppercase text-[11px] tracking-widest transition-all shadow-sm group">
                  <Icon name="table_view" className="text-base text-emerald-400 group-hover:scale-110 transition-transform" />
                  Salvar Escala em CSV (.csv)
                </button>
              )}
              
              <button onClick={() => fileInputRef.current?.click()} className="flex items-center justify-center gap-2 w-full py-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-orange-500 text-slate-700 dark:text-slate-300 rounded-xl font-bold uppercase text-[11px] tracking-widest transition-all shadow-sm">
                <Icon name="upload" className="text-base" />
                Restaurar Backup
              </button>
              <input type="file" accept=".json" ref={fileInputRef} onChange={handleImportBackup} className="hidden" />

              <div className="h-px bg-slate-100 dark:bg-slate-800 my-2" />
              
              <button 
                onClick={async () => {
                  const confirm = await showDialog({
                    title: 'Limpar Mural',
                    message: 'Isso irá apagar TODOS os pedidos/recados de todos os colaboradores. Deseja continuar?',
                    type: 'confirm'
                  });
                  if (confirm) {
                    setEmployees(prev => prev.map(emp => ({ ...emp, requests: [] })));
                    await showDialog({ title: 'Sucesso', message: 'Mural de pedidos limpo!' });
                  }
                }}
                className="flex items-center justify-center gap-2 w-full py-2.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/10 rounded-xl font-bold uppercase text-[11px] tracking-widest transition-all"
              >
                <Icon name="delete_sweep" className="text-base" />
                Limpar Todos os Pedidos
              </button>

              <button 
                onClick={async () => {
                  const confirm = await showDialog({
                    title: 'Otimizar Nuvem',
                    message: 'Isso irá limpar linhas antigas excedentes na sua planilha, preservando com segurança as últimas 10 versões de backup da escala. Deseja continuar?',
                    type: 'confirm'
                  });
                  if (confirm) {
                    try {
                      const res = await apiStore.vacuum();
                      if (res.success) {
                        await showDialog({ title: 'Sucesso', message: `Otimização concluída! Foram removidas ${res.removedRows} versões antigas.` });
                      } else {
                        throw new Error(res.error);
                      }
                    } catch (e) {
                      await showDialog({ title: 'Erro', message: 'Falha na otimização da nuvem.' });
                    }
                  }
                }}
                className="flex items-center justify-center gap-2 w-full py-2.5 text-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-900/10 rounded-xl font-bold uppercase text-[11px] tracking-widest transition-all"
              >
                <Icon name="auto_fix_high" className="text-base" />
                Otimizar Planilha (Nuvem)
              </button>
            </div>
          </div>

          {/* Resgate de Colaboradores Sumidos + Código Blindado v2.2 da Planilha */}
          {role === 'admin' && (
            <div className="bg-amber-50/70 dark:bg-amber-950/20 p-6 rounded-2xl border border-amber-200 dark:border-amber-900/50 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-xs font-black text-amber-900 dark:text-amber-200 uppercase tracking-wider flex items-center gap-1.5">
                    <Icon name="person_search" className="text-base text-amber-600 dark:text-amber-400" />
                    Resgate de Colaboradores & Blindagem da Planilha
                  </h3>
                  <p className="text-xs text-amber-800/80 dark:text-amber-300/80 mt-1">
                    Vasculha linhas anteriores da aba <code>Database</code>, cofre <code>Vault_Snapshots</code> e backups automáticos para recuperar qualquer cadastro que tenha sumido sem perder as edições atuais.
                  </p>
                </div>
              </div>

              <button
                type="button"
                data-testid="scan-missing-employees-btn"
                onClick={handleScanMissingEmployees}
                disabled={isScanningHistory}
                className="w-full py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-colors shadow-sm"
              >
                <Icon name="manage_search" className="text-base" />
                {isScanningHistory
                  ? 'Vasculhando Histórico da Planilha...'
                  : 'Vasculhar Planilha por Colaboradores Sumidos'}
              </button>

              {historyScanNotice && (
                <p className="text-xs font-semibold text-amber-900 dark:text-amber-200 bg-white/80 dark:bg-slate-900/70 p-3 rounded-xl border border-amber-200/70 dark:border-amber-800/60">
                  {historyScanNotice}
                </p>
              )}

              {rescuedCandidates.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-900 dark:text-amber-200">
                      Encontrados para resgate ({rescuedCandidates.length})
                    </span>
                    {rescuedCandidates.length > 1 && (
                      <button
                        type="button"
                        onClick={handleRescueAllCandidates}
                        className="text-xs font-black text-emerald-700 dark:text-emerald-300 hover:underline"
                      >
                        Resgatar Todos ({rescuedCandidates.length})
                      </button>
                    )}
                  </div>
                  <div className="max-h-48 overflow-y-auto custom-scrollbar space-y-2 pr-1">
                    {rescuedCandidates.map(({ employee: cand, lastSeenLabel, source, monthCount }) => (
                      <div
                        key={cand.id}
                        className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-amber-200 dark:border-amber-800/60 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                            {cand.name} {cand.matricula ? `• Mat. ${cand.matricula}` : ''}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {cand.cargo || 'Colaborador'} • {monthCount} mês(es) de escala • {source} ({lastSeenLabel})
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRescueSingleCandidate(cand)}
                          className="shrink-0 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
                        >
                          Resgatar
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {cloudHistoryVersions.length > 0 && (
                <details className="text-xs">
                  <summary className="cursor-pointer font-bold text-amber-800 dark:text-amber-300">
                    Ver versões históricas gravadas na Planilha ({cloudHistoryVersions.length})
                  </summary>
                  <div className="mt-2 max-h-40 overflow-y-auto custom-scrollbar space-y-1.5 pr-1">
                    {cloudHistoryVersions.map((ver) => (
                      <div
                        key={`${ver.source}-${ver.hash}`}
                        className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <span className="font-bold text-slate-700 dark:text-slate-200">
                            {ver.updatedAt ? new Date(ver.updatedAt).toLocaleString('pt-BR') : 'Sem data'}
                          </span>
                          <span className="ml-1.5 text-[11px] text-slate-500">
                            • {ver.employeeCount} colab. ({ver.source})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            handleRestoreRollingBackup({
                              id: `cloud-${ver.hash}`,
                              timestamp: ver.updatedAt
                                ? new Date(ver.updatedAt).toLocaleString('pt-BR')
                                : 'Planilha',
                              isoTimestamp: ver.updatedAt || new Date().toISOString(),
                              versionHash: ver.hash,
                              reason: 'manual_checkpoint',
                              label: `Histórico direto da aba ${ver.source}`,
                              employeeCount: ver.employeeCount,
                              employees: ver.employees as Employee[],
                            })
                          }
                          className="shrink-0 px-2.5 py-1 rounded bg-orange-500 hover:bg-orange-600 text-white text-[11px] font-bold"
                        >
                          Restaurar
                        </button>
                      </div>
                    ))}
                  </div>
                </details>
              )}

              <div className="pt-3 border-t border-amber-200/70 dark:border-amber-800/60 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-bold text-amber-950 dark:text-amber-100">
                    Banco Relacional por ID na Planilha (Código.gs v3.0)
                  </span>
                  <button
                    type="button"
                    data-testid="copy-apps-script-v30-btn"
                    onClick={handleCopyUpdatedAppsScript}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-black dark:bg-zinc-800 dark:hover:bg-zinc-700 text-white text-xs font-bold flex items-center gap-1.5 transition-colors"
                  >
                    <Icon name={copiedAppsScript ? 'check' : 'content_copy'} className="text-sm text-emerald-400" />
                    <span>{copiedAppsScript ? 'Código v3.0 Copiado!' : '1. Copiar Código.gs v3.0'}</span>
                  </button>
                </div>
                <p className="text-[11px] text-amber-900/80 dark:text-amber-300/80 leading-relaxed">
                  Separa o JSON único nas abas <strong>Colaboradores</strong> (1 linha por ID) e <strong>Escalas_Mensais</strong> (1 linha por Mês + ID), eliminando o limite de 50.000 caracteres e impedindo sobrescritas entre colegas.
                </p>
                <button
                  type="button"
                  data-testid="migrate-relational-sheets-btn"
                  onClick={handleRunRelationalMigration}
                  disabled={isMigratingRelational}
                  className="w-full py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-colors shadow-sm"
                >
                  <Icon name="table_chart" className="text-base" />
                  {isMigratingRelational
                    ? 'Estruturando Abas na Planilha...'
                    : '2. Criar / Migrar Abas Colaboradores e Escalas_Mensais'}
                </button>
                {migrationStatusMsg && (
                  <p
                    data-testid="migration-status-msg"
                    className="text-xs font-semibold text-emerald-950 dark:text-emerald-200 bg-emerald-50/90 dark:bg-emerald-950/40 p-2.5 rounded-xl border border-emerald-300/80 dark:border-emerald-800/60"
                  >
                    {migrationStatusMsg}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Cofre de Pontos de Restauração Automáticos (Últimas Versões Reversíveis) */}
          <div className="bg-slate-50 dark:bg-slate-800/50 p-6 rounded-2xl border border-slate-100 dark:border-slate-800 flex flex-col max-h-[300px]">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="text-[11px] font-black text-slate-400 uppercase tracking-widest">
                Pontos de Restauração ({rollingBackups.length})
              </h3>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300">
                Auto-Backup Ativo
              </span>
            </div>
            <div className="flex-1 overflow-y-auto custom-scrollbar pr-2 space-y-2.5">
              {rollingBackups.length > 0 ? (
                rollingBackups.map((bkp) => (
                  <div
                    key={bkp.id}
                    className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shadow-sm"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] font-black text-slate-800 dark:text-slate-100">
                          {bkp.timestamp}
                        </span>
                        <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          #{bkp.versionHash.slice(0, 6)}
                        </span>
                        <span className="text-[10px] font-bold text-slate-400">
                          • {bkp.employeeCount} colab.
                        </span>
                      </div>
                      <p className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {bkp.label}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRestoreRollingBackup(bkp)}
                      className="shrink-0 px-2.5 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-[10px] font-black uppercase tracking-wider transition-colors"
                    >
                      Restaurar
                    </button>
                  </div>
                ))
              ) : (
                <div className="text-center py-6">
                  <Icon name="restore" className="text-3xl text-slate-300 dark:text-slate-700 mb-1.5" />
                  <p className="text-[11px] font-bold text-slate-400">
                    Os próximos salvamentos criarão pontos reversíveis automaticamente aqui.
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/50 p-6 rounded-2xl border border-slate-100 dark:border-slate-800 flex flex-col max-h-[300px]">
            <h3 className="text-[11px] font-black text-slate-400 uppercase tracking-widest mb-4">Histórico de Sincronização</h3>
            <div className="flex-1 overflow-y-auto custom-scrollbar pr-2 space-y-3">
              {syncStatus.history && syncStatus.history.length > 0 ? (
                syncStatus.history.map((log, idx) => (
                  <div key={idx} className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-100 dark:border-slate-800 flex items-start gap-3 shadow-sm">
                    <div className={`mt-0.5 p-1 rounded-lg ${getStatusColor(log.state)}`}>
                      <Icon name={log.state === 'synced' ? 'check_circle' : log.state === 'error' ? 'error' : 'sync'} className="text-sm" />
                    </div>
                    <div>
                      <p className="text-[11px] font-black text-slate-700 dark:text-slate-200">{log.message || 'Sincronização'}</p>
                      <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mt-0.5">{log.timestamp}</p>
                    </div>
                  </div>
                ))
              ) : (
                <div className="text-center py-10">
                  <Icon name="history" className="text-4xl text-slate-300 dark:text-slate-700 mb-2" />
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-widest">Vazio</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

