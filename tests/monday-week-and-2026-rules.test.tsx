// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { createTestEmployee } from './fixtures';
import {
  getMondayWeeksForMonth,
  getMondayWeekSlotsForMonth,
  mondayWeekStartIdxForDay,
} from '../src/engine/config/monday-weeks';
import {
  DEFAULT_JORNADA_SETTINGS,
  DEFAULT_SCHEDULE_RULES,
  holidayWorkGeneratesCredit,
  mapWorkPeriodForDate,
  getDefaultHourForDay,
} from '../src/engine/config/schedule-constants';
import { getTargetHours } from '../src/engine/clt/clt-rules';
import { getShiftClassification } from '../src/engine/shifts/shift-predicates';
import { buildSundayAssignments } from '../src/engine/clt/sunday-rotation';
import { applyMonthUpdate, generateCleanMonthScheduleWithReport } from '../src/engine/orchestration/month-generator';
import { useHolidayCredits, HolidayCredit } from '../hooks/useHolidayCredits';
import { Employee, Holiday } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Semana Seg–Dom com dias do mês vizinho', () => {
  it('dezembro/2026: dia 1º terça, segunda 30/11 visível e última semana fecha em 03/01/2027', () => {
    const weeks = getMondayWeeksForMonth(2026, 11);
    expect(weeks[0].label).toBe('30/11–06/12');
    expect(weeks[0].days[0]).toMatchObject({ dateStr: '2026-11-30', dow: 1, isAdjacentMonth: true, isFromPrevMonth: true });
    expect(weeks[0].days[1]).toMatchObject({ dateStr: '2026-12-01', dow: 2, isAdjacentMonth: false });
    const last = weeks[weeks.length - 1];
    expect(last.label).toBe('28/12–03/01');
    expect(last.days[6]).toMatchObject({ dateStr: '2027-01-03', dow: 0, isFromNextMonth: true });
    for (const w of weeks) {
      expect(w.days).toHaveLength(7);
      expect(w.days.map(d => d.dow)).toEqual([1, 2, 3, 4, 5, 6, 0]);
    }
    // Totais do mês: dias não-adjacentes são exatamente os 31 de dezembro.
    expect(getMondayWeekSlotsForMonth(2026, 11).filter(d => !d.isAdjacentMonth)).toHaveLength(31);
  });

  it('mês começando numa quinta (out/2026): seg/ter/qua anteriores aparecem', () => {
    const weeks = getMondayWeeksForMonth(2026, 9);
    expect(weeks[0].days.slice(0, 4).map(d => d.dateStr)).toEqual([
      '2026-09-28', '2026-09-29', '2026-09-30', '2026-10-01',
    ]);
    expect(weeks[0].days.slice(0, 3).every(d => d.isFromPrevMonth)).toBe(true);
  });

  it('mês começando em segunda (jun/2026) não tem ponta anterior; em domingo (nov/2026) dia 1º fecha a semana', () => {
    const jun = getMondayWeeksForMonth(2026, 5);
    expect(jun[0].hasPrevMonthDays).toBe(false);
    expect(jun[0].days[0].dateStr).toBe('2026-06-01');
    const nov = getMondayWeeksForMonth(2026, 10);
    expect(nov[0].days[6]).toMatchObject({ dateStr: '2026-11-01', dow: 0, isAdjacentMonth: false });
    expect(nov[0].days.slice(0, 6).every(d => d.isFromPrevMonth)).toBe(true);
  });

  it('Cubos 7D: semana corrente é Seg–Dom (09/12/2026 cai na semana 07–13/12)', () => {
    const slots = getMondayWeekSlotsForMonth(2026, 11);
    const start = mondayWeekStartIdxForDay(2026, 11, 9);
    expect(slots.slice(start, start + 7).map(d => d.dateStr)).toEqual([
      '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10',
      '2026-12-11', '2026-12-12', '2026-12-13',
    ]);
    expect(slots.length % 7).toBe(0);
  });
});

describe('Jornada 8h24 a partir de 14/12/2026 (início da 5x2)', () => {
  it('13/12 usa 7h20 e a partir de 14/12 usa abertura 10h–19h24 / fechamento 12h36–22h', () => {
    expect(mapWorkPeriodForDate('10h às 18h20', '2026-12-12')).toBe('10h às 18h20');
    expect(mapWorkPeriodForDate('10h às 18h20', '2026-12-14')).toBe('10h às 19h24');
    expect(mapWorkPeriodForDate('13h40 às 22h', '2026-12-12')).toBe('13h40 às 22h');
    expect(mapWorkPeriodForDate('13h40 às 22h', '2026-12-14')).toBe('12h36 às 22h');
    expect(mapWorkPeriodForDate('13:40 às 22:00', '2026-12-14')).toBe('12h36 às 22h');
    // Intermediário e horários customizados não são inventados.
    expect(mapWorkPeriodForDate('12h às 20h20', '2026-12-14')).toBe('12h às 20h20');
  });

  it('classificação: 12h36–22h é Fechamento, 10h–19h24 e domingo 11h50–21h14 são Abertura', () => {
    expect(getShiftClassification('12h36 às 22h')).toBe('Fechamento');
    expect(getShiftClassification('10h às 19h24')).toBe('Abertura');
    expect(getShiftClassification('11h50 às 21h14', true)).toBe('Abertura');
    expect(getShiftClassification('12h às 20h20')).toBe('Intermediário');
  });

  it('domingo usa 11h50 às 21h14 na 5x2 (e 13h–21h antes de 14/12); feriado e aprendiz não mudam', () => {
    const fech = createTestEmployee({ workPeriod: '12h36 às 22h' });
    expect(getTargetHours(fech, 0, false, DEFAULT_JORNADA_SETTINGS, '2026-12-13')).toBe('13h às 21h');
    expect(getTargetHours(fech, 0, false, DEFAULT_JORNADA_SETTINGS, '2026-12-20')).toBe('11h50 às 21h14');
    expect(getTargetHours(fech, 4, true, DEFAULT_JORNADA_SETTINGS, '2026-12-17')).toBe('15h às 21h');
    expect(getDefaultHourForDay(fech, false, true, '2026-12-20')).toBe('11h50 às 21h14');
    const apprentice = createTestEmployee({ isYoungApprentice: true, workPeriod: '10h às 16h15' });
    expect(getTargetHours(apprentice, 3, false, DEFAULT_JORNADA_SETTINGS, '2026-12-16')).toBe('10h às 16h15');
  });

  it('geração de dezembro/2026 cruza os dois regimes nos dailyHours (virada em 14/12 e domingos 20/27 em 11h50–21h14)', () => {
    const abertura = createTestEmployee({ id: 'ab', workPeriod: '10h às 19h24', shiftName: 'Abertura' });
    const fechamento = createTestEmployee({ id: 'fe', workPeriod: '12h36 às 22h', shiftName: 'Fechamento' });
    const res = applyMonthUpdate([abertura, fechamento], 2026, 11, [], [], DEFAULT_JORNADA_SETTINGS, undefined, 'all_working');
    expect(res['ab'].hours[11]).toBe('10h às 18h20'); // Sáb 12/12
    expect(res['ab'].hours[13]).toBe('10h às 19h24'); // Seg 14/12
    expect(res['fe'].hours[11]).toBe('13h40 às 22h'); // Sáb 12/12
    expect(res['fe'].hours[13]).toBe('12h36 às 22h'); // Seg 14/12
    expect(res['ab'].hours[19]).toBe('11h50 às 21h14'); // Dom 20/12
    expect(res['fe'].hours[19]).toBe('11h50 às 21h14'); // Dom 20/12
  });
});

describe('Corte de crédito FF em 16/12/2026', () => {
  it('feriado trabalhado antes gera, a partir do corte não gera', () => {
    expect(holidayWorkGeneratesCredit('2026-12-15')).toBe(true);
    expect(holidayWorkGeneratesCredit('2026-12-16')).toBe(false);
    expect(holidayWorkGeneratesCredit('2027-01-01')).toBe(false);
  });

  describe('useHolidayCredits', () => {
    let container: HTMLDivElement;
    let root: Root;
    beforeEach(() => {
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
    });
    afterEach(() => {
      act(() => root.unmount());
      container.remove();
    });

    it('crédito antigo permanece e é compensável depois do corte; feriado pós-corte não cria crédito', async () => {
      const holidays: Holiday[] = [
        { id: 'h1', date: '2026-12-08', name: 'Feriado Antes', type: 'municipal', recurring: false },
        { id: 'h2', date: '2026-12-25', name: 'Natal', type: 'national', recurring: false },
      ];
      const shifts = Array(31).fill('T');
      shifts[19] = 'FF 2026-12-08'; // compensa crédito antigo em 20/12 (depois do corte)
      const emp = createTestEmployee({
        id: 'emp-ff', workPeriod: '10h às 18h20', shiftName: 'Abertura',
        shifts: { '2026-12': shifts },
      }) as Employee;

      let latest: Record<string, HolidayCredit[]> = {};
      function Harness() {
        const res = useHolidayCredits([emp], holidays, 2026, undefined, [], { '2026-12': true });
        React.useEffect(() => { latest = res; }, [res]);
        return null;
      }
      await act(async () => { root.render(<Harness />); });
      expect(latest['emp-ff']).toHaveLength(1);
      expect(latest['emp-ff'][0].holidayDate).toBe('2026-12-08');
      expect(latest['emp-ff'][0].offDate).toBe('2026-12-20');
    });
  });
});

describe('Motor: revezamento de domingos e dobradinhas', () => {
  it('revezamento justo: ninguém trabalha todos os domingos havendo alternativa, cobertura mínima mantida', () => {
    const emps = Array.from({ length: 10 }, (_, i) => createTestEmployee({
      id: `e${i + 1}`,
      cargo: i < 4 ? 'Caixa' : 'Vendas',
      primaryRole: i < 4 ? 'Caixa' : 'Vendas',
      workPeriod: i % 2 === 0 ? '10h às 18h20' : '13h40 às 22h',
      shiftName: i % 2 === 0 ? 'Abertura' : 'Fechamento',
      preferredDayOff: 'Segunda-feira',
    }));
    const sundays = [0, 7, 14, 21, 28]; // out/2028
    const { assignments } = buildSundayAssignments(
      emps, 2028, 9, sundays, undefined,
      { ...DEFAULT_JORNADA_SETTINGS, minSundayWorkers: 5 },
    );
    const worked = emps.map(e => sundays.length - (assignments.get(e.id)?.size ?? 0));
    expect(Math.max(...worked)).toBeLessThan(sundays.length);
    expect(Math.max(...worked) - Math.min(...worked)).toBeLessThanOrEqual(1);
    for (const s of sundays) {
      const resting = emps.filter(e => assignments.get(e.id)?.has(s)).length;
      expect(emps.length - resting).toBeGreaterThanOrEqual(5);
    }
  });

  it('dobradinhas aparecem quando a cobertura permite, sem furar o piso Seg–Sáb', () => {
    const days = ['Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
    const team = Array.from({ length: 20 }, (_, i) => createTestEmployee({
      id: `t${i + 1}`,
      name: `Colaborador ${i + 1}`,
      cargo: i < 4 ? 'Caixa' : 'Vendas',
      primaryRole: i < 4 ? 'Caixa' : 'Vendas',
      jornada: '5x2',
      workPeriod: i % 2 === 0 ? '10h às 18h20' : '13h40 às 22h',
      shiftName: i % 2 === 0 ? 'Abertura' : 'Fechamento',
      preferredDayOff: days[i % days.length],
    }));
    const settings = {
      ...DEFAULT_JORNADA_SETTINGS,
      rulesConfig: { ...DEFAULT_SCHEDULE_RULES, useSmartRestAllocatorV2: true },
    };
    const res = generateCleanMonthScheduleWithReport(team, 2027, 1, [], [], settings, undefined, 'suggested_retro');
    const isFolga = (s: string) => s === 'F' || s.startsWith('FF');
    let dobradinhas = 0;
    for (const emp of res.employees) {
      const shifts = emp.shifts['2027-02'];
      for (let d = 0; d + 1 < shifts.length; d++) {
        if (isFolga(shifts[d]) && isFolga(shifts[d + 1])) dobradinhas++;
      }
    }
    expect(dobradinhas).toBeGreaterThan(0);
    // Piso de cobertura Seg–Sáb (fev/2027, mês 5x2 puro): nunca abaixo de 70%
    // do pool por causa de dobradinha.
    for (let d = 0; d < 28; d++) {
      const dow = new Date(2027, 1, d + 1).getDay();
      if (dow === 0) continue;
      if (res.employees.every(e => e.shifts['2027-02'][d] === 'LF')) continue; // loja fechada
      const working = res.employees.filter(e => {
        const s = e.shifts['2027-02'][d];
        return s === 'T' || ['CX', 'VEND', 'PC', 'AP', 'FISC', 'ESTQ'].includes(s);
      }).length;
      expect(working / res.employees.length).toBeGreaterThanOrEqual(0.7 - 1e-9);
    }
  });
});
