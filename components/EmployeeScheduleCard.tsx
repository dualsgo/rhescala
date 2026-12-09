
import React from 'react';
import { Employee, MonthYear, Holiday, ShiftType, AuditLogEntry } from '../types';
import { Icon } from './Icon';
import { HolidayCredit } from '../hooks/useHolidayCredits';
import { isWorkingShift, resolveEffectiveShift } from '../src/engine/shifts/shift-predicates';
import { getMondayWeekSlotsForMonth, formatDayMonth } from '../src/engine/config/monday-weeks';
import { getEmployeeCycleMetrics } from '../src/engine/audit/schedule-intelligence';
import { buildHolidaySet, getShortName, isEmployeeActiveInMonth } from '../constants';
import { addDaysToISODate, getDaysInMonthKey } from '../src/utils/date';
import {
  getEmployeeAtestados,
  getAtestadoOnDate,
  getAtestadoDurationDays,
  buildAddAtestadoUpdate,
  buildRemoveAtestadoUpdate,
  buildClearAllAtestadosUpdate,
} from '../src/utils/atestado';
import { useDialog } from '../contexts/DialogContext';

interface EmployeeScheduleCardProps {
  employees?: Employee[];
  employee: Employee;
  currentMY: MonthYear;
  customHolidays: Holiday[];
  holidayCredits: HolidayCredit[];
  onUpdateEmployee?: (empId: string, data: Partial<Employee>) => void;
  isAdmin?: boolean;
  isValidated?: boolean;
  onClose: () => void;
  onLockSession?: () => void;
  initialTab?: 'mes' | 'atual' | 'pedidos' | 'atestado' | 'historico';
  initialDate?: string;
  auditLogs?: AuditLogEntry[];
  onEditEmployeeData?: (empId: string) => void;
  onOpenPresetForEmployee?: (empId: string) => void;
}

export const EmployeeScheduleCard: React.FC<EmployeeScheduleCardProps> = ({
  employees,
  employee,
  currentMY,
  customHolidays,
  holidayCredits,
  onUpdateEmployee,
  isAdmin,
  isValidated,
  onClose,
  onLockSession,
  initialTab = 'mes',
  initialDate,
  auditLogs = [],
  onEditEmployeeData,
  onOpenPresetForEmployee,
}) => {
  const { showDialog } = useDialog();
  const [newRequest, setNewRequest] = React.useState('');
  const [selectedRequestDate, setSelectedRequestDate] = React.useState('');
  const [showSubmitFeedback, setShowSubmitFeedback] = React.useState(false);
  const effectiveInitialTab = (!isAdmin && initialTab === 'atestado') ? 'mes' : initialTab;
  const [activeTab, setActiveTab] = React.useState<'mes' | 'atual' | 'pedidos' | 'atestado' | 'historico'>(effectiveInitialTab);
  const [requestType, setRequestType] = React.useState<'folga_aviso' | 'troca_turno'>('folga_aviso');
  const [targetEmployeeId, setTargetEmployeeId] = React.useState('');

  const [atestadoStartInput, setAtestadoStartInput] = React.useState(initialDate || '');
  const [atestadoDurationInput, setAtestadoDurationInput] = React.useState<number>(1);
  const [atestadoSaveFeedback, setAtestadoSaveFeedback] = React.useState(false);

  React.useEffect(() => {
    if (initialTab) {
      setActiveTab((!isAdmin && initialTab === 'atestado') ? 'mes' : initialTab);
    }
  }, [initialTab, isAdmin]);

  React.useEffect(() => {
    setAtestadoStartInput(initialDate || '');
    setAtestadoDurationInput(1);
  }, [employee.id, initialDate]);

  const addDaysStr = (dateStr: string, days: number): string => addDaysToISODate(dateStr, days);

  const handleSaveAtestado = () => {
    if (!onUpdateEmployee || !atestadoStartInput || atestadoDurationInput <= 0) return;
    onUpdateEmployee(employee.id, buildAddAtestadoUpdate(employee, atestadoStartInput, atestadoDurationInput));
    setAtestadoStartInput('');
    setAtestadoDurationInput(1);
    setAtestadoSaveFeedback(true);
    setTimeout(() => setAtestadoSaveFeedback(false), 3000);
  };

  const handleClearAtestado = () => {
    if (!onUpdateEmployee) return;
    onUpdateEmployee(employee.id, buildClearAllAtestadosUpdate(employee));
    setAtestadoStartInput('');
    setAtestadoDurationInput(1);
    setAtestadoSaveFeedback(true);
    setTimeout(() => setAtestadoSaveFeedback(false), 3000);
  };

  const monthKey = `${currentMY.year}-${String(currentMY.month + 1).padStart(2, '0')}`;
  const daysInMonth = new Date(currentMY.year, currentMY.month + 1, 0).getDate();
  const holidaySet = buildHolidaySet(currentMY.year, customHolidays);

  const shifts = (employee.shifts || {})[monthKey] || [];
  const hours = (employee.dailyHours || {})[monthKey] || [];

  const months = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

  const pendingCredits = holidayCredits.filter(c => c.status === 'pending');
  const scheduledCredits = holidayCredits.filter(c => c.status === 'scheduled');

  const myAuditLogs = React.useMemo(() => {
    if (!auditLogs || auditLogs.length === 0) return [];
    return auditLogs
      .filter(log => log.empId === employee.id)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [auditLogs, employee.id]);

  const [isClosingModal, setIsClosingModal] = React.useState(false);
  const [isLockingSession, setIsLockingSession] = React.useState(false);

  const handleAnimatedClose = React.useCallback(() => {
    if (isClosingModal) return;
    setIsClosingModal(true);
    window.setTimeout(() => {
      onClose();
    }, 150);
  }, [isClosingModal, onClose]);

  const handleAnimatedLock = React.useCallback(() => {
    if (!onLockSession || isLockingSession) return;
    setIsLockingSession(true);
    window.setTimeout(() => {
      onLockSession();
    }, 220);
  }, [onLockSession, isLockingSession]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleAnimatedClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleAnimatedClose]);

  return (
    <div
      data-card-state={isClosingModal ? 'closing' : isLockingSession ? 'locking' : 'open'}
      onClick={handleAnimatedClose}
      className={`fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/60 backdrop-blur-md ${
        isClosingModal ? 'animate-backdrop-out pointer-events-none' : 'animate-fade-in'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`bg-white dark:bg-black w-full max-w-2xl rounded-[2.5rem] shadow-2xl border border-slate-200 dark:border-zinc-800 flex flex-col max-h-[90vh] overflow-hidden ${
          isClosingModal ? 'animate-modal-out' : 'animate-scale-in'
        }`}
      >
        
        {/* Header */}
        <div className="shrink-0 px-8 py-6 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between bg-white dark:bg-black z-10">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-orange-100 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400 rounded-2xl flex items-center justify-center text-xl font-black shadow-sm">
              {employee.name.substring(0, 2).toUpperCase()}
            </div>
            <div>
              <h3 className="text-xl font-black text-slate-800 dark:text-zinc-100 uppercase tracking-tight leading-tight">{employee.name}</h3>
              <p className="text-[11px] font-bold text-slate-400 dark:text-zinc-500 uppercase tracking-widest">{employee.cargo || 'Colaborador'} • {months[currentMY.month]} {currentMY.year}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isAdmin && onOpenPresetForEmployee && (
              <button
                type="button"
                onClick={() => onOpenPresetForEmployee(employee.id)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase tracking-wider transition-all shadow-sm active:scale-95"
                title="Aplicar pré-definições na escala (apenas horários, folgas ou completo)"
              >
                <Icon name="tune" className="text-sm" />
                <span className="hidden sm:inline">Pré-definições</span>
              </button>
            )}
            {isAdmin && onEditEmployeeData && (
              <button
                type="button"
                onClick={() => onEditEmployeeData(employee.id)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-black uppercase tracking-wider transition-all shadow-sm active:scale-95"
                title="Editar dados cadastrais do colaborador (função, horário, contrato, férias, senha)"
              >
                <Icon name="edit_square" className="text-sm" />
                <span className="hidden sm:inline">Editar Dados</span>
              </button>
            )}
            {!isAdmin && onLockSession && (
              <button 
                type="button"
                onClick={handleAnimatedLock}
                data-session-locked={isLockingSession ? 'true' : undefined}
                className={`tactile-press min-h-[38px] flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border text-xs font-bold shadow-xs ${
                  isLockingSession
                    ? 'bg-emerald-600 border-emerald-700 text-white animate-badge-pop official-sheen'
                    : 'border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 hover:bg-rose-50 hover:border-rose-200 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-300 text-slate-600 dark:text-zinc-300'
                }`}
                title="Bloquear sessão individual e exigir senha no próximo acesso"
              >
                <Icon name={isLockingSession ? 'verified_user' : 'lock'} className={`text-sm ${isLockingSession ? 'text-white' : 'text-orange-500'}`} />
                <span className="hidden sm:inline">{isLockingSession ? 'Sessão Protegida' : 'Bloquear'}</span>
              </button>
            )}
            <button 
              type="button"
              onClick={handleAnimatedClose}
              aria-label="Fechar cartão individual"
              className="tactile-press w-11 h-11 rounded-full hover:bg-slate-100 dark:hover:bg-zinc-900 flex items-center justify-center text-slate-400"
            >
              <Icon name="close" className="text-2xl" />
            </button>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="shrink-0 flex border-b border-slate-100 dark:border-zinc-800 px-8 overflow-x-auto custom-scrollbar">
          <button 
            onClick={() => setActiveTab('mes')}
            className={`px-4 py-4 text-[11px] font-black uppercase tracking-widest border-b-2 transition-all whitespace-nowrap ${activeTab === 'mes' ? 'border-orange-500 text-orange-600' : 'border-transparent text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'}`}
          >
            Escala do Mês
          </button>
          <button 
            onClick={() => setActiveTab('atual')}
            className={`px-4 py-4 text-[11px] font-black uppercase tracking-widest border-b-2 transition-all whitespace-nowrap ${activeTab === 'atual' ? 'border-orange-500 text-orange-600' : 'border-transparent text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'}`}
          >
            Escala Atual
          </button>
          <button 
            onClick={() => setActiveTab('pedidos')}
            className={`px-4 py-4 text-[11px] font-black uppercase tracking-widest border-b-2 transition-all whitespace-nowrap ${activeTab === 'pedidos' ? 'border-orange-500 text-orange-600' : 'border-transparent text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'}`}
          >
            Solicitações
          </button>
          <button 
            onClick={() => setActiveTab('historico')}
            className={`px-4 py-4 text-[11px] font-black uppercase tracking-widest border-b-2 transition-all whitespace-nowrap flex items-center gap-1.5 ${activeTab === 'historico' ? 'border-orange-500 text-orange-600' : 'border-transparent text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'}`}
          >
            <Icon name="history_edu" className="text-sm" />
            <span>Histórico</span>
            {myAuditLogs.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-orange-500 text-white text-[11px] font-black shadow-xs">
                {myAuditLogs.length}
              </span>
            )}
          </button>
          {isAdmin && (
            <button 
              onClick={() => setActiveTab('atestado')}
              className={`px-4 py-4 text-[11px] font-black uppercase tracking-widest border-b-2 transition-all whitespace-nowrap flex items-center gap-1.5 ${activeTab === 'atestado' ? 'border-orange-500 text-orange-600' : 'border-transparent text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'}`}
            >
              <Icon name="medical_services" className="text-sm text-rose-500" />
              Atestado Médico
            </button>
          )}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 custom-scrollbar">
          
          {activeTab === 'mes' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 animate-fade-in">
            
            {/* Calendar Section */}
            <div className="space-y-4">
              <h4 className="text-[11px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                <Icon name="calendar_month" className="text-orange-500" /> Sua Escala do Mês
              </h4>
              
              <div className="grid grid-cols-7 gap-1">
                {['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map((d, i) => (
                  <div key={i} className="text-center text-[11px] font-black text-slate-300 py-1 uppercase">{d}</div>
                ))}
                {(() => {
                  // Semana Seg–Dom completa, com dias do mês vizinho
                  // esmaecidos e folga visível (conferência do 5x2).
                  const grid = [];
                  const cycleMetrics = getEmployeeCycleMetrics(employee, currentMY.year, currentMY.month, customHolidays);
                  for (const slot of getMondayWeekSlotsForMonth(currentMY.year, currentMY.month, customHolidays)) {
                    const cycleMetric = cycleMetrics.get(slot.dateStr);
                    const d = slot.num;
                    const hasData = !slot.isAdjacentMonth || Boolean(employee.shifts?.[slot.monthKey]);
                    const shift = hasData
                      ? resolveEffectiveShift(employee, slot.dateStr, slot.monthKey, slot.dayIdx)
                      : '—';
                    const isWorking = isWorkingShift(shift);
                    const isToday = !slot.isAdjacentMonth && new Date().getDate() === d && new Date().getMonth() === currentMY.month && new Date().getFullYear() === currentMY.year;
                    
                    let bgClass = 'bg-slate-50 dark:bg-zinc-900/50 text-slate-400';
                    let borderClass = 'border-transparent';
                    
                    if (shift === 'F') bgClass = 'bg-rose-100 text-rose-600 dark:bg-rose-900/40';
                    else if (shift === 'LF') bgClass = 'bg-slate-200 text-slate-700 dark:bg-zinc-800 dark:text-zinc-200';
                    else if (shift === 'AT') bgClass = 'bg-rose-100 text-rose-600 dark:bg-rose-950/60 dark:text-rose-300';
                    else if (typeof shift === 'string' && shift.startsWith('FF')) bgClass = 'bg-amber-100 text-amber-600 dark:bg-amber-900/40';
                    else if (shift === 'FE') bgClass = 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/40';
                    else if (shift === 'DO') bgClass = 'bg-fuchsia-600 text-white shadow-md';
                    else if (isWorking) bgClass = 'bg-indigo-600 text-white shadow-md';
                    
                    if (isToday) borderClass = 'border-orange-500 ring-2 ring-orange-500/20';

                    grid.push(
                      <div
                        key={slot.dateStr}
                        data-adjacent-month={slot.isAdjacentMonth || undefined}
                        data-mandatory-rest={cycleMetric?.mandatoryRest || undefined}
                        data-week-impossible={cycleMetric?.weekImpossible || undefined}
                        data-rest-ordinal={cycleMetric?.restOrdinal || undefined}
                        title={[
                          slot.isAdjacentMonth ? (hasData ? 'Dia do mês vizinho (semana Seg–Dom) — não entra nos totais deste mês' : 'Dia do mês vizinho sem escala gerada — sem folga/trabalho presumido') : null,
                          cycleMetric?.restLabel ? `${cycleMetric.restLabel} da semana Seg–Dom` : null,
                          cycleMetric?.mandatoryRest ? '⚠ Folga obrigatória para fechar o 5x2' : null,
                          cycleMetric?.weekImpossible ? '⚠ Semana sem fecho 5x2' : null,
                          cycleMetric?.sunday?.tooltip,
                        ].filter(Boolean).join(' • ') || undefined}
                        className={`relative aspect-square rounded-xl flex flex-col items-center justify-center text-[11px] font-black transition-all border-2 ${bgClass} ${borderClass} ${cycleMetric?.mandatoryRest ? 'mandatory-rest-cell' : ''} ${cycleMetric?.weekImpossible ? 'week-impossible-cell' : ''} ${slot.isAdjacentMonth ? 'opacity-65 saturate-50 border-dashed' : ''}`}
                      >
                        <span>{slot.isAdjacentMonth ? formatDayMonth(slot.num, slot.month) : d}</span>
                        {cycleMetric?.restOrdinal ? (
                          <span className="text-[10px] opacity-90 leading-none mt-0.5">{cycleMetric.restOrdinal}ª FOLGA</span>
                        ) : shift === 'F' ? (
                          <span className="text-[11px] opacity-80 leading-none mt-0.5">FOLGA</span>
                        ) : null}
                        {isWorking && cycleMetric && cycleMetric.cycleLimit === 5 && (
                          <span className="text-[9px] opacity-80 leading-none mt-0.5">{cycleMetric.cycleCounter}/{cycleMetric.cycleLimit}</span>
                        )}
                        {(cycleMetric?.mandatoryRest || cycleMetric?.weekImpossible) && (
                          <span
                            className={`absolute -top-1 -right-1 px-1 rounded-full text-[9px] font-black text-white ${cycleMetric.mandatoryRest ? 'bg-amber-500 animate-pulse' : 'bg-rose-600'}`}
                            role="status"
                            aria-label={cycleMetric.mandatoryRest ? 'Folga obrigatória para fechar o 5x2' : 'Semana sem fecho 5x2'}
                          >
                            ⚠
                          </span>
                        )}
                        {slot.isSunday && cycleMetric?.sunday && (
                          <span className="text-[9px] opacity-90 leading-none mt-0.5">{cycleMetric.sunday.badgeText}</span>
                        )}
                        {shift === '—' && <span className="text-[11px] opacity-80 leading-none mt-0.5">SEM DADOS</span>}
                        {shift !== 'T' && shift !== 'F' && <span className="text-[11px] opacity-70 leading-none mt-0.5">{
                          (shift === 'FE' && employee.vacationStart && employee.vacationEnd) ? (() => {
                            const fullDate = slot.dateStr;
                            if (fullDate >= employee.vacationStart && fullDate <= employee.vacationEnd) {
                               const s = new Date(employee.vacationStart + 'T00:00:00').getTime();
                               const e = new Date(employee.vacationEnd + 'T00:00:00').getTime();
                               const c = new Date(fullDate + 'T00:00:00').getTime();
                               const total = Math.round((e - s) / 86400000) + 1;
                               const cur = Math.round((c - s) / 86400000) + 1;
                               return `FE ${cur}/${total}`;
                            }
                            return 'FE';
                          })() : (shift === 'AT') ? (() => {
                            const fullDate = slot.dateStr;
                            const atRec = getAtestadoOnDate(employee, fullDate);
                            if (atRec) {
                              const s = new Date(atRec.start + 'T00:00:00').getTime();
                              const e = new Date(atRec.end + 'T00:00:00').getTime();
                              const c = new Date(fullDate + 'T00:00:00').getTime();
                              const total = Math.round((e - s) / 86400000) + 1;
                              const cur = Math.round((c - s) / 86400000) + 1;
                              return `AT ${cur}/${total}`;
                            }
                            return 'AT';
                          })() : (typeof shift === 'string' && shift.startsWith('FF') ? 'FF' : shift)
                        }</span>}
                      </div>
                    );
                  }
                  return grid;
                })()}
              </div>

              <div className="flex flex-wrap gap-2 pt-2">
                <div className="flex items-center gap-1.5 px-2 py-1 bg-indigo-50 dark:bg-indigo-900/20 rounded-lg">
                  <div className="w-2 h-2 rounded-full bg-indigo-600" />
                  <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 uppercase">Trabalha</span>
                </div>
                <div className="flex items-center gap-1.5 px-2 py-1 bg-rose-50 dark:bg-rose-900/20 rounded-lg">
                  <div className="w-2 h-2 rounded-full bg-rose-500" />
                  <span className="text-[11px] font-bold text-rose-500 dark:text-rose-400 uppercase">Folga</span>
                </div>
                <div className="flex items-center gap-1.5 px-2 py-1 bg-rose-50 dark:bg-rose-950/40 rounded-lg">
                  <div className="w-2 h-2 rounded-full bg-rose-400" />
                  <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400 uppercase">Atestado</span>
                </div>
                <div className="flex items-center gap-1.5 px-2 py-1 bg-amber-50 dark:bg-amber-900/20 rounded-lg">
                  <div className="w-2 h-2 rounded-full bg-amber-500" />
                  <span className="text-[11px] font-bold text-amber-500 dark:text-amber-400 uppercase">Feriado</span>
                </div>
              </div>
            </div>

            {/* Details Section */}
            <div className="space-y-6">
              
              {/* Holiday Credits */}
              <div className="space-y-4">
                <h4 className="text-[11px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                  <Icon name="history" className="text-emerald-500" /> Feriados e Folgas Especiais
                </h4>
                
                <div className="space-y-2">
                  {pendingCredits.length > 0 ? (
                    pendingCredits.map((c, i) => (
                      <div key={i} className="flex items-center justify-between p-3 bg-amber-50 dark:bg-amber-900/20 rounded-2xl border border-amber-100 dark:border-amber-800/50">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 rounded-lg flex items-center justify-center">
                            <Icon name="event_available" className="text-lg" />
                          </div>
                          <div>
                            <p className="text-[11px] font-black text-slate-800 dark:text-zinc-100 uppercase">{c.holidayName}</p>
                            <p className="text-[11px] font-bold text-amber-600 uppercase tracking-tighter">Pendente de Agendamento</p>
                          </div>
                        </div>
                        <div className="text-right">
                          <span className="text-[11px] font-black text-slate-400 uppercase">{c.holidayDate.split('-').reverse().slice(0, 2).join('/')}</span>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="p-4 bg-slate-50 dark:bg-zinc-900/50 rounded-2xl border border-dashed border-slate-200 dark:border-zinc-800 text-center">
                      <p className="text-[11px] font-bold text-slate-400 uppercase">Nenhum feriado pendente</p>
                    </div>
                  )}

                  {scheduledCredits.map((c, i) => (
                    <div key={i} className="flex items-center justify-between p-3 bg-emerald-50 dark:bg-emerald-900/20 rounded-2xl border border-emerald-100 dark:border-emerald-800/50">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 rounded-lg flex items-center justify-center">
                          <Icon name="check_circle" className="text-lg" />
                        </div>
                        <div>
                          <p className="text-[11px] font-black text-slate-800 dark:text-zinc-100 uppercase">{c.holidayName}</p>
                          <p className="text-[11px] font-bold text-emerald-600 uppercase tracking-tighter">Agendado para {c.offDate?.split('-').reverse().slice(0, 2).join('/')}</p>
                        </div>
                      </div>
                      <Icon name="done_all" className="text-emerald-500" />
                    </div>
                  ))}
                </div>
              </div>

              {/* Quick Info */}
              <div className="p-5 bg-slate-950 dark:bg-zinc-900 rounded-3xl text-white shadow-lg space-y-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-white/10 rounded-xl flex items-center justify-center">
                    <Icon name="schedule" className="text-xl" />
                  </div>
                  <div>
                    <p className="text-[11px] font-bold text-white/50 uppercase tracking-widest">Carga Horária Base</p>
                    <p className="text-sm font-black uppercase">{employee.workPeriod || '44h Semanais'}</p>
                  </div>
                </div>
                <div className="h-px bg-white/10" />
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-white/10 rounded-xl flex items-center justify-center">
                    <Icon name="celebration" className="text-xl" />
                  </div>
                  <div>
                    <p className="text-[11px] font-bold text-white/50 uppercase tracking-widest">Preferência de Folga</p>
                    <p className="text-sm font-black uppercase text-orange-400">{employee.preferredDayOff || 'Variável'}</p>
                  </div>
                </div>
                {isAdmin && onOpenPresetForEmployee && (
                  <button
                    type="button"
                    onClick={() => onOpenPresetForEmployee(employee.id)}
                    className="w-full py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all active:scale-95 shadow-sm"
                  >
                    <Icon name="tune" className="text-base" />
                    <span>Atualizar Pré-definições</span>
                  </button>
                )}
                {isAdmin && onEditEmployeeData && (
                  <>
                    <div className="h-px bg-white/10" />
                    <button
                      type="button"
                      onClick={() => onEditEmployeeData(employee.id)}
                      className="w-full py-2.5 px-3 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all active:scale-95"
                    >
                      <Icon name="manage_accounts" className="text-base" />
                      <span>Editar Cadastro Completo</span>
                    </button>
                  </>
                )}
              </div>

            </div>
          </div>
          )}

          {/* List of Shifts for the month */}
          {activeTab === 'atual' && (
            <div className="space-y-4 animate-fade-in">
            <div className="flex items-center justify-between px-2">
              <h4 className="text-[11px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                <Icon name="format_list_bulleted" className="text-indigo-500" /> Sua Escala Atual
              </h4>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {Array.from({ length: daysInMonth }, (_, i) => {
                const d = i + 1;
                const shift = shifts[i] || 'T';
                const hour = hours[i] || employee.workPeriod;
                const date = new Date(currentMY.year, currentMY.month, d);
                const dow = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'][date.getDay()];
                const isSun = date.getDay() === 0;
                const isHol = holidaySet.has(`${currentMY.year}-${String(currentMY.month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
                const fullDate = `${currentMY.year}-${String(currentMY.month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                const hasReq = (employee.requests || []).find(r => r.date === fullDate);

                if (shift === 'N/A') return null;

                return (
                  <div 
                    key={d} 
                    className={`flex items-center justify-between p-3 rounded-2xl border transition-all ${
                      isSun ? 'bg-rose-50/30 border-rose-100' : 
                      isHol ? 'bg-amber-50/30 border-amber-100' : 
                      'bg-slate-50/30 border-slate-100'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex flex-col items-center justify-center w-10 h-10 bg-white dark:bg-zinc-900 rounded-xl shadow-sm border border-slate-100 dark:border-zinc-800">
                        <span className="text-[11px] font-black text-slate-300 uppercase leading-none">{dow.substring(0, 3)}</span>
                        <span className={`text-sm font-black ${isSun ? 'text-rose-500' : 'text-slate-700 dark:text-zinc-200'}`}>{d}</span>
                      </div>
                      <div>
                        <p className={`text-[11px] font-black uppercase ${shift === 'F' ? 'text-rose-600' : (typeof shift === 'string' && shift.startsWith('FF')) ? 'text-amber-600' : 'text-slate-800 dark:text-zinc-100'}`}>
                          {shift === 'T' ? 'Trabalha' : shift === 'F' ? 'Folga' : shift === 'LF' ? 'Loja Fechada' : (typeof shift === 'string' && shift.startsWith('FF')) ? 'Folga Feriado' : shift === 'FE' ? (() => {
                            if (employee.vacationStart && employee.vacationEnd && fullDate >= employee.vacationStart && fullDate <= employee.vacationEnd) {
                              const s = new Date(employee.vacationStart + 'T00:00:00').getTime();
                              const e = new Date(employee.vacationEnd + 'T00:00:00').getTime();
                              const c = new Date(fullDate + 'T00:00:00').getTime();
                              const total = Math.round((e - s) / 86400000) + 1;
                              const cur = Math.round((c - s) / 86400000) + 1;
                              return `Férias (${cur}/${total})`;
                            }
                            return 'Férias';
                          })() : shift === 'AT' ? (() => {
                            const atRec = getAtestadoOnDate(employee, fullDate);
                            if (atRec) {
                              const s = new Date(atRec.start + 'T00:00:00').getTime();
                              const e = new Date(atRec.end + 'T00:00:00').getTime();
                              const c = new Date(fullDate + 'T00:00:00').getTime();
                              const total = Math.round((e - s) / 86400000) + 1;
                              const cur = Math.round((c - s) / 86400000) + 1;
                              return `Atestado (${cur}/${total})`;
                            }
                            return 'Atestado';
                          })() : shift === 'C' ? 'Curso' : shift === 'DO' ? 'Aniversário' : shift}
                        </p>
                        <div className="flex items-center gap-2">
                           <p className="text-[11px] font-bold text-slate-400 uppercase">{isWorkingShift(shift) ? hour : '---'}</p>
                           {hasReq && (
                             <span className={`w-1.5 h-1.5 rounded-full ${hasReq.status === 'granted' ? 'bg-emerald-500' : hasReq.status === 'seen' ? 'bg-blue-500' : 'bg-orange-500 animate-pulse'}`} />
                           )}
                        </div>
                      </div>
                    </div>
                    {isWorkingShift(shift) ? (
                      <div className="px-3 py-1 bg-indigo-100 dark:bg-indigo-900/40 rounded-full">
                        <span className="text-[11px] font-black text-indigo-600 dark:text-indigo-400 uppercase tracking-wider">Presente</span>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
          )}

          {/* Mural de Pedidos / Recados */}
          {activeTab === 'pedidos' && (
            <div className="space-y-6 animate-fade-in">
            <div className="flex items-center justify-between">
              <h4 className="text-[11px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                <Icon name="add_circle" className="text-orange-500" /> Nova Solicitação
              </h4>
            </div>

            {onUpdateEmployee ? (
              <div className="p-5 bg-slate-50 dark:bg-zinc-900/50 rounded-[2rem] border border-slate-200 dark:border-zinc-800 space-y-4">
                
                {/* Tipo de Pedido */}
                <div className="flex bg-slate-100 dark:bg-zinc-950 p-1 rounded-2xl gap-1 w-full max-w-sm">
                  <button 
                    onClick={() => setRequestType('folga_aviso')}
                    className={`flex-1 py-2 rounded-xl text-[11px] font-black uppercase tracking-widest transition-all ${requestType === 'folga_aviso' ? 'bg-white dark:bg-zinc-800 text-orange-600 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                  >
                    Folga / Aviso
                  </button>
                  <button 
                    onClick={() => setRequestType('troca_turno')}
                    className={`flex-1 py-2 rounded-xl text-[11px] font-black uppercase tracking-widest transition-all ${requestType === 'troca_turno' ? 'bg-white dark:bg-zinc-800 text-purple-600 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                  >
                    Troca de Turno
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                   <div className="space-y-1.5">
                      <label className="text-[11px] font-black text-slate-400 uppercase ml-1">Data Desejada</label>
                      <input 
                        type="date"
                        className="w-full bg-slate-100 dark:bg-zinc-950 border-none rounded-xl px-4 py-3 text-xs font-bold outline-none ring-1 ring-slate-200 dark:ring-zinc-800 focus:ring-2 focus:ring-orange-500 transition-all"
                        value={selectedRequestDate}
                        onChange={(e) => setSelectedRequestDate(e.target.value)}
                      />
                   </div>
                   {requestType === 'folga_aviso' ? (
                     <div className="space-y-1.5">
                        <label className="text-[11px] font-black text-slate-400 uppercase ml-1">Justificativa (Breve)</label>
                        <input 
                          type="text"
                          className="w-full bg-slate-100 dark:bg-zinc-950 border-none rounded-xl px-4 py-3 text-xs font-bold outline-none ring-1 ring-slate-200 dark:ring-zinc-800 focus:ring-2 focus:ring-orange-500 transition-all"
                          placeholder="Ex: Consulta médica"
                          value={newRequest}
                          onChange={(e) => setNewRequest(e.target.value)}
                        />
                     </div>
                   ) : (
                     <div className="space-y-1.5">
                        <label className="text-[11px] font-black text-slate-400 uppercase ml-1">Trocar com quem?</label>
                        <select 
                          className="w-full bg-slate-100 dark:bg-zinc-950 border-none rounded-xl px-4 py-3 text-xs font-bold outline-none ring-1 ring-slate-200 dark:ring-zinc-800 focus:ring-2 focus:ring-orange-500 transition-all text-slate-700 dark:text-zinc-300"
                          value={targetEmployeeId}
                          onChange={(e) => setTargetEmployeeId(e.target.value)}
                        >
                          <option value="">-- Selecione o Colega --</option>
                          {(employees || [])
                            .filter(e => e.id !== employee.id && isEmployeeActiveInMonth(e, currentMY.year, currentMY.month))
                            .map(e => (
                              <option key={e.id} value={e.id}>{e.name.toUpperCase()}</option>
                          ))}
                        </select>
                     </div>
                   )}
                </div>
                
                <div className="flex items-center justify-between gap-4 pt-2">
                  <p className="text-[11px] text-slate-400 font-bold italic leading-tight max-w-[60%]">
                    {requestType === 'folga_aviso' 
                      ? '* Esta é uma solicitação sujeita a análise e não garante a folga até que o gestor a valide na escala oficial.'
                      : '* A troca só será validada após a confirmação do gestor. Avise seu colega!'}
                  </p>
                  <button 
                    disabled={(!newRequest.trim() && requestType === 'folga_aviso') || (!targetEmployeeId && requestType === 'troca_turno') || !selectedRequestDate}
                    onClick={() => {
                      const updated = [
                        ...(employee.requests || []).filter(r => r.date !== selectedRequestDate),
                        { 
                          date: selectedRequestDate, 
                          text: requestType === 'troca_turno' ? `Gostaria de trocar meu turno com ${getShortName((employees || []).find(e => e.id === targetEmployeeId)?.name, employees)}.` : newRequest.trim(), 
                          status: 'pending' as const,
                          createdAt: new Date().toISOString(),
                          type: requestType,
                          targetEmployeeId: requestType === 'troca_turno' ? targetEmployeeId : undefined
                        }
                      ];
                      onUpdateEmployee(employee.id, { requests: updated });
                      setNewRequest('');
                      setSelectedRequestDate('');
                      setTargetEmployeeId('');
                      setShowSubmitFeedback(true);
                      setTimeout(() => setShowSubmitFeedback(false), 8000);
                    }}
                    className={`whitespace-nowrap px-6 py-3 text-white rounded-xl text-[11px] font-black uppercase transition-all shadow-md active:scale-95 disabled:opacity-50 ${requestType === 'troca_turno' ? 'bg-purple-600 hover:bg-purple-700' : 'bg-orange-500 hover:bg-orange-600'}`}
                  >
                    Enviar Pedido
                  </button>
                </div>

                {/* Aviso de Análise Operacional */}
                {showSubmitFeedback && (
                  <div className="mt-4 p-4 bg-blue-50 dark:bg-blue-900/20 border border-blue-100 dark:border-blue-800 rounded-2xl animate-fade-in">
                    <div className="flex gap-3">
                      <div className="w-8 h-8 bg-blue-500 text-white rounded-lg flex items-center justify-center shrink-0">
                        <Icon name="info" className="text-lg" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-[11px] font-black text-blue-600 dark:text-blue-400 uppercase tracking-widest">Solicitação Enviada!</p>
                        <p className="text-[11px] font-bold text-blue-800 dark:text-blue-300 leading-relaxed">
                          Sua solicitação foi enviada e será analisada durante a criação da escala. Ela será atendida sempre que possível, desde que não onere a operação da loja.
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-4 bg-slate-50 dark:bg-zinc-800/50 rounded-2xl border border-dashed border-slate-200 dark:border-zinc-700 text-center">
                 <p className="text-[11px] font-bold text-slate-400 uppercase italic">Acesse com sua senha para enviar solicitações.</p>
              </div>
            )}

            {/* List existing requests */}
            <div className="space-y-4">
              <h4 className="text-[11px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2 px-2">
                <Icon name="history" className="text-slate-400" /> Suas Solicitações
              </h4>
              <div className="space-y-3">
                {(employee.requests || []).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).map((req, i) => (
                  <div className={`p-4 rounded-2xl border shadow-sm relative group transition-all ${
                    req.status === 'granted' && (isAdmin || isValidated) ? 'bg-emerald-50 border-emerald-100' :
                    req.status === 'refused' && (isAdmin || isValidated) ? 'bg-red-50 border-red-100' :
                    req.status === 'seen' && (isAdmin || isValidated) ? 'bg-blue-50 border-blue-100' :
                    'bg-white dark:bg-black border-slate-100 dark:border-zinc-800'
                  }`}>
                  <div className="flex justify-between items-start mb-2">
                    <div className="flex items-center gap-2">
                      <span className={`text-[11px] font-black px-2 py-0.5 rounded-lg uppercase tracking-widest ${
                        req.status === 'granted' && (isAdmin || isValidated) ? 'bg-emerald-100 text-emerald-700' :
                        req.status === 'refused' && (isAdmin || isValidated) ? 'bg-red-100 text-red-700' :
                        req.status === 'seen' && (isAdmin || isValidated) ? 'bg-blue-100 text-blue-700' :
                        'bg-orange-100 text-orange-700'
                      }`}>
                        {(req.date || '').split('-').reverse().join('/')}
                      </span>
                      {req.type === 'troca_turno' && (
                        <span className="text-[11px] font-black px-2 py-0.5 rounded-lg uppercase tracking-widest bg-purple-100 text-purple-700 border border-purple-200">
                          Troca de Turno
                        </span>
                      )}
                      <span className="text-[11px] font-black text-slate-400 uppercase">
                        {req.status === 'granted' && (isAdmin || isValidated) ? 'Pedido Aprovado' : 
                         req.status === 'refused' && (isAdmin || isValidated) ? 'Pedido Recusado' : 
                         req.status === 'seen' && (isAdmin || isValidated) ? 'Gestor Ciente (Aviso)' : 
                         'Em Análise (Pendente)'}
                      </span>
                    </div>
                    <span className="text-[11px] font-bold text-slate-400 uppercase">
                      {(() => {
                        try {
                          return req.createdAt ? new Date(req.createdAt).toLocaleDateString('pt-BR') : '---';
                        } catch (e) {
                          return '---';
                        }
                      })()}
                    </span>
                  </div>
                  <p className="text-xs font-bold text-slate-700 dark:text-zinc-200 leading-relaxed pr-8">{req.text}</p>
                  
                  {req.feedback && (isAdmin || isValidated) && (
                    <div className="mt-3 p-2 bg-slate-50 dark:bg-zinc-900 rounded-lg border border-slate-100 dark:border-zinc-800">
                      <p className="text-[11px] font-black uppercase text-slate-400 mb-0.5">Justificativa do Gerente:</p>
                      <p className="text-[11px] font-bold text-slate-600 dark:text-zinc-300 italic">{req.feedback}</p>
                    </div>
                  )}
                  
                  {isAdmin && onUpdateEmployee && req.status === 'pending' && (
                    <div className="mt-4 flex flex-wrap gap-2 pt-3 border-t border-slate-100 dark:border-zinc-800">
                      <p className="w-full text-[11px] font-black uppercase text-slate-400">Ação do Gestor:</p>
                      
                      <button 
                        onClick={async () => {
                          const confirmed = await showDialog({
                            type: 'confirm',
                            title: 'Conceder Folga (F)',
                            message: 'Isto marcará o dia como Folga (F) na escala oficial. Confirmar?',
                            confirmText: 'Confirmar Folga',
                            cancelText: 'Cancelar'
                          });
                          if (confirmed) {
                            const [year, month, day] = (req.date || '').split('-');
                            if (year && month && day) {
                              const mKey = `${year}-${month}`;
                              const dIdx = parseInt(day, 10) - 1;
                              const newShifts = [...(employee.shifts[mKey] || Array(getDaysInMonthKey(mKey)).fill('T'))];
                              newShifts[dIdx] = 'F';

                              const updated = (employee.requests || []).map(r => 
                                (r.createdAt === req.createdAt) 
                                  ? { ...r, status: 'granted' as const, feedback: 'Folga Oficial (F) concedida e lançada na escala.' } : r
                              );
                              onUpdateEmployee(employee.id, { requests: updated, shifts: { ...employee.shifts, [mKey]: newShifts } });
                            }
                          }
                        }}
                        className="px-3 py-1.5 bg-emerald-100 hover:bg-emerald-200 text-emerald-700 rounded-lg text-[11px] font-black uppercase transition-colors flex items-center gap-1 shadow-sm"
                      >
                        <Icon name="event_available" className="text-[11px]" /> Dar Folga (F)
                      </button>

                      {req.type === 'troca_turno' && req.targetEmployeeId && (
                        <button 
                          onClick={async () => {
                            const confirmed = await showDialog({
                              type: 'confirm',
                              title: 'Efetuar Troca de Turno',
                              message: 'Isto trocará automaticamente os turnos, horários e posições dos dois colaboradores neste dia. Confirmar?',
                              confirmText: 'Efetuar Troca',
                              cancelText: 'Cancelar'
                            });
                            if (confirmed) {
                              const [year, month, day] = (req.date || '').split('-');
                              if (year && month && day) {
                                const mKey = `${year}-${month}`;
                                const dIdx = parseInt(day, 10) - 1;
                                
                                const targetEmp = (employees || []).find(e => e.id === req.targetEmployeeId);
                                if (targetEmp) {
                                  // Get current values
                                  const myShift = (employee.shifts[mKey] || [])[dIdx] || 'T';
                                  const myHour = (employee.dailyHours[mKey] || [])[dIdx] || employee.workPeriod;
                                  const myPos = (employee.tacticalPositions?.[mKey] || [])[dIdx] || null;
                                  
                                  const theirShift = (targetEmp.shifts[mKey] || [])[dIdx] || 'T';
                                  const theirHour = (targetEmp.dailyHours[mKey] || [])[dIdx] || targetEmp.workPeriod;
                                  const theirPos = (targetEmp.tacticalPositions?.[mKey] || [])[dIdx] || null;
                                  
                                  // Set target employee values to mine
                                  const newTargetShifts = [...(targetEmp.shifts[mKey] || Array(getDaysInMonthKey(mKey)).fill('T'))];
                                  newTargetShifts[dIdx] = myShift;
                                  const newTargetHours = [...(targetEmp.dailyHours[mKey] || [])];
                                  newTargetHours[dIdx] = myHour;
                                  const newTargetPos = [...(targetEmp.tacticalPositions?.[mKey] || [])];
                                  newTargetPos[dIdx] = myPos;
                                  
                                  onUpdateEmployee(targetEmp.id, { 
                                    shifts: { ...targetEmp.shifts, [mKey]: newTargetShifts },
                                    dailyHours: { ...targetEmp.dailyHours, [mKey]: newTargetHours },
                                    tacticalPositions: { ...targetEmp.tacticalPositions, [mKey]: newTargetPos }
                                  });
                                  
                                  // Set my values to theirs
                                  const newMyShifts = [...(employee.shifts[mKey] || Array(getDaysInMonthKey(mKey)).fill('T'))];
                                  newMyShifts[dIdx] = theirShift;
                                  const newMyHours = [...(employee.dailyHours[mKey] || [])];
                                  newMyHours[dIdx] = theirHour;
                                  const newMyPos = [...(employee.tacticalPositions?.[mKey] || [])];
                                  newMyPos[dIdx] = theirPos;
                                  
                                  const updated = (employee.requests || []).map(r => 
                                    (r.createdAt === req.createdAt) 
                                      ? { ...r, status: 'granted' as const, feedback: `Troca de turno com ${getShortName(targetEmp.name, employees)} efetuada na escala.` } : r
                                  );
                                  onUpdateEmployee(employee.id, { 
                                    requests: updated, 
                                    shifts: { ...employee.shifts, [mKey]: newMyShifts },
                                    dailyHours: { ...employee.dailyHours, [mKey]: newMyHours },
                                    tacticalPositions: { ...employee.tacticalPositions, [mKey]: newMyPos }
                                  });
                                }
                              }
                            }
                          }}
                          className="px-3 py-1.5 bg-purple-100 hover:bg-purple-200 text-purple-700 rounded-lg text-[11px] font-black uppercase transition-colors flex items-center gap-1 shadow-sm"
                        >
                          <Icon name="swap_horiz" className="text-[11px]" /> Efetuar Troca (Auto)
                        </button>
                      )}

                      <button 
                        onClick={async () => {
                          const msg = await showDialog({
                            type: 'prompt',
                            title: 'Aprovação de Pedido',
                            message: 'Justificativa da aprovação (ex: Liberado mais cedo):',
                            promptDefault: 'Pedido aprovado.',
                            confirmText: 'Aprovar',
                            cancelText: 'Cancelar'
                          });
                          if (typeof msg === 'string') {
                            const updated = (employee.requests || []).map(r => 
                              (r.createdAt === req.createdAt) 
                                ? { ...r, status: 'granted' as const, feedback: msg.trim() || 'Pedido aprovado.' } : r
                            );
                            onUpdateEmployee(employee.id, { requests: updated });
                          }
                        }}
                        className="px-3 py-1.5 bg-teal-100 hover:bg-teal-200 text-teal-700 rounded-lg text-[11px] font-black uppercase transition-colors flex items-center gap-1 shadow-sm"
                      >
                        <Icon name="check_circle" className="text-[11px]" /> Aprovar (Outro)
                      </button>

                      <button 
                        onClick={() => {
                          const updated = (employee.requests || []).map(r => 
                            (r.createdAt === req.createdAt) 
                              ? { ...r, status: 'seen' as const, feedback: 'Gestor ciente do aviso.' } : r
                          );
                          onUpdateEmployee(employee.id, { requests: updated });
                        }}
                        className="px-3 py-1.5 bg-blue-100 hover:bg-blue-200 text-blue-700 rounded-lg text-[11px] font-black uppercase transition-colors flex items-center gap-1 shadow-sm"
                      >
                        <Icon name="visibility" className="text-[11px]" /> Ciente (Aviso)
                      </button>

                      <button 
                        onClick={async () => {
                          const justification = await showDialog({
                            type: 'prompt',
                            title: 'Recusar Pedido',
                            message: 'Por que este pedido está sendo recusado?',
                            confirmText: 'Recusar',
                            cancelText: 'Cancelar'
                          });
                          if (typeof justification === 'string') {
                            const updated = (employee.requests || []).map(r => 
                              (r.createdAt === req.createdAt) 
                                ? { ...r, status: 'refused' as const, feedback: justification.trim() || undefined } : r
                            );
                            onUpdateEmployee(employee.id, { requests: updated });
                          }
                        }}
                        className="px-3 py-1.5 bg-red-100 hover:bg-red-200 text-red-700 rounded-lg text-[11px] font-black uppercase transition-colors flex items-center gap-1 shadow-sm"
                      >
                        <Icon name="cancel" className="text-[11px]" /> Recusar
                      </button>
                    </div>
                  )}
                  
                  <div className="absolute top-4 right-4 flex items-center gap-2">
                    {isAdmin && onUpdateEmployee && req.status !== 'pending' && (
                       <button 
                        title="Desfazer e voltar para pendente"
                        onClick={() => {
                          const updated = (employee.requests || []).map(r => 
                            (r.createdAt === req.createdAt) 
                              ? { ...r, status: 'pending' as const, feedback: undefined } : r
                          );
                          onUpdateEmployee(employee.id, { requests: updated });
                        }}
                        className="p-1.5 text-slate-300 hover:text-blue-500 transition-colors opacity-0 group-hover:opacity-100"
                      >
                        <Icon name="undo" className="text-sm" />
                      </button>
                    )}
                    <button 
                      title="Excluir Pedido"
                      onClick={() => {
                        const updated = (employee.requests || []).filter(r => r.createdAt !== req.createdAt);
                        onUpdateEmployee?.(employee.id, { requests: updated });
                      }}
                      className="p-1.5 text-slate-300 hover:text-rose-500 transition-colors"
                    >
                      <Icon name="delete" className="text-sm" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
          </div>
          )}

          {activeTab === 'historico' && (
            <div className="space-y-6 animate-fade-in">
              <div className="bg-gradient-to-r from-orange-500/10 via-amber-500/10 to-transparent border border-orange-200/60 dark:border-orange-900/40 p-5 rounded-2xl flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-orange-500/20 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
                  <Icon name="history_edu" className="text-2xl" />
                </div>
                <div>
                  <h4 className="text-sm font-black text-slate-900 dark:text-zinc-100 uppercase tracking-tight">
                    Histórico de Alterações na Escala
                  </h4>
                  <p className="text-xs font-medium text-slate-600 dark:text-zinc-400 mt-0.5">
                    Registro de todas as mudanças realizadas após a oficialização da escala, com justificativas e horários de alteração.
                  </p>
                </div>
              </div>

              {myAuditLogs.length === 0 ? (
                <div className="p-12 text-center flex flex-col items-center justify-center rounded-3xl bg-slate-50 dark:bg-zinc-900/50 border border-dashed border-slate-200 dark:border-zinc-800">
                  <div className="w-16 h-16 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mb-3">
                    <Icon name="check_circle" className="text-3xl" />
                  </div>
                  <h5 className="text-sm font-black text-slate-800 dark:text-zinc-200 uppercase tracking-wide">
                    Nenhuma Alteração Registrada
                  </h5>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 font-medium max-w-sm mt-1">
                    Sua escala permanece exatamente conforme a versão original oficializada, sem alterações posteriores.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[11px] font-black uppercase text-slate-400 tracking-wider">
                      {myAuditLogs.length} alteraç{myAuditLogs.length === 1 ? 'ão registrada' : 'ões registradas'} (Mais recentes primeiro)
                    </span>
                  </div>

                  {myAuditLogs.map((log) => {
                    const dateFormatted = new Date(log.timestamp).toLocaleString('pt-BR', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    });

                    return (
                      <div
                        key={log.id}
                        className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 shadow-sm space-y-3 hover:border-orange-200 dark:hover:border-zinc-700 transition-colors"
                      >
                        {/* Header: Dia da escala e quando foi modificado */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-zinc-800/80 pb-2.5">
                          <div className="flex items-center gap-2">
                            <span className="px-2.5 py-1 rounded-xl bg-orange-100 dark:bg-orange-950/50 text-orange-700 dark:text-orange-300 font-black text-xs uppercase tracking-wider">
                              📅 Dia {log.dateStr}
                            </span>
                            <span className="text-xs font-bold text-slate-700 dark:text-zinc-300">
                              {log.humanDescription}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 text-[11px] text-slate-400 dark:text-zinc-500 font-medium">
                            <Icon name="schedule" className="text-xs" />
                            <span>{dateFormatted} por {log.authorName || 'Gestor'}</span>
                          </div>
                        </div>

                        {/* Antes e Depois */}
                        <div className="flex items-center gap-3 text-xs font-semibold flex-wrap">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-black uppercase text-slate-400">Antes:</span>
                            <span className="px-2.5 py-1 rounded-lg bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-black border border-rose-200 dark:border-rose-900/50 line-through opacity-85">
                              {log.beforeVal}
                            </span>
                          </div>

                          <Icon name="arrow_forward" className="text-xs text-slate-400 shrink-0" />

                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-black uppercase text-slate-400">Depois:</span>
                            <span className="px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-black border border-emerald-200 dark:border-emerald-900/50 shadow-xs">
                              {log.afterVal}
                            </span>
                          </div>
                        </div>

                        {/* Justificativa */}
                        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-zinc-800/50 border border-slate-100 dark:border-zinc-800 flex items-start gap-2">
                          <Icon name="comment" className="text-xs text-orange-500 shrink-0 mt-0.5" />
                          <div className="text-xs">
                            <span className="font-black text-slate-500 dark:text-zinc-400 uppercase text-[11px] mr-1.5">
                              Motivo:
                            </span>
                            <span className="font-semibold text-slate-800 dark:text-zinc-200">
                              "{log.justification}"
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === 'atestado' && isAdmin && (
            <div className="space-y-6 animate-fade-in">
              <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 p-5 rounded-2xl flex items-start gap-3">
                <Icon name="medical_services" className="text-rose-500 text-2xl shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-sm font-black text-rose-900 dark:text-rose-200 uppercase tracking-tight">Lançamento de Atestado Médico</h4>
                  <p className="text-xs font-medium text-rose-700 dark:text-rose-300 mt-1">
                    Ao salvar o atestado, os dias correspondentes serão automaticamente marcados como <strong className="font-bold uppercase">AT (Atestado)</strong> na escala do colaborador, justificando as ausências e interrompendo a contagem do limite 6x1.
                  </p>
                </div>
              </div>

              {(() => {
                const atestadosList = getEmployeeAtestados(employee);
                if (atestadosList.length === 0) return null;
                return (
                  <div className="bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-4 rounded-2xl space-y-2.5">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-black uppercase text-slate-400">
                        Atestados Lançados ({atestadosList.length})
                      </p>
                      {onUpdateEmployee && atestadosList.length > 1 && (
                        <button
                          onClick={handleClearAtestado}
                          className="text-[11px] font-black uppercase text-red-600 dark:text-red-400 hover:underline"
                        >
                          Limpar Todos
                        </button>
                      )}
                    </div>
                    <div className="space-y-2">
                      {atestadosList.map(at => {
                        const dur = getAtestadoDurationDays(at);
                        return (
                          <div key={at.id} className="flex items-center justify-between gap-2 bg-white dark:bg-zinc-800/70 p-3 rounded-xl border border-slate-200/70 dark:border-zinc-700/70">
                            <div className="flex items-center gap-3">
                              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block shrink-0" />
                              <div>
                                <p className="text-xs font-bold text-slate-800 dark:text-zinc-100">
                                  {new Date(at.start + 'T00:00:00').toLocaleDateString('pt-BR')} até {new Date(at.end + 'T00:00:00').toLocaleDateString('pt-BR')} ({dur} dia{dur > 1 ? 's' : ''})
                                </p>
                                <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">
                                  Retorno previsto: {new Date(addDaysStr(at.end, 1) + 'T00:00:00').toLocaleDateString('pt-BR')}
                                </p>
                              </div>
                            </div>
                            {onUpdateEmployee && (
                              <button
                                onClick={() => onUpdateEmployee(employee.id, buildRemoveAtestadoUpdate(employee, at.id))}
                                className="px-2.5 py-1 bg-red-100 hover:bg-red-200 text-red-700 dark:bg-red-950/60 dark:hover:bg-red-900 dark:text-red-300 text-[11px] font-extrabold rounded-lg transition-all"
                              >
                                Remover
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-6 rounded-2xl space-y-4 shadow-sm">
                <h4 className="text-xs font-black uppercase text-slate-700 dark:text-zinc-200 tracking-wider">Lançar Novo Atestado</h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[11px] font-black uppercase text-slate-400 mb-1">Data de Início do Atestado</label>
                    <input
                      type="date"
                      value={atestadoStartInput}
                      onChange={(e) => setAtestadoStartInput(e.target.value)}
                      className="w-full bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-zinc-100 outline-none focus:ring-2 focus:ring-orange-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-black uppercase text-slate-400 mb-1">Duração (Dias)</label>
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={atestadoDurationInput}
                      onChange={(e) => setAtestadoDurationInput(Math.max(1, parseInt(e.target.value) || 1))}
                      className="w-full bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-zinc-100 outline-none focus:ring-2 focus:ring-orange-500"
                    />
                  </div>
                </div>

                {atestadoStartInput && atestadoDurationInput > 0 && (
                  <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 p-3 rounded-xl text-xs font-medium text-amber-900 dark:text-amber-200 flex flex-col gap-1">
                    <p>
                      <strong>Período:</strong> {new Date(atestadoStartInput + 'T00:00:00').toLocaleDateString('pt-BR')} até {new Date(addDaysStr(atestadoStartInput, atestadoDurationInput - 1) + 'T00:00:00').toLocaleDateString('pt-BR')} ({atestadoDurationInput} dia{atestadoDurationInput > 1 ? 's' : ''})
                    </p>
                    <p className="text-emerald-700 dark:text-emerald-400 font-bold">
                      Data de Retorno: {new Date(addDaysStr(atestadoStartInput, atestadoDurationInput) + 'T00:00:00').toLocaleDateString('pt-BR')}
                    </p>
                  </div>
                )}

                {onUpdateEmployee && (
                  <div className="pt-2 flex items-center justify-between">
                    {atestadoSaveFeedback ? (
                      <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                        <Icon name="check_circle" className="text-sm" /> Atestado atualizado com sucesso na escala!
                      </span>
                    ) : <div />}

                    <button
                      onClick={handleSaveAtestado}
                      disabled={!atestadoStartInput}
                      className="px-5 py-2.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white rounded-xl font-black text-xs uppercase tracking-wider transition-all shadow-md flex items-center gap-2"
                    >
                      <Icon name="save" className="text-sm" />
                      Salvar Atestado na Escala
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="p-6 bg-slate-50 dark:bg-zinc-900/50 border-t border-slate-100 dark:border-zinc-800 flex gap-3">
          <button 
            onClick={() => window.print()}
            className="flex-1 py-3.5 bg-slate-900 dark:bg-slate-700 text-white rounded-2xl text-[11px] font-black uppercase tracking-widest hover:bg-slate-800 transition-all shadow-lg active:scale-95 flex items-center justify-center gap-2"
          >
            <Icon name="print" /> Imprimir Minha Escala
          </button>
          <button 
            onClick={onClose}
            className="px-8 py-3.5 bg-white dark:bg-black border border-slate-200 dark:border-zinc-800 text-slate-500 rounded-2xl text-[11px] font-black uppercase tracking-widest hover:bg-slate-50 transition-all active:scale-95"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
