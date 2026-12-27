// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { ShiftGrid } from '../components/ShiftGrid';
import { DEFAULT_JORNADA_SETTINGS } from '../constants';
import { createTestEmployee } from './fixtures';
import { ScheduleDiffItem } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('ShiftGrid Visual & Accessibility — Fase 7.6', () => {
  let container: HTMLDivElement;
  let root: Root;

  const currentMY = { month: 8, year: 2026 }; // Setembro 2026
  const monthKey = '2026-09';

  beforeEach(() => {
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('preserva os indicadores secundários e alertas (6x1, domingo, diff, pedido) com atributos acessíveis', async () => {
    const diffs: ScheduleDiffItem[] = [
      {
        id: 'diff-1',
        empId: 'emp-1',
        empName: 'Carlos Oliveira',
        dayIdx: 0,
        dateStr: '01/09/2026',
        type: 'shift',
        officialVal: 'T',
        currentVal: 'F',
      },
    ];

    const empWithIndicators = createTestEmployee({
      id: 'emp-1',
      name: 'Carlos Oliveira',
      shifts: { [monthKey]: ['F', 'T', 'T', 'T', 'T', 'T', 'T'] },
      dailyHours: { [monthKey]: ['Folga', '10h às 18h20', '10h às 18h20', '10h às 18h20', '10h às 18h20', '10h às 18h20', '10h às 18h20'] },
      requests: [
        {
          date: '2026-09-01',
          text: 'Folga para consulta médica',
          status: 'pending',
          createdAt: '2026-08-30',
        },
      ],
    });

    await act(async () => {
      root.render(
        <ShiftGrid
          employees={[empWithIndicators]}
          currentMY={currentMY}
          selectedDayIdx={0}
          customHolidays={[]}
          filter="all"
          isEditable={true}
          isReadOnly={false}
          diffs={diffs}
          resolvedPositions={{}}
          onUpdateEmployeeDailyHour={vi.fn()}
          onUpdateTacticalPosition={vi.fn()}
          onFilterChange={vi.fn()}
          onOpenEmployeeCard={vi.fn()}
          jornadaSettings={DEFAULT_JORNADA_SETTINGS}
        />
      );
    });

    // 1. Diff marker should exist with role="status" and title
    const diffMarker = container.querySelector('span[role="status"][title*="Alteração pós-oficialização"]');
    expect(diffMarker).not.toBeNull();
    expect(diffMarker?.getAttribute('aria-label')).toContain('Alteração pós-oficialização');

    // 2. Request marker should exist with role="status" and aria-label
    const requestMarker = container.querySelector('div[role="status"][aria-label*="Pedido do colaborador"]');
    expect(requestMarker).not.toBeNull();
    expect(requestMarker?.getAttribute('aria-label')).toContain('Folga para consulta médica');
  });

  it('célula sem indicadores secundários ou alertas não renderiza nós vazios', async () => {
    const cleanEmp = createTestEmployee({
      id: 'emp-2',
      name: 'Beatriz Santos',
      shifts: { [monthKey]: ['T', 'T', 'T', 'T', 'T', 'T', 'T'] },
      dailyHours: { [monthKey]: ['13h40 às 22h00', '13h40 às 22h00', '13h40 às 22h00', '13h40 às 22h00', '13h40 às 22h00', '13h40 às 22h00', '13h40 às 22h00'] },
      requests: [],
    });

    await act(async () => {
      root.render(
        <ShiftGrid
          employees={[cleanEmp]}
          currentMY={currentMY}
          selectedDayIdx={0}
          customHolidays={[]}
          filter="all"
          isEditable={true}
          isReadOnly={false}
          diffs={[]}
          resolvedPositions={{}}
          onUpdateEmployeeDailyHour={vi.fn()}
          onUpdateTacticalPosition={vi.fn()}
          onFilterChange={vi.fn()}
          onOpenEmployeeCard={vi.fn()}
          jornadaSettings={DEFAULT_JORNADA_SETTINGS}
        />
      );
    });

    // In a clean cell on day 1 (Tuesday, not Sunday, no diff, no request, not streak violation):
    // There shouldn't be diff or request markers
    const diffMarker = container.querySelector('span[title*="Alteração pós-oficialização"]');
    expect(diffMarker).toBeNull();

    const requestMarker = container.querySelector('div[role="status"][aria-label*="Pedido do colaborador"]');
    expect(requestMarker).toBeNull();
  });

  it('o botão principal de turno possui aria-label descritivo e preserva a identidade visual do turno', async () => {
    const emp = createTestEmployee({
      id: 'emp-3',
      name: 'Carlos Oliveira',
      shifts: { [monthKey]: ['F', 'T', 'T', 'T', 'T', 'T', 'T'] },
      dailyHours: { [monthKey]: ['Folga', '10h às 18h20', '10h às 18h20', '10h às 18h20', '10h às 18h20', '10h às 18h20', '10h às 18h20'] },
    });

    await act(async () => {
      root.render(
        <ShiftGrid
          employees={[emp]}
          currentMY={currentMY}
          selectedDayIdx={0}
          customHolidays={[]}
          filter="all"
          isEditable={true}
          isReadOnly={false}
          diffs={[]}
          resolvedPositions={{}}
          onUpdateEmployeeDailyHour={vi.fn()}
          onUpdateTacticalPosition={vi.fn()}
          onFilterChange={vi.fn()}
          onOpenEmployeeCard={vi.fn()}
          jornadaSettings={DEFAULT_JORNADA_SETTINGS}
        />
      );
    });

    // Day 1 button has shift 'F'
    const shiftButton = container.querySelector('button[aria-label*="Turno: F"]');
    expect(shiftButton).not.toBeNull();
    expect(shiftButton?.textContent).toBe('F');
  });

  it('remove filtros Foco, Ocultar Folgas, Restantes e Denso e exibe destaque semanal Seg–Dom nativo sem blur', async () => {
    const emp = createTestEmployee({
      id: 'emp-4',
      name: 'Carlos Oliveira',
      shifts: { [monthKey]: ['F', 'T', 'T', 'F', 'T', 'T', 'T'] },
      dailyHours: { [monthKey]: ['10h às 18h20', '10h às 18h20', '10h às 18h20', '10h às 18h20', '10h às 18h20', '10h às 18h20', '10h às 18h20'] },
    });

    await act(async () => {
      root.render(
        <ShiftGrid
          employees={[emp]}
          currentMY={currentMY}
          selectedDayIdx={0} // Dia 1 selecionado
          customHolidays={[]}
          filter="all"
          isEditable={true}
          isReadOnly={false}
          diffs={[]}
          resolvedPositions={{}}
          onUpdateEmployeeDailyHour={vi.fn()}
          onUpdateTacticalPosition={vi.fn()}
          onFilterChange={vi.fn()}
          onOpenEmployeeCard={vi.fn()}
          jornadaSettings={DEFAULT_JORNADA_SETTINGS}
        />
      );
    });

    // Botões removidos do menu superior: Foco, Ocultar Folgas, Restantes e Denso/Normal
    const buttonsText = Array.from(container.querySelectorAll('button')).map(b => b.textContent?.trim() || '');
    expect(buttonsText.some(t => t === 'Foco')).toBe(false);
    expect(buttonsText.some(t => t.includes('Ocultar Folgas'))).toBe(false);
    expect(buttonsText.some(t => t.includes('Restantes'))).toBe(false);
    expect(buttonsText.some(t => t === 'Denso')).toBe(false);

    // Confirm NO blur filter classes are present on table cells (th or td)
    const blurredCells = container.querySelectorAll('th[class*="blur"], td[class*="blur"]');
    expect(blurredCells.length).toBe(0);

    // Destaque semanal Seg–Dom (contorno na semana vigente 5x2 com acento laranja — roxo exclusivo para Férias FE)
    const highlightedHeaders = container.querySelectorAll('th[class*="border-t-orange-500"]');
    expect(highlightedHeaders.length).toBeGreaterThanOrEqual(7);

    const highlightedWeekCells = container.querySelectorAll('tbody td[class*="border-t-2"]');
    expect(highlightedWeekCells.length).toBe(7);
  });

  it('exibe de 7 em 7 dias no modo Cubos (estilo Tabela Periódica) e permite alternar para a Visão Tradicional', async () => {
    window.localStorage.removeItem('rhescala_grid_layout_mode');
    const emp = createTestEmployee({
      id: 'emp-cube',
      name: 'Carlos Oliveira',
      cargo: 'Caixa',
      shifts: { [monthKey]: Array(30).fill('T') },
      dailyHours: { [monthKey]: Array(30).fill('10h às 18h20') },
    });

    await act(async () => {
      root.render(
        <ShiftGrid
          employees={[emp]}
          currentMY={currentMY}
          selectedDayIdx={0}
          customHolidays={[]}
          filter="all"
          isEditable={true}
          isReadOnly={false}
          diffs={[]}
          resolvedPositions={{}}
          onUpdateEmployeeDailyHour={vi.fn()}
          onUpdateTacticalPosition={vi.fn()}
          onFilterChange={vi.fn()}
          onOpenEmployeeCard={vi.fn()}
          jornadaSettings={DEFAULT_JORNADA_SETTINGS}
        />
      );
    });

    // 1 coluna de Colaborador + 7 colunas da semana Seg–Dom = 8 cabeçalhos
    const initialHeaders = container.querySelectorAll('thead th');
    expect(initialHeaders.length).toBe(8);
    expect(initialHeaders[1].textContent).toContain('SEG');
    expect(container.textContent).toContain('31/08 a 06/09 (Seg–Dom)');

    // Avançar para a próxima semana Seg–Dom
    const next7Btn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('Próxima Semana'));
    expect(next7Btn).toBeDefined();
    await act(async () => {
      next7Btn?.click();
    });
    expect(container.textContent).toContain('07/09 a 13/09 (Seg–Dom)');

    // Alternar para a Visão Tradicional (mês completo: 1 coluna Colaborador + 30 dias = 31 cabeçalhos)
    const traditionalBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('Tradicional'));
    expect(traditionalBtn).toBeDefined();
    await act(async () => {
      traditionalBtn?.click();
    });

    const fullMonthHeaders = container.querySelectorAll('thead th');
    expect(fullMonthHeaders.length).toBe(31);
  });

  it('remove badge e filtro de função na coluna Colaborador, mantendo apenas Por Turno sem ordenação alfabética', async () => {
    const empZeca = createTestEmployee({
      id: 'emp-z',
      name: 'Zeca Pagodinho',
      cargo: 'Caixa',
      workPeriod: '10h às 18h20',
      shifts: { [monthKey]: Array(30).fill('T') },
      dailyHours: { [monthKey]: Array(30).fill('10h às 18h20') },
    });
    const empAna = createTestEmployee({
      id: 'emp-a',
      name: 'Ana Carolina',
      cargo: 'Vendas',
      workPeriod: '10h às 18h20',
      shifts: { [monthKey]: Array(30).fill('T') },
      dailyHours: { [monthKey]: Array(30).fill('10h às 18h20') },
    });

    await act(async () => {
      root.render(
        <ShiftGrid
          employees={[empZeca, empAna]}
          currentMY={currentMY}
          selectedDayIdx={0}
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
      );
    });

    // Cabeçalho da coluna Colaborador exibe apenas "Por Turno", sem botão "Por Função"
    const firstHeader = container.querySelector('thead th');
    expect(firstHeader?.textContent).toContain('Por Turno');
    expect(firstHeader?.textContent).not.toContain('Por Função');

    // Células da coluna Colaborador nas linhas de equipe não exibem badges de função (CX / VEND)
    const empRows = Array.from(container.querySelectorAll('tbody tr')).filter(tr => !tr.getAttribute('role'));
    expect(empRows.length).toBe(2);
    const firstColText0 = empRows[0].querySelector('td')?.textContent || '';
    const firstColText1 = empRows[1].querySelector('td')?.textContent || '';
    expect(firstColText0).not.toContain('CX');
    expect(firstColText1).not.toContain('VEND');

    // Mantém ordem natural de cadastro dentro do mesmo horário (ZECA antes de ANA, sem ordenar alfabeticamente)
    expect(firstColText0).toContain('ZECA');
    expect(firstColText1).toContain('ANA');
  });

  it('no Modo Editor permite marcar colaborador como OK, travando suas células, destacando e movendo a linha para o topo (resetando ao sair)', async () => {
    const emp1 = createTestEmployee({
      id: 'emp-1',
      name: 'Marcos Silva',
      workPeriod: '10h às 18h20',
      shifts: { [monthKey]: Array(30).fill('T') },
      dailyHours: { [monthKey]: Array(30).fill('10h às 18h20') },
    });
    const emp2 = createTestEmployee({
      id: 'emp-2',
      name: 'Fernanda Lima',
      workPeriod: '13h40 às 22h',
      shifts: { [monthKey]: ['F', ...Array(29).fill('T')] },
      dailyHours: { [monthKey]: Array(30).fill('13h40 às 22h') },
    });

    const renderGrid = async (editable: boolean) => {
      await act(async () => {
        root.render(
          <ShiftGrid
            employees={[emp1, emp2]}
            currentMY={currentMY}
            selectedDayIdx={1} // Dia 2: ambos trabalhando (Marcos Abertura, Fernanda Fechamento)
            customHolidays={[]}
            filter="all"
            isEditable={editable}
            isReadOnly={false}
            diffs={[]}
            resolvedPositions={{}}
            onUpdateEmployeeDailyHour={vi.fn()}
            onUpdateTacticalPosition={vi.fn()}
            onFilterChange={vi.fn()}
            onOpenEmployeeCard={vi.fn()}
            jornadaSettings={DEFAULT_JORNADA_SETTINGS}
          />
        );
      });
    };

    await renderGrid(true);

    // Inicialmente MARCOS (Abertura) vem antes de FERNANDA (Fechamento), e ambos têm <select> editável
    const getEmpRows = () =>
      Array.from(container.querySelectorAll('tbody tr')).filter(tr => !tr.getAttribute('role'));

    expect(getEmpRows()[0].textContent).toContain('MARCOS');
    expect(getEmpRows()[1].textContent).toContain('FERNANDA');
    expect(getEmpRows()[1].querySelectorAll('select').length).toBeGreaterThan(0);

    // Marca Fernanda como OK
    const okBtnFernanda = container.querySelector('[aria-label="Marcar escala de Fernanda Lima como OK"]') as HTMLElement;
    expect(okBtnFernanda).not.toBeNull();
    await act(async () => {
      okBtnFernanda.click();
    });

    // FERNANDA sobe para o topo (grupo ✓ Conferidos (OK)) acima de MARCOS, recebe destaque temporário e trava edição (<select> removido)
    const rowsAfterOk = getEmpRows();
    expect(container.textContent).toContain('✓ Conferidos (OK)');
    expect(rowsAfterOk[0].textContent).toContain('FERNANDA');
    expect(rowsAfterOk[0].getAttribute('data-verified')).toBe('true');
    expect(rowsAfterOk[0].querySelectorAll('select').length).toBe(0);
    // MARCOS permanece abaixo e continua editável
    expect(rowsAfterOk[1].textContent).toContain('MARCOS');
    expect(rowsAfterOk[1].querySelectorAll('select').length).toBeGreaterThan(0);

    // Ao desligar o Modo Editor, a marcação e o destaque temporário são limpos automaticamente
    await renderGrid(false);
    expect(container.textContent).not.toContain('✓ Conferidos (OK)');
    expect(container.querySelector('[data-verified="true"]')).toBeNull();
    expect(getEmpRows()[0].textContent).toContain('MARCOS');
    expect(getEmpRows()[1].textContent).toContain('FERNANDA');
  }, 15000);
});
