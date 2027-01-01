// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { PrintableSchedule } from '../components/PrintableSchedule';
import { AnalysisPanel } from '../components/AnalysisPanel';
import { PrintPeriodModal } from '../components/PrintPeriodModal';
import { ShiftGrid } from '../components/ShiftGrid';
import { DEFAULT_JORNADA_SETTINGS } from '../constants';
import { exportPrintablePage1Image } from '../src/utils/exportPrintableImage';
import * as htmlToImage from 'html-to-image';
import { createTestEmployee } from './fixtures';
import { Employee, Holiday, ShiftType } from '../types';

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
    window.localStorage.removeItem('rhescala_grid_layout_mode');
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

  it('2. PrintableSchedule (PDF) filtra colunas para 1ª Quinzena (01–15), Período 6x1 (01–13) e 2ª Quinzena (16–31 com título 5x2)', () => {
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
    expect(container.textContent).toContain('ESCALA DE REVEZAMENTO 5 POR 2');

    act(() => {
      root.render(
        <PrintableSchedule
          employees={[emp]}
          currentMY={{ month: 11, year: 2026 }}
          customHolidays={[]}
          monthNotes=""
          publishConfig={{ periodType: 'custom_range', startDay: 1, endDay: 13 }}
        />
      );
    });
    expect(container.textContent).toContain('ESCALA DE REVEZAMENTO 5 POR 2');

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
    const page1TableQ1 = container.querySelector('.print-page-1 table')!;
    const weekHeaderQ1 = page1TableQ1.querySelector('thead tr[data-testid="week-group-header-row"]')!;
    expect(weekHeaderQ1).toBeTruthy();
    expect(weekHeaderQ1.textContent).toContain('Semanas (Seg–Dom)');
    expect(weekHeaderQ1.textContent).toContain('Semana 49');
    expect(weekHeaderQ1.textContent).toContain('Semana 50');
    expect(weekHeaderQ1.textContent).toContain('Semana 51');
    const colSpanSumQ1 = Array.from(weekHeaderQ1.querySelectorAll('td[data-week-group]')).reduce(
      (acc, td) => acc + Number((td as HTMLTableCellElement).colSpan || 1),
      0
    );
    expect(colSpanSumQ1).toBe(15);

    const thTextsQ1 = Array.from(page1TableQ1.querySelectorAll('thead th[data-col-type]')).map(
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
    const weekHeaderQ2 = page1TableQ2.querySelector('thead tr[data-testid="week-group-header-row"]')!;
    expect(weekHeaderQ2).toBeTruthy();
    expect(weekHeaderQ2.textContent).toContain('Semana 51');
    expect(weekHeaderQ2.textContent).toContain('Semana 52');
    expect(weekHeaderQ2.textContent).toContain('Semana 53');
    const colSpanSumQ2 = Array.from(weekHeaderQ2.querySelectorAll('td[data-week-group]')).reduce(
      (acc, td) => acc + Number((td as HTMLTableCellElement).colSpan || 1),
      0
    );
    expect(colSpanSumQ2).toBe(16);

    const thTextsQ2 = Array.from(page1TableQ2.querySelectorAll('thead th[data-col-type]')).map(
      (th: Element) => th.textContent?.trim() || ''
    );
    expect(thTextsQ2.some(t => t.startsWith('15'))).toBe(false);
    expect(thTextsQ2.some(t => t.startsWith('16'))).toBe(true);
    expect(thTextsQ2.some(t => t.startsWith('31'))).toBe(true);
    expect(page1TableQ2.textContent).toContain('LF');
    expect(container.textContent).not.toContain('Turno Intermediário');
    expect(container.textContent).not.toContain('Semana • Intermed.');
  });

  it('3. AnalysisPanel (#individual-calendar-capture) abre direto em Mensal 5x2 padrão, sem Horas CLT, sem textos de transição 14/12, e exibe aviso didático só no modo Visualizar/PNG', () => {
    const emp = makeDec2026Employee();

    act(() => {
      root.render(
        <AnalysisPanel
          employees={[emp]}
          currentMY={{ month: 11, year: 2026 }}
          customHolidays={[]}
          onClose={() => {}}
          onUpdateShift={vi.fn()}
        />
      );
    });

    const captureBox = container.querySelector('#individual-calendar-capture') as HTMLElement;
    expect(captureBox).toBeTruthy();

    const allButtonsText = Array.from(container.querySelectorAll('button')).map(b => b.textContent?.trim() || '');
    expect(allButtonsText.some(t => /1ª Quinzena/i.test(t))).toBe(false);
    expect(allButtonsText.some(t => /2ª Quinzena/i.test(t))).toBe(false);
    expect(allButtonsText.some(t => /Equipe Completa/i.test(t))).toBe(false);
    expect(allButtonsText.some(t => /Mensal 5x2/i.test(t))).toBe(false);
    expect(container.textContent).not.toContain('PNG 5x2 Didático');
    expect(captureBox.textContent).not.toContain('Horas CLT');
    expect(captureBox.textContent).not.toContain('A partir de 14/12/2026');
    expect(captureBox.textContent).not.toContain('Entenda sua Nova Escala 5x2');
    expect(captureBox.textContent).not.toContain('Cada linha horizontal abaixo');

    // Já está na visão Mensal 5x2 (Seg–Dom) por padrão
    expect(captureBox.textContent).toContain('Semana 1');
    expect(captureBox.textContent).toContain('14/12–20/12');
    expect(captureBox.textContent).toContain('Semana 2');
    expect(captureBox.textContent).toContain('21/12–27/12');
    expect(captureBox.textContent).toContain('Semana 3');
    expect(captureBox.textContent).toContain('28/12–03/01');

    // Alterna para Modo Visualizar (colaborador/PNG): exibe o guia explicativo sem texto de transição
    clickButtonContainingText(container, /Modo Visualizar/i);
    expect(captureBox.textContent).toContain('Calendário Mensal 5x2 (Segunda a Domingo)');
    expect(captureBox.textContent).toContain('Cada linha horizontal abaixo');
    expect(captureBox.textContent).not.toContain('Início Segunda-feira 14/12');

    // 2) Seleciona Período Específico (Folha): padrão 16/12/2026 a 15/01/2027 (31 dias entre meses)
    clickButtonContainingText(container, /Período Específico/i);
    expect(captureBox.textContent).toContain('Período Folha • 16/12/2026 a 15/01/2027 (31 dias)');
    expect(captureBox.textContent).toContain('16/12');
    expect(captureBox.textContent).toContain('01/01');
    expect(captureBox.textContent).toContain('15/01');

    // 3) Seleciona Semana (PNG) e seleciona o ciclo 14/12–20/12 de Segunda a Domingo (5 Trab. • 2 Folgas)
    clickButtonContainingText(container, /Semana \(PNG\)/i);
    clickButtonContainingText(container, '14/12–20/12');
    expect(captureBox.textContent).toContain('Ciclo Semanal 5x2 • Segunda a Domingo (14/12–20/12)');
    expect(captureBox.textContent).toContain('5 Trab. • 2 Folgas');
    expect(captureBox.textContent).toContain('14/12');
    expect(captureBox.textContent).toContain('20/12');

    // Troca para a semana dividida 28/12–03/01 e confirma que mostra os dias de Dez e Jan juntos
    clickButtonContainingText(container, '28/12–03/01');
    expect(captureBox.textContent).toContain('28/12');
    expect(captureBox.textContent).toContain('03/01');

    // 4) Volta para Mês Completo (Mensal 5x2 padrão) e confere as 7 colunas Seg -> Dom
    clickButtonContainingText(container, /^Mês Completo$/i);
    const headerSpans = Array.from(captureBox.querySelectorAll('span.hidden.sm\\:inline')).map(
      (el: Element) => el.textContent?.trim() || ''
    );
    expect(headerSpans.slice(0, 7)).toEqual([
      'Segunda',
      'Terça',
      'Quarta',
      'Quinta',
      'Sexta',
      'Sábado',
      'Domingo',
    ]);
  });

  it('4. exibe /// hachurado em fim de contrato/sem vínculo e destaca colunas de Domingo, Feriado e Loja Fechada no PDF e na Grade', () => {
    const activeEmp = makeDec2026Employee();
    const endedContractEmp = createTestEmployee({
      id: 'emp-ended',
      name: 'Lucas Temporario',
      cargo: 'Apoio',
      contractType: 'Sazonal',
      firedAt: '2026-12-20',
      shifts: {
        '2026-12': Array.from({ length: 31 }, (_, i) => (i === 24 ? 'LF' : i > 19 ? 'N/A' : 'T')) as ShiftType[],
      },
    });
    const municipalHoliday: Holiday[] = [{ id: 'hol-mun', date: '2026-12-08', name: 'Aniversário da Cidade', type: 'municipal', recurring: true }];

    // Verifica no PDF (PrintableSchedule)
    act(() => {
      root.render(
        <PrintableSchedule
          employees={[activeEmp, endedContractEmp]}
          currentMY={{ month: 11, year: 2026 }}
          customHolidays={municipalHoliday}
          monthNotes=""
        />
      );
    });

    const page1 = container.querySelector('.print-page-1')!;
    // Células fora de contrato usam /// com classe hachurada .pdf-cell-na (e não '-')
    const naCellsPdf = page1.querySelectorAll('td.pdf-cell-na');
    expect(naCellsPdf.length).toBe(11); // Dias 21 a 31 de Lucas
    expect(naCellsPdf[0].textContent?.trim()).toBe('///');
    expect(page1.textContent).toContain('Sem Vínculo / Fim Contrato');

    // Destaques das colunas: Feriado (08/12), Domingo (06/12) e Loja Fechada (25/12 Natal com LF)
    expect(page1.querySelectorAll('th[data-col-type="holiday"]').length).toBeGreaterThanOrEqual(1);
    expect(page1.querySelectorAll('th[data-col-type="sunday"]').length).toBeGreaterThanOrEqual(1);
    expect(page1.querySelectorAll('th[data-col-type="closed"]').length).toBe(1);
    expect(page1.querySelector('th[data-col-type="closed"]')?.textContent).toContain('LF');

    // Verifica redistribuição de espaço na folha A4: coluna Colaborador enxuta (11% no mês completo, antes 18%)
    // e todas as colunas de dias + alturas de linhas padronizadas via <colgroup> e alturas uniformes
    const cols = Array.from(page1.querySelectorAll('table colgroup col')) as HTMLElement[];
    expect(cols.length).toBe(32); // 1 coluna Colaborador + 31 dias
    expect(cols[0].style.width).toBe('11%');
    const dayColWidths = new Set(cols.slice(1).map(c => c.style.width));
    expect(dayColWidths.size).toBe(1); // todas as 31 colunas de dias têm largura rigorosamente idêntica

    const dataRows = Array.from(page1.querySelectorAll('tbody tr, tfoot tr')) as HTMLElement[];
    expect(dataRows.length).toBeGreaterThanOrEqual(5);
    const rowHeights = new Set(dataRows.map(r => r.style.height));
    expect(rowHeights.size).toBe(1); // altura padronizada entre linhas da grade
    expect(parseInt(dataRows[0].style.height, 10)).toBeGreaterThanOrEqual(24);

    // Verifica na Grade Interativa (ShiftGrid em modo tabela completa)
    window.localStorage.setItem('rhescala_grid_layout_mode', 'traditional');
    act(() => {
      root.render(
        <ShiftGrid
          employees={[activeEmp, endedContractEmp]}
          currentMY={{ month: 11, year: 2026 }}
          selectedDayIdx={0}
          customHolidays={municipalHoliday}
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

    clickButtonContainingText(container, /Tradicional/i);

    expect(container.querySelectorAll('th[data-col-type="holiday"]').length).toBeGreaterThanOrEqual(1);
    expect(container.querySelectorAll('th[data-col-type="sunday"]').length).toBeGreaterThanOrEqual(1);
    expect(container.querySelectorAll('th[data-col-type="closed"]').length).toBeGreaterThanOrEqual(1);
    expect(container.textContent).toContain('///');
  });

  it('5. PrintPeriodModal permite baixar a grade avulsa (Página 1 do PDF) em alta qualidade PNG ou JPG', async () => {
    const onConfirmPrint = vi.fn();
    const onDownloadImage = vi.fn().mockResolvedValue(undefined);

    act(() => {
      root.render(
        <PrintPeriodModal
          isOpen={true}
          onClose={() => {}}
          currentMY={{ month: 11, year: 2026 }}
          initialConfig={{ periodType: 'full_month' }}
          onConfirmPrint={onConfirmPrint}
          onDownloadImage={onDownloadImage}
        />
      );
    });

    clickButtonContainingText(container, /1ª Quinzena/i);
    await act(async () => {
      const pngBtn = container.querySelector('[data-testid="download-grade-png-btn"]') as HTMLButtonElement;
      pngBtn.click();
    });

    expect(onDownloadImage).toHaveBeenCalledWith(
      { periodType: 'q1', startDay: undefined, endDay: undefined },
      'png'
    );

    await act(async () => {
      const jpgBtn = container.querySelector('[data-testid="download-grade-jpg-btn"]') as HTMLButtonElement;
      jpgBtn.click();
    });

    expect(onDownloadImage).toHaveBeenCalledWith(
      { periodType: 'q1', startDay: undefined, endDay: undefined },
      'jpg'
    );
  });

  it('6. exportPrintablePage1Image captura somente a Página 1 (.print-page-1 com cabeçalho de semanas) em PNG e JPG HD (pixelRatio 3)', async () => {
    const emp = makeDec2026Employee();

    act(() => {
      root.render(
        <PrintableSchedule
          employees={[emp]}
          currentMY={{ month: 11, year: 2026 }}
          customHolidays={[]}
          monthNotes="Recado página 2"
          publishConfig={{ periodType: 'full_month' }}
        />
      );
    });

    let capturedPngHtml = '';
    let capturedPngPixelRatio = 0;
    let capturedNodePosition = '';
    let capturedNodeLeft = '';
    let capturedOptionsStylePosition = '';
    let capturedJpgQuality = 0;
    let capturedJpgPixelRatio = 0;

    vi.spyOn(htmlToImage, 'toPng').mockImplementation(async (node: HTMLElement, options?: any) => {
      capturedPngHtml = node.innerHTML;
      capturedPngPixelRatio = options?.pixelRatio ?? 0;
      capturedNodePosition = window.getComputedStyle(node).position;
      capturedNodeLeft = node.style.left;
      capturedOptionsStylePosition = options?.style?.position ?? '';
      return 'data:image/png;base64,FAKEPNG';
    });

    vi.spyOn(htmlToImage, 'toJpeg').mockImplementation(async (_node: HTMLElement, options?: any) => {
      capturedJpgPixelRatio = options?.pixelRatio ?? 0;
      capturedJpgQuality = options?.quality ?? 0;
      return 'data:image/jpeg;base64,FAKEJPG';
    });

    const downloads: Array<{ download: string; href: string }> = [];
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === 'a') {
        vi.spyOn(el as HTMLAnchorElement, 'click').mockImplementation(() => {
          downloads.push({
            download: (el as HTMLAnchorElement).download,
            href: (el as HTMLAnchorElement).href,
          });
        });
      }
      return el;
    }) as typeof document.createElement);

    await exportPrintablePage1Image({
      format: 'png',
      currentMY: { month: 11, year: 2026 },
      config: { periodType: 'full_month' },
    });

    expect(capturedPngPixelRatio).toBe(3);
    // Garante que o nó capturado pelo SVG <foreignObject> NÃO herda position:fixed / left:-10000px (causa de imagem em branco)
    expect(capturedNodePosition).toBe('static');
    expect(capturedNodeLeft).not.toBe('-10000px');
    expect(capturedOptionsStylePosition).toBe('static');
    expect(capturedPngHtml).toContain('Semanas (Seg–Dom)');
    expect(capturedPngHtml).toContain('Semana 49');
    expect(capturedPngHtml).toContain('print-page-1');
    expect(capturedPngHtml).not.toContain('Turno Intermediário');
    expect(capturedPngHtml).not.toContain('print-page-2');
    expect(downloads[0]?.download).toBe('escala-grade-mes-completo-2026-12.png');

    await exportPrintablePage1Image({
      format: 'jpg',
      currentMY: { month: 11, year: 2026 },
      config: { periodType: 'q1' },
    });

    expect(capturedJpgPixelRatio).toBe(3);
    expect(capturedJpgQuality).toBeGreaterThanOrEqual(0.95);
    expect(downloads[1]?.download).toBe('escala-grade-1a-quinzena-2026-12.jpg');
  });
});
