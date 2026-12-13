// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { TeamView } from '../components/TeamView';
import { DialogProvider } from '../contexts/DialogContext';
import {
  applyMonthUpdate,
  generateCleanMonthScheduleWithReport,
} from '../src/engine/orchestration/month-generator';
import { DEFAULT_JORNADA_SETTINGS, DEFAULT_SCHEDULE_RULES } from '../src/engine/config/schedule-constants';
import { resolveMonthGuidelines } from '../src/engine/config/guidelines';
import { createTestEmployee } from './fixtures';
import { Employee } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Folgas Prioritárias (Opção 1 e Opção 2) + Domingo Revezado 1x1', () => {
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

  it('1. TeamView exibe e atualiza Folga Prioritária Opção 1 e Opção 2 no cadastro e na edição sem duplicidade de dia', async () => {
    const onUpdateEmployee = vi.fn();
    const onAddEmployee = vi.fn();
    const emp = createTestEmployee({
      id: 'emp-pref',
      name: 'Ana Prioridade',
      jornada: '5x2',
      workPeriod: '10h às 19h24',
      preferredDayOff: 'Terça-feira',
      preferredDayOff2: 'Quinta-feira',
    });

    await act(async () => {
      root.render(
        <DialogProvider>
          <TeamView
            employees={[emp]}
            onUpdateEmployee={onUpdateEmployee}
            onDeleteEmployee={vi.fn()}
            onAddEmployee={onAddEmployee}
            initialEditingEmpId="emp-pref"
          />
        </DialogProvider>
      );
    });

    // Verifica exibição na listagem ("Folgas: 1ª Terça • 2ª Quinta")
    expect(container.textContent).toContain('Folgas: 1ª Terça • 2ª Quinta');

    const opt1Select = container.querySelector('select[aria-label="Folga Prioritária Opção 1"]') as HTMLSelectElement;
    const opt2Select = container.querySelector('select[aria-label="Folga Prioritária Opção 2"]') as HTMLSelectElement;
    expect(opt1Select).not.toBeNull();
    expect(opt2Select).not.toBeNull();
    expect(opt1Select.value).toBe('Terça-feira');
    expect(opt2Select.value).toBe('Quinta-feira');

    // A Opção 2 não lista o mesmo dia já escolhido na Opção 1
    const opt2Values = Array.from(opt2Select.options).map(o => o.value);
    expect(opt2Values).not.toContain('Terça-feira');
    expect(opt2Values).toContain('Quinta-feira');

    // Ao mudar Opção 2 para Sexta-feira, onUpdateEmployee recebe preferredDayOff2: 'Sexta-feira'
    await act(async () => {
      opt2Select.value = 'Sexta-feira';
      opt2Select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(onUpdateEmployee).toHaveBeenCalledWith('emp-pref', { preferredDayOff2: 'Sexta-feira' });
  });

  it('2. Motor V2 (Março/2027 — semanas Seg–Dom sem LF): semana com folga no domingo usa Opção 1 + Domingo; semana trabalhando no domingo usa Opção 1 + Opção 2', () => {
    // Março/2027: 01/03 é Segunda-feira (3 primeiras semanas Seg–Dom sem nenhum feriado/LF: 0..6, 7..13, 14..20)
    const prefs: [string, string][] = [
      ['Segunda-feira', 'Quarta-feira'],
      ['Terça-feira', 'Quinta-feira'],
      ['Quarta-feira', 'Sexta-feira'],
      ['Quinta-feira', 'Sábado'],
      ['Sexta-feira', 'Terça-feira'],
      ['Sábado', 'Quarta-feira'],
      ['Segunda-feira', 'Quinta-feira'],
      ['Terça-feira', 'Sexta-feira'],
      ['Quarta-feira', 'Sábado'],
      ['Quinta-feira', 'Segunda-feira'],
    ];

    const team: Employee[] = prefs.map(([p1, p2], idx) =>
      createTestEmployee({
        id: `e-${idx}`,
        name: `Colab ${idx}`,
        jornada: '5x2',
        cargo: idx < 3 ? 'Caixa' : 'Vendas',
        primaryRole: idx < 3 ? 'Caixa' : 'Vendas',
        workPeriod: idx % 2 === 0 ? '10h às 19h24' : '12h36 às 22h',
        shiftName: idx % 2 === 0 ? 'Abertura' : 'Fechamento',
        preferredDayOff: p1,
        preferredDayOff2: p2,
      })
    );

    const settings = {
      ...DEFAULT_JORNADA_SETTINGS,
      minSundayWorkers: 5,
      rulesConfig: { ...DEFAULT_SCHEDULE_RULES, useSmartRestAllocatorV2: true },
    };
    const guidelines = resolveMonthGuidelines(2, settings);

    const { employees: generated } = generateCleanMonthScheduleWithReport(
      team,
      2027,
      2, // Março 2027 (01/03 Seg .. 21/03 Dom sem LF)
      [],
      [],
      settings,
      undefined,
      'suggested_retro',
      guidelines
    );

    const target = generated[0]; // Opção 1: Segunda (offset 0), Opção 2: Quarta (offset 2)
    const shifts = target.shifts['2027-03'];

    for (let w = 0; w < 3; w++) {
      const base = w * 7;
      const monShift = shifts[base + 0]; // Segunda (Opção 1)
      const wedShift = shifts[base + 2]; // Quarta (Opção 2)
      const sunShift = shifts[base + 6]; // Domingo (offset 6)
      const weekRests = shifts.slice(base, base + 7).filter(s => s === 'F').length;
      expect(weekRests).toBe(2);

      if (sunShift === 'F') {
        // Semana com folga no domingo revezado: Opção 1 (Segunda) + Domingo!
        expect(monShift).toBe('F');
        expect(wedShift).toBe('T');
      } else {
        // Semana trabalhando no domingo: Opção 1 (Segunda) + Opção 2 (Quarta)!
        expect(monShift).toBe('F');
        expect(wedShift).toBe('F');
      }
    }
  });

  it('3. Quando a Opção 1 lota e fura o piso de 70% na semana com folga no domingo, recorre automaticamente à Opção 2', () => {
    // 10 colaboradores todos pedindo Segunda-feira como Opção 1 (só 3 podem folgar na Segunda para manter 70% = 7 presentes),
    // e o último colaborador tem Opção 2 = Quinta-feira (livre).
    const team: Employee[] = Array.from({ length: 10 }, (_, idx) =>
      createTestEmployee({
        id: `crowd-${idx}`,
        name: `Colab ${idx}`,
        jornada: '5x2',
        cargo: idx < 3 ? 'Caixa' : 'Vendas',
        primaryRole: idx < 3 ? 'Caixa' : 'Vendas',
        workPeriod: idx % 2 === 0 ? '10h às 19h24' : '12h36 às 22h',
        shiftName: idx % 2 === 0 ? 'Abertura' : 'Fechamento',
        preferredDayOff: 'Segunda-feira',
        preferredDayOff2: idx === 9 ? 'Quinta-feira' : undefined,
      })
    );

    const settings = {
      ...DEFAULT_JORNADA_SETTINGS,
      minSundayWorkers: 5,
      rulesConfig: { ...DEFAULT_SCHEDULE_RULES, useSmartRestAllocatorV2: true },
    };
    const guidelines = resolveMonthGuidelines(2, settings);

    const { employees: generated } = generateCleanMonthScheduleWithReport(
      team,
      2027,
      2, // Março 2027
      [],
      [],
      settings,
      undefined,
      'suggested_retro',
      guidelines
    );

    // Garante piso de 70% (mín. 7 trabalhando de 10) na Segunda-feira 01/03
    const workingMon = generated.filter(e => e.shifts['2027-03'][0] === 'T').length;
    expect(workingMon).toBeGreaterThanOrEqual(7);

    // Para crowd-9, nas semanas sem feriado (01..21/03) em que Segunda-feira lotou, Quinta-feira (Opção 2, offset 3) foi usada!
    const emp9 = generated.find(e => e.id === 'crowd-9')!;
    const emp9Shifts = emp9.shifts['2027-03'];
    for (let w = 0; w < 3; w++) {
      const base = w * 7;
      const gotMonOrThu = emp9Shifts[base + 0] === 'F' || emp9Shifts[base + 3] === 'F';
      expect(gotMonOrThu).toBe(true);
    }
  });

  it('4. Motor V1 (applyMonthUpdate direto) também honra Opção 1 + Domingo e Opção 1 + Opção 2', () => {
    const emp = createTestEmployee({
      id: 'v1-opt',
      jornada: '5x2',
      workPeriod: '10h às 19h24',
      preferredDayOff: 'Terça-feira',
      preferredDayOff2: 'Sexta-feira',
    });

    // Março/2027 (01/03 Seg .. 21/03 Dom sem Carnaval/LF):
    // com minSundayWorkers=0, folga Dom 07/03 (idx 6) -> folgas da Semana 1 são Terça (Opção 1, idx 1) + Domingo (idx 6)
    const resRestSun = applyMonthUpdate([emp], 2027, 2, [], [], { ...DEFAULT_JORNADA_SETTINGS, minSundayWorkers: 0 });
    expect(resRestSun['v1-opt'].shifts[1]).toBe('F');
    expect(resRestSun['v1-opt'].shifts[6]).toBe('F');
    expect(resRestSun['v1-opt'].shifts[4]).toBe('T');

    // Com minSundayWorkers=1 (1 colaborador na loja -> trabalha Dom 07/03 idx 6):
    // folgas da Semana 1 são Terça (Opção 1, idx 1) + Sexta (Opção 2, idx 4)!
    const resWorkSun = applyMonthUpdate([emp], 2027, 2, [], [], { ...DEFAULT_JORNADA_SETTINGS, minSundayWorkers: 1 });
    expect(resWorkSun['v1-opt'].shifts[6]).toBe('T');
    expect(resWorkSun['v1-opt'].shifts[1]).toBe('F');
    expect(resWorkSun['v1-opt'].shifts[4]).toBe('F');
  });
});
