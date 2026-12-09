import { Holiday } from '../../../types';
import { FIVE_BY_TWO_EFFECTIVE_DATE, buildHolidaySet } from './schedule-constants';
import { getFiveByTwoWeeksForMonth, FiveByTwoDaySlot, FiveByTwoWeekWindow } from './five-by-two-weeks';
import { getMondayWeeksForMonth } from './monday-weeks';

export type TeamPublishPeriodMode = 'full_month' | 'first_half' | 'second_half' | 'custom';

export type IndividualPublishPeriodMode =
  | TeamPublishPeriodMode
  | 'five_by_two_week'
  | 'five_by_two_month';

export interface PublishPeriodSelection {
  mode: IndividualPublishPeriodMode;
  customStartDay?: number; // 1..31
  customEndDay?: number;   // 1..31
  weekCycleIndex?: number; // índice da semana 5x2 (ou da semana Seg–Dom fora do 5x2)
}

export interface ResolvedMonthRange {
  startDay: number;       // 1-based inclusive
  endDay: number;         // 1-based inclusive
  startDateStr: string;   // YYYY-MM-DD
  endDateStr: string;     // YYYY-MM-DD
  periodTitle: string;    // ex: '1ª Quinzena (01 a 15)'
  fileSlug: string;       // ex: '1a-quinzena-01-a-15'
  isPartialMonth: boolean;
  regimeHeaderTitle: string; // título dinâmico 6x1 / 5x2 para o PDF oficial
}

const WEEKDAYS_PT = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB'] as const;
const MONTHS_SHORT_PT = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'] as const;

/**
 * Resolve o intervalo de dias dentro de um mês `(year, month)` para divulgação em Grade PDF ou Calendário Individual.
 */
export function resolveTeamPublishRange(
  year: number,
  month: number,
  selection?: Partial<PublishPeriodSelection>
): ResolvedMonthRange {
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const mode: TeamPublishPeriodMode =
    selection?.mode === 'first_half' ||
    selection?.mode === 'second_half' ||
    selection?.mode === 'custom'
      ? selection.mode
      : 'full_month';

  let startDay = 1;
  let endDay = daysInMonth;
  let periodTitle = `Mês Completo (01 a ${String(daysInMonth).padStart(2, '0')})`;
  let fileSlug = 'mes-completo';

  if (mode === 'first_half') {
    startDay = 1;
    endDay = Math.min(15, daysInMonth);
    periodTitle = `1ª Quinzena (01 a ${String(endDay).padStart(2, '0')})`;
    fileSlug = `1a-quinzena-01-a-${String(endDay).padStart(2, '0')}`;
  } else if (mode === 'second_half') {
    startDay = Math.min(16, daysInMonth);
    endDay = daysInMonth;
    periodTitle = `2ª Quinzena (${String(startDay).padStart(2, '0')} a ${String(endDay).padStart(2, '0')})`;
    fileSlug = `2a-quinzena-${String(startDay).padStart(2, '0')}-a-${String(endDay).padStart(2, '0')}`;
  } else if (mode === 'custom') {
    const rawStart = Math.max(1, Math.min(daysInMonth, selection?.customStartDay || 1));
    const rawEnd = Math.max(1, Math.min(daysInMonth, selection?.customEndDay || daysInMonth));
    startDay = Math.min(rawStart, rawEnd);
    endDay = Math.max(rawStart, rawEnd);
    periodTitle = `Período (${String(startDay).padStart(2, '0')} a ${String(endDay).padStart(2, '0')})`;
    fileSlug = `periodo-${String(startDay).padStart(2, '0')}-a-${String(endDay).padStart(2, '0')}`;
  }

  const mStr = String(month + 1).padStart(2, '0');
  const startDateStr = `${year}-${mStr}-${String(startDay).padStart(2, '0')}`;
  const endDateStr = `${year}-${mStr}-${String(endDay).padStart(2, '0')}`;
  const isPartialMonth = startDay > 1 || endDay < daysInMonth;

  let regimeHeaderTitle = 'ESCALA DE REVEZAMENTO 6 POR 1';
  if (startDateStr >= FIVE_BY_TWO_EFFECTIVE_DATE) {
    regimeHeaderTitle = 'ESCALA DE REVEZAMENTO 5 POR 2';
  } else if (endDateStr >= FIVE_BY_TWO_EFFECTIVE_DATE) {
    regimeHeaderTitle = 'ESCALA DE REVEZAMENTO (6x1 ATÉ 13/12 • 5x2 A PARTIR DE 14/12)';
  }

  return {
    startDay,
    endDay,
    startDateStr,
    endDateStr,
    periodTitle,
    fileSlug,
    isPartialMonth,
    regimeHeaderTitle,
  };
}

/**
 * Fora dos ciclos 5x2, semanas de calendário Segunda -> Domingo,
 * completas com dias do mês vizinho nas pontas (esmaecidos na UI,
 * folgas visíveis para conferir a jornada na virada do mês).
 */
export function getFallbackCalendarWeeksForMonth(
  year: number,
  month: number,
  customHolidays: Holiday[] = []
): FiveByTwoWeekWindow[] {
  return getMondayWeeksForMonth(year, month, customHolidays).map(week => ({
    cycleIndex: week.index,
    label: week.label,
    shortLabel: week.shortLabel,
    startDate: week.startDate,
    endDate: week.endDate,
    hasPrevMonthDays: week.hasPrevMonthDays,
    hasNextMonthDays: week.hasNextMonthDays,
    days: week.days,
  }));
}

/**
 * Retorna as semanas disponíveis para o PNG individual:
 * - Se o mês tiver semanas 5x2 vigentes (de 14/12/2026, Segunda a Domingo), retorna-as.
 * - Caso contrário, retorna as semanas de calendário Seg–Dom do mês.
 */
export function getIndividualPublishWeeks(
  year: number,
  month: number,
  customHolidays: Holiday[] = []
): { isFiveByTwo: boolean; weeks: FiveByTwoWeekWindow[] } {
  const fiveByTwo = getFiveByTwoWeeksForMonth(year, month, customHolidays);
  if (fiveByTwo.length > 0) {
    return { isFiveByTwo: true, weeks: fiveByTwo };
  }
  return {
    isFiveByTwo: false,
    weeks: getFallbackCalendarWeeksForMonth(year, month, customHolidays),
  };
}
