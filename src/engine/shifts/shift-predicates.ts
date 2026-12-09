import { DEFAULT_JORNADA_SETTINGS } from '../config/schedule-constants';
import { Employee, JornadaSettings } from '../../../types';
import { isEmployeeOnAtestado } from '../../utils/atestado';
import { addDaysToISODate } from '../../utils/date';

export const WORKING_TACTICAL_CODES = [
  'P1', 'PC', 'P2', 'P3', 'P4', 'ESTQ',
  'CX', 'REP', 'VEND', 'FISC', 'AP'
] as const;

/**
 * Predicado puro e leve que determina se um código de escala representa um dia trabalhado em loja.
 * Retorna true para 'T' e posições/funções correlatas ('P1'..'P4', 'PC', 'ESTQ', 'CX', 'REP', 'VEND', 'FISC', 'AP').
 * Retorna false para folgas ('F', 'DO'), feriados folga ('FF'), afastamentos ('FE', 'AT', 'N/A') ou curso ('C').
 */
export function isWorkingShift(s: string | undefined | null): boolean {
  if (!s) return false;
  if (s === 'T') return true;
  return (WORKING_TACTICAL_CODES as readonly string[]).includes(s);
}

/**
 * Predicado inverso de `isWorkingShift`: true para todo código que representa
 * um dia em que o colaborador NÃO trabalhou na loja — folgas ('F', 'FF'),
 * loja fechada ('LF'), férias ('FE'), atestado ('AT'), curso ('C'),
 * day off ('DO') e fora de vigência ('N/A').
 * AT e C são ausências: nunca contam como dia trabalhado no contador de
 * dias consecutivos nem como presença na loja. `undefined`/vazio retorna
 * false (código desconhecido, não ausência confirmada).
 */
export function isRestShift(s: string | undefined | null): boolean {
  if (!s) return false;
  return !isWorkingShift(s);
}

/**
 * Verifica se a data informada é o aniversário do colaborador (comparação MM-DD).
 */
function isBirthdayOnDate(
  emp: Pick<Employee, 'birthday'> | undefined | null,
  dateStr: string
): boolean {
  if (!emp?.birthday) return false;
  const empMD = emp.birthday.length > 5 ? emp.birthday.substring(5) : emp.birthday;
  const dateMD = dateStr.length > 5 ? dateStr.substring(5) : dateStr;
  return empMD === dateMD;
}

/**
 * Resolve o código de turno efetivo do colaborador em uma data específica,
 * aplicando a mesma precedência visual da grade mensal:
 * 1. Fora da vigência contratual (hiredAt / firedAt) -> 'N/A'
 * 2. Período de atestado médico (atestadoStart..atestadoEnd) -> 'AT'
 * 3. Período de férias (vacationStart..vacationEnd; sem vacationEnd, 30 dias
 *    corridos a partir do início) -> 'FE'
 * 4. Aniversário -> 'DO' (day off legal, mesma precedência de getLegalOverride)
 * 5. Turno gravado na matriz mensal (com fallback para 'T' se vazio)
 *
 * Esta é a ÚNICA fonte de verdade para o turno efetivo de um dia: grade,
 * totais, resumo, auditoria e contadores de dias consecutivos devem usá-la,
 * em vez de reimplementar a precedência (ou de ler a matriz crua, que trata
 * dia ausente ora como 'T', ora como 'F' conforme o lugar).
 */
export function resolveEffectiveShift(
  emp: Pick<Employee, 'shifts' | 'hiredAt' | 'firedAt' | 'atestadoStart' | 'atestadoEnd' | 'atestados' | 'vacationStart' | 'vacationEnd' | 'birthday'>,
  dateStr: string,
  monthKey: string,
  dayIdx: number
): string {
  let rawShift: string = emp.shifts?.[monthKey]?.[dayIdx] || 'T';
  if (emp.hiredAt && dateStr < emp.hiredAt) {
    rawShift = 'N/A';
  } else if (emp.firedAt && dateStr > emp.firedAt) {
    rawShift = 'N/A';
  } else if (isEmployeeOnAtestado(emp, dateStr)) {
    rawShift = 'AT';
  } else if (emp.vacationStart && emp.vacationEnd && dateStr >= emp.vacationStart && dateStr <= emp.vacationEnd) {
    rawShift = 'FE';
  } else if (emp.vacationStart && !emp.vacationEnd && dateStr >= emp.vacationStart && dateStr <= addDaysToISODate(emp.vacationStart, 29)) {
    rawShift = 'FE';
  } else if (isBirthdayOnDate(emp, dateStr)) {
    rawShift = 'DO';
  }
  return rawShift;
}

/**
 * Classifica a faixa horária informada no turno correspondente de loja:
 * - 'Abertura': entrada pela manhã (ex: 10h às 18h20, ou entrada <= 12h aos domingos)
 * - 'Intermediário': entrada no meio do dia (ex: 12h às 20h20)
 * - 'Fechamento': encerramento (13h40 às 22h até 15/12/2026; 12h36 às 22h
 *   na jornada 8h24 de 16/12/2026 — identificado pela saída às 22h)
 * - 'N/A': folga ou ausência de horário
 */
export function getShiftClassification(
  hourRange: string,
  isSunday?: boolean,
  settings: JornadaSettings = DEFAULT_JORNADA_SETTINGS
): 'Abertura' | 'Intermediário' | 'Fechamento' | 'N/A' {
  if (!hourRange || hourRange === 'OFF' || hourRange === 'FOLGA') return 'N/A';

  // Aprendiz é sempre considerado 'Abertura' para posicionamento tático
  if (settings.shiftHours.apprentice.includes(hourRange)) return 'Abertura';

  const match = hourRange.match(/^(\d{1,2})[h:]/);
  if (!match) return 'Intermediário';
  const startHour = parseInt(match[1], 10);

  if (isSunday) {
    if (startHour <= 12) return 'Abertura';
    return 'Fechamento';
  }

  if (startHour <= 10) return 'Abertura';
  if (startHour >= 13) return 'Fechamento';
  // Jornada 8h24: fechamento entra 12h36 e sai 22h — sem isto cairia
  // em Intermediário e quebraria cobertura/modulador de almoço.
  const endMatch = hourRange.match(/às\s*(\d{1,2})[h:]/);
  if (endMatch && parseInt(endMatch[1], 10) >= 22) return 'Fechamento';
  return 'Intermediário';
}
