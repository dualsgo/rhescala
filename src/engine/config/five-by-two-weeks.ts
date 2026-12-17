import { Employee, Holiday } from '../../../types';
import { FIVE_BY_TWO_EFFECTIVE_DATE, buildHolidaySet } from './schedule-constants';
import { resolveEffectiveShift, isWorkingShift } from '../shifts/shift-predicates';

export interface FiveByTwoDaySlot {
  dateStr: string;       // YYYY-MM-DD
  year: number;
  month: number;         // 0-11
  monthKey: string;      // YYYY-MM
  num: number;           // 1-31 (dia no seu próprio mês)
  dayIdx: number;        // 0-30 (índice em emp.shifts[monthKey])
  dow: number;           // 0-6
  weekday: string;       // 'DOM' | 'SEG' | ...
  shortMonthLabel: string; // 'JAN', 'FEV', ..., 'DEZ'
  isSunday: boolean;
  isHoliday: boolean;
  holidayName?: string;
  isFromPrevMonth: boolean;
  isFromNextMonth: boolean;
  isAdjacentMonth: boolean;
}

export interface FiveByTwoWeekWindow {
  cycleIndex: number;    // 0 = 14/12..20/12, 1 = 21/12..27/12, 2 = 28/12..03/01, ...
  label: string;         // ex: '14/12–20/12' ou '28/12–03/01'
  shortLabel: string;    // ex: '14–20/12' ou '28/12–03/01'
  startDate: string;     // YYYY-MM-DD
  endDate: string;       // YYYY-MM-DD
  hasPrevMonthDays: boolean;
  hasNextMonthDays: boolean;
  days: FiveByTwoDaySlot[];
}

export type FiveByTwoComplianceStatus = 'ok' | 'deficit' | 'surplus' | 'away' | 'apprentice';

export interface EmployeeFiveByTwoEvaluation {
  status: FiveByTwoComplianceStatus;
  restCount: number;     // Folgas válidas no período de 7 dias (meta = 2)
  workCount: number;     // Dias trabalhados ('T' / funções / 'C')
  lfCount: number;       // Dias de Loja Fechada ('LF')
  legalAwayCount: number; // Dias de FE / AT / N/A
  badgeText: string;     // ex: '2/2 OK', '1/2 Falta', '3/2 (+1)'
  tooltip: string;
}

const WEEKDAYS_PT = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB'] as const;
const MONTHS_SHORT_PT = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'] as const;

function parseISOToNoon(isoDate: string): Date {
  const parts = isoDate.split('-');
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10) - 1;
  const d = parseInt(parts[2], 10);
  return new Date(y, m, d, 12, 0, 0, 0);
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

function diffDaysNoon(a: Date, b: Date): number {
  return Math.round((a.getTime() - b.getTime()) / 86400000);
}

/**
 * Gera todas as janelas contínuas de 7 dias do regime 5x2 (ancoradas em 14/12/2026, Segunda a Domingo)
 * que possuem pelo menos 1 dia dentro do mês `(year, month)`.
 *
 * Quando uma semana de 7 dias fica dividida entre meses (ex.: 28/12 a 03/01 ao visualizar Janeiro/2027),
 * todos os 7 dias são retornados completos, marcando `isFromPrevMonth` / `isFromNextMonth`.
 */
export function getFiveByTwoWeeksForMonth(
  year: number,
  month: number,
  customHolidays: Holiday[] = [],
  deletedNationalHolidays: string[] = [],
  anchorDateISO: string = FIVE_BY_TWO_EFFECTIVE_DATE
): FiveByTwoWeekWindow[] {
  const anchor = parseISOToNoon(anchorDateISO);
  const monthStart = new Date(year, month, 1, 12, 0, 0, 0);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthEnd = new Date(year, month, daysInMonth, 12, 0, 0, 0);
  const viewedMonthKey = `${year}-${String(month + 1).padStart(2, '0')}`;

  // Cache de feriados por ano (cobre viradas de Dez -> Jan)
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

  // Encontra o primeiro ciclo cujo término (anchor + 7k + 6) alcança monthStart
  const daysFromAnchorToMonthStart = diffDaysNoon(monthStart, anchor);
  const firstCycle = Math.floor(daysFromAnchorToMonthStart / 7);

  const windows: FiveByTwoWeekWindow[] = [];
  for (let cycle = firstCycle; ; cycle++) {
    const winStart = addDaysNoon(anchor, cycle * 7);
    if (diffDaysNoon(winStart, monthEnd) > 0) break;

    const winEnd = addDaysNoon(winStart, 6);
    if (diffDaysNoon(winEnd, monthStart) < 0) continue;

    const days: FiveByTwoDaySlot[] = [];
    let hasPrevMonthDays = false;
    let hasNextMonthDays = false;

    for (let offset = 0; offset < 7; offset++) {
      const dt = addDaysNoon(winStart, offset);
      const y = dt.getFullYear();
      const m = dt.getMonth();
      const num = dt.getDate();
      const dow = dt.getDay();
      const mKey = `${y}-${String(m + 1).padStart(2, '0')}`;
      const dStr = formatISODate(dt);
      const holSet = getHolSet(y);
      const isHol = holSet.has(dStr);

      const isPrev = mKey < viewedMonthKey;
      const isNext = mKey > viewedMonthKey;
      if (isPrev) hasPrevMonthDays = true;
      if (isNext) hasNextMonthDays = true;

      days.push({
        dateStr: dStr,
        year: y,
        month: m,
        monthKey: mKey,
        num,
        dayIdx: num - 1,
        dow,
        weekday: WEEKDAYS_PT[dow],
        shortMonthLabel: MONTHS_SHORT_PT[m],
        isSunday: dow === 0,
        isHoliday: isHol,
        holidayName: holidayNameMap.get(dStr),
        isFromPrevMonth: isPrev,
        isFromNextMonth: isNext,
        isAdjacentMonth: isPrev || isNext,
      });
    }

    const first = days[0];
    const last = days[6];
    const d1 = String(first.num).padStart(2, '0');
    const m1 = String(first.month + 1).padStart(2, '0');
    const d2 = String(last.num).padStart(2, '0');
    const m2 = String(last.month + 1).padStart(2, '0');

    const label = `${d1}/${m1}–${d2}/${m2}`;
    const shortLabel = first.month === last.month ? `${d1}–${d2}/${m1}` : label;

    windows.push({
      cycleIndex: cycle,
      label,
      shortLabel,
      startDate: first.dateStr,
      endDate: last.dateStr,
      hasPrevMonthDays,
      hasNextMonthDays,
      days,
    });
  }

  return windows;
}

/**
 * Avalia se um colaborador cumpre as 2 folgas previstas nos 7 dias de uma janela 5x2.
 */
export function evaluateEmployeeFiveByTwoWindow(
  emp: Employee,
  windowDays: FiveByTwoDaySlot[],
  lfCountsAsRest: boolean = false
): EmployeeFiveByTwoEvaluation {
  if (emp.isYoungApprentice) {
    let r = 0;
    let w = 0;
    for (const wd of windowDays) {
      const s = resolveEffectiveShift(emp, wd.dateStr, wd.monthKey, wd.dayIdx);
      // Curso (C) é ausência (o aprendiz está no curso), não dia trabalhado.
      if (isWorkingShift(s)) w++;
      else r++;
    }
    return {
      status: 'apprentice',
      restCount: r,
      workCount: w,
      lfCount: 0,
      legalAwayCount: 0,
      badgeText: 'Aprendiz',
      tooltip: 'Jovem Aprendiz possui regra própria (folgas fixas em fins de semana e feriados).',
    };
  }

  let restCount = 0;
  let workCount = 0;
  let lfCount = 0;
  let nonCountingOffCount = 0;
  let legalAwayCount = 0;

  for (const wd of windowDays) {
    const s = resolveEffectiveShift(emp, wd.dateStr, wd.monthKey, wd.dayIdx);
    if (s === 'LF') {
      lfCount++;
      // Loja Fechada (LF) nunca entra na contagem de folgas 5x2.
    } else if (s === 'DO' || (typeof s === 'string' && s.startsWith('FF'))) {
      nonCountingOffCount++;
      // Folga de feriado (FF) e Day Off (DO) não entram na contagem de folgas 5x2.
    } else if (s === 'FE' || s === 'AT' || s === 'N/A') {
      legalAwayCount++;
      restCount++;
    } else if (s === 'F') {
      restCount++;
    } else if (isWorkingShift(s)) {
      workCount++;
    }
  }

  const extraNonCounting = lfCount + nonCountingOffCount;

  if (legalAwayCount >= 3) {
    return {
      status: 'away',
      restCount,
      workCount,
      lfCount,
      legalAwayCount,
      badgeText: 'Afastado',
      tooltip: `Colaborador possui ${legalAwayCount} dia(s) de férias/atestado/fora de contrato nesta janela de 7 dias.`,
    };
  }

  // Semana incompleta (<= 5 dias disponíveis devido a 2+ dias de LF ou fim de contrato/afastamento):
  // não exige folgas regulares na semana (mantendo apenas o teto de 6 dias seguidos entre semanas).
  if (legalAwayCount + lfCount >= 2) {
    return {
      status: 'ok',
      restCount,
      workCount,
      lfCount,
      legalAwayCount,
      badgeText: 'OK (Parcial)',
      tooltip: `Semana incompleta (${workCount} dia(s) trabalhado(s) e ${legalAwayCount + lfCount} dia(s) de loja fechada/fora de contrato): não exige folga semanal adicional.`,
    };
  }

  if (restCount === 2) {
    return {
      status: 'ok',
      restCount,
      workCount,
      lfCount,
      legalAwayCount,
      badgeText: '2/2 OK',
      tooltip: `Dentro do previsto 5x2: 2 folgas regulares e ${workCount} dia(s) trabalhado(s) nos 7 dias${extraNonCounting > 0 ? ` (+ ${extraNonCounting} FF/DO/LF que não conta na regra 5x2)` : ''}.`,
    };
  }

  if (restCount < 2) {
    const missing = 2 - restCount;
    return {
      status: 'deficit',
      restCount,
      workCount,
      lfCount,
      legalAwayCount,
      badgeText: `${restCount}/2 Falta`,
      tooltip: `Fora do previsto 5x2: apenas ${restCount} folga(s) regular(es) nos 7 dias (falta${missing > 1 ? 'm' : ''} ${missing} folga${missing > 1 ? 's' : ''})${extraNonCounting > 0 ? ` — lembrete: FF, DO e LF não entram na contagem 5x2` : ''}.`,
    };
  }

  const extra = restCount - 2;
  return {
    status: 'surplus',
    restCount,
    workCount,
    lfCount,
    legalAwayCount,
    badgeText: `${restCount}/2 (+${extra})`,
    tooltip: `Acima do previsto 5x2: ${restCount} folgas nos 7 dias (${extra} folga${extra > 1 ? 's' : ''} acima das 2 obrigatórias).`,
  };
}
