import { Employee, ShiftType, Holiday, JornadaSettings } from '../../../types';
import { DEFAULT_JORNADA_SETTINGS, APPRENTICE_WORK_PERIOD, buildHolidaySet, getStoreClosedDatesForYear, mapSundayHourForDate, mapWorkPeriodForDate, SHIFT_HOURS, WEEKDAY_SHIFT_8H24 } from '../config/schedule-constants';
import { isEmployeeOnAtestado } from '../../utils/atestado';
import { addDaysToISODate } from '../../utils/date';

export const WEEKDAY_NAMES = [
  'Domingo', 'Segunda', 'Terça', 'Quarta',
  'Quinta', 'Sexta', 'Sábado',
];

import { isWorkingShift } from '../shifts/shift-predicates';
export { isWorkingShift };

export function parsePreferredWeekday(dayOff?: string | null): number | null {
  if (!dayOff || dayOff === 'Nenhum') return null;
  const norm = dayOff.trim().toLowerCase().replace('-feira', '');
  if (!norm) return null;
  const idx = WEEKDAY_NAMES.findIndex(d => d.toLowerCase().replace('-feira', '') === norm);
  return idx >= 0 ? idx : null;
}

export function isEmployeePreferredDayOff(
  emp: Employee,
  dow: number,
  includeEstoqueSundayRule: boolean = true
): boolean {
  if (includeEstoqueSundayRule) {
    const isEstoque = emp.cargo === 'Estoque' || emp.role === 'Estoque' || (emp.cargo as string) === 'Estoquista';
    if (isEstoque && dow === 0) return true;
  }
  return parsePreferredWeekday(emp.preferredDayOff) === dow;
}

export function isEmployeePreferredDayOff2(
  emp: Employee,
  dow: number
): boolean {
  const opt2 = parsePreferredWeekday(emp.preferredDayOff2);
  if (opt2 === null || opt2 !== dow) return false;
  const opt1 = parsePreferredWeekday(emp.preferredDayOff);
  return opt2 !== opt1;
}

export function isBirthday(emp: Employee, dateStr: string): boolean {
  if (!emp.birthday) return false;
  const empMD = emp.birthday.length > 5 ? emp.birthday.substring(5) : emp.birthday;
  const dateMD = dateStr.length > 5 ? dateStr.substring(5) : dateStr;
  return empMD === dateMD;
}

export function getTargetHours(
  emp: Employee,
  dow: number,
  isHoliday: boolean,
  settings: JornadaSettings = DEFAULT_JORNADA_SETTINGS,
  dateStr?: string
): string {
  if (emp.isYoungApprentice) {
    // Aprendiz folga Sábado, Domingo e Feriado
    if (dow === 0 || dow === 6 || isHoliday) return settings.shiftHours.sunday[0];
    return settings.shiftHours.apprentice[0];
  }

  const wp = emp.workPeriod || '';

  // Feriados (não-domingo)
  if (isHoliday && dow !== 0) {
    const holidaySlots = settings.shiftHours.holiday;
    if (wp.startsWith('10h')) return holidaySlots[0] ?? holidaySlots[0];
    if (wp === WEEKDAY_SHIFT_8H24.FECHAMENTO || wp.startsWith('13h')) return holidaySlots[holidaySlots.length - 1] ?? holidaySlots[0];
    if (wp.startsWith('12h')) return holidaySlots[1] ?? holidaySlots[0];
    return holidaySlots[0];
  }

  // Domingos: 11h50 às 21h14 a partir de 14/12/2026 (12h–20h / 13h–21h antes do corte)
  if (dow === 0) {
    return mapSundayHourForDate(wp, dateStr, settings.shiftHours.sunday);
  }

  // Dias de semana normais: 7h20 até 13/12/2026, 8h24 a partir de 14/12/2026
  // (abertura 10h–19h24, fechamento 12h36–22h, almoço de 1h).
  return mapWorkPeriodForDate(emp.workPeriod || SHIFT_HOURS.WEEKDAY[0], dateStr);
}

export function getPrevMonthWorkStreak(
  employees: Employee[],
  year: number,
  month: number
): Map<string, number> {
  const result = new Map<string, number>();
  let prevMonth = month - 1;
  let prevYear = year;
  if (prevMonth < 0) { prevMonth = 11; prevYear -= 1; }

  const prevMonthKey = `${prevYear}-${String(prevMonth + 1).padStart(2, '0')}`;
  const daysInPrevMonth = new Date(prevYear, prevMonth + 1, 0).getDate();

  for (const emp of employees) {
    let streak = 0;
    const shifts = emp.shifts[prevMonthKey];
    if (shifts) {
      for (let d = daysInPrevMonth - 1; d >= 0; d--) {
        const s = shifts[d];
        // Dia sem registro: dado desconhecido — interrompe a contagem
        // (nunca presume 30 dias trabalhados; o fallback 'T' do turno
        // efetivo é convenção de exibição da grade, não dado real).
        if (s == null) break;
        // Afastamento legal registrado (atestado, férias, aniversário,
        // fora de vigência) sobre um 'T' gravado: não é dia trabalhado.
        // (Checagem local para não criar ciclo com legal-overrides, que
        // importa isBirthday daqui.)
        const dateStr = `${prevYear}-${String(prevMonth + 1).padStart(2, '0')}-${String(d + 1).padStart(2, '0')}`;
        const onLegalLeave =
          isEmployeeOnAtestado(emp, dateStr) ||
          (emp.vacationStart !== undefined &&
            dateStr >= emp.vacationStart &&
            dateStr <= (emp.vacationEnd || addDaysToISODate(emp.vacationStart, 29))) ||
          isBirthday(emp, dateStr) ||
          (emp.hiredAt !== undefined && dateStr < emp.hiredAt) ||
          (emp.firedAt !== undefined && dateStr > emp.firedAt);
        if (onLegalLeave) break;
        // AT, C e demais ausências não contam como dia trabalhado.
        if (!isWorkingShift(s)) break;
        streak++;
      }
    }
    result.set(emp.id, streak);
  }
  return result;
}

export function generateMonthForEmployee(
  emp: Employee,
  year: number,
  month: number,
  sundayRestDays: Set<number>,
  customHolidays: Holiday[] = [],
  deletedNationalHolidays: string[] = [],
  settings: JornadaSettings = DEFAULT_JORNADA_SETTINGS
): { shifts: ShiftType[]; hours: string[] } {
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const holidaySet = buildHolidaySet(year, customHolidays, deletedNationalHolidays);
  const storeClosedDates = getStoreClosedDatesForYear(year, customHolidays, deletedNationalHolidays);

  const today = new Date();
  const isPastMonth = year < today.getFullYear() || (year === today.getFullYear() && month < today.getMonth());

  const shifts: ShiftType[] = [];
  const hours: string[] = [];

  for (let dayIdx = 0; dayIdx < daysInMonth; dayIdx++) {
    const dayNum = dayIdx + 1;
    const date = new Date(year, month, dayNum);
    const dow = date.getDay();
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    const isHoliday = holidaySet.has(dateStr);

    if (isPastMonth) {
      shifts.push('N/A'); hours.push(getTargetHours(emp, dow, isHoliday, settings, dateStr)); continue;
    }

    // ── Overrides ──────────────────────────────────────────────────────
    if (emp.vacationStart && emp.vacationEnd && dateStr >= emp.vacationStart && dateStr <= emp.vacationEnd) {
      shifts.push('FE'); hours.push(getTargetHours(emp, dow, isHoliday, settings, dateStr)); continue;
    }
    if (isEmployeeOnAtestado(emp, dateStr)) {
      shifts.push('AT'); hours.push(getTargetHours(emp, dow, isHoliday, settings, dateStr)); continue;
    }
    if (isBirthday(emp, dateStr)) {
      shifts.push('DO'); hours.push(getTargetHours(emp, dow, isHoliday, settings, dateStr)); continue;
    }
    if ((emp.hiredAt && dateStr < emp.hiredAt) || (emp.firedAt && dateStr > emp.firedAt)) {
      shifts.push('N/A'); hours.push(getTargetHours(emp, dow, isHoliday, settings, dateStr)); continue;
    }
    if (storeClosedDates.has(dateStr)) {
      shifts.push('LF'); hours.push(getTargetHours(emp, dow, isHoliday, settings, dateStr)); continue;
    }

    // ── Jovem Aprendiz ────────────────────────────────────────────────
    if (emp.isYoungApprentice) {
      if (dow === 0 || dow === 6 || isHoliday) {
        shifts.push('F'); hours.push(APPRENTICE_WORK_PERIOD);
      } else if (WEEKDAY_NAMES[dow] === emp.courseDay) {
        shifts.push('C'); hours.push(APPRENTICE_WORK_PERIOD);
      } else {
        shifts.push('T'); hours.push(APPRENTICE_WORK_PERIOD);
      }
      continue;
    }

    // ── Regular ───────────────────────────────────────────────────────
    const isPreferredDay = isEmployeePreferredDayOff(emp, dow);

    if (isPreferredDay) {
      shifts.push('F'); hours.push(getTargetHours(emp, dow, isHoliday, settings, dateStr)); continue;
    }

    if (dow === 0) {
      const isEstoque = emp.cargo === 'Estoque' || emp.role === 'Estoque' || (emp.cargo as string) === 'Estoquista';
      if (sundayRestDays.has(dayIdx) || isEstoque) {
        shifts.push('F');
      } else {
        shifts.push('T');
      }
      hours.push(getTargetHours(emp, dow, isHoliday, settings, dateStr));
      continue;
    }

    if (isHoliday) {
      shifts.push('T'); hours.push(getTargetHours(emp, dow, isHoliday, settings, dateStr)); continue;
    }

    shifts.push('T'); hours.push(mapWorkPeriodForDate(emp.workPeriod, dateStr));
  }

  return { shifts, hours };
}
