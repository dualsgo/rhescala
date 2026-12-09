// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { ShiftGrid } from '../components/ShiftGrid';
import { DialogProvider } from '../contexts/DialogContext';
import { DEFAULT_JORNADA_SETTINGS } from '../constants';
import { createTestEmployee } from './fixtures';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Cubos (7d) sempre iniciando na Segunda-feira e Grade/Rodapé sem Funções', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    window.localStorage.setItem('rhescala_grid_layout_mode', 'cubes');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    window.localStorage.removeItem('rhescala_grid_layout_mode');
    vi.restoreAllMocks();
  });

  it('1. Modo Cubos (7d) inicia SEMPRE na Segunda-feira (Seg–Dom), incluindo dias do mês anterior/seguinte quando a semana cruza meses', () => {
    const emp = createTestEmployee({
      id: 'emp-1',
      name: 'Ana Silva',
      cargo: 'Caixa',
      workPeriod: '10h às 18h20',
      shifts: {
        '2026-11': Array(30).fill('T'),
        '2026-12': Array(31).fill('T'),
        '2027-01': ['LF', ...Array(30).fill('T')],
      },
    });

    // 01/12/2026 é Terça-feira -> a 1ª semana em Cubos (7d) deve começar em Segunda 30/11 e ir até Domingo 06/12!
    act(() => {
      root.render(
        <DialogProvider>
          <ShiftGrid
            employees={[emp]}
            currentMY={{ month: 11, year: 2026 }}
            selectedDayIdx={0} // 01/12 (Terça)
            customHolidays={[]}
            filter="all"
            isEditable={false}
            isReadOnly={false}
            diffs={[]}
            resolvedPositions={{}}
            onUpdateEmployeeDailyHour={vi.fn()}
            onUpdateTacticalPosition={vi.fn()}
            onFilterChange={vi.fn()}
            onOpenEmployeeCard={vi.fn()}
            jornadaSettings={DEFAULT_JORNADA_SETTINGS}
          />
        </DialogProvider>
      );
    });

    const thsWeek1 = Array.from(container.querySelectorAll('thead th'));
    expect(thsWeek1).toHaveLength(8); // Colaborador + 7 dias (SEG..DOM)
    expect(thsWeek1[1].textContent).toContain('SEG');
    expect(thsWeek1[1].textContent).toContain('NOV');
    expect(thsWeek1[1].textContent).toContain('30');
    expect(thsWeek1[2].textContent).toContain('TER');
    expect(thsWeek1[2].textContent).toContain('1');
    expect(thsWeek1[7].textContent).toContain('DOM');
    expect(thsWeek1[7].textContent).toContain('6');
    expect(container.textContent).toContain('30/11 a 06/12 (Seg–Dom)');

    // Selecionando Quarta-feira 09/12 (selectedDayIdx = 8) -> continua começando na Segunda 07/12 até Domingo 13/12!
    act(() => {
      root.render(
        <DialogProvider>
          <ShiftGrid
            employees={[emp]}
            currentMY={{ month: 11, year: 2026 }}
            selectedDayIdx={8} // 09/12 (Quarta)
            customHolidays={[]}
            filter="all"
            isEditable={false}
            isReadOnly={false}
            diffs={[]}
            resolvedPositions={{}}
            onUpdateEmployeeDailyHour={vi.fn()}
            onUpdateTacticalPosition={vi.fn()}
            onFilterChange={vi.fn()}
            onOpenEmployeeCard={vi.fn()}
            jornadaSettings={DEFAULT_JORNADA_SETTINGS}
          />
        </DialogProvider>
      );
    });

    const thsWeek2 = Array.from(container.querySelectorAll('thead th'));
    expect(thsWeek2).toHaveLength(8);
    expect(thsWeek2[1].textContent).toContain('SEG');
    expect(thsWeek2[1].textContent).toContain('7');
    expect(thsWeek2[7].textContent).toContain('DOM');
    expect(thsWeek2[7].textContent).toContain('13');
    expect(container.textContent).toContain('07/12 a 13/12 (Seg–Dom)');

    // Selecionando Quinta-feira 31/12 (selectedDayIdx = 30) -> última semana Seg 28/12 a Dom 03/01!
    act(() => {
      root.render(
        <DialogProvider>
          <ShiftGrid
            employees={[emp]}
            currentMY={{ month: 11, year: 2026 }}
            selectedDayIdx={30} // 31/12 (Quinta)
            customHolidays={[]}
            filter="all"
            isEditable={false}
            isReadOnly={false}
            diffs={[]}
            resolvedPositions={{}}
            onUpdateEmployeeDailyHour={vi.fn()}
            onUpdateTacticalPosition={vi.fn()}
            onFilterChange={vi.fn()}
            onOpenEmployeeCard={vi.fn()}
            jornadaSettings={DEFAULT_JORNADA_SETTINGS}
          />
        </DialogProvider>
      );
    });

    const thsLastWeek = Array.from(container.querySelectorAll('thead th'));
    expect(thsLastWeek).toHaveLength(8);
    expect(thsLastWeek[1].textContent).toContain('SEG');
    expect(thsLastWeek[1].textContent).toContain('28');
    expect(thsLastWeek[7].textContent).toContain('DOM');
    expect(thsLastWeek[7].textContent).toContain('JAN');
    expect(thsLastWeek[7].textContent).toContain('3');
  });

  it('2. Remove todas as menções a Funções da Grade e do rodapé Total em Turno (T), exibindo apenas contagem por Turno (Abertura / Fechamento)', () => {
    const ab1 = createTestEmployee({
      id: 'ab-1',
      name: 'Ana Caixa',
      cargo: 'Caixa',
      primaryRole: 'Caixa',
      workPeriod: '10h às 18h20',
      shifts: { '2026-12': Array(31).fill('T') },
    });
    const ab2 = createTestEmployee({
      id: 'ab-2',
      name: 'Beto Fiscal',
      cargo: 'Fiscal',
      primaryRole: 'Fiscal',
      workPeriod: '10h às 18h20',
      shifts: { '2026-12': Array(31).fill('T') },
    });
    const fc1 = createTestEmployee({
      id: 'fc-1',
      name: 'Carla Estoque',
      cargo: 'Estoque',
      primaryRole: 'Estoque',
      workPeriod: '13h40 às 22h',
      shifts: { '2026-12': Array(31).fill('T') },
    });

    act(() => {
      root.render(
        <DialogProvider>
          <ShiftGrid
            employees={[ab1, ab2, fc1]}
            currentMY={{ month: 11, year: 2026 }}
            selectedDayIdx={7} // 08/12 (semana 07..13/12)
            customHolidays={[]}
            filter="all"
            isEditable={false}
            isReadOnly={false}
            tacticalDisplayMode="roles"
            diffs={[]}
            resolvedPositions={{ 'ab-1': 'P1', 'ab-2': 'P4', 'fc-1': 'ESTQ' }}
            onUpdateEmployeeDailyHour={vi.fn()}
            onUpdateTacticalPosition={vi.fn()}
            onFilterChange={vi.fn()}
            onOpenEmployeeCard={vi.fn()}
            jornadaSettings={DEFAULT_JORNADA_SETTINGS}
          />
        </DialogProvider>
      );
    });

    const table = container.querySelector('table')!;
    const tableText = table.textContent || '';

    // Nenhuma sigla ou linha de função aparece na grade ou no rodapé
    expect(tableText).not.toContain('Função Alocada');
    expect(tableText).not.toContain('Meta (1 CX + 2 VEND)');
    expect(tableText).not.toContain('VEND');
    expect(tableText).not.toContain('FISC');
    expect(tableText).not.toContain('ESTQ');

    const tfoot = table.querySelector('tfoot')!;
    const tfootText = tfoot.textContent || '';
    expect(tfootText).toContain('Total em Turno (T)');
    expect(tfootText).not.toContain('Caixa');
    expect(tfootText).not.toContain('Vendas');
    expect(tfootText).not.toContain('Pacote');
    expect(tfootText).not.toContain('Apoio');
    expect(tfootText).not.toContain('Fiscal');
    expect(tfootText).not.toContain('Estoque');

    // Exibe apenas as linhas por Turno (Abertura = 2, Fechamento = 1)
    const aberturaFooterRow = tfoot.querySelector('tr[data-footer-shift-row="Abertura"]')!;
    const fechamentoFooterRow = tfoot.querySelector('tr[data-footer-shift-row="Fechamento"]')!;
    expect(aberturaFooterRow).toBeTruthy();
    expect(fechamentoFooterRow).toBeTruthy();
    expect(aberturaFooterRow.querySelectorAll('td')[1].textContent?.trim()).toBe('2');
    expect(fechamentoFooterRow.querySelectorAll('td')[1].textContent?.trim()).toBe('1');
  });
});
