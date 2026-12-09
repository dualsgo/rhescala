import { describe, it, expect } from 'vitest';
import { detectInconsistencies } from '../components/InconsistencyPanel';
import { auditEmployeeWeeklyRests } from '../src/engine/audit/schedule-intelligence';
import { createTestEmployee } from './fixtures';

/**
 * Auditoria por semana Segunda–Domingo na Central de Alertas.
 *
 * Dezembro/2026: semanas Seg–Dom 30/11–06/12, 07–13/12 (6x1),
 * 14–20/12 e 21–27/12 (5x2, desde 14/12), 28/12–03/01/2027.
 * Base: folga em tudo (nov/dez/jan), e cada caso liga só os dias
 * trabalhados do cenário — assim nenhum outro alerta interfere.
 */
function empWithWorkDays(
  workDec: number[],
  overrides: Record<number, string> = {},
  extraShifts: Record<string, string[]> = {}
) {
  const dec = Array(31).fill('F');
  for (const d of workDec) dec[d - 1] = 'T';
  for (const [d, s] of Object.entries(overrides)) dec[Number(d) - 1] = s;
  return createTestEmployee({
    id: 'emp-semana',
    name: 'Semana Teste',
    jornada: '6x1',
    preferredDayOff: 'Nenhum',
    hiredAt: '2026-11-01',
    shifts: {
      '2026-11': Array(30).fill('F'),
      '2026-12': dec,
      '2027-01': Array(31).fill('F'),
      ...extraShifts,
    },
  });
}

const issuesOf = (emp: ReturnType<typeof empWithWorkDays>, type: string) =>
  detectInconsistencies([emp], 2026, 11).filter(i => i.empId === emp.id && i.type === type);

describe('Central de Alertas — auditoria por semana Seg–Dom', () => {
  it('falso positivo: 6 dias corridos entre duas semanas 5x2 válidas não alerta', () => {
    // Semana 14–20/12: folga seg/ter, trabalha qua–dom (2/2 OK).
    // Semana 21–27/12: trabalha seg, folga ter e dom (2/2 OK).
    // Sequência corrida qua 16 → seg 21 = 6 dias (teto legal CLT).
    const emp = empWithWorkDays([16, 17, 18, 19, 20, 21, 23, 24, 26], { 25: 'LF' });
    expect(issuesOf(emp, 'consecutive_work')).toEqual([]);
    expect(issuesOf(emp, 'weekly_rest')).toEqual([]);
  });

  it('falso negativo: semana 5x2 com 1 única folga alerta mesmo sem sequência longa', () => {
    // 14–20/12: T seg–qua, F qui, T sex–dom; folga seg 21.
    const emp = empWithWorkDays([14, 15, 16, 18, 19, 20]);
    expect(issuesOf(emp, 'consecutive_work')).toEqual([]);
    const weekly = issuesOf(emp, 'weekly_rest');
    expect(weekly).toHaveLength(1);
    expect(weekly[0].detail).toContain('14/12–20/12');
    expect(weekly[0].detail).toContain('apenas 1 folga');
    expect(weekly[0].fix?.newShift).toBe('F');
  });

  it('semana do Natal: LF não conta como folga — 0 folgas na semana alerta', () => {
    // 21–27/12: T 21–24, LF 25, T 26–27. A sequência corrida zera no
    // LF, mas a semana fecha com 0/2 folgas da jornada.
    const emp = empWithWorkDays([21, 22, 23, 24, 26, 27], { 25: 'LF' });
    expect(issuesOf(emp, 'consecutive_work')).toEqual([]);
    const weekly = issuesOf(emp, 'weekly_rest');
    expect(weekly).toHaveLength(1);
    expect(weekly[0].detail).toContain('21/12–27/12');
    expect(weekly[0].detail).toContain('apenas 0 folga');
    expect(weekly[0].detail).toContain('falta(m) 2');
  });

  it('LF só completa a folga semanal com lfCountsAsRest ligado', () => {
    // 21–27/12: F 22, LF 25, trabalho nos demais dias úteis da semana.
    const emp = empWithWorkDays([21, 23, 24, 26, 27], { 25: 'LF' });
    const semLf = detectInconsistencies([emp], 2026, 11).filter(
      i => i.type === 'weekly_rest'
    );
    expect(semLf).toHaveLength(1);
    const comLf = detectInconsistencies([emp], 2026, 11, undefined, {
      lfCountsAsRest: true,
    }).filter(i => i.type === 'weekly_rest');
    expect(comLf).toEqual([]);
  });

  it('7+ dias corridos continua violação do teto legal CLT', () => {
    // T 14–20/12 (7 dias seguidos), folga 21.
    const emp = empWithWorkDays([14, 15, 16, 17, 18, 19, 20]);
    const consecutive = issuesOf(emp, 'consecutive_work');
    expect(consecutive).toHaveLength(1);
    expect(consecutive[0].dayIdx).toBe(19); // 20/12, o 7º dia
    expect(consecutive[0].detail).toContain('teto legal de 6 dias corridos');
    // E a semana sem nenhuma folga também é sinalizada.
    expect(issuesOf(emp, 'weekly_rest')).toHaveLength(1);
  });

  it('6x1 antes de 14/12: 1 folga na semana Seg–Dom fecha a jornada', () => {
    // Semana 07–13/12 (6x1): F seg 07, T ter–dom (6 dias corridos).
    const emp = empWithWorkDays([8, 9, 10, 11, 12, 13]);
    expect(issuesOf(emp, 'consecutive_work')).toEqual([]);
    expect(issuesOf(emp, 'weekly_rest')).toEqual([]);
  });

  it('6x1 antes de 14/12: semana sem nenhuma folga alerta pedindo 1', () => {
    const emp = empWithWorkDays([7, 8, 9, 10, 11, 12, 13]);
    const weekly = auditEmployeeWeeklyRests(emp, 2026, 11);
    const semana6x1 = weekly.find(w => w.weekStartDate === '2026-12-07');
    expect(semana6x1).toBeDefined();
    expect(semana6x1?.jornada).toBe('6x1');
    expect(semana6x1?.requiredRests).toBe(1);
    expect(semana6x1?.missingRests).toBe(1);
  });

  it('mês vizinho nas pontas: folgas de dezembro fecham a semana vista em janeiro', () => {
    // Semana 28/12–03/01: folgas seg 28 e ter 29 (dezembro),
    // trabalho qua 30/12 a dom 03/01. Vista de janeiro/2027, a
    // semana tem as 2 folgas — nenhum alerta para ela.
    const jan = Array(31).fill('F');
    jan[0] = 'T'; // 01/01 sex
    jan[1] = 'T'; // 02/01 sáb
    jan[2] = 'T'; // 03/01 dom
    const emp = empWithWorkDays([30, 31], {}, { '2027-01': jan });
    const weeklyJan = auditEmployeeWeeklyRests(emp, 2027, 0);
    expect(weeklyJan.find(w => w.weekStartDate === '2026-12-28')).toBeUndefined();
  });

  it('mês vizinho sem escala gerada: semana da ponta não é auditada às cegas', () => {
    // Sem matriz de dezembro: os dias 28–31/12 são desconhecidos, a
    // semana 28/12–03/01 não pode gerar alerta presumindo trabalho.
    const jan = Array(31).fill('T');
    const emp = createTestEmployee({
      id: 'emp-sem-dez',
      jornada: '6x1',
      preferredDayOff: 'Nenhum',
      hiredAt: '2026-11-01',
      shifts: { '2027-01': jan },
    });
    const weeklyJan = auditEmployeeWeeklyRests(emp, 2027, 0);
    expect(weeklyJan.find(w => w.weekStartDate === '2026-12-28')).toBeUndefined();
  });
});
