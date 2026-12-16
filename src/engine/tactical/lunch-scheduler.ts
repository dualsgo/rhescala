import { DEFAULT_JORNADA_SETTINGS } from '../config/schedule-constants';
import { JornadaSettings } from '../../../types';
import { getShiftClassification } from '../shifts/shift-predicates';

/**
 * Funções operacionais reconhecidas na loja.
 * O antigo 'Repositor' é mapeado para a função atual 'Apoio'.
 */
export type OperationalRole = 'Caixa' | 'Vendas' | 'Pacote' | 'Apoio' | 'Estoque' | 'Fiscal' | 'Outro';

/**
 * Normaliza e resolve a função operacional do colaborador a partir de seus dados.
 */
export function resolveOperationalRole(m: any, options?: { roles?: Record<string, string> }): OperationalRole {
  if (!m) return 'Outro';

  const explicit = options?.roles?.[m.id];
  const candidateStr = explicit || m.funcao || m.role || m.operationalRole || m.cargo || '';
  const raw = String(candidateStr).trim().toLowerCase();

  if (raw.includes('caixa')) return 'Caixa';
  if (raw.includes('venda')) return 'Vendas';
  if (raw.includes('pacote')) return 'Pacote';
  if (raw.includes('apoio') || raw.includes('reposit') || raw.includes('reposi')) return 'Apoio';
  if (raw.includes('estoq')) return 'Estoque';
  if (raw.includes('fisc')) return 'Fiscal';

  if (m.cargo === 'Estoquista') return 'Estoque';

  return 'Outro';
}

/**
 * Representação interna de alocação de almoço com intervalo temporal real em minutos.
 */
export interface LunchAllocation {
  member: any;
  employeeId?: string;
  employeeName?: string;
  index: number;
  timeStr: string;
  lunchSlot?: string;
  startMinutes: number;
  endMinutes: number;
  durationMinutes: number;
  classification: 'Abertura' | 'Intermediário' | 'Fechamento' | 'N/A';
  role: OperationalRole;
  isFixed?: boolean;
  coveredByEmployeeId?: string;
  coveredByEmployeeName?: string;
  coveringCashierTime?: string;
  isCoveringCashier?: boolean;
  coveringEmployeeId?: string;
}

export type DetailedLunchAssignment = LunchAllocation;

/**
 * Converte string de período de trabalho para minutos a partir da meia-noite [startMin, endMin].
 */
export function parseWorkPeriodMinutes(
  periodStr: string,
  fallbackStartHour: number = 10,
  fallbackDurationHours: number = 8.4
): { startMin: number; endMin: number } {
  if (periodStr) {
    const rangeMatch = String(periodStr).match(/(\d{1,2})(?:[h:](\d{2}))?\s*(?:às|-)\s*(\d{1,2})(?:[h:](\d{2}))?/i);
    if (rangeMatch) {
      const sH = parseInt(rangeMatch[1], 10);
      const sM = rangeMatch[2] ? parseInt(rangeMatch[2], 10) : 0;
      const eH = parseInt(rangeMatch[3], 10);
      const eM = rangeMatch[4] ? parseInt(rangeMatch[4], 10) : 0;
      return {
        startMin: sH * 60 + sM,
        endMin: eH * 60 + eM,
      };
    }
    const singleMatch = String(periodStr).match(/^(\d{1,2})(?:[h:](\d{2}))?/i);
    if (singleMatch) {
      const sH = parseInt(singleMatch[1], 10);
      const sM = singleMatch[2] ? parseInt(singleMatch[2], 10) : 0;
      return {
        startMin: sH * 60 + sM,
        endMin: Math.round(sH * 60 + sM + fallbackDurationHours * 60),
      };
    }
  }
  return {
    startMin: fallbackStartHour * 60,
    endMin: Math.round((fallbackStartHour + fallbackDurationHours) * 60),
  };
}

/**
 * Formata minutos em string amigável de horário (ex: 810 -> "13h30").
 */
export function formatLunchMinutes(startMin: number, durationMin: number, isHoliday: boolean): string {
  const h = Math.floor(startMin / 60);
  const m = startMin % 60;
  const timeStr = `${h}h${m === 0 ? '' : (m < 10 ? '0' + m : m)}`;
  if (isHoliday && durationMin === 15) {
    return `${timeStr} (15 min)`;
  }
  return timeStr;
}

function extractHourString(m: any, options?: { monthKey?: string; dayIdx?: number }): string {
  if (!m) return '';
  if (m.hour) return String(m.hour);
  if (options?.monthKey && options?.dayIdx !== undefined && m.dailyHours?.[options.monthKey]?.[options.dayIdx]) {
    return String(m.dailyHours[options.monthKey][options.dayIdx]);
  }
  if (m.workPeriod) return String(m.workPeriod);
  return '';
}

export const PROPORTIONAL_LUNCH_SLOTS = ['13h', '14h', '15h', '16h', '17h'] as const;
export const PROPORTIONAL_LUNCH_MINUTES = [13 * 60, 14 * 60, 15 * 60, 16 * 60, 17 * 60] as const;
export const PROPORTIONAL_LUNCH_WEIGHTS = [0.125, 0.25, 0.25, 0.25, 0.125] as const;

/**
 * Divide `total` colaboradores nos 5 horários fixos (13h, 14h, 15h, 16h, 17h)
 * seguindo a proporção 12,5% / 25% / 25% / 25% / 12,5% via método do maior resto.
 */
export function computeProportionalLunchCounts(total: number): [number, number, number, number, number] {
  const counts: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  if (total <= 0) return counts;

  const exact = PROPORTIONAL_LUNCH_WEIGHTS.map(w => total * w);
  let assigned = 0;
  for (let i = 0; i < 5; i++) {
    counts[i] = Math.floor(exact[i]);
    assigned += counts[i];
  }

  const remainder = total - assigned;
  // Desempate favorece os slots centrais (14h, 15h, 16h) antes das pontas (13h, 17h)
  const tiePriority = [1, 2, 3, 0, 4];
  const order = [0, 1, 2, 3, 4].sort((a, b) => {
    const remDiff = (exact[b] - counts[b]) - (exact[a] - counts[a]);
    if (Math.abs(remDiff) > 1e-9) return remDiff;
    return tiePriority.indexOf(a) - tiePriority.indexOf(b);
  });

  for (let i = 0; i < remainder; i++) {
    counts[order[i % 5]]++;
  }

  return counts;
}

function interleaveCashiers<T extends { isCaixa: boolean; name: string; startMin: number }>(group: T[]): T[] {
  const sorted = [...group].sort((a, b) => a.startMin - b.startMin || a.name.localeCompare(b.name));
  const cashiers = sorted.filter(c => c.isCaixa);
  const others = sorted.filter(c => !c.isCaixa);
  if (cashiers.length <= 1 || others.length === 0) return sorted;

  const result: T[] = [];
  const step = Math.max(1, Math.floor(others.length / cashiers.length));
  let cIdx = 0;
  let oIdx = 0;
  while (cIdx < cashiers.length || oIdx < others.length) {
    if (cIdx < cashiers.length) {
      result.push(cashiers[cIdx++]);
    }
    for (let k = 0; k < step && oIdx < others.length; k++) {
      result.push(others[oIdx++]);
    }
  }
  return result;
}

/**
 * Motor central de cálculo detalhado de almoços da equipe do dia.
 * Regra oficial:
 * - Feriados: não exibe/escala almoço (pausa de 15 min organizada 1 por vez pela equipe).
 * - Jovem Aprendiz: fora da conta proporcional (horário fixo 12h45 / 15 min).
 * - Demais colaboradores presentes: distribuídos nos 5 horários (13h, 14h, 15h, 16h, 17h)
 *   na proporção 12,5% / 25% / 25% / 25% / 12,5%, com Abertura nos horários mais cedo
 *   e Fechamento nos mais tarde.
 */
export function calculateDetailedLunches(
  members: any[],
  isHoliday: boolean,
  isSunday: boolean,
  isOpeningHint?: boolean,
  settings: JornadaSettings = DEFAULT_JORNADA_SETTINGS,
  options?: {
    roles?: Record<string, string>;
    monthKey?: string;
    dayIdx?: number;
  }
): LunchAllocation[] {
  if (!members || members.length === 0) return [];

  const apprenticeSlot = settings?.lunchRules?.apprentice || '12h45';
  const apprenticeStartMin = parseWorkPeriodMinutes(apprenticeSlot, 12, 0.25).startMin;

  interface Candidate {
    member: any;
    index: number;
    id: string;
    name: string;
    role: OperationalRole;
    isCaixa: boolean;
    isApprentice: boolean;
    startMin: number;
    classification: 'Abertura' | 'Intermediário' | 'Fechamento' | 'N/A';
    durationMin: number;
    fixedTimeStr?: string;
    allocatedStartMin?: number;
    allocatedEndMin?: number;
  }

  const normalized: Candidate[] = members.map((m, idx) => {
    const role = resolveOperationalRole(m, options);
    const cargo = String(m?.cargo || m?.role || '').toLowerCase();
    const isApprentice = Boolean(m?.isYoungApprentice || cargo.includes('aprendiz'));
    const hourStr = extractHourString(m, options);
    const parsed = parseWorkPeriodMinutes(hourStr, isOpeningHint === false ? 12 : 10, 8.4);

    let classification: 'Abertura' | 'Intermediário' | 'Fechamento' | 'N/A' = 'Abertura';
    if (m?.shiftName === 'Abertura' || m?.shiftName === 'Intermediário' || m?.shiftName === 'Fechamento') {
      classification = m.shiftName;
    } else if (hourStr) {
      const cls = getShiftClassification(hourStr, isSunday, settings);
      classification = cls === 'N/A' ? (isOpeningHint === false ? 'Fechamento' : 'Abertura') : cls;
    } else if (isOpeningHint === false) {
      classification = 'Fechamento';
    }

    return {
      member: m,
      index: idx,
      id: String(m?.id || idx),
      name: String(m?.name || m?.firstName || ''),
      role,
      isCaixa: role === 'Caixa',
      isApprentice,
      startMin: parsed.startMin,
      classification,
      durationMin: isApprentice ? 15 : 60,
    };
  });

  // Em feriados não há escala de almoço (pausa de 15 min organizada 1 por vez pela equipe)
  if (isHoliday) {
    return normalized.map(c => ({
      member: c.member,
      employeeId: c.member?.id || '',
      employeeName: c.member?.name || '',
      index: c.index,
      timeStr: '',
      lunchSlot: '',
      startMinutes: 0,
      endMinutes: 0,
      durationMinutes: 15,
      classification: c.classification,
      role: c.role,
      isFixed: false,
    }));
  }

  const eligible: Candidate[] = [];
  for (const cand of normalized) {
    if (cand.isApprentice) {
      cand.fixedTimeStr = apprenticeSlot;
      cand.allocatedStartMin = apprenticeStartMin;
      cand.allocatedEndMin = apprenticeStartMin + 15;
    } else {
      eligible.push(cand);
    }
  }

  const abertura = interleaveCashiers(eligible.filter(c => c.classification === 'Abertura'));
  const intermediario = interleaveCashiers(eligible.filter(c => c.classification === 'Intermediário'));
  const fechamento = interleaveCashiers(eligible.filter(c => c.classification !== 'Abertura' && c.classification !== 'Intermediário'));

  const orderedEligible = [...abertura, ...intermediario, ...fechamento];
  const counts = computeProportionalLunchCounts(orderedEligible.length);

  let cursor = 0;
  for (let slotIdx = 0; slotIdx < PROPORTIONAL_LUNCH_SLOTS.length; slotIdx++) {
    const slotCount = counts[slotIdx];
    const slotMin = PROPORTIONAL_LUNCH_MINUTES[slotIdx];
    const slotLabel = PROPORTIONAL_LUNCH_SLOTS[slotIdx];
    for (let k = 0; k < slotCount && cursor < orderedEligible.length; k++) {
      const cand = orderedEligible[cursor++];
      // Garante que nunca aloque almoço antes de 1h após o início real da jornada do colaborador
      let finalIdx = slotIdx;
      while (finalIdx < PROPORTIONAL_LUNCH_MINUTES.length - 1 && PROPORTIONAL_LUNCH_MINUTES[finalIdx] < cand.startMin + 60) {
        finalIdx++;
      }
      const chosenMin = PROPORTIONAL_LUNCH_MINUTES[finalIdx];
      const chosenLabel = PROPORTIONAL_LUNCH_SLOTS[finalIdx];
      cand.allocatedStartMin = chosenMin;
      cand.allocatedEndMin = chosenMin + 60;
      cand.fixedTimeStr = chosenLabel;
    }
  }

  return normalized.map(c => {
    const start = c.allocatedStartMin ?? PROPORTIONAL_LUNCH_MINUTES[0];
    const end = c.allocatedEndMin ?? (start + c.durationMin);
    const timeStr = c.fixedTimeStr || formatLunchMinutes(start, c.durationMin, false);

    return {
      member: c.member,
      employeeId: c.member?.id || '',
      employeeName: c.member?.name || '',
      index: c.index,
      timeStr,
      lunchSlot: timeStr,
      startMinutes: start,
      endMinutes: end,
      durationMinutes: c.durationMin,
      classification: c.classification,
      role: c.role,
      isFixed: Boolean(c.isApprentice),
    };
  });
}

/**
 * Assinatura principal de calculateLunches.
 * Retorna um array de strings com os horários de almoço formatados (ou '' em feriados).
 */
export function calculateLunches(
  members: any[],
  isHoliday: boolean,
  isSunday: boolean,
  isOpening?: boolean,
  settings: JornadaSettings = DEFAULT_JORNADA_SETTINGS,
  options?: {
    roles?: Record<string, string>;
    monthKey?: string;
    dayIdx?: number;
  }
): string[] {
  if (!members || members.length === 0) return [];
  const detailed = calculateDetailedLunches(members, isHoliday, isSunday, isOpening, settings, options);
  return detailed.map(d => d.timeStr);
}
