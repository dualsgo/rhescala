import { describe, it, expect } from 'vitest';
import {
  applyMonthUpdate,
  generateCleanMonthScheduleWithReport,
} from '../src/engine/orchestration/month-generator';
import { auditEmployeeWeeklyRests } from '../src/engine/audit/schedule-intelligence';
import { findSundayViolations } from '../src/engine/clt/sunday-rotation';
import { getLeadingCrossoverWeekDaysCount } from '../src/engine/config/monday-weeks';
import { DEFAULT_JORNADA_SETTINGS, DEFAULT_SCHEDULE_RULES } from '../src/engine/config/schedule-constants';
import { resolveMonthGuidelines } from '../src/engine/config/guidelines';
import { createTestEmployee } from './fixtures';
import { Employee, ShiftType } from '../types';

describe('Preservação e adaptação da semana de virada (Seg–Dom) ao criar o mês seguinte', () => {
  const makeDecemberBaseShifts = (): ShiftType[] => {
    const s: ShiftType[] = Array(31).fill('T');
    // Semanas anteriores de Dezembro conformes
    s[4] = 'F';
    s[11] = 'F';
    s[15] = 'F';
    s[19] = 'F'; // Dom 20/12 folga
    s[22] = 'F';
    s[24] = 'LF'; // Sex 25/12 Natal
    s[25] = 'F';
    return s;
  };

  it('1. getLeadingCrossoverWeekDaysCount calcula exatamente os dias iniciais compartilhados com o mês anterior', () => {
    // Jan/2027 começa numa Sexta (01/01 Sex, 02/01 Sáb, 03/01 Dom -> 3 dias)
    expect(getLeadingCrossoverWeekDaysCount(2027, 0)).toBe(3);
    // Fev/2027 começa numa Segunda (01/02 Seg -> 0 dias compartilhados)
    expect(getLeadingCrossoverWeekDaysCount(2027, 1)).toBe(0);
    // Nov/2026 começa num Domingo (01/11 Dom -> 1 dia compartilhado)
    expect(getLeadingCrossoverWeekDaysCount(2026, 10)).toBe(1);
  });

  it('2. Motor V2 (Criar Mês com diretrizes): preserva folgas e trabalhos já marcados em 01..03/01 e adapta 1x1 de domingos e semanas seguintes sem alertas', () => {
    const team: Employee[] = Array.from({ length: 8 }, (_, idx) => {
      const dec = makeDecemberBaseShifts();
      // Dom 27/12 (idx 26): pares trabalham, ímpares folgam
      dec[26] = idx % 2 === 0 ? 'T' : 'F';

      // Semana de virada Seg 28/12 (idx 27) .. Qui 31/12 (idx 30):
      // - Colab 0 e 1: apenas 1 folga em Dezembro (Ter 29/12), e gestor já marcou a 2ª folga em Sáb 02/01 ou Dom 03/01!
      // - Colab 2 e 3: já cumpriram 2 folgas em Dezembro (Seg 28/12 e Qua 30/12) e gestor marcou trabalho 'T' em 02/01 e 03/01!
      // - Demais (4..7): sem marcação prévia em Jan/2027, motor deve fechar a semana 28/12–03/01 automaticamente!
      if (idx === 0 || idx === 1) {
        dec[28] = 'F'; // 1 folga em 29/12
      } else if (idx === 2 || idx === 3) {
        dec[27] = 'F'; // 1ª folga em 28/12
        dec[29] = 'F'; // 2ª folga em 30/12
      } else {
        dec[28 + (idx % 2)] = 'F'; // 1 folga em Dezembro -> falta 1 em 02/01 ou 03/01
      }

      const janPreMarked: Record<string, ShiftType[]> = {};
      if (idx === 0) {
        // Trabalhou Dom 27/12 -> gestor já marcou folga no Sáb 02/01 e Trabalho no Dom 03/01 (exceção manual deliberada)
        // OU melhor: gestor marcou Trabalho Sáb 02/01 e Folga Dom 03/01 para fechar 1x1 + 2ª folga!
        const jan = Array(31).fill('T') as ShiftType[];
        jan[0] = 'LF';
        jan[1] = 'T'; // Sáb 02/01 trabalha
        jan[2] = 'F'; // Dom 03/01 folga marcada pelo gestor
        janPreMarked['2027-01'] = jan;
      } else if (idx === 1) {
        // Folgou Dom 27/12 -> gestor marcou Folga no Sáb 02/01 e Trabalho no Dom 03/01!
        const jan = Array(31).fill('T') as ShiftType[];
        jan[0] = 'LF';
        jan[1] = 'F'; // Sáb 02/01 folga marcada pelo gestor
        jan[2] = 'T'; // Dom 03/01 trabalho marcado pelo gestor
        janPreMarked['2027-01'] = jan;
      } else if (idx === 2) {
        // Já teve 2 folgas em 28 e 30/12; trabalhou 27/12, mas gestor travou F em 03/01 ou T em 02/01
        // Vamos testar idx=3 (folgou 27/12, já teve 2 folgas em 28 e 30/12 -> gestor deixou T em 02/01 e T em 03/01)
      }
      if (idx === 3) {
        const jan = Array(31).fill('T') as ShiftType[];
        jan[0] = 'LF';
        jan[1] = 'T'; // Sáb 02/01 trabalho travado
        jan[2] = 'T'; // Dom 03/01 trabalho travado
        janPreMarked['2027-01'] = jan;
      }

      return createTestEmployee({
        id: `emp-${idx}`,
        name: `Colab ${idx}`,
        jornada: '5x2',
        cargo: idx < 2 ? 'Caixa' : 'Vendas',
        primaryRole: idx < 2 ? 'Caixa' : 'Vendas',
        workPeriod: idx % 2 === 0 ? '10h às 19h24' : '12h36 às 22h',
        shiftName: idx % 2 === 0 ? 'Abertura' : 'Fechamento',
        preferredDayOff: idx === 3 ? 'Sábado' : ['Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira'][idx % 4],
        shifts: {
          '2026-12': dec,
          ...janPreMarked,
        },
      });
    });

    const settings = {
      ...DEFAULT_JORNADA_SETTINGS,
      minSundayWorkers: 4,
      rulesConfig: { ...DEFAULT_SCHEDULE_RULES, useSmartRestAllocatorV2: true },
    };
    const guidelines = resolveMonthGuidelines(0, settings);

    const { employees: generated } = generateCleanMonthScheduleWithReport(
      team,
      2027,
      0, // Janeiro 2027
      [],
      [],
      settings,
      undefined,
      'suggested_retro',
      guidelines
    );

    const emp0 = generated.find(e => e.id === 'emp-0')!;
    const emp1 = generated.find(e => e.id === 'emp-1')!;
    const emp3 = generated.find(e => e.id === 'emp-3')!;

    // 1) Marcações prévias de 01/01..03/01 preservadas intactas
    expect(emp0.shifts['2027-01'].slice(0, 3)).toEqual(['LF', 'T', 'F']);
    expect(emp1.shifts['2027-01'].slice(0, 3)).toEqual(['LF', 'F', 'T']);
    expect(emp3.shifts['2027-01'].slice(0, 3)).toEqual(['LF', 'T', 'T']);

    // 2) Adaptação do domingo seguinte (10/01, idx 9) ao que foi travado em 03/01 (idx 2):
    // emp1 e emp3 trabalharam em 03/01 -> no revezamento 1x1 devem folgar em 10/01!
    expect(emp1.shifts['2027-01'][9]).toBe('F');
    expect(emp3.shifts['2027-01'][9]).toBe('F');

    // 3) Nenhuma violação semanal 5x2 (Seg–Dom) em Janeiro nem na virada 28/12–03/01 para nenhum colaborador
    for (const emp of generated) {
      const decViolations = auditEmployeeWeeklyRests(emp, 2026, 11);
      const janViolations = auditEmployeeWeeklyRests(emp, 2027, 0);
      expect(decViolations, `Violação Dezembro ${emp.id}`).toEqual([]);
      expect(janViolations, `Violação Janeiro ${emp.id}`).toEqual([]);

      // Nenhum colaborador ultrapassa 6 dias seguidos na costura Dezembro -> Janeiro
      const stitched = [...emp.shifts['2026-12'].slice(-6), ...emp.shifts['2027-01']];
      let streak = 0;
      for (const s of stitched) {
        if (s === 'T') {
          streak++;
          expect(streak, `Streak > 6 para ${emp.id}`).toBeLessThanOrEqual(6);
        } else {
          streak = 0;
        }
      }
    }

    // 4) Zero quebras de domingo 1x1 na virada Dez/2026 -> Jan/2027
    expect(findSundayViolations(generated, { year: 2027, month: 0 })).toEqual([]);
  });

  it('3. Motor V1 (applyMonthUpdate direto com crossoverLockedDays): preserva dias travados e contabiliza folgas do fim do mês anterior', () => {
    const dec0 = makeDecemberBaseShifts();
    dec0[26] = 'F'; // Dom 27/12 folgou
    dec0[28] = 'F'; // Ter 29/12 (1ª folga da semana 28/12–03/01)

    const dec1 = makeDecemberBaseShifts();
    dec1[26] = 'F'; // Dom 27/12 folgou
    dec1[27] = 'F'; // Seg 28/12 (1ª folga)
    dec1[29] = 'F'; // Qua 30/12 (2ª folga já cumprida em Dezembro!)

    const empLocked = createTestEmployee({
      id: 'v1-locked',
      jornada: '5x2',
      preferredDayOff: 'Segunda-feira',
      crossoverLockedDays: { '2027-01': [0, 1, 2] },
      shifts: {
        '2026-12': dec0,
        '2027-01': ['LF', 'F', 'T', ...Array(28).fill('T')] as ShiftType[],
      },
    });

    const empUnlockedClosedInDec = createTestEmployee({
      id: 'v1-closed-in-dec',
      jornada: '5x2',
      preferredDayOff: 'Sábado', // Sábado 02/01 NÃO deve receber 3ª folga redundante pois já teve 2 em 28 e 30/12!
      shifts: {
        '2026-12': dec1,
      },
    });

    const res = applyMonthUpdate(
      [empLocked, empUnlockedClosedInDec],
      2027,
      0,
      [],
      [],
      { ...DEFAULT_JORNADA_SETTINGS, minSundayWorkers: 1 }
    );

    expect(res['v1-locked'].shifts.slice(0, 3)).toEqual(['LF', 'F', 'T']);
    // Como trabalhou Dom 03/01 travado, no Dom 10/01 (idx 9) deve folgar pelo 1x1
    expect(res['v1-locked'].shifts[9]).toBe('F');

    // Colaborador que já fechou 2 folgas em 28 e 30/12 não recebe folga extra desnecessária no Sábado 02/01
    expect(res['v1-closed-in-dec'].shifts[1]).toBe('T');
  });
});
