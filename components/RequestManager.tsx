import React, { useMemo, useState } from 'react';
import { Employee, MonthYear, ShiftType } from '../types';
import { Icon } from './Icon';
import { getShortName } from '../constants';
import { useDialog } from '../contexts/DialogContext';
import { getDaysInMonthKey } from '../src/utils/date';

interface RequestManagerProps {
  employees: Employee[];
  currentMY: MonthYear;
  onUpdateEmployee: (empId: string, data: Partial<Employee>) => void;
  isReadOnly?: boolean;
  onClose?: () => void;
}

export const RequestManager: React.FC<RequestManagerProps> = ({
  employees,
  currentMY,
  onUpdateEmployee,
  isReadOnly = false,
  onClose,
}) => {
  const { showDialog } = useDialog();
  const monthKey = `${currentMY.year}-${String(currentMY.month + 1).padStart(2, '0')}`;
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const activeTeam = useMemo(
    () => employees.filter(e => !e.isHidden && e.status === 'active'),
    [employees]
  );
  const [newReqEmpId, setNewReqEmpId] = useState<string>(() => activeTeam[0]?.id || '');
  const [newReqDate, setNewReqDate] = useState<string>(() => `${monthKey}-01`);
  const [newReqType, setNewReqType] = useState<'folga_aviso' | 'troca_turno'>('folga_aviso');
  const [newReqText, setNewReqText] = useState('');

  const { allRequests, totalAllMonthsCount } = useMemo(() => {
    const list: { employee: Employee; request: any; isCurrentMonth: boolean }[] = [];
    let totalHistorical = 0;
    employees.forEach(emp => {
      if (emp.isHidden || emp.status !== 'active') return;
      (emp.requests || []).forEach(req => {
        totalHistorical++;
        const isCurrentMonth = req.date?.startsWith(monthKey);
        if (showAllHistory || req.status === 'pending' || isCurrentMonth) {
          list.push({ employee: emp, request: req, isCurrentMonth });
        }
      });
    });

    list.sort((a, b) => {
      if (a.request.status === 'pending' && b.request.status !== 'pending') return -1;
      if (a.request.status !== 'pending' && b.request.status === 'pending') return 1;
      return new Date(b.request.date || b.request.createdAt).getTime() - new Date(a.request.date || a.request.createdAt).getTime();
    });

    return { allRequests: list, totalAllMonthsCount: totalHistorical };
  }, [employees, monthKey, showAllHistory]);

  const pendingCount = allRequests.filter(r => r.request.status === 'pending').length;

  const handleCreateRequest = (e: React.FormEvent) => {
    e.preventDefault();
    const targetEmp = employees.find(emp => emp.id === (newReqEmpId || activeTeam[0]?.id));
    if (!targetEmp || !newReqDate || !newReqText.trim()) return;
    const newReq = {
      type: newReqType,
      date: newReqDate,
      text: newReqText.trim(),
      status: 'pending' as const,
      createdAt: new Date().toISOString(),
    };
    onUpdateEmployee(targetEmp.id, {
      requests: [...(targetEmp.requests || []), newReq],
    });
    setNewReqText('');
    setShowCreateForm(false);
  };

  return (
    <div className="h-full flex flex-col p-4 sm:p-8 animate-fade-in custom-scrollbar overflow-y-auto">
      <div className="max-w-5xl mx-auto w-full space-y-8">
        
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-zinc-900 border border-[#E2E6EC] dark:border-zinc-800 p-5 rounded-2xl">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 bg-[#F1F4F8] dark:bg-zinc-800 text-[#17202A] dark:text-zinc-200 rounded-xl flex items-center justify-center border border-[#E2E6EC] dark:border-zinc-700">
              <Icon name="assignment" className="text-2xl" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#17202A] dark:text-slate-100">Solicitações da Equipe</h2>
              <p className="text-xs text-[#5B6774] dark:text-zinc-400 mt-0.5 tabular-nums">
                {pendingCount > 0 ? `${pendingCount} pedido${pendingCount > 1 ? 's' : ''} pendente${pendingCount > 1 ? 's' : ''}` : 'Nenhuma pendência aberta'}
                {totalAllMonthsCount > 0 ? ` • ${totalAllMonthsCount} no histórico total` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAllHistory(prev => !prev)}
              aria-pressed={showAllHistory}
              className={`px-3 min-h-[36px] rounded-lg border text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                showAllHistory
                  ? 'bg-[#17202A] border-[#17202A] text-white dark:bg-zinc-100 dark:text-zinc-900'
                  : 'bg-white dark:bg-zinc-800 border-[#E2E6EC] dark:border-zinc-700 text-[#5B6774] dark:text-zinc-300 hover:bg-[#F7F8FA]'
              }`}
            >
              <Icon name="history" className="text-sm" />
              <span>{showAllHistory ? 'Apenas mês atual' : `Ver histórico completo (${totalAllMonthsCount})`}</span>
            </button>

            {!isReadOnly && activeTeam.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (!newReqEmpId && activeTeam[0]) setNewReqEmpId(activeTeam[0].id);
                  setShowCreateForm(prev => !prev);
                }}
                className="px-3.5 min-h-[36px] rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold transition-colors flex items-center gap-1.5"
              >
                <Icon name={showCreateForm ? 'close' : 'add'} className="text-sm" />
                <span>{showCreateForm ? 'Fechar formulário' : 'Nova solicitação'}</span>
              </button>
            )}

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="flex items-center gap-1.5 px-3.5 min-h-[36px] bg-[#F7F8FA] hover:bg-[#EFF3F8] dark:bg-zinc-800 dark:hover:bg-zinc-700 border border-[#E2E6EC] dark:border-zinc-700 text-[#17202A] dark:text-zinc-200 rounded-lg font-semibold text-xs transition-colors"
                title="Voltar para a Grade Principal"
              >
                <Icon name="arrow_back" className="text-sm" />
                <span>Voltar à grade</span>
              </button>
            )}
          </div>
        </div>

        {/* Formulário rápido "Nova solicitação" (P4) */}
        {showCreateForm && !isReadOnly && (
          <form
            onSubmit={handleCreateRequest}
            data-testid="new-request-form"
            className="bg-white dark:bg-zinc-900 border border-[#E2E6EC] dark:border-zinc-800 p-5 rounded-xl space-y-4"
          >
            <h3 className="text-[15px] font-bold text-[#17202A] dark:text-zinc-100">Registrar nova solicitação</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#5B6774] mb-1">Colaborador</label>
                <select
                  value={newReqEmpId || activeTeam[0]?.id || ''}
                  onChange={e => setNewReqEmpId(e.target.value)}
                  aria-label="Colaborador da solicitação"
                  className="w-full min-h-[38px] px-3 rounded-lg border border-[#E2E6EC] dark:border-zinc-700 bg-[#F7F8FA] dark:bg-zinc-800 text-xs font-semibold text-[#17202A] dark:text-zinc-100"
                >
                  {activeTeam.map(emp => (
                    <option key={emp.id} value={emp.id}>{emp.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5B6774] mb-1">Tipo</label>
                <select
                  value={newReqType}
                  onChange={e => setNewReqType(e.target.value as 'folga_aviso' | 'troca_turno')}
                  aria-label="Tipo de solicitação"
                  className="w-full min-h-[38px] px-3 rounded-lg border border-[#E2E6EC] dark:border-zinc-700 bg-[#F7F8FA] dark:bg-zinc-800 text-xs font-semibold text-[#17202A] dark:text-zinc-100"
                >
                  <option value="folga_aviso">Pedido de folga ou aviso</option>
                  <option value="troca_turno">Solicitação de troca de turno</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5B6774] mb-1">Data solicitada</label>
                <input
                  type="date"
                  required
                  value={newReqDate}
                  onChange={e => setNewReqDate(e.target.value)}
                  aria-label="Data da solicitação"
                  className="w-full min-h-[38px] px-3 rounded-lg border border-[#E2E6EC] dark:border-zinc-700 bg-[#F7F8FA] dark:bg-zinc-800 text-xs font-semibold text-[#17202A] dark:text-zinc-100 tabular-nums"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5B6774] mb-1">Motivo ou observação *</label>
              <input
                type="text"
                required
                value={newReqText}
                onChange={e => setNewReqText(e.target.value)}
                placeholder="Ex.: Consulta médica agendada / pedido de folga alinhado com liderança"
                aria-label="Motivo da solicitação"
                className="w-full min-h-[38px] px-3 rounded-lg border border-[#E2E6EC] dark:border-zinc-700 bg-[#F7F8FA] dark:bg-zinc-800 text-[13px] text-[#17202A] dark:text-zinc-100"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="px-3.5 min-h-[36px] rounded-lg border border-[#E2E6EC] dark:border-zinc-700 text-xs font-semibold text-[#5B6774]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 min-h-[36px] rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold"
              >
                Salvar solicitação
              </button>
            </div>
          </form>
        )}

        {/* Requests List */}
        <div className="space-y-4">
          {allRequests.length === 0 ? (
            <div className="bg-white dark:bg-zinc-900 border border-[#E2E6EC] dark:border-zinc-800 p-10 rounded-2xl text-center space-y-3">
               <div className="w-12 h-12 bg-[#F1F4F8] dark:bg-zinc-800 rounded-xl flex items-center justify-center mx-auto text-[#5B6774]">
                 <Icon name="inbox" className="text-2xl" />
               </div>
               <div>
                 <h3 className="text-[15px] font-bold text-[#17202A] dark:text-zinc-200">Nenhuma solicitação neste período</h3>
                 <p className="text-xs text-[#5B6774] mt-1">
                   {showAllHistory
                     ? 'Ainda não há solicitações registradas no histórico da loja.'
                     : 'Não há pedidos pendentes nem registros para o mês selecionado.'}
                 </p>
               </div>
               <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                 {!isReadOnly && activeTeam.length > 0 && (
                   <button
                     type="button"
                     onClick={() => setShowCreateForm(true)}
                     className="px-4 min-h-[36px] rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                   >
                     <Icon name="add" className="text-sm" />
                     <span>Nova solicitação</span>
                   </button>
                 )}
                 {!showAllHistory && totalAllMonthsCount > 0 && (
                   <button
                     type="button"
                     onClick={() => setShowAllHistory(true)}
                     className="px-4 min-h-[36px] rounded-lg border border-[#E2E6EC] dark:border-zinc-700 bg-[#F7F8FA] dark:bg-zinc-800 text-xs font-semibold text-[#17202A] dark:text-zinc-200 inline-flex items-center gap-1.5"
                   >
                     <Icon name="history" className="text-sm" />
                     <span>Consultar histórico ({totalAllMonthsCount})</span>
                   </button>
                 )}
               </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {allRequests.map(({ employee, request: req }, idx) => {
                const reqDate = new Date(req.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
                
                return (
                  <div key={`${employee.id}-${req.createdAt}-${idx}`} className={`p-5 rounded-2xl border transition-all ${
                    req.status === 'pending' ? 'bg-white dark:bg-black border-orange-200 dark:border-orange-900/50 shadow-lg shadow-orange-500/5' :
                    'bg-slate-50 dark:bg-zinc-900/50 border-slate-200 dark:border-zinc-800 opacity-75 hover:opacity-100'
                  }`}>
                    
                    <div className="flex flex-col md:flex-row gap-6">
                      {/* Left: Info */}
                      <div className="flex-1 space-y-4">
                        <div className="flex items-start justify-between">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 bg-slate-100 dark:bg-zinc-800 rounded-xl flex items-center justify-center text-[11px] font-black text-slate-500 uppercase">
                              {employee.name.substring(0, 2)}
                            </div>
                            <div>
                              <h4 className="text-[12px] font-black text-slate-800 dark:text-slate-100 uppercase">{employee.name}</h4>
                              <p className="text-[11px] font-bold text-slate-400 uppercase tracking-widest">{reqDate}</p>
                            </div>
                          </div>
                          
                          <div className="flex items-center gap-2">
                            <span className={`text-[11px] font-black px-3 py-1 rounded-xl uppercase tracking-widest ${
                              req.status === 'granted' ? 'bg-emerald-100 text-emerald-700' :
                              req.status === 'refused' ? 'bg-red-100 text-red-700' :
                              req.status === 'seen' ? 'bg-blue-100 text-blue-700' :
                              'bg-orange-100 text-orange-700 animate-pulse-subtle'
                            }`}>
                              {req.status === 'granted' ? 'Aprovado' : 
                               req.status === 'refused' ? 'Recusado' : 
                               req.status === 'seen' ? 'Visto' : 'Pendente'}
                            </span>
                            {req.type === 'troca_turno' && (
                              <span className="text-[11px] font-black px-3 py-1 rounded-xl uppercase tracking-widest bg-purple-100 text-purple-700 border border-purple-200">
                                Troca de Turno
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="bg-slate-100/50 dark:bg-zinc-950 p-4 rounded-xl border border-slate-200 dark:border-zinc-800">
                          <div className="flex items-center gap-2 mb-2">
                            <Icon name="event" className="text-slate-400 text-sm" />
                            <span className="text-[11px] font-black uppercase text-slate-500 tracking-widest">
                              Data Solicitada: {(req.date || '').split('-').reverse().join('/')}
                            </span>
                          </div>
                          <p className="text-sm font-bold text-slate-700 dark:text-slate-300 leading-relaxed">
                            "{req.text}"
                          </p>
                        </div>
                        
                        {req.feedback && (
                          <div className="pl-4 border-l-2 border-slate-200 dark:border-slate-700 mt-4">
                            <p className="text-[11px] font-black uppercase text-slate-400 mb-1 tracking-widest">Sua Resposta</p>
                            <p className="text-[11px] font-bold text-slate-600 dark:text-slate-400 italic">"{req.feedback}"</p>
                          </div>
                        )}
                      </div>

                      {/* Right: Actions */}
                      {!isReadOnly && req.status === 'pending' && (
                        <div className="flex flex-col gap-2 md:w-56 shrink-0 justify-center border-t md:border-t-0 md:border-l border-slate-200 dark:border-zinc-800 pt-4 md:pt-0 md:pl-6">
                          
                          {/* Folga Normal Action */}
                          {req.type !== 'troca_turno' && (
                            <button 
                              onClick={async () => {
                                const confirmed = await showDialog({
                                  type: 'confirm',
                                  title: 'Conceder Folga (F)',
                                  message: `Isto lançará automaticamente "F" na escala do dia ${(req.date || '').split('-').reverse().join('/')}. Confirmar?`,
                                  confirmText: 'Confirmar Folga',
                                  cancelText: 'Cancelar'
                                });
                                if (confirmed) {
                                  const [year, month, day] = (req.date || '').split('-');
                                  if (year && month && day) {
                                    const mKey = `${year}-${month}`;
                                    const dIdx = parseInt(day, 10) - 1;
                                    const updatedShifts = [...(employee.shifts[mKey] || Array(getDaysInMonthKey(mKey)).fill('T'))];
                                    updatedShifts[dIdx] = 'F';
                                    
                                    const updated = (employee.requests || []).map(r => 
                                      (r.createdAt === req.createdAt) 
                                        ? { ...r, status: 'granted' as const, feedback: 'Folga Oficial (F) concedida e lançada na escala.' } : r
                                    );
                                    onUpdateEmployee(employee.id, { 
                                      requests: updated, 
                                      shifts: { ...employee.shifts, [mKey]: updatedShifts } 
                                    });
                                  }
                                }
                              }}
                              className="w-full px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-[11px] font-black uppercase transition-colors shadow-md shadow-emerald-500/20 active:scale-95 flex items-center justify-center gap-2"
                            >
                              <Icon name="event_available" className="text-sm" /> Dar Folga (F)
                            </button>
                          )}

                          {/* Troca de Turno Action */}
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
                                    
                                    const targetEmp = employees.find(e => e.id === req.targetEmployeeId);
                                    if (targetEmp) {
                                      const myShift = (employee.shifts[mKey] || [])[dIdx] || 'T';
                                      const myHour = (employee.dailyHours[mKey] || [])[dIdx] || employee.workPeriod;
                                      const myPos = (employee.tacticalPositions?.[mKey] || [])[dIdx] || null;
                                      
                                      const theirShift = (targetEmp.shifts[mKey] || [])[dIdx] || 'T';
                                      const theirHour = (targetEmp.dailyHours[mKey] || [])[dIdx] || targetEmp.workPeriod;
                                      const theirPos = (targetEmp.tacticalPositions?.[mKey] || [])[dIdx] || null;
                                      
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
                              className="w-full px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-[11px] font-black uppercase transition-colors shadow-md shadow-purple-500/20 active:scale-95 flex items-center justify-center gap-2"
                            >
                              <Icon name="swap_horiz" className="text-sm" /> Efetuar Troca (Auto)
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
                                  (r.createdAt === req.createdAt) ? { ...r, status: 'granted' as const, feedback: msg.trim() || 'Pedido aprovado.' } : r
                                );
                                onUpdateEmployee(employee.id, { requests: updated });
                              }
                            }}
                            className="w-full px-4 py-2 bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-700 rounded-xl text-[11px] font-black uppercase transition-colors text-slate-700 dark:text-slate-300"
                          >
                            <Icon name="check" className="text-sm inline mr-1" /> Aprovar (Outro)
                          </button>

                          <button 
                            onClick={() => {
                              const updated = (employee.requests || []).map(r => 
                                (r.createdAt === req.createdAt) ? { ...r, status: 'seen' as const, feedback: 'Gestor ciente do aviso.' } : r
                              );
                              onUpdateEmployee(employee.id, { requests: updated });
                            }}
                            className="w-full px-4 py-2 bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-700 rounded-xl text-[11px] font-black uppercase transition-colors text-blue-600 dark:text-blue-400"
                          >
                            <Icon name="visibility" className="text-sm inline mr-1" /> Ciente (Aviso)
                          </button>

                          <button 
                            onClick={async () => {
                              const msg = await showDialog({
                                type: 'prompt',
                                title: 'Recusar Pedido',
                                message: 'Motivo da recusa:',
                                confirmText: 'Recusar',
                                cancelText: 'Cancelar'
                              });
                              if (typeof msg === 'string') {
                                const updated = (employee.requests || []).map(r => 
                                  (r.createdAt === req.createdAt) ? { ...r, status: 'refused' as const, feedback: msg.trim() || 'Pedido recusado sem justificativa.' } : r
                                );
                                onUpdateEmployee(employee.id, { requests: updated });
                              }
                            }}
                            className="w-full px-4 py-2 bg-rose-50 hover:bg-rose-100 dark:bg-rose-900/20 dark:hover:bg-rose-900/40 text-rose-600 rounded-xl text-[11px] font-black uppercase transition-colors"
                          >
                            <Icon name="close" className="text-sm inline mr-1" /> Recusar
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
