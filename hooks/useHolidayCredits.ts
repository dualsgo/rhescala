import { useMemo } from 'react';
import { Employee, Holiday } from '../types';
import { getNationalHolidays, isEmployeeHiddenInMonth } from '../constants';
import { holidayWorkGeneratesCredit } from '../src/engine/config/schedule-constants';
import { isWorkingShift } from './useScheduleEngine';
import { isEmployeeOnAtestado } from '../src/utils/atestado';

export interface HolidayCredit {
  id: string;
  holidayDate: string;
  holidayName: string;
  status: 'pending' | 'scheduled' | 'granted';
  offDate?: string;
}

/**
 * Normaliza referências explícitas de FF (ex.: "2026-09-07", "07/09", "2026-05-01-extra")
 * para comparação segura contra datas YYYY-MM-DD.
 */
function matchesExplicitHoliday(explicitHoliday: string, targetId: string, targetDate: string): boolean {
  if (explicitHoliday === targetId || explicitHoliday === targetDate) return true;
  const clean = explicitHoliday.replace('-extra', '').trim();
  if (clean === targetDate) return true;

  // Formato DD/MM -> converter para MM-DD para casar com YYYY-MM-DD
  const ddmmMatch = clean.match(/^(\d{2})\/(\d{2})$/);
  if (ddmmMatch) {
    const mmdd = `-${ddmmMatch[2]}-${ddmmMatch[1]}`;
    return targetDate.endsWith(mmdd);
  }

  return targetDate.endsWith(clean) || targetId.endsWith(clean);
}

export function useHolidayCredits(
  employees: Employee[], 
  customHolidays: Holiday[], 
  currentYear: number, 
  trackingStartDate?: string,
  deletedNationalHolidays: string[] = [],
  validatedMonths: Record<string, boolean> = {}
) {
  const creditsPerEmployee = useMemo(() => {
    const results: Record<string, HolidayCredit[]> = {};
    const allHolidays = [
      ...getNationalHolidays(currentYear).filter(h => !deletedNationalHolidays.includes(h.id)),
      ...customHolidays
    ]
      .filter(h => h.date.startsWith(String(currentYear)))
      .filter((h, i, self) => i === self.findIndex(t => t.date === h.date))
      .sort((a, b) => a.date.localeCompare(b.date));

    const todayStr = new Date().toLocaleDateString('en-CA');

    employees.forEach(emp => {
      // Jovem Aprendiz e colaboradores desativados não trabalham em feriados/fins de semana e não geram créditos ativos
      if (emp.isYoungApprentice || emp.status === 'inactive') {
        results[emp.id] = [];
        return;
      }

      const workedHolidays: { id: string, date: string, name: string }[] = [];
      const offDays: { date: string, explicitHoliday?: string }[] = [];

      const sortedMonthKeys = Object.keys(emp.shifts || {}).sort();

      sortedMonthKeys.forEach(monthKey => {
        if (!monthKey.startsWith(String(currentYear))) return;
        if (isEmployeeHiddenInMonth(emp, monthKey)) return;

        // REGRA: Apenas meses com escala oficializada são considerados para gerar créditos de feriado
        const isMonthOfficialized = validatedMonths[monthKey] === true;

        const monthShifts = emp.shifts[monthKey] || [];
        
        monthShifts.forEach((rawShift, dayIdx) => {
          const dateStr = `${monthKey}-${String(dayIdx + 1).padStart(2, '0')}`;
          
          if (trackingStartDate && dateStr < trackingStartDate) return;

          // Resolve vigência contratual, afastamentos e status efetivo no dia
          let shift = rawShift;
          if ((emp.hiredAt && dateStr < emp.hiredAt) || (emp.firedAt && dateStr > emp.firedAt)) {
            shift = 'N/A';
          } else if (emp.vacationStart && emp.vacationEnd && dateStr >= emp.vacationStart && dateStr <= emp.vacationEnd) {
            shift = 'FE';
          } else if (isEmployeeOnAtestado(emp, dateStr)) {
            shift = 'AT';
          } else if (emp.birthday) {
            const empMD = emp.birthday.length > 5 ? emp.birthday.substring(5) : emp.birthday;
            const dateMD = dateStr.substring(5);
            if (empMD === dateMD && shift === 'DO') {
              shift = 'DO';
            }
          }

          const holiday = allHolidays.find(h => h.date === dateStr);

          // REGRA PRINCIPAL: Só gera crédito de feriado se o mês estiver oficializado
          // e o colaborador NÃO tiver nenhum tipo de folga no feriado (estiver escalado para trabalhar).
          // Corte 16/12/2026: feriado trabalhado a partir dessa data NÃO gera
          // crédito FF novo; créditos anteriores continuam compensáveis
          // (inclusive com FF depois do corte).
          if (isMonthOfficialized && holiday && isWorkingShift(shift) && holidayWorkGeneratesCredit(dateStr)) {
            if (dateStr.endsWith('-05-01')) {
              // 1º de Maio: CLT concede 2 folgas compensatórias
              workedHolidays.push({ id: dateStr, date: dateStr, name: `${holiday.name} (Folga 1)` });
              workedHolidays.push({ id: `${dateStr}-extra`, date: dateStr, name: `${holiday.name} (Folga 2)` });
            } else {
              workedHolidays.push({ id: dateStr, date: dateStr, name: holiday.name });
            }
          }

          // Folgas compensatórias usufruídas ou agendadas
          if (shift && typeof shift === 'string' && shift.startsWith('FF')) {
            const explicit = shift.split(' ')[1]; // e.g. "2026-09-07" ou "07/09" ou "2026-05-01-extra"
            offDays.push({ date: dateStr, explicitHoliday: explicit });
          }
        });
      });

      // Casamento entre feriados trabalhados e folgas concedidas/agendadas
      const usedOffDates = new Set<string>();
      
      const matched: HolidayCredit[] = workedHolidays.map(wh => {
        // 1. Tentar encontrar casamento explícito pelo id ou data
        const explicitMatch = offDays.find(o => {
          if (usedOffDates.has(o.date) || !o.explicitHoliday) return false;
          return matchesExplicitHoliday(o.explicitHoliday, wh.id, wh.date);
        });

        if (explicitMatch) {
          usedOffDates.add(explicitMatch.date);
          return {
            id: wh.id,
            holidayDate: wh.date,
            holidayName: wh.name,
            status: explicitMatch.date <= todayStr ? 'granted' : 'scheduled',
            offDate: explicitMatch.date
          };
        }

        // 2. FIFO: encontrar a primeira folga FF genérica (sem feriado explícito) ainda não utilizada
        const fifoMatch = offDays.find(o => (!o.explicitHoliday || o.explicitHoliday === 'FF') && !usedOffDates.has(o.date));
        if (fifoMatch) {
          usedOffDates.add(fifoMatch.date);
          return {
            id: wh.id,
            holidayDate: wh.date,
            holidayName: wh.name,
            status: fifoMatch.date <= todayStr ? 'granted' : 'scheduled',
            offDate: fifoMatch.date
          };
        }

        // 3. Folga de feriado ainda pendente (não compensada)
        return { 
          id: wh.id, 
          holidayDate: wh.date, 
          holidayName: wh.name, 
          status: 'pending' 
        };
      });

      results[emp.id] = matched;
    });

    return results;
  }, [employees, customHolidays, currentYear, trackingStartDate, deletedNationalHolidays, validatedMonths]);

  return creditsPerEmployee;
}

