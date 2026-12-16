import { JornadaSettings } from '../../../types';
import { DEFAULT_JORNADA_SETTINGS } from '../config/schedule-constants';
import { calculateDetailedLunches } from './lunch-scheduler';

export interface ModulatorLunchInput {
  id: string;
  name?: string;
  firstName?: string;
  hour?: string;
  shiftName?: string;
  pos?: string;
  cargo?: string;
  role?: string;
  isYoungApprentice?: boolean;
}

export interface ModulatorLunchSummary {
  aberturaSalonCount: number;
  aberturaAt12: number;
  aberturaAt13: number;
  aberturaAt14: number;
  fechamentoAt15: number;
  fechamentoAt16: number;
  fechamentoAt17: number;
  apprenticeCount: number;
  estoquistaCount: number;
}

export interface ModulatorLunchResult {
  lunchesById: Record<string, string>;
  summary: ModulatorLunchSummary;
}

function isApprenticeMember(m: ModulatorLunchInput): boolean {
  const cargo = (m.cargo || m.role || '').toLowerCase();
  return Boolean(m.isYoungApprentice || cargo.includes('aprendiz'));
}

function isEstoquistaMember(m: ModulatorLunchInput): boolean {
  const pos = (m.pos || '').toLowerCase();
  const cargo = (m.cargo || m.role || '').toLowerCase();
  return pos === 'estoque' || cargo.includes('estoq');
}

/**
 * Motor determinístico de escalonamento de almoços do Modulador da Escala Diária:
 * - Feriado: não exibe nem escala almoço (pausa de 15 min organizada 1 por vez pela equipe).
 * - Jovem Aprendiz: horário fixo 12h45 (ou settings.lunchRules.apprentice), fora da conta proporcional.
 * - Demais colaboradores: distribuição proporcional 12,5% / 25% / 25% / 25% / 12,5%
 *   nos 5 horários 13h, 14h, 15h, 16h e 17h (Abertura nos mais cedo, Fechamento nos mais tarde).
 */
export function modulateDailyLunches(
  members: ModulatorLunchInput[],
  options?: {
    isHoliday?: boolean;
    isSunday?: boolean;
    jornadaSettings?: JornadaSettings;
  }
): ModulatorLunchResult {
  const isHoliday = Boolean(options?.isHoliday);
  const isSunday = Boolean(options?.isSunday);
  const settings = options?.jornadaSettings || DEFAULT_JORNADA_SETTINGS;

  const lunchesById: Record<string, string> = {};
  const summary: ModulatorLunchSummary = {
    aberturaSalonCount: 0,
    aberturaAt12: 0,
    aberturaAt13: 0,
    aberturaAt14: 0,
    fechamentoAt15: 0,
    fechamentoAt16: 0,
    fechamentoAt17: 0,
    apprenticeCount: 0,
    estoquistaCount: 0,
  };

  if (!members || members.length === 0) {
    return { lunchesById, summary };
  }

  for (const m of members) {
    if (isApprenticeMember(m)) summary.apprenticeCount++;
    if (isEstoquistaMember(m)) summary.estoquistaCount++;
  }

  if (isHoliday) {
    // Em feriados não há escala de almoço (pausa de 15 min, 1 pessoa por vez)
    members.forEach(m => {
      lunchesById[m.id] = '';
    });
    return { lunchesById, summary };
  }

  const detailed = calculateDetailedLunches(members, false, isSunday, undefined, settings);
  detailed.forEach((alloc, idx) => {
    const m = members[idx];
    if (!m) return;
    lunchesById[m.id] = alloc.timeStr;
    if (alloc.classification === 'Abertura' && !isApprenticeMember(m)) {
      summary.aberturaSalonCount++;
    }
    if (alloc.timeStr === '13h') summary.aberturaAt13++;
    else if (alloc.timeStr === '14h') summary.aberturaAt14++;
    else if (alloc.timeStr === '15h') summary.fechamentoAt15++;
    else if (alloc.timeStr === '16h') summary.fechamentoAt16++;
    else if (alloc.timeStr === '17h') summary.fechamentoAt17++;
  });

  return { lunchesById, summary };
}
