
import React, { useEffect, useMemo, useState } from 'react';
import { Employee, Holiday, JornadaSettings, MonthYear, ShiftType } from '../types';
import { Icon } from './Icon';
import { getPrevMonthConsecutive, getPrevMonthWorkStreak, isWorkingShift, resolveEffectiveShift } from '../hooks/useScheduleEngine';
import { getShortName, isEmployeeActiveInMonth } from '../constants';
import { computeWorkStreaks, getEffectiveShiftsForMonth } from '../src/engine/shifts/effective-shift';
import { DEFAULT_JORNADA_SETTINGS, maxConsecutiveSundaysOnDate, SUNDAY_ONE_BY_ONE_EFFECTIVE_DATE } from '../src/engine/config/schedule-constants';
import { auditEmployeeWeeklyRests, buildScheduleSuggestions } from '../src/engine/audit/schedule-intelligence';
import { evaluateMonthShiftCoverage } from '../src/engine/audit/shift-coverage-audit';
import { ScheduleSuggestionsList } from './ScheduleSuggestionsList';


interface InconsistencyPanelProps {
  employees:      Employee[];
  currentMY:      MonthYear;
  today:          Date;
  onSelectDay:    (idx: number) => void;
  onApplyFix:     (empId: string, dayIdx: number, shift: ShiftType) => void;
  onApplyBulkFixes: (updates: { empId: string, dayIdx: number, newShift: ShiftType }[]) => void;
  customHolidays?: Holiday[];
  deletedNationalHolidays?: string[];
  lfCountsAsRest?: boolean;
  minSundayWorkers?: number;
  jornadaSettings?: JornadaSettings;
}

// ─── Types ────────────────────────────────────────────────────────────────────

export interface Fix {
  label:    string;   // e.g. "Dar folga no dia 15"
  empId:    string;
  dayIdx:   number;
  newShift: ShiftType;
}

export interface Inconsistency {
  id:       string;
  empId:    string;    // '' for team-wide issues
  empName:  string;
  type:     'consecutive_work' | 'weekly_rest' | 'consecutive_sunday' | 'sunday_understaffed' | 'shift_understaffed';
  detail:   string;
  dayIdx:   number;
  severity: 'error' | 'warning';
  fix:      Fix | null;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

// Só dia efetivamente trabalhado na loja ('T' e códigos táticos de trabalho)
// conta para o contador de dias consecutivos e para presença no domingo.
// AT (atestado), C (curso) e demais ausências NÃO contam: zeram o contador.
// 'C' em especial não é presença na loja (o aprendiz está no curso).
// O turno efetivo de cada dia vem de `resolveEffectiveShift` (única fonte
// de verdade, igual à grade): dia ausente na matriz vale 'T', nunca 'F'.
// A versão anterior deste arquivo usava `shifts[dayIdx] || 'F'`, o que
// escondia violações de colaboradores com a escala ainda não materializada.
const isStorePresence = (s: string | undefined): boolean => isWorkingShift(s);

// ─── Detection ────────────────────────────────────────────────────────────────

export interface DetectInconsistenciesOptions {
  lfCountsAsRest?: boolean;
  customHolidays?: Holiday[];
  deletedNationalHolidays?: string[];
  minSundayWorkers?: number;
  jornadaSettings?: JornadaSettings;
  fiveByTwoRestMode?: 'strict' | 'flexible';
  configuredMaxConsecutiveSundays?: number;
}

export function detectInconsistencies(
  employees:  Employee[],
  year:       number,
  month:      number,    // 0-indexed
  _today?:     Date,
  options: DetectInconsistenciesOptions = {}
): Inconsistency[] {
  const results:    Inconsistency[] = [];
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;
  const effectiveSettings = options.jornadaSettings || DEFAULT_JORNADA_SETTINGS;
  const effectiveMinSunday =
    typeof options.minSundayWorkers === 'number'
      ? options.minSundayWorkers
      : (options.jornadaSettings?.minSundayWorkers ?? DEFAULT_JORNADA_SETTINGS.minSundayWorkers);
  const effectiveFiveByTwoMode =
    options.fiveByTwoRestMode ??
    options.jornadaSettings?.rulesConfig?.fiveByTwoRestMode ??
    'strict';
  const configuredMaxSundays =
    options.configuredMaxConsecutiveSundays ??
    options.jornadaSettings?.rulesConfig?.maxConsecutiveSundays ??
    2;

  // Previous month work streaks & consecutive Sundays
  const prevWorkStreaks = getPrevMonthWorkStreak(employees, year, month);
  const prevMonthConsecs = getPrevMonthConsecutive(employees.filter(e => e.status === 'active' && !e.isYoungApprentice), year, month);

  // Build Sundays list for this month only
  const sundaysThisMonth: number[] = [];
  for (let d = 0; d < daysInMonth; d++) {
    if (new Date(year, month, d + 1).getDay() === 0) sundaysThisMonth.push(d);
  }

  for (const emp of employees) {
    if (!isEmployeeActiveInMonth(emp, year, month) || emp.isYoungApprentice) continue;

    // ── Rule 1: teto legal CLT — 7 ou mais dias corridos de trabalho,
    // em qualquer jornada, incluindo carryover do mês anterior. Seis
    // dias corridos entre duas semanas Seg–Dom válidas (2 folgas em
    // cada uma no 5x2) NÃO é violação: quem audita a folga da semana
    // é a Rule 1b, por semana Segunda–Domingo. TODAS as sequências
    // infratoras do mês são reportadas — uma por sequência, no dia em
    // que o teto é ultrapassado. AT, C e demais ausências zeram o
    // contador (ver `computeWorkStreaks`).
    const prevStreak = prevWorkStreaks.get(emp.id) || 0;
    const effectiveShifts = getEffectiveShiftsForMonth(emp, year, month);
    const { violations } = computeWorkStreaks(effectiveShifts, prevStreak, 6);

    for (const v of violations) {
      const d = v.dayIdx;
      const fixDayNum = d + 1;
      const limitDay = v.runLength; // 7º dia corrido: teto legal CLT
      const detailMsg = v.startedInPrevMonth
        ? `${limitDay}º dia consecutivo de trabalho sem folga (${prevStreak} dia(s) no mês anterior + ${d + 1} neste mês) — acima do teto legal de 6 dias corridos. Folga obrigatória no dia ${fixDayNum}!`
        : `${limitDay}º dia consecutivo de trabalho sem folga (dia ${v.streakStartIdx + 1} → dia ${d + 1}) — acima do teto legal de 6 dias corridos. Folga obrigatória no dia ${fixDayNum}!`;

      results.push({
        id: `${emp.id}-6x1-${v.streakStartIdx}-${d}`,
        empId: emp.id,
        empName: emp.name,
        type: 'consecutive_work',
        severity: 'error',
        detail: detailMsg,
        dayIdx: d,
        fix: {
          label: `Dar folga no ${limitDay}º dia (dia ${fixDayNum})`,
          empId: emp.id,
          dayIdx: d,
          newShift: 'F',
        },
      });
    }

    // ── Rule 1b: folgas da semana Segunda–Domingo — 2 por semana no
    // 5x2 (desde 14/12/2026), 1 por semana no 6x1, incluindo dias de
    // meses vizinhos nas pontas. É o que pega a semana com 1 ou 0
    // folgas mesmo sem sequência longa de dias corridos (ex.: semana
    // do Natal, em que o LF de 25/12 zera a sequência mas não conta
    // como folga semanal).
    for (const w of auditEmployeeWeeklyRests(emp, year, month, {
      lfCountsAsRest: options.lfCountsAsRest,
      customHolidays: options.customHolidays,
      fiveByTwoRestMode: effectiveFiveByTwoMode,
    })) {
      const fixDayNum = w.fixDayIdx !== null ? w.fixDayIdx + 1 : null;
      results.push({
        id: `${emp.id}-weekly-rest-${w.weekStartDate}`,
        empId: emp.id,
        empName: emp.name,
        type: 'weekly_rest',
        severity: 'error',
        detail:
          `Semana Seg–Dom ${w.weekLabel} (${w.jornada}) com apenas ${w.restsInWeek} folga(s) da jornada — ` +
          `o ${w.jornada} pede ${w.requiredRests} por semana, falta(m) ${w.missingRests}.` +
          (fixDayNum !== null ? ` Folga obrigatória ainda nesta semana (ex.: dia ${fixDayNum}).` : ''),
        dayIdx: w.dayIdx,
        fix: w.fixDayIdx !== null
          ? {
              label: `Dar folga no dia ${fixDayNum} para fechar a semana ${w.weekLabel}`,
              empId: emp.id,
              dayIdx: w.fixDayIdx,
              newShift: 'F',
            }
          : null,
      });
    }

    // ── Rule 2: revezamento de domingos — 1x1 desde 20/12/2026 (2º
    // domingo seguido já quebra); antes, teto configurado/padrão 2x1.
    const initialStreak = prevMonthConsecs.get(emp.id) || 0;
    let currentStreak = initialStreak;
    let streakIndices: number[] = []; 

    for (const sunIdx of sundaysThisMonth) {
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(sunIdx + 1).padStart(2, '0')}`;
      const s = resolveEffectiveShift(emp, dateStr, monthKey, sunIdx);

      // Marco zero do 1x1 (20/12/2026): 13/12 não conta.
      if (dateStr === SUNDAY_ONE_BY_ONE_EFFECTIVE_DATE) {
        currentStreak = 0;
        streakIndices = [];
      }
      if (isWorkingShift(s)) {
        currentStreak++;
        streakIndices.push(sunIdx);
      } else {
        currentStreak = 0;
        streakIndices = [];
      }

      const maxSundays = maxConsecutiveSundaysOnDate(dateStr, configuredMaxSundays);
      if (currentStreak > maxSundays) {
        const domDays = streakIndices.map(d => d + 1).join(', ');
        const detailPrefix = initialStreak > 0 && streakIndices.length < currentStreak
          ? `Iniciou no mês anterior (${initialStreak} dom. anterior${initialStreak > 1 ? 'es' : ''}), totalizando ${currentStreak} domingos seguidos: `
          : '';
        const regimeLabel = dateStr >= SUNDAY_ONE_BY_ONE_EFFECTIVE_DATE
          ? 'quebra o revezamento 1x1 (trabalha um domingo, folga o próximo)'
          : `acima do limite de ${maxSundays} domingos seguidos do regime 2x1`;

        results.push({
          id:       `${emp.id}-sun-${sunIdx}`,
          empId:    emp.id,
          empName:  emp.name,
          type:     'consecutive_sunday',
          severity: 'error',
          detail:   `${detailPrefix}${currentStreak} domingos seguidos trabalhados (mês atual: ${domDays || 'nenhum'}) — ${regimeLabel}`, 
          dayIdx:   sunIdx,
          fix: {
            label:    `Dar folga no domingo dia ${sunIdx + 1}`,
            empId:    emp.id,
            dayIdx:   sunIdx,
            newShift: 'F',
          },
        });
      }
    }
  }

  // ── Rule 3 & Rule 4: Cobertura Mínima Dinâmica (Domingo + Turnos do Dia) ─
  const coverageEvals = evaluateMonthShiftCoverage(employees, year, month, {
    jornadaSettings: effectiveSettings,
    minSundayWorkers: effectiveMinSunday,
    customHolidays: options.customHolidays,
    deletedNationalHolidays: options.deletedNationalHolidays,
  });

  for (const dayEval of coverageEvals) {
    if (dayEval.sundayUnderstaffedWarning) {
      const { actual, required } = dayEval.sundayUnderstaffedWarning;
      results.push({
        id:       `team-sun-${dayEval.dayIdx}`,
        empId:    '',
        empName:  'Equipe',
        type:     'sunday_understaffed',
        severity: 'error',
        detail:   `Domingo dia ${dayEval.dayNum}: apenas ${actual} colaborador${actual !== 1 ? 'es' : ''} trabalhando (mínimo configurado: ${required})`,
        dayIdx:   dayEval.dayIdx,
        fix:      null,
      });
    }

    if (dayEval.shiftWarnings.length > 0) {
      const warnCount = dayEval.shiftWarnings.length;
      const summaryParts = dayEval.shiftWarnings.map(
        w => `${w.shift} com ${w.actual}/${w.required} (falta${w.deficit > 1 ? 'm' : ''} ${w.deficit})`
      );
      const dayFormatted = `${String(dayEval.dayNum).padStart(2, '0')}/${String(month + 1).padStart(2, '0')}`;
      results.push({
        id:       `team-shift-${dayEval.dayIdx}`,
        empId:    '',
        empName:  'Cobertura de Turnos',
        type:     'shift_understaffed',
        severity: 'warning',
        detail:   `Dia ${dayFormatted} (${dayEval.weekdayLabel}) — ${warnCount} aviso${warnCount > 1 ? 's' : ''} de turno: ${summaryParts.join(' • ')}`,
        dayIdx:   dayEval.dayIdx,
        fix:      null,
      });
    }
  }

  // Retorna todas as inconsistências do mês (inclusive para escalas finalizadas)
  return results;
}

// ─── Component ────────────────────────────────────────────────────────────────

export const InconsistencyPanel: React.FC<InconsistencyPanelProps> = ({
  employees,
  currentMY,
  today,
  onSelectDay,
  onApplyFix,
  onApplyBulkFixes,
  customHolidays = [],
  deletedNationalHolidays = [],
  lfCountsAsRest = false,
  minSundayWorkers,
  jornadaSettings,
}) => {
  const [open, setOpen] = useState(false);
  const resolvedMinSunday =
    minSundayWorkers ?? jornadaSettings?.minSundayWorkers ?? DEFAULT_JORNADA_SETTINGS.minSundayWorkers;

  // issues re-computed EVERY TIME employees, month, or parameters change
  const issues = useMemo(
    () => detectInconsistencies(employees, currentMY.year, currentMY.month, today, {
      lfCountsAsRest,
      customHolidays,
      deletedNationalHolidays,
      minSundayWorkers: resolvedMinSunday,
      jornadaSettings,
    }),
    [employees, currentMY, today, lfCountsAsRest, customHolidays, deletedNationalHolidays, resolvedMinSunday, jornadaSettings]
  );

  const errors   = issues.filter(i => i.severity === 'error');
  const warnings = issues.filter(i => i.severity === 'warning');

  const suggestionCount = useMemo(
    () => buildScheduleSuggestions(employees, currentMY.year, currentMY.month, {
      customHolidays,
      lfCountsAsRest,
      minSundayWorkers: resolvedMinSunday,
    }).length,
    [employees, currentMY.year, currentMY.month, customHolidays, lfCountsAsRest, resolvedMinSunday]
  );

  // Auto-close panel when all issues and suggestions are resolved
  useEffect(() => {
    if (issues.length === 0 && suggestionCount === 0 && open) setOpen(false);
  }, [issues.length, suggestionCount, open]);

  const handleApplyFix = (issue: Inconsistency) => {
    if (!issue.fix) return;
    onApplyFix(issue.fix.empId, issue.fix.dayIdx, issue.fix.newShift);
  };

  const handleApplyAll = () => {
    const MIN_WORKERS = resolvedMinSunday;
    const fixesAppliedPerDay = new Map<number, number>();
    const bulkUpdates: { empId: string, dayIdx: number, newShift: ShiftType }[] = [];

    // Prioridade 1: teto legal de dias corridos e folga da semana Seg–Dom
    const workInconsistencies = issues.filter(i => i.type === 'consecutive_work' || i.type === 'weekly_rest');
    for (const issue of workInconsistencies) {
      if (issue.fix) {
        bulkUpdates.push({
          empId: issue.fix.empId,
          dayIdx: issue.fix.dayIdx,
          newShift: issue.fix.newShift
        });
        // Se for domingo, decrementa a cobertura (embora seja obrigatório)
        if (new Date(currentMY.year, currentMY.month, issue.fix.dayIdx + 1).getDay() === 0) {
          fixesAppliedPerDay.set(issue.fix.dayIdx, (fixesAppliedPerDay.get(issue.fix.dayIdx) || 0) + 1);
        }
      }
    }

    // Prioridade 2: Domingos Seguidos (Também importante, mas respeita cobertura se possível)
    const sundayInconsistencies = issues.filter(i => i.type === 'consecutive_sunday');
    const mKey = `${currentMY.year}-${String(currentMY.month + 1).padStart(2, '0')}`;

    for (const issue of sundayInconsistencies) {
      if (!issue.fix) continue;

      const dayIdx = issue.fix.dayIdx;
      // Count CLTs working TODAY (using the static employees prop as baseline)
      const currentWorkers = employees.filter(e => {
        if (!isEmployeeActiveInMonth(e, currentMY.year, currentMY.month) || e.isYoungApprentice || e.status !== 'active') return false;
        return isWorkingShift(e.shifts[mKey]?.[dayIdx]);
      }).length;


      const alreadyScheduledOff = fixesAppliedPerDay.get(dayIdx) ?? 0;
      
      // Só aplica se não quebrar o mínimo de 6 pessoas na loja
      if (currentWorkers - alreadyScheduledOff - 1 >= MIN_WORKERS) {
        bulkUpdates.push({
          empId: issue.fix.empId,
          dayIdx: issue.fix.dayIdx,
          newShift: issue.fix.newShift
        });
        fixesAppliedPerDay.set(dayIdx, alreadyScheduledOff + 1);
      }
    }

    if (bulkUpdates.length > 0) {
      onApplyBulkFixes(bulkUpdates);
    }
  };

  // ── "All good" state ────────────────────────────────────────────────────
  if (issues.length === 0 && suggestionCount === 0) {
    return (
      <div className="flex items-center gap-2 px-4 py-2 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-lg text-xs font-extrabold">
        <Icon name="verified" className="text-sm text-emerald-500" fill />
        Sem inconsistências
      </div>
    );
  }

  return (
    <div className="relative">
      {/* Toggle button */}
      <button
        onClick={() => setOpen(o => !o)}
        className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-extrabold transition-all border ${
          errors.length > 0
            ? 'bg-red-50 border-red-200 text-red-700 hover:bg-red-100'
            : issues.length > 0
              ? 'bg-amber-50 border-amber-200 text-amber-700 hover:bg-amber-100'
              : 'bg-violet-50 border-violet-200 text-violet-700 hover:bg-violet-100'
        }`}
      >
        <Icon name="warning" className="text-sm" />
        {errors.length > 0 && (
          <span className="bg-red-500 text-white text-[11px] font-black rounded-full min-w-[16px] h-4 px-0.5 flex items-center justify-center">
            {errors.length}
          </span>
        )}
        {warnings.length > 0 && (
          <span className="bg-amber-400 text-white text-[11px] font-black rounded-full min-w-[16px] h-4 px-0.5 flex items-center justify-center">
            {warnings.length}
          </span>
        )}
        {suggestionCount > 0 && (
          <span className="bg-violet-500 text-white text-[11px] font-black rounded-full min-w-[16px] h-4 px-0.5 flex items-center justify-center">
            {suggestionCount}
          </span>
        )}
        <span>{issues.length > 0 ? 'Inconsistências' : 'Sugestões'}</span>
        <Icon name={open ? 'expand_less' : 'expand_more'} className="text-sm" />
      </button>

      {/* Dropdown panel */}
      {open && (
        <>
          {/* Backdrop to close */}
          <div
            className="fixed inset-0 z-40"
            onClick={() => setOpen(false)}
          />

          <div
            style={{ '--popover-origin': 'top right' } as React.CSSProperties}
            className="animate-popover-origin absolute top-full right-0 mt-2 z-50 w-[480px] bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden transition-colors"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100  bg-slate-50 ">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 bg-amber-100  rounded-lg flex items-center justify-center text-amber-600 ">
                  <Icon name="policy" className="text-base" />
                </div>
                <div>
                  <h4 className="font-extrabold text-sm text-slate-900 ">Inconsistências da Escala</h4>
                  <p className="text-[11px] text-slate-400  font-medium">
                    Apenas o mês atual · {issues.length} problema{issues.length !== 1 ? 's' : ''}{suggestionCount > 0 ? ` · ${suggestionCount} ${suggestionCount > 1 ? 'sugestões' : 'sugestão'}` : ''}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {issues.some(i => i.fix) && (
                  <button
                    onClick={handleApplyAll}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-orange-500 hover:bg-orange-600 text-white text-[11px] font-extrabold rounded-lg transition-all"
                  >
                    <Icon name="auto_fix_high" className="text-xs" />
                    Corrigir Todos
                  </button>
                )}
                <button onClick={() => setOpen(false)} className="p-1.5 hover:bg-slate-200  rounded-lg transition-colors">
                  <Icon name="close" className="text-slate-400  text-sm" />
                </button>
              </div>
            </div>

            {/* Legend */}
            <div className="flex items-center gap-4 px-5 py-2.5 bg-white  border-b border-slate-100 ">
              <span className="flex items-center gap-1.5 text-[11px] font-bold text-red-600 ">
                <span className="w-2 h-2 rounded-full bg-red-500  inline-block" />
                Erro (CLT / semana Seg–Dom)
              </span>
              <span className="text-[11px] font-bold text-red-600  flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-red-500  inline-block" />
                Inconsistência Crítica
              </span>
              <span className="ml-auto text-[11px] text-slate-400  font-medium italic">
                Clique em "Aplicar"
              </span>
            </div>

            <ScheduleSuggestionsList
              employees={employees}
              currentMY={currentMY}
              customHolidays={customHolidays}
              lfCountsAsRest={lfCountsAsRest}
              minSundayWorkers={minSundayWorkers}
              onApplyFix={onApplyFix}
              onSelectDay={(idx) => { onSelectDay(idx); setOpen(false); }}
            />

            {/* Issues list — purely driven by live issues array, no stale state */}
            <div className="divide-y divide-slate-100  max-h-80 overflow-y-auto custom-scrollbar">
              {issues.map((issue, idx) => {
                const empObj = employees.find(e => e.id === issue.empId);
                const displayName = getShortName(empObj?.name ?? issue.empName, employees);
                return (
                  <div
                    key={issue.id}
                    style={{ '--stagger-idx': idx } as React.CSSProperties}
                    className="stagger-item px-5 py-4 bg-white hover:bg-slate-50/60 transition-colors"
                  >
                    <div className="flex items-start gap-3">
                      {/* Severity icon */}
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5 ${
                        issue.severity === 'error' ? 'bg-red-100 text-red-600' : 'bg-amber-100 text-amber-600'
                      }`}>
                        <Icon
                          name={
                            issue.type === 'sunday_understaffed' ? 'group' :
                            issue.type === 'shift_understaffed'  ? 'schedule' :
                            issue.type === 'consecutive_sunday'  ? 'wb_sunny' :
                            issue.type === 'weekly_rest'         ? 'event_busy' : 'block'
                          }
                          className="text-base"
                        />
                      </div>

                      {/* Content */}
                      <div className="flex-1 min-w-0">
                        {/* Employee + type badge */}
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[11px] font-extrabold text-slate-900 ">
                            {displayName}
                          </span>
                          <span className={`text-[11px] font-extrabold uppercase tracking-wide px-1.5 py-0.5 rounded-full ${
                            issue.type === 'shift_understaffed' ? 'bg-amber-100 text-amber-800' : 'bg-red-100 text-red-700'
                          }`}>
                            {issue.type === 'consecutive_work' ? '7+ Dias Seguidos' :
                             issue.type === 'weekly_rest' ? 'Folga da Semana Seg–Dom' :
                             issue.type === 'consecutive_sunday' ? 'Domingo 1x1' :
                             issue.type === 'shift_understaffed' ? 'Cobertura de Turno' :
                             'Dom. Insuficiente'}
                          </span>
                        </div>
                        {/* Detail */}
                        <p className="text-[11px] text-slate-500 font-medium mt-0.5">{issue.detail}</p>

                        {/* Fix suggestion */}
                        {issue.fix && (
                          <div className="mt-2 flex items-center gap-2 bg-blue-50  border border-blue-100  rounded-lg px-3 py-1.5 transition-colors">
                            <Icon name="auto_fix_high" className="text-blue-500  text-xs flex-shrink-0" />
                            <span className="text-[11px] font-bold text-blue-700  flex-1">{issue.fix.label}</span>
                          </div>
                        )}
                      </div>

                      {/* Action buttons */}
                      <div className="flex flex-col gap-1.5 flex-shrink-0">
                        <button
                          onClick={() => { onSelectDay(issue.dayIdx); setOpen(false); }}
                          className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-extrabold text-slate-600  bg-slate-100  hover:bg-slate-200  rounded-lg transition-all"
                        >
                          <Icon name="arrow_forward" className="text-[11px]" />
                          Ver
                        </button>
                        {issue.fix && (
                          <button
                            onClick={() => handleApplyFix(issue)}
                            className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-extrabold text-white bg-orange-500 hover:bg-orange-600 rounded-lg transition-all"
                          >
                            <Icon name="check" className="text-[11px]" />
                            Aplicar
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer */}
            <div className="px-5 py-3 border-t border-slate-100  bg-slate-50  transition-colors">
              <p className="text-[11px] text-slate-400  font-medium">
                * “Corrigir Todos” aplica só as inconsistências (respeitando o mínimo de domingo). Sugestões inteligentes são aplicadas uma a uma, com sua aprovação.
              </p>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
