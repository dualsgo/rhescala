import { Employee, JornadaSettings, ProtectedDayDetail } from '../../../types';
import { DEFAULT_JORNADA_SETTINGS, normalizeProtectedDaysDetails, isEmployeeHiddenInMonth, maxConsecutiveSundaysOnDate, SUNDAY_ONE_BY_ONE_EFFECTIVE_DATE } from '../config/schedule-constants';
import { isWorkingShift, isBirthday, isEmployeePreferredDayOff } from './clt-rules';
import { isEmployeeOnAtestado } from '../../utils/atestado';
import { getShiftClassification } from '../shifts/shift-predicates';
import { isSeasonalEmployee } from './experience';

/**
 * Returns true if `emp` is UNAVAILABLE to work (or rest via rotation) on the
 * given Sunday date. All hard exceptions are listed here:
 *   1. Vacation (vacationStart..vacationEnd covers the date)
 *   2. Preferred day off is "Domingo"
 *   3. Hired after this date (hiredAt > dateStr)
 *   4. Fired/left before this date (firedAt < dateStr)
 *   5. Shift already marked FE in saved data (manual vacation mark)
 *
 * Employees failing this check will be treated as absent on Sundays and are
 * NOT counted toward MIN_SUNDAY_WORKERS.
 */
export function isSundayUnavailable(
  emp: Employee,
  dateStr: string,           // 'YYYY-MM-DD'
  monthKey: string,          // 'YYYY-MM'
  dayIdx: number,            // 0-based day index
  estoqueFixedSunday: boolean = true
): boolean {
  // 1. Vacation
  if (emp.vacationStart && emp.vacationEnd) {
    if (dateStr >= emp.vacationStart && dateStr <= emp.vacationEnd) return true;
  }
  // 1c. Atestado
  if (isEmployeeOnAtestado(emp, dateStr)) return true;
  // 1b. Birthday
  if (isBirthday(emp, dateStr)) return true;
  // 2. Preferred day off is Sunday or Estoque (quando regra fixa estiver ativada)
  const isEstoque = emp.cargo === 'Estoque' || (emp.cargo as string) === 'Estoquista' || emp.role === 'Estoque';
  if (isEmployeePreferredDayOff(emp, 0, estoqueFixedSunday) || (estoqueFixedSunday && isEstoque)) return true;
  // 3. Not yet hired
  if (emp.hiredAt && dateStr < emp.hiredAt) return true;
  // 4. Already fired
  if (emp.firedAt && dateStr > emp.firedAt) return true;
  // 5. Existing shift already FF (folga feriado), C (curso) or AT (atestado)
  const existing = (emp.shifts[monthKey] ?? [])[dayIdx] as string | undefined;
  if (existing?.startsWith('FF') || existing === 'C' || existing === 'AT') return true;
  return false;
}

/**
 * Scans the last 2 Sundays of the previous month to compute each employee's
 * "consecutive Sundays worked" count coming into the target month.
 */
export function getPrevMonthConsecutive(
  activeRegular: Employee[],
  year: number,
  month: number   // 0-indexed target month
): Map<string, number> {
  const result = new Map<string, number>();
  for (const emp of activeRegular) result.set(emp.id, 0);

  let prevMonth = month - 1;
  let prevYear = year;
  if (prevMonth < 0) { prevMonth = 11; prevYear -= 1; }
  if (prevYear < 2020) return result;

  const prevMonthKey = `${prevYear}-${String(prevMonth + 1).padStart(2, '0')}`;
  const daysInPrevMonth = new Date(prevYear, prevMonth + 1, 0).getDate();

  // Collect the last 2 Sundays of the previous month (most-recent first)
  const prevSundays: number[] = [];
  for (let d = daysInPrevMonth - 1; d >= 0 && prevSundays.length < 2; d--) {
    if (new Date(prevYear, prevMonth, d + 1).getDay() === 0) prevSundays.push(d);
  }

  if (prevSundays.length === 0) return result;

  for (const emp of activeRegular) {
    const prevShifts = emp.shifts[prevMonthKey];
    if (!prevShifts) { result.set(emp.id, 0); continue; }

    const workedLast = isWorkingShift(prevShifts[prevSundays[0]]) || prevShifts[prevSundays[0]] === 'FF';
    const workedSecond = prevSundays.length > 1 &&
      (isWorkingShift(prevShifts[prevSundays[1]]) || prevShifts[prevSundays[1]] === 'FF');

    if (workedLast && workedSecond) {
      result.set(emp.id, 2);
    } else if (workedLast) {
      result.set(emp.id, 1);
    } else {
      result.set(emp.id, 0);
    }
  }

  return result;
}

/**
 * Core Sunday rotation algorithm — RECOMPUTED FRESH EACH MONTH.
 */
export function buildSundayAssignments(
  activeRegular: Employee[],
  year: number,
  month: number,
  sundaysInMonth: number[],
  initialConsecutive?: Map<string, number>,
  settings: JornadaSettings = DEFAULT_JORNADA_SETTINGS,
  protectedDays?: Record<number, number | ProtectedDayDetail> | number[],
  targetEmpId?: string,
  estoqueFixedSunday: boolean = true,
  peakDaysForSeasonalPriority?: number[],
  lockedSundayStatusByEmp?: Map<string, Map<number, 'work' | 'rest'>>
): { assignments: Map<string, Set<number>>, nextConsecutive: Map<string, number> } {
  const assignments = new Map<string, Set<number>>();
  const consecutive = new Map<string, number>();
  // Revezamento justo: total de domingos trabalhados (mês anterior +
  // corrente). Quem já trabalhou mais domingos vai para o fim da fila,
  // sem furar cobertura mínima, caixa/vendas, pico ou limite de
  // domingos seguidos. FF no domingo conta como trabalhado, igual ao
  // carryover de consecutivos (getPrevMonthConsecutive).
  const sundayWorkedCount = new Map<string, number>();
  {
    let prevMonth = month - 1;
    let prevYear = year;
    if (prevMonth < 0) { prevMonth = 11; prevYear -= 1; }
    const prevKey = `${prevYear}-${String(prevMonth + 1).padStart(2, '0')}`;
    const daysPrev = new Date(prevYear, prevMonth + 1, 0).getDate();
    for (const emp of activeRegular) {
      const prevShifts = emp.shifts?.[prevKey];
      let count = 0;
      if (prevShifts) {
        for (let d = 0; d < daysPrev; d++) {
          if (new Date(prevYear, prevMonth, d + 1).getDay() !== 0) continue;
          const s = prevShifts[d];
          if (isWorkingShift(s) || (typeof s === 'string' && s.startsWith('FF'))) count++;
        }
      }
      sundayWorkedCount.set(emp.id, count);
    }
  }

  for (const emp of activeRegular) {
    assignments.set(emp.id, new Set());
    consecutive.set(emp.id, initialConsecutive?.get(emp.id) ?? 0);
  }

  if (sundaysInMonth.length === 0 || activeRegular.length === 0) {
    return { assignments, nextConsecutive: consecutive };
  }

  const protectedDetails = normalizeProtectedDaysDetails(protectedDays);
  const rotationOffset = month % Math.max(activeRegular.length, 1);
  const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;
  const rotIdx = (emp: Employee) => (activeRegular.indexOf(emp) - rotationOffset + activeRegular.length) % activeRegular.length;

  let sundayOrdinal = 0;
  for (const sundayDayIdx of sundaysInMonth) {
    sundayOrdinal++;
    const dayNum = sundayDayIdx + 1;
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    const isProtectedSunday = protectedDetails[dayNum] !== undefined;
    const maxFolgas = isProtectedSunday ? protectedDetails[dayNum].maxFolgas : undefined;
    const mandatoryIds = isProtectedSunday ? protectedDetails[dayNum].mandatoryEmployeeIds : undefined;

    // Build the eligible pool for rotation
    const available = activeRegular.filter(
      emp => !isSundayUnavailable(emp, dateStr, monthKey, sundayDayIdx, estoqueFixedSunday)
    );

    const resting = new Set<string>();
    const working = new Set<string>();

    // Respeita domingos da semana de virada já definidos/travados pelo gestor no mês anterior
    if (lockedSundayStatusByEmp) {
      available.forEach(emp => {
        const locked = lockedSundayStatusByEmp.get(emp.id)?.get(sundayDayIdx);
        if (locked === 'work') {
          working.add(emp.id);
        } else if (locked === 'rest') {
          resting.add(emp.id);
        }
      });
    }

    // Quando calculando avulso para um colaborador específico, leva em conta quem já trabalha no domingo
    if (targetEmpId) {
      activeRegular.forEach(emp => {
        if (emp.id !== targetEmpId && !working.has(emp.id) && !resting.has(emp.id)) {
          const shift = emp.shifts[monthKey]?.[sundayDayIdx];
          if (shift && isWorkingShift(shift)) {
            working.add(emp.id);
          } else if (shift && shift !== 'N/A') {
            resting.add(emp.id);
          }
        }
      });
    }

    if (isProtectedSunday && maxFolgas === 0 && (!mandatoryIds || mandatoryIds.length === 0)) {
      available.forEach(emp => {
        if (!resting.has(emp.id)) working.add(emp.id);
      });
    } else {
      if (mandatoryIds && mandatoryIds.length > 0) {
        available.forEach(emp => {
          if (mandatoryIds.includes(emp.id) && !resting.has(emp.id)) {
            working.add(emp.id);
          }
        });
      }

      // Marco zero do 1x1 (20/12/2026): o domingo 13/12 não conta,
      // então ninguém é obrigado a folgar 20/12 por ter trabalhado
      // 13/12 — a sequência de domingos zera aqui.
      if (dateStr === SUNDAY_ONE_BY_ONE_EFFECTIVE_DATE) {
        for (const emp of activeRegular) consecutive.set(emp.id, 0);
      }
      // Revezamento 1x1 na nova jornada (desde 20/12/2026): quem
      // trabalhou o domingo anterior folga este. Antes, teto
      // configurado (padrão 2x1). Cobertura mínima continua acima
      // do revezamento: se todos trabalharem o domingo de pico
      // anterior, só folga quem couber sem deixar o domingo abaixo
      // do mínimo — CLT e quem mais trabalhou domingos folgam antes,
      // sazonais absorvem a quebra quando o piso exige.
      const maxSundays = maxConsecutiveSundaysOnDate(
        dateStr,
        settings.rulesConfig?.maxConsecutiveSundays ?? 2
      );
      const mustRest = available.filter(emp => !working.has(emp.id) && !resting.has(emp.id) && (consecutive.get(emp.id) ?? 0) >= maxSundays);
      const canWork = available.filter(emp => !working.has(emp.id) && !resting.has(emp.id) && (consecutive.get(emp.id) ?? 0) < maxSundays);

      const isEstoque = (emp: Employee) => emp.cargo === 'Estoque' || emp.role === 'Estoque' || (emp.cargo as string) === 'Estoquista';
      const regularCanWork = estoqueFixedSunday ? canWork.filter(emp => !isEstoque(emp)) : canWork;
      const estoquistasCanWork = estoqueFixedSunday ? canWork.filter(emp => isEstoque(emp)) : [];

      const maxRestAllowed = maxFolgas !== undefined ? Math.max(0, maxFolgas) : available.length;
      const effectiveMinWorkers = Math.min(settings.minSundayWorkers, available.length);
      const neededWorkers = maxFolgas !== undefined
        ? Math.max(effectiveMinWorkers, available.length - maxRestAllowed)
        : effectiveMinWorkers;

      const restCapacity = Math.max(
        0,
        Math.min(maxRestAllowed, available.length - neededWorkers)
      );
      const mustRestByPriority = [...mustRest].sort((a, b) => {
        const seasonalA = isSeasonalEmployee(a) ? 1 : 0;
        const seasonalB = isSeasonalEmployee(b) ? 1 : 0;
        if (seasonalA !== seasonalB) return seasonalA - seasonalB; // CLT folga antes
        const workedDiff = (sundayWorkedCount.get(b.id) ?? 0) - (sundayWorkedCount.get(a.id) ?? 0);
        if (workedDiff !== 0) return workedDiff;
        return (consecutive.get(b.id) ?? 0) - (consecutive.get(a.id) ?? 0);
      });
      mustRestByPriority.forEach(emp => {
        if (resting.size < restCapacity) {
          resting.add(emp.id);
        } else {
          // Piso de cobertura do domingo acima do revezamento: a
          // quebra fica visível no badge 1x1! e na Central de Alertas.
          working.add(emp.id);
        }
      });

      const isCaixaApto = (emp: Employee) =>
        emp.primaryRole === 'Caixa' || emp.secondaryRole === 'Caixa' || emp.cargo === 'Caixa' || emp.role === 'Caixa';
      const isVendasApto = (emp: Employee) =>
        emp.primaryRole === 'Vendas' || emp.secondaryRole === 'Vendas' || emp.primaryRole === 'Apoio' || emp.secondaryRole === 'Apoio' || emp.primaryRole === 'Pacote' || emp.secondaryRole === 'Pacote' || emp.cargo === 'Vendas';

      const peakDayNums = new Set<number>(peakDaysForSeasonalPriority || []);
      const isPeakSunday = peakDayNums.has(dayNum);
      const hasPeakEarlierInSameWeek =
        !isPeakSunday &&
        peakDayNums.size > 0 &&
        [1, 2, 3, 4, 5, 6].some(off => peakDayNums.has(dayNum - off));
      // Domingo imediatamente anterior a um domingo de pico (ex.:
      // 13/12 antes do pico de 20/12): no revezamento 1x1, quem
      // trabalha este folga o do pico. Para o pico não ficar sem os
      // CLT experientes (nem concentrar folga CLT no pico), os
      // Sazonais trabalham este domingo e os CLT descansam para
      // estarem disponíveis no domingo de pico.
      const isSundayBeforePeakSunday = !isPeakSunday && peakDayNums.has(dayNum + 7);

      const compareExperienceAsc = (a: Employee, b: Employee): number => {
        // Retorna < 0 para o MAIS experiente (CLT, hiredAt mais antigo)
        const sa = isSeasonalEmployee(a) ? 1 : 0;
        const sb = isSeasonalEmployee(b) ? 1 : 0;
        if (sa !== sb) return sa - sb;
        const ha = a.hiredAt || '';
        const hb = b.hiredAt || '';
        if (ha !== hb) {
          if (!ha) return -1;
          if (!hb) return 1;
          return ha < hb ? -1 : 1;
        }
        return 0;
      };

      const compareByStreakAndRot = (a: Employee, b: Employee) => {
        // Em domingo de pico: CLT mais experiente trabalha primeiro (Sazonais folgam).
        // Em domingo pós-pico na mesma semana (ex: 27/12 após 21..24/12): Sazonais trabalham primeiro
        // para liberar folgas de domingo aos CLTs e tirá-los das folgas de pico.
        if (isPeakSunday) {
          const expCmp = compareExperienceAsc(a, b);
          if (expCmp !== 0) return expCmp;
        } else if (hasPeakEarlierInSameWeek || isSundayBeforePeakSunday) {
          const expCmp = compareExperienceAsc(b, a);
          if (expCmp !== 0) return expCmp;
        }
        const workedA = sundayWorkedCount.get(a.id) ?? 0;
        const workedB = sundayWorkedCount.get(b.id) ?? 0;
        if (workedA !== workedB) return workedA - workedB;
        const streakA = consecutive.get(a.id) ?? 0;
        const streakB = consecutive.get(b.id) ?? 0;
        if (streakA !== streakB) return streakA - streakB;
        return rotIdx(a) - rotIdx(b);
      };

      const aberturaCandidates = regularCanWork.filter(e => getShiftClassification(e.workPeriod, true, settings) === 'Abertura');
      const fechamentoCandidates = regularCanWork.filter(e => getShiftClassification(e.workPeriod, true, settings) !== 'Abertura');

      aberturaCandidates.sort(compareByStreakAndRot);
      fechamentoCandidates.sort(compareByStreakAndRot);

      // Prioridade 1: Garantir pelo menos 1 Caixa Apto na Abertura e 1 no Fechamento
      const pickPriorityWorker = (candidates: Employee[], predicate: (e: Employee) => boolean) => {
        if (working.size >= neededWorkers) return;
        const candidate = candidates.find(e => !working.has(e.id) && !resting.has(e.id) && predicate(e));
        if (candidate) {
          working.add(candidate.id);
        }
      };

      // Alterna o turno escolhido primeiro a cada domingo: sem isto,
      // quando neededWorkers corta no meio das prioridades, o mesmo
      // turno (abertura) trabalharia sistematicamente mais domingos.
      const sides = sundayOrdinal % 2 === 1
        ? [aberturaCandidates, fechamentoCandidates]
        : [fechamentoCandidates, aberturaCandidates];
      pickPriorityWorker(sides[0], isCaixaApto);
      pickPriorityWorker(sides[1], isCaixaApto);

      // Prioridade 2: Garantir pelo menos 2 Vendas na Abertura e 2 no Fechamento
      for (let i = 0; i < 2; i++) {
        pickPriorityWorker(sides[0], isVendasApto);
        pickPriorityWorker(sides[1], isVendasApto);
      }

      // Ordenar os remanescentes de regularCanWork para preencher as vagas restantes do domingo
      const remainingRegular = regularCanWork.filter(e => !working.has(e.id) && !resting.has(e.id));
      remainingRegular.sort(compareByStreakAndRot);

      estoquistasCanWork.sort(compareByStreakAndRot);

      for (const emp of remainingRegular) {
        if (working.size < neededWorkers) {
          working.add(emp.id);
        } else if (resting.size < maxRestAllowed) {
          resting.add(emp.id);
        } else {
          working.add(emp.id);
        }
      }

      for (const emp of estoquistasCanWork) {
        if (working.size < neededWorkers) {
          working.add(emp.id);
        } else if (resting.size < maxRestAllowed) {
          resting.add(emp.id);
        } else {
          working.add(emp.id);
        }
      }
    }

    for (const empId of resting) assignments.get(empId)!.add(sundayDayIdx);

    for (const emp of activeRegular) {
      if (!available.includes(emp)) {
        consecutive.set(emp.id, 0);
      } else {
        consecutive.set(
          emp.id,
          resting.has(emp.id) ? 0 : (consecutive.get(emp.id) ?? 0) + 1
        );
        if (!resting.has(emp.id)) {
          sundayWorkedCount.set(emp.id, (sundayWorkedCount.get(emp.id) ?? 0) + 1);
        }
      }
    }
  }

  return { assignments, nextConsecutive: consecutive };
}

/**
 * Encontra infrações do revezamento de domingos: acima do teto do
 * regime vigente na data (1x1 desde 20/12/2026, marco zero — o
 * domingo 13/12/2026 não conta; antes, teto
 * configurado/padrão 2). Inclui o domingo do mês anterior na
 * contagem para a virada de mês não esconder a quebra.
 */
export function findSundayViolations(
  employees: Employee[],
  currentMY: { month: number; year: number }
): { empName: string; date: string }[] {
  const violations: { empName: string; date: string }[] = [];
  const allSundays: { dateStr: string; monthKey: string; dayIdx: number }[] = [];

  const prevDate = new Date(currentMY.year, currentMY.month - 1, 1);
  const currentMonthKey = `${currentMY.year}-${String(currentMY.month + 1).padStart(2, '0')}`;
  const targetMonthKeys = [
    `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`,
    currentMonthKey,
    (() => {
      const nextDate = new Date(currentMY.year, currentMY.month + 1, 1);
      return `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, '0')}`;
    })(),
  ];

  targetMonthKeys.forEach(monthKey => {
    const [year, month] = monthKey.split('-').map(Number);
    const daysInMonth = new Date(year, month, 0).getDate();
    for (let d = 0; d < daysInMonth; d++) {
      const date = new Date(year, month - 1, d + 1);
      if (date.getDay() === 0) {
        const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d + 1).padStart(2, '0')}`;
        allSundays.push({ dateStr, monthKey, dayIdx: d });
      }
    }
  });

  employees.forEach(emp => {
    if (emp.status !== 'active') return;
    let streak = 0;
    let lastSunDate: Date | null = null;

    allSundays.forEach(sun => {
      if (isEmployeeHiddenInMonth(emp, sun.monthKey)) {
        streak = 0;
        lastSunDate = null;
        return;
      }
      const shift = emp.shifts[sun.monthKey]?.[sun.dayIdx];
      const currentSunDate = new Date(sun.dateStr + 'T12:00:00');

      // Marco zero do 1x1: 13/12/2026 não entra na sequência.
      if (sun.dateStr === SUNDAY_ONE_BY_ONE_EFFECTIVE_DATE) streak = 0;
      if (isWorkingShift(shift) || (typeof shift === 'string' && shift.startsWith('FF'))) {
        if (lastSunDate) {
          const diffDays = Math.round((currentSunDate.getTime() - lastSunDate.getTime()) / (1000 * 3600 * 24));
          if (diffDays > 7) streak = 0;
        }
        streak++;
        lastSunDate = currentSunDate;
        if (streak > maxConsecutiveSundaysOnDate(sun.dateStr) && sun.monthKey >= currentMonthKey) {
          violations.push({ empName: emp.name, date: sun.dateStr });
        }
      } else if (shift && shift !== 'N/A') {
        streak = 0;
        lastSunDate = currentSunDate;
      } else if (!shift) {
        streak = 0;
        lastSunDate = null;
      }
    });
  });

  return violations;
}
