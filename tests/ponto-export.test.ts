import { describe, it, expect } from 'vitest';
import {
  buildPontoExportPayload,
  getPayrollPeriodDates,
  parseRhescalaHourRange,
} from '../src/utils/pontoExport';
import { createTestEmployee } from './fixtures';
import { PLACEHOLDER_EMPLOYEE } from '../constants';

describe('pontoExport (Folha 16 a 15 -> SinergyRH)', () => {
  it('gera período 16/11 a 15/12 corretamente com 30 dias', () => {
    const days = getPayrollPeriodDates(2026, 12);
    expect(days).toHaveLength(30); // Nov tem 30 dias: 16..30 (15) + 01..15 (15)
    expect(days[0]).toEqual({ iso: '2026-11-16', br: '16/11/2026', monthKey: '2026-11', dayIdx: 15 });
    expect(days[days.length - 1]).toEqual({ iso: '2026-12-15', br: '15/12/2026', monthKey: '2026-12', dayIdx: 14 });
  });

  it('trata virada de ano na folha de janeiro (16/12/2025 a 15/01/2026)', () => {
    const days = getPayrollPeriodDates(2026, 1);
    expect(days).toHaveLength(31); // Dez tem 31 dias: 16..31 (16) + 01..15 (15)
    expect(days[0].br).toBe('16/12/2025');
    expect(days[0].monthKey).toBe('2025-12');
    expect(days[days.length - 1].br).toBe('15/01/2026');
    expect(days[days.length - 1].monthKey).toBe('2026-01');
  });

  it('normaliza formatos de horário do Rhescala para HH:MM', () => {
    expect(parseRhescalaHourRange('10h às 19h24')).toEqual({ inicio: '10:00', fim: '19:24' });
    expect(parseRhescalaHourRange('12h36 às 22h')).toEqual({ inicio: '12:36', fim: '22:00' });
    expect(parseRhescalaHourRange('10:00 - 18:20')).toEqual({ inicio: '10:00', fim: '18:20' });
    expect(parseRhescalaHourRange('10h-16h15')).toEqual({ inicio: '10:00', fim: '16:15' });
    expect(parseRhescalaHourRange('')).toBeNull();
  });

  it('monta payload combinando os 2 meses com matrícula, turnos, horários e exclui placeholder', () => {
    const novShifts = Array(30).fill('T');
    novShifts[15] = 'T'; // 16/11
    novShifts[16] = 'F'; // 17/11
    novShifts[19] = 'FF 20/11'; // 20/11
    novShifts[20] = 'AT'; // 21/11

    const novHours = Array(30).fill('10h às 18h20');

    const decShifts = Array(31).fill('T');
    decShifts[13] = 'T'; // 14/12
    decShifts[14] = 'FE'; // 15/12
    const decHours = Array(31).fill('10h às 19h24');

    const emp = createTestEmployee({
      id: 'emp-erika',
      matricula: '110883',
      name: 'ERIKA MONIQUE FONSECA DA',
      jornada: '5x2',
      workPeriod: '10h às 19h24',
      shifts: { '2026-11': novShifts, '2026-12': decShifts },
      dailyHours: { '2026-11': novHours, '2026-12': decHours },
    });

    // Colaborador desligado no meio do período ainda deve aparecer com N/A após o desligamento
    const firedEmp = createTestEmployee({
      id: 'emp-fired',
      matricula: '999999',
      name: 'Desligado Dezembro',
      status: 'inactive',
      firedAt: '2026-12-05',
      shifts: { '2026-11': Array(30).fill('T'), '2026-12': Array(31).fill('T') },
      dailyHours: { '2026-11': Array(30).fill('12h36 às 22h'), '2026-12': Array(31).fill('12h36 às 22h') },
    });

    const payload = buildPontoExportPayload([PLACEHOLDER_EMPLOYEE, emp, firedEmp], 2026, 12);

    expect(payload.system).toBe('rhescala-ponto');
    expect(payload.periodo.inicio).toBe('16/11/2026');
    expect(payload.periodo.fim).toBe('15/12/2026');
    expect(payload.colaboradores).toHaveLength(2);

    const erika = payload.colaboradores.find(c => c.id === 'emp-erika')!;
    expect(erika.matricula).toBe('110883');
    expect(erika.dias['16/11/2026']).toEqual({
      tipo: 'T',
      label: 'Trabalho',
      inicio: '10:00',
      fim: '18:20',
      raw: '10h às 18h20',
    });
    expect(erika.dias['17/11/2026']).toEqual({ tipo: 'F', label: 'Folga' });
    expect(erika.dias['20/11/2026']).toEqual({
      tipo: 'FF',
      label: 'Folga Feriado (FF 20/11)',
      detalhe: 'FF 20/11',
    });
    expect(erika.dias['21/11/2026']).toEqual({ tipo: 'AT', label: 'Atestado Médico' });
    expect(erika.dias['14/12/2026'].inicio).toBe('10:00');
    expect(erika.dias['14/12/2026'].fim).toBe('19:24');
    expect(erika.dias['15/12/2026']).toEqual({ tipo: 'FE', label: 'Férias' });

    const fired = payload.colaboradores.find(c => c.id === 'emp-fired')!;
    expect(fired.dias['05/12/2026'].tipo).toBe('T');
    expect(fired.dias['06/12/2026'].tipo).toBe('N/A');
  });
});
