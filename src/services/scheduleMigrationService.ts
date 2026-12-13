import { Employee, JornadaSettings, MonthGuidelines, normalizeEmployeeRole, normalizeShiftCode } from '../../types';
import {
  DEFAULT_JORNADA_SETTINGS,
  DEFAULT_SCHEDULE_RULES,
  NEW_JORNADA_EFFECTIVE_DATE,
  SUNDAY_SHIFT_8H24,
  WEEKDAY_SHIFT_7H20,
  WEEKDAY_SHIFT_8H24,
} from '../engine/config/schedule-constants';
import { getLegalOverride } from '../engine/clt/legal-overrides';
import { isWorkingShift } from '../engine/shifts/shift-predicates';
import { getEffectiveShiftsForMonth, normalizeDecisionReasonsForMonth } from '../engine/shifts/effective-shift';

export interface MigrationResult {
  employees: Employee[];
  hasChanged: boolean;
}

/**
 * Migra dados legados de colaboradores:
 * 1. Normaliza cargos e funções legadas para as 6 funções oficiais (Caixa, Pacote, Vendas, Apoio, Fiscal, Estoque)
 * 2. Normaliza códigos de turnos legados (P1..P4, ESTQ, REP, etc.) para 'T'
 * 3. Mantém compatibilidade com registros de posições legadas
 * 
 * Função pura: não depende de React, DOM, localStorage ou APIs externas.
 */
export function migrateLegacyEmployeeData(employees: Employee[]): MigrationResult {
  let hasChanged = false;

  const migratedEmployees = employees.map(emp => {
    let empChanged = false;

    // 1. Normalização do cargo/função, jornada padrão 5x2 e horário base 8h24
    const normalizedCargo = normalizeEmployeeRole(emp.cargo || emp.role);
    if (emp.cargo !== normalizedCargo || emp.role !== normalizedCargo) {
      empChanged = true;
    }

    const targetJornada: '5x2' = '5x2';
    if (emp.jornada !== targetJornada) {
      empChanged = true;
    }

    let targetWorkPeriod = emp.workPeriod;
    if (!emp.isYoungApprentice) {
      const canonWp = (emp.workPeriod || '').replace(/(\d):(\d)/g, '$1h$2').replace(/h00\b/g, 'h');
      if (!emp.workPeriod || canonWp === WEEKDAY_SHIFT_7H20.ABERTURA) {
        targetWorkPeriod = WEEKDAY_SHIFT_8H24.ABERTURA;
      } else if (canonWp === WEEKDAY_SHIFT_7H20.FECHAMENTO) {
        targetWorkPeriod = WEEKDAY_SHIFT_8H24.FECHAMENTO;
      }
      if (targetWorkPeriod !== emp.workPeriod) {
        empChanged = true;
      }
    }

    // 2. Migração em shifts (converte códigos transitórios legados P1..P4 em 'T'
    // e restaura 'LF' nos fechamentos universais 01/01 e 25/12 caso tenham sido sobrescritos por 'T')
    const newShifts = { ...emp.shifts };
    Object.keys(newShifts).forEach(key => {
      const row = newShifts[key];
      if (Array.isArray(row)) {
        let rowChanged = false;
        const updatedRow = row.map((s, idx) => {
          let norm = normalizeShiftCode(s);
          const dateStr = `${key}-${String(idx + 1).padStart(2, '0')}`;
          const isUniversalClosed =
            (key.endsWith('-12') && idx === 24) || (key.endsWith('-01') && idx === 0);

          if (isUniversalClosed && isWorkingShift(norm) && !getLegalOverride(emp, dateStr)) {
            norm = 'LF';
          }

          if (norm !== s) {
            rowChanged = true;
            return norm;
          }
          return s;
        });
        if (rowChanged) {
          newShifts[key] = updatedRow;
          empChanged = true;
        }
      }
    });

    // 2.5 Migração de horários diários a partir da vigência 5x2 (14/12/2026)
    let newDailyHours = emp.dailyHours;
    if (!emp.isYoungApprentice && emp.dailyHours) {
      let hoursMapChanged = false;
      const updatedHours: Record<string, string[]> = { ...emp.dailyHours };
      Object.keys(updatedHours).forEach(key => {
        const hRow = updatedHours[key];
        if (!Array.isArray(hRow)) return;
        const [yStr, mStr] = key.split('-');
        const year = Number(yStr);
        const month = Number(mStr) - 1;
        if (!year || month < 0 || month > 11) return;

        let hRowChanged = false;
        const nextHRow = hRow.map((h, idx) => {
          if (!h) return h;
          const dateStr = `${key}-${String(idx + 1).padStart(2, '0')}`;
          if (dateStr < NEW_JORNADA_EFFECTIVE_DATE) return h;
          const dow = new Date(year, month, idx + 1).getDay();
          if (dow === 0) {
            if (h === '12h às 20h' || h === '13h às 21h') {
              hRowChanged = true;
              return SUNDAY_SHIFT_8H24;
            }
            return h;
          }
          const canonH = h.replace(/(\d):(\d)/g, '$1h$2').replace(/h00\b/g, 'h');
          if (canonH === WEEKDAY_SHIFT_7H20.ABERTURA) {
            hRowChanged = true;
            return WEEKDAY_SHIFT_8H24.ABERTURA;
          }
          if (canonH === WEEKDAY_SHIFT_7H20.FECHAMENTO) {
            hRowChanged = true;
            return WEEKDAY_SHIFT_8H24.FECHAMENTO;
          }
          return h;
        });

        if (hRowChanged) {
          updatedHours[key] = nextHRow;
          hoursMapChanged = true;
        }
      });
      if (hoursMapChanged) {
        newDailyHours = updatedHours;
        empChanged = true;
      }
    }

    // 3. Normalização dos motivos (DecisionReason) contra o turno EFETIVO do
    // dia: corrige só os contraditórios (ex.: "Folga obrigatória..." num dia
    // de trabalho, ou "Trabalho regular escalado" num dia de folga/atestado),
    // preservando os motivos de folga válidos já gravados. Não toca nos
    // turnos — só no rótulo do motivo.
    let newDecisionReasons = emp.decisionReasons;
    if (emp.decisionReasons) {
      const updatedReasons = { ...emp.decisionReasons };
      Object.keys(emp.shifts || {}).forEach(key => {
        const stored = emp.decisionReasons?.[key];
        if (!stored) return;
        const [yStr, mStr] = key.split('-');
        const year = Number(yStr);
        const month = Number(mStr) - 1;
        if (!year || month < 0 || month > 11) return;
        const effective = getEffectiveShiftsForMonth({ ...emp, shifts: newShifts }, year, month);
        const { reasons, changed } = normalizeDecisionReasonsForMonth(effective, stored);
        if (changed) {
          updatedReasons[key] = reasons;
          empChanged = true;
        }
      });
      newDecisionReasons = updatedReasons;
    }

    if (empChanged) {
      hasChanged = true;
      return {
        ...emp,
        jornada: targetJornada,
        workPeriod: targetWorkPeriod,
        cargo: normalizedCargo,
        role: normalizedCargo,
        shifts: newShifts,
        dailyHours: newDailyHours,
        decisionReasons: newDecisionReasons,
      };
    }

    return emp;
  });

  return {
    employees: hasChanged ? migratedEmployees : employees,
    hasChanged,
  };
}

/**
 * Migra configurações de jornada legadas adicionando `rulesConfig` com os padrões seguros
 * sem sobrescrever nenhum parâmetro já configurado pelo usuário.
 */
export function migrateJornadaSettings(raw?: Partial<JornadaSettings> | null): JornadaSettings {
  const base = DEFAULT_JORNADA_SETTINGS;
  const savedRules = raw?.rulesConfig;
  const rawShiftHours = raw?.shiftHours;

  const isLegacyDefaultSunday =
    Array.isArray(rawShiftHours?.sunday) &&
    rawShiftHours.sunday.length === 2 &&
    rawShiftHours.sunday[0] === '12h às 20h' &&
    rawShiftHours.sunday[1] === '13h às 21h';

  const migratedSundayHours =
    !rawShiftHours?.sunday || rawShiftHours.sunday.length === 0 || isLegacyDefaultSunday
      ? [...base.shiftHours.sunday]
      : rawShiftHours.sunday;

  const migratedWeekdayHours =
    !rawShiftHours?.weekday || rawShiftHours.weekday.length === 0
      ? [...base.shiftHours.weekday]
      : Array.from(
          new Set([
            WEEKDAY_SHIFT_8H24.ABERTURA,
            WEEKDAY_SHIFT_8H24.FECHAMENTO,
            ...rawShiftHours.weekday,
          ])
        );

  return {
    minSundayWorkers: typeof raw?.minSundayWorkers === 'number' ? raw.minSundayWorkers : base.minSundayWorkers,
    shiftHours: {
      ...base.shiftHours,
      ...(rawShiftHours || {}),
      weekday: migratedWeekdayHours,
      sunday: migratedSundayHours,
    },
    lunchRules: {
      ...base.lunchRules,
      ...(raw?.lunchRules || {}),
    },
    rulesConfig: {
      ...DEFAULT_SCHEDULE_RULES,
      ...(savedRules || {}),
      estoqueFixedSundayOff: {
        ...DEFAULT_SCHEDULE_RULES.estoqueFixedSundayOff,
        ...(savedRules?.estoqueFixedSundayOff || {}),
      },
      seasonalPeakPresets: {
        ...DEFAULT_SCHEDULE_RULES.seasonalPeakPresets,
        ...(savedRules?.seasonalPeakPresets || {}),
      },
    },
  };
}

/**
 * Normaliza mapa legado de diretrizes mensais garantindo fallback seguro.
 */
export function migrateMonthGuidelines(
  raw?: Record<string, Partial<MonthGuidelines>> | null
): Record<string, MonthGuidelines> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, MonthGuidelines> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (!val || typeof val !== 'object') continue;
    const monthPart = parseInt(key.split('-')[1] || '1', 10) - 1;
    const presetDays = DEFAULT_SCHEDULE_RULES.seasonalPeakPresets[monthPart] || [];
    result[key] = {
      estoqueFixedOffEnabled: Boolean(val.estoqueFixedOffEnabled),
      estoqueFixedOffWeekday: typeof val.estoqueFixedOffWeekday === 'number' ? val.estoqueFixedOffWeekday : 0,
      peakDays: Array.isArray(val.peakDays) ? [...val.peakDays] : [...presetDays],
      lfCountsAsRest: typeof val.lfCountsAsRest === 'boolean' ? val.lfCountsAsRest : false,
      fiveByTwoRestMode: val.fiveByTwoRestMode === 'flexible' ? 'flexible' : 'strict',
      coverageMinFloor: typeof val.coverageMinFloor === 'number' ? val.coverageMinFloor : 0.70,
      coverageTargetCap: typeof val.coverageTargetCap === 'number' ? val.coverageTargetCap : 0.80,
      minSundayWorkers: typeof val.minSundayWorkers === 'number' ? val.minSundayWorkers : DEFAULT_JORNADA_SETTINGS.minSundayWorkers,
      allocatePendingHolidayCredits: typeof val.allocatePendingHolidayCredits === 'boolean' ? val.allocatePendingHolidayCredits : true,
      prioritizeSeasonalRestOnPeaks: typeof val.prioritizeSeasonalRestOnPeaks === 'boolean' ? val.prioritizeSeasonalRestOnPeaks : true,
    };
  }
  return result;
}
