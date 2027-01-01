// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act, useState } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { ShiftGrid } from '../components/ShiftGrid';
import { DialogProvider } from '../contexts/DialogContext';
import { DEFAULT_JORNADA_SETTINGS } from '../constants';
import { createTestEmployee } from './fixtures';
import { Employee, ShiftType } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeDecEmployee(): Employee {
  const decShifts: ShiftType[] = Array<ShiftType>(31).fill('T');
  decShifts[5] = 'F';
  decShifts[12] = 'F';
  // Semana 51 (14/12 a 20/12 -> idx 13..19): 2 folgas (OK)
  decShifts[18] = 'F';
  decShifts[19] = 'F';
  // Semana 52 (21/12 a 27/12 -> idx 20..26): 1 folga apenas (Falta)
  decShifts[26] = 'F';

  return createTestEmployee({
    id: 'emp-5x2-click',
    name: 'Carlos Mendes',
    cargo: 'Vendas',
    contractType: 'CLT',
    workPeriod: '09:40 - 18:00',
    shiftName: 'Abertura',
    shifts: {
      '2026-12': decShifts,
    },
  });
}

const StatefulShiftGridHarness: React.FC<{ employees: Employee[] }> = ({ employees }) => {
  const [filter, setFilter] = useState<'all' | 'sunday' | 'holiday' | 'week'>('all');
  const [selectedDayIdx, setSelectedDayIdx] = useState<number>(0);

  return (
    <DialogProvider>
      <ShiftGrid
        employees={employees}
        currentMY={{ month: 11, year: 2026 }}
        selectedDayIdx={selectedDayIdx}
        onSelectDay={setSelectedDayIdx}
        customHolidays={[]}
        filter={filter}
        onFilterChange={setFilter}
        isEditable={false}
        isReadOnly={false}
        diffs={[]}
        resolvedPositions={{}}
        onUpdateShift={vi.fn()}
        onUpdateShifts={vi.fn()}
        onUpdateEmployeeDailyHour={vi.fn()}
        onUpdateTacticalPosition={vi.fn()}
        onOpenEmployeeCard={vi.fn()}
        jornadaSettings={DEFAULT_JORNADA_SETTINGS}
      />
    </DialogProvider>
  );
};

describe('Cabeçalho de Semanas clicável (Recorte 5x2 direto na grade + 2ª Barra unificada)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    window.localStorage.setItem('rhescala_grid_layout_mode', 'traditional');
    window.localStorage.setItem('rhescala_5x2_display_mode', 'isolate'); // mesmo se salvo 'isolate', padrão ao entrar deve ser 'highlight'
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('1. clicar em "Semana 51" destaca a semana na grade por padrão, move os controles para a 2ª barra (sem 3ª barra nem <select> de ciclo) e permite isolar 7 dias ou sair', () => {
    const emp = makeDecEmployee();

    act(() => {
      root.render(<StatefulShiftGridHarness employees={[emp]} />);
    });

    const weekRow = container.querySelector('tr[data-testid="week-group-header-row"]')!;
    expect(weekRow).toBeTruthy();

    const week51Cell = weekRow.querySelector('td[data-week-group="51"]') as HTMLElement;
    expect(week51Cell).toBeTruthy();
    // Mantém rótulo limpo "Semana 51" sem texto "(clique)"
    expect(week51Cell.textContent?.trim()).toBe('Semana 51');

    // Clica no cabeçalho da Semana 51 (14/12–20/12)
    act(() => {
      week51Cell.click();
    });

    const secondBar = container.querySelector('[data-testid="shiftgrid-single-toolbar"]') as HTMLElement;
    expect(secondBar).toBeTruthy();

    // Não existe seletor <select> de ciclos 5x2 nem 3ª barra separada fora da 2ª barra
    expect(container.querySelector('select[aria-label="Selecionar ciclo semanal 5x2"]')).toBeNull();

    // Os controles do Recorte 5x2 agora vivem DENTRO da 2ª barra
    expect(secondBar.textContent).toContain('14/12–20/12');
    expect(secondBar.textContent).toContain('1 OK');
    expect(secondBar.textContent).toContain('Destacar na Grade');
    expect(secondBar.textContent).toContain('Somente 7 Dias');
    expect(secondBar.querySelector('button[aria-label="Sair do Filtro 5x2"]')).toBeTruthy();

    // Por padrão entra em "Destacar na Grade" (todos os 31 dias do mês continuam na tabela)
    expect(container.querySelectorAll('thead th[data-col-type]').length).toBeGreaterThan(7);

    // Clicar em outra semana no cabeçalho ("Semana 52" -> 21/12–27/12, onde Carlos tem 1 folga = 1 Falta) troca o destaque direto
    const week52Cell = container.querySelector('td[data-week-group="52"]') as HTMLElement;
    expect(week52Cell).toBeTruthy();
    act(() => {
      week52Cell.click();
    });

    expect(secondBar.textContent).toContain('21/12–27/12');
    expect(secondBar.textContent).toContain('1 Falta');

    // Alternar para "Somente 7 Dias" na 2ª barra filtra a tabela para exatamente 7 colunas de dias
    const isolateBtn = Array.from(secondBar.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Somente 7 Dias')
    ) as HTMLButtonElement;
    expect(isolateBtn).toBeTruthy();
    act(() => {
      isolateBtn.click();
    });

    expect(container.querySelectorAll('thead th[data-col-type]').length).toBe(7);

    // Voltar para "Destacar na Grade" restaura a grade completa mantendo a Semana 52 destacada
    const highlightBtn = Array.from(secondBar.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Destacar na Grade')
    ) as HTMLButtonElement;
    act(() => {
      highlightBtn.click();
    });

    expect(container.querySelectorAll('thead th[data-col-type]').length).toBeGreaterThan(7);

    // Clicar novamente na mesma Semana 52 já destacada desativa o Recorte 5x2 e volta ao estado normal
    const week52ActiveCell = container.querySelector('td[data-week-group="52"]') as HTMLElement;
    act(() => {
      week52ActiveCell.click();
    });

    expect(secondBar.querySelector('button[aria-label="Sair do Filtro 5x2"]')).toBeNull();
  });
});
