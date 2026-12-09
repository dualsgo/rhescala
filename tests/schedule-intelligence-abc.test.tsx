// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import {
  buildScheduleSuggestions,
  computeCycleMetrics,
  getEmployeeCycleMetrics,
  isJornadaRestShift,
  maxConsecutiveSundaysOnDate,
  CycleDayInput,
} from '../src/engine/audit/schedule-intelligence';
import { buildSundayAssignments, findSundayViolations } from '../src/engine/clt/sunday-rotation';
import { applyMonthUpdate } from '../src/engine/orchestration/month-generator';
import { optimizeDecemberPeak } from '../src/engine/peaks/seasonal-peaks';
import { DEFAULT_JORNADA_SETTINGS } from '../src/engine/config/schedule-constants';
import { ShiftGrid } from '../components/ShiftGrid';
import { InconsistencyPanel, detectInconsistencies } from '../components/InconsistencyPanel';
import { DialogProvider } from '../contexts/DialogContext';
import { createTestEmployee } from './fixtures';
import { Employee } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const week = (start: string, shifts: string[]): CycleDayInput[] => {
  const base = new Date(`${start}T12:00:00`);
  return shifts.map((shift, i) => {
    const d = new Date(base);
    d.setDate(d.getDate() + i);
    const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { dateStr, shift, jornada: '5x2' as const };
  });
};

describe('A) Marcador de folga, contador e alerta obrigatório', () => {
  it('Jheferson: 1ª folga em 4/5 não reinicia o contador; dia seguinte continua 5/5', () => {
    // Semana Seg 14/12–Dom 20/12/2026: trabalha seg–qui (4), folga sex
    // (1ª folga), trabalha sáb (5/5), folga dom (2ª folga).
    const metrics = computeCycleMetrics(week('2026-12-14', ['T', 'T', 'T', 'T', 'F', 'T', 'F']));
    expect(metrics.map(m => m.cycleCounter)).toEqual([1, 2, 3, 4, 4, 5, 5]);
    expect(metrics[4].restOrdinal).toBe(1);
    expect(metrics[4].restLabel).toBe('1ª folga');
    expect(metrics[6].restOrdinal).toBe(2);
    expect(metrics[6].restLabel).toBe('2ª folga');
    expect(metrics[5].cycleCounter).toBe(5);
  });

  it('contador reinicia na segunda-feira da semana 5x2, mesmo se a anterior não completou', () => {
    const days = [
      ...week('2026-12-14', ['T', 'T', 'T', 'T', 'T', 'F', 'T']), // só 1 folga
      ...week('2026-12-21', ['T', 'F', 'T', 'T', 'T', 'T', 'F']),
    ];
    const metrics = computeCycleMetrics(days);
    // Domingo fecha a semana com 6 dias trabalhados (6/5 sinaliza o
    // excesso da própria semana), mas a segunda seguinte recomeça
    // em 1/5: nada é herdado da semana anterior.
    expect(metrics[6].cycleCounter).toBe(6);
    expect(metrics[7].cycleCounter).toBe(1);
    expect(metrics[7].missingRestsInWeek).toBe(0);
  });

  it('marco zero do 5x2: 14/12 é no máximo 1/5 e 15/12 no máximo 2/5, mesmo com histórico longo', () => {
    const emp = createTestEmployee({ id: 'marco-zero', name: 'Marco Zero', jornada: '6x1' });
    const dec = Array(31).fill('F');
    for (let i = 0; i <= 19; i++) dec[i] = 'T'; // 01..20/12 contínuo
    emp.shifts = { '2026-11': Array(30).fill('T'), '2026-12': dec };
    const metrics = getEmployeeCycleMetrics(emp, 2026, 11);
    expect(metrics.get('2026-12-14')?.cycleCounter).toBe(1);
    expect(metrics.get('2026-12-14')?.cycleLimit).toBe(5);
    expect(metrics.get('2026-12-15')?.cycleCounter).toBe(2);
    // A sequência corrida legal continua separada (teto CLT).
    expect(metrics.get('2026-12-15')?.consecutiveStreak).toBeGreaterThan(6);
  });

  it('contador após folga na primeira semana 5x2 não herda o pré-14/12', () => {
    const emp = createTestEmployee({ id: 'pos-folga', name: 'Pos Folga', jornada: '6x1' });
    const dec = Array(31).fill('F');
    for (let i = 0; i <= 12; i++) dec[i] = 'T'; // até 13/12 contínuo
    dec[13] = 'F'; // folga em 14/12
    dec[14] = 'T'; // trabalha 15/12: 1/5, nunca 6/5 ou 7/5
    dec[15] = 'T';
    emp.shifts = { '2026-11': Array(30).fill('T'), '2026-12': dec };
    const metrics = getEmployeeCycleMetrics(emp, 2026, 11);
    expect(metrics.get('2026-12-15')?.cycleCounter).toBe(1);
    expect(metrics.get('2026-12-16')?.cycleCounter).toBe(2);
  });

  it('nenhum início de ciclo a partir de 14/12 exibe contador herdado acima de 5/5', () => {
    const emp = createTestEmployee({ id: 'sem-heranca', name: 'Sem Heranca', jornada: '6x1' });
    emp.shifts = { '2026-11': Array(30).fill('T'), '2026-12': Array(31).fill('T') };
    const metrics = getEmployeeCycleMetrics(emp, 2026, 11);
    // Segundas-feiras 14, 21 e 28/12 sempre recomeçam em 1/5.
    for (const monday of ['2026-12-14', '2026-12-21', '2026-12-28']) {
      expect(metrics.get(monday)?.cycleCounter).toBe(1);
    }
    expect(metrics.get('2026-12-15')?.cycleCounter).toBe(2);
  });

  it('transição dezembro: 14/12 é o marco zero do 5x2 e mostra 1/5, sem herdar o 6x1', () => {
    const emp = createTestEmployee({ id: 'jheferson', name: 'Jheferson', jornada: '6x1' });
    const dec = Array(31).fill('F');
    for (let i = 8; i <= 13; i++) dec[i] = 'T'; // 09..14/12 contínuo
    emp.shifts = { '2026-11': Array(30).fill('F'), '2026-12': dec };
    const metrics = getEmployeeCycleMetrics(emp, 2026, 11);
    expect(metrics.get('2026-12-13')?.cycleCounter).toBe(5);
    expect(metrics.get('2026-12-13')?.cycleLimit).toBe(6);
    expect(metrics.get('2026-12-14')?.cycleCounter).toBe(1);
    expect(metrics.get('2026-12-14')?.cycleLimit).toBe(5);
  });

  it('alerta obrigatório só nos dias que precisam virar folga; impossível é diferente', () => {
    // Trabalha seg–sáb, folga dom: sábado é o único dia que fecha a 2ª folga.
    const corrigivel = computeCycleMetrics(week('2027-01-04', ['T', 'T', 'T', 'T', 'T', 'T', 'F']));
    expect(corrigivel.map(m => m.mandatoryRest)).toEqual([false, false, false, false, false, true, false]);
    expect(corrigivel.some(m => m.weekImpossible)).toBe(false);

    // Semana com LF + 1 folga real: LF não conta (padrão), falta 1 e o
    // último dia trabalhado é obrigatório.
    const comLf = computeCycleMetrics(week('2028-10-16', ['LF', 'T', 'T', 'T', 'T', 'T', 'F']));
    expect(comLf[0].restOrdinal).toBeNull();
    expect(comLf[5].mandatoryRest).toBe(true);
    expect(comLf[6].restOrdinal).toBe(1);

    // Sem nenhuma folga e só domingo restante convertível no fim:
    // sábado+domingo obrigatórios; se domingo for AT, impossível.
    const impossivel = computeCycleMetrics(week('2027-01-04', ['T', 'T', 'T', 'T', 'T', 'T', 'AT']));
    expect(impossivel[6].weekImpossible).toBe(false); // AT não é dia de trabalho
    expect(impossivel[5].weekImpossible).toBe(true);
    expect(impossivel[5].mandatoryRest).toBe(false);
  });

  it('status de folga do 5x2: F/FF/DO contam; LF só com configuração; AT/C não marcam', () => {
    expect(isJornadaRestShift('F')).toBe(true);
    expect(isJornadaRestShift('FF 2026-12-25')).toBe(true);
    expect(isJornadaRestShift('DO')).toBe(true);
    expect(isJornadaRestShift('LF')).toBe(false);
    expect(isJornadaRestShift('LF', true)).toBe(true);
    expect(isJornadaRestShift('AT')).toBe(false);
    expect(isJornadaRestShift('C')).toBe(false);
    const metrics = computeCycleMetrics(week('2027-01-04', ['F', 'T', 'FF', 'T', 'F', 'T', 'T']));
    expect(metrics.map(m => m.restOrdinal)).toEqual([1, null, 2, null, 3, null, null]);
    expect(metrics[4].restLabel).toContain('extra');
  });

  it('folga do mês vizinho conta na semana e recebe marcador', () => {
    const emp = createTestEmployee({ id: 'viz', jornada: '5x2' });
    emp.shifts = {
      '2026-11': [...Array(29).fill('T'), 'F'], // 30/11 segunda = folga
      '2026-12': ['T', 'T', 'T', 'T', 'T', 'F', ...Array(25).fill('T')],
    };
    const metrics = getEmployeeCycleMetrics(emp, 2026, 11);
    expect(metrics.get('2026-11-30')?.restOrdinal).toBe(1);
    expect(metrics.get('2026-12-06')?.restOrdinal).toBe(2);
  });
});

describe('C) Domingo 1x1', () => {
  it('vigência: teto 2 antes de 14/12/2026 e 1 a partir dela', () => {
    expect(maxConsecutiveSundaysOnDate('2026-12-13')).toBe(2);
    expect(maxConsecutiveSundaysOnDate('2026-12-20')).toBe(1);
    expect(maxConsecutiveSundaysOnDate('2028-10-01')).toBe(1);
  });

  it('alternância correta sem alerta; dois domingos seguidos quebram o 1x1', () => {
    const days = [
      ...week('2027-01-04', ['T', 'T', 'F', 'T', 'T', 'T', 'T']), // dom 10/01 trabalha
      ...week('2027-01-11', ['T', 'F', 'T', 'T', 'T', 'T', 'F']), // dom 17/01 folga
      ...week('2027-01-18', ['T', 'T', 'F', 'T', 'T', 'T', 'T']), // dom 24/01 trabalha
    ];
    const metrics = computeCycleMetrics(days);
    const sundays = metrics.filter(m => m.sunday);
    expect(sundays.map(s => s.sunday?.badgeText)).toEqual(['1x1?', '1x1✓', '1x1']);
    expect(sundays.some(s => s.sunday?.breaksRotation)).toBe(false);

    const quebrado = computeCycleMetrics([
      ...week('2027-01-04', ['T', 'T', 'F', 'T', 'T', 'T', 'T']),
      ...week('2027-01-11', ['T', 'F', 'T', 'T', 'T', 'T', 'T']),
    ]);
    const last = quebrado[quebrado.length - 1];
    expect(last.sunday?.breaksRotation).toBe(true);
    expect(last.sunday?.badgeText).toBe('1x1!');
    expect(last.sunday?.expected).toBe('rest');
  });

  it('virada de mês mantém a alternância usando o domingo anterior', () => {
    const emp = createTestEmployee({ id: 'dom', jornada: '5x2' });
    // Nov/2026: domingos 1, 8, 15, 22, 29. Trabalha 29/11.
    const nov = Array(30).fill('T');
    nov[28] = 'T';
    // Dez/2026: domingo 06/12 trabalha de novo -> quebra 1x1 já na virada.
    const dec = Array(31).fill('T');
    emp.shifts = { '2026-11': nov, '2026-12': dec };
    const metrics = getEmployeeCycleMetrics(emp, 2026, 11);
    // 06/12 é anterior à vigência 1x1 (14/12): regime 2x1, sem quebra.
    expect(metrics.get('2026-12-06')?.sunday?.regime).toBe('2x1');
    // 20/12 já é 1x1 e vem de domingo trabalhado em 13/12.
    expect(metrics.get('2026-12-20')?.sunday?.regime).toBe('1x1');
    expect(metrics.get('2026-12-20')?.sunday?.breaksRotation).toBe(true);
  });

  it('motor de domingos obriga folga após 1 domingo trabalhado no 1x1 (out/2028)', () => {
    const emps = Array.from({ length: 8 }, (_, i) => createTestEmployee({ id: `e${i}` }));
    const initial = new Map([['e0', 1]]);
    const { assignments } = buildSundayAssignments(
      emps, 2028, 9, [0, 7, 14, 21, 28], initial,
      { ...DEFAULT_JORNADA_SETTINGS, minSundayWorkers: 3 }
    );
    expect(assignments.get('e0')?.has(0)).toBe(true);
    // Ninguém trabalha dois domingos seguidos no mês gerado.
    for (const emp of emps) {
      const rests = assignments.get(emp.id)!;
      const worked = [0, 7, 14, 21, 28].map(d => !rests.has(d));
      for (let i = 1; i < worked.length; i++) {
        expect(worked[i] && worked[i - 1]).toBe(false);
      }
    }
  });

  it('findSundayViolations acusa o 2º domingo seguido no 1x1, não só o 3º', () => {
    const emp = createTestEmployee({
      id: 'v',
      name: 'Violador',
      shifts: { '2028-10': Array(31).fill('F').map((s, idx) => [0, 7].includes(idx) ? 'T' : s) },
    });
    const violations = findSundayViolations([emp], { year: 2028, month: 9 });
    expect(violations[0]?.date).toBe('2028-10-08');
  });
});

describe('B) Motor de sugestões', () => {
  const teamWithBarbosa = (): Employee[] => {
    // Semana Seg 14/12–Dom 20/12/2026 (índices 13..19).
    const mk = (id: string, name: string, weekShifts: string[], cargo: 'Vendas' | 'Caixa' = 'Vendas') => {
      const dec = Array(31).fill('T');
      weekShifts.forEach((s, i) => { dec[13 + i] = s; });
      // Demais semanas de dezembro corretas (2 folgas) para não gerar ruído:
      dec[20] = 'F'; dec[26] = 'F'; // semana 21–27
      dec[27] = 'F'; dec[28] = 'F'; // semana 28/12–03/01 (parte no mês)
      return createTestEmployee({
        id, name, cargo, primaryRole: cargo, jornada: '6x1',
        shifts: { '2026-11': Array(30).fill('T'), '2026-12': dec, '2027-01': Array(31).fill('T') },
      });
    };
    return [
      // Barbosa: 3 folgas na semana (ter, qui, dom); dobradinha não existe.
      mk('barbosa', 'Barbosa', ['T', 'F', 'T', 'F', 'T', 'T', 'F']),
      mk('a', 'Ana', ['T', 'T', 'F', 'T', 'T', 'F', 'T'], 'Caixa'),
      mk('b', 'Bia', ['F', 'T', 'T', 'T', 'F', 'T', 'T']),
      mk('c', 'Caio', ['T', 'T', 'T', 'F', 'T', 'T', 'F']),
      mk('d', 'Duda', ['T', 'F', 'T', 'T', 'T', 'T', 'F'], 'Caixa'),
      mk('e', 'Enzo', ['T', 'T', 'T', 'T', 'F', 'T', 'F']),
      mk('f', 'Fefa', ['F', 'T', 'T', 'T', 'T', 'F', 'T']),
      mk('g', 'Gabi', ['T', 'T', 'F', 'T', 'T', 'T', 'F']),
    ];
  };

  it('Barbosa com 3 folgas: sugere retirar exatamente uma, sem quebrar domingo 1x1', () => {
    const suggestions = buildScheduleSuggestions(teamWithBarbosa(), 2026, 11, { minWorkersPerDay: 3 });
    const barbosa = suggestions.filter(s => s.empId === 'barbosa' && s.kind === 'remove_extra_rest');
    expect(barbosa).toHaveLength(1);
    expect(barbosa[0].toShift).toBe('T');
    // Não sugere retirar a folga do domingo 20/12 se isso quebraria o
    // revezamento; e a sugestão explica o antes/depois.
    expect(barbosa[0].beforeLabel).toContain('3 folgas');
    expect(barbosa[0].afterLabel).toContain('2 folgas');
    expect(barbosa[0].reason).toContain('Barbosa');
  });

  it('escala correta não gera sugestão de folga extra/faltante', () => {
    const team = teamWithBarbosa().filter(e => e.id !== 'barbosa');
    const suggestions = buildScheduleSuggestions(team, 2026, 11, { minWorkersPerDay: 3 });
    expect(suggestions.filter(s => s.kind === 'remove_extra_rest' || s.kind === 'add_missing_rest')).toHaveLength(0);
  });

  it('folga faltando sugere dia sem furar o piso de cobertura', () => {
    const team = teamWithBarbosa();
    const barbosa = team[0];
    // Barbosa passa a ter só 1 folga na semana (domingo).
    barbosa.shifts['2026-12'][14] = 'T';
    barbosa.shifts['2026-12'][16] = 'T';
    const suggestions = buildScheduleSuggestions(team, 2026, 11, { minWorkersPerDay: 7 });
    const add = suggestions.filter(s => s.empId === 'barbosa' && s.kind === 'add_missing_rest');
    // Com piso 7 de 8 pessoas, só dias com 8 trabalhando aceitam folga.
    for (const s of add) {
      const workersAfter = team.filter(e => e.shifts['2026-12'][s.dayIdx] === 'T').length - 1;
      expect(workersAfter).toBeGreaterThanOrEqual(7);
    }
  });
});

describe('Lições da tentativa perdida: LF e pico', () => {
  it('outubro/2028: semana com LF (16/10) mantém 2 folgas reais além do LF', () => {
    const team = Array.from({ length: 10 }, (_, i) => createTestEmployee({
      id: `e${i}`,
      name: `Colab ${i}`,
      cargo: i < 2 ? 'Caixa' : 'Vendas',
      primaryRole: i < 2 ? 'Caixa' : 'Vendas',
      jornada: '5x2',
      workPeriod: i % 2 === 0 ? '10h às 18h20' : '13h40 às 22h',
      shifts: { '2028-09': Array(30).fill('T') },
    }));
    const res = applyMonthUpdate(team, 2028, 9);
    for (const emp of team) {
      const shifts = res[emp.id].shifts;
      expect(shifts[15]).toBe('LF'); // 16/10 Dia do Comerciário
      const week = shifts.slice(15, 22); // Seg 16/10–Dom 22/10
      const realRests = week.filter(s => s === 'F' || s.startsWith('FF') || s === 'DO').length;
      expect(realRests).toBeGreaterThanOrEqual(2);
    }
  });

  it('pico de dezembro: domingo 1x1 não deixa 27/12 abaixo do mínimo de domingo', () => {
    const team = Array.from({ length: 12 }, (_, i) => createTestEmployee({
      id: `e${i}`,
      name: `Colab ${i}`,
      cargo: i < 3 ? 'Caixa' : 'Vendas',
      primaryRole: i < 3 ? 'Caixa' : 'Vendas',
      contractType: i < 8 ? 'CLT' : 'Sazonal',
      jornada: '6x1',
      workPeriod: i % 2 === 0 ? '10h às 18h20' : '13h40 às 22h',
      preferredDayOff: ['Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira'][i % 4],
      shifts: { '2026-11': [...Array(28).fill('T'), 'T', 'T'] },
    }));
    const base = applyMonthUpdate(team, 2026, 11);
    const withBase = team.map(e => ({ ...e, shifts: { ...e.shifts, '2026-12': base[e.id].shifts } }));
    const optimized = optimizeDecemberPeak(withBase, '2026-12');
    const working27 = team.filter(e => optimized[e.id].shifts[26] === 'T').length;
    expect(working27).toBeGreaterThanOrEqual(5);
    // Quem trabalhou o domingo do pico (20/12) folga 27/12 no 1x1,
    // salvo cobertura mínima — nunca os dois sem justificativa de piso.
    const bothSundays = team.filter(e =>
      optimized[e.id].shifts[19] === 'T' && optimized[e.id].shifts[26] === 'T'
    );
    if (bothSundays.length > 0) {
      // Só é aceitável se sem eles 27/12 cairia abaixo do mínimo.
      expect(working27 - bothSundays.length).toBeLessThan(5);
    }
  });
});

describe('UI: grade e Central de Alertas', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => { root.unmount(); });
    container.remove();
  });

  it('grade mostra 1ª/2ª folga, alerta piscando obrigatório e badge domingo 1x1', async () => {
    const emp = createTestEmployee({ id: 'jheferson', name: 'Jheferson', jornada: '5x2' });
    const dec = Array(31).fill('T');
    // Semana 14–20/12: T T T T F T F (1ª folga sex, 2ª dom)
    dec[17] = 'F'; dec[19] = 'F';
    // Semana 21–27/12: trabalha seg–sáb, folga dom -> sábado obrigatório
    dec[26] = 'F';
    emp.shifts = { '2026-11': Array(30).fill('T'), '2026-12': dec };
    await act(async () => {
      root.render(
        <DialogProvider>
          <ShiftGrid
            employees={[emp]}
            currentMY={{ month: 11, year: 2026 }}
            today={new Date(2026, 11, 14)}
            selectedDayIdx={13}
            filter="all"
            isEditable={true}
            onFilterChange={vi.fn()}
            resolvedPositions={{}}
            customHolidays={[]}
            onUpdateShift={vi.fn()}
            onUpdateShifts={vi.fn()}
            onUpdateEmployeeDailyHour={vi.fn()}
            onUpdateTacticalPosition={vi.fn()}
            onOpenEmployeeCard={vi.fn()}
          />
        </DialogProvider>
      );
    });
    const traditionalBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Tradicional')
    );
    await act(async () => { traditionalBtn?.click(); });
    const text = container.textContent || '';
    expect(text).toContain('1ª');
    expect(text).toContain('2ª');
    expect(container.querySelector('[data-mandatory-rest="true"]')).not.toBeNull();
    expect(text).toContain('1x1');
  });

  it('Central de Alertas lista sugestão do Barbosa com aplicar/descartar', async () => {
    const dec = Array(31).fill('T');
    dec[12] = 'F'; // dom 13/12 folga (alternância p/ 20/12)
    dec[14] = 'F'; dec[16] = 'F'; dec[19] = 'F'; // 3 folgas na semana 14–20
    dec[20] = 'F'; dec[26] = 'F'; dec[27] = 'F'; dec[28] = 'F';
    const novBarbosa = Array(30).fill('T');
    novBarbosa[28] = 'F'; // dom 29/11 folga
    const barbosa = createTestEmployee({
      id: 'barbosa', name: 'Barbosa', jornada: '6x1',
      shifts: { '2026-11': novBarbosa, '2026-12': dec },
    });
    const others = Array.from({ length: 7 }, (_, i) => {
      const d = Array(31).fill('T');
      d[12] = 'F'; // dom 13/12 folga; dom 20/12 trabalha no 1x1
      d[15] = 'F'; d[18] = 'F'; d[20] = 'F'; d[26] = 'F'; d[27] = 'F'; d[28] = 'F';
      const nov = Array(30).fill('T');
      nov[28] = 'F';
      return createTestEmployee({
        id: `o${i}`, name: `Outro ${i}`, jornada: '6x1',
        cargo: i < 2 ? 'Caixa' : 'Vendas', primaryRole: i < 2 ? 'Caixa' : 'Vendas',
        shifts: { '2026-11': nov, '2026-12': d },
      });
    });
    const onApplyFix = vi.fn();
    await act(async () => {
      root.render(
        <InconsistencyPanel
          employees={[barbosa, ...others]}
          currentMY={{ month: 11, year: 2026 }}
          today={new Date(2026, 11, 14)}
          onSelectDay={vi.fn()}
          onApplyFix={onApplyFix}
          onApplyBulkFixes={vi.fn()}
        />
      );
    });
    const toggle = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Inconsistências') || b.textContent?.includes('Sugestões')
    );
    await act(async () => { toggle?.click(); });
    const text = container.textContent || '';
    expect(text).toContain('Barbosa');
    expect(text).toContain('Retirar a folga');
    const discard = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Descartar')
    );
    expect(discard).toBeDefined();
    await act(async () => { discard?.click(); });
    expect(container.textContent || '').not.toContain('Retirar a folga');
    expect(onApplyFix).not.toHaveBeenCalled();
  });

  it('detectInconsistencies usa 1x1: 2 domingos seguidos já é inconsistência', () => {
    const dec = Array(31).fill('F');
    dec[19] = 'T'; // dom 20/12
    dec[26] = 'T'; // dom 27/12
    const emp = createTestEmployee({
      id: 'dom', name: 'Dom', jornada: '5x2',
      shifts: { '2026-11': Array(30).fill('F'), '2026-12': dec },
    });
    const others = Array.from({ length: 7 }, (_, i) => createTestEmployee({
      id: `o${i}`, name: `Outro ${i}`, jornada: '5x2',
      shifts: { '2026-11': Array(30).fill('F'), '2026-12': Array(31).fill('T') },
    }));
    const issues = detectInconsistencies([emp, ...others], 2026, 11);
    expect(issues.some(i => i.empId === 'dom' && i.type === 'consecutive_sunday')).toBe(true);
  });
});
