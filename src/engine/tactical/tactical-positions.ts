import {
  Employee,
  EmployeeRole,
  ShiftType,
  Holiday,
  JornadaSettings,
  MonthYear,
  normalizeEmployeeRole
} from '../../../types';
import { DEFAULT_JORNADA_SETTINGS, isEmployeeHiddenInMonth } from '../config/schedule-constants';
import { getShiftClassification, isWorkingShift } from '../shifts/shift-predicates';
export { getShiftClassification };

interface CumulativeRoleCounts {
  caixa: Record<string, number>;
  pacote: Record<string, number>;
}

/**
 * Verifica se o colaborador possui aptidão primária, secundária ou legada para Caixa.
 */
export function isEmployeeCaixaEligible(emp: Employee): boolean {
  if (emp.primaryRole === 'Caixa' || emp.cargo === 'Caixa' || emp.role === 'Caixa') return true;
  if (emp.secondaryRole === 'Caixa') return true;
  if (emp.preferredPosition1 === 'P1' || emp.preferredPosition1 === 'CX' || emp.preferredPosition2 === 'P1' || emp.preferredPosition2 === 'CX') return true;
  return false;
}

/**
 * Verifica se o colaborador possui aptidão primária, secundária ou legada para Pacote.
 */
export function isEmployeePacoteEligible(emp: Employee): boolean {
  if (emp.primaryRole === 'Pacote' || emp.cargo === 'Pacote' || emp.role === 'Pacote') return true;
  if (emp.secondaryRole === 'Pacote') return true;
  if (emp.preferredPosition1 === 'PC' || emp.preferredPosition2 === 'PC') return true;
  return false;
}

/**
 * Verifica se o colaborador possui aptidão primária ou secundária para Vendas.
 */
export function isEmployeeVendasEligible(emp: Employee): boolean {
  if (emp.primaryRole === 'Vendas' || emp.cargo === 'Vendas' || emp.role === 'Vendas') return true;
  if (emp.secondaryRole === 'Vendas') return true;
  if (emp.preferredPosition1 === 'P3' || emp.preferredPosition1 === 'VEND' || emp.preferredPosition2 === 'P3' || emp.preferredPosition2 === 'VEND') return true;
  return false;
}

/**
 * Resolve e aloca de forma balanceada as funções diárias (Caixa, Atendente/'Vendas',
 * Pacote e Apoio) da equipe presente em um determinado dia, diferenciando Cargo (Equipe)
 * de Função (Escala/WhatsApp):
 *
 * 1. Aprendiz, Estoquista (Estoque) e Fiscal são SEMPRE alocados na função `Apoio`.
 * 2. Prioridade por turno (Abertura e Fechamento):
 *    - 1 Caixa obrigatório por turno (mínimo 2 Caixas no dia).
 *    - Até 2 Atendentes ('Vendas') por turno (núcleo prioritário de 3 por turno;
 *      no dia inteiro mínimo 3 Atendentes: 1 Abertura + 2 Fechamento).
 * 3. Pacote (excedente após núcleo prioritário):
 *    - Preferência para Fechamento e fins de semana (Sáb/Dom) ou picos: ativa a partir de 4 pessoas regulares no turno.
 *    - Na Abertura em dias úteis: só ativa Pacote se o turno atingir pelo menos 5 pessoas no total
 *      (caso contrário, o excedente vira Apoio).
 * 4. Apoio & Atendentes extras:
 *    - Garante 1 Apoio no turno quando sobram pessoas (se já não houver Apoio fixo).
 *    - Demais excedentes reforçam Atendente ('Vendas').
 */
export function resolveTacticalDay(
  activeEmps: Employee[],
  monthKey?: string,
  dayIdx?: number,
  _isHoliday?: boolean,
  isSunday?: boolean,
  settings: JornadaSettings = DEFAULT_JORNADA_SETTINGS,
  cumulativeCounts?: CumulativeRoleCounts,
  isProtectedPeak?: boolean
): Record<string, EmployeeRole> {
  const result: Record<string, EmployeeRole> = {};
  if (!activeEmps || activeEmps.length === 0) return result;

  const counts: CumulativeRoleCounts = cumulativeCounts || {
    caixa: {},
    pacote: {}
  };

  // Detecta se é fim de semana (Sábado ou Domingo)
  let isWeekend = Boolean(isSunday);
  if (monthKey && dayIdx !== undefined) {
    const [yStr, mStr] = monthKey.split('-');
    const y = Number(yStr);
    const m = Number(mStr);
    if (y && m) {
      const dow = new Date(y, m - 1, dayIdx + 1).getDay();
      isWeekend = dow === 0 || dow === 6;
    }
  }

  const classifyEmpShift = (emp: Employee): 'Abertura' | 'Fechamento' | 'Intermediário' => {
    let hourStr = emp.workPeriod || '';
    if (monthKey !== undefined && dayIdx !== undefined && emp.dailyHours?.[monthKey]?.[dayIdx]) {
      hourStr = emp.dailyHours[monthKey][dayIdx];
    }
    const classification = getShiftClassification(hourStr, isSunday, settings);
    if (classification === 'Abertura') return 'Abertura';
    if (classification === 'Fechamento') return 'Fechamento';
    return 'Intermediário';
  };

  // 1. Filtrar presentes em trabalho
  const workingEmps: Employee[] = [];
  for (const emp of activeEmps) {
    if (!emp || emp.status === 'inactive' || isEmployeeHiddenInMonth(emp, monthKey)) continue;
    if (monthKey !== undefined && dayIdx !== undefined) {
      const shift = emp.shifts?.[monthKey]?.[dayIdx];
      if (!shift || !isWorkingShift(shift)) continue;
    }
    workingEmps.push(emp);
  }

  // 2. Segregação de Posições Manuais e Apoios Fixos (Aprendiz, Estoquista e Fiscal -> sempre 'Apoio')
  const poolEmps: Employee[] = [];
  const fixedApoioCount: Record<'Abertura' | 'Fechamento', number> = {
    Abertura: 0,
    Fechamento: 0,
  };

  for (const emp of workingEmps) {
    if (monthKey !== undefined && dayIdx !== undefined && emp.tacticalPositions?.[monthKey]?.[dayIdx]) {
      const manual = normalizeEmployeeRole(emp.tacticalPositions[monthKey][dayIdx]);
      result[emp.id] = (manual === 'Estoque' || manual === 'Fiscal') ? 'Apoio' : manual;
      continue;
    }

    const canonical = normalizeEmployeeRole(emp.primaryRole || emp.cargo || emp.role);

    if (emp.isYoungApprentice || canonical === 'Estoque' || canonical === 'Fiscal') {
      result[emp.id] = 'Apoio';
      const shiftGroup = classifyEmpShift(emp);
      if (shiftGroup === 'Abertura') fixedApoioCount.Abertura++;
      else fixedApoioCount.Fechamento++;
      continue;
    }

    poolEmps.push(emp);
  }

  if (poolEmps.length === 0) return result;

  // 3. Agrupamento por Turno
  const abertura: Employee[] = [];
  const fechamento: Employee[] = [];
  const intermediario: Employee[] = [];

  for (const emp of poolEmps) {
    const shiftGroup = classifyEmpShift(emp);
    if (shiftGroup === 'Abertura') {
      abertura.push(emp);
    } else if (shiftGroup === 'Fechamento') {
      fechamento.push(emp);
    } else {
      intermediario.push(emp);
    }
  }

  // Agrega intermediários ao turno com menor contingente de presentes
  for (const emp of intermediario) {
    if (abertura.length <= fechamento.length) {
      abertura.push(emp);
    } else {
      fechamento.push(emp);
    }
  }

  // 4. Execução da Cascata por Turno
  const allocateTurnoCohort = (cohort: Employee[], turno: 'Abertura' | 'Fechamento') => {
    if (cohort.length === 0) return;
    const N = cohort.length;
    const fixedApoios = fixedApoioCount[turno];
    const turnoTotal = N + fixedApoios;
    const remaining = [...cohort];

    // Helper de eleição de candidato com pontuação
    const pickBest = (
      predicatePrimary: (e: Employee) => boolean,
      predicateSecondary: (e: Employee) => boolean,
      metricKey?: 'caixa' | 'pacote'
    ): Employee => {
      const primaryMatches = remaining.filter(predicatePrimary);
      const secondaryMatches = remaining.filter(predicateSecondary);

      const poolToUse = primaryMatches.length > 0 ? primaryMatches : (secondaryMatches.length > 0 ? secondaryMatches : remaining);

      if (metricKey) {
        poolToUse.sort((a, b) => {
          const countA = counts[metricKey][a.id] || 0;
          const countB = counts[metricKey][b.id] || 0;
          if (countA !== countB) return countA - countB;
          return a.name.localeCompare(b.name);
        });
      }

      const chosen = poolToUse[0] || remaining[0];
      const idx = remaining.indexOf(chosen);
      if (idx !== -1) remaining.splice(idx, 1);
      return chosen;
    };

    // Passo A — Garantir 1 Caixa no Turno (N >= 1)
    const cashier = pickBest(
      e => (e.primaryRole || e.cargo || e.role) === 'Caixa',
      e => isEmployeeCaixaEligible(e),
      'caixa'
    );
    result[cashier.id] = 'Caixa';
    counts.caixa[cashier.id] = (counts.caixa[cashier.id] || 0) + 1;

    // Passo B — Garantir até 2 Atendentes ('Vendas') no Turno (núcleo prioritário de 3)
    const neededAtendentes = Math.min(2, remaining.length);
    for (let i = 0; i < neededAtendentes; i++) {
      const attendant = pickBest(
        e => (e.primaryRole || e.cargo || e.role) === 'Vendas',
        e => isEmployeeVendasEligible(e)
      );
      result[attendant.id] = 'Vendas';
    }

    if (remaining.length === 0) return;

    // Passo C — Pacote por excedente (preferência para Fechamento e fins de semana/picos)
    // - Fechamento, Sáb/Dom ou pico: ativa Pacote quando N >= 4 (já cumpriu 1 Caixa + 2 Atendentes)
    // - Abertura em dia útil: exige turnoTotal >= 5; se turnoTotal === 4, a 4ª vaga vira Apoio
    const canActivatePacote =
      turno === 'Fechamento' || isWeekend || Boolean(isProtectedPeak)
        ? N >= 4
        : turnoTotal >= 5;

    let hasApoioInTurno = fixedApoios > 0;

    if (canActivatePacote && remaining.length > 0) {
      const packer = pickBest(
        e => (e.primaryRole || e.cargo || e.role) === 'Pacote',
        e => isEmployeePacoteEligible(e),
        'pacote'
      );
      result[packer.id] = 'Pacote';
      counts.pacote[packer.id] = (counts.pacote[packer.id] || 0) + 1;
    } else if (!canActivatePacote && remaining.length > 0) {
      // Não atingiu o critério para Pacote -> vira Apoio
      const apoio = pickBest(
        e => normalizeEmployeeRole(e.primaryRole || e.cargo || e.role) === 'Apoio',
        e => e.secondaryRole === 'Apoio'
      );
      result[apoio.id] = 'Apoio';
      hasApoioInTurno = true;
    }

    // Passo D — Garantir 1 Apoio se ainda não houver Apoio no turno e sobrar gente
    if (!hasApoioInTurno && remaining.length > 0) {
      const apoio = pickBest(
        e => normalizeEmployeeRole(e.primaryRole || e.cargo || e.role) === 'Apoio',
        e => e.secondaryRole === 'Apoio'
      );
      result[apoio.id] = 'Apoio';
      hasApoioInTurno = true;
    }

    // Passo E — Demais excedentes reforçam Atendente ('Vendas')
    while (remaining.length > 0) {
      const nextEmp = remaining.shift()!;
      result[nextEmp.id] = 'Vendas';
    }
  };

  allocateTurnoCohort(abertura, 'Abertura');
  allocateTurnoCohort(fechamento, 'Fechamento');

  return result;
}

/**
 * Computa a matriz mensal completa de funções alocadas para todos os colaboradores.
 * Retorna: Record<empId, Record<dayIdx, EmployeeRole>>
 */
export function assignDailyRolesForMonth(
  employees: Employee[],
  year: number,
  month: number,
  isHolidayFn?: (dateStr: string) => boolean,
  settings: JornadaSettings = DEFAULT_JORNADA_SETTINGS,
  protectedDays?: Record<number, number>
): Record<string, Record<number, EmployeeRole>> {
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;
  const assignedRolesByEmp: Record<string, Record<number, EmployeeRole>> = {};

  for (const emp of employees) {
    assignedRolesByEmp[emp.id] = {};
  }

  const visibleEmployees = employees.filter(e => e.status === 'active' && !isEmployeeHiddenInMonth(e, monthKey));

  const cumulativeCounts: CumulativeRoleCounts = {
    caixa: {},
    pacote: {}
  };

  for (let d = 0; d < daysInMonth; d++) {
    const dayNum = d + 1;
    const date = new Date(year, month, dayNum);
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    const isSunday = date.getDay() === 0;
    const isHoliday = isHolidayFn ? isHolidayFn(dateStr) : false;
    const isProtected = Boolean(protectedDays && protectedDays[dayNum] !== undefined);

    const dayRoles = resolveTacticalDay(
      visibleEmployees,
      monthKey,
      d,
      isHoliday,
      isSunday,
      settings,
      cumulativeCounts,
      isProtected
    );

    for (const [empId, role] of Object.entries(dayRoles)) {
      if (assignedRolesByEmp[empId]) {
        assignedRolesByEmp[empId][d] = role;
      }
    }
  }

  return assignedRolesByEmp;
}

/**
 * DistributeTacticalPositions reativa e atualiza os colaboradores com a matriz diária de funções.
 */
export function distributeTacticalPositions(
  employees: Employee[],
  currentMY: MonthYear,
  customHolidays: Holiday[] = [],
  _deletedNationalHolidays: string[] = [],
  settings: JornadaSettings = DEFAULT_JORNADA_SETTINGS
): Record<string, { shifts: ShiftType[]; dailyAssignedRoles?: Record<number, EmployeeRole> }> {
  const monthKey = `${currentMY.year}-${String(currentMY.month + 1).padStart(2, '0')}`;
  const daysInMonth = new Date(currentMY.year, currentMY.month + 1, 0).getDate();
  const holidayDates = new Set(customHolidays.map(h => h.date));
  const isHolidayFn = (dStr: string) => holidayDates.has(dStr);

  const dailyRolesMatrix = assignDailyRolesForMonth(
    employees,
    currentMY.year,
    currentMY.month,
    isHolidayFn,
    settings
  );

  const result: Record<string, { shifts: ShiftType[]; dailyAssignedRoles?: Record<number, EmployeeRole> }> = {};
  employees.forEach(emp => {
    result[emp.id] = {
      shifts: emp.shifts[monthKey] ? [...emp.shifts[monthKey]] : Array(daysInMonth).fill('T'),
      dailyAssignedRoles: dailyRolesMatrix[emp.id] || {}
    };
  });
  return result;
}

/**
 * Retorna as posições atribuídas para exibição.
 */
export function applyTacticalOnly(
  employees: Employee[],
  year: number,
  month: number,
  customHolidays: Holiday[] = [],
  _deletedNationalHolidays: string[] = [],
  settings: JornadaSettings = DEFAULT_JORNADA_SETTINGS
): Record<string, (string | null)[]> {
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const holidayDates = new Set(customHolidays.map(h => h.date));
  const isHolidayFn = (dStr: string) => holidayDates.has(dStr);

  const matrix = assignDailyRolesForMonth(employees, year, month, isHolidayFn, settings);
  const result: Record<string, (string | null)[]> = {};

  employees.forEach(emp => {
    const roles: (string | null)[] = [];
    for (let d = 0; d < daysInMonth; d++) {
      roles.push(matrix[emp.id]?.[d] || normalizeEmployeeRole(emp.primaryRole || emp.cargo || emp.role));
    }
    result[emp.id] = roles;
  });
  return result;
}
