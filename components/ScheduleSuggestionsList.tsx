import React, { useMemo, useState } from 'react';
import { Employee, Holiday, MonthYear, ShiftType } from '../types';
import { Icon } from './Icon';
import {
  buildScheduleSuggestions,
  suggestionShiftLabel,
  ScheduleSuggestion,
} from '../src/engine/audit/schedule-intelligence';

interface ScheduleSuggestionsListProps {
  employees: Employee[];
  currentMY: MonthYear;
  customHolidays?: Holiday[];
  lfCountsAsRest?: boolean;
  minSundayWorkers?: number;
  onApplyFix: (empId: string, dayIdx: number, shift: ShiftType) => void;
  onSelectDay?: (idx: number) => void;
}

const KIND_LABELS: Record<ScheduleSuggestion['kind'], string> = {
  remove_extra_rest: 'Folga a mais',
  add_missing_rest: 'Folga faltando',
  fix_sunday_rotation: 'Domingo 1x1',
  cover_understaffed_day: 'Cobertura do dia',
};

/**
 * Sugestões do motor de inteligência (item B). Nada é aplicado
 * automaticamente: o gestor aprova uma a uma (pelo mesmo caminho da
 * edição manual, via onApplyFix) ou descarta. Descartar é local à
 * sessão do painel/modal.
 */
export const ScheduleSuggestionsList: React.FC<ScheduleSuggestionsListProps> = ({
  employees,
  currentMY,
  customHolidays = [],
  lfCountsAsRest = false,
  minSundayWorkers = 6,
  onApplyFix,
  onSelectDay,
}) => {
  const [discarded, setDiscarded] = useState<Set<string>>(new Set());

  const suggestions = useMemo(
    () =>
      buildScheduleSuggestions(employees, currentMY.year, currentMY.month, {
        customHolidays,
        lfCountsAsRest,
        minSundayWorkers,
      }).filter(s => !discarded.has(s.id)),
    [employees, currentMY.year, currentMY.month, customHolidays, lfCountsAsRest, minSundayWorkers, discarded]
  );

  if (suggestions.length === 0) return null;

  return (
    <div className="border-b border-violet-100 dark:border-violet-900/50 bg-violet-50/60 dark:bg-violet-950/20">
      <div className="px-5 py-3 flex items-center gap-2">
        <Icon name="auto_awesome" className="text-violet-600 dark:text-violet-400 text-base" />
        <h5 className="text-xs font-black uppercase tracking-wide text-violet-800 dark:text-violet-200">
          Sugestões inteligentes ({suggestions.length})
        </h5>
        <span className="text-[11px] font-medium text-violet-500 dark:text-violet-400">
          Nada é aplicado sem sua aprovação
        </span>
      </div>
      <div className="divide-y divide-violet-100 dark:divide-violet-900/40 max-h-80 overflow-y-auto custom-scrollbar">
        {suggestions.map(suggestion => (
          <div key={suggestion.id} className="px-5 py-3.5">
            <div className="flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] font-extrabold text-slate-900 dark:text-white">
                    {suggestion.empName}
                  </span>
                  <span className="text-[10px] font-extrabold uppercase tracking-wide px-1.5 py-0.5 rounded-full bg-violet-100 dark:bg-violet-900/50 text-violet-700 dark:text-violet-300">
                    {KIND_LABELS[suggestion.kind]}
                  </span>
                </div>
                <p className="text-xs font-bold text-slate-700 dark:text-zinc-200 mt-1">
                  {suggestion.title}: {suggestionShiftLabel(suggestion.fromShift)} → {suggestionShiftLabel(suggestion.toShift)}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 font-medium mt-0.5">
                  {suggestion.reason}
                </p>
                <p className="text-[11px] font-bold text-slate-500 dark:text-zinc-400 mt-1">
                  Antes: {suggestion.beforeLabel} · Depois: {suggestion.afterLabel}
                </p>
              </div>
              <div className="flex flex-col gap-1.5 flex-shrink-0">
                {onSelectDay && (
                  <button
                    onClick={() => onSelectDay(suggestion.dayIdx)}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-extrabold text-slate-600 dark:text-zinc-300 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-lg transition-all"
                  >
                    <Icon name="arrow_forward" className="text-[11px]" />
                    Ver
                  </button>
                )}
                <button
                  onClick={() => onApplyFix(suggestion.empId, suggestion.dayIdx, suggestion.toShift)}
                  className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-extrabold text-white bg-violet-600 hover:bg-violet-700 rounded-lg transition-all"
                >
                  <Icon name="check" className="text-[11px]" />
                  Aplicar
                </button>
                <button
                  onClick={() =>
                    setDiscarded(prev => {
                      const next = new Set(prev);
                      next.add(suggestion.id);
                      return next;
                    })
                  }
                  className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-extrabold text-slate-500 dark:text-zinc-400 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 rounded-lg transition-all"
                >
                  <Icon name="close" className="text-[11px]" />
                  Descartar
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
