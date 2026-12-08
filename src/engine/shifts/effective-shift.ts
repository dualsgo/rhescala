/**
 * Turno efetivo, contagem de dias consecutivos e coerência de motivos.
 *
 * Este módulo é a fonte única de verdade para perguntas do tipo
 * "o colaborador trabalhou neste dia?" e "quantos dias seguidos ele
 * trabalhou?". Antes dele, cada tela respondia de um jeito: a grade
 * tratava dia ausente na matriz como 'T', a auditoria como 'F', a
 * detalhada contava 0 dias e os totais misturavam as duas leituras —
 * o que deixava um colaborador novo invisível para a auditoria CLT
 * (item 1), escondia violações depois da primeira (item 2) e
 * divergia totais da grade (item 3).
 *
 * Regras aplicadas aqui (itens 2, 4 e 5):
 * - Só 'T' (e códigos táticos legados de trabalho) contam como dia
 *   trabalhado. AT (atestado), C (curso) e todas as demais ausências
 *   (F, FF, LF, FE, DO, N/A) zeram/pausam o contador de dias
 *   consecutivos.
 * - Todas as sequências que violam o limite são reportadas, não só
 *   a primeira: uma violação por sequência infratora, no dia em que
 *   o limite é ultrapassado (o 7º dia no 6x1, o 6º no 5x2).
 * - O motivo (DecisionReason) exibido é sempre derivado do status
 *   efetivo: dia de trabalho tem motivo de trabalho, dia de folga/
 *   ausência tem motivo de folga/ausência — nunca o contrário.
 */

import { DecisionReason, Employee, ShiftType } from '../../../types';
import { isEmployeeActiveInMonth } from '../config/schedule-constants';
import { isRestShift, isWorkingShift, resolveEffectiveShift } from './shift-predicates';

/** Motivos que só fazem sentido em dia de folga/ausência (não-trabalho). */
export const REST_DECISION_REASONS: readonly DecisionReason[] = [
  'LEGAL_IMMUTABLE',
  'SUNDAY_ROTATION_OFF',
  'CLT_MAX_STREAK_GUARD',
  'PREFERRED_DAY_OFF',
  'PRE_SUNDAY_GUARD',
  'PEAK_DAY_SHIFTED',
  'PEAK_PREFERENCE_DISPLACED',
  'FIVE_BY_TWO_VARIABLE_OFF',
  'GUIDELINE_COVERAGE_REBALANCED',
];

/**
 * Retorna os turnos efetivos de um colaborador em todos os dias de um mês,
 * aplicando a precedência de `resolveEffectiveShift` (vigência, atestado,
 * férias, aniversário; dia ausente na matriz = 'T').
 */
export function getEffectiveShiftsForMonth(
  emp: Employee,
  year: number,
  month: number // 0-indexed
): ShiftType[] {
  const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const result: ShiftType[] = [];
  for (let dayIdx = 0; dayIdx < daysInMonth; dayIdx++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(dayIdx + 1).padStart(2, '0')}`;
    result.push(resolveEffectiveShift(emp, dateStr, monthKey, dayIdx) as ShiftType);
  }
  return result;
}

export interface WorkStreakViolation {
  /** Índice (0-based) do dia em que o limite foi ultrapassado (7º dia no 6x1). */
  dayIdx: number;
  /** Índice (0-based) do primeiro dia da sequência infratora neste mês (0 se começou no mês anterior). */
  streakStartIdx: number;
  /** A sequência começou no mês anterior (carryover do streak). */
  startedInPrevMonth: boolean;
  /** Quantos dias seguidos de trabalho havia no dia da violação. */
  runLength: number;
}

export interface WorkStreakComputation {
  /** Contagem de dias seguidos de trabalho ao fim de cada dia (0 nos dias de descanso). */
  streaks: number[];
  /** Uma violação por sequência que ultrapassou o limite — nunca só a primeira do mês. */
  violations: WorkStreakViolation[];
}

/**
 * Calcula, dia a dia, os dias consecutivos de trabalho e todas as violações
 * do limite. `maxStreak` pode ser fixo (6 ou 5) ou uma função por dia, para
 * jornadas que mudam no meio do mês (ex.: transição 6x1 -> 5x2 em 16/12/2026).
 * AT, C e qualquer ausência zeram o contador (ver `isWorkingShift`).
 */
export function computeWorkStreaks(
  effectiveShifts: readonly (ShiftType | string | undefined | null)[],
  prevStreak: number = 0,
  maxStreak: number | ((dayIdx: number) => number) = 6
): WorkStreakComputation {
  const streaks: number[] = [];
  const violations: WorkStreakViolation[] = [];
  let run = Math.max(0, prevStreak);
  let runStartIdx = 0;
  let startedInPrevMonth = run > 0;
  let reportedForRun = false;

  for (let i = 0; i < effectiveShifts.length; i++) {
    if (isWorkingShift(effectiveShifts[i])) {
      if (run === 0) {
        runStartIdx = i;
        startedInPrevMonth = false;
        reportedForRun = false;
      }
      run++;
      streaks.push(run);
      const limit = typeof maxStreak === 'function' ? maxStreak(i) : maxStreak;
      if (run > limit && !reportedForRun) {
        violations.push({
          dayIdx: i,
          streakStartIdx: runStartIdx,
          startedInPrevMonth,
          runLength: run,
        });
        reportedForRun = true;
      }
    } else {
      run = 0;
      streaks.push(0);
    }
  }

  return { streaks, violations };
}

/** Atalho: só as violações de dias consecutivos de um mês. */
export function detectConsecutiveWorkViolations(
  effectiveShifts: readonly (ShiftType | string | undefined | null)[],
  prevStreak: number = 0,
  maxStreak: number | ((dayIdx: number) => number) = 6
): WorkStreakViolation[] {
  return computeWorkStreaks(effectiveShifts, prevStreak, maxStreak).violations;
}

/**
 * Deriva o motivo coerente com o status efetivo da célula:
 * - dia trabalhado -> 'REGULAR_WORK' (qualquer motivo de folga gravado é descartado);
 * - FE/AT/C/DO/LF/N/A -> 'LEGAL_IMMUTABLE' (bloqueio legal);
 * - F/FF -> mantém o motivo de folga gravado quando ele é um motivo de folga
 *   válido; caso contrário usa 'PREFERRED_DAY_OFF' como padrão neutro.
 * O motivo gravado nunca é exibido/persistido contradizendo o status.
 */
export function resolveDecisionReason(
  shift: ShiftType | string | undefined | null,
  storedReason?: DecisionReason | null
): DecisionReason {
  if (isWorkingShift(shift)) return 'REGULAR_WORK';
  if (
    shift === 'FE' ||
    shift === 'AT' ||
    shift === 'C' ||
    shift === 'DO' ||
    shift === 'LF' ||
    shift === 'N/A'
  ) {
    return 'LEGAL_IMMUTABLE';
  }
  if (storedReason && (REST_DECISION_REASONS as readonly DecisionReason[]).includes(storedReason)) {
    return storedReason;
  }
  return 'PREFERRED_DAY_OFF';
}

/**
 * Normaliza os motivos de um mês inteiro contra os turnos efetivos,
 * preservando os motivos de folga válidos já gravados e corrigindo só
 * os contraditórios (ex.: 'REGULAR_WORK' num dia de folga, ou motivo de
 * folga num dia de trabalho). Dias sem motivo gravado continuam sem
 * motivo — nada é inventado. Não apaga histórico: só reescreve o rótulo
 * do motivo, nunca o turno.
 */
export function normalizeDecisionReasonsForMonth(
  effectiveShifts: readonly (ShiftType | string | undefined | null)[],
  storedReasons?: Record<number, DecisionReason> | null
): { reasons: Record<number, DecisionReason>; changed: boolean } {
  const reasons: Record<number, DecisionReason> = { ...(storedReasons || {}) };
  let changed = false;
  for (const key of Object.keys(reasons)) {
    const i = Number(key);
    const resolved = resolveDecisionReason(effectiveShifts[i], reasons[i]);
    if (reasons[i] !== resolved) {
      reasons[i] = resolved;
      changed = true;
    }
  }
  return { reasons, changed };
}

/**
 * Quantos colaboradores ativos no mês estão trabalhando num dia, contados
 * a partir da MESMA fonte da grade (turno efetivo via `resolveEffectiveShift`).
 * Cabeçalho da grade, rodapé, subtotais por grupo, resumo do dia e
 * auditoria devem usar este contador — nunca uma matriz crua com fallback
 * próprio — para que os totais nunca divirjam do que a grade exibe.
 */
export function countWorkingOnDay(
  employees: readonly Employee[],
  year: number,
  month: number, // 0-indexed
  dayIdx: number // 0-indexed
): number {
  const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;
  const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(dayIdx + 1).padStart(2, '0')}`;
  let total = 0;
  for (const emp of employees) {
    if (!isEmployeeActiveInMonth(emp, year, month)) continue;
    if (isWorkingShift(resolveEffectiveShift(emp, dateStr, monthKey, dayIdx))) total++;
  }
  return total;
}

export { isRestShift };
