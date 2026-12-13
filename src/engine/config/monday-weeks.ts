import { Holiday } from '../../../types';
import { buildHolidaySet } from './schedule-constants';
import { FiveByTwoDaySlot } from './five-by-two-weeks';

/**
 * Semana de calendário Segunda -> Domingo (nova jornada).
 *
 * Fonte única para exibição/agrupamento semanal Seg–Dom: Análise
 * (Calendário Semanal / Equipe Completa) e Grade em Cubos 7D.
 *
 * A semana que contém o dia 1º é completada com os dias do mês
 * anterior e a última semana com os dias do mês seguinte — nunca
 * com células em branco. Esses dias vizinhos são marcados com
 * `isAdjacentMonth` para a interface exibi-los mais opacos, mas com
 * o status (folga/trabalho) visível, permitindo conferir as 2
 * folgas do 5x2 na virada do mês. Eles são apenas conferência
 * visual: totais/resumos do mês exibido NÃO devem contá-los.
 *
 * Isto é só apresentação/agrupamento. Regras CLT (domingo
 * trabalhado, revezamento dominical, limites) não mudam.
 */

export interface MondayWeek {
  index: number;
  /** '30/11–06/12' — datas reais, incluindo mês vizinho nas pontas. */
  label: string;
  /** '30/11–06/12' ou '07–13/12' quando a semana é de um mês só. */
  shortLabel: string;
  startDate: string; // YYYY-MM-DD (segunda-feira)
  endDate: string; // YYYY-MM-DD (domingo)
  hasPrevMonthDays: boolean;
  hasNextMonthDays: boolean;
  days: FiveByTwoDaySlot[]; // sempre 7, Segunda -> Domingo
}

const WEEKDAYS_PT = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB'] as const;
const MONTHS_SHORT_PT = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'] as const;

/** Índice do dia dentro da semana Seg–Dom: segunda=0 ... domingo=6. */
export function mondayWeekIndex(dow: number): number {
  return (dow + 6) % 7;
}

/** Quantos dias do mês anterior completam a 1ª semana Seg–Dom do mês. */
export function prevMonthDaysInFirstMondayWeek(year: number, month: number): number {
  return mondayWeekIndex(new Date(year, month, 1).getDay());
}

function addDaysNoon(base: Date, deltaDays: number): Date {
  const d = new Date(base.getTime());
  d.setDate(d.getDate() + deltaDays);
  d.setHours(12, 0, 0, 0);
  return d;
}

function formatISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDayMonth(num: number, month: number): string {
  return `${String(num).padStart(2, '0')}/${String(month + 1).padStart(2, '0')}`;
}

/**
 * Todas as semanas Seg–Dom que cobrem o mês (year, month 0-indexed),
 * completas com dias do mês vizinho nas pontas.
 *
 * Ex.: dezembro/2026 (dia 1º = terça): 1ª semana 30/11–06/12, com a
 * segunda 30/11 do mês anterior; última semana 28/12–03/01/2027.
 * Mês começando numa quinta: seg/ter/qua anteriores aparecem.
 * Mês começando numa segunda: nenhuma ponta anterior.
 * Mês começando num domingo: seg–sáb anteriores aparecem e o dia 1º
 * (domingo) fecha a semana.
 */
export function getMondayWeeksForMonth(
  year: number,
  month: number,
  customHolidays: Holiday[] = [],
  deletedNationalHolidays: string[] = []
): MondayWeek[] {
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const viewedMonthKey = `${year}-${String(month + 1).padStart(2, '0')}`;
  const firstMonday = addDaysNoon(
    new Date(year, month, 1, 12, 0, 0, 0),
    -prevMonthDaysInFirstMondayWeek(year, month)
  );
  const monthEnd = new Date(year, month, daysInMonth, 12, 0, 0, 0);

  const holidayCache = new Map<number, Set<string>>();
  const holidayNameMap = new Map<string, string>();
  customHolidays.forEach(h => {
    if (h.date && h.name) holidayNameMap.set(h.date, h.name);
  });
  const getHolSet = (y: number): Set<string> => {
    let set = holidayCache.get(y);
    if (!set) {
      set = buildHolidaySet(y, customHolidays, deletedNationalHolidays);
      holidayCache.set(y, set);
    }
    return set;
  };

  const weeks: MondayWeek[] = [];
  for (let weekStart = firstMonday, index = 0; weekStart <= monthEnd; weekStart = addDaysNoon(weekStart, 7), index++) {
    const days: FiveByTwoDaySlot[] = [];
    let hasPrevMonthDays = false;
    let hasNextMonthDays = false;

    for (let offset = 0; offset < 7; offset++) {
      const dt = addDaysNoon(weekStart, offset);
      const y = dt.getFullYear();
      const m = dt.getMonth();
      const num = dt.getDate();
      const dow = dt.getDay();
      const monthKey = `${y}-${String(m + 1).padStart(2, '0')}`;
      const dateStr = formatISODate(dt);
      const isPrev = monthKey < viewedMonthKey;
      const isNext = monthKey > viewedMonthKey;
      if (isPrev) hasPrevMonthDays = true;
      if (isNext) hasNextMonthDays = true;

      days.push({
        dateStr,
        year: y,
        month: m,
        monthKey,
        num,
        dayIdx: num - 1,
        dow,
        weekday: WEEKDAYS_PT[dow],
        shortMonthLabel: MONTHS_SHORT_PT[m],
        isSunday: dow === 0,
        isHoliday: getHolSet(y).has(dateStr),
        holidayName: holidayNameMap.get(dateStr),
        isFromPrevMonth: isPrev,
        isFromNextMonth: isNext,
        isAdjacentMonth: isPrev || isNext,
      });
    }

    const first = days[0];
    const last = days[6];
    const label = `${formatDayMonth(first.num, first.month)}–${formatDayMonth(last.num, last.month)}`;
    const shortLabel = first.month === last.month
      ? `${String(first.num).padStart(2, '0')}–${formatDayMonth(last.num, last.month)}`
      : label;

    weeks.push({
      index,
      label,
      shortLabel,
      startDate: first.dateStr,
      endDate: last.dateStr,
      hasPrevMonthDays,
      hasNextMonthDays,
      days,
    });
  }

  return weeks;
}

/** Dias das semanas Seg–Dom do mês, achatados (múltiplo de 7). */
export function getMondayWeekSlotsForMonth(
  year: number,
  month: number,
  customHolidays: Holiday[] = [],
  deletedNationalHolidays: string[] = []
): FiveByTwoDaySlot[] {
  return getMondayWeeksForMonth(year, month, customHolidays, deletedNationalHolidays)
    .flatMap(w => w.days);
}

/**
 * Índice inicial (na lista achatada) da semana Seg–Dom que contém o
 * dia `dayNum` do mês — usado para posicionar os Cubos 7D na semana
 * corrente (segunda a domingo), e não numa janela móvel.
 */
export function mondayWeekStartIdxForDay(year: number, month: number, dayNum: number): number {
  const prevAdjacent = prevMonthDaysInFirstMondayWeek(year, month);
  const dow = new Date(year, month, dayNum).getDay();
  return prevAdjacent + (dayNum - 1) - mondayWeekIndex(dow);
}

/**
 * Quantidade de dias no início do mês `(year, month)` que pertencem à semana
 * Segunda–Domingo compartilhada com o final do mês anterior (0 quando o dia 1º
 * cai numa Segunda-feira; 1..6 nos demais casos, ex.: Sex 01/01 a Dom 03/01 = 3).
 */
export function getLeadingCrossoverWeekDaysCount(year: number, month: number): number {
  const firstDow = new Date(year, month, 1).getDay();
  if (firstDow === 1) return 0;
  return firstDow === 0 ? 1 : 8 - firstDow;
}
