import { Employee, Holiday, ShiftType } from '../../../types';
import {
  FIVE_BY_TWO_EFFECTIVE_DATE,
  getEffectiveJornadaOnDate,
  isEmployeeActiveInMonth,
  maxConsecutiveSundaysOnDate,
  SUNDAY_ONE_BY_ONE_EFFECTIVE_DATE,
} from '../config/schedule-constants';
import { getMondayWeeksForMonth, getMondayWeekSlotsForMonth } from '../config/monday-weeks';
import { isEmployeePreferredDayOff, isEmployeePreferredDayOff2 } from '../clt/clt-rules';
import { isWorkingShift, resolveEffectiveShift } from '../shifts/shift-predicates';

/**
 * Inteligência de leitura/sugestão da escala (PR #2, itens A/B/C).
 *
 * Fonte única para três perguntas que antes cada tela respondia de um
 * jeito — ou não respondia:
 *
 * A) Em que ponto do ciclo 5x2 o colaborador está? A folga é a 1ª ou
 *    a 2ª da semana Seg–Dom? O contador x/5 NÃO reinicia na 1ª folga
 *    (pausa e continua no próximo dia trabalhado), mas reinicia no
 *    marco zero do 5x2 (14/12/2026) e a cada segunda-feira de semana
 *    5x2: ele conta os dias trabalhados da semana Seg–Dom vigente,
 *    sem herdar sequência do regime 6x1 nem de semana anterior — é
 *    o que garante 14/12 no máximo 1/5 e 15/12 no máximo 2/5, mesmo
 *    após folga. A sequência corrida legal (consecutiveStreak) segue
 *    separada, para o teto CLT de 6 dias. Quando os dias que restam
 *    na semana são exatamente os necessários para completar as folgas
 *    que faltam, o dia ainda escalado como trabalho é folga
 *    OBRIGATÓRIA (alerta piscando na célula, só sinalização).
 * B) Que correção concreta vale sugerir ao gestor? Folga a mais
 *    (ex.: Barbosa com 3 folgas onde o 5x2 pede 2 -> retirar uma),
 *    folga faltando, domingo quebrando o revezamento e dia abaixo
 *    do mínimo resolvível com uma folga removível. Sugestão nunca
 *    é aplicada sozinha: o gestor aprova/descarta.
 * C) O domingo respeita o revezamento 1x1 (trabalha um, folga o
 *    próximo), vigente junto com a nova jornada Seg–Dom/5x2?
 *
 * Status que contam como folga da jornada (marcadas 1ª/2ª):
 * apenas F (folga regular semanal). FF* (folga de feriado), DO (day off)
 * e LF (loja fechada) NÃO entram na contagem de folgas da jornada 5x2 —
 * apenas interrompem a sequência consecutiva de trabalho e pausam o
 * contador do ciclo. FE/AT/C/N/A são ausências legais: não recebem
 * marcador de folga, não contam como trabalho e zeram a sequência
 * consecutiva (regra anterior), mas também não completam as 2 folgas
 * do 5x2 por si sós na leitura do marcador — quem avalia conformidade
 * com afastamento continua sendo `evaluateEmployeeFiveByTwoWindow`.
 */

export { SUNDAY_ONE_BY_ONE_EFFECTIVE_DATE, maxConsecutiveSundaysOnDate };

export function isJornadaRestShift(
  shift: string | undefined | null,
  _lfCountsAsRest: boolean = false
): boolean {
  return shift === 'F';
}

export function isLegalAwayShift(shift: string | undefined | null): boolean {
  return shift === 'FE' || shift === 'AT' || shift === 'C' || shift === 'N/A';
}

export interface CycleDayInput {
  dateStr: string;
  shift: string;
  /** false = dia do mês vizinho sem escala gerada (não presumir nada). */
  hasData?: boolean;
  jornada?: '6x1' | '5x2';
}

export interface CycleDayMetric {
  dateStr: string;
  /** Dias consecutivos de trabalho (sequência legal; zera em qualquer descanso/ausência). */
  consecutiveStreak: number;
  /**
   * Contador do ciclo exibido como x/5 (5x2) ou x/6 (6x1). No 5x2
   * conta os dias trabalhados da semana Seg–Dom vigente: pausa na
   * 1ª folga e continua depois dela, reinicia no marco zero de
   * 14/12/2026 e a cada segunda-feira, sem herança do 6x1 nem da
   * semana anterior.
   */
  cycleCounter: number;
  cycleLimit: number;
  /** 1 = 1ª folga da semana, 2 = 2ª, 3+ = folga excedente; null se não é folga da jornada. */
  restOrdinal: number | null;
  restLabel: string | null;
  restsInWeek: number;
  requiredRests: number;
  /** Este dia, ainda como trabalho, precisa virar folga para fechar o 5x2 (ainda corrigível). */
  mandatoryRest: boolean;
  /** A semana já não fecha mais o 5x2 mesmo convertendo todos os dias restantes. */
  weekImpossible: boolean;
  missingRestsInWeek: number;
  sunday: SundayMetric | null;
}

export interface SundayMetric {
  /** '1x1' na nova jornada, '2x1' antes dela. */
  regime: '1x1' | '2x1';
  worked: boolean;
  /** null = domingo anterior sem dados (estado neutro, sem inventar quebra). */
  prevSundayWorked: boolean | null;
  /** O que este domingo deveria ser pelo revezamento; null se indeterminado. */
  expected: 'work' | 'rest' | null;
  /** Quebra o revezamento vigente (ex.: 2º domingo seguido trabalhado no 1x1). */
  breaksRotation: boolean;
  consecutiveSundaysWorked: number;
  badgeText: string;
  tooltip: string;
}

function mondayOf(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00`);
  const offset = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - offset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function requiredRestsFor(
  jornada: '6x1' | '5x2',
  fiveByTwoRestMode: 'strict' | 'flexible' = 'strict'
): number {
  if (jornada === '5x2') {
    return fiveByTwoRestMode === 'flexible' ? 1 : 2;
  }
  return 1;
}

/**
 * Folgas regulares exigidas na semana Seg–Dom:
 * se a semana não for completa (2+ dias de LF, fim de contrato N/A ou
 * afastamento legal — restando no máximo 5 dias ativos), não é necessário
 * dar folgas regulares na semana (ressalva apenas para >6 dias seguidos
 * acumulados entre semanas, auditado separadamente via consecutiveStreak).
 */
function effectiveRequiredRestsFor(
  jornada: '6x1' | '5x2',
  unavailableDays: number,
  closedDays: number,
  fiveByTwoRestMode: 'strict' | 'flexible' = 'strict'
): number {
  if (unavailableDays + closedDays >= 2) return 0;
  return requiredRestsFor(jornada, fiveByTwoRestMode);
}

/**
 * Calcula as métricas de ciclo/folga/domingo de uma linha do tempo
 * contínua de dias (idealmente começando num mês anterior completo,
 * para o carryover da virada ser exato). Dias sem dados
 * (`hasData: false`) são neutros: não contam trabalho nem folga e
 * não zeram contadores.
 */
export function computeCycleMetrics(
  days: readonly CycleDayInput[],
  options: {
    lfCountsAsRest?: boolean;
    initialConsecutiveStreak?: number;
    initialCycleCounter?: number;
    /** Domingo imediatamente anterior ao primeiro dia da linha, se conhecido. */
    prevSundayWorked?: boolean | null;
    configuredMaxConsecutiveSundays?: number;
  } = {}
): CycleDayMetric[] {
  const lfCountsAsRest = Boolean(options.lfCountsAsRest);

  // Pré-passe por semana Seg–Dom: folgas da jornada já escaladas e
  // dias de trabalho ainda convertíveis, para o alerta obrigatório.
  interface WeekInfo {
    rests: number;
    workDays: number;
    unavailableDays: number;
    closedDays: number;
    required: number;
    jornada: '6x1' | '5x2';
  }
  const weeks = new Map<string, WeekInfo>();
  for (const day of days) {
    const key = mondayOf(day.dateStr);
    // Preserva auditoria histórica de meses concluídos (< 14/12/2026) sem gerar falsos déficits retroativos
    const jornada: '6x1' | '5x2' = day.jornada ?? (day.dateStr >= FIVE_BY_TWO_EFFECTIVE_DATE ? '5x2' : '6x1');
    let info = weeks.get(key);
    if (!info) {
      info = { rests: 0, workDays: 0, unavailableDays: 0, closedDays: 0, required: requiredRestsFor(jornada), jornada };
      weeks.set(key, info);
    }
    if (day.hasData === false) continue;
    if (isJornadaRestShift(day.shift, lfCountsAsRest)) info.rests++;
    else if (day.shift === 'LF') info.closedDays++;
    else if (isLegalAwayShift(day.shift)) info.unavailableDays++;
    else if (isWorkingShift(day.shift)) info.workDays++;
  }
  for (const day of days) {
    const key = mondayOf(day.dateStr);
    const info = weeks.get(key)!;
    const dow = new Date(`${day.dateStr}T12:00:00`).getDay();
    if (dow === 0) {
      info.jornada = day.jornada ?? (day.dateStr >= FIVE_BY_TWO_EFFECTIVE_DATE ? '5x2' : '6x1');
    }
  }
  for (const info of weeks.values()) {
    info.required = effectiveRequiredRestsFor(info.jornada, info.unavailableDays, info.closedDays);
  }

  const metrics: CycleDayMetric[] = [];
  let consecutive = Math.max(0, options.initialConsecutiveStreak ?? 0);
  let cycle = Math.max(0, options.initialCycleCounter ?? consecutive);
  let currentWeekKey: string | null = null;
  let restsSeenInWeek = 0;
  let prevSundayWorked: boolean | null = options.prevSundayWorked ?? null;
  let consecutiveSundays = prevSundayWorked ? 1 : 0;

  for (let i = 0; i < days.length; i++) {
    const day = days[i];
    const weekKey = mondayOf(day.dateStr);
    const week = weeks.get(weekKey)!;
    const jornada: '6x1' | '5x2' = day.jornada ?? (day.dateStr >= FIVE_BY_TWO_EFFECTIVE_DATE ? '5x2' : '6x1');
    const cycleLimit = jornada === '5x2' ? 5 : 6;

    if (weekKey !== currentWeekKey) {
      if (week.jornada === '5x2') {
        cycle = 0;
      } else if (currentWeekKey !== null) {
        const prevWeek = weeks.get(currentWeekKey)!;
        if (prevWeek.jornada === '6x1' && prevWeek.rests >= 1) {
          cycle = 0;
        }
      }
      currentWeekKey = weekKey;
      restsSeenInWeek = 0;
    }

    // Marco zero do 5x2: mesmo se a linha do tempo começar no meio
    // da semana da transição ou com contador inicial herdado, em
    // 14/12/2026 o ciclo começa do zero (máximo 1/5 no dia).
    if (day.dateStr === FIVE_BY_TWO_EFFECTIVE_DATE) {
      cycle = 0;
    }

    const hasData = day.hasData !== false;
    const working = hasData && isWorkingShift(day.shift);
    const jornadaRest = hasData && isJornadaRestShift(day.shift, lfCountsAsRest);
    const legalAway = hasData && isLegalAwayShift(day.shift);
    const storeClosed = hasData && day.shift === 'LF' && !lfCountsAsRest;

    let restOrdinal: number | null = null;
    if (jornadaRest) {
      restsSeenInWeek++;
      restOrdinal = restsSeenInWeek;
    }

    if (working) {
      consecutive++;
      cycle++;
    } else if (hasData) {
      consecutive = 0;
      if (legalAway) {
        // Ausência legal zera a sequência e o ciclo (regra anterior:
        // AT/C não contam como trabalho nem como folga do 5x2).
        cycle = 0;
      }
      // Folga da jornada e LF apenas PAUSAM o contador do ciclo:
      // na 1ª folga ele não reinicia (pedido do Maycon); o reset
      // acontece no marco zero do 5x2 e a cada segunda-feira.
    }

    // Alerta de folga obrigatória / semana impossível (só 5x2).
    let mandatoryRest = false;
    let weekImpossible = false;
    const missingRestsInWeek = Math.max(0, week.required - week.rests);
    if (week.jornada === '5x2' && missingRestsInWeek > 0) {
      // Dias de trabalho convertíveis de hoje até domingo.
      let remainingConvertible = 0;
      for (let j = i; j < days.length && mondayOf(days[j].dateStr) === weekKey; j++) {
        if (days[j].hasData !== false && isWorkingShift(days[j].shift)) remainingConvertible++;
      }
      if (missingRestsInWeek > remainingConvertible) {
        weekImpossible = working;
      } else if (working && missingRestsInWeek === remainingConvertible) {
        mandatoryRest = true;
      }
    }

    // Domingo / revezamento.
    let sunday: SundayMetric | null = null;
    const dow = new Date(`${day.dateStr}T12:00:00`).getDay();
    if (dow === 0 && hasData && day.shift !== 'N/A') {
      // Marco zero do 1x1 (20/12/2026): o domingo anterior (13/12,
      // ainda 6x1) não conta — sequência e comparação zeram aqui.
      const isOneByOneMarcoZero = day.dateStr === SUNDAY_ONE_BY_ONE_EFFECTIVE_DATE;
      if (isOneByOneMarcoZero) {
        consecutiveSundays = 0;
        prevSundayWorked = null;
      }
      const regime: '1x1' | '2x1' =
        day.dateStr >= SUNDAY_ONE_BY_ONE_EFFECTIVE_DATE ? '1x1' : '2x1';
      const maxSundays = maxConsecutiveSundaysOnDate(
        day.dateStr,
        options.configuredMaxConsecutiveSundays ?? 2
      );
      if (working) consecutiveSundays++;
      else consecutiveSundays = 0;

      const expected: SundayMetric['expected'] =
        prevSundayWorked === null
          ? null
          : regime === '1x1'
            ? prevSundayWorked
              ? 'rest'
              : 'work'
            : consecutiveSundays > maxSundays
              ? 'rest'
              : null;
      const breaksRotation = working && consecutiveSundays > maxSundays;

      const prevLabel =
        prevSundayWorked === null
          ? 'domingo anterior sem dados'
          : prevSundayWorked
            ? 'trabalhou o domingo anterior'
            : 'folgou o domingo anterior';
      let badgeText: string;
      let tooltip: string;
      if (regime === '1x1') {
        if (breaksRotation) {
          badgeText = '1x1!';
          tooltip = `Quebra o revezamento 1x1: ${prevLabel} e está escalado de novo neste domingo — este deveria ser de folga.`;
        } else if (working && isOneByOneMarcoZero) {
          badgeText = '1x1';
          tooltip = 'Primeiro domingo do revezamento 1x1 (marco zero em 20/12/2026; 13/12 não conta). Domingo de trabalho: o próximo domingo deve ser folga.';
        } else if (working && prevSundayWorked === null) {
          badgeText = '1x1?';
          tooltip = 'Domingo de trabalho; sem dados do domingo anterior para conferir o revezamento 1x1. O próximo domingo deve ser folga.';
        } else if (working) {
          badgeText = '1x1';
          tooltip = `Domingo de trabalho no revezamento 1x1 (${prevLabel}); o próximo domingo deve ser folga.`;
        } else if (prevSundayWorked) {
          badgeText = '1x1✓';
          tooltip = `Folga de domingo cumprida no revezamento 1x1 (${prevLabel}).`;
        } else if (prevSundayWorked === false) {
          badgeText = '1x1○';
          tooltip = `Folga de domingo fora da alternância 1x1 (${prevLabel}) — disponível para troca/cobertura se a loja precisar.`;
        } else if (isOneByOneMarcoZero) {
          badgeText = '1x1○';
          tooltip = 'Primeiro domingo do revezamento 1x1 (marco zero em 20/12/2026; 13/12 não conta). Domingo de folga: o próximo domingo deve ser de trabalho.';
        } else {
          badgeText = '1x1?';
          tooltip = 'Domingo de folga; sem dados do domingo anterior para conferir o revezamento 1x1.';
        }
      } else {
        if (breaksRotation) {
          badgeText = `${consecutiveSundays}D`;
          tooltip = `${consecutiveSundays}º domingo seguido trabalhado: acima do limite de ${maxSundays} do regime 2x1.`;
        } else if (working) {
          badgeText = `${consecutiveSundays}D`;
          tooltip = `${consecutiveSundays}º domingo seguido trabalhado (limite ${maxSundays} no regime 2x1; ${prevLabel}).`;
        } else {
          badgeText = `${Math.max(1, (prevSundayWorked ? 1 : 0) + 1)}D✓`;
          tooltip = `Folga de domingo (${prevLabel}).`;
        }
      }

      sunday = {
        regime,
        worked: working,
        prevSundayWorked,
        expected,
        breaksRotation,
        consecutiveSundaysWorked: consecutiveSundays,
        badgeText,
        tooltip,
      };
      prevSundayWorked = working;
    } else if (dow === 0 && !hasData) {
      // Domingo do mês vizinho sem escala: alternância indeterminada.
      prevSundayWorked = null;
      consecutiveSundays = 0;
    }

    metrics.push({
      dateStr: day.dateStr,
      consecutiveStreak: consecutive,
      cycleCounter: cycle,
      cycleLimit,
      restOrdinal,
      restLabel:
        restOrdinal === null
          ? null
          : restOrdinal === 1
            ? '1ª folga'
            : restOrdinal === 2
              ? '2ª folga'
              : `${restOrdinal}ª folga (extra)`,
      restsInWeek: week.rests,
      requiredRests: week.required,
      mandatoryRest,
      weekImpossible,
      missingRestsInWeek,
      sunday,
    });
    void storeClosed;
  }

  return metrics;
}

/**
 * Linha do tempo de um colaborador cobrindo o mês anterior inteiro +
 * semanas Seg–Dom do mês exibido (com mês vizinho), para métricas de
 * ciclo/domingo exatas na virada. Retorna mapa dateStr -> métrica.
 */
export function getEmployeeCycleMetrics(
  emp: Employee,
  year: number,
  month: number,
  customHolidays: Holiday[] = [],
  lfCountsAsRest: boolean = false
): Map<string, CycleDayMetric> {
  const prev = new Date(year, month - 1, 1);
  const prevYear = prev.getFullYear();
  const prevMonth = prev.getMonth();
  const prevDays = new Date(prevYear, prevMonth + 1, 0).getDate();
  const prevKey = `${prevYear}-${String(prevMonth + 1).padStart(2, '0')}`;

  const inputs: CycleDayInput[] = [];
  const seen = new Set<string>();
  const push = (dateStr: string, monthKey: string, dayIdx: number, hasData: boolean) => {
    if (seen.has(dateStr)) return;
    seen.add(dateStr);
    inputs.push({
      dateStr,
      shift: hasData ? resolveEffectiveShift(emp, dateStr, monthKey, dayIdx) : '—',
      hasData,
      jornada: getEffectiveJornadaOnDate(emp, dateStr),
    });
  };

  for (let d = 0; d < prevDays; d++) {
    const dateStr = `${prevKey}-${String(d + 1).padStart(2, '0')}`;
    push(dateStr, prevKey, d, Boolean(emp.shifts?.[prevKey]));
  }
  for (const slot of getMondayWeekSlotsForMonth(year, month, customHolidays)) {
    push(slot.dateStr, slot.monthKey, slot.dayIdx, !slot.isAdjacentMonth || Boolean(emp.shifts?.[slot.monthKey]));
  }

  const metrics = computeCycleMetrics(inputs, { lfCountsAsRest });
  return new Map(metrics.map(m => [m.dateStr, m]));
}

// ─── Auditoria de folgas por semana Seg–Dom ───────────────────────────────────

export interface WeeklyRestViolation {
  /** Segunda-feira da semana (YYYY-MM-DD). */
  weekStartDate: string;
  /** Domingo que fecha a semana (YYYY-MM-DD). */
  weekEndDate: string;
  /** Rótulo '14/12–20/12' (datas reais, com mês vizinho nas pontas). */
  weekLabel: string;
  jornada: '6x1' | '5x2';
  /** Folgas da jornada exigidas na semana: 2 no 5x2, 1 no 6x1. */
  requiredRests: number;
  /** Folgas da jornada (F/FF/DO; LF só com lfCountsAsRest) escaladas. */
  restsInWeek: number;
  missingRests: number;
  /** Dia do mês exibido para ancorar o alerta (domingo, ou último dia da semana no mês). */
  dayIdx: number;
  /**
   * Dia de trabalho dentro do mês exibido que pode virar a folga que
   * falta (último dia trabalhado da semana no mês); null se a semana
   * não tem dia trabalhado corrigível neste mês.
   */
  fixDayIdx: number | null;
}

/**
 * Audita as folgas de cada semana Segunda–Domingo que toca o mês
 * exibido — a mesma semana dos badges da grade e do filtro 5x2.
 *
 * É esta auditoria (e não a contagem de dias corridos) que responde
 * "a semana fechou as folgas da jornada?": 2 folgas/semana no 5x2
 * (desde 14/12/2026) e 1 folga/semana no 6x1. Dias de meses vizinhos
 * nas pontas entram na conta quando há escala gerada para eles; sem
 * dados do vizinho a semana não é auditada (nada é presumido).
 *
 * LF não completa a folga semanal (salvo `lfCountsAsRest`); AT/C/FE/N/A
 * não contam como trabalho nem como folga da jornada — semana com 3+
 * dias de afastamento legal é tratada como semana de afastamento e
 * não gera alerta de folga faltando.
 */
export function auditEmployeeWeeklyRests(
  emp: Employee,
  year: number,
  month: number,
  options: {
    lfCountsAsRest?: boolean;
    customHolidays?: Holiday[];
    fiveByTwoRestMode?: 'strict' | 'flexible';
  } = {}
): WeeklyRestViolation[] {
  if (emp.isYoungApprentice) return [];
  const lfCountsAsRest = Boolean(options.lfCountsAsRest);
  const fiveByTwoRestMode = options.fiveByTwoRestMode ?? 'strict';
  const violations: WeeklyRestViolation[] = [];

  for (const week of getMondayWeeksForMonth(year, month, options.customHolidays ?? [])) {
    const inMonthDays = week.days.filter(d => !d.isAdjacentMonth);
    if (inMonthDays.length === 0) continue;

    // Jornada da semana = jornada do domingo que a fecha (mesma regra
    // de computeCycleMetrics: 07–13/12 fecha em 6x1, 14–20/12 em 5x2).
    const jornada = getEffectiveJornadaOnDate(emp, week.endDate);

    let rests = 0;
    let legalAway = 0;
    let closedDays = 0;
    let evaluable = true;
    const workDaysInMonth: number[] = [];

    for (const slot of week.days) {
      const hasData = !slot.isAdjacentMonth || Boolean(emp.shifts?.[slot.monthKey]);
      if (!hasData) {
        evaluable = false;
        break;
      }
      const shift = resolveEffectiveShift(emp, slot.dateStr, slot.monthKey, slot.dayIdx);
      if (isJornadaRestShift(shift, lfCountsAsRest)) rests++;
      else if (shift === 'LF') closedDays++;
      else if (isLegalAwayShift(shift)) legalAway++;
      else if (isWorkingShift(shift) && !slot.isAdjacentMonth) workDaysInMonth.push(slot.dayIdx);
    }
    if (!evaluable) continue;
    // Semana majoritariamente de afastamento legal ou semana incompleta
    // (<= 5 dias disponíveis por 2+ dias de LF/N/A/afastamento): não exige
    // folga semanal (ressalva de >6 dias seguidos segue na regra consecutive_work).
    if (legalAway >= 3) continue;
    const effectiveRequired = effectiveRequiredRestsFor(
      jornada,
      legalAway,
      closedDays,
      fiveByTwoRestMode
    );
    if (rests >= effectiveRequired) continue;

    const sundayInMonth = inMonthDays.find(d => d.isSunday);
    violations.push({
      weekStartDate: week.startDate,
      weekEndDate: week.endDate,
      weekLabel: week.label,
      jornada,
      requiredRests: effectiveRequired,
      restsInWeek: rests,
      missingRests: effectiveRequired - rests,
      dayIdx: (sundayInMonth ?? inMonthDays[inMonthDays.length - 1]).dayIdx,
      fixDayIdx: workDaysInMonth.length > 0 ? workDaysInMonth[workDaysInMonth.length - 1] : null,
    });
  }

  return violations;
}

// ─── Motor de sugestões ───────────────────────────────────────────────────────

export type SuggestionKind =
  | 'remove_extra_rest'
  | 'add_missing_rest'
  | 'fix_sunday_rotation'
  | 'cover_understaffed_day';

export interface ScheduleSuggestion {
  id: string;
  kind: SuggestionKind;
  empId: string;
  empName: string;
  dateStr: string;
  dayIdx: number;
  monthKey: string;
  fromShift: string;
  toShift: ShiftType;
  title: string;
  reason: string;
  /** Maior = mais importante. */
  priority: number;
  beforeLabel: string;
  afterLabel: string;
}

export interface SuggestionOptions {
  lfCountsAsRest?: boolean;
  customHolidays?: Holiday[];
  /** Mínimo de pessoas trabalhando por dia para não deixar a equipe pequena. */
  minWorkersPerDay?: number;
  /** Mínimo de domingos (padrão das configurações: 5; auditoria usa 6). */
  minSundayWorkers?: number;
}

function shiftLabel(shift: string): string {
  if (isWorkingShift(shift)) return 'Trabalho';
  if (shift === 'F') return 'Folga';
  if (shift.startsWith('FF')) return 'Folga feriado';
  if (shift === 'LF') return 'Loja fechada';
  if (shift === 'DO') return 'Day off';
  return shift;
}

function isCaixa(emp: Employee): boolean {
  return emp.primaryRole === 'Caixa' || emp.secondaryRole === 'Caixa' || emp.cargo === 'Caixa' || emp.role === 'Caixa';
}

/**
 * Gera sugestões concretas para o mês exibido. Nunca aplica nada:
 * cada sugestão é uma troca de um dia (folga <-> trabalho) que o
 * gestor aprova ou descarta. Nenhuma sugestão pode quebrar CLT
 * (sequência > 6, domingo acima do teto do regime), furar o piso
 * de cobertura do dia nem deixar a semana 5x2 abaixo de 2 folgas.
 */
export function buildScheduleSuggestions(
  employees: readonly Employee[],
  year: number,
  month: number,
  options: SuggestionOptions = {}
): ScheduleSuggestion[] {
  const lfCountsAsRest = Boolean(options.lfCountsAsRest);
  const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const active = employees.filter(
    e => e.status === 'active' && !e.isYoungApprentice && isEmployeeActiveInMonth(e, year, month)
  );
  if (active.length === 0) return [];

  const minWorkers = options.minWorkersPerDay ?? Math.max(1, Math.ceil(active.length * 0.7));
  const minSundayWorkers = options.minSundayWorkers ?? 5;

  const dateOf = (dayIdx: number) => `${monthKey}-${String(dayIdx + 1).padStart(2, '0')}`;
  const shiftOf = (emp: Employee, dayIdx: number) =>
    resolveEffectiveShift(emp, dateOf(dayIdx), monthKey, dayIdx);
  const workersOn = (dayIdx: number, override?: { empId: string; shift: string }) =>
    active.filter(e => {
      const s = override && e.id === override.empId ? override.shift : shiftOf(e, dayIdx);
      return isWorkingShift(s);
    }).length;
  const caixaWorkingOn = (dayIdx: number, override?: { empId: string; shift: string }) =>
    active.filter(e => {
      if (!isCaixa(e)) return false;
      const s = override && e.id === override.empId ? override.shift : shiftOf(e, dayIdx);
      return isWorkingShift(s);
    }).length;

  // Semanas Seg–Dom do mês (com vizinhos) para agrupar folgas.
  const slots = getMondayWeekSlotsForMonth(year, month, options.customHolidays ?? []);
  const weeks: (typeof slots)[] = [];
  for (let i = 0; i < slots.length; i += 7) weeks.push(slots.slice(i, i + 7));

  const suggestions: ScheduleSuggestion[] = [];
  const suggestedCell = new Set<string>();

  const pushSuggestion = (s: ScheduleSuggestion) => {
    const key = `${s.empId}_${s.dateStr}`;
    if (suggestedCell.has(key)) return;
    suggestedCell.add(key);
    suggestions.push(s);
  };

  for (const emp of active) {
    const metrics = getEmployeeCycleMetrics(emp, year, month, options.customHolidays ?? [], lfCountsAsRest);

    for (const week of weeks) {
      const sundaySlot = week[6];
      const weekJornada = getEffectiveJornadaOnDate(emp, sundaySlot.dateStr);
      if (weekJornada !== '5x2') continue;

      const inMonth = week.filter(s => !s.isAdjacentMonth);
      if (inMonth.length === 0) continue;
      // Semana só é avaliável se todos os dias têm dados (vizinhos inclusos).
      const weekShifts = week.map(slot => ({
        slot,
        hasData: !slot.isAdjacentMonth || Boolean(emp.shifts?.[slot.monthKey]),
        shift: resolveEffectiveShift(emp, slot.dateStr, slot.monthKey, slot.dayIdx),
      }));
      if (weekShifts.some(d => !d.hasData)) continue;
      if (weekShifts.some(d => isLegalAwayShift(d.shift))) continue;
      if (weekShifts.filter(d => d.shift === 'LF').length >= 2) continue;

      const rests = weekShifts.filter(d => isJornadaRestShift(d.shift, lfCountsAsRest));
      const workDays = weekShifts.filter(d => isWorkingShift(d.shift));

      // B1) Folga a mais: retirar uma (caso Barbosa, 3 folgas).
      if (rests.length > 2) {
        const candidates = rests
          .filter(d => !d.slot.isAdjacentMonth && d.shift === 'F')
          .map(d => {
            const dayIdx = d.slot.dayIdx;
            const workersAfter = workersOn(dayIdx, { empId: emp.id, shift: 'T' });
            // Domingo retirado da folga não pode quebrar o 1x1.
            const sundayMetric = metrics.get(d.slot.dateStr)?.sunday;
            const breaksSunday =
              d.slot.isSunday && sundayMetric?.prevSundayWorked === true &&
              d.slot.dateStr >= SUNDAY_ONE_BY_ONE_EFFECTIVE_DATE;
            // Dobradinha: folga vizinha de outra folga vale preservar.
            const idxInWeek = week.findIndex(s => s.dateStr === d.slot.dateStr);
            const neighborRest =
              (idxInWeek > 0 && isJornadaRestShift(weekShifts[idxInWeek - 1].shift, lfCountsAsRest)) ||
              (idxInWeek < 6 && isJornadaRestShift(weekShifts[idxInWeek + 1].shift, lfCountsAsRest));
            const isPreferred1 = isEmployeePreferredDayOff(emp, d.slot.dow, false);
            const isPreferred2 = isEmployeePreferredDayOff2(emp, d.slot.dow);
            // Dia com equipe menor ganha mais com a retirada da folga; protege Opção 1 e Opção 2.
            const score =
              (breaksSunday ? -1000 : 0) +
              (neighborRest ? -120 : 0) +
              (isPreferred1 ? -80 : isPreferred2 ? -55 : 0) +
              (d.slot.isSunday ? -40 : 0) -
              workersAfter * 10;
            return { d, score, workersAfter, neighborRest, breaksSunday };
          })
          .filter(c => !c.breaksSunday)
          .sort((a, b) => b.score - a.score);

        const best = candidates[0];
        if (best) {
          pushSuggestion({
            id: `extra-rest-${emp.id}-${best.d.slot.dateStr}`,
            kind: 'remove_extra_rest',
            empId: emp.id,
            empName: emp.name,
            dateStr: best.d.slot.dateStr,
            dayIdx: best.d.slot.dayIdx,
            monthKey,
            fromShift: best.d.shift,
            toShift: 'T',
            title: `Retirar a folga de ${best.d.slot.num}/${String(best.d.slot.month + 1).padStart(2, '0')} (${best.d.slot.weekday})`,
            reason:
              `${emp.name} tem ${rests.length} folgas na semana ${week[0].dateStr.slice(8)}/${week[0].dateStr.slice(5, 7)}–${week[6].dateStr.slice(8)}/${week[6].dateStr.slice(5, 7)} e o 5x2 pede 2. ` +
              `Retirar esta mantém as 2 folgas da jornada${best.neighborRest ? ', mesmo desfazendo uma dobradinha por falta de alternativa melhor' : ' e preserva a dobradinha'}, ` +
              `não quebra o revezamento de domingo e reforça um dia com ${best.workersAfter - 1} pessoa(s) trabalhando.`,
            priority: 80,
            beforeLabel: `${rests.length} folgas na semana`,
            afterLabel: '2 folgas na semana (5x2)',
          });
        }
        continue;
      }

      // B2) Folga faltando: sugerir o melhor dia para virar folga.
      if (rests.length < 2) {
        const missing = 2 - rests.length;
        const candidates = workDays
          .filter(d => !d.slot.isAdjacentMonth)
          .map(d => {
            const dayIdx = d.slot.dayIdx;
            const workersAfter = workersOn(dayIdx, { empId: emp.id, shift: 'F' });
            const floor = d.slot.isSunday ? minSundayWorkers : minWorkers;
            const caixaAfter = caixaWorkingOn(dayIdx, { empId: emp.id, shift: 'F' });
            const idxInWeek = week.findIndex(s => s.dateStr === d.slot.dateStr);
            const neighborRest =
              (idxInWeek > 0 && isJornadaRestShift(weekShifts[idxInWeek - 1].shift, lfCountsAsRest)) ||
              (idxInWeek < 6 && isJornadaRestShift(weekShifts[idxInWeek + 1].shift, lfCountsAsRest));
            const mandatory = metrics.get(d.slot.dateStr)?.mandatoryRest;
            const isPreferred1 = isEmployeePreferredDayOff(emp, d.slot.dow, false);
            const isPreferred2 = isEmployeePreferredDayOff2(emp, d.slot.dow);
            const score =
              (mandatory ? 500 : 0) +
              (isPreferred1 ? 95 : isPreferred2 ? 70 : 0) +
              (neighborRest ? 120 : 0) + // dobradinha
              workersAfter * 10;
            return { d, score, workersAfter, floor, caixaAfter, neighborRest, mandatory };
          })
          .filter(c => c.workersAfter >= c.floor && (!isCaixa(emp) || c.caixaAfter >= 1 || caixaWorkingOn(c.d.slot.dayIdx) === 0))
          .sort((a, b) => b.score - a.score);

        for (const cand of candidates.slice(0, missing)) {
          pushSuggestion({
            id: `missing-rest-${emp.id}-${cand.d.slot.dateStr}`,
            kind: 'add_missing_rest',
            empId: emp.id,
            empName: emp.name,
            dateStr: cand.d.slot.dateStr,
            dayIdx: cand.d.slot.dayIdx,
            monthKey,
            fromShift: cand.d.shift,
            toShift: 'F',
            title: `Dar folga em ${cand.d.slot.num}/${String(cand.d.slot.month + 1).padStart(2, '0')} (${cand.d.slot.weekday})`,
            reason:
              `${emp.name} tem só ${rests.length} folga(s) na semana e o 5x2 pede 2.` +
              `${cand.mandatory ? ' Este dia é folga obrigatória para ainda fechar a jornada.' : ''}` +
              `${cand.neighborRest ? ' Forma dobradinha com a folga vizinha.' : ''} ` +
              `A equipe do dia fica com ${cand.workersAfter} pessoa(s), acima do mínimo de ${cand.floor}.`,
            priority: cand.mandatory ? 100 : 90,
            beforeLabel: `${rests.length} folga(s) na semana`,
            afterLabel: `${rests.length + 1} folga(s) na semana`,
          });
        }
      }
    }

    // B3) Domingo quebrando o revezamento 1x1 (ou teto 2x1 antigo).
    for (let dayIdx = 0; dayIdx < daysInMonth; dayIdx++) {
      const dateStr = dateOf(dayIdx);
      if (new Date(`${dateStr}T12:00:00`).getDay() !== 0) continue;
      const metric = metrics.get(dateStr)?.sunday;
      if (!metric?.breaksRotation) continue;
      const workersAfter = workersOn(dayIdx, { empId: emp.id, shift: 'F' });
      if (workersAfter < minSundayWorkers) continue; // não furar cobertura do domingo
      if (isCaixa(emp) && caixaWorkingOn(dayIdx, { empId: emp.id, shift: 'F' }) < 1) continue;
      pushSuggestion({
        id: `sunday-${emp.id}-${dateStr}`,
        kind: 'fix_sunday_rotation',
        empId: emp.id,
        empName: emp.name,
        dateStr,
        dayIdx,
        monthKey,
        fromShift: shiftOf(emp, dayIdx),
        toShift: 'F',
        title: `Folga no domingo ${dayIdx + 1}/${String(month + 1).padStart(2, '0')}`,
        reason:
          `${metric.tooltip} Dar folga neste domingo restaura a alternância e a equipe do domingo fica com ${workersAfter} pessoa(s) (mínimo ${minSundayWorkers}).`,
        priority: 95,
        beforeLabel: 'Domingo trabalhado fora do revezamento',
        afterLabel: 'Domingo de folga no revezamento',
      });
    }
  }

  // B4) Dia abaixo do mínimo que uma folga removível resolve.
  for (let dayIdx = 0; dayIdx < daysInMonth; dayIdx++) {
    const dateStr = dateOf(dayIdx);
    const isSunday = new Date(`${dateStr}T12:00:00`).getDay() === 0;
    const floor = isSunday ? minSundayWorkers : minWorkers;
    const workers = workersOn(dayIdx);
    if (workers >= floor) continue;
    // Quem está de folga 'F' neste dia mas tem folga sobrando na semana?
    for (const emp of active) {
      if (shiftOf(emp, dayIdx) !== 'F') continue;
      const existing = suggestions.find(s => s.empId === emp.id && s.dateStr === dateStr);
      if (existing) {
        existing.kind = 'cover_understaffed_day';
        existing.priority = Math.max(existing.priority, 85);
        existing.reason += ` Também resolve o dia ${dayIdx + 1}, que está abaixo do mínimo (${workers}/${floor}).`;
        break;
      }
    }
  }

  return suggestions.sort((a, b) => b.priority - a.priority || a.dateStr.localeCompare(b.dateStr));
}

export { shiftLabel as suggestionShiftLabel };
