import {
  Employee,
  Holiday,
  JornadaSettings,
  ShiftCoverageTarget,
} from '../../../types';
import {
  DEFAULT_JORNADA_SETTINGS,
  buildHolidaySet,
  isEmployeeActiveInMonth,
  isEmployeeHiddenInMonth,
} from '../config/schedule-constants';
import {
  getShiftClassification,
  isWorkingShift,
  resolveEffectiveShift,
} from '../shifts/shift-predicates';

export interface ShiftDeficitWarning {
  shift: 'Abertura' | 'Fechamento' | 'Intermediário';
  actual: number;
  required: number;
  deficit: number;
}

export interface DayShiftCoverageEvaluation {
  dayIdx: number;
  dayNum: number;
  dateStr: string;
  weekdayIndex: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  weekdayLabel: string;
  isSunday: boolean;
  isHoliday: boolean;
  isStoreClosed: boolean;
  counts: {
    Abertura: number;
    Intermediário: number;
    Fechamento: number;
    totalWorking: number;
    sundayEligibleWorking: number;
  };
  target: ShiftCoverageTarget | null;
  shiftWarnings: ShiftDeficitWarning[];
  sundayUnderstaffedWarning: {
    actual: number;
    required: number;
    deficit: number;
  } | null;
  /** Soma total de avisos operacionais do dia (turnos abaixo do mínimo + eventual piso de domingo) */
  totalWarningsCount: number;
}

const WEEKDAY_SHORT_PT = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'] as const;

function resolveDefaultHourForAudit(
  emp: Employee,
  isHoliday: boolean,
  isSunday: boolean,
  settings: JornadaSettings
): string {
  if (emp.isYoungApprentice) {
    return settings.shiftHours.apprentice[0] || '10h às 16h15';
  }
  if (emp.workPeriod) return emp.workPeriod;
  if (isHoliday) return settings.shiftHours.holiday[0] || '12h às 20h';
  if (isSunday) return settings.shiftHours.sunday[0] || '11h50 às 21h14';
  return settings.shiftHours.weekday[0] || '10h às 19h24';
}

/**
 * Resolve a meta mínima de cobertura por turno (Abertura, Fechamento, Intermediário)
 * para um determinado dia da semana (0 = Dom .. 6 = Sáb), respeitando exceções por dia.
 */
export function resolveDayShiftCoverageTarget(
  weekdayIndex: 0 | 1 | 2 | 3 | 4 | 5 | 6,
  settings?: JornadaSettings
): ShiftCoverageTarget | null {
  const cfg = settings?.shiftCoverage;
  if (!cfg || !cfg.enabled) return null;

  const override = cfg.byWeekday?.[weekdayIndex];
  if (override) {
    if (override.enabled === false) return null;
    if (override.enabled === true || weekdayIndex !== 0) {
      return {
        abertura: Math.max(0, Number(override.abertura) || 0),
        fechamento: Math.max(0, Number(override.fechamento) || 0),
        intermediario: Math.max(0, Number(override.intermediario) || 0),
      };
    }
  }

  // Domingo (0) normalmente usa turno único regido por minSundayWorkers,
  // salvo quando o gestor habilita explicitamente override para domingo em byWeekday[0].
  if (weekdayIndex === 0) return null;

  return {
    abertura: Math.max(0, Number(cfg.defaultWeekday?.abertura) || 0),
    fechamento: Math.max(0, Number(cfg.defaultWeekday?.fechamento) || 0),
    intermediario: Math.max(0, Number(cfg.defaultWeekday?.intermediario) || 0),
  };
}

/**
 * Avalia todos os dias do mês quanto aos mínimos configurados por turno (Abertura, Fechamento, Intermediário)
 * e ao mínimo operacional de domingo (`minSundayWorkers`), ignorando dias de Loja Fechada (`LF`).
 */
export function evaluateMonthShiftCoverage(
  employees: readonly Employee[],
  year: number,
  month: number,
  options: {
    jornadaSettings?: JornadaSettings;
    minSundayWorkers?: number;
    customHolidays?: Holiday[];
    deletedNationalHolidays?: string[];
  } = {}
): DayShiftCoverageEvaluation[] {
  const settings = options.jornadaSettings || DEFAULT_JORNADA_SETTINGS;
  const effectiveMinSunday =
    typeof options.minSundayWorkers === 'number'
      ? options.minSundayWorkers
      : (settings.minSundayWorkers ?? DEFAULT_JORNADA_SETTINGS.minSundayWorkers);
  const includeApprentices = Boolean(settings.shiftCoverage?.includeApprentices);

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;
  const holidaySet = buildHolidaySet(
    year,
    options.customHolidays ?? [],
    options.deletedNationalHolidays ?? []
  );

  // Colaboradores ativos e visíveis no mês
  const activePool = employees.filter(
    e =>
      e.status === 'active' &&
      isEmployeeActiveInMonth(e, year, month) &&
      !isEmployeeHiddenInMonth(e, monthKey)
  );

  // Verifica se o mês já possui escala inicializada em ao menos 1 colaborador ativo
  const hasMonthSchedule = activePool.some(
    e => Array.isArray(e.shifts?.[monthKey]) && e.shifts[monthKey].length > 0
  );

  const evaluations: DayShiftCoverageEvaluation[] = [];

  for (let dayIdx = 0; dayIdx < daysInMonth; dayIdx++) {
    const dayNum = dayIdx + 1;
    const dateStr = `${monthKey}-${String(dayNum).padStart(2, '0')}`;
    const dow = new Date(year, month, dayNum).getDay() as 0 | 1 | 2 | 3 | 4 | 5 | 6;
    const isSunday = dow === 0;
    const isHoliday = holidaySet.has(dateStr);

    let abertura = 0;
    let intermediario = 0;
    let fechamento = 0;
    let totalWorking = 0;
    let sundayEligibleWorking = 0;
    let lfCount = 0;
    let activeOnDayCount = 0;

    for (const emp of activePool) {
      const s = resolveEffectiveShift(emp, dateStr, monthKey, dayIdx);
      if (s === 'N/A') continue;
      activeOnDayCount++;
      if (s === 'LF') {
        lfCount++;
        continue;
      }
      if (!isWorkingShift(s)) continue;

      totalWorking++;
      if (!emp.isYoungApprentice) {
        sundayEligibleWorking++;
      }

      if (emp.isYoungApprentice && !includeApprentices) {
        continue;
      }

      const hourStr =
        emp.dailyHours?.[monthKey]?.[dayIdx] ||
        resolveDefaultHourForAudit(emp, isHoliday, isSunday, settings);
      const group = getShiftClassification(hourStr, isSunday, settings);
      if (group === 'Abertura') abertura++;
      else if (group === 'Intermediário') intermediario++;
      else if (group === 'Fechamento') fechamento++;
    }

    const isStoreClosed =
      activeOnDayCount > 0 &&
      lfCount > 0 &&
      (totalWorking === 0 || lfCount >= Math.ceil(activeOnDayCount * 0.5));

    const target = !isStoreClosed && hasMonthSchedule
      ? resolveDayShiftCoverageTarget(dow, settings)
      : null;

    const shiftWarnings: ShiftDeficitWarning[] = [];
    if (target && activeOnDayCount > 0) {
      if (target.abertura > 0 && abertura < target.abertura) {
        shiftWarnings.push({
          shift: 'Abertura',
          actual: abertura,
          required: target.abertura,
          deficit: target.abertura - abertura,
        });
      }
      if (target.fechamento > 0 && fechamento < target.fechamento) {
        shiftWarnings.push({
          shift: 'Fechamento',
          actual: fechamento,
          required: target.fechamento,
          deficit: target.fechamento - fechamento,
        });
      }
      const reqInter = target.intermediario ?? 0;
      if (reqInter > 0 && intermediario < reqInter) {
        shiftWarnings.push({
          shift: 'Intermediário',
          actual: intermediario,
          required: reqInter,
          deficit: reqInter - intermediario,
        });
      }
    }

    let sundayUnderstaffedWarning: DayShiftCoverageEvaluation['sundayUnderstaffedWarning'] = null;
    if (
      isSunday &&
      !isStoreClosed &&
      activeOnDayCount > 0 &&
      effectiveMinSunday > 0 &&
      sundayEligibleWorking < effectiveMinSunday
    ) {
      sundayUnderstaffedWarning = {
        actual: sundayEligibleWorking,
        required: effectiveMinSunday,
        deficit: effectiveMinSunday - sundayEligibleWorking,
      };
    }

    evaluations.push({
      dayIdx,
      dayNum,
      dateStr,
      weekdayIndex: dow,
      weekdayLabel: WEEKDAY_SHORT_PT[dow],
      isSunday,
      isHoliday,
      isStoreClosed,
      counts: {
        Abertura: abertura,
        Intermediário: intermediario,
        Fechamento: fechamento,
        totalWorking,
        sundayEligibleWorking,
      },
      target,
      shiftWarnings,
      sundayUnderstaffedWarning,
      totalWarningsCount: shiftWarnings.length + (sundayUnderstaffedWarning ? 1 : 0),
    });
  }

  return evaluations;
}
