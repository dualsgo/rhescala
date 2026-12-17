import React, { useMemo, useState, useEffect } from 'react';
import {
  Employee,
  MonthYear,
  Holiday,
  ShiftType,
  JornadaSettings,
  SchedulePublishConfig,
  SchedulePublishPeriodType,
} from '../types';
import { isWorkingShift, resolveEffectiveShift } from '../hooks/useScheduleEngine';
import { HolidayCredit } from '../hooks/useHolidayCredits';
import { Icon } from './Icon';
import {
  buildHolidaySet,
  DEFAULT_JORNADA_SETTINGS,
  getShortName,
  isEmployeeActiveInMonth,
} from '../constants';
import { toPng } from 'html-to-image';
import { getShiftCellStyle, ROLE_VISUAL_MAP, normalizeEmployeeRole } from '../src/utils/design-system';
import {
  getFiveByTwoWeeksForMonth,
  evaluateEmployeeFiveByTwoWindow,
  FiveByTwoWeekWindow,
  FiveByTwoDaySlot,
} from '../src/engine/config/five-by-two-weeks';
import {
  getMondayWeeksForMonth,
  formatDayMonth,
} from '../src/engine/config/monday-weeks';
import { auditEmployeeWeeklyRests, getEmployeeCycleMetrics } from '../src/engine/audit/schedule-intelligence';

interface AnalysisPanelProps {
  employees: Employee[];
  currentMY: MonthYear;
  customHolidays: Holiday[];
  onClose: () => void;
  onUpdateShift?: (empId: string, dayIdx: number, newShift: ShiftType) => void;
  onUpdateShiftInMonth?: (empId: string, targetMonthKey: string, dayIdx: number, newShift: ShiftType) => void;
  onUpdateHour?: (empId: string, dayIdx: number, newHour: string) => void;
  jornadaSettings?: JornadaSettings;
  holidayCredits?: Record<string, HolidayCredit[]>;
  onOpenWorkedHolidays?: () => void;
  publishConfig?: SchedulePublishConfig;
  onPublishConfigChange?: (config: SchedulePublishConfig) => void;
}

// Semana de calendário Segunda -> Domingo (nova jornada): os
// cabeçalhos de Análise usam sempre esta ordem.
const FIVE_BY_TWO_WEEKDAY_NAMES = [
  'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira',
  'Sexta-feira', 'Sábado', 'Domingo',
];

const FIVE_BY_TWO_WEEKDAY_SHORT = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

const MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

const BASE_SHIFT_OPTIONS: { value: ShiftType; label: string; desc: string }[] = [
  { value: 'T', label: 'T', desc: 'Trabalho Regular' },
  { value: 'F', label: 'F', desc: 'Folga Semanal' },
  { value: 'LF', label: 'LF', desc: 'Loja Fechada' },
  { value: 'FE', label: 'FE', desc: 'Férias' },
  { value: 'AT', label: 'AT', desc: 'Atestado Médico' },
  { value: 'DO', label: 'DO', desc: 'Folga Aniversário (Day Off)' },
  { value: 'C', label: 'C', desc: 'Curso Teórico' },
];

interface EvaluatedDaySlot {
  dateStr: string;
  monthKey: string;
  dayIdx: number;
  isSunday: boolean;
  isHoliday: boolean;
  hasMonthData: boolean;
}

interface StandardWeekOption {
  index: number;
  startDay: number;
  endDay: number;
  label: string;
}

const SHORT_MONTHS_PT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

function toIsoYmd(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseIsoYmd(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function formatBrDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function formatShortBrDate(iso: string): string {
  const [, m, d] = iso.split('-');
  return `${d}/${m}`;
}

function getPayrollRange(year: number, month: number, offsetMonths: 0 | -1): { startDate: string; endDate: string } {
  const startBase = new Date(year, month + offsetMonths, 16);
  const endBase = new Date(year, month + offsetMonths + 1, 15);
  return {
    startDate: toIsoYmd(startBase.getFullYear(), startBase.getMonth(), startBase.getDate()),
    endDate: toIsoYmd(endBase.getFullYear(), endBase.getMonth(), endBase.getDate()),
  };
}

export const AnalysisPanel: React.FC<AnalysisPanelProps> = ({
  employees,
  currentMY,
  customHolidays,
  onClose,
  onUpdateShift,
  onUpdateShiftInMonth,
  onUpdateHour,
  jornadaSettings = DEFAULT_JORNADA_SETTINGS,
  holidayCredits = {},
  onOpenWorkedHolidays,
  publishConfig,
  onPublishConfigChange,
}) => {
  const [calendarMode, setCalendarMode] = useState<'edit' | 'preview'>(onUpdateShift ? 'edit' : 'preview');
  const [searchTerm, setSearchTerm] = useState('');
  const [localPublishConfig, setLocalPublishConfig] = useState<SchedulePublishConfig>(
    publishConfig || { periodType: 'full_month' }
  );

  const activeConfig = publishConfig || localPublishConfig;
  const updateConfig = (patch: Partial<SchedulePublishConfig>) => {
    const next: SchedulePublishConfig = { ...activeConfig, ...patch };
    if (onPublishConfigChange) {
      onPublishConfigChange(next);
    } else {
      setLocalPublishConfig(next);
    }
  };

  const monthKey = `${currentMY.year}-${(currentMY.month + 1).toString().padStart(2, '0')}`;
  const daysInMonth = new Date(currentMY.year, currentMY.month + 1, 0).getDate();
  const holidaySet = useMemo(() => buildHolidaySet(currentMY.year, customHolidays), [currentMY.year, customHolidays]);

  // Janelas didáticas 5x2 (Quarta a Terça, a partir de 16/12/2026)
  const fiveByTwoWindows = useMemo<FiveByTwoWeekWindow[]>(() => {
    return getFiveByTwoWeeksForMonth(currentMY.year, currentMY.month, customHolidays);
  }, [currentMY.year, currentMY.month, customHolidays]);

  // Semanas de calendário Segunda -> Domingo do mês (fallback para
  // meses anteriores ao início do 5x2 e modo Semana PNG). As pontas
  // incluem dias do mês vizinho no rótulo (ex.: 30/11–06/12); o
  // intervalo de dias do mês corrente segue recortado para as
  // estatísticas não contarem dias de outro mês.
  const standardMonthWeeks = useMemo<StandardWeekOption[]>(() => {
    return getMondayWeeksForMonth(currentMY.year, currentMY.month, customHolidays).map(week => {
      const inMonth = week.days.filter(d => !d.isAdjacentMonth);
      return {
        index: week.index,
        startDay: inMonth[0].num,
        endDay: inMonth[inMonth.length - 1].num,
        label: week.label,
      };
    });
  }, [currentMY.year, currentMY.month, customHolidays]);

  // Quinzenas antigas (q1/q2) caem graciosamente para custom_range
  const effectivePeriodType: SchedulePublishPeriodType =
    activeConfig.periodType === 'q1' || activeConfig.periodType === 'q2'
      ? 'custom_range'
      : activeConfig.periodType;

  // Presets de folha (16 de um mês até 15 do mês seguinte)
  const currentPayrollRange = useMemo(
    () => getPayrollRange(currentMY.year, currentMY.month, 0),
    [currentMY.year, currentMY.month]
  );
  const prevPayrollRange = useMemo(
    () => getPayrollRange(currentMY.year, currentMY.month, -1),
    [currentMY.year, currentMY.month]
  );

  // Intervalo de datas YYYY-MM-DD quando em Período Específico (suporta virada entre meses, ex.: 16→15)
  const customDateRange = useMemo<{ startDate: string; endDate: string; dayCount: number; crossesMonths: boolean } | null>(() => {
    if (effectivePeriodType !== 'custom_range') return null;

    let rawStart = activeConfig.startDate;
    let rawEnd = activeConfig.endDate;

    if (!rawStart || !rawEnd) {
      if (activeConfig.startDay && activeConfig.endDay) {
        const s = Math.min(daysInMonth, Math.max(1, activeConfig.startDay));
        const e = Math.min(daysInMonth, Math.max(1, activeConfig.endDay));
        rawStart = toIsoYmd(currentMY.year, currentMY.month, Math.min(s, e));
        rawEnd = toIsoYmd(currentMY.year, currentMY.month, Math.max(s, e));
      } else {
        rawStart = currentPayrollRange.startDate;
        rawEnd = currentPayrollRange.endDate;
      }
    }

    const startDate = rawStart <= rawEnd ? rawStart : rawEnd;
    const endDate = rawStart <= rawEnd ? rawEnd : rawStart;
    const d1 = parseIsoYmd(startDate);
    const d2 = parseIsoYmd(endDate);
    const diffDays = Math.round((d2.getTime() - d1.getTime()) / 86400000) + 1;
    const clampedCount = Math.min(62, Math.max(1, diffDays));
    const clampedEndDate =
      diffDays > 62
        ? (() => {
            const c = new Date(d1.getFullYear(), d1.getMonth(), d1.getDate() + 61);
            return toIsoYmd(c.getFullYear(), c.getMonth(), c.getDate());
          })()
        : endDate;

    return {
      startDate,
      endDate: clampedEndDate,
      dayCount: clampedCount,
      crossesMonths: startDate.slice(0, 7) !== clampedEndDate.slice(0, 7),
    };
  }, [
    effectivePeriodType,
    activeConfig.startDate,
    activeConfig.endDate,
    activeConfig.startDay,
    activeConfig.endDay,
    daysInMonth,
    currentMY.year,
    currentMY.month,
    currentPayrollRange,
  ]);

  // Índice selecionado para o modo Semana (PNG)
  const selectedWeekIdx = useMemo(() => {
    const raw = activeConfig.weekCycleIndex ?? 0;
    if (fiveByTwoWindows.length > 0) {
      const foundIdx = fiveByTwoWindows.findIndex(w => w.cycleIndex === raw);
      if (foundIdx >= 0) return foundIdx;
      return Math.min(Math.max(0, raw), fiveByTwoWindows.length - 1);
    }
    if (standardMonthWeeks.length > 0) {
      return Math.min(Math.max(0, raw), standardMonthWeeks.length - 1);
    }
    return 0;
  }, [activeConfig.weekCycleIndex, fiveByTwoWindows, standardMonthWeeks]);

  // Intervalo de dias dentro do mês corrente (para full_month e week_5x2 fallback)
  const [periodStartDay, periodEndDay] = useMemo<[number, number]>(() => {
    if (effectivePeriodType === 'custom_range') {
      const s = Math.min(daysInMonth, Math.max(1, activeConfig.startDay || 1));
      const e = Math.min(daysInMonth, Math.max(1, activeConfig.endDay || daysInMonth));
      return [Math.min(s, e), Math.max(s, e)];
    }
    if (effectivePeriodType === 'week_5x2' && fiveByTwoWindows.length === 0 && standardMonthWeeks[selectedWeekIdx]) {
      return [standardMonthWeeks[selectedWeekIdx].startDay, standardMonthWeeks[selectedWeekIdx].endDay];
    }
    return [1, daysInMonth];
  }, [effectivePeriodType, daysInMonth, activeConfig.startDay, activeConfig.endDay, fiveByTwoWindows.length, standardMonthWeeks, selectedWeekIdx]);

  // Colaboradores ativos no mês
  const activeEmployees = useMemo(() => {
    return employees.filter(e => isEmployeeActiveInMonth(e, currentMY.year, currentMY.month));
  }, [employees, currentMY.year, currentMY.month]);

  const [selectedEmpId, setSelectedEmpId] = useState<string | null>(
    activeEmployees[0]?.id || null
  );

  useEffect(() => {
    if (!selectedEmpId && activeEmployees.length > 0) {
      setSelectedEmpId(activeEmployees[0].id);
    }
  }, [activeEmployees, selectedEmpId]);

  // Turno efetivo (única fonte de verdade, igual à grade): vigência,
  // atestado, férias e aniversário aplicados; dia ausente na matriz = 'T'.
  // A versão anterior retornava 'F' quando o mês não tinha escala, o que
  // fazia a Detalhada mostrar "0d trab / 31 folgas" para um colaborador
  // novo cuja grade exibia 'T' em todos os dias.
  const getEffectiveShiftForDate = (
    emp: Employee,
    targetMonthKey: string,
    dayIdx: number,
    dateStr: string
  ): ShiftType => {
    return resolveEffectiveShift(emp, dateStr, targetMonthKey, dayIdx) as ShiftType;
  };

  const getEffectiveShift = (emp: Employee, dayIdx: number): ShiftType => {
    const dateStr = `${currentMY.year}-${String(currentMY.month + 1).padStart(2, '0')}-${String(dayIdx + 1).padStart(2, '0')}`;
    return getEffectiveShiftForDate(emp, monthKey, dayIdx, dateStr);
  };

  // Slots de dias avaliados nos cartões de estatística conforme o período/modo ativo
  const getEvaluatedSlotsForEmployee = (emp: Employee): EvaluatedDaySlot[] => {
    if (effectivePeriodType === 'week_5x2' && fiveByTwoWindows.length > 0) {
      const win = fiveByTwoWindows[selectedWeekIdx] || fiveByTwoWindows[0];
      return win.days.map(d => ({
        dateStr: d.dateStr,
        monthKey: d.monthKey,
        dayIdx: d.dayIdx,
        isSunday: d.isSunday,
        isHoliday: d.isHoliday,
        hasMonthData: !d.isAdjacentMonth || Boolean(emp.shifts[d.monthKey]),
      }));
    }

    if (effectivePeriodType === 'monthly_5x2' && fiveByTwoWindows.length > 0) {
      const slots: EvaluatedDaySlot[] = [];
      for (const win of fiveByTwoWindows) {
        for (const d of win.days) {
          slots.push({
            dateStr: d.dateStr,
            monthKey: d.monthKey,
            dayIdx: d.dayIdx,
            isSunday: d.isSunday,
            isHoliday: d.isHoliday,
            hasMonthData: !d.isAdjacentMonth || Boolean(emp.shifts[d.monthKey]),
          });
        }
      }
      return slots;
    }

    if (effectivePeriodType === 'custom_range' && customDateRange) {
      const slots: EvaluatedDaySlot[] = [];
      const cursor = parseIsoYmd(customDateRange.startDate);
      const end = parseIsoYmd(customDateRange.endDate);
      const holidaysByYear = new Map<number, Set<string>>();
      const getHolSet = (yr: number) => {
        if (!holidaysByYear.has(yr)) {
          holidaysByYear.set(yr, buildHolidaySet(yr, customHolidays));
        }
        return holidaysByYear.get(yr)!;
      };

      while (cursor <= end && slots.length < 62) {
        const y = cursor.getFullYear();
        const m = cursor.getMonth();
        const d = cursor.getDate();
        const ds = toIsoYmd(y, m, d);
        const mk = `${y}-${String(m + 1).padStart(2, '0')}`;
        slots.push({
          dateStr: ds,
          monthKey: mk,
          dayIdx: d - 1,
          isSunday: cursor.getDay() === 0,
          isHoliday: getHolSet(y).has(ds),
          hasMonthData: mk === monthKey || Boolean(emp.shifts[mk]),
        });
        cursor.setDate(cursor.getDate() + 1);
      }
      return slots;
    }

    const slots: EvaluatedDaySlot[] = [];
    for (let dayNum = periodStartDay; dayNum <= periodEndDay; dayNum++) {
      const dIdx = dayNum - 1;
      const date = new Date(currentMY.year, currentMY.month, dayNum);
      const ds = `${currentMY.year}-${String(currentMY.month + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
      slots.push({
        dateStr: ds,
        monthKey,
        dayIdx: dIdx,
        isSunday: date.getDay() === 0,
        isHoliday: holidaySet.has(ds),
        hasMonthData: true,
      });
    }
    return slots;
  };

  // Estatísticas operacionais por colaborador refletindo exatamente o período de divulgação selecionado
  const employeeSummaries = useMemo(() => {
    return activeEmployees.map(emp => {
      let worked = 0;
      let folgas = 0;
      let sundaysWorked = 0;
      let sundaysOff = 0;
      let holidaysWorked = 0;
      let currentStreak = 0;
      let maxStreak = 0;
      let totalHours = 0;

      const slots = getEvaluatedSlotsForEmployee(emp);

      for (const slot of slots) {
        if (!slot.hasMonthData) continue;

        const s = getEffectiveShiftForDate(emp, slot.monthKey, slot.dayIdx, slot.dateStr);

        if (isWorkingShift(s)) {
          worked++;
          currentStreak++;
          if (currentStreak > maxStreak) maxStreak = currentStreak;
          if (slot.isSunday) sundaysWorked++;
          if (slot.isHoliday) holidaysWorked++;

          const dailyH = (emp.dailyHours?.[slot.monthKey] || [])[slot.dayIdx] || emp.workPeriod || '';
          const match = dailyH.match(/(\d{1,2})(?:[h:](\d{2}))?\s*(?:às|-)\s*(\d{1,2})(?:[h:](\d{2}))?/i);
          if (match) {
            const h1 = parseInt(match[1], 10);
            const m1 = match[2] ? parseInt(match[2], 10) : 0;
            const h2 = parseInt(match[3], 10);
            const m2 = match[4] ? parseInt(match[4], 10) : 0;
            const startMin = h1 * 60 + m1;
            const endMin = h2 * 60 + m2;
            const spanMin = endMin >= startMin ? endMin - startMin : 1440 - startMin + endMin;
            const breakMin = emp.isYoungApprentice || slot.isHoliday || spanMin <= 375 ? 15 : 60;
            const duration = (spanMin - breakMin) / 60;
            totalHours += Math.max(4, Math.min(9.5, duration));
          } else {
            totalHours += 8.4;
          }
        } else if (s === 'LF' || s === 'N/A') {
          // Loja Fechada e Fora do Contrato interrompem sequência trabalhada mas não somam como folga semanal (F)
          currentStreak = 0;
        } else {
          currentStreak = 0;
          folgas++;
          if (slot.isSunday) sundaysOff++;
        }
      }

      // Alerta CLT lateral na mesma régua da Central de Alertas e da
      // grade: teto legal de 6 dias corridos, folgas da semana
      // Segunda–Domingo (2 no 5x2 / 1 no 6x1) e revezamento de
      // domingo — não só a sequência corrida do período filtrado.
      const lfCountsAsRest = Boolean(jornadaSettings?.rulesConfig?.lfCountsAsRest);
      const slotDates = slots.filter(sl => sl.hasMonthData).map(sl => sl.dateStr);
      const periodStart = slotDates[0];
      const periodEnd = slotDates[slotDates.length - 1];
      const weeklyRestViolations = periodStart && periodEnd && !emp.isYoungApprentice
        ? auditEmployeeWeeklyRests(emp, currentMY.year, currentMY.month, {
            lfCountsAsRest,
            customHolidays,
          }).filter(w => w.weekStartDate <= periodEnd && w.weekEndDate >= periodStart)
        : [];
      const cycleMetrics = getEmployeeCycleMetrics(
        emp,
        currentMY.year,
        currentMY.month,
        customHolidays,
        lfCountsAsRest
      );
      const sundayRotationBreaks = slotDates.filter(
        ds => cycleMetrics.get(ds)?.sunday?.breaksRotation
      ).length;
      const cltAlertReasons = [
        maxStreak > 6 ? `sequência de ${maxStreak} dias corridos sem folga (teto legal: 6)` : null,
        weeklyRestViolations.length > 0
          ? `${weeklyRestViolations.length} semana(s) Seg–Dom sem fechar as folgas da jornada (${weeklyRestViolations.map(w => w.weekLabel).join(', ')})`
          : null,
        sundayRotationBreaks > 0
          ? `${sundayRotationBreaks} quebra(s) do revezamento de domingo`
          : null,
      ].filter(Boolean) as string[];

      return {
        emp,
        worked,
        folgas,
        sundaysWorked,
        sundaysOff,
        holidaysWorked,
        maxStreak,
        totalHours: Math.round(totalHours),
        weeklyRestViolations: weeklyRestViolations.length,
        sundayRotationBreaks,
        cltAlertReasons,
        hasCltAlert: cltAlertReasons.length > 0,
      };
    });
  }, [
    activeEmployees,
    daysInMonth,
    monthKey,
    holidaySet,
    currentMY,
    effectivePeriodType,
    periodStartDay,
    periodEndDay,
    fiveByTwoWindows,
    selectedWeekIdx,
    jornadaSettings,
    customHolidays,
  ]);

  const selectedSummary = useMemo(() => {
    return employeeSummaries.find(s => s.emp.id === selectedEmpId) || employeeSummaries[0] || null;
  }, [employeeSummaries, selectedEmpId]);

  const filteredSummaries = useMemo(() => {
    if (!searchTerm.trim()) return employeeSummaries;
    const q = searchTerm.toLowerCase();
    return employeeSummaries.filter(
      s =>
        s.emp.name.toLowerCase().includes(q) ||
        (s.emp.cargo || '').toLowerCase().includes(q) ||
        (s.emp.shiftName || '').toLowerCase().includes(q)
    );
  }, [employeeSummaries, searchTerm]);

  // Rótulo amigável do período exibido no cabeçalho do cartão individual (sai no PNG)
  const periodBannerTitle = useMemo(() => {
    const mName = MONTH_NAMES[currentMY.month];
    if (effectivePeriodType === 'custom_range' && customDateRange) {
      const isPayroll =
        (customDateRange.startDate.endsWith('-16') && customDateRange.endDate.endsWith('-15') && customDateRange.crossesMonths);
      return `${isPayroll ? 'Período Folha' : 'Escala por Período'} • ${formatBrDate(customDateRange.startDate)} a ${formatBrDate(customDateRange.endDate)} (${customDateRange.dayCount} dias)`;
    }
    if (effectivePeriodType === 'week_5x2') {
      if (fiveByTwoWindows.length > 0) {
        const win = fiveByTwoWindows[selectedWeekIdx] || fiveByTwoWindows[0];
        return `Escala Semanal 5x2 (Segunda a Domingo) • Semana ${win.label}`;
      }
      const stdW = standardMonthWeeks[selectedWeekIdx];
      return `Escala Semanal • ${stdW ? stdW.label : `${mName} de ${currentMY.year}`}`;
    }
    if (effectivePeriodType === 'monthly_5x2') {
      if (currentMY.year === 2026 && currentMY.month === 11) {
        return `Escala Mensal 5x2 (Segunda a Domingo) • A partir de 14/12/2026`;
      }
      return `Escala Mensal 5x2 (Semanas de Segunda a Domingo) • ${mName} de ${currentMY.year}`;
    }
    return `Escala Mensal • ${mName} de ${currentMY.year}`;
  }, [effectivePeriodType, currentMY, customDateRange, fiveByTwoWindows, standardMonthWeeks, selectedWeekIdx]);

  const handleShiftMutation = (empId: string, targetMonthKey: string, dayIdx: number, newShift: ShiftType) => {
    if (targetMonthKey === monthKey) {
      onUpdateShift?.(empId, dayIdx, newShift);
    } else if (onUpdateShiftInMonth) {
      onUpdateShiftInMonth(empId, targetMonthKey, dayIdx, newShift);
    }
  };

  const handleDownloadPng = async () => {
    const el = document.getElementById('individual-calendar-capture');
    if (!el || !selectedSummary) return;

    try {
      const targetWidth = Math.ceil(el.getBoundingClientRect().width);
      const dataUrl = await toPng(el, {
        backgroundColor: '#ffffff',
        pixelRatio: 2,
        width: targetWidth,
        filter: node => {
          if (node instanceof HTMLElement && node.dataset?.exportHide === 'true') {
            return false;
          }
          return true;
        },
        style: {
          margin: '0',
          boxSizing: 'border-box',
          width: `${targetWidth}px`,
          maxWidth: 'none',
          borderRadius: '16px',
        },
      });
      const empSlug = selectedSummary.emp.name.toLowerCase().replace(/\s+/g, '-');
      const modeSlug =
        effectivePeriodType === 'custom_range' && customDateRange
          ? `periodo-${customDateRange.startDate}-a-${customDateRange.endDate}`
          : effectivePeriodType === 'week_5x2'
            ? `semana-5x2-${(fiveByTwoWindows[selectedWeekIdx]?.label || `${selectedWeekIdx + 1}`).replace(/[^\w]+/g, '-')}`
            : effectivePeriodType === 'monthly_5x2'
              ? 'mensal-5x2-seg-dom'
              : 'mes-completo';

      const link = document.createElement('a');
      link.download = `calendario-${modeSlug}-${empSlug}-${monthKey}.png`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.error('Falha ao exportar imagem do calendário:', err);
    }
  };

  return (
    <div className="flex flex-col h-full print:h-auto print:overflow-visible animate-fade-in bg-zinc-50 dark:bg-zinc-950 print:bg-white text-zinc-900 dark:text-zinc-100 print:text-black overflow-hidden">
      {/* ── Top Bar ── */}
      <header className="px-4 sm:px-6 py-3 bg-white dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex flex-col gap-2.5 shrink-0 no-print">
        <div className="flex items-center justify-between gap-3">
          {/* Left: Back & Title */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={onClose}
              className="p-2 rounded-xl text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100 dark:hover:text-zinc-200 dark:hover:bg-zinc-800 transition-colors shrink-0"
              title="Voltar para a Escala"
              aria-label="Voltar para a Escala"
            >
              <Icon name="arrow_back" className="text-xl" />
            </button>

            <div className="w-10 h-10 rounded-xl bg-orange-500/10 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
              <Icon name="calendar_month" className="text-xl" />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-black tracking-tight text-zinc-900 dark:text-zinc-100 truncate">
                  {effectivePeriodType === 'week_5x2' || effectivePeriodType === 'monthly_5x2'
                    ? 'Calendário Didático 5x2 (Seg–Dom)'
                    : 'Calendário Semanal (Seg–Dom)'}
                </h2>
                <span className="hidden sm:inline-flex px-2 py-0.5 rounded-md text-[11px] font-black uppercase tracking-wider bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700">
                  {MONTH_NAMES[currentMY.month]} {currentMY.year}
                </span>
              </div>
              <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 truncate">
                {selectedSummary
                  ? `${selectedSummary.emp.name} • ${periodBannerTitle}`
                  : 'Selecione um colaborador'}
              </p>
            </div>
          </div>

          {/* Right: Controls & Actions */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Edit / Preview Mode Switcher */}
            {onUpdateShift && (
              <div className="bg-zinc-100 dark:bg-zinc-800 p-1 rounded-xl flex gap-1 border border-zinc-200/70 dark:border-zinc-700/70">
                <button
                  type="button"
                  onClick={() => setCalendarMode('edit')}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                    calendarMode === 'edit'
                      ? 'bg-orange-500 text-white shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                  title="Modo Edição: alterar folgas, feriados pendentes e horários de turno"
                >
                  <Icon name="edit_calendar" className="text-sm" />
                  <span className="hidden lg:inline">Modo Edição</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCalendarMode('preview')}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                    calendarMode === 'preview'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                  title="Modo Visualizar: versão limpa (sem horários) pronta para baixar ou imprimir para o colaborador"
                >
                  <Icon name="visibility" className="text-sm" />
                  <span className="hidden lg:inline">Modo Visualizar</span>
                </button>
              </div>
            )}

            {/* Download PNG */}
            {selectedSummary && (
              <button
                onClick={handleDownloadPng}
                className="px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 bg-orange-500 hover:bg-orange-600 text-white transition-colors shadow-xs"
                title="Baixar PNG individual do período selecionado"
              >
                <Icon name="download" className="text-sm" />
                <span className="hidden md:inline">Baixar PNG</span>
              </button>
            )}

            {/* Print */}
            <button
              onClick={() => window.print()}
              className="px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 transition-colors"
              title="Imprimir visualização atual"
            >
              <Icon name="print" className="text-sm" />
              <span className="hidden md:inline">Imprimir</span>
            </button>

            {/* Close */}
            <button
              onClick={onClose}
              className="p-2 rounded-xl text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100 dark:hover:text-zinc-200 dark:hover:bg-zinc-800 transition-colors ml-1"
              title="Fechar"
              aria-label="Fechar painel"
            >
              <Icon name="close" className="text-lg" />
            </button>
          </div>
        </div>

        {/* ── Barra de Período de Divulgação & Modos Didáticos 5x2 ── */}
        <div
          data-export-hide="true"
          className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800/80"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-black uppercase tracking-wider text-zinc-400 mr-1 flex items-center gap-1">
              <Icon name="date_range" className="text-xs text-orange-500" />
              Divulgar Período:
            </span>

            <button
              type="button"
              onClick={() => updateConfig({ periodType: 'full_month' })}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
                effectivePeriodType === 'full_month'
                  ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 shadow-xs'
                  : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700'
              }`}
            >
              Mês Completo
            </button>

            <button
              type="button"
              onClick={() =>
                updateConfig({
                  periodType: 'custom_range',
                  startDate: activeConfig.startDate || currentPayrollRange.startDate,
                  endDate: activeConfig.endDate || currentPayrollRange.endDate,
                })
              }
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
                effectivePeriodType === 'custom_range'
                  ? 'bg-orange-500 text-white shadow-xs'
                  : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700'
              }`}
            >
              Período Específico (Folha)
            </button>

            {/* Modos exclusivos para o PNG de Calendário Individual (didática da escala 5x2) */}
            <>
                <span className="h-4 w-px bg-zinc-200 dark:bg-zinc-700 mx-1 hidden sm:inline-block" />
                <span className="text-[10px] font-black uppercase tracking-wider text-indigo-500 dark:text-indigo-400 ml-0.5 mr-0.5 flex items-center gap-1">
                  <Icon name="school" className="text-xs" />
                  PNG 5x2 Didático:
                </span>

                <button
                  type="button"
                  onClick={() =>
                    updateConfig({
                      periodType: 'week_5x2',
                      weekCycleIndex: fiveByTwoWindows[0]?.cycleIndex ?? 0,
                    })
                  }
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 ${
                    effectivePeriodType === 'week_5x2'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-900/50'
                  }`}
                  title="Exibir somente 1 semana fechada (Segunda a Domingo) no PNG individual para facilitar o entendimento"
                >
                  <Icon name="view_week" className="text-xs" />
                  <span>Semana (PNG)</span>
                </button>

                <button
                  type="button"
                  onClick={() => updateConfig({ periodType: 'monthly_5x2' })}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 ${
                    effectivePeriodType === 'monthly_5x2'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
                  }`}
                  title="Mensal 5x2 seguindo as semanas do ano (a partir de 14/12, de Segunda a Domingo)"
                >
                  <Icon name="calendar_view_month" className="text-xs" />
                  <span>Mensal 5x2 (Seg–Dom)</span>
                </button>
              </>
          </div>

          {/* Subcontroles contextuais: Período Específico entre meses (Folha 16→15) ou Seletor de Semana 5x2 */}
          {effectivePeriodType === 'custom_range' && customDateRange && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold bg-orange-50/70 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-800/60 px-2.5 py-1 rounded-lg">
              <button
                type="button"
                onClick={() =>
                  updateConfig({
                    periodType: 'custom_range',
                    startDate: currentPayrollRange.startDate,
                    endDate: currentPayrollRange.endDate,
                  })
                }
                className={`px-2 py-0.5 rounded-md text-[10px] font-black transition-all ${
                  customDateRange.startDate === currentPayrollRange.startDate &&
                  customDateRange.endDate === currentPayrollRange.endDate
                    ? 'bg-orange-500 text-white shadow-2xs'
                    : 'bg-white dark:bg-zinc-900 text-orange-700 dark:text-orange-300 border border-orange-300/80 dark:border-orange-700 hover:bg-orange-100 dark:hover:bg-orange-900/40'
                }`}
                title="Período de folha: dia 16 deste mês até dia 15 do mês seguinte"
              >
                Folha {formatShortBrDate(currentPayrollRange.startDate)}→{formatShortBrDate(currentPayrollRange.endDate)}
              </button>
              <button
                type="button"
                onClick={() =>
                  updateConfig({
                    periodType: 'custom_range',
                    startDate: prevPayrollRange.startDate,
                    endDate: prevPayrollRange.endDate,
                  })
                }
                className={`px-2 py-0.5 rounded-md text-[10px] font-black transition-all ${
                  customDateRange.startDate === prevPayrollRange.startDate &&
                  customDateRange.endDate === prevPayrollRange.endDate
                    ? 'bg-orange-500 text-white shadow-2xs'
                    : 'bg-white dark:bg-zinc-900 text-orange-700 dark:text-orange-300 border border-orange-300/80 dark:border-orange-700 hover:bg-orange-100 dark:hover:bg-orange-900/40'
                }`}
                title="Período de folha anterior: dia 16 do mês anterior até dia 15 deste mês"
              >
                Folha {formatShortBrDate(prevPayrollRange.startDate)}→{formatShortBrDate(prevPayrollRange.endDate)}
              </button>
              <span className="h-4 w-px bg-orange-200 dark:bg-orange-800/70 mx-0.5" />
              <span className="text-[11px] text-orange-800 dark:text-orange-200">De</span>
              <input
                type="date"
                aria-label="Data inicial do período"
                value={customDateRange.startDate}
                onChange={e => {
                  const val = e.target.value;
                  if (!val) return;
                  updateConfig({
                    periodType: 'custom_range',
                    startDate: val,
                    endDate: val > customDateRange.endDate ? val : customDateRange.endDate,
                  });
                }}
                className="bg-white dark:bg-zinc-900 border border-orange-300 dark:border-orange-700 rounded px-1.5 py-0.5 text-[11px] font-black tabular-nums"
              />
              <span className="text-[11px] text-orange-800 dark:text-orange-200">até</span>
              <input
                type="date"
                aria-label="Data final do período"
                value={customDateRange.endDate}
                onChange={e => {
                  const val = e.target.value;
                  if (!val) return;
                  updateConfig({
                    periodType: 'custom_range',
                    startDate: val < customDateRange.startDate ? val : customDateRange.startDate,
                    endDate: val,
                  });
                }}
                className="bg-white dark:bg-zinc-900 border border-orange-300 dark:border-orange-700 rounded px-1.5 py-0.5 text-[11px] font-black tabular-nums"
              />
              <span className="px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-800 dark:text-orange-200 text-[10px] font-black tabular-nums">
                {customDateRange.dayCount}d
              </span>
            </div>
          )}

          {effectivePeriodType === 'week_5x2' && (
            <div className="flex flex-wrap items-center gap-1 bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/60 px-2 py-1 rounded-xl">
              <span className="text-[10px] font-black uppercase text-indigo-700 dark:text-indigo-300 px-1">
                Semana:
              </span>
              {fiveByTwoWindows.length > 0
                ? fiveByTwoWindows.map((win, idx) => {
                    const isSelected = idx === selectedWeekIdx;
                    return (
                      <button
                        key={win.cycleIndex}
                        type="button"
                        onClick={() => updateConfig({ weekCycleIndex: win.cycleIndex })}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-black transition-all ${
                          isSelected
                            ? 'bg-indigo-600 text-white shadow-2xs'
                            : 'text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50'
                        }`}
                      >
                        {win.label}
                      </button>
                    );
                  })
                : standardMonthWeeks.map(sw => {
                    const isSelected = sw.index === selectedWeekIdx;
                    return (
                      <button
                        key={sw.index}
                        type="button"
                        onClick={() => updateConfig({ weekCycleIndex: sw.index })}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-black transition-all ${
                          isSelected
                            ? 'bg-indigo-600 text-white shadow-2xs'
                            : 'text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50'
                        }`}
                      >
                        {sw.label}
                      </button>
                    );
                  })}
            </div>
          )}
        </div>
      </header>

      {/* ── Main Content Area ── */}
      <div className="flex-1 overflow-hidden flex flex-col md:flex-row">
            {/* ── Left Sidebar: Employee Selector ── */}
            <aside className="w-full md:w-80 lg:w-96 bg-white dark:bg-zinc-900 border-r border-zinc-200 dark:border-zinc-800 flex flex-col shrink-0 no-print">
              <div className="p-3.5 border-b border-zinc-200 dark:border-zinc-800">
                <div className="relative">
                  <Icon name="search" className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 text-sm" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={e => setSearchTerm(e.target.value)}
                    placeholder="Buscar colaborador ou função..."
                    className="w-full pl-8 pr-3 py-1.5 bg-zinc-100 dark:bg-zinc-800 text-xs rounded-xl border border-transparent focus:border-orange-500 focus:bg-white dark:focus:bg-zinc-900 outline-none transition-all placeholder:text-zinc-400"
                  />
                  {searchTerm && (
                    <button
                      onClick={() => setSearchTerm('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600"
                    >
                      <Icon name="close" className="text-xs" />
                    </button>
                  )}
                </div>
                <div className="flex items-center justify-between text-[11px] font-bold text-zinc-400 mt-2 px-1">
                  <span>{filteredSummaries.length} colaboradores</span>
                  <span>
                    {effectivePeriodType === 'custom_range' && customDateRange
                      ? `${formatShortBrDate(customDateRange.startDate)}–${formatShortBrDate(customDateRange.endDate)}`
                      : effectivePeriodType === 'week_5x2'
                        ? 'Semana PNG'
                        : effectivePeriodType === 'monthly_5x2'
                          ? 'Mensal 5x2'
                          : MONTH_NAMES[currentMY.month]}
                  </span>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-1.5 custom-scrollbar">
                {filteredSummaries.map((s, idx) => {
                  const isSelected = selectedSummary?.emp.id === s.emp.id;
                  const roleKey = normalizeEmployeeRole(s.emp.cargo || s.emp.role || 'Vendas');
                  const roleConfig = ROLE_VISUAL_MAP[roleKey];

                  return (
                    <button
                      key={s.emp.id}
                      onClick={() => setSelectedEmpId(s.emp.id)}
                      style={{ '--stagger-idx': idx } as React.CSSProperties}
                      className={`stagger-item tactile-press w-full text-left p-3 rounded-xl border flex items-center justify-between gap-2.5 ${
                        isSelected
                          ? 'bg-orange-50 dark:bg-orange-950/30 border-orange-400 dark:border-orange-500/50 shadow-xs ring-1 ring-orange-400/40'
                          : 'bg-white dark:bg-zinc-900 border-zinc-200/80 dark:border-zinc-800/80 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 text-zinc-700 dark:text-zinc-300'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 mb-1">
                          <p
                            className={`text-xs font-black truncate uppercase ${
                              isSelected ? 'text-orange-950 dark:text-orange-100' : 'text-zinc-900 dark:text-zinc-100'
                            }`}
                          >
                            {s.emp.name}
                          </p>
                          {s.hasCltAlert && (
                            <span
                              className="px-1 py-0.2 rounded text-[10px] font-black bg-rose-500 text-white shrink-0 animate-pulse"
                              title={`Alerta CLT: ${s.cltAlertReasons.join('; ')}`}
                            >
                              {s.maxStreak > 5 ? '6º+' : 'CLT'}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 text-[11px] flex-wrap">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-black uppercase ${roleConfig.badgeClass}`}>
                            {roleConfig.code}
                          </span>
                          <span className="text-zinc-400 truncate">{s.emp.shiftName || 'Turno Padrão'}</span>
                          {(holidayCredits[s.emp.id] || []).some(c => c.status === 'pending') && (
                            <span
                              className="px-1.5 py-0.5 rounded text-[9.5px] font-black uppercase bg-fuchsia-100 dark:bg-fuchsia-950/60 text-fuchsia-700 dark:text-fuchsia-300 border border-fuchsia-200 dark:border-fuchsia-800"
                              title="Possui folga(s) de feriado pendente(s)"
                            >
                              {(holidayCredits[s.emp.id] || []).filter(c => c.status === 'pending').length} FF Pend.
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span
                          className={`text-xs font-black tabular-nums block ${
                            isSelected ? 'text-orange-600 dark:text-orange-400' : 'text-zinc-800 dark:text-zinc-200'
                          }`}
                        >
                          {s.worked}d trab
                        </span>
                        <span className="text-[11px] font-bold text-zinc-400 tabular-nums">{s.folgas} folgas</span>
                      </div>
                    </button>
                  );
                })}

                {filteredSummaries.length === 0 && (
                  <div className="p-8 text-center text-zinc-400 text-xs">
                    Nenhum colaborador encontrado com &quot;{searchTerm}&quot;.
                  </div>
                )}
              </div>
            </aside>

            {/* ── Main Hero Area: Individual Calendar & PNG Capture ── */}
            <main className="flex-1 overflow-y-auto print:overflow-visible p-4 sm:p-6 lg:p-8 print:p-0 bg-zinc-100/60 dark:bg-zinc-950 print:bg-white custom-scrollbar">
              {selectedSummary ? (
                <div
                  id="individual-calendar-capture"
                  className="max-w-5xl mx-auto bg-white dark:bg-zinc-900 print:bg-white rounded-2xl border border-zinc-200 dark:border-zinc-800 print:border-zinc-300 p-4 sm:p-7 print:p-4 shadow-xs print:shadow-none space-y-5"
                >
                  {/* Employee Hero Card & Metrics */}
                  <div className="flex flex-col gap-4 pb-5 border-b border-zinc-200 dark:border-zinc-800">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-12 h-12 rounded-2xl bg-orange-500 text-white flex items-center justify-center font-black text-lg uppercase shadow-sm shrink-0">
                          {selectedSummary.emp.name.substring(0, 2)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-lg sm:text-xl font-black text-zinc-900 dark:text-zinc-100 tracking-tight uppercase truncate">
                              {selectedSummary.emp.name}
                            </h3>
                            {(() => {
                              const role = normalizeEmployeeRole(selectedSummary.emp.cargo || selectedSummary.emp.role || 'Vendas');
                              const meta = ROLE_VISUAL_MAP[role];
                              return (
                                <span className={`px-2 py-0.5 rounded-md text-[11px] font-black uppercase shrink-0 ${meta.badgeClass}`}>
                                  {meta.label}
                                </span>
                              );
                            })()}
                            {effectivePeriodType !== 'full_month' && (
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider shrink-0 ${
                                  effectivePeriodType === 'monthly_5x2'
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                                    : effectivePeriodType === 'week_5x2'
                                      ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-800'
                                      : 'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300 border border-orange-300 dark:border-orange-800'
                                }`}
                              >
                                {effectivePeriodType === 'custom_range' && customDateRange
                                  ? `${formatShortBrDate(customDateRange.startDate)}–${formatShortBrDate(customDateRange.endDate)}`
                                  : effectivePeriodType === 'week_5x2'
                                    ? 'Recorte Semanal 5x2'
                                    : 'Ciclo Mensal 5x2 (Seg–Dom)'}
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 mt-0.5">
                            {periodBannerTitle}
                            {calendarMode === 'edit' && (
                              <span
                                data-export-hide="true"
                                className="ml-2 text-zinc-600 dark:text-zinc-300 font-bold no-print print:hidden"
                              >
                                • Horário Base: {selectedSummary.emp.workPeriod || '09:40 - 18:00'}
                              </span>
                            )}
                            {selectedSummary.emp.preferredDayOff && (
                              <span className="ml-2 text-rose-600 dark:text-rose-400 font-bold">
                                • Folga Preferencial: {selectedSummary.emp.preferredDayOff}
                              </span>
                            )}
                          </p>
                        </div>
                      </div>

                      {/* Inline Mode Selector Banner (Hidden on PNG Download & Print) */}
                      {onUpdateShift && (
                        <div
                          data-export-hide="true"
                          className="flex items-center gap-1.5 bg-zinc-100 dark:bg-zinc-800/80 p-1 rounded-xl border border-zinc-200 dark:border-zinc-700 self-start sm:self-center shrink-0 no-print print:hidden"
                        >
                          <button
                            type="button"
                            onClick={() => setCalendarMode('edit')}
                            className={`px-3 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wider transition-all flex items-center gap-1.5 ${
                              calendarMode === 'edit'
                                ? 'bg-orange-500 text-white shadow-xs'
                                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                            }`}
                          >
                            <Icon name="edit_calendar" className="text-xs" />
                            <span>Modo Edição</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setCalendarMode('preview')}
                            className={`px-3 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wider transition-all flex items-center gap-1.5 ${
                              calendarMode === 'preview'
                                ? 'bg-emerald-600 text-white shadow-xs'
                                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                            }`}
                          >
                            <Icon name="visibility" className="text-xs" />
                            <span>Visualizar (Colaborador)</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Pending Holiday Credits Connection Bar */}
                    {calendarMode === 'edit' &&
                      onUpdateShift &&
                      (() => {
                        const empCredits = holidayCredits[selectedSummary.emp.id] || [];
                        const pending = empCredits.filter(c => c.status === 'pending');
                        const scheduled = empCredits.filter(c => c.status === 'scheduled' || c.status === 'granted');
                        return (
                          <div
                            data-export-hide="true"
                            className={`flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-xs no-print print:hidden ${
                              pending.length > 0
                                ? 'bg-fuchsia-50/80 dark:bg-fuchsia-950/30 border-fuchsia-200 dark:border-fuchsia-800/70 text-fuchsia-900 dark:text-fuchsia-200'
                                : 'bg-zinc-50 dark:bg-zinc-800/50 border-zinc-200/80 dark:border-zinc-700/70 text-zinc-600 dark:text-zinc-300'
                            }`}
                          >
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <Icon
                                name={pending.length > 0 ? 'event_available' : 'info'}
                                className={`text-sm shrink-0 ${
                                  pending.length > 0 ? 'text-fuchsia-600 dark:text-fuchsia-400' : 'text-zinc-400'
                                }`}
                              />
                              {pending.length > 0 ? (
                                <span className="font-bold">
                                  <strong className="font-black uppercase">
                                    {pending.length} folga(s) de feriado disponível(is) para agendar:
                                  </strong>{' '}
                                  {pending.map(c => `${formatHolidayDDMM(c.holidayDate)} (${c.holidayName})`).join(' • ')}
                                </span>
                              ) : (
                                <span className="font-semibold text-zinc-500 dark:text-zinc-400">
                                  Nenhuma folga de feriado pendente no momento
                                  {scheduled.length > 0
                                    ? ` (${scheduled.length} já agendada(s)/concedida(s))`
                                    : ' — a opção FF só é liberada quando o colaborador trabalha em feriado.'}
                                </span>
                              )}
                            </div>
                            {onOpenWorkedHolidays && (
                              <button
                                type="button"
                                onClick={onOpenWorkedHolidays}
                                className="px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-fuchsia-300 dark:border-fuchsia-700 text-fuchsia-700 dark:text-fuchsia-300 hover:bg-fuchsia-100 dark:hover:bg-fuchsia-900/40 font-black text-[10px] uppercase tracking-wider flex items-center gap-1 transition-colors shrink-0"
                                title="Abrir menu de Controle de Créditos e Folgas de Feriados Pendentes"
                              >
                                <Icon name="list_alt" className="text-xs" />
                                <span>Folgas de Feriado Pendentes</span>
                              </button>
                            )}
                          </div>
                        );
                      })()}

                    {/* Operational Summary Containers */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 print:grid-cols-4 gap-2.5 sm:gap-3 w-full">
                      <div className="bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/60 rounded-xl px-3 py-2.5 flex flex-col items-center justify-center text-center min-w-0">
                        <span className="block text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-zinc-500 dark:text-zinc-400 truncate w-full">
                          Trabalhados
                        </span>
                        <span className="block font-black text-emerald-600 dark:text-emerald-400 text-sm sm:text-base tabular-nums whitespace-nowrap mt-0.5">
                          {selectedSummary.worked} dias
                        </span>
                      </div>
                      <div className="bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-800/60 rounded-xl px-3 py-2.5 flex flex-col items-center justify-center text-center min-w-0">
                        <span className="block text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-zinc-500 dark:text-zinc-400 truncate w-full">
                          Folgas
                        </span>
                        <span className="block font-black text-rose-600 dark:text-rose-400 text-sm sm:text-base tabular-nums whitespace-nowrap mt-0.5">
                          {selectedSummary.folgas} ({selectedSummary.sundaysOff}D)
                        </span>
                      </div>
                      <div className="bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 rounded-xl px-3 py-2.5 flex flex-col items-center justify-center text-center min-w-0">
                        <span className="block text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-zinc-500 dark:text-zinc-400 truncate w-full">
                          Domingos Trab.
                        </span>
                        <span className="block font-black text-amber-600 dark:text-amber-400 text-sm sm:text-base tabular-nums whitespace-nowrap mt-0.5">
                          {selectedSummary.sundaysWorked}D
                        </span>
                      </div>
                      <div className="bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-800/60 rounded-xl px-3 py-2.5 flex flex-col items-center justify-center text-center min-w-0">
                        <span className="block text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-zinc-500 dark:text-zinc-400 truncate w-full">
                          Horas CLT
                        </span>
                        <span className="block font-black text-indigo-600 dark:text-indigo-400 text-sm sm:text-base tabular-nums whitespace-nowrap mt-0.5">
                          {selectedSummary.totalHours}h
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* ── Calendário Semanal / Quinzenal / Didático 5x2 ── */}
                  <IndividualWeeklyCalendarView
                    employee={selectedSummary.emp}
                    currentMY={currentMY}
                    customHolidays={customHolidays}
                    getEffectiveShift={getEffectiveShift}
                    getEffectiveShiftForDate={getEffectiveShiftForDate}
                    calendarMode={calendarMode}
                    onShiftMutation={onUpdateShift ? handleShiftMutation : undefined}
                    onUpdateHour={onUpdateHour}
                    jornadaSettings={jornadaSettings}
                    employeeHolidayCredits={holidayCredits[selectedSummary.emp.id] || []}
                    periodType={effectivePeriodType}
                    periodStartDay={periodStartDay}
                    periodEndDay={periodEndDay}
                    customDateRange={customDateRange}
                    fiveByTwoWindows={fiveByTwoWindows}
                    selectedWeekIdx={selectedWeekIdx}
                    onFallbackToFullMonth={() => updateConfig({ periodType: 'full_month' })}
                  />

                  {/* Legend Bar */}
                  <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3 text-[11px] font-semibold text-zinc-500">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-bold text-zinc-400 uppercase tracking-wider text-[10px]">Legenda:</span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500"></span>
                        <strong className="text-zinc-700 dark:text-zinc-300">T</strong> Trabalho
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-rose-500"></span>
                        <strong className="text-zinc-700 dark:text-zinc-300">F</strong> Folga
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-zinc-400"></span>
                        <strong className="text-zinc-700 dark:text-zinc-300">LF</strong> Loja Fechada
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-fuchsia-500"></span>
                        <strong className="text-zinc-700 dark:text-zinc-300">Ref. DD/MM</strong> Folga Feriado
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-sky-500"></span>
                        <strong className="text-zinc-700 dark:text-zinc-300">FE</strong> Férias
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-amber-500"></span>
                        <strong className="text-zinc-700 dark:text-zinc-300">AT</strong> Atestado
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-purple-500"></span>
                        <strong className="text-zinc-700 dark:text-zinc-300">DO</strong> Day Off
                      </span>
                    </div>

                    {onUpdateShift && (
                      <span
                        data-export-hide="true"
                        className="text-zinc-400 flex items-center gap-1 no-print print:hidden"
                      >
                        <Icon name={calendarMode === 'edit' ? 'touch_app' : 'visibility'} className="text-xs text-orange-500" />
                        {calendarMode === 'edit'
                          ? 'Clique no dia para alterar turno/folga ou no horário inferior para mudar o turno'
                          : 'Modo Visualizar ativo — horários ocultos para download/impressão do colaborador'}
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-center h-64 text-zinc-400 text-sm font-semibold">
                  Selecione um colaborador na lista ao lado para ver seu calendário.
                </div>
              )}
            </main>
      </div>
    </div>
  );
};

// ─── Individual Weekly / Folha / 5x2 Didactic Calendar Grid ───────────────────

interface IndividualWeeklyCalendarViewProps {
  employee: Employee;
  currentMY: MonthYear;
  customHolidays: Holiday[];
  getEffectiveShift: (emp: Employee, dayIdx: number) => ShiftType;
  getEffectiveShiftForDate: (emp: Employee, targetMonthKey: string, dayIdx: number, dateStr: string) => ShiftType;
  calendarMode: 'edit' | 'preview';
  onShiftMutation?: (empId: string, targetMonthKey: string, dayIdx: number, newShift: ShiftType) => void;
  onUpdateHour?: (empId: string, dayIdx: number, newHour: string) => void;
  jornadaSettings?: JornadaSettings;
  employeeHolidayCredits?: HolidayCredit[];
  periodType: SchedulePublishPeriodType;
  periodStartDay: number;
  periodEndDay: number;
  customDateRange?: { startDate: string; endDate: string; dayCount: number; crossesMonths: boolean } | null;
  fiveByTwoWindows: FiveByTwoWeekWindow[];
  selectedWeekIdx: number;
  onFallbackToFullMonth: () => void;
}

const formatHolidayDDMM = (dateOrRef: string): string => {
  const clean = dateOrRef.replace('-extra', '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const [, m, d] = clean.split('-');
    return `${d}/${m}`;
  }
  if (/^\d{2}\/\d{2}$/.test(clean)) {
    return clean;
  }
  if (/^\d{2}-\d{2}$/.test(clean)) {
    const [m, d] = clean.split('-');
    return `${d}/${m}`;
  }
  return clean;
};

const IndividualWeeklyCalendarView: React.FC<IndividualWeeklyCalendarViewProps> = ({
  employee,
  currentMY,
  customHolidays,
  getEffectiveShift,
  getEffectiveShiftForDate,
  calendarMode,
  onShiftMutation,
  onUpdateHour,
  jornadaSettings = DEFAULT_JORNADA_SETTINGS,
  employeeHolidayCredits = [],
  periodType,
  periodStartDay,
  periodEndDay,
  customDateRange,
  fiveByTwoWindows,
  selectedWeekIdx,
  onFallbackToFullMonth,
}) => {
  const daysInMonth = new Date(currentMY.year, currentMY.month + 1, 0).getDate();
  const monthKey = `${currentMY.year}-${(currentMY.month + 1).toString().padStart(2, '0')}`;
  const holidaySet = buildHolidaySet(currentMY.year, customHolidays);
  const canEdit = calendarMode === 'edit' && !!onShiftMutation;

  const getAvailHours = (year: number, month: number, dayIdx: number, isHol: boolean): string[] => {
    const date = new Date(year, month, dayIdx + 1);
    if (isHol) return jornadaSettings.shiftHours.holiday;
    if (date.getDay() === 0) return jornadaSettings.shiftHours.sunday;
    return jornadaSettings.shiftHours.weekday;
  };

  const { holidayCompMap, eligiblePendingCredits } = useMemo(() => {
    const map: Record<string, { dateLabel: string; holidayName?: string }> = {};
    const pendingList: { id: string; holidayDate: string; holidayName: string }[] = [];
    const seenIds = new Set<string>();

    if (employee.isYoungApprentice || employee.status === 'inactive') {
      return { holidayCompMap: map, eligiblePendingCredits: pendingList };
    }

    for (const credit of employeeHolidayCredits) {
      if (credit.offDate) {
        map[credit.offDate] = {
          dateLabel: formatHolidayDDMM(credit.holidayDate),
          holidayName: credit.holidayName,
        };
      }
      if (credit.status === 'pending') {
        const cid = credit.id || credit.holidayDate;
        if (!seenIds.has(cid)) {
          seenIds.add(cid);
          pendingList.push({
            id: cid,
            holidayDate: credit.holidayDate,
            holidayName: credit.holidayName,
          });
        }
      }
    }

    return { holidayCompMap: map, eligiblePendingCredits: pendingList };
  }, [employee.isYoungApprentice, employee.status, employeeHolidayCredits]);

  // Marcadores A/C: 1ª/2ª folga, contador x/5, folga obrigatória e
  // domingo 1x1 — mesma fonte da grade.
  const cycleMetrics = useMemo(
    () => getEmployeeCycleMetrics(
      employee,
      currentMY.year,
      currentMY.month,
      customHolidays,
      Boolean(jornadaSettings?.rulesConfig?.lfCountsAsRest)
    ),
    [employee, currentMY.year, currentMY.month, customHolidays, jornadaSettings]
  );

  // Renderizador compartilhado de um card diário (modos Seg-Dom e 5x2)
  const renderDayCard = (params: {
    key: string;
    displayLabel: string;
    monthBadge?: string;
    dayIdx: number;
    targetMonthKey: string;
    year: number;
    month: number;
    dateStr: string;
    shift: ShiftType;
    isSunday: boolean;
    isHoliday: boolean;
    hours: string;
    hasMonthData?: boolean;
    /** Dia do mês vizinho completando a semana Seg–Dom: esmaecido, status visível. */
    isAdjacentMonth?: boolean;
    /** Não permite editar (dias de outro mês são só conferência visual). */
    readOnly?: boolean;
  }) => {
    const {
      key,
      displayLabel,
      monthBadge,
      dayIdx,
      targetMonthKey,
      year,
      month,
      dateStr,
      shift,
      isSunday,
      isHoliday,
      hours,
      hasMonthData = true,
      isAdjacentMonth = false,
      readOnly = false,
    } = params;
    const cardCanEdit = canEdit && !readOnly;

    if (!hasMonthData) {
      return (
        <div
          key={key}
          data-adjacent-month={isAdjacentMonth || undefined}
          title={isAdjacentMonth ? 'Dia do mês vizinho sem escala gerada — sem folga/trabalho presumido' : undefined}
          className="aspect-square sm:aspect-[4/3] rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 bg-zinc-50/70 dark:bg-zinc-900/40 p-2 sm:p-2.5 flex flex-col justify-between opacity-60"
        >
          <div className="flex items-center justify-between w-full">
            <span className="text-xs sm:text-sm font-black tabular-nums text-zinc-400 dark:text-zinc-500">
              {displayLabel}
            </span>
            {monthBadge && (
              <span className="px-1.5 py-0.2 rounded text-[9px] font-black uppercase bg-zinc-200 dark:bg-zinc-800 text-zinc-500">
                {monthBadge}
              </span>
            )}
          </div>
          <div className="flex flex-col items-center justify-center my-auto text-center">
            <span className="text-xs font-black text-zinc-400 uppercase">—</span>
            <span className="text-[9px] font-bold text-zinc-400 uppercase mt-0.5">
              {targetMonthKey < monthKey ? 'Sem dados' : 'Mês em breve'}
            </span>
          </div>
          <div className="h-1" />
        </div>
      );
    }

    const isWorking = isWorkingShift(shift);
    const isFF = typeof shift === 'string' && shift.startsWith('FF');
    const ffInfo = isFF ? holidayCompMap[dateStr] : undefined;
    const cellStyle = getShiftCellStyle(shift);
    const availHours = getAvailHours(year, month, dayIdx, isHoliday);
    const isSameMonth = targetMonthKey === monthKey;

    const mainBadgeLabel = isFF
      ? ffInfo?.dateLabel
        ? `Ref. ${ffInfo.dateLabel}`
        : 'Folga Fer.'
      : shift === 'N/A'
        ? '///'
        : shift;

    const subLabel = isWorking
      ? 'Trabalho'
      : shift === 'N/A'
        ? 'Sem Vínculo'
        : shift === 'F'
        ? 'Folga'
        : isFF
          ? ffInfo?.holidayName
            ? `Feriado • ${ffInfo.holidayName}`
            : 'Folga Feriado'
          : shift === 'LF'
            ? 'Loja Fechada'
            : shift === 'FE'
              ? 'Férias'
              : shift === 'AT'
                ? 'Atestado'
                : shift === 'DO'
                  ? 'Day Off'
                  : shift === 'C'
                    ? 'Curso'
                    : 'Folga';

    const cycleMetric = cycleMetrics.get(dateStr);
    const cleanRestLabel =
      cycleMetric?.restOrdinal && cycleMetric.restOrdinal <= 2
        ? `${cycleMetric.restOrdinal}ª folga`
        : null;
    const cardTitle = isAdjacentMonth
      ? 'Dia do mês vizinho (conferência da semana Seg–Dom) — não entra nos totais deste mês'
      : cleanRestLabel
        ? `${cleanRestLabel} da semana Seg–Dom`
        : undefined;

    return (
      <div
        key={key}
        data-adjacent-month={isAdjacentMonth || undefined}
        data-rest-ordinal={cycleMetric?.restOrdinal && cycleMetric.restOrdinal <= 2 ? cycleMetric.restOrdinal : undefined}
        title={cardTitle}
        className={`group relative aspect-square sm:aspect-[4/3] rounded-2xl border transition-all p-2 sm:p-2.5 flex flex-col justify-between ${cellStyle.bg} ${cellStyle.border} ${
          isAdjacentMonth ? 'opacity-65 saturate-50 border-dashed' : ''
        } ${cardCanEdit ? 'hover:shadow-md cursor-pointer' : ''}`}
      >
        {/* Day Header */}
        <div className="flex items-center justify-between w-full gap-1">
          <span
            className={`text-xs sm:text-sm font-black tabular-nums ${
              isSunday ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-700 dark:text-zinc-200'
            }`}
          >
            {displayLabel}
          </span>

          <div className="flex items-center gap-1 shrink-0">
            {monthBadge && (
              <span className="px-1 py-0.2 rounded text-[8.5px] font-black uppercase bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                {monthBadge}
              </span>
            )}
            {isHoliday && (
              <span
                className="px-1.5 py-0.2 rounded text-[9px] font-black uppercase bg-fuchsia-500 text-white shadow-xs"
                title="Feriado"
              >
                FER
              </span>
            )}
            {isSunday && !isHoliday && (
              <span className="text-[10px] font-black text-rose-500 dark:text-rose-400 uppercase">Dom</span>
            )}
            {cycleMetric?.restOrdinal && cycleMetric.restOrdinal <= 2 ? (
              <span
                className="px-1 py-0.2 rounded text-[9px] font-black bg-emerald-600 text-white"
                title={`${cycleMetric.restOrdinal}ª folga da semana Seg–Dom`}
              >
                {cycleMetric.restOrdinal}ª
              </span>
            ) : null}
          </div>
        </div>

        {/* Central Badge */}
        <div className="flex flex-col items-center justify-center my-auto px-0.5 text-center">
          <span className={`${isFF ? 'text-xs sm:text-sm' : 'text-base sm:text-lg'} font-black tracking-tight leading-tight ${cellStyle.text}`}>
            {mainBadgeLabel}
          </span>
          <span className="text-[9.5px] sm:text-[10px] font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-tight line-clamp-1 text-center mt-0.5">
            {cleanRestLabel ? `${subLabel} • ${cleanRestLabel}` : subLabel}
          </span>
        </div>

        {/* Bottom: Horário editável apenas no Modo Edição no mês corrente */}
        {calendarMode === 'edit' ? (
          <div data-export-hide="true" className="w-full text-center relative z-20 no-print print:hidden">
            {isWorking && onUpdateHour && isSameMonth ? (
              <select
                value={hours}
                onChange={e => onUpdateHour(employee.id, dayIdx, e.target.value)}
                onClick={e => e.stopPropagation()}
                className="w-full text-[10px] font-bold text-zinc-700 dark:text-zinc-200 bg-white/85 dark:bg-zinc-800/85 hover:bg-white dark:hover:bg-zinc-800 rounded-md border border-zinc-300/70 dark:border-zinc-700 py-0.5 px-1 text-center cursor-pointer outline-none truncate shadow-2xs"
                title="Clique para alterar o turno / horário deste dia"
              >
                {availHours.map(h => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
                {hours && !availHours.includes(hours) && <option value={hours}>{hours}</option>}
              </select>
            ) : (
              <span className="text-[9.5px] font-medium text-zinc-400 dark:text-zinc-500 truncate block">
                {isFF && ffInfo?.dateLabel ? `Ref. ${ffInfo.dateLabel}` : isWorking && hours ? hours : '—'}
              </span>
            )}
          </div>
        ) : (
          <div className="h-1" />
        )}

        {/* Direct Shift Selector overlay */}
        {cardCanEdit && onShiftMutation && (
          <select
            value={shift}
            onChange={e => onShiftMutation(employee.id, targetMonthKey, dayIdx, e.target.value as ShiftType)}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10 no-print print:hidden"
            title={`Clique para alterar o status do dia ${displayLabel}`}
          >
            {BASE_SHIFT_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>
                {opt.label} — {opt.desc}
              </option>
            ))}

            {isFF && !eligiblePendingCredits.some(c => `FF ${c.id}` === shift) && (
              <option value={shift}>
                {ffInfo?.dateLabel
                  ? `Ref. ${ffInfo.dateLabel} — Folga Feriado${ffInfo.holidayName ? ` (${ffInfo.holidayName})` : ''}`
                  : 'FF — Sem crédito de feriado válido'}
              </option>
            )}

            {eligiblePendingCredits.length > 0 ? (
              <optgroup label="Folgas de Feriado Pendentes (Direito Adquirido)">
                {eligiblePendingCredits.map(c => (
                  <option key={c.id} value={`FF ${c.id}`}>
                    Ref. {formatHolidayDDMM(c.holidayDate)} — Folga Feriado ({c.holidayName})
                  </option>
                ))}
              </optgroup>
            ) : !isFF ? (
              <option value="" disabled>
                ── Sem folga de feriado pendente para este colaborador ──
              </option>
            ) : null}
          </select>
        )}
      </div>
    );
  };

  // Renderizador de uma linha de 7 dias Quarta -> Terça (FiveByTwoWeekWindow)
  const renderFiveByTwoWindowCards = (win: FiveByTwoWeekWindow) => {
    return win.days.map((slot: FiveByTwoDaySlot) => {
      const hasData = !slot.isAdjacentMonth || Boolean(employee.shifts[slot.monthKey]);
      const shift = hasData ? getEffectiveShiftForDate(employee, slot.monthKey, slot.dayIdx, slot.dateStr) : 'F';
      const hours = (employee.dailyHours?.[slot.monthKey] || [])[slot.dayIdx] || employee.workPeriod || '';
      const ddmm = `${String(slot.num).padStart(2, '0')}/${String(slot.month + 1).padStart(2, '0')}`;

      return renderDayCard({
        key: `5x2-${slot.dateStr}`,
        displayLabel: ddmm,
        monthBadge: slot.isAdjacentMonth ? slot.shortMonthLabel : undefined,
        dayIdx: slot.dayIdx,
        targetMonthKey: slot.monthKey,
        year: slot.year,
        month: slot.month,
        dateStr: slot.dateStr,
        shift,
        isSunday: slot.isSunday,
        isHoliday: slot.isHoliday,
        hours,
        hasMonthData: hasData,
        isAdjacentMonth: slot.isAdjacentMonth,
      });
    });
  };

  // Cabeçalho didático de colunas Segunda -> Domingo (semanas do ano)
  const renderFiveByTwoWeekdayHeader = () => (
    <div className="grid grid-cols-7 gap-2 sm:gap-3 mb-2.5">
      {FIVE_BY_TWO_WEEKDAY_NAMES.map((wd, idx) => {
        const isStartMon = idx === 0;
        const isSun = idx === 6;
        return (
          <div
            key={wd}
            className={`text-center py-2 px-1 rounded-xl font-black text-xs uppercase tracking-wider ${
              isSun
                ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200/60 dark:border-rose-900/40'
                : isStartMon
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/50'
                  : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
            }`}
          >
            <span className="hidden sm:inline">{wd.split('-')[0]}</span>
            <span className="sm:hidden">{FIVE_BY_TWO_WEEKDAY_SHORT[idx]}</span>
          </div>
        );
      })}
    </div>
  );

  // ── MODO 1: SEMANA 5x2 DIDÁTICA (Segunda a Domingo — somente PNG Individual) ──
  if (periodType === 'week_5x2' && fiveByTwoWindows.length > 0) {
    const win = fiveByTwoWindows[selectedWeekIdx] || fiveByTwoWindows[0];
    const eval5x2 = evaluateEmployeeFiveByTwoWindow(employee, win.days, false);
    const hasUncreatedAdj = win.days.some(d => d.isAdjacentMonth && !employee.shifts[d.monthKey]);

    return (
      <div className="w-full space-y-3.5">
        {/* Banner didático incluído no PNG */}
        <div className="rounded-2xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/70 dark:bg-indigo-950/30 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-indigo-800 dark:text-indigo-200">
              <Icon name="school" className="text-sm text-indigo-600 dark:text-indigo-400" />
              <span>Ciclo Semanal 5x2 • Segunda a Domingo ({win.label})</span>
            </div>
            <p className="text-xs font-medium text-indigo-900/80 dark:text-indigo-200/80">
              Na escala 5x2 cada semana acompanha a semana do ano: começa na <strong>Segunda-feira</strong> e termina no <strong>Domingo</strong> (7 dias), com previsão de <strong>5 dias trabalhados e 2 folgas</strong>.
              {eval5x2.lfCount > 0 && ' Lembrete: dia de Loja Fechada (LF) não desconta das suas 2 folgas.'}
            </p>
          </div>

          <div
            className={`px-3 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider shrink-0 self-start sm:self-center border ${
              hasUncreatedAdj
                ? 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700'
                : eval5x2.restCount >= 2
                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                  : 'bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-700'
            }`}
          >
            {hasUncreatedAdj
              ? 'Inclui virada de mês'
              : `${eval5x2.workCount} Trab. • ${eval5x2.restCount} Folgas`}
          </div>
        </div>

        {renderFiveByTwoWeekdayHeader()}

        <div className="grid grid-cols-7 gap-2 sm:gap-3">
          {renderFiveByTwoWindowCards(win)}
        </div>
      </div>
    );
  }

  // ── MODO 2: MENSAL 5x2 DIDÁTICO (Seguindo as semanas do ano de Segunda a Domingo, a partir de 14/12) ──
  if (periodType === 'monthly_5x2') {
    if (fiveByTwoWindows.length === 0) {
      return (
        <div className="rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-6 text-center space-y-3">
          <div className="w-11 h-11 rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
            <Icon name="event_upcoming" className="text-2xl" />
          </div>
          <h4 className="text-sm font-black uppercase text-amber-900 dark:text-amber-100">
            A Escala 5x2 inicia em 14/12/2026 (Segunda-feira)
          </h4>
          <p className="text-xs font-medium text-amber-800/90 dark:text-amber-200/80 max-w-md mx-auto">
            Este mês antecede o início do regime 5x2. Utilize o modo Mês Completo ou Quinzenal (Seg–Dom) para visualizar e divulgar este período.
          </p>
          <button
            type="button"
            data-export-hide="true"
            onClick={onFallbackToFullMonth}
            className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black uppercase tracking-wider transition-colors"
          >
            Ver Mês Completo (Seg–Dom)
          </button>
        </div>
      );
    }

    const isTransitionDec2026 = currentMY.year === 2026 && currentMY.month === 11;

    return (
      <div className="w-full space-y-4">
        {/* Explicação didática no topo do calendário (sai no PNG para o colaborador entender de imediato) */}
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-emerald-900 dark:text-emerald-200">
              <Icon name="lightbulb" className="text-sm text-emerald-600 dark:text-emerald-400" />
              <span>
                {isTransitionDec2026
                  ? 'Entenda sua Nova Escala 5x2 • Início Segunda-feira 14/12'
                  : 'Calendário Mensal 5x2 Organizado de Segunda a Domingo'}
              </span>
            </div>
            <p className="text-xs font-medium text-emerald-900/85 dark:text-emerald-200/85">
              {isTransitionDec2026
                ? 'A escala 5x2 começa no dia 14/12 (Segunda-feira), acompanhando as semanas do ano. Cada linha horizontal abaixo mostra 1 semana completa de Segunda a Domingo (7 dias), facilitando conferir suas 2 folgas por semana.'
                : 'Cada linha horizontal abaixo representa 1 semana fechada de 7 dias da escala 5x2 (de Segunda-feira a Domingo), garantindo leitura direta das 2 folgas semanais.'}
            </p>
          </div>

          <span className="px-2.5 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider bg-white dark:bg-zinc-900 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 shrink-0 self-start sm:self-center">
            Segunda ➔ Domingo (5x2)
          </span>
        </div>

        {renderFiveByTwoWeekdayHeader()}

        {/* Linhas agrupadas por ciclo semanal 5x2 (Segunda a Domingo) */}
        <div className="space-y-3">
          {fiveByTwoWindows.map((win, idx) => {
            const hasUncreatedAdj = win.days.some(d => d.isAdjacentMonth && !employee.shifts[d.monthKey]);
            const evalWin = evaluateEmployeeFiveByTwoWindow(employee, win.days, false);

            return (
              <div
                key={win.cycleIndex}
                className="rounded-2xl border border-zinc-200/90 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40 p-2.5 sm:p-3 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900">
                      Semana {idx + 1}
                    </span>
                    <span className="text-xs font-black text-zinc-700 dark:text-zinc-200">
                      {win.label} <span className="font-semibold text-zinc-400">(Segunda a Domingo)</span>
                    </span>
                  </div>

                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border ${
                      hasUncreatedAdj
                        ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700'
                        : evalWin.restCount >= 2
                          ? 'bg-emerald-100/90 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                          : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-700'
                    }`}
                  >
                    {hasUncreatedAdj
                      ? 'Completa no próximo mês'
                      : `${evalWin.workCount} Trab. • ${evalWin.restCount} Folgas${evalWin.lfCount > 0 ? ` • ${evalWin.lfCount} LF` : ''}`}
                  </span>
                </div>

                <div className="grid grid-cols-7 gap-2 sm:gap-3">
                  {renderFiveByTwoWindowCards(win)}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ── MODO PADRÃO / QUINZENAL / PERÍODO ESPECÍFICO (Seg – Dom) ──
  // Semana de calendário Segunda -> Domingo. A primeira e a última
  // semana são completadas com os dias reais do mês vizinho (nunca
  // células em branco), exibidos esmaecidos com o status/folga
  // visível, para conferir as 2 folgas do 5x2 na virada do mês.
  // Esses dias são só conferência visual: não entram nas
  // estatísticas do mês (que usam periodStartDay..periodEndDay) e
  // não são editáveis a partir daqui.
  type StandardCell =
    | { type: 'out_of_period'; day: number; key: string }
    | {
        type: 'day';
        day: number;
        dayIdx: number;
        dateStr: string;
        shift: ShiftType;
        isSunday: boolean;
        isHoliday: boolean;
        hours: string;
        isAdjacentMonth: boolean;
        targetMonthKey: string;
        year: number;
        month: number;
        displayLabel: string;
        monthBadge?: string;
        hasMonthData: boolean;
        readOnly?: boolean;
      };

  const rawCells: StandardCell[] = [];

  if (periodType === 'custom_range' && customDateRange) {
    // Período Específico (inclui períodos entre meses, ex.: Folha 16→15):
    // alinha na segunda-feira da primeira semana até o domingo da última semana.
    const startDt = parseIsoYmd(customDateRange.startDate);
    const endDt = parseIsoYmd(customDateRange.endDate);
    const startOffset = (startDt.getDay() + 6) % 7;
    const endOffset = (7 - endDt.getDay()) % 7;
    const gridStart = new Date(startDt.getFullYear(), startDt.getMonth(), startDt.getDate() - startOffset);
    const gridEnd = new Date(endDt.getFullYear(), endDt.getMonth(), endDt.getDate() + endOffset);

    const holidaysByYear = new Map<number, Set<string>>();
    const getHolSet = (yr: number) => {
      if (!holidaysByYear.has(yr)) {
        holidaysByYear.set(yr, buildHolidaySet(yr, customHolidays));
      }
      return holidaysByYear.get(yr)!;
    };

    const cursor = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate());
    let guard = 0;
    while (cursor <= gridEnd && guard < 84) {
      guard++;
      const y = cursor.getFullYear();
      const m = cursor.getMonth();
      const d = cursor.getDate();
      const ds = toIsoYmd(y, m, d);
      const mk = `${y}-${String(m + 1).padStart(2, '0')}`;

      if (ds < customDateRange.startDate || ds > customDateRange.endDate) {
        rawCells.push({ type: 'out_of_period', day: d, key: `out-${ds}` });
      } else {
        const isOtherMonth = mk !== monthKey;
        const hasMonthData = !isOtherMonth || Boolean(employee.shifts[mk]);
        rawCells.push({
          type: 'day',
          day: d,
          dayIdx: d - 1,
          dateStr: ds,
          shift: hasMonthData ? getEffectiveShiftForDate(employee, mk, d - 1, ds) : 'F',
          isSunday: cursor.getDay() === 0,
          isHoliday: getHolSet(y).has(ds),
          hours: (employee.dailyHours?.[mk] || [])[d - 1] || employee.workPeriod || '',
          isAdjacentMonth: false,
          targetMonthKey: mk,
          year: y,
          month: m,
          displayLabel: customDateRange.crossesMonths ? formatDayMonth(d, m) : String(d),
          monthBadge: customDateRange.crossesMonths ? SHORT_MONTHS_PT[m] : undefined,
          hasMonthData,
          readOnly: !hasMonthData,
        });
      }
      cursor.setDate(cursor.getDate() + 1);
    }
  } else {
    const mondayWeeks = getMondayWeeksForMonth(currentMY.year, currentMY.month, customHolidays);
    for (const week of mondayWeeks) {
      for (const slot of week.days) {
        if (!slot.isAdjacentMonth && (slot.num < periodStartDay || slot.num > periodEndDay)) {
          rawCells.push({ type: 'out_of_period', day: slot.num, key: `out-${slot.dateStr}` });
          continue;
        }
        const hasMonthData = !slot.isAdjacentMonth || Boolean(employee.shifts[slot.monthKey]);
        rawCells.push({
          type: 'day',
          day: slot.num,
          dayIdx: slot.dayIdx,
          dateStr: slot.dateStr,
          shift: hasMonthData
            ? getEffectiveShiftForDate(employee, slot.monthKey, slot.dayIdx, slot.dateStr)
            : 'F',
          isSunday: slot.isSunday,
          isHoliday: slot.isHoliday,
          hours: (employee.dailyHours?.[slot.monthKey] || [])[slot.dayIdx] || employee.workPeriod || '',
          isAdjacentMonth: slot.isAdjacentMonth,
          targetMonthKey: slot.monthKey,
          year: slot.year,
          month: slot.month,
          displayLabel: slot.isAdjacentMonth
            ? formatDayMonth(slot.num, slot.month)
            : String(slot.num),
          monthBadge: slot.isAdjacentMonth ? slot.shortMonthLabel : undefined,
          hasMonthData,
          readOnly: slot.isAdjacentMonth,
        });
      }
    }
  }

  // Remove semanas inteiras fora do período selecionado.
  const visibleCells: StandardCell[] = [];
  for (let rowStart = 0; rowStart < rawCells.length; rowStart += 7) {
    const weekSlice = rawCells.slice(rowStart, rowStart + 7);
    if (weekSlice.some(c => c.type === 'day' && !c.isAdjacentMonth)) {
      visibleCells.push(...weekSlice);
    }
  }

  return (
    <div className="w-full">
      {/* Weekday Column Headers (Seg - Dom) */}
      <div className="grid grid-cols-7 gap-2 sm:gap-3 mb-2.5">
        {FIVE_BY_TWO_WEEKDAY_NAMES.map((wd, idx) => {
          const isSun = idx === 6;
          const isStartMon = idx === 0;
          return (
            <div
              key={wd}
              className={`text-center py-2 px-1 rounded-xl font-black text-xs uppercase tracking-wider ${
                isSun
                  ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200/60 dark:border-rose-900/40'
                  : isStartMon
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/50'
                    : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
              }`}
            >
              <span className="hidden sm:inline">{wd.split('-')[0]}</span>
              <span className="sm:hidden">{FIVE_BY_TWO_WEEKDAY_SHORT[idx]}</span>
            </div>
          );
        })}
      </div>

      {/* Grid of Days */}
      <div className="grid grid-cols-7 gap-2 sm:gap-3">
        {visibleCells.map(cell => {
          if (cell.type === 'out_of_period') {
            return (
              <div
                key={cell.key}
                className="aspect-square sm:aspect-[4/3] rounded-2xl border border-dashed border-slate-300 dark:border-zinc-700 bg-slate-200/60 dark:bg-zinc-900/50 bg-[repeating-linear-gradient(-45deg,rgba(71,85,105,0.12)_0px,rgba(71,85,105,0.12)_2.5px,transparent_2.5px,transparent_6px)] p-2 sm:p-2.5 flex flex-col justify-between opacity-65"
              >
                <span className="text-xs font-bold tabular-nums text-slate-500 dark:text-zinc-500">
                  {cell.day}
                </span>
                <span className="text-xs font-mono font-black tracking-tighter text-slate-500 dark:text-zinc-500 text-center my-auto">
                  ///
                </span>
                <div className="h-1" />
              </div>
            );
          }

          return renderDayCard({
            key: `day-${cell.dateStr}`,
            displayLabel: cell.displayLabel,
            monthBadge: cell.monthBadge,
            dayIdx: cell.dayIdx,
            targetMonthKey: cell.targetMonthKey,
            year: cell.year,
            month: cell.month,
            dateStr: cell.dateStr,
            shift: cell.shift,
            isSunday: cell.isSunday,
            isHoliday: cell.isHoliday,
            hours: cell.hours,
            hasMonthData: cell.hasMonthData,
            isAdjacentMonth: cell.isAdjacentMonth,
            readOnly: cell.readOnly ?? cell.isAdjacentMonth,
          });
        })}
      </div>
    </div>
  );
};

// ─── Team Monthly Calendar View (Seg-Dom) ─────────────────────────────────────

const TeamMonthlyCalendar: React.FC<{
  employees: Employee[];
  currentMY: MonthYear;
  customHolidays: Holiday[];
  getEffectiveShift: (emp: Employee, dayIdx: number) => ShiftType;
  getEffectiveShiftForDate: (emp: Employee, targetMonthKey: string, dayIdx: number, dateStr: string) => ShiftType;
  periodStartDay: number;
  periodEndDay: number;
}> = ({ employees, currentMY, customHolidays, getEffectiveShiftForDate, periodStartDay, periodEndDay }) => {
  const activeEmployees = useMemo(() => {
    return employees
      .filter(e => !e.isHidden && isEmployeeActiveInMonth(e, currentMY.year, currentMY.month))
      .sort((a, b) => {
        const getStartHour = (wp: string) => {
          const match = wp.match(/(\d+)h/);
          return match ? parseInt(match[1], 10) : 99;
        };
        const hA = getStartHour(a.workPeriod || '');
        const hB = getStartHour(b.workPeriod || '');
        if (hA !== hB) return hA - hB;
        return a.name.localeCompare(b.name, 'pt-BR');
      });
  }, [employees, currentMY.year, currentMY.month]);

  type TeamCell =
    | { type: 'out_of_period'; day: number }
    | {
        type: 'day';
        day: number;
        dateStr: string;
        displayLabel: string;
        monthBadge?: string;
        isAdjacentMonth: boolean;
        isHoliday: boolean;
        isSunday: boolean;
        workingEmps: {
          emp: Employee;
          name: string;
          shift: ShiftType;
          hours: string;
          isWorking: boolean;
          isCourse: boolean;
        }[];
        /** Colaboradores de folga/ausência no dia (folga visível, não só ausência da lista). */
        restingCount: number;
        /** Sem escala gerada do mês vizinho: não presumir presença/folga. */
        hasMonthData: boolean;
      };

  // Semanas Seg–Dom completas: pontas com dias reais do mês vizinho
  // (esmaecidos), nunca células em branco. Dias vizinhos são só
  // conferência visual da virada do mês e não entram em totais.
  const mondayWeeks = getMondayWeeksForMonth(currentMY.year, currentMY.month, customHolidays);
  const rawCells: TeamCell[] = [];

  for (const week of mondayWeeks) {
    for (const slot of week.days) {
      if (!slot.isAdjacentMonth && (slot.num < periodStartDay || slot.num > periodEndDay)) {
        rawCells.push({ type: 'out_of_period', day: slot.num });
        continue;
      }

      const withShift = activeEmployees.map(emp => {
        const hasData = !slot.isAdjacentMonth || Boolean(emp.shifts[slot.monthKey]);
        const shift = hasData
          ? getEffectiveShiftForDate(emp, slot.monthKey, slot.dayIdx, slot.dateStr)
          : 'N/A';
        return {
          emp,
          name: getShortName(emp.name, employees),
          shift,
          hours: (emp.dailyHours?.[slot.monthKey] || [])[slot.dayIdx] || emp.workPeriod || '',
          isWorking: hasData && isWorkingShift(shift),
          isCourse: hasData && shift === 'C',
          hasData,
        };
      });

      rawCells.push({
        type: 'day',
        day: slot.num,
        dateStr: slot.dateStr,
        displayLabel: slot.isAdjacentMonth
          ? formatDayMonth(slot.num, slot.month)
          : String(slot.num),
        monthBadge: slot.isAdjacentMonth ? slot.shortMonthLabel : undefined,
        isAdjacentMonth: slot.isAdjacentMonth,
        isHoliday: slot.isHoliday,
        isSunday: slot.isSunday,
        workingEmps: withShift.filter(d => d.isWorking || d.isCourse),
        restingCount: withShift.filter(d => d.hasData && !d.isWorking && !d.isCourse && d.shift !== 'N/A').length,
        hasMonthData: withShift.some(d => d.hasData),
      });
    }
  }

  const cells: TeamCell[] = [];
  for (let rowStart = 0; rowStart < rawCells.length; rowStart += 7) {
    const slice = rawCells.slice(rowStart, rowStart + 7);
    if (slice.some(c => c.type === 'day' && !c.isAdjacentMonth)) {
      cells.push(...slice);
    }
  }

  return (
    <div className="w-full">
      {/* Weekday Headers (Seg - Dom) */}
      <div className="grid grid-cols-7 gap-2.5 mb-3 print:gap-1">
        {FIVE_BY_TWO_WEEKDAY_NAMES.map((wd, idx) => (
          <div
            key={wd}
            className={`text-center py-2 px-1 rounded-xl font-black text-xs uppercase tracking-wider ${
              idx === 6
                ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400'
                : idx === 0
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                  : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
            }`}
          >
            {wd.split('-')[0]}
          </div>
        ))}
      </div>

      {/* Grid of Weeks */}
      <div className="grid grid-cols-7 gap-2.5 print:gap-1">
        {cells.map(cell => {
          if (cell.type === 'out_of_period') {
            return (
              <div
                key={`out-${cell.day}`}
                className="min-h-[140px] rounded-2xl border border-dashed border-zinc-200/50 dark:border-zinc-800/40 bg-zinc-50/20 p-3 opacity-60"
              >
                <span className="text-xs font-bold tabular-nums text-zinc-400">{cell.day}</span>
                <div className="text-xs font-mono font-black text-zinc-400 text-center py-4">///</div>
              </div>
            );
          }

          return (
            <div
              key={`day-${cell.dateStr}`}
              data-adjacent-month={cell.isAdjacentMonth || undefined}
              title={cell.isAdjacentMonth ? 'Dia do mês vizinho (conferência da semana Seg–Dom) — não entra nos totais deste mês' : undefined}
              className={`min-h-[140px] rounded-2xl border p-3 flex flex-col justify-between transition-all ${
                cell.isAdjacentMonth ? 'opacity-65 saturate-50 border-dashed' : ''
              } ${
                cell.isSunday
                  ? 'bg-rose-50/30 dark:bg-rose-950/20 border-rose-200/60 dark:border-rose-900/40'
                  : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800'
              }`}
            >
              {/* Day Header */}
              <div className="flex items-center justify-between mb-2 gap-1">
                <span
                  className={`text-xs font-black tabular-nums ${
                    cell.isSunday ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-700 dark:text-zinc-300'
                  }`}
                >
                  {cell.displayLabel}
                  {cell.monthBadge && (
                    <span className="ml-1 px-1 py-0.2 rounded text-[8.5px] font-black uppercase bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                      {cell.monthBadge}
                    </span>
                  )}
                </span>
                <span className="text-[10px] font-black px-1.5 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-zinc-500">
                  {cell.hasMonthData ? `${cell.workingEmps.length} CLT` : 'sem dados'}
                </span>
              </div>

              {/* Working Employees List */}
              <div className="space-y-1 flex-1 overflow-y-auto max-h-[130px] custom-scrollbar pr-0.5">
                {!cell.hasMonthData ? (
                  <div className="text-[11px] text-zinc-400 italic text-center py-4">
                    Escala do mês vizinho ainda não gerada
                  </div>
                ) : (
                  <>
                    {cell.workingEmps.map((w, wIdx) => (
                      <div
                        key={wIdx}
                        className={`flex items-center justify-between text-[11px] font-bold px-1.5 py-0.5 rounded-md border ${
                          w.isCourse
                            ? 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border-indigo-200'
                            : 'bg-zinc-50 dark:bg-zinc-800/60 text-zinc-800 dark:text-zinc-200 border-zinc-200/60 dark:border-zinc-700/60'
                        }`}
                      >
                        <span className="truncate">{w.name}</span>
                        <span className="text-[10px] text-zinc-400 shrink-0 ml-1">
                          {w.hours ? w.hours.split('-')[0].trim() : ''}
                        </span>
                      </div>
                    ))}
                    {cell.workingEmps.length === 0 && (
                      <div className="text-[11px] text-zinc-400 italic text-center py-4">
                        Nenhum colaborador
                      </div>
                    )}
                  </>
                )}
              </div>

              {cell.hasMonthData && (
                <div className="pt-1.5 mt-1.5 border-t border-zinc-100 dark:border-zinc-800 text-[10px] font-bold text-rose-500 dark:text-rose-400">
                  {cell.restingCount} de folga/ausência
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
