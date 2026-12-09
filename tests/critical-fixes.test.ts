import { describe, it, expect } from 'vitest';
import { applyMonthUpdateWithReport } from '../src/engine/orchestration/month-generator';
import { DEFAULT_JORNADA_SETTINGS } from '../src/engine/config/schedule-constants';
import { isWorkingShift } from '../src/engine/shifts/shift-predicates';
import {
  computeWorkStreaks,
  countWorkingOnDay,
  detectConsecutiveWorkViolations,
  getEffectiveShiftsForMonth,
  normalizeDecisionReasonsForMonth,
  resolveDecisionReason,
} from '../src/engine/shifts/effective-shift';
import { getPrevMonthWorkStreak } from '../src/engine/clt/clt-rules';
import { evaluateEmployeeFiveByTwoWindow } from '../src/engine/config/five-by-two-weeks';
import { detectInconsistencies } from '../components/InconsistencyPanel';
import { migrateLegacyEmployeeData } from '../src/services/scheduleMigrationService';
import { createTestEmployee } from './fixtures';

function countMaxWorkingRun(shifts: readonly (string | undefined | null)[]): number {
  let run = 0;
  let max = 0;
  for (const s of shifts) {
    if (isWorkingShift(s)) {
      run++;
      max = Math.max(max, run);
    } else {
      run = 0;
    }
  }
  return max;
}

describe('Correções críticas 1–5 (inspeção de 07/12/2026)', () => {
  describe('Item 1 — novo colaborador nasce com a jornada aplicada e auditável', () => {
    it('gera a escala inicial do mês com folgas, domingos e loja fechada — nunca "T" nos 31 dias', () => {
      const emp = createTestEmployee({
        id: 'emp-novo',
        name: 'Novo Colaborador',
        jornada: '6x1',
        preferredDayOff: 'Segunda-feira',
        workPeriod: '10h às 18h20',
        hiredAt: '2026-12-01',
        shifts: {},
        dailyHours: {},
      });

      const { data } = applyMonthUpdateWithReport(
        [emp],
        2026,
        11, // dezembro/2026
        [],
        [],
        DEFAULT_JORNADA_SETTINGS,
        undefined,
        'suggested_retro',
        emp.id,
      );
      const generated = data[emp.id];
      expect(generated).toBeDefined();
      expect(generated.shifts).toHaveLength(31);

      // 25/12 (Loja Fechada) nunca é dia de trabalho.
      expect(generated.shifts[24]).toBe('LF');
      // Segunda-feira é a folga fixa: 07/12 é segunda.
      expect(generated.shifts[6]).toBe('F');
      // Há folgas no mês e nenhum trecho de 7+ dias seguidos de trabalho.
      expect(generated.shifts).toContain('F');
      expect(countMaxWorkingRun(generated.shifts)).toBeLessThanOrEqual(6);

      // A escala gerada é auditável: os turnos efetivos são os gerados e
      // os motivos são coerentes com os turnos.
      const withGenerated = { ...emp, shifts: { '2026-12': generated.shifts } };
      const effective = getEffectiveShiftsForMonth(withGenerated, 2026, 11);
      expect(effective).toEqual(generated.shifts);
      for (let d = 0; d < generated.shifts.length; d++) {
        expect(resolveDecisionReason(generated.shifts[d], generated.decisionReasons?.[d])).toBe(
          generated.decisionReasons?.[d],
        );
      }
    });
  });

  describe('Item 2 — auditoria de dias consecutivos sinaliza TODAS as violações', () => {
    it('computeWorkStreaks reporta uma violação por sequência infratora', () => {
      // T 01–07, F 08, T 09–31 (dezembro/2026, 6x1 até 15/12).
      const shifts = [
        ...Array(7).fill('T'),
        'F',
        ...Array(23).fill('T'),
      ];
      const { violations } = computeWorkStreaks(shifts, 0, 6);
      expect(violations.map(v => v.dayIdx)).toEqual([6, 14]);
    });

    it('detectInconsistencies alerta a 2ª sequência (09–31) além da 1ª (01–07)', () => {
      // Novembro/2026 (30 dias, jornada 6x1 o mês inteiro, sem transição 5x2):
      // T 01–07, F 08, T 09–23, F 24, T 25–30.
      const shiftsNov = [
        ...Array(7).fill('T'),
        'F',
        ...Array(15).fill('T'),
        'F',
        ...Array(6).fill('T'),
      ];
      const emp = createTestEmployee({
        id: 'emp-viol',
        jornada: '6x1',
        preferredDayOff: 'Nenhum',
        hiredAt: '2026-11-01',
        shifts: { '2026-11': shiftsNov },
      });
      const issues = detectInconsistencies([emp], 2026, 10).filter(
        i => i.type === 'consecutive_work',
      );
      expect(issues.map(i => i.dayIdx)).toEqual([6, 14]);
      expect(issues[1].detail).toContain('dia 9 → dia 15');
    });
  });

  describe('Item 3 — totais derivados da mesma fonte da grade', () => {
    it('countWorkingOnDay usa o turno efetivo (dia ausente na matriz = T, como na grade)', () => {
      const a = createTestEmployee({ id: 'a', shifts: { '2026-12': Array(31).fill('T') } });
      const b = createTestEmployee({
        id: 'b',
        shifts: { '2026-12': [...Array(8).fill('T'), 'F', ...Array(22).fill('T')] },
      });
      // Sem matriz no mês: a grade exibe 'T' (fallback) — o total conta igual.
      const c = createTestEmployee({ id: 'c', shifts: {} });

      expect(countWorkingOnDay([a, b, c], 2026, 11, 0)).toBe(3);
      expect(countWorkingOnDay([a, b, c], 2026, 11, 8)).toBe(2);
      // 25/12 é loja fechada para quem tem a escala gerada, mas quem não
      // tem matriz continua 'T' no efetivo — o contador reflete a grade.
      expect(countWorkingOnDay([c], 2026, 11, 24)).toBe(1);
    });

    it('countWorkingOnDay ignora quem não estava ativo no mês (admitido depois)', () => {
      const ativo = createTestEmployee({ id: 'ativo', shifts: { '2026-12': Array(31).fill('T') } });
      const admitidoDepois = createTestEmployee({
        id: 'depois',
        hiredAt: '2027-01-05',
        shifts: { '2026-12': Array(31).fill('T') },
      });
      expect(countWorkingOnDay([ativo, admitidoDepois], 2026, 11, 0)).toBe(1);
    });
  });

  describe('Item 4 — motivo coerente com o status da célula', () => {
    it('resolveDecisionReason nunca devolve motivo de folga para dia de trabalho e vice-versa', () => {
      expect(resolveDecisionReason('T', 'CLT_MAX_STREAK_GUARD')).toBe('REGULAR_WORK');
      expect(resolveDecisionReason('T', 'PREFERRED_DAY_OFF')).toBe('REGULAR_WORK');
      expect(resolveDecisionReason('T', 'SUNDAY_ROTATION_OFF')).toBe('REGULAR_WORK');
      expect(resolveDecisionReason('F', 'REGULAR_WORK')).toBe('PREFERRED_DAY_OFF');
      expect(resolveDecisionReason('FF', 'REGULAR_WORK')).toBe('PREFERRED_DAY_OFF');
      expect(resolveDecisionReason('F', 'SUNDAY_ROTATION_OFF')).toBe('SUNDAY_ROTATION_OFF');
      expect(resolveDecisionReason('AT', 'REGULAR_WORK')).toBe('LEGAL_IMMUTABLE');
      expect(resolveDecisionReason('C', 'REGULAR_WORK')).toBe('LEGAL_IMMUTABLE');
      expect(resolveDecisionReason('LF', 'REGULAR_WORK')).toBe('LEGAL_IMMUTABLE');
    });

    it('normalizeDecisionReasonsForMonth corrige os exemplos da inspeção', () => {
      // THAIS 22/12 (T com motivo de folga), JHEFERSON 04/12 (F com motivo
      // de trabalho), LEONARA 01/12 (AT com motivo de trabalho).
      const { reasons, changed } = normalizeDecisionReasonsForMonth(
        ['T', 'F', 'FF', 'AT'],
        {
          0: 'CLT_MAX_STREAK_GUARD',
          1: 'REGULAR_WORK',
          2: 'REGULAR_WORK',
          3: 'REGULAR_WORK',
        },
      );
      expect(changed).toBe(true);
      expect(reasons).toEqual({
        0: 'REGULAR_WORK',
        1: 'PREFERRED_DAY_OFF',
        2: 'PREFERRED_DAY_OFF',
        3: 'LEGAL_IMMUTABLE',
      });
    });

    it('migrateLegacyEmployeeData normaliza motivos contraditórios ao carregar', () => {
      const emp = createTestEmployee({
        id: 'emp-motivo',
        shifts: { '2026-12': ['T', 'F'] },
        decisionReasons: { '2026-12': { 0: 'CLT_MAX_STREAK_GUARD', 1: 'REGULAR_WORK' } },
      });
      const { employees, hasChanged } = migrateLegacyEmployeeData([emp]);
      expect(hasChanged).toBe(true);
      expect(employees[0].decisionReasons?.['2026-12']).toEqual({
        0: 'REGULAR_WORK',
        1: 'PREFERRED_DAY_OFF',
      });
    });
  });

  describe('Item 5 — AT e C não contam como dia trabalhado', () => {
    it('computeWorkStreaks zera o contador em AT e em C', () => {
      const { streaks, violations } = computeWorkStreaks(
        ['T', 'T', 'AT', 'T', 'T', 'C', 'T'],
        0,
        6,
      );
      expect(streaks).toEqual([1, 2, 0, 1, 2, 0, 1]);
      expect(violations).toEqual([]);
    });

    it('getPrevMonthWorkStreak ignora atestado registrado só na lista de atestados', () => {
      // Escala de novembro toda 'T', mas atestado de 28–30/11: o streak
      // que entra em dezembro é 0, não 3.
      const emp = createTestEmployee({
        id: 'emp-at',
        shifts: { '2026-11': Array(30).fill('T') },
        atestados: [{ id: 'at-1', start: '2026-11-28', end: '2026-11-30' }],
        atestadoStart: '2026-11-28',
        atestadoEnd: '2026-11-30',
      });
      expect(getPrevMonthWorkStreak([emp], 2026, 11).get('emp-at')).toBe(0);
    });

    it('getPrevMonthWorkStreak não conta curso (C) como trabalho', () => {
      const emp = createTestEmployee({
        id: 'emp-c',
        shifts: { '2026-11': [...Array(28).fill('T'), 'C', 'T'] },
      });
      // Último dia é T, mas o anterior é C: o streak de entrada é 1.
      expect(getPrevMonthWorkStreak([emp], 2026, 11).get('emp-c')).toBe(1);
    });

    it('detectInconsistencies não sinaliza atestado 01–04/12 como dias trabalhados', () => {
      // LEONARA: AT 01–04/12, T 05–10/12 (6 dias) — sem violação.
      const shiftsDec = ['AT', 'AT', 'AT', 'AT', ...Array(6).fill('T'), ...Array(21).fill('F')];
      const emp = createTestEmployee({
        id: 'emp-leo',
        jornada: '6x1',
        preferredDayOff: 'Nenhum',
        hiredAt: '2026-12-01',
        shifts: { '2026-12': shiftsDec },
        atestados: [{ id: 'at-1', start: '2026-12-01', end: '2026-12-04' }],
        atestadoStart: '2026-12-01',
        atestadoEnd: '2026-12-04',
      });
      const issues = detectInconsistencies([emp], 2026, 11).filter(
        i => i.type === 'consecutive_work',
      );
      expect(issues).toEqual([]);
    });

    it('janela 5x2 do aprendiz não conta o dia de curso como trabalho', () => {
      const emp = createTestEmployee({
        id: 'emp-aprendiz',
        isYoungApprentice: true,
        courseDay: 'Terça-feira',
        shifts: {
          '2026-12': [
            // Semana 07–13/12: seg T, ter C, qua–sex T, sáb/dom F.
            ...Array(6).fill('F'),
            'T', 'C', 'T', 'T', 'T', 'F', 'F',
            ...Array(18).fill('T'),
          ],
        },
        dailyHours: {},
      });
      const windowDays = [7, 8, 9, 10, 11, 12, 13].map((num, i) => ({
        num,
        dayIdx: num - 1,
        dow: [1, 2, 3, 4, 5, 6, 0][i],
        year: 2026,
        month: 11,
        monthKey: '2026-12',
        shortMonthLabel: 'DEZ' as const,
        weekday: ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB', 'DOM'][i],
        isSunday: i === 6,
        isHoliday: false,
        dateStr: `2026-12-${String(num).padStart(2, '0')}`,
        isFromPrevMonth: false,
        isFromNextMonth: false,
        isAdjacentMonth: false,
      }));
      const ev = evaluateEmployeeFiveByTwoWindow(emp, windowDays);
      expect(ev.workCount).toBe(4); // seg, qua, qui, sex — ter (curso) não conta
      expect(ev.restCount).toBe(3);
    });

    it('detectConsecutiveWorkViolations trata LF como descanso', () => {
      const { violations } = computeWorkStreaks(
        [...Array(6).fill('T'), 'LF', ...Array(6).fill('T')],
        0,
        6,
      );
      expect(violations).toEqual([]);
      expect(detectConsecutiveWorkViolations([...Array(7).fill('T')], 0, 6)).toHaveLength(1);
    });
  });
});
