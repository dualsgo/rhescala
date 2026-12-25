import React, { useEffect, useRef, useState } from 'react';
import { SyncStatus, Employee, Holiday, JornadaSettings, OfficialScheduleSnapshot, ProtectedDaysMap, AuditLogEntry } from '../types';
import { isEmployeeActiveOnDay } from '../constants';
import { Icon } from './Icon';
import { useDialog } from '../contexts/DialogContext';
import { apiStore } from '../src/gas-api';
import { toLocalISODate } from '../src/utils/date';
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
      if (emp.status === 'inactive' || emp.isHidden) return;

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
            if (importedData.employees && Array.isArray(importedData.employees)) {
              setEmployees(importedData.employees);
              if (importedData.validatedMonths && setValidatedMonths) {
                setValidatedMonths(importedData.validatedMonths);
              }
              if (importedData.officialSnapshots && setOfficialSnapshots) {
                setOfficialSnapshots(importedData.officialSnapshots);
              }
              if (importedData.jornadaSettings && setJornadaSettings) {
                setJornadaSettings(importedData.jornadaSettings);
              }
              if (importedData.customHolidays && setCustomHolidays) {
                setCustomHolidays(importedData.customHolidays);
              }
              if (importedData.deletedNationalHolidays && setDeletedNationalHolidays) {
                setDeletedNationalHolidays(importedData.deletedNationalHolidays);
              }
              if (importedData.monthNotes && setMonthNotes) {
                setMonthNotes(importedData.monthNotes);
              }
              if (importedData.trackingStartDate && setTrackingStartDate) {
                setTrackingStartDate(importedData.trackingStartDate);
              }
              if (importedData.sectionAssignments && setSectionAssignments) {
                setSectionAssignments(importedData.sectionAssignments);
              }
              if (importedData.protectedDaysMap && setProtectedDaysMap) {
                setProtectedDaysMap(importedData.protectedDaysMap);
              }
              if (importedData.auditLogs && setAuditLogs) {
                setAuditLogs(importedData.auditLogs);
              }
            } else if (Array.isArray(importedData)) {
              // Legacy support for older backups that only had the employees array
              setEmployees(importedData);
            }
            await showDialog({ title: 'Sucesso', message: 'Backup restaurado com sucesso!' });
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

