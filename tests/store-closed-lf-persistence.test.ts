import { describe, it, expect } from 'vitest';
import {
  getStoreClosedDatesForYear,
  getEffectiveStoreClosedDates,
  DEFAULT_JORNADA_SETTINGS,
} from '../src/engine/config/schedule-constants';
import { migrateLegacyEmployeeData } from '../src/services/scheduleMigrationService';
import { applyMonthUpdate } from '../src/engine/orchestration/month-generator';
import { optimizeProtectedDays } from '../src/engine/peaks/protected-days';
import { optimizePeakWeek } from '../src/engine/peaks/seasonal-peaks';
import { reoptimizeMonthFromCutoff } from '../src/engine/orchestration/refresh-month';
import {
  buildAddAtestadoUpdate,
  buildRemoveAtestadoUpdate,
  buildClearAllAtestadosUpdate,
} from '../src/utils/atestado';
import { createTestEmployee } from './fixtures';
import { Employee, ShiftType } from '../types';

describe('Blindagem de Loja Fechada (LF) — 25/12, 01/01 e dias fechados na grade', () => {
  const makeTeam = (): Employee[] =>
    Array.from({ length: 6 }, (_, idx) =>
      createTestEmployee({
        id: `emp-${idx + 1}`,
        name: `Colaborador ${idx + 1}`,
        cargo: idx < 2 ? 'Caixa' : 'Vendas',
        contractType: idx === 5 ? 'Sazonal' : 'CLT',
        workPeriod: idx % 2 === 0 ? '10h às 18h20' : '13h40 às 22h',
        shiftName: idx % 2 === 0 ? 'Abertura' : 'Fechamento',
        shifts: {
          '2026-12': Array<ShiftType>(31).fill('T'),
          '2027-01': Array<ShiftType>(31).fill('T'),
        },
      })
    );

  it('1. getStoreClosedDatesForYear mantém 25/12 e 01/01 como LF mesmo se o feriado nacional foi excluído/editado em deletedNationalHolidays', () => {
    const deletedAll = ['national-2026-0', 'national-2026-9'];
    const closed = getStoreClosedDatesForYear(2026, [], deletedAll);
    expect(closed.has('2026-01-01')).toBe(true);
    expect(closed.has('2026-12-25')).toBe(true);
  });

  it('2. migrateLegacyEmployeeData autocorrige 25/12 e 01/01 corrompidos como T de volta para LF, preservando FE/AT/N/A', () => {
    const team = makeTeam();
    // Emp 2 está de férias em 25/12, Emp 3 sem contrato (N/A)
    team[1].shifts['2026-12'][24] = 'FE';
    team[2].firedAt = '2026-12-20';
    team[2].shifts['2026-12'][24] = 'N/A';

    const { employees: migrated, hasChanged } = migrateLegacyEmployeeData(team);
    expect(hasChanged).toBe(true);

    expect(migrated[0].shifts['2026-12'][24]).toBe('LF');
    expect(migrated[0].shifts['2027-01'][0]).toBe('LF');
    expect(migrated[1].shifts['2026-12'][24]).toBe('FE');
    expect(migrated[2].shifts['2026-12'][24]).toBe('N/A');
    expect(migrated[3].shifts['2026-12'][24]).toBe('LF');
  });

  it('3. applyMonthUpdate (suggested_retro e all_working), optimizeProtectedDays, optimizePeakWeek e reoptimizeMonthFromCutoff nunca convertem 25/12 em T', () => {
    const deletedXmas = ['national-2026-9'];
    const team = makeTeam();

    // Modo Escala Base 100% Trabalhada (all_working)
    const allWorking = applyMonthUpdate(
      team,
      2026,
      11,
      [],
      deletedXmas,
      DEFAULT_JORNADA_SETTINGS,
      undefined,
      'all_working'
    );
    for (const emp of team) {
      expect(allWorking[emp.id].shifts[24]).toBe('LF');
    }

    // Modo Sugerido Inteligente (suggested_retro) mesmo com 25/12 em protectedDays
    const protectedWith25 = { 20: 0, 21: 0, 22: 0, 23: 0, 24: 0, 25: 0 };
    const smart = applyMonthUpdate(
      team,
      2026,
      11,
      [],
      deletedXmas,
      DEFAULT_JORNADA_SETTINGS,
      protectedWith25,
      'suggested_retro'
    );
    for (const emp of team) {
      expect(smart[emp.id].shifts[24]).toBe('LF');
    }

    // Motor legado optimizeProtectedDays e optimizePeakWeek
    const teamWithSmart = team.map(e => ({
      ...e,
      shifts: { ...e.shifts, '2026-12': smart[e.id].shifts },
    }));
    const optProtected = optimizeProtectedDays(teamWithSmart, '2026-12', protectedWith25, [], deletedXmas);
    for (const emp of teamWithSmart) {
      expect(optProtected[emp.id].shifts[24]).toBe('LF');
    }

    const optPeak = optimizePeakWeek(teamWithSmart, '2026-12', 18, 25, [22, 23, 24]);
    for (const emp of teamWithSmart) {
      expect(optPeak[emp.id].shifts[24]).toBe('LF');
    }

    // Reotimização parcial do mês (reoptimizeMonthFromCutoff)
    const { employees: refreshed } = reoptimizeMonthFromCutoff(teamWithSmart, 2026, 11, {
      cutoffDayIdx: 14,
      customHolidays: [],
      deletedNationalHolidays: deletedXmas,
      settings: DEFAULT_JORNADA_SETTINGS,
      protectedDays: protectedWith25,
    });
    for (const emp of refreshed) {
      expect(emp.shifts['2026-12'][24]).toBe('LF');
    }
  });

  it('4. preserva dias manualmente fechados como LF na grade e restaura LF ao remover atestado médico em 25/12', () => {
    const team = makeTeam();
    // Loja fechada manualmente pela gestão no dia 10/12 (idx 9)
    for (const emp of team) {
      emp.shifts['2026-12'][9] = 'LF';
      emp.shifts['2026-12'][24] = 'LF';
    }

    const effectiveClosed = getEffectiveStoreClosedDates(2026, 11, team);
    expect(effectiveClosed.has('2026-12-10')).toBe(true);
    expect(effectiveClosed.has('2026-12-25')).toBe(true);

    const regen = applyMonthUpdate(team, 2026, 11, [], [], DEFAULT_JORNADA_SETTINGS, undefined, 'suggested_retro');
    for (const emp of team) {
      expect(regen[emp.id].shifts[9]).toBe('LF');
      expect(regen[emp.id].shifts[24]).toBe('LF');
    }

    // Atestado médico de 24/12 a 26/12 -> ao remover ou limpar, 25/12 volta para LF (e não T)
    const added = buildAddAtestadoUpdate(team[0], '2026-12-24', 3);
    const empWithAt: Employee = { ...team[0], ...added };
    expect(empWithAt.shifts['2026-12'][24]).toBe('AT');

    const removed = buildRemoveAtestadoUpdate(empWithAt, added.atestados![0].id);
    expect(removed.shifts!['2026-12'][23]).toBe('T');
    expect(removed.shifts!['2026-12'][24]).toBe('LF');
    expect(removed.shifts!['2026-12'][25]).toBe('T');

    const cleared = buildClearAllAtestadosUpdate(empWithAt);
    expect(cleared.shifts!['2026-12'][24]).toBe('LF');
  });
});
