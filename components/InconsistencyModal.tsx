import React, { useMemo, useState } from 'react';
import { AllocationReport, Employee, Holiday, JornadaSettings, MonthYear, ShiftType } from '../types';
import { Icon } from './Icon';
import { detectInconsistencies, Inconsistency } from './InconsistencyPanel';
import { ScheduleSuggestionsList } from './ScheduleSuggestionsList';
import { buildScheduleSuggestions } from '../src/engine/audit/schedule-intelligence';
import { DEFAULT_JORNADA_SETTINGS } from '../src/engine/config/schedule-constants';

interface InconsistencyModalProps {
  isOpen: boolean;
  onClose: () => void;
  employees: Employee[];
  currentMY: MonthYear;
  today: Date;
  issues?: Inconsistency[];
  allocationReport?: AllocationReport | null;
  onSelectDay: (idx: number) => void;
  onApplyFix: (empId: string, dayIdx: number, shift: ShiftType) => void;
  onApplyBulkFixes: (updates: { empId: string; dayIdx: number; newShift: ShiftType }[]) => void;
  customHolidays?: Holiday[];
  deletedNationalHolidays?: string[];
  lfCountsAsRest?: boolean;
  minSundayWorkers?: number;
  jornadaSettings?: JornadaSettings;
}

const SEVERITY_RANK: Record<Inconsistency['type'], number> = {
  consecutive_work: 0,
  weekly_rest: 1,
  consecutive_sunday: 2,
  sunday_understaffed: 3,
  shift_understaffed: 4,
};

export const InconsistencyModal: React.FC<InconsistencyModalProps> = ({
  isOpen,
  onClose,
  employees,
  currentMY,
  today,
  issues: externalIssues,
  allocationReport,
  onSelectDay,
  onApplyFix,
  onApplyBulkFixes,
  customHolidays = [],
  deletedNationalHolidays = [],
  lfCountsAsRest = false,
  minSundayWorkers,
  jornadaSettings,
}) => {
  const [filterType, setFilterType] = useState<'all' | 'consecutive_work' | 'weekly_rest' | 'consecutive_sunday' | 'sunday_understaffed' | 'shift_understaffed'>('all');
  const [activeSection, setActiveSection] = useState<'alerts' | 'suggestions'>('alerts');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const resolvedMinSunday =
    minSundayWorkers ?? jornadaSettings?.minSundayWorkers ?? DEFAULT_JORNADA_SETTINGS.minSundayWorkers;

  // P0.2: Fonte única de contagem compartilhada com o badge do Header (zero divergência)
  const rawIssues = useMemo(
    () =>
      externalIssues ??
      detectInconsistencies(employees, currentMY.year, currentMY.month, today, {
        lfCountsAsRest,
        customHolidays,
        deletedNationalHolidays,
        minSundayWorkers: resolvedMinSunday,
        jornadaSettings,
      }),
    [externalIssues, employees, currentMY, today, lfCountsAsRest, customHolidays, deletedNationalHolidays, resolvedMinSunday, jornadaSettings]
  );

  // P3: Ordenado estritamente por gravidade (CLT >7d -> Folga 5x2 -> Domingo 1x1 -> Piso domingo)
  const issues = useMemo(
    () =>
      [...rawIssues].sort((a, b) => {
        const diff = (SEVERITY_RANK[a.type] ?? 9) - (SEVERITY_RANK[b.type] ?? 9);
        if (diff !== 0) return diff;
        return a.dayIdx - b.dayIdx;
      }),
    [rawIssues]
  );

  const suggestionsCount = useMemo(
    () =>
      buildScheduleSuggestions(employees, currentMY.year, currentMY.month, {
        customHolidays,
        lfCountsAsRest,
        minSundayWorkers: resolvedMinSunday,
      }).length,
    [employees, currentMY, customHolidays, lfCountsAsRest, resolvedMinSunday]
  );

  const filteredIssues = useMemo(() => {
    if (filterType === 'all') return issues;
    return issues.filter(i => i.type === filterType);
  }, [issues, filterType]);

  // P3: Agrupar alertas repetidos do mesmo colaborador para leitura rápida e resolução em lote
  const groupedIssues = useMemo(() => {
    const map = new Map<
      string,
      {
        groupKey: string;
        displayName: string;
        highestSeverity: Inconsistency['type'];
        items: Inconsistency[];
      }
    >();

    for (const issue of filteredIssues) {
      const empObj = employees.find(e => e.id === issue.empId);
      const groupKey = issue.empId || `store_${issue.type}`;
      const displayName = empObj ? empObj.name : issue.empName || 'Operação da Loja';
      const existing = map.get(groupKey);
      if (existing) {
        existing.items.push(issue);
        if ((SEVERITY_RANK[issue.type] ?? 9) < (SEVERITY_RANK[existing.highestSeverity] ?? 9)) {
          existing.highestSeverity = issue.type;
        }
      } else {
        map.set(groupKey, {
          groupKey,
          displayName,
          highestSeverity: issue.type,
          items: [issue],
        });
      }
    }

    return Array.from(map.values()).sort(
      (a, b) => (SEVERITY_RANK[a.highestSeverity] ?? 9) - (SEVERITY_RANK[b.highestSeverity] ?? 9)
    );
  }, [filteredIssues, employees]);

  const workIssuesCount = issues.filter(i => i.type === 'consecutive_work').length;
  const weeklyRestIssuesCount = issues.filter(i => i.type === 'weekly_rest').length;
  const sundayIssuesCount = issues.filter(i => i.type === 'consecutive_sunday').length;
  const understaffedCount = issues.filter(i => i.type === 'sunday_understaffed').length;
  const shiftCoverageCount = issues.filter(i => i.type === 'shift_understaffed').length;

  if (!isOpen) return null;

  const handleApplyFix = (issue: Inconsistency) => {
    if (!issue.fix) return;
    onApplyFix(issue.fix.empId, issue.fix.dayIdx, issue.fix.newShift);
  };

  const handleApplyGroupFixes = (groupItems: Inconsistency[]) => {
    const seen = new Set<string>();
    const updates: { empId: string; dayIdx: number; newShift: ShiftType }[] = [];
    for (const item of groupItems) {
      if (!item.fix) continue;
      const key = `${item.fix.empId}_${item.fix.dayIdx}`;
      if (seen.has(key)) continue;
      seen.add(key);
      updates.push({
        empId: item.fix.empId,
        dayIdx: item.fix.dayIdx,
        newShift: item.fix.newShift,
      });
    }
    if (updates.length > 0) {
      onApplyBulkFixes(updates);
    }
  };

  const handleApplyAll = () => {
    const MIN_WORKERS = resolvedMinSunday;
    const fixesAppliedPerDay = new Map<number, number>();
    const bulkUpdates: { empId: string; dayIdx: number; newShift: ShiftType }[] = [];

    // Prioridade 1: teto legal de dias corridos e folga da semana Seg–Dom
    const workInconsistencies = issues.filter(i => i.type === 'consecutive_work' || i.type === 'weekly_rest');
    for (const issue of workInconsistencies) {
      if (issue.fix) {
        bulkUpdates.push({
          empId: issue.fix.empId,
          dayIdx: issue.fix.dayIdx,
          newShift: issue.fix.newShift,
        });
        if (new Date(currentMY.year, currentMY.month, issue.fix.dayIdx + 1).getDay() === 0) {
          fixesAppliedPerDay.set(issue.fix.dayIdx, (fixesAppliedPerDay.get(issue.fix.dayIdx) || 0) + 1);
        }
      }
    }

    // Prioridade 2: Domingo quebrando o revezamento (1x1 na nova jornada)
    const sundayInconsistencies = issues.filter(i => i.type === 'consecutive_sunday');
    const mKey = `${currentMY.year}-${String(currentMY.month + 1).padStart(2, '0')}`;

    for (const issue of sundayInconsistencies) {
      if (!issue.fix) continue;
      const dayIdx = issue.fix.dayIdx;
      const currentWorkers = employees.filter(e => {
        if (e.isYoungApprentice || e.status !== 'active') return false;
        const shift = e.shifts[mKey]?.[dayIdx];
        return shift === 'T' || ['P1', 'PC', 'P2', 'P3', 'P4', 'ESTQ'].includes(shift as string);
      }).length;

      const alreadyScheduledOff = fixesAppliedPerDay.get(dayIdx) ?? 0;
      if (currentWorkers - alreadyScheduledOff - 1 >= MIN_WORKERS) {
        bulkUpdates.push({
          empId: issue.fix.empId,
          dayIdx: issue.fix.dayIdx,
          newShift: issue.fix.newShift,
        });
        fixesAppliedPerDay.set(dayIdx, alreadyScheduledOff + 1);
      }
    }

    if (bulkUpdates.length > 0) {
      onApplyBulkFixes(bulkUpdates);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-zinc-950/55 animate-fade-in">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Central de Alertas"
        className="bg-white dark:bg-zinc-900 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden border border-[#E2E6EC] dark:border-zinc-800"
      >
        {/* Header neutro profissional (sem parede vermelha/laranja) */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-[#E2E6EC] dark:border-zinc-800 bg-white dark:bg-zinc-900 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              workIssuesCount > 0
                ? 'bg-red-50 text-red-600 border border-red-200 dark:bg-red-950/40 dark:border-red-900'
                : issues.length > 0
                ? 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:border-amber-900'
                : 'bg-emerald-50 text-emerald-600 border border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-900'
            }`}>
              <Icon name={issues.length === 0 ? 'verified' : 'warning'} className="text-xl" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-[#17202A] dark:text-zinc-100">Central de Alertas</h2>
                <span
                  data-testid="alert-modal-total-count"
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                    issues.length > 0
                      ? 'bg-red-600 text-white'
                      : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                  }`}
                >
                  {issues.length}
                </span>
              </div>
              <p className="text-xs text-[#5B6774] dark:text-zinc-400">
                {issues.length === 0
                  ? 'Nenhuma inconsistência encontrada neste mês.'
                  : `${issues.length} alerta${issues.length > 1 ? 's' : ''} agrupado${issues.length > 1 ? 's' : ''} em ${groupedIssues.length} colaborador${groupedIssues.length > 1 ? 'es' : '/frente'}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeSection === 'alerts' && issues.some(i => i.fix) && (
              <button
                type="button"
                onClick={handleApplyAll}
                className="flex items-center gap-1.5 px-3.5 min-h-[36px] bg-orange-500 hover:bg-orange-600 text-white rounded-lg font-semibold text-xs transition-colors"
              >
                <Icon name="auto_fix_high" className="text-sm" />
                <span>Resolver em lote</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar Central de Alertas"
              className="w-9 h-9 flex items-center justify-center text-[#5B6774] hover:text-[#17202A] hover:bg-[#F7F8FA] dark:hover:bg-zinc-800 rounded-lg transition-colors"
            >
              <Icon name="close" className="text-xl" />
            </button>
          </div>
        </div>

        {/* Separação clara entre Alertas Reais (mesmo número do badge) e Sugestões Opcionais */}
        <div className="flex flex-col gap-2 px-6 py-3 border-b border-[#E2E6EC] dark:border-zinc-800 bg-[#F7F8FA] dark:bg-zinc-900/60 shrink-0">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex items-center bg-white dark:bg-zinc-800 p-0.5 rounded-lg border border-[#E2E6EC] dark:border-zinc-700">
              <button
                type="button"
                onClick={() => setActiveSection('alerts')}
                className={`px-3 min-h-[32px] rounded-md text-xs font-semibold tabular-nums transition-colors ${
                  activeSection === 'alerts'
                    ? 'bg-orange-500 text-white'
                    : 'text-[#5B6774] dark:text-zinc-300 hover:text-[#17202A]'
                }`}
              >
                Alertas da escala ({issues.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveSection('suggestions')}
                className={`px-3 min-h-[32px] rounded-md text-xs font-semibold tabular-nums transition-colors ${
                  activeSection === 'suggestions'
                    ? 'bg-orange-500 text-white'
                    : 'text-[#5B6774] dark:text-zinc-300 hover:text-[#17202A]'
                }`}
              >
                Sugestões opcionais ({suggestionsCount})
              </button>
            </div>
          </div>

          {activeSection === 'alerts' && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setFilterType('all')}
                className={`px-3 min-h-[32px] rounded-lg text-xs font-semibold tabular-nums transition-colors whitespace-nowrap border ${
                  filterType === 'all'
                    ? 'bg-[#17202A] border-[#17202A] text-white dark:bg-zinc-100 dark:text-zinc-900'
                    : 'bg-white dark:bg-zinc-800 border-[#E2E6EC] dark:border-zinc-700 text-[#5B6774] dark:text-zinc-300 hover:bg-[#EFF3F8]'
                }`}
              >
                Todos ({issues.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterType('consecutive_work')}
                className={`px-3 min-h-[32px] rounded-lg text-xs font-semibold tabular-nums transition-colors flex items-center gap-1.5 whitespace-nowrap border ${
                  filterType === 'consecutive_work'
                    ? 'bg-red-600 border-red-700 text-white'
                    : 'bg-white dark:bg-zinc-800 border-[#E2E6EC] dark:border-zinc-700 text-[#5B6774] dark:text-zinc-300 hover:bg-[#EFF3F8]'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-red-600 inline-block" />
                Crítico CLT 7+ dias ({workIssuesCount})
              </button>
              <button
                type="button"
                onClick={() => setFilterType('weekly_rest')}
                className={`px-3 min-h-[32px] rounded-lg text-xs font-semibold tabular-nums transition-colors flex items-center gap-1.5 whitespace-nowrap border ${
                  filterType === 'weekly_rest'
                    ? 'bg-amber-600 border-amber-700 text-white'
                    : 'bg-white dark:bg-zinc-800 border-[#E2E6EC] dark:border-zinc-700 text-[#5B6774] dark:text-zinc-300 hover:bg-[#EFF3F8]'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
                Folgas Seg–Dom ({weeklyRestIssuesCount})
              </button>
              <button
                type="button"
                onClick={() => setFilterType('consecutive_sunday')}
                className={`px-3 min-h-[32px] rounded-lg text-xs font-semibold tabular-nums transition-colors flex items-center gap-1.5 whitespace-nowrap border ${
                  filterType === 'consecutive_sunday'
                    ? 'bg-amber-600 border-amber-700 text-white'
                    : 'bg-white dark:bg-zinc-800 border-[#E2E6EC] dark:border-zinc-700 text-[#5B6774] dark:text-zinc-300 hover:bg-[#EFF3F8]'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
                Domingo 1x1 ({sundayIssuesCount})
              </button>
              <button
                type="button"
                onClick={() => setFilterType('sunday_understaffed')}
                className={`px-3 min-h-[32px] rounded-lg text-xs font-semibold tabular-nums transition-colors flex items-center gap-1.5 whitespace-nowrap border ${
                  filterType === 'sunday_understaffed'
                    ? 'bg-slate-700 border-slate-800 text-white'
                    : 'bg-white dark:bg-zinc-800 border-[#E2E6EC] dark:border-zinc-700 text-[#5B6774] dark:text-zinc-300 hover:bg-[#EFF3F8]'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-slate-500 inline-block" />
                Piso de domingo ({understaffedCount})
              </button>
              <button
                type="button"
                onClick={() => setFilterType('shift_understaffed')}
                className={`px-3 min-h-[32px] rounded-lg text-xs font-semibold tabular-nums transition-colors flex items-center gap-1.5 whitespace-nowrap border ${
                  filterType === 'shift_understaffed'
                    ? 'bg-amber-600 border-amber-700 text-white'
                    : 'bg-white dark:bg-zinc-800 border-[#E2E6EC] dark:border-zinc-700 text-[#5B6774] dark:text-zinc-300 hover:bg-[#EFF3F8]'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
                Turnos do dia ({shiftCoverageCount})
              </button>
            </div>
          )}
        </div>

        {/* Content list */}
        <div className="flex-1 overflow-y-auto custom-scrollbar bg-[#F7F8FA] dark:bg-zinc-950">
          {activeSection === 'suggestions' ? (
            <ScheduleSuggestionsList
              employees={employees}
              currentMY={currentMY}
              customHolidays={customHolidays}
              lfCountsAsRest={lfCountsAsRest}
              minSundayWorkers={resolvedMinSunday}
              onApplyFix={onApplyFix}
              onSelectDay={onSelectDay}
            />
          ) : (
            <div className="p-5 space-y-3" data-testid="grouped-alerts-list">
              {groupedIssues.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center bg-white dark:bg-zinc-900 rounded-xl border border-[#E2E6EC] dark:border-zinc-800">
                  <div className="w-12 h-12 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 rounded-xl flex items-center justify-center mb-3 border border-emerald-200 dark:border-emerald-900">
                    <Icon name="verified" className="text-2xl" fill />
                  </div>
                  <h3 className="text-[15px] font-bold text-[#17202A] dark:text-white">Escala em conformidade</h3>
                  <p className="text-xs text-[#5B6774] dark:text-zinc-400 mt-1 max-w-sm">
                    Nenhum alerta encontrado para o filtro selecionado.
                  </p>
                </div>
              ) : (
                groupedIssues.map(group => {
                  const isCollapsed = Boolean(collapsedGroups[group.groupKey]);
                  const fixableInGroup = group.items.filter(i => Boolean(i.fix));
                  const hasCritical = group.items.some(i => i.type === 'consecutive_work');

                  return (
                    <div
                      key={group.groupKey}
                      data-alert-group={group.displayName}
                      className="bg-white dark:bg-zinc-900 rounded-xl border border-[#E2E6EC] dark:border-zinc-800 overflow-hidden"
                    >
                      <div className="px-4 py-2.5 bg-[#F7F8FA] dark:bg-zinc-800/60 border-b border-[#E2E6EC] dark:border-zinc-800 flex items-center justify-between gap-3 flex-wrap">
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedGroups(prev => ({ ...prev, [group.groupKey]: !prev[group.groupKey] }))
                          }
                          aria-expanded={!isCollapsed}
                          className="flex items-center gap-2 min-w-0 text-left min-h-[32px]"
                        >
                          <Icon
                            name={isCollapsed ? 'chevron_right' : 'expand_more'}
                            className="text-base text-[#5B6774] shrink-0"
                          />
                          <span className="text-[15px] font-semibold text-[#17202A] dark:text-white truncate">
                            {group.displayName}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums shrink-0 ${
                              hasCritical
                                ? 'bg-red-100 text-red-800 border border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-900'
                                : 'bg-amber-100 text-amber-900 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-900'
                            }`}
                          >
                            {group.items.length} {group.items.length === 1 ? 'alerta' : 'alertas'}
                          </span>
                        </button>

                        {fixableInGroup.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleApplyGroupFixes(fixableInGroup)}
                            className="px-3 min-h-[32px] rounded-lg bg-orange-50 hover:bg-orange-100 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 border border-orange-200 dark:border-orange-800 text-xs font-semibold transition-colors flex items-center gap-1"
                          >
                            <Icon name="done_all" className="text-sm" />
                            <span>Resolver {fixableInGroup.length} deste colaborador</span>
                          </button>
                        )}
                      </div>

                      {!isCollapsed && (
                        <div className="divide-y divide-[#E2E6EC] dark:divide-zinc-800">
                          {group.items.map(issue => {
                            const isCritical = issue.type === 'consecutive_work';
                            return (
                              <div
                                key={issue.id}
                                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                              >
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span
                                      className={`text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border ${
                                        isCritical
                                          ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-900'
                                          : issue.type === 'weekly_rest' || issue.type === 'consecutive_sunday'
                                          ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900'
                                          : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700'
                                      }`}
                                    >
                                      {issue.type === 'consecutive_work'
                                        ? 'Crítico CLT • 7+ dias seguidos'
                                        : issue.type === 'weekly_rest'
                                        ? 'Semana Seg–Dom (faltam folgas)'
                                        : issue.type === 'consecutive_sunday'
                                        ? 'Domingo 1x1'
                                        : issue.type === 'shift_understaffed'
                                        ? 'Cobertura por dia e turno'
                                        : 'Piso de domingo'}
                                    </span>
                                  </div>
                                  <p className="text-[13px] text-[#17202A] dark:text-zinc-200">
                                    {issue.detail}
                                  </p>
                                  {issue.fix && (
                                    <p className="text-xs text-[#5B6774] dark:text-zinc-400 flex items-center gap-1">
                                      <Icon name="auto_fix_high" className="text-xs text-orange-500" />
                                      <span>Correção sugerida: <strong className="text-[#17202A] dark:text-zinc-200">{issue.fix.label}</strong></span>
                                    </p>
                                  )}
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onSelectDay(issue.dayIdx);
                                      onClose();
                                    }}
                                    className="px-3 min-h-[32px] text-xs font-semibold text-[#17202A] dark:text-zinc-200 bg-white dark:bg-zinc-800 hover:bg-[#F7F8FA] dark:hover:bg-zinc-700 border border-[#E2E6EC] dark:border-zinc-700 rounded-lg transition-colors flex items-center gap-1"
                                  >
                                    <Icon name="arrow_forward" className="text-sm" />
                                    <span>Ver dia</span>
                                  </button>
                                  {issue.fix && (
                                    <button
                                      type="button"
                                      onClick={() => handleApplyFix(issue)}
                                      className="px-3 min-h-[32px] text-xs font-semibold text-white bg-orange-500 hover:bg-orange-600 rounded-lg transition-colors flex items-center gap-1"
                                    >
                                      <Icon name="check" className="text-sm" />
                                      <span>Aplicar</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Relatório do motor de alocação V2 (relaxamentos / capacidade / picos) */}
        {allocationReport &&
          allocationReport.monthKey === `${currentMY.year}-${String(currentMY.month + 1).padStart(2, '0')}` &&
          (allocationReport.relaxations.length > 0 ||
            allocationReport.capacityWarnings.length > 0 ||
            allocationReport.displacedPreferences.length > 0 ||
            Boolean(allocationReport.peakRestSummary)) && (
            <div className="px-6 py-3 border-t border-slate-100 dark:border-zinc-800 bg-amber-50/70 dark:bg-amber-950/20 max-h-40 overflow-y-auto custom-scrollbar space-y-1.5">
              <p className="text-[11px] font-black uppercase tracking-wider text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                <Icon name="psychology" className="text-sm" />
                Relatório do Motor de Folgas (teto teórico {(allocationReport.theoreticalMaxPresence * 100).toFixed(1)}%)
              </p>
              {allocationReport.peakRestSummary && (
                <p className="text-[11px] text-slate-700 dark:text-zinc-200 font-semibold">
                  • Folgas em dias de pico: {allocationReport.peakRestSummary.sazonal} de Sazonais · {allocationReport.peakRestSummary.clt} de CLT
                </p>
              )}
              {allocationReport.capacityWarnings.map((w, idx) => (
                <p key={`cap-${idx}`} className="text-[11px] text-amber-800 dark:text-amber-300 font-medium">
                  • {w}
                </p>
              ))}
              {allocationReport.relaxations.map((r, idx) => (
                <p key={`rel-${idx}`} className="text-[11px] text-amber-900 dark:text-amber-200 font-medium">
                  • [{r.dateStr} • {r.rule}] {r.reason} — {r.alternative}
                </p>
              ))}
              {allocationReport.displacedPreferences.length > 0 && (
                <p className="text-[11px] text-slate-600 dark:text-zinc-300 font-medium">
                  • {allocationReport.displacedPreferences.length} folga(s) fixa(s) realocada(s) fora de dias de pico.
                </p>
              )}
            </div>
          )}

        {/* Footer */}
        <div className="p-4 border-t border-slate-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex items-center justify-between text-xs font-medium text-slate-500 dark:text-zinc-400">
          <span>* Domingo segue o revezamento 1x1 desde 20/12/2026 (primeiro domingo da 5x2; 13/12 não conta). “Corrigir Todos” não aplica sugestões inteligentes — elas são aprovadas uma a uma.</span>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-300 rounded-xl font-bold transition-all"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
