import { Employee, ShiftType } from '../../types';
import { PLACEHOLDER_EMPLOYEE_ID } from '../../constants';

export interface PontoDayEntry {
  tipo: string; // 'T' | 'F' | 'FF' | 'DO' | 'FE' | 'AT' | 'C' | 'LF' | 'N/A'
  label: string;
  detalhe?: string;
  inicio?: string; // HH:MM
  fim?: string; // HH:MM
  raw?: string;
}

export interface PontoEmployeeExport {
  id: string;
  matricula?: string;
  nome: string;
  jornada: '6x1' | '5x2';
  aprendiz: boolean;
  dias: Record<string, PontoDayEntry>; // Keyed by "DD/MM/YYYY" (formato SinergyRH)
}

export interface PontoExportPayload {
  system: 'rhescala-ponto';
  version: '1.0';
  exportedAt: string;
  periodo: {
    inicio: string; // DD/MM/YYYY
    fim: string; // DD/MM/YYYY
    inicioISO: string; // YYYY-MM-DD
    fimISO: string; // YYYY-MM-DD
    mesFechamento: string; // YYYY-MM
  };
  colaboradores: PontoEmployeeExport[];
}

export interface PayrollDayDescriptor {
  iso: string; // YYYY-MM-DD
  br: string; // DD/MM/YYYY
  monthKey: string; // YYYY-MM
  dayIdx: number; // 0-indexed day of month
}

/**
 * Retorna o mês de fechamento padrão (YYYY-MM) para a folha 16 -> 15.
 * Ex.: em 16/12/2026 retorna "2026-12" (período 16/11/2026 a 15/12/2026).
 */
export function getDefaultPayrollClosingMonth(now: Date = new Date()): string {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  return `${yyyy}-${mm}`;
}

/**
 * Gera a sequência completa de dias de uma folha de ponto:
 * do dia 16 do mês anterior até o dia 15 do mês de fechamento.
 */
export function getPayrollPeriodDates(closingYear: number, closingMonth: number): PayrollDayDescriptor[] {
  // closingMonth is 1-indexed (1..12)
  const prevYear = closingMonth === 1 ? closingYear - 1 : closingYear;
  const prevMonth = closingMonth === 1 ? 12 : closingMonth - 1;

  const daysInPrevMonth = new Date(prevYear, prevMonth, 0).getDate();
  const result: PayrollDayDescriptor[] = [];

  const prevMonthKey = `${prevYear}-${String(prevMonth).padStart(2, '0')}`;
  for (let d = 16; d <= daysInPrevMonth; d++) {
    const dd = String(d).padStart(2, '0');
    const mm = String(prevMonth).padStart(2, '0');
    result.push({
      iso: `${prevMonthKey}-${dd}`,
      br: `${dd}/${mm}/${prevYear}`,
      monthKey: prevMonthKey,
      dayIdx: d - 1,
    });
  }

  const currMonthKey = `${closingYear}-${String(closingMonth).padStart(2, '0')}`;
  for (let d = 1; d <= 15; d++) {
    const dd = String(d).padStart(2, '0');
    const mm = String(closingMonth).padStart(2, '0');
    result.push({
      iso: `${currMonthKey}-${dd}`,
      br: `${dd}/${mm}/${closingYear}`,
      monthKey: currMonthKey,
      dayIdx: d - 1,
    });
  }

  return result;
}

/**
 * Normaliza horários do Rhescala (ex.: "10h às 19h24", "12h36 às 22h", "10:00 - 18:20")
 * para `{ inicio: "HH:MM", fim: "HH:MM" }`.
 */
export function parseRhescalaHourRange(raw?: string | null): { inicio: string; fim: string } | null {
  if (!raw || typeof raw !== 'string') return null;
  const matches = Array.from(raw.matchAll(/(\d{1,2})(?:[:hH](\d{2})?)/g));
  const times: string[] = [];

  for (const m of matches) {
    const h = parseInt(m[1], 10);
    const min = m[2] !== undefined ? parseInt(m[2], 10) : 0;
    if (Number.isNaN(h) || Number.isNaN(min) || h < 0 || h > 23 || min < 0 || min > 59) continue;
    times.push(`${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`);
  }

  if (times.length < 2) return null;
  return { inicio: times[0], fim: times[times.length - 1] };
}

function classifyShiftEntry(
  shiftVal: ShiftType | string | undefined,
  rawHour: string | undefined
): PontoDayEntry {
  const code = (shiftVal || 'T').trim();

  if (code === 'F') return { tipo: 'F', label: 'Folga' };
  if (code === 'FF' || code.startsWith('FF ')) {
    return {
      tipo: 'FF',
      label: code === 'FF' ? 'Folga Feriado' : `Folga Feriado (${code})`,
      detalhe: code !== 'FF' ? code : undefined,
    };
  }
  if (code === 'DO') return { tipo: 'DO', label: 'Day Off (Aniversário)' };
  if (code === 'FE') return { tipo: 'FE', label: 'Férias' };
  if (code === 'AT') return { tipo: 'AT', label: 'Atestado Médico' };
  if (code === 'C') return { tipo: 'C', label: 'Curso (Aprendiz)' };
  if (code === 'LF') return { tipo: 'LF', label: 'Loja Fechada' };
  if (code === 'N/A') return { tipo: 'N/A', label: 'Fora de vigência' };

  const parsed = parseRhescalaHourRange(rawHour);
  return {
    tipo: 'T',
    label: 'Trabalho',
    ...(parsed ? { inicio: parsed.inicio, fim: parsed.fim } : {}),
    ...(rawHour && rawHour.trim() ? { raw: rawHour.trim() } : {}),
  };
}

function isEmployeeActiveOnPayrollDay(emp: Employee, isoDate: string, shiftVal: ShiftType | string | undefined): boolean {
  if (shiftVal === 'N/A') return false;
  if (emp.hiredAt && isoDate < emp.hiredAt) return false;
  const termDate = emp.firedAt || emp.inactiveDate;
  if (termDate && isoDate > termDate) return false;
  if (emp.status === 'inactive' && !termDate) return false;
  return true;
}

/**
 * Monta o payload JSON completo de conferência de ponto (dia 16 do mês anterior até dia 15 do mês de fechamento).
 */
export function buildPontoExportPayload(
  employees: Employee[],
  closingYear: number,
  closingMonth: number
): PontoExportPayload {
  const days = getPayrollPeriodDates(closingYear, closingMonth);
  const firstDay = days[0];
  const lastDay = days[days.length - 1];
  const mesFechamento = `${closingYear}-${String(closingMonth).padStart(2, '0')}`;

  const colaboradores: PontoEmployeeExport[] = [];

  for (const emp of employees) {
    if (!emp || emp.id === PLACEHOLDER_EMPLOYEE_ID || emp.deletedAt) continue;

    const dias: Record<string, PontoDayEntry> = {};
    let hasActiveDayInPeriod = false;

    for (const day of days) {
      const shiftVal = emp.shifts?.[day.monthKey]?.[day.dayIdx];
      const activeOnDay = isEmployeeActiveOnPayrollDay(emp, day.iso, shiftVal);

      if (!activeOnDay) {
        dias[day.br] = { tipo: 'N/A', label: 'Fora de vigência' };
        continue;
      }

      hasActiveDayInPeriod = true;
      const rawHour = emp.dailyHours?.[day.monthKey]?.[day.dayIdx] || emp.workPeriod;
      dias[day.br] = classifyShiftEntry(shiftVal, rawHour);
    }

    if (!hasActiveDayInPeriod) continue;

    const cleanMatricula = emp.matricula?.trim();
    colaboradores.push({
      id: emp.id,
      ...(cleanMatricula ? { matricula: cleanMatricula } : {}),
      nome: emp.name.trim(),
      jornada: emp.jornada === '6x1' ? '6x1' : '5x2',
      aprendiz: Boolean(emp.isYoungApprentice),
      dias,
    });
  }

  return {
    system: 'rhescala-ponto',
    version: '1.0',
    exportedAt: new Date().toISOString(),
    periodo: {
      inicio: firstDay.br,
      fim: lastDay.br,
      inicioISO: firstDay.iso,
      fimISO: lastDay.iso,
      mesFechamento,
    },
    colaboradores,
  };
}
