// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { PrintableSchedule } from '../components/PrintableSchedule';
import { AnalysisPanel } from '../components/AnalysisPanel';
import { PrintPeriodModal } from '../components/PrintPeriodModal';
import { createTestEmployee } from './fixtures';
import { Employee, ShiftType } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeDec2026Employee(): Employee {
  const decShifts: ShiftType[] = Array<ShiftType>(31).fill('T');
  // 1ª quinzena (01..15): 2 folgas (dias 6 e 13 -> idx 5 e 12)
  decShifts[5] = 'F';
  decShifts[12] = 'F';
  // 2ª quinzena 5x2 (a partir de 16/12 Quarta):
  // Ciclo 1 (16/12 a 22/12): folgas em 19/12 (idx 18) e 20/12 (idx 19) -> 5T + 2F
  decShifts[18] = 'F';
  decShifts[19] = 'F';
  // Ciclo 2 (23/12 a 29/12): Natal 25/12 = LF (idx 24), folgas em 26/12 (idx 25) e 27/12 (idx 26) -> 4T + 1LF + 2F
  decShifts[24] = 'LF';
  decShifts[25] = 'F';
  decShifts[26] = 'F';

  const janShifts: ShiftType[] = Array<ShiftType>(31).fill('T');
  // 01/01 LF (idx 0), folgas em 03/01 (idx 2) e 04/01 (idx 3)
  janShifts[0] = 'LF';
  janShifts[2] = 'F';
  janShifts[3] = 'F';

  return createTestEmployee({
    id: 'emp-1',
    name: 'Marina Costa',
    cargo: 'Vendas',
    contractType: 'CLT',
    workPeriod: '09:40 - 18:00',
    shiftName: 'Abertura',
    shifts: {
      '2026-12': decShifts,
      '2027-01': janShifts,
    },
  });
}

function clickButtonContainingText(rootEl: HTMLElement, textMatcher: RegExp | string) {
  const buttons = Array.from(rootEl.querySelectorAll('button'));
  const target = buttons.find(btn => {
    const txt = btn.textContent?.trim() || '';
    return typeof textMatcher === 'string' ? txt === textMatcher : textMatcher.test(txt);
  });
  if (!target) {
    throw new Error(`Botão não encontrado para: ${String(textMatcher)}`);
  }
  act(() => {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

describe('Divulgação de Escala por Período (PDF Grade & PNG Calendário Individual)', () => {
  let container: HTMLDivElement;
  let root: Root;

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

  it('1. PrintPeriodModal permite selecionar 1ª Quinzena, 2ª Quinzena e Período Específico', () => {
    const onConfirm = vi.fn();

    act(() => {
      root.render(
        <PrintPeriodModal
          isOpen={true}
          onClose={() => {}}
          currentMY={{ month: 11, year: 2026 }}
          initialConfig={{ periodType: 'full_month' }}
          onConfirmPrint={onConfirm}
        />
      );
    });

    clickButtonContainingText(container, /2ª Quinzena/i);
    clickButtonContainingText(container, /Imprimir \/ Salvar PDF/i);

    expect(onConfirm).toHaveBeenCalledWith({
      periodType: 'q2',
      startDay: undefined,
      endDay: undefined,
    });
  });

  it('2. PrintableSchedule (PDF) filtra colunas para 1ª Quinzena (01–15) e 2ª Quinzena (16–31 com título 5x2)', () => {
    const emp = makeDec2026Employee();

    act(() => {
      root.render(
        <PrintableSchedule
          employees={[emp]}
          currentMY={{ month: 11, year: 2026 }}
          customHolidays={[]}
          monthNotes=""
          publishConfig={{ periodType: 'q1' }}
        />
      );
    });

    expect(container.textContent).toContain('1ª QUINZENA (01 A 15 DE DEZEMBRO DE 2026)');
    expect(container.textContent).toContain('ESCALA DE REVEZAMENTO 6 POR 1');
    const page1TableQ1 = container.querySelector('.print-page-1 table')!;
    const thTextsQ1 = Array.from(page1TableQ1.querySelectorAll('thead tr:first-child th')).map(
      (th: Element) => th.textContent?.trim() || ''
    );
    expect(thTextsQ1.some(t => t.startsWith('01'))).toBe(true);
    expect(thTextsQ1.some(t => t.startsWith('15'))).toBe(true);
    expect(thTextsQ1.some(t => t.startsWith('16'))).toBe(false);

    act(() => {
      root.render(
        <PrintableSchedule
          employees={[emp]}
          currentMY={{ month: 11, year: 2026 }}
          customHolidays={[]}
          monthNotes=""
          publishConfig={{ periodType: 'q2' }}
        />
      );
    });

    expect(container.textContent).toContain('2ª QUINZENA (16 A 31 DE DEZEMBRO DE 2026)');
    expect(container.textContent).toContain('ESCALA DE REVEZAMENTO 5 POR 2');
    const page1TableQ2 = container.querySelector('.print-page-1 table')!;
    const thTextsQ2 = Array.from(page1TableQ2.querySelectorAll('thead tr:first-child th')).map(
      (th: Element) => th.textContent?.trim() || ''
    );
    expect(thTextsQ2.some(t => t.startsWith('15'))).toBe(false);
    expect(thTextsQ2.some(t => t.startsWith('16'))).toBe(true);
    expect(thTextsQ2.some(t => t.startsWith('31'))).toBe(true);
    expect(page1TableQ2.textContent).toContain('LF');
  });

  it('3. AnalysisPanel (#individual-calendar-capture) suporta 1ª/2ª Quinzena, Semana (PNG) e Mensal 5x2 didático (Quarta a Terça)', () => {
    const emp = makeDec2026Employee();

    act(() => {
      root.render(
        <AnalysisPanel
          employees={[emp]}
          currentMY={{ month: 11, year: 2026 }}
          customHolidays={[]}
          onClose={() => {}}
        />
      );
    });

    const captureBox = container.querySelector('#individual-calendar-capture') as HTMLElement;
    expect(captureBox).toBeTruthy();

    // 1) Seleciona 1ª Quinzena (01–15): 13 dias trabalhados e 2 folgas
    clickButtonContainingText(container, /1ª Quinzena \(01–15\)/i);
    expect(captureBox.textContent).toContain('1ª Quinzena (01 a 15 de Dezembro de 2026)');
    expect(captureBox.textContent).toContain('13 dias');

    // 2) Seleciona 2ª Quinzena (16–31): 11 trabalhados, 1 LF (não conta como folga), 4 folgas
    clickButtonContainingText(container, /2ª Quinzena \(16–31\)/i);
    expect(captureBox.textContent).toContain('2ª Quinzena (16 a 31 de Dezembro de 2026)');
    expect(captureBox.textContent).toContain('11 dias');

    // 3) Seleciona Semana (PNG): ciclo 16/12–22/12 de Quarta a Terça (5 Trab. • 2 Folgas)
    clickButtonContainingText(container, /Semana \(PNG\)/i);
    expect(captureBox.textContent).toContain('Ciclo Semanal 5x2 • Quarta a Terça (16/12–22/12)');
    expect(captureBox.textContent).toContain('5 Trab. • 2 Folgas');
    expect(captureBox.textContent).toContain('16/12');
    expect(captureBox.textContent).toContain('22/12');

    // Troca para a semana dividida 30/12–05/01 e confirma que mostra os dias de Dez e Jan juntos
    clickButtonContainingText(container, '30/12–05/01');
    expect(captureBox.textContent).toContain('30/12');
    expect(captureBox.textContent).toContain('05/01');

    // 4) Seleciona Mensal 5x2 (Qua–Ter): inicia em 16/12 (Quarta-feira), colunas de Quarta a Terça
    clickButtonContainingText(container, /Mensal 5x2 \(Qua–Ter\)/i);
    expect(captureBox.textContent).toContain('Entenda sua Nova Escala 5x2 • Início Quarta-feira 16/12');
    expect(captureBox.textContent).toContain('Semana 1');
    expect(captureBox.textContent).toContain('16/12–22/12');
    expect(captureBox.textContent).toContain('Semana 2');
    expect(captureBox.textContent).toContain('23/12–29/12');
    expect(captureBox.textContent).toContain('Semana 3');
    expect(captureBox.textContent).toContain('30/12–05/01');

    // Confere a ordem exata das 7 colunas: Quarta -> Quinta -> Sexta -> Sábado -> Domingo -> Segunda -> Terça
    const headerSpans = Array.from(captureBox.querySelectorAll('span.hidden.sm\\:inline')).map(
      (el: Element) => el.textContent?.trim() || ''
    );
    expect(headerSpans.slice(0, 7)).toEqual([
      'Quarta',
      'Quinta',
      'Sexta',
      'Sábado',
      'Domingo',
      'Segunda',
      'Terça',
    ]);
  });
});
