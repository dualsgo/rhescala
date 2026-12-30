// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { detectInconsistencies } from '../components/InconsistencyPanel';
import { InconsistencyModal } from '../components/InconsistencyModal';
import { JornadaManager } from '../components/JornadaManager';
import { ShiftGrid } from '../components/ShiftGrid';
import { DialogProvider } from '../contexts/DialogContext';
import { DEFAULT_JORNADA_SETTINGS } from '../constants';
import { JornadaSettings } from '../types';
import { createTestEmployee } from './fixtures';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Parâmetros Dinâmicos Vivos (Domingo / 5x2) e Alertas por Dia e Turno (Abertura / Fechamento)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    window.localStorage.removeItem('rhescala_grid_layout_mode');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it('1. minSundayWorkers e fiveByTwoRestMode deixam de usar valores fixos e reagem imediatamente aos parâmetros configurados', () => {
    // Março/2027 (31 dias; domingos nos índices 6, 13, 20, 27 -> dias 7, 14, 21, 28)
    // 4 colaboradores trabalhando nos domingos (com 2 folgas por semana para não gerar outros alertas)
    const makeCleanShiftsWithSundayWorking = () => {
      const s = Array(31).fill('T');
      // Folgas nas terças e quintas para fechar 5x2, e alterna domingos?
      // Para isolar apenas sunday_understaffed em 07/03 (idx 6):
      // Semana 01..07/03: folga Ter(1) e Qui(3), trabalha Dom(6)
      s[1] = 'F'; s[3] = 'F';
      // Semana 08..14/03: folga Ter(8) e Dom(13) -> mas queremos 4 trabalhando em TODOS os domingos,
      // então criamos 8 colaboradores alternando 4 por domingo (4 no dom 7 e 21; 4 no dom 14 e 28)!
      return s;
    };

    const team = Array.from({ length: 8 }, (_, idx) => {
      const s = makeCleanShiftsWithSundayWorking();
      const groupA = idx < 4;
      // Semana 1 (01–07/03): groupA trabalha Dom(6) e folga Ter(1)+Qui(3); groupB folga Dom(6)+Qua(2)
      if (groupA) {
        s[1] = 'F'; s[3] = 'F'; s[6] = 'T';
      } else {
        s[2] = 'F'; s[6] = 'F';
      }
      // Semana 2 (08–14/03): inverte 1x1! groupA folga Dom(13)+Qua(9); groupB trabalha Dom(13) e folga Ter(8)+Qui(10)
      if (groupA) {
        s[9] = 'F'; s[13] = 'F';
      } else {
        s[8] = 'F'; s[10] = 'F'; s[13] = 'T';
      }
      // Semana 3 (15–21/03): groupA trabalha Dom(20)
      if (groupA) {
        s[15] = 'F'; s[17] = 'F'; s[20] = 'T';
      } else {
        s[16] = 'F'; s[20] = 'F';
      }
      // Semana 4 (22–28/03): groupB trabalha Dom(27)
      if (groupA) {
        s[23] = 'F'; s[27] = 'F';
      } else {
        s[22] = 'F'; s[24] = 'F'; s[27] = 'T';
      }
      // Dias 29..31/03: 1 folga na terça 30/03
      s[29] = 'F';

      return createTestEmployee({
        id: `emp-${idx}`,
        name: `Colab ${idx + 1}`,
        jornada: '5x2',
        shifts: { '2027-02': Array(28).fill('F'), '2027-03': s },
      });
    });

    // Com minSundayWorkers = 6: os 4 domingos têm 4 pessoas (< 6) -> gera 4 alertas com "mínimo configurado: 6"
    const issuesMin6 = detectInconsistencies(team, 2027, 2, new Date(2027, 2, 10), {
      jornadaSettings: { ...DEFAULT_JORNADA_SETTINGS, minSundayWorkers: 6 },
    });
    const sunIssues6 = issuesMin6.filter(i => i.type === 'sunday_understaffed');
    expect(sunIssues6).toHaveLength(4);
    expect(sunIssues6[0].detail).toContain('mínimo configurado: 6');

    // Mudando minSundayWorkers para 4: ZERO alertas de domingo insuficiente!
    const issuesMin4 = detectInconsistencies(team, 2027, 2, new Date(2027, 2, 10), {
      jornadaSettings: { ...DEFAULT_JORNADA_SETTINGS, minSundayWorkers: 4 },
    });
    expect(issuesMin4.filter(i => i.type === 'sunday_understaffed')).toHaveLength(0);

    // Mudando minSundayWorkers para 5: alerta reflete exatamente "mínimo configurado: 5"
    const issuesMin5 = detectInconsistencies(team, 2027, 2, new Date(2027, 2, 10), {
      jornadaSettings: { ...DEFAULT_JORNADA_SETTINGS, minSundayWorkers: 5 },
    });
    const sunIssues5 = issuesMin5.filter(i => i.type === 'sunday_understaffed');
    expect(sunIssues5).toHaveLength(4);
    expect(sunIssues5[0].detail).toContain('mínimo configurado: 5');

    // Modo 5x2 Flexível (1 folga/semana aceita sem violação weekly_rest) vs Estrito (exige 2 folgas/semana)
    const oneRestWeekShifts = Array(31).fill('T');
    oneRestWeekShifts[2] = 'F'; // Apenas 1 folga na semana 01–07/03 (sem passar de 6 dias seguidos)
    oneRestWeekShifts[8] = 'F'; oneRestWeekShifts[13] = 'F';
    oneRestWeekShifts[16] = 'F'; oneRestWeekShifts[19] = 'F';
    oneRestWeekShifts[23] = 'F'; oneRestWeekShifts[27] = 'F';
    oneRestWeekShifts[29] = 'F';
    const flexEmp = createTestEmployee({
      id: 'flex-1',
      name: 'Flex Teste',
      jornada: '5x2',
      shifts: { '2027-02': Array(28).fill('F'), '2027-03': oneRestWeekShifts, '2027-04': Array(30).fill('F') },
    });

    const strictIssues = detectInconsistencies([flexEmp], 2027, 2, new Date(2027, 2, 10), {
      minSundayWorkers: 0,
      fiveByTwoRestMode: 'strict',
    });
    expect(strictIssues.some(i => i.type === 'weekly_rest')).toBe(true);

    const flexibleIssues = detectInconsistencies([flexEmp], 2027, 2, new Date(2027, 2, 10), {
      minSundayWorkers: 0,
      fiveByTwoRestMode: 'flexible',
    });
    expect(flexibleIssues.some(i => i.type === 'weekly_rest')).toBe(false);
  });

  it('2. Alerta por Dia e Turno (ex.: Abertura 3 e Fechamento 4) detecta dias com 1 ou mais avisos, ignora Loja Fechada (LF) e respeita exceções por dia da semana', () => {
    // Dezembro/2026:
    // - Dia 15/12 (Terça, idx 14): 3 Abertura + 4 Fechamento -> 0 avisos
    // - Dia 16/12 (Quarta, idx 15): 2 Abertura + 4 Fechamento -> 1 aviso (Abertura 2/3)
    // - Dia 17/12 (Quinta, idx 16): 2 Abertura + 2 Fechamento -> 2 avisos no mesmo dia (Abertura 2/3 e Fechamento 2/4)
    // - Dia 19/12 (Sábado, idx 18): 3 Abertura + 4 Fechamento -> OK no padrão (3 e 4), MAS com exceção de Sábado (4 e 5) gera 2 avisos!
    // - Dia 25/12 (Sexta, idx 24): Loja Fechada (LF) para todos -> 0 avisos!
    const abEmps = Array.from({ length: 3 }, (_, i) => {
      const dec = Array(31).fill('T');
      if (i === 0) {
        dec[15] = 'F'; // Falta 1 na Abertura dia 16/12
        dec[16] = 'F'; // Falta 1 na Abertura dia 17/12
      }
      dec[24] = 'LF'; // Natal Loja Fechada
      return createTestEmployee({
        id: `ab-${i}`,
        name: `Abertura ${i + 1}`,
        workPeriod: '10h às 19h24',
        shiftName: 'Abertura',
        shifts: { '2026-12': dec },
      });
    });

    const fechEmps = Array.from({ length: 4 }, (_, i) => {
      const dec = Array(31).fill('T');
      if (i < 2) {
        dec[16] = 'F'; // Faltam 2 no Fechamento dia 17/12 (ficam 2/4)
      }
      dec[24] = 'LF'; // Natal Loja Fechada
      return createTestEmployee({
        id: `fe-${i}`,
        name: `Fechamento ${i + 1}`,
        workPeriod: '12h36 às 22h',
        shiftName: 'Fechamento',
        shifts: { '2026-12': dec },
      });
    });

    const settingsWithCoverage: JornadaSettings = {
      ...DEFAULT_JORNADA_SETTINGS,
      minSundayWorkers: 1,
      shiftCoverage: {
        enabled: true,
        includeApprentices: false,
        defaultWeekday: { abertura: 3, fechamento: 4, intermediario: 0 },
        byWeekday: {
          6: { enabled: true, abertura: 4, fechamento: 5, intermediario: 0 }, // Sábado exige 4 Abertura e 5 Fechamento
        },
      },
    };

    const allEmps = [...abEmps, ...fechEmps];
    const issues = detectInconsistencies(allEmps, 2026, 11, new Date(2026, 11, 15), {
      jornadaSettings: settingsWithCoverage,
    });
    const shiftAlerts = issues.filter(i => i.type === 'shift_understaffed');

    // Dia 15/12 (idx 14): 3/3 e 4/4 -> sem alerta
    expect(shiftAlerts.find(a => a.dayIdx === 14)).toBeUndefined();

    // Dia 16/12 (idx 15): 1 aviso de turno (Abertura com 2/3)
    const day16Alert = shiftAlerts.find(a => a.dayIdx === 15);
    expect(day16Alert).toBeDefined();
    expect(day16Alert?.detail).toContain('1 aviso de turno');
    expect(day16Alert?.detail).toContain('Abertura com 2/3');

    // Dia 17/12 (idx 16): 2 avisos de turno no mesmo dia (Abertura 2/3 e Fechamento 2/4)
    const day17Alert = shiftAlerts.find(a => a.dayIdx === 16);
    expect(day17Alert).toBeDefined();
    expect(day17Alert?.detail).toContain('2 avisos de turno');
    expect(day17Alert?.detail).toContain('Abertura com 2/3');
    expect(day17Alert?.detail).toContain('Fechamento com 2/4');

    // Dia 19/12 (Sábado, idx 18): exceção de Sábado exige 4 Abertura e 5 Fechamento -> 2 avisos (3/4 e 4/5)
    const sat19Alert = shiftAlerts.find(a => a.dayIdx === 18);
    expect(sat19Alert).toBeDefined();
    expect(sat19Alert?.detail).toContain('Abertura com 3/4');
    expect(sat19Alert?.detail).toContain('Fechamento com 4/5');

    // Dia 25/12 (idx 24, Loja Fechada LF): ZERO alertas!
    expect(shiftAlerts.find(a => a.dayIdx === 24)).toBeUndefined();

    // Renderiza ShiftGrid em modo Tradicional (gestão) e verifica badges ⚠ 1 e ⚠ 2 no cabeçalho dos dias + células atual/mín no rodapé!
    window.localStorage.setItem('rhescala_grid_layout_mode', 'traditional');
    act(() => {
      root.render(
        <DialogProvider>
          <ShiftGrid
            employees={allEmps}
            currentMY={{ month: 11, year: 2026 }}
            selectedDayIdx={15}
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
            jornadaSettings={settingsWithCoverage}
          />
        </DialogProvider>
      );
    });

    const warnBadges1 = container.querySelectorAll('[data-day-warnings="1"]');
    const warnBadges2 = container.querySelectorAll('[data-day-warnings="2"]');
    expect(warnBadges1.length).toBeGreaterThanOrEqual(1);
    expect(warnBadges2.length).toBeGreaterThanOrEqual(2); // Qui 17/12 e Sáb 19/12

    // Expande o rodapé "Turnos" para verificar células destacadas com "2/3" e "2/4"
    const expandTurnosBtn = container.querySelector('button[aria-label="Expandir quantitativo por turno"]') as HTMLElement;
    if (expandTurnosBtn) {
      act(() => expandTurnosBtn.click());
    }
    const deficitFooterCells = container.querySelectorAll('td[data-shift-deficit="true"]');
    expect(deficitFooterCells.length).toBeGreaterThanOrEqual(3);
    expect(Array.from(deficitFooterCells).some(td => td.textContent === '2/3')).toBe(true);
    expect(Array.from(deficitFooterCells).some(td => td.textContent === '2/4')).toBe(true);

    // No modo Colaborador (isReadOnly = true), nenhum badge ⚠ de cobertura aparece!
    act(() => {
      root.render(
        <DialogProvider>
          <ShiftGrid
            employees={allEmps}
            currentMY={{ month: 11, year: 2026 }}
            selectedDayIdx={15}
            customHolidays={[]}
            filter="all"
            isEditable={false}
            isReadOnly={true}
            diffs={[]}
            resolvedPositions={{}}
            onUpdateEmployeeDailyHour={vi.fn()}
            onUpdateTacticalPosition={vi.fn()}
            onFilterChange={vi.fn()}
            onOpenEmployeeCard={vi.fn()}
            jornadaSettings={settingsWithCoverage}
          />
        </DialogProvider>
      );
    });
    expect(container.querySelectorAll('[data-day-warnings]').length).toBe(0);
  });

  it('3. JornadaManager permite ativar e editar Mínimo Abertura (3) e Fechamento (4), e InconsistencyModal filtra Turnos do dia', () => {
    const onUpdate = vi.fn();
    act(() => {
      root.render(
        <DialogProvider>
          <JornadaManager
            settings={DEFAULT_JORNADA_SETTINGS}
            onUpdate={onUpdate}
            onClose={vi.fn()}
          />
        </DialogProvider>
      );
    });

    const toggleCheckbox = container.querySelector('input[aria-label="Ativar alertas mínimos por turno"]') as HTMLInputElement;
    const aberturaInput = container.querySelector('input[aria-label="Mínimo Abertura"]') as HTMLInputElement;
    const fechamentoInput = container.querySelector('input[aria-label="Mínimo Fechamento"]') as HTMLInputElement;
    expect(toggleCheckbox).toBeTruthy();
    expect(aberturaInput.value).toBe('3');
    expect(fechamentoInput.value).toBe('4');

    act(() => {
      toggleCheckbox.click();
    });

    const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    act(() => {
      nativeSetter?.call(fechamentoInput, '5');
      fechamentoInput.dispatchEvent(new Event('input', { bubbles: true }));
      fechamentoInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const saveBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Salvar alterações')
    )!;
    act(() => {
      saveBtn.click();
    });

    expect(onUpdate).toHaveBeenCalledTimes(1);
    const savedSettings = onUpdate.mock.calls[0][0] as JornadaSettings;
    expect(savedSettings.shiftCoverage?.enabled).toBe(true);
    expect(savedSettings.shiftCoverage?.defaultWeekday.abertura).toBe(3);
    expect(savedSettings.shiftCoverage?.defaultWeekday.fechamento).toBe(5);

    // Verifica filtro "Turnos do dia" na Central de Alertas
    const emp = createTestEmployee({
      id: 'only-1',
      name: 'Único Colaborador',
      workPeriod: '10h às 19h24',
      shifts: { '2026-12': Array(31).fill('T') },
    });
    act(() => {
      root.render(
        <InconsistencyModal
          isOpen={true}
          onClose={vi.fn()}
          employees={[emp]}
          currentMY={{ month: 11, year: 2026 }}
          today={new Date(2026, 11, 15)}
          jornadaSettings={savedSettings}
          minSundayWorkers={1}
          onSelectDay={vi.fn()}
          onApplyFix={vi.fn()}
          onApplyBulkFixes={vi.fn()}
        />
      );
    });

    const shiftTabBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Turnos do dia')
    )!;
    expect(shiftTabBtn).toBeTruthy();
    act(() => {
      shiftTabBtn.click();
    });
    expect(container.textContent).toContain('Cobertura de Turnos');
    expect(container.textContent).toContain('aviso');
  });
});
