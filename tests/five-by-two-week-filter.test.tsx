// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import {
  getFiveByTwoWeeksForMonth,
  evaluateEmployeeFiveByTwoWindow,
} from '../src/engine/config/five-by-two-weeks';
import { ShiftGrid } from '../components/ShiftGrid';
import { DEFAULT_JORNADA_SETTINGS } from '../constants';
import { createTestEmployee } from './fixtures';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Filtro 5x2 — Semanas do ano (Seg–Dom) ancoradas em 14/12/2026', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    window.localStorage.removeItem('rhescala_5x2_display_mode');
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

  it('1. calcula semanas do ano (Seg–Dom) desde 14/12/2026 (14–20, 21–27, 28/12–03/01...) incluindo dias divididos do mês anterior', () => {
    // Novembro/2026 -> também retorna semanas Seg–Dom contínuas para o filtro 5x2
    const novWeeks = getFiveByTwoWeeksForMonth(2026, 10);
    expect(novWeeks.length).toBeGreaterThanOrEqual(5);

    // Dezembro/2026 -> inclui as semanas Seg–Dom a partir de 14/12
    const decWeeks = getFiveByTwoWeeksForMonth(2026, 11);
    expect(decWeeks.map(w => w.label)).toContain('14/12–20/12');
    expect(decWeeks.map(w => w.label)).toContain('21/12–27/12');
    expect(decWeeks.map(w => w.label)).toContain('28/12–03/01');
    const decLast = decWeeks[decWeeks.length - 1];
    expect(decLast.days).toHaveLength(7);
    expect(decLast.hasNextMonthDays).toBe(true);

    // Janeiro/2027 -> primeira janela traz 28, 29, 30 e 31/12 do mês anterior!
    const janWeeks = getFiveByTwoWeeksForMonth(2027, 0);
    expect(janWeeks[0].label).toBe('28/12–03/01');
    expect(janWeeks[0].hasPrevMonthDays).toBe(true);
    expect(janWeeks[0].days.map(d => d.dateStr)).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ]);
    expect(janWeeks[1].label).toBe('04/01–10/01');
    expect(janWeeks[2].label).toBe('11/01–17/01');
    expect(janWeeks[3].label).toBe('18/01–24/01');
    expect(janWeeks[4].label).toBe('25/01–31/01');
  });

  it('2. avalia conformidade das 2 folgas nos 7 dias (OK = 2, Falta < 2, Extra > 2 e LF não conta por padrão)', () => {
    const janWeek0 = getFiveByTwoWeeksForMonth(2027, 0)[0]; // 28/12..03/01 (01/01 = LF)

    // 1 folga em 29/12 + 1 folga em 03/01 + LF em 01/01 => 2 folgas reais (OK!)
    const empOk = createTestEmployee({
      id: 'emp-ok',
      shifts: {
        '2026-12': [...Array(28).fill('T'), 'F', 'T', 'T'], // 29/12='F'
        '2027-01': ['LF', 'T', 'F', ...Array(28).fill('T')], // 01/01='LF', 03/01='F'
      },
    });
    const evOk = evaluateEmployeeFiveByTwoWindow(empOk, janWeek0.days, false);
    expect(evOk.status).toBe('ok');
    expect(evOk.restCount).toBe(2);
    expect(evOk.badgeText).toBe('2/2 OK');

    // Apenas 1 folga real + LF (com lfCountsAsRest=false) => Falta!
    const empDeficit = createTestEmployee({
      id: 'emp-def',
      shifts: {
        '2026-12': Array(31).fill('T'),
        '2027-01': ['LF', 'T', 'F', 'T', 'T', ...Array(26).fill('T')],
      },
    });
    const evDef = evaluateEmployeeFiveByTwoWindow(empDeficit, janWeek0.days, false);
    expect(evDef.status).toBe('deficit');
    expect(evDef.restCount).toBe(1);
    expect(evDef.badgeText).toContain('1/2');
  });

  it('3. ShiftGrid renderiza Filtro 5x2 em Janeiro/2027 trazendo 28..31/12 do mês anterior e alterna entre Somente 7 Dias e Destacar na Grade com contorno colorido', async () => {
    const empOk = createTestEmployee({
      id: 'emp-ok',
      name: 'Carlos Mendes',
      workPeriod: '10h às 18h20',
      shifts: {
        '2026-12': [...Array(28).fill('T'), 'F', 'T', 'T'],
        '2027-01': ['LF', 'T', 'F', ...Array(28).fill('T')],
      },
      dailyHours: {
        '2026-12': Array(31).fill('10h às 18h20'),
        '2027-01': Array(31).fill('10h às 18h20'),
      },
    });
    const empDeficit = createTestEmployee({
      id: 'emp-def',
      name: 'Bruna Alves',
      workPeriod: '13h40 às 22h',
      shifts: {
        '2026-12': Array(31).fill('T'),
        '2027-01': ['LF', 'T', 'F', 'T', 'T', ...Array(26).fill('T')],
      },
      dailyHours: {
        '2026-12': Array(31).fill('13h40 às 22h'),
        '2027-01': Array(31).fill('13h40 às 22h'),
      },
    });

    await act(async () => {
      root.render(
        <ShiftGrid
          employees={[empOk, empDeficit]}
          currentMY={{ month: 0, year: 2027 }} // Janeiro/2027
          selectedDayIdx={0} // 01/01 -> cai na janela dividida 28/12–03/01
          customHolidays={[]}
          filter="week"
          isEditable={false}
          isReadOnly={false}
          lfCountsAsRest={false}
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

    // Modo padrão agora é "Destacar na Grade" (grade completa com destaque da semana 5x2)
    const highlightHeaders = container.querySelectorAll('thead th');
    expect(highlightHeaders.length).toBeGreaterThan(8);
    expect(container.textContent).toContain('28/12–03/01');
    expect(container.textContent).toContain('+ Mês Anterior');

    // Alterna para "Somente 7 Dias" e valida as 8 colunas (Colaborador + 7 dias)
    const isolateBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Somente 7 Dias')
    );
    expect(isolateBtn).toBeTruthy();
    await act(async () => {
      isolateBtn!.click();
    });

    const isolatedHeaders = container.querySelectorAll('thead th');
    expect(isolatedHeaders.length).toBe(8);
    // Colunas 1 a 4 são 28..31 DEZ
    expect(isolatedHeaders[1].textContent).toContain('DEZ');
    expect(isolatedHeaders[1].textContent).toContain('28');
    expect(isolatedHeaders[4].textContent).toContain('DEZ');
    expect(isolatedHeaders[4].textContent).toContain('31');

    // Esquema de cores na grade: Carlos = ok (verde), Bruna = deficit (vermelho),
    // e a coluna Colaborador exibe apenas o nome (sem horário/badge 2x2)
    expect(container.querySelector('[data-5x2-status="ok"]')).toBeNull();
    expect(container.querySelector('[data-5x2-status="deficit"]')).toBeNull();
    expect(container.querySelectorAll('td[data-5x2-cell="ok"]').length).toBe(7);
    expect(container.querySelectorAll('td[data-5x2-cell="deficit"]').length).toBe(7);

    // Alterna para "Destacar na Grade": exibe 28..31/12 (4 dias) + todos os 31 dias de Janeiro = 1 + 35 = 36 cabeçalhos,
    // mantendo apenas as 7 células da semana contornadas por colaborador!
    const highlightBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Destacar na Grade')
    );
    expect(highlightBtn).toBeDefined();
    await act(async () => {
      highlightBtn?.click();
    });

    const fullHeadersWithPrevSplit = container.querySelectorAll('thead th');
    expect(fullHeadersWithPrevSplit.length).toBe(36);
    expect(container.querySelectorAll('td[data-5x2-cell="ok"]').length).toBe(7);
    expect(container.querySelectorAll('td[data-5x2-cell="deficit"]').length).toBe(7);
    // Modo Cubos (7d) nativo 5x2 (sem precisar ativar Filtro 5x2) e menus superiores minimizáveis
    await act(async () => {
      root.render(
        <ShiftGrid
          employees={[empOk, empDeficit]}
          currentMY={{ month: 0, year: 2027 }}
          selectedDayIdx={0}
          customHolidays={[]}
          filter="all"
          isEditable={false}
          isReadOnly={false}
          lfCountsAsRest={false}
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

    // Não exige nem exibe botão "Filtro 5x2"
    const filter5x2Btn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Filtro 5x2')
    );
    expect(filter5x2Btn).toBeUndefined();

    // Em Cubos (7d) padrão, exibe resumo 5x2 na barra semanal e contorno colorido nas células
    // enquanto a coluna Colaborador mostra apenas o nome (sem horário nem badge 2/2)
    expect(container.querySelector('[data-5x2-status]')).toBeNull();
    expect(container.textContent).toContain('1 OK');
    expect(container.textContent).toContain('1 Falta');
    expect(container.querySelectorAll('td[data-5x2-cell="ok"]').length).toBe(7);
    expect(container.querySelectorAll('td[data-5x2-cell="deficit"]').length).toBe(7);

    // Minimizar os dois menus superiores
    const minimizeBtn = container.querySelector('button[aria-label="Minimizar menus superiores da grade"]') as HTMLButtonElement;
    expect(minimizeBtn).toBeTruthy();
    await act(async () => {
      minimizeBtn.click();
    });
    expect(container.querySelector('[data-grid-menus-minimized="true"]')).toBeTruthy();

    // Expandir novamente
    const expandBtn = container.querySelector('button[aria-label="Expandir menus superiores da grade"]') as HTMLButtonElement;
    expect(expandBtn).toBeTruthy();
    await act(async () => {
      expandBtn.click();
    });
    expect(container.querySelector('[data-grid-menus-minimized="true"]')).toBeNull();
    window.localStorage.removeItem('rhescala_grid_menus_minimized');
  });
});
