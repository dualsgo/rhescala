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

describe('Filtro 5x2 — Ciclos de 7 dias ancorados em 16/12/2026', () => {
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

  it('1. calcula janelas contínuas de 7 dias desde 16/12/2026 (16–22, 23–29, 30/12–05/01...) incluindo dias divididos do mês anterior', () => {
    // Novembro/2026 (antes de 16/12/2026) -> vazio
    expect(getFiveByTwoWeeksForMonth(2026, 10)).toEqual([]);

    // Dezembro/2026 -> 3 janelas começando em 16/12
    const decWeeks = getFiveByTwoWeeksForMonth(2026, 11);
    expect(decWeeks.map(w => w.label)).toEqual([
      '16/12–22/12',
      '23/12–29/12',
      '30/12–05/01',
    ]);
    expect(decWeeks[0].days).toHaveLength(7);
    expect(decWeeks[2].hasNextMonthDays).toBe(true);

    // Janeiro/2027 -> primeira janela traz 30/12 e 31/12 do mês anterior!
    const janWeeks = getFiveByTwoWeeksForMonth(2027, 0);
    expect(janWeeks[0].label).toBe('30/12–05/01');
    expect(janWeeks[0].hasPrevMonthDays).toBe(true);
    expect(janWeeks[0].days.map(d => d.dateStr)).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
      '2027-01-04',
      '2027-01-05',
    ]);
    expect(janWeeks[1].label).toBe('06/01–12/01');
    expect(janWeeks[2].label).toBe('13/01–19/01');
    expect(janWeeks[3].label).toBe('20/01–26/01');
    expect(janWeeks[4].label).toBe('27/01–02/02');
  });

  it('2. avalia conformidade das 2 folgas nos 7 dias (OK = 2, Falta < 2, Extra > 2 e LF não conta por padrão)', () => {
    const janWeek0 = getFiveByTwoWeeksForMonth(2027, 0)[0]; // 30/12..05/01 (01/01 = LF)

    // 1 folga em 30/12 + 1 folga em 03/01 + LF em 01/01 => 2 folgas reais (OK!)
    const empOk = createTestEmployee({
      id: 'emp-ok',
      shifts: {
        '2026-12': [...Array(29).fill('T'), 'F', 'T'], // 30/12='F', 31/12='T'
        '2027-01': ['LF', 'T', 'F', 'T', 'T', ...Array(26).fill('T')], // 01/01='LF', 03/01='F'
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

  it('3. ShiftGrid renderiza Filtro 5x2 em Janeiro/2027 trazendo 30/12 e 31/12 do mês anterior e alterna entre Somente 7 Dias e Destacar na Grade com contorno colorido', async () => {
    const empOk = createTestEmployee({
      id: 'emp-ok',
      name: 'Carlos Mendes',
      workPeriod: '10h às 18h20',
      shifts: {
        '2026-12': [...Array(29).fill('T'), 'F', 'T'],
        '2027-01': ['LF', 'T', 'F', 'T', 'T', ...Array(26).fill('T')],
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
          selectedDayIdx={0} // 01/01 -> cai na janela dividida 30/12–05/01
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

    // Modo padrão "Somente 7 Dias": 1 coluna Colaborador + 7 dias (30/12, 31/12, 01/01..05/01) = 8 cabeçalhos
    const isolatedHeaders = container.querySelectorAll('thead th');
    expect(isolatedHeaders.length).toBe(8);
    expect(container.textContent).toContain('30/12–05/01');
    expect(container.textContent).toContain('+ Mês Anterior');
    // Colunas 1 e 2 são 30 DEZ e 31 DEZ
    expect(isolatedHeaders[1].textContent).toContain('DEZ');
    expect(isolatedHeaders[1].textContent).toContain('30');
    expect(isolatedHeaders[2].textContent).toContain('DEZ');
    expect(isolatedHeaders[2].textContent).toContain('31');

    // Esquema de cores: Carlos = ok (verde), Bruna = deficit (vermelho)
    expect(container.querySelector('[data-5x2-status="ok"]')?.textContent).toBe('2/2 OK');
    expect(container.querySelector('[data-5x2-status="deficit"]')?.textContent).toContain('1/2');
    expect(container.querySelectorAll('td[data-5x2-cell="ok"]').length).toBe(7);
    expect(container.querySelectorAll('td[data-5x2-cell="deficit"]').length).toBe(7);

    // Alterna para "Destacar na Grade": exibe 30/12, 31/12 + todos os 31 dias de Janeiro = 1 + 33 = 34 cabeçalhos,
    // mantendo apenas as 7 células da semana contornadas por colaborador!
    const highlightBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Destacar na Grade')
    );
    expect(highlightBtn).toBeDefined();
    await act(async () => {
      highlightBtn?.click();
    });

    const fullHeadersWithPrevSplit = container.querySelectorAll('thead th');
    expect(fullHeadersWithPrevSplit.length).toBe(34);
    expect(container.querySelectorAll('td[data-5x2-cell="ok"]').length).toBe(7);
    expect(container.querySelectorAll('td[data-5x2-cell="deficit"]').length).toBe(7);
  });
});
