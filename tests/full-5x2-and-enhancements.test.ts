import { describe, it, expect } from 'vitest';
import {
  getEffectiveJornadaOnDate,
  findSeasonalPeriodForDate,
  resolveSeasonalHourForShift,
  DEFAULT_JORNADA_SETTINGS,
} from '../src/engine/config/schedule-constants';
import { getFiveByTwoWeeksForMonth } from '../src/engine/config/five-by-two-weeks';
import { migrateLegacyEmployeeData } from '../src/services/scheduleMigrationService';
import {
  computeProportionalLunchCounts,
  calculateLunches,
} from '../src/engine/tactical/lunch-scheduler';
import { modulateDailyLunches } from '../src/engine/tactical/modulator-lunches';
import { computeEmployeeSaveDiffs } from '../src/services/saveChangeTracker';
import { Employee, JornadaSettings } from '../types';

function makeEmp(id: string, name: string, overrides: Partial<Employee> = {}): Employee {
  return {
    id,
    name,
    isYoungApprentice: false,
    contractType: 'CLT',
    jornada: '5x2',
    cargo: 'Vendas',
    role: 'Vendas',
    status: 'active',
    statusColor: '#10b981',
    shifts: {},
    dailyHours: {},
    workPeriod: '10h às 19h24',
    preferredDayOff: 'Segunda-feira',
    shiftName: 'Abertura',
    ...overrides,
  };
}

describe('Migração 100% 5x2 e preservação de meses concluídos', () => {
  it('getEffectiveJornadaOnDate opera em 5x2 a partir da vigência e preserva histórico concluído anterior', () => {
    const emp = makeEmp('e1', 'Ana');
    expect(getEffectiveJornadaOnDate(emp, '2026-12-20')).toBe('5x2');
    expect(getEffectiveJornadaOnDate(emp, '2027-01-15')).toBe('5x2');
    expect(getEffectiveJornadaOnDate(emp)).toBe('5x2');
  });

  it('getFiveByTwoWeeksForMonth gera janelas Seg–Dom inclusive para meses anteriores a Dez/2026', () => {
    const novWeeks = getFiveByTwoWeeksForMonth(2026, 10, []);
    expect(novWeeks.length).toBeGreaterThanOrEqual(5);
    novWeeks.forEach(w => {
      expect(w.days).toHaveLength(7);
      expect(w.days[0].dow).toBe(1); // Segunda-feira
      expect(w.days[6].dow).toBe(0); // Domingo
    });
  });

  it('migrateLegacyEmployeeData não altera turnos nem horários gravados de meses concluídos anteriores à transição', () => {
    const emp = makeEmp('e1', 'Carlos', {
      jornada: '6x1',
      shifts: {
        '2026-11': ['T', 'T', 'T', 'T', 'T', 'T', 'F'],
      },
      dailyHours: {
        '2026-11': ['10h às 18h20', '10h às 18h20', '10h às 18h20', '10h às 18h20', '10h às 18h20', '10h às 18h20', '12h às 20h'],
      },
    });

    const { employees } = migrateLegacyEmployeeData([emp]);
    expect(employees[0].jornada).toBe('5x2');
    expect(employees[0].shifts['2026-11']).toEqual(['T', 'T', 'T', 'T', 'T', 'T', 'F']);
    expect(employees[0].dailyHours['2026-11']).toEqual([
      '10h às 18h20', '10h às 18h20', '10h às 18h20', '10h às 18h20', '10h às 18h20', '10h às 18h20', '12h às 20h',
    ]);
  });
});

describe('Almoços proporcionais (12,5 / 25 / 25 / 25 / 12,5 em 13h–17h) e feriados', () => {
  it('divide exatamente 8 colaboradores como [1, 2, 2, 2, 1] e 16 como [2, 4, 4, 4, 2]', () => {
    expect(computeProportionalLunchCounts(8)).toEqual([1, 2, 2, 2, 1]);
    expect(computeProportionalLunchCounts(16)).toEqual([2, 4, 4, 4, 2]);
    expect(computeProportionalLunchCounts(10).reduce((a, b) => a + b, 0)).toBe(10);
    expect(computeProportionalLunchCounts(0)).toEqual([0, 0, 0, 0, 0]);
  });

  it('distribui Abertura nos horários mais cedo, Fechamento nos mais tarde e mantém Aprendiz fora da conta', () => {
    const team = [
      makeEmp('a1', 'Ana', { workPeriod: '10h às 19h24', shiftName: 'Abertura' }),
      makeEmp('a2', 'Bia', { workPeriod: '10h às 19h24', shiftName: 'Abertura' }),
      makeEmp('a3', 'Carla', { workPeriod: '10h às 19h24', shiftName: 'Abertura' }),
      makeEmp('a4', 'Dani', { workPeriod: '10h às 19h24', shiftName: 'Abertura' }),
      makeEmp('f1', 'Eva', { workPeriod: '12h36 às 22h', shiftName: 'Fechamento' }),
      makeEmp('f2', 'Fabi', { workPeriod: '12h36 às 22h', shiftName: 'Fechamento' }),
      makeEmp('f3', 'Gabi', { workPeriod: '12h36 às 22h', shiftName: 'Fechamento' }),
      makeEmp('f4', 'Helena', { workPeriod: '12h36 às 22h', shiftName: 'Fechamento' }),
      makeEmp('ap1', 'Igor', { isYoungApprentice: true, workPeriod: '10h às 16h15', shiftName: 'Abertura' }),
    ];

    const lunches = calculateLunches(team, false, false);
    expect(lunches[8]).toBe('12h45'); // Aprendiz fixo fora da proporção

    const regularLunches = lunches.slice(0, 8);
    expect(regularLunches.filter(l => l === '13h')).toHaveLength(1);
    expect(regularLunches.filter(l => l === '14h')).toHaveLength(2);
    expect(regularLunches.filter(l => l === '15h')).toHaveLength(2);
    expect(regularLunches.filter(l => l === '16h')).toHaveLength(2);
    expect(regularLunches.filter(l => l === '17h')).toHaveLength(1);

    // Abertura sai antes (13h/14h/15h) e Fechamento depois (15h/16h/17h)
    expect(['13h', '14h', '15h']).toContain(lunches[0]);
    expect(['15h', '16h', '17h']).toContain(lunches[7]);
  });

  it('em feriados não calcula nem exibe horário de almoço', () => {
    const team = [
      makeEmp('a1', 'Ana'),
      makeEmp('f1', 'Eva', { workPeriod: '12h36 às 22h', shiftName: 'Fechamento' }),
    ];

    expect(calculateLunches(team, true, false)).toEqual(['', '']);
    const mod = modulateDailyLunches(
      team.map(e => ({ id: e.id, name: e.name, hour: e.workPeriod, shiftName: e.shiftName })),
      { isHoliday: true, isSunday: false }
    );
    expect(mod.lunchesById).toEqual({ a1: '', f1: '' });
  });
});

describe('Turnos sazonais nas configurações (Escala WhatsApp)', () => {
  const settingsWithSeasonal: JornadaSettings = {
    ...DEFAULT_JORNADA_SETTINGS,
    seasonalPeriods: [
      {
        id: 'natal',
        name: 'Natal',
        startDate: '2026-12-18',
        endDate: '2026-12-24',
        aberturaHour: '09h às 18h24',
        fechamentoHour: '13h36 às 23h',
      },
      {
        id: 'reveillon',
        name: 'Véspera Ano Novo',
        startDate: '2026-12-31',
        endDate: '2026-12-31',
        aberturaHour: '10h às 16h',
        fechamentoHour: '10h às 16h',
      },
    ],
  };

  it('encontra período sazonal tanto por intervalo (18/12–24/12) quanto por data única (31/12)', () => {
    expect(findSeasonalPeriodForDate('2026-12-17', settingsWithSeasonal)).toBeNull();
    expect(findSeasonalPeriodForDate('2026-12-18', settingsWithSeasonal)?.name).toBe('Natal');
    expect(findSeasonalPeriodForDate('2026-12-24', settingsWithSeasonal)?.name).toBe('Natal');
    expect(findSeasonalPeriodForDate('2026-12-31', settingsWithSeasonal)?.name).toBe('Véspera Ano Novo');
  });

  it('aplica horário sazonal para Abertura/Fechamento mantendo Aprendiz intacto', () => {
    expect(
      resolveSeasonalHourForShift('2026-12-20', 'Abertura', '10h às 19h24', settingsWithSeasonal, false).hour
    ).toBe('09h às 18h24');
    expect(
      resolveSeasonalHourForShift('2026-12-20', 'Fechamento', '12h36 às 22h', settingsWithSeasonal, false).hour
    ).toBe('13h36 às 23h');
    expect(
      resolveSeasonalHourForShift('2026-12-20', 'Abertura', '10h às 16h15', settingsWithSeasonal, true).hour
    ).toBe('10h às 16h15');
  });
});

describe('Rastreamento de mudanças entre saves (SaveChangeTracker)', () => {
  it('detecta alterações de turno e horário em formato legível ("Fulano — dia X: Folga (F) → Trabalho (T)")', () => {
    const before = [
      makeEmp('e1', 'Fulano', {
        shifts: { '2026-12': ['T', 'F', 'T'] },
        dailyHours: { '2026-12': ['10h às 19h24', '10h às 19h24', '10h às 19h24'] },
      }),
    ];
    const after = [
      makeEmp('e1', 'Fulano', {
        shifts: { '2026-12': ['T', 'T', 'T'] },
        dailyHours: { '2026-12': ['10h às 19h24', '10h às 19h24', '12h36 às 22h'] },
      }),
    ];

    const diffs = computeEmployeeSaveDiffs(before, after);
    expect(diffs).toHaveLength(2);
    expect(diffs[0].summary).toContain('Fulano — dia 02/12');
    expect(diffs[0].summary).toContain('Folga (F) → Trabalho (T)');
    expect(diffs[1].kind).toBe('hour');
    expect(diffs[1].summary).toContain('03/12');
  });
});
