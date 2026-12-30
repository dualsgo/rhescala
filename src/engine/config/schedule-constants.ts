import { Employee, Holiday, JornadaSettings, ProtectedDayDetail, ScheduleRulesConfig, SeasonalShiftPeriod } from '../../../types';

export const APPRENTICE_WORK_PERIOD = '10h às 16h15'; // Jornada fixa do Jovem Aprendiz (pausa 15 min)

/**
 * Data oficial de transição do regime 6x1 (44h) para 5x2 (42h).
 * Até 13/12/2026 vigora 6x1; a partir de 14/12/2026 (Segunda-feira, seguindo as semanas do ano Seg–Dom) vigora 5x2 para toda a equipe regular.
 */
export const FIVE_BY_TWO_EFFECTIVE_DATE = '2026-12-14';

/**
 * Retorna a jornada efetiva de um colaborador em uma data YYYY-MM-DD.
 * Toda a operação vigente e futura (a partir de 14/12/2026) é 100% 5x2;
 * datas anteriores a 14/12/2026 são preservadas como histórico concluído para não gerar alertas falsos retroativos.
 */
export function getEffectiveJornadaOnDate(
  emp?: Pick<Employee, 'jornada' | 'isYoungApprentice'> | undefined | null,
  dateStr?: string,
  effectiveDate: string = FIVE_BY_TWO_EFFECTIVE_DATE
): '6x1' | '5x2' {
  if (emp?.isYoungApprentice) return '5x2';
  if (dateStr && dateStr < effectiveDate) return '6x1';
  return '5x2';
}

/**
 * Novas regras informadas pelo Maycon, vigentes a partir de 16/12/2026:
 * 1) feriado trabalhado NÃO gera mais crédito de folga (FF) — créditos de
 *    feriados trabalhados antes do corte continuam existindo/compensáveis;
 * 2) jornada de dia útil passa de 7h20 + 1h de almoço para 8h24 + 1h.
 *    Âncoras confirmadas pelo Maycon: almoço de 1h, abertura entrando
 *    às 10h00 e fechamento saindo às 22h00 (8h24 + 1h = 9h24):
 *      Abertura:   10h00 às 19h24
 *      Fechamento: 12h36 às 22h00
 * Domingo mantém a jornada atual (sem resposta separada do Maycon);
 * feriado e aprendiz também mantêm as regras atuais.
 * Observação: a jornada 5x2 (FIVE_BY_TWO_EFFECTIVE_DATE) continua valendo
 * de 14/12/2026 (segunda-feira); o corte de FF/jornada é 16/12/2026.
 */
export const HOLIDAY_CREDIT_CUTOFF_DATE = '2026-12-16';

/**
 * Revezamento de domingos 1x1 (trabalha um domingo, folga o próximo).
 * A regra vale com a 5x2 a partir de 14/12/2026, então o primeiro
 * domingo contabilizado é 20/12/2026 — marco zero do 1x1: o domingo
 * 13/12/2026 (ainda 6x1) NÃO conta e não gera quebra por comparação.
 * A alternância é cobrada de 20/12 → 27/12 em diante. Antes de
 * 20/12/2026 vale o teto configurado (padrão 2x1: no máximo 2
 * domingos seguidos), sem badge/alerta de quebra de 1x1.
 */
export const SUNDAY_ONE_BY_ONE_EFFECTIVE_DATE = '2026-12-20';

export function maxConsecutiveSundaysOnDate(dateStr: string, configuredMax: number = 2): number {
  if (dateStr >= SUNDAY_ONE_BY_ONE_EFFECTIVE_DATE) return 1;
  return Math.max(1, configuredMax || 2);
}
export const NEW_JORNADA_EFFECTIVE_DATE = FIVE_BY_TWO_EFFECTIVE_DATE;

export const WEEKDAY_SHIFT_7H20 = {
  ABERTURA: '10h às 18h20',
  INTERMEDIARIO: '12h às 20h20',
  FECHAMENTO: '13h40 às 22h',
} as const;

export const WEEKDAY_SHIFT_8H24 = {
  ABERTURA: '10h às 19h24',
  FECHAMENTO: '12h36 às 22h',
} as const;

export const SUNDAY_SHIFT_7H20 = {
  ABERTURA: '12h às 20h',
  FECHAMENTO: '13h às 21h',
} as const;

export const SUNDAY_SHIFT_8H24 = '11h50 às 21h14';

/** Feriado trabalhado só gera crédito FF se for anterior a 16/12/2026. */
export function holidayWorkGeneratesCredit(dateStr: string): boolean {
  return dateStr < HOLIDAY_CREDIT_CUTOFF_DATE;
}

/**
 * Converte o horário base (workPeriod) de dia útil para o regime da data:
 * antes de 14/12/2026 abertura/fechamento 7h20; a partir de 14/12/2026, 8h24
 * (Abertura 10h às 19h24, Fechamento 12h36 às 22h).
 */
export function mapWorkPeriodForDate(workPeriod: string, dateStr?: string): string {
  if (!dateStr || !workPeriod) return workPeriod;
  // Aceita variantes legadas com ':' e minutos zerados (13:40 às 22:00).
  const canon = workPeriod.replace(/(\d):(\d)/g, '$1h$2').replace(/h00\b/g, 'h');
  const isAbertura = canon === WEEKDAY_SHIFT_7H20.ABERTURA || canon === WEEKDAY_SHIFT_8H24.ABERTURA;
  const isFechamento = canon === WEEKDAY_SHIFT_7H20.FECHAMENTO || canon === WEEKDAY_SHIFT_8H24.FECHAMENTO;
  if (dateStr >= NEW_JORNADA_EFFECTIVE_DATE) {
    if (isAbertura) return WEEKDAY_SHIFT_8H24.ABERTURA;
    if (isFechamento) return WEEKDAY_SHIFT_8H24.FECHAMENTO;
    return workPeriod;
  }
  if (isAbertura) return WEEKDAY_SHIFT_7H20.ABERTURA;
  if (isFechamento) return WEEKDAY_SHIFT_7H20.FECHAMENTO;
  return workPeriod;
}

/**
 * Converte o horário de domingo para o regime da data:
 * antes de 14/12/2026 mantém 12h–20h / 13h–21h; a partir de 14/12/2026
 * aplica o turno único de domingo 11h50 às 21h14 (ou slots customizados).
 */
export function mapSundayHourForDate(
  workPeriod: string,
  dateStr?: string,
  sundaySlots: readonly string[] = [SUNDAY_SHIFT_8H24]
): string {
  const canon = (workPeriod || '').replace(/(\d):(\d)/g, '$1h$2').replace(/h00\b/g, 'h');
  const isFechamento =
    canon === WEEKDAY_SHIFT_8H24.FECHAMENTO ||
    canon === WEEKDAY_SHIFT_7H20.FECHAMENTO ||
    canon.startsWith('13h');

  if (dateStr && dateStr < NEW_JORNADA_EFFECTIVE_DATE) {
    return isFechamento ? SUNDAY_SHIFT_7H20.FECHAMENTO : SUNDAY_SHIFT_7H20.ABERTURA;
  }

  if (sundaySlots.length >= 2 && isFechamento) {
    return sundaySlots[sundaySlots.length - 1] || SUNDAY_SHIFT_8H24;
  }
  return sundaySlots[0] || SUNDAY_SHIFT_8H24;
}

/** Horários de dia útil ofertados para uma data (regime 7h20 ou 8h24). */
export function getWeekdayShiftOptionsForDate(dateStr?: string): string[] {
  if (!dateStr || dateStr >= NEW_JORNADA_EFFECTIVE_DATE) {
    return [WEEKDAY_SHIFT_8H24.ABERTURA, WEEKDAY_SHIFT_8H24.FECHAMENTO];
  }
  return [WEEKDAY_SHIFT_7H20.ABERTURA, WEEKDAY_SHIFT_7H20.INTERMEDIARIO, WEEKDAY_SHIFT_7H20.FECHAMENTO];
}

/**
 * Localiza um período de turno sazonal configurado que inclua `dateStr` (YYYY-MM-DD).
 * Aceita períodos com datas completas (YYYY-MM-DD) ou recorrentes (MM-DD).
 */
export function findSeasonalPeriodForDate(
  dateStr: string,
  settings?: JornadaSettings
): SeasonalShiftPeriod | null {
  const periods = settings?.seasonalPeriods;
  if (!dateStr || !Array.isArray(periods) || periods.length === 0) return null;
  const mmdd = dateStr.slice(5, 10);

  for (const period of periods) {
    if (!period.startDate) continue;
    const start = period.startDate.trim();
    const end = (period.endDate || period.startDate).trim();

    if (start.length === 5 && end.length === 5) {
      if (start <= end ? (mmdd >= start && mmdd <= end) : (mmdd >= start || mmdd <= end)) {
        return period;
      }
    } else if (dateStr >= start && dateStr <= end) {
      return period;
    }
  }
  return null;
}

/**
 * Resolve o horário efetivo de um colaborador considerando períodos sazonais cadastrados
 * (mantendo Jovem Aprendiz em sua jornada legal fixa).
 */
export function resolveSeasonalHourForShift(
  dateStr: string,
  shiftName: string,
  fallbackHour: string,
  settings?: JornadaSettings,
  isApprentice?: boolean
): { hour: string; seasonalPeriod: SeasonalShiftPeriod | null } {
  if (isApprentice) return { hour: fallbackHour, seasonalPeriod: null };
  const period = findSeasonalPeriodForDate(dateStr, settings);
  if (!period) return { hour: fallbackHour, seasonalPeriod: null };

  if (shiftName === 'Fechamento' && period.fechamentoHour?.trim()) {
    return { hour: period.fechamentoHour.trim(), seasonalPeriod: period };
  }
  if (shiftName === 'Intermediário' && period.intermediarioHour?.trim()) {
    return { hour: period.intermediarioHour.trim(), seasonalPeriod: period };
  }
  if (period.aberturaHour?.trim()) {
    return { hour: period.aberturaHour.trim(), seasonalPeriod: period };
  }
  return { hour: fallbackHour, seasonalPeriod: period };
}

export const SHIFT_HOURS = {
  WEEKDAY: ['10h às 19h24', '12h36 às 22h', '10h às 18h20', '12h às 20h20', '13h40 às 22h'],
  SUNDAY:  ['11h50 às 21h14'],
  HOLIDAY: ['12h às 18h', '13h às 19h', '14h às 20h', '15h às 21h'],
  APPRENTICE: ['10h às 16h15'],
  EXTENDED: ['10h às 19h24', '12h36 às 22h', '11h50 às 21h14', '09h às 17h20', '10h às 18h20', '12h às 20h20', '13h40 às 22h', '14h40 às 23h', '09h às 15h', '12h às 18h', '15h às 21h', '17h às 23h'],
};

export const DEFAULT_SCHEDULE_RULES: ScheduleRulesConfig = {
  estoqueFixedSundayOff: {
    enabled: false,
    roles: ['Estoque'],
    fixedWeekday: 0,
  },
  seasonalPeakPresets: {
    9: [8, 9, 10, 11, 12],
    10: [26, 27, 28, 29],
    11: [20, 21, 22, 23, 24],
  },
  lfCountsAsRest: false,
  fiveByTwoRestMode: 'strict',
  coverageMinFloor: 0.70,
  coverageTargetCap: 0.80,
  maxConsecutiveSundays: 2,
  preferentialDayOffPolicy: 'preferential',
  useSmartRestAllocatorV2: false,
  prioritizeSeasonalRestOnPeaks: true,
};

export const SMART_ALLOCATOR_WEIGHTS = {
  FLOOR_BREACH_PENALTY: 25000,
  PEAK_REST_PENALTY: 2500,
  PREFERENCE_BONUS: 500,
  FF_BONUS: 300,
  CAIXA_MISSING_PENALTY: 400,
  EQUITY_PENALTY: 50,
  TARGET_GAP_PENALTY: 120,
  // Dobradinha (2 folgas consecutivas): preferência abaixo de piso de
  // cobertura, pico, caixa e preferência de folga — nunca fura cobertura.
  DOBRADINHA_BONUS: 240,
} as const;

export const DEFAULT_SHIFT_COVERAGE_CONFIG = {
  enabled: false,
  includeApprentices: false,
  defaultWeekday: {
    abertura: 3,
    fechamento: 4,
    intermediario: 0,
  },
  byWeekday: {},
} as const;

export const DEFAULT_JORNADA_SETTINGS: JornadaSettings = {
  minSundayWorkers: 5,
  shiftHours: {
    weekday: SHIFT_HOURS.WEEKDAY,
    sunday: SHIFT_HOURS.SUNDAY,
    holiday: SHIFT_HOURS.HOLIDAY,
    apprentice: SHIFT_HOURS.APPRENTICE,
    extended: SHIFT_HOURS.EXTENDED,
  },
  lunchRules: {
    holiday: '15 min',
    sundayOpening: '13h',
    sundayClosing: ['14h', '15h', '16h', '17h'],
    weekdayOpening: ['13h', '13h45', '14h'],
    weekdayClosing: ['15h', '15h30', '16h', '16h30', '17h'],
    apprentice: '12h45',
  },
  rulesConfig: DEFAULT_SCHEDULE_RULES,
  shiftCoverage: {
    enabled: DEFAULT_SHIFT_COVERAGE_CONFIG.enabled,
    includeApprentices: DEFAULT_SHIFT_COVERAGE_CONFIG.includeApprentices,
    defaultWeekday: { ...DEFAULT_SHIFT_COVERAGE_CONFIG.defaultWeekday },
    byWeekday: {},
  },
};

/**
 * Retorna os dias protegidos padrão por mês.
 * Por padrão, retorna vazio ({}) para que o gestor tenha total liberdade de escolha.
 */
export function getDefaultProtectedDays(_month?: number): Record<number, number> {
  return {};
}

/**
 * Retorna presets sazonais sugeridos para preenchimento rápido em 1 clique:
 * - Outubro (mês 9): Dias 8 a 12 (0 folgas, Dia das Crianças)
 * - Novembro (mês 10): Dias 26 a 29 (0 folgas, Black Friday)
 * - Dezembro (mês 11): Dias 20 a 24 (0 folgas, Natal)
 */
export function getSeasonalPresetProtectedDays(month: number): Record<number, number> {
  if (month === 9) return { 8: 0, 9: 0, 10: 0, 11: 0, 12: 0 };
  if (month === 10) return { 26: 0, 27: 0, 28: 0, 29: 0 };
  if (month === 11) return { 20: 0, 21: 0, 22: 0, 23: 0, 24: 0 };
  return {};
}

/**
 * Normaliza qualquer formato (número, objeto com maxFolgas/mandatoryEmployeeIds ou array legado)
 * para um mapa de detalhes completos: Record<number, ProtectedDayDetail>.
 */
export function normalizeProtectedDaysDetails(val: unknown): Record<number, ProtectedDayDetail> {
  if (!val) return {};
  const config: Record<number, ProtectedDayDetail> = {};

  if (Array.isArray(val)) {
    val.forEach(d => {
      if (typeof d === 'number' && d >= 1 && d <= 31) {
        config[d] = { dayNum: d, maxFolgas: 0 };
      }
    });
    return config;
  }

  if (typeof val === 'object' && val !== null) {
    Object.entries(val as Record<string, unknown>).forEach(([k, v]) => {
      const dayNum = parseInt(k, 10);
      if (isNaN(dayNum) || dayNum < 1 || dayNum > 31) return;

      if (typeof v === 'number') {
        config[dayNum] = { dayNum, maxFolgas: Math.max(0, v) };
      } else if (typeof v === 'object' && v !== null) {
        const detail = v as Record<string, unknown>;
        config[dayNum] = {
          dayNum,
          maxFolgas: typeof detail.maxFolgas === 'number' ? Math.max(0, detail.maxFolgas) : 0,
          mandatoryEmployeeIds: Array.isArray(detail.mandatoryEmployeeIds) ? (detail.mandatoryEmployeeIds as string[]) : undefined,
          note: typeof detail.note === 'string' ? detail.note : undefined,
        };
      }
    });
    return config;
  }

  return {};
}

/**
 * Normaliza qualquer formato legado ou objeto rico para Record<number, number> (dia -> maxFolgas).
 */
export function normalizeProtectedDaysConfig(val: unknown): Record<number, number> {
  if (!val) return {};
  const details = normalizeProtectedDaysDetails(val);
  const config: Record<number, number> = {};
  Object.entries(details).forEach(([k, v]) => {
    config[Number(k)] = v.maxFolgas;
  });
  return config;
}

/**
 * Mapeia o horário padrão do colaborador para o horário equivalente de domingo ou feriado.
 */
export function getDefaultHourForDay(emp: Employee, isHoliday: boolean, isSunday: boolean, dateStr?: string): string {
  if (!emp) return SHIFT_HOURS.WEEKDAY[0];
  if (emp.isYoungApprentice) return SHIFT_HOURS.APPRENTICE[0];
  
  const wp = emp.workPeriod || '';
  
  if (isHoliday) {
    if (wp.startsWith('10h')) return '12h às 18h';
    // Fechamento 8h24 (12h36) equivale ao fechamento antigo no feriado.
    if (wp === WEEKDAY_SHIFT_8H24.FECHAMENTO || wp.startsWith('13h')) return '15h às 21h';
    if (wp.startsWith('12h')) return '13h às 19h';
    return SHIFT_HOURS.HOLIDAY[0];
  }

  if (isSunday) {
    return mapSundayHourForDate(wp, dateStr, SHIFT_HOURS.SUNDAY);
  }

  return mapWorkPeriodForDate(wp || SHIFT_HOURS.WEEKDAY[0], dateStr);
}

/**
 * Verifica se o colaborador está oculto globalmente ou especificamente no mês de referência.
 */
export function isEmployeeHiddenInMonth(emp: Employee | undefined | null, monthKey?: string): boolean {
  if (!emp || emp.deletedAt) return true;
  if (emp.isHidden) return true;
  if (monthKey && emp.hiddenMonths?.[monthKey]) return true;
  return false;
}

/**
 * Verifica se o colaborador está contratualmente elegível para o mês (ativo, período de admissão/demissão válido e com turnos válidos).
 * Não considera o status de ocultação (para permitir listar em controles de reexibição), mas exclui itens na Lixeira (deletedAt).
 */
export function isEmployeeEligibleForMonth(emp: Employee | undefined | null, year: number, month: number): boolean {
  if (!emp || emp.deletedAt) return false;

  const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;
  const firstDayStr = `${monthKey}-01`;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const lastDayStr = `${monthKey}-${String(daysInMonth).padStart(2, '0')}`;

  // Se o colaborador está desativado (inactive), oculta integralmente no mês da desativação
  // e em todos os meses posteriores, preservando apenas o histórico de meses estritamente anteriores
  if (emp.status === 'inactive') {
    const termDate = emp.firedAt || emp.inactiveDate;
    if (!termDate) {
      return false;
    }
    const termMonthKey = termDate.slice(0, 7);
    if (monthKey >= termMonthKey) {
      return false;
    }
  }

  // Não iniciou ainda (data de início é posterior ao último dia do mês)
  if (emp.hiredAt && emp.hiredAt > lastDayStr) {
    return false;
  }

  // Já foi desligado antes do início do mês
  if (emp.firedAt && emp.firedAt < firstDayStr) {
    return false;
  }

  // Se houver turnos cadastrados para o mês e TODOS forem 'N/A', o colaborador não iniciou
  const monthShifts = emp.shifts?.[monthKey];
  if (monthShifts && monthShifts.length > 0) {
    const hasRealShift = monthShifts.some(s => s && s !== 'N/A');
    if (!hasRealShift) return false;
  }

  return true;
}

/**
 * Verifica se o colaborador está ativo e já iniciou no mês de referência e não está oculto.
 * Oculta automaticamente colaboradores cuja data de início (hiredAt) seja posterior ao mês,
 * ou cuja data de desligamento (firedAt) seja anterior ao mês,
 * ou que tenham todos os turnos do mês como '-' / 'N/A',
 * ou que estejam ocultos globalmente ou especificamente neste mês.
 */
export function isEmployeeActiveInMonth(emp: Employee | undefined | null, year: number, month: number): boolean {
  const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;
  if (isEmployeeHiddenInMonth(emp, monthKey)) return false;
  return isEmployeeEligibleForMonth(emp, year, month);
}

export type EmployeeInvisibilityCode =
  | 'visible'
  | 'deleted_trash'
  | 'hidden_month'
  | 'hidden_global'
  | 'inactive_status'
  | 'before_hired_date'
  | 'after_fired_date'
  | 'all_shifts_na';

export interface EmployeeInvisibilityDiagnosis {
  visible: boolean;
  code: EmployeeInvisibilityCode;
  reasonLabel: string;
  canQuickUnhide: boolean;
}

function formatIsoToBrShort(iso?: string): string {
  if (!iso) return '';
  const parts = iso.slice(0, 10).split('-');
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  return iso;
}

/**
 * Diagnostica de forma transparente por que um colaborador cadastrado não está aparecendo na grade do mês atual.
 * Evita que filtros contratuais ou ocultação manual sejam confundidos com perda de dados.
 */
export function diagnoseEmployeeMonthVisibility(
  emp: Employee | undefined | null,
  year: number,
  month: number
): EmployeeInvisibilityDiagnosis {
  if (!emp) {
    return { visible: false, code: 'deleted_trash', reasonLabel: 'Registro inválido', canQuickUnhide: false };
  }
  const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;
  const firstDayStr = `${monthKey}-01`;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const lastDayStr = `${monthKey}-${String(daysInMonth).padStart(2, '0')}`;

  if (emp.deletedAt) {
    return {
      visible: false,
      code: 'deleted_trash',
      reasonLabel: `Na Lixeira desde ${formatIsoToBrShort(emp.deletedAt)}`,
      canQuickUnhide: false,
    };
  }

  if (emp.status === 'inactive') {
    const termDate = emp.firedAt || emp.inactiveDate;
    if (!termDate || monthKey >= termDate.slice(0, 7)) {
      return {
        visible: false,
        code: 'inactive_status',
        reasonLabel: termDate
          ? `Cadastro desativado em ${formatIsoToBrShort(termDate)}`
          : 'Cadastro desativado',
        canQuickUnhide: false,
      };
    }
  }

  if (emp.hiredAt && emp.hiredAt > lastDayStr) {
    return {
      visible: false,
      code: 'before_hired_date',
      reasonLabel: `Admissão futura (${formatIsoToBrShort(emp.hiredAt)})`,
      canQuickUnhide: false,
    };
  }

  if (emp.firedAt && emp.firedAt < firstDayStr) {
    return {
      visible: false,
      code: 'after_fired_date',
      reasonLabel: `Fim de contrato em ${formatIsoToBrShort(emp.firedAt)}`,
      canQuickUnhide: false,
    };
  }

  const monthShifts = emp.shifts?.[monthKey];
  if (monthShifts && monthShifts.length > 0 && !monthShifts.some(s => s && s !== 'N/A')) {
    return {
      visible: false,
      code: 'all_shifts_na',
      reasonLabel: 'Todos os dias marcados como fora de vigência (N/A) neste mês',
      canQuickUnhide: false,
    };
  }

  if (emp.isHidden) {
    return {
      visible: false,
      code: 'hidden_global',
      reasonLabel: 'Oculto globalmente na grade',
      canQuickUnhide: true,
    };
  }

  if (emp.hiddenMonths?.[monthKey]) {
    return {
      visible: false,
      code: 'hidden_month',
      reasonLabel: 'Oculto manualmente neste mês',
      canQuickUnhide: true,
    };
  }

  return {
    visible: true,
    code: 'visible',
    reasonLabel: 'Visível na grade',
    canQuickUnhide: false,
  };
}

/**
 * Verifica se o colaborador está ativo e já iniciou em um dia específico e não está oculto.
 */
export function isEmployeeActiveOnDay(emp: Employee | undefined | null, dateStr: string, monthKey?: string, dayIdx?: number): boolean {
  const effectiveMonthKey = monthKey || (dateStr ? dateStr.slice(0, 7) : undefined);
  if (!emp || emp.deletedAt || isEmployeeHiddenInMonth(emp, effectiveMonthKey)) return false;

  // Se o colaborador está desativado, não aparece em nenhum dia do mês da desativação ou posterior;
  // preserva atividade apenas em meses estritamente anteriores à desativação
  if (emp.status === 'inactive') {
    const termDate = emp.firedAt || emp.inactiveDate;
    if (!termDate || dateStr > termDate) return false;
    const termMonthKey = termDate.slice(0, 7);
    if (effectiveMonthKey && effectiveMonthKey >= termMonthKey) return false;
  }

  if (emp.hiredAt && dateStr < emp.hiredAt) return false;
  if (emp.firedAt && dateStr > emp.firedAt) return false;
  if (effectiveMonthKey !== undefined && dayIdx !== undefined) {
    const shift = emp.shifts?.[effectiveMonthKey]?.[dayIdx];
    if (shift === 'N/A') return false;
  }
  return true;
}

/**
 * Returns all fixed Brazilian national holidays for a given year.
 */
export function getNationalHolidays(year: number): Holiday[] {
  // Easter Sunday calculation (Anonymous Gregorian algorithm)
  const easterDate = (y: number): Date => {
    const a = y % 19;
    const b = Math.floor(y / 100);
    const c = y % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31) - 1; // 0-indexed
    const day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(y, month, day);
  };

  const addDays = (date: Date, days: number): Date => {
    const d = new Date(date);
    d.setDate(d.getDate() + days);
    return d;
  };

  const fmt = (d: Date): string =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  const easter = easterDate(year);
  const goodFriday = addDays(easter, -2);

  const fixed: Array<Omit<Holiday, 'id'>> = [
    { date: `${year}-01-01`, name: 'Confraternização Universal', type: 'national', recurring: false },
    { date: fmt(goodFriday), name: 'Paixão de Cristo',           type: 'national', recurring: false },
    { date: `${year}-04-21`, name: 'Tiradentes',                 type: 'national', recurring: false },
    { date: `${year}-05-01`, name: 'Dia do Trabalho',            type: 'national', recurring: false },
    { date: `${year}-09-07`, name: 'Independência',              type: 'national', recurring: false },
    { date: `${year}-10-12`, name: 'N. Sra. Aparecida',          type: 'national', recurring: false },
    { date: `${year}-11-02`, name: 'Finados',                    type: 'national', recurring: false },
    { date: `${year}-11-15`, name: 'Proclamação da República',   type: 'national', recurring: false },
    { date: `${year}-11-20`, name: 'Dia da Consciência Negra',   type: 'national', recurring: false },
    { date: `${year}-12-25`, name: 'Natal',                      type: 'national', recurring: false },
  ];

  return fixed.map((h, i) => ({ ...h, id: `national-${year}-${i}` }));
}

/**
 * Retorna um mapa YYYY-MM-DD -> motivo para datas em que lojas/quiosques de shopping no RJ não abrem:
 * - 01/01 (Confraternização Universal / Ano Novo)
 * - Terça-feira de Carnaval (47 dias antes da Páscoa — feriado estadual RJ)
 * - Dia do Comerciário RJ (3ª segunda-feira de outubro ou data customizada com "Comerciário" no nome)
 * - 25/12 (Natal)
 */
export function getStoreClosedDatesForYear(
  year: number,
  customHolidays: Holiday[] = [],
  deletedNationalHolidays: string[] = []
): Map<string, string> {
  const map = new Map<string, string>();

  const easterDate = (y: number): Date => {
    const a = y % 19;
    const b = Math.floor(y / 100);
    const c = y % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31) - 1;
    const day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(y, month, day);
  };

  const fmt = (d: Date): string =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  // 1. 1º de Janeiro (Ano Novo) e 25 de Dezembro (Natal) são fechamentos obrigatórios de shopping/varejo,
  // mesmo que o feriado nacional tenha sido editado ou ocultado da lista de feriados trabalhados (FF).
  map.set(`${year}-01-01`, 'Ano Novo (Loja Fechada)');
  map.set(`${year}-12-25`, 'Natal (Loja Fechada)');

  // 1b. Qualquer feriado customizado cujo título indique explicitamente "Loja Fechada" / "Fechada"
  customHolidays.forEach(h => {
    if (!h?.date?.startsWith(`${year}-`)) return;
    const normName = (h.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (normName.includes('loja fechada') || normName.includes('fechada') || normName.includes('natal') || normName.includes('ano novo')) {
      map.set(h.date, `${h.name} (Loja Fechada)`);
    }
  });

  // 2. Terça-feira de Carnaval (47 dias antes do Domingo de Páscoa)
  const carnivalTuesday = easterDate(year);
  carnivalTuesday.setDate(carnivalTuesday.getDate() - 47);
  map.set(fmt(carnivalTuesday), 'Terça-feira de Carnaval (Loja Fechada - RJ)');

  // 3. Dia do Comerciário: usa feriado customizado se houver ("Comerciário"), senão 3ª segunda-feira de outubro
  const customComerciario = customHolidays.find(
    h =>
      h.date?.startsWith(`${year}-`) &&
      (h.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes('comerciario')
  );
  if (customComerciario) {
    map.set(customComerciario.date, `${customComerciario.name} (Loja Fechada)`);
  } else {
    // 3ª segunda-feira de outubro (month = 9)
    let mondays = 0;
    for (let day = 1; day <= 31; day++) {
      const dt = new Date(year, 9, day);
      if (dt.getDay() === 1) {
        mondays++;
        if (mondays === 3) {
          map.set(fmt(dt), 'Dia do Comerciário RJ (Loja Fechada)');
          break;
        }
      }
    }
  }

  return map;
}

export function isStoreClosedDate(
  dateStr: string,
  year: number,
  customHolidays: Holiday[] = [],
  deletedNationalHolidays: string[] = []
): boolean {
  return getStoreClosedDatesForYear(year, customHolidays, deletedNationalHolidays).has(dateStr);
}

export function getStoreClosedReason(
  dateStr: string,
  year: number,
  customHolidays: Holiday[] = [],
  deletedNationalHolidays: string[] = []
): string | null {
  return getStoreClosedDatesForYear(year, customHolidays, deletedNationalHolidays).get(dateStr) || null;
}

/**
 * Combina as datas oficiais de Loja Fechada do ano com quaisquer dias do mês em que a equipe ativa
 * já esteja marcada majoritariamente com 'LF' na grade (ex.: fechamento manual, inventário ou balanço),
 * impedindo que recálculos ou otimizações revertam 'LF' para 'T'.
 */
export function getEffectiveStoreClosedDates(
  year: number,
  month: number,
  employees: Employee[],
  customHolidays: Holiday[] = [],
  deletedNationalHolidays: string[] = []
): Map<string, string> {
  const map = getStoreClosedDatesForYear(year, customHolidays, deletedNationalHolidays);
  const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  for (let d = 0; d < daysInMonth; d++) {
    const dateStr = `${monthKey}-${String(d + 1).padStart(2, '0')}`;
    if (map.has(dateStr)) continue;

    let activeCount = 0;
    let lfCount = 0;
    let workingCount = 0;

    for (const emp of employees) {
      if (!emp || emp.status !== 'active' || isEmployeeHiddenInMonth(emp, monthKey)) continue;
      if ((emp.hiredAt && dateStr < emp.hiredAt) || (emp.firedAt && dateStr > emp.firedAt)) continue;
      const row = emp.shifts?.[monthKey];
      if (!row || row.length <= d) continue;
      const s = row[d];
      if (s === 'N/A') continue;
      activeCount++;
      if (s === 'LF') lfCount++;
      else if (s === 'T' || ['P1', 'PC', 'P2', 'P3', 'P4', 'ESTQ', 'CX', 'REP', 'VEND', 'FISC', 'AP'].includes(s)) {
        workingCount++;
      }
    }

    if (activeCount > 0 && lfCount > 0 && (workingCount === 0 || lfCount >= Math.ceil(activeCount * 0.5))) {
      map.set(dateStr, 'Loja Fechada (LF)');
    }
  }

  return map;
}

/**
 * Returns a Set of "YYYY-MM-DD" holiday date strings for fast lookup.
 */
export function buildHolidaySet(
  year: number,
  customHolidays: Holiday[] = [],
  deletedNationalHolidays: string[] = []
): Set<string> {
  const nationals = getNationalHolidays(year).filter(h => !deletedNationalHolidays.includes(h.id));
  const allHolidays = [...nationals, ...customHolidays];
  return new Set(allHolidays.map(h => h.date).filter(Boolean));
}
