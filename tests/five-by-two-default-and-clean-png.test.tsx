// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { AnalysisPanel } from '../components/AnalysisPanel';
import { PLACEHOLDER_EMPLOYEE } from '../constants';
import {
  APPRENTICE_WORK_PERIOD,
  DEFAULT_JORNADA_SETTINGS,
  NEW_JORNADA_EFFECTIVE_DATE,
  SHIFT_HOURS,
  SUNDAY_SHIFT_8H24,
  WEEKDAY_SHIFT_8H24,
} from '../src/engine/config/schedule-constants';
import { migrateJornadaSettings, migrateLegacyEmployeeData } from '../src/services/scheduleMigrationService';
import { createTestEmployee } from './fixtures';
import { ShiftType } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Migração para padrão 5x2 (10h–19h24 / 12h36–22h Seg–Sáb, 11h50–21h14 Dom) e PNG sem alertas', () => {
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

  it('1. parâmetros padrão adotam 5x2, novos horários Seg–Sáb e Dom, mantendo Feriados e Aprendiz inalterados', () => {
    expect(NEW_JORNADA_EFFECTIVE_DATE).toBe('2026-12-14');
    expect(PLACEHOLDER_EMPLOYEE.jornada).toBe('5x2');
    expect(PLACEHOLDER_EMPLOYEE.workPeriod).toBe('10h às 19h24');

    expect(SHIFT_HOURS.WEEKDAY[0]).toBe(WEEKDAY_SHIFT_8H24.ABERTURA);
    expect(SHIFT_HOURS.WEEKDAY[1]).toBe(WEEKDAY_SHIFT_8H24.FECHAMENTO);
    expect(SHIFT_HOURS.SUNDAY).toEqual([SUNDAY_SHIFT_8H24]);
    expect(SHIFT_HOURS.HOLIDAY).toEqual(['12h às 18h', '13h às 19h', '14h às 20h', '15h às 21h']);
    expect(SHIFT_HOURS.APPRENTICE).toEqual([APPRENTICE_WORK_PERIOD]);

    // Migração automática de JornadaSettings legadas do localStorage
    const migratedSettings = migrateJornadaSettings({
      minSundayWorkers: 5,
      shiftHours: {
        weekday: ['10h às 18h20', '12h às 20h20', '13h40 às 22h'],
        sunday: ['12h às 20h', '13h às 21h'],
        holiday: ['12h às 18h', '13h às 19h', '14h às 20h', '15h às 21h'],
        apprentice: ['10h às 16h15'],
        extended: [],
      },
    });
    expect(migratedSettings.shiftHours.sunday).toEqual(['11h50 às 21h14']);
    expect(migratedSettings.shiftHours.weekday.slice(0, 2)).toEqual(['10h às 19h24', '12h36 às 22h']);
    expect(migratedSettings.shiftHours.holiday).toEqual(DEFAULT_JORNADA_SETTINGS.shiftHours.holiday);
    expect(migratedSettings.shiftHours.apprentice).toEqual(['10h às 16h15']);
  });

  it('2. migrateLegacyEmployeeData migra cadastros atuais para 5x2 e atualiza dailyHours a partir de 14/12 preservando histórico anterior', () => {
    const decHoursAb = Array(31).fill('10h às 18h20');
    decHoursAb[5] = '12h às 20h';  // Dom 06/12 (antes do corte -> preserva)
    decHoursAb[19] = '12h às 20h'; // Dom 20/12 (pós-corte -> vira 11h50 às 21h14)

    const decHoursFe = Array(31).fill('13h40 às 22h');
    decHoursFe[26] = '13h às 21h'; // Dom 27/12 (pós-corte -> vira 11h50 às 21h14)

    const ab = createTestEmployee({
      id: 'ab',
      jornada: '6x1',
      workPeriod: '10h às 18h20',
      dailyHours: { '2026-12': decHoursAb },
    });
    const fe = createTestEmployee({
      id: 'fe',
      jornada: '6x1',
      workPeriod: '13h40 às 22h',
      dailyHours: { '2026-12': decHoursFe },
    });
    const ya = createTestEmployee({
      id: 'ya',
      isYoungApprentice: true,
      jornada: '5x2',
      workPeriod: '10h às 16h15',
    });

    const { employees, hasChanged } = migrateLegacyEmployeeData([ab, fe, ya]);
    expect(hasChanged).toBe(true);

    expect(employees[0].jornada).toBe('5x2');
    expect(employees[0].workPeriod).toBe('10h às 19h24');
    expect(employees[0].dailyHours['2026-12'][5]).toBe('12h às 20h'); // 06/12 intacto
    expect(employees[0].dailyHours['2026-12'][12]).toBe('10h às 18h20'); // 13/12 intacto
    expect(employees[0].dailyHours['2026-12'][13]).toBe('10h às 19h24'); // 14/12 migrado
    expect(employees[0].dailyHours['2026-12'][19]).toBe('11h50 às 21h14'); // Dom 20/12 migrado

    expect(employees[1].jornada).toBe('5x2');
    expect(employees[1].workPeriod).toBe('12h36 às 22h');
    expect(employees[1].dailyHours['2026-12'][13]).toBe('12h36 às 22h'); // 14/12 migrado
    expect(employees[1].dailyHours['2026-12'][26]).toBe('11h50 às 21h14'); // Dom 27/12 migrado

    expect(employees[2].workPeriod).toBe('10h às 16h15');
  });

  it('3. Escala Detalhada PNG (#individual-calendar-capture) não exibe alertas de auditoria/CLT para os colaboradores', () => {
    // Colaborador com déficit de folgas 5x2 (trabalha Seg–Dom direto em 14..20/12 e 20+27/12 seguidos)
    // más 3 folgas extras na última semana para testar ausência de todos os badges de alerta
    const decShifts: ShiftType[] = Array(31).fill('T');
    decShifts[24] = 'LF'; // 25/12 Natal
    decShifts[27] = 'F';
    decShifts[28] = 'F';
    decShifts[29] = 'F'; // 3ª folga na mesma semana

    const emp = createTestEmployee({
      id: 'emp-png',
      name: 'Colaborador PNG',
      jornada: '5x2',
      workPeriod: '10h às 19h24',
      shifts: {
        '2026-11': Array(30).fill('T'),
        '2026-12': decShifts,
      },
    });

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

    // Nenhum ícone ⚠, badge 1x1!/1x1?, contador x/5 ou classe pulsante de alerta no PNG
    expect(captureBox.textContent).not.toContain('⚠');
    expect(captureBox.textContent).not.toContain('1x1!');
    expect(captureBox.textContent).not.toContain('1x1?');
    expect(captureBox.textContent).not.toContain('extra');
    expect(captureBox.querySelector('[data-mandatory-rest]')).toBeNull();
    expect(captureBox.querySelector('[data-week-impossible]')).toBeNull();
    expect(captureBox.querySelector('.mandatory-rest-cell')).toBeNull();
    expect(captureBox.querySelector('.week-impossible-cell')).toBeNull();

    // Mas a barra lateral exclusiva do gestor (fora do #individual-calendar-capture) continua sinalizando alerta (6º+, 7º ou CLT)
    const managerAside = container.querySelector('aside');
    expect(managerAside?.textContent).toMatch(/6º\+|7º|CLT/);
    expect(captureBox.textContent).not.toContain('7º');

    // Também verifica nos modos Semana (PNG) e Mensal 5x2 (Seg–Dom)
    const buttons = Array.from(container.querySelectorAll('button'));
    const weekBtn = buttons.find(b => /Semana \(PNG\)/i.test(b.textContent || ''));
    act(() => { weekBtn?.click(); });
    expect(captureBox.textContent).not.toContain('⚠');
    expect(captureBox.textContent).not.toContain('1x1!');
    expect(captureBox.innerHTML).not.toContain('bg-amber-100');

    const monthlyBtn = Array.from(container.querySelectorAll('button')).find(b =>
      /Mensal 5x2 \(Seg–Dom\)/i.test(b.textContent || '')
    );
    act(() => { monthlyBtn?.click(); });
    expect(captureBox.textContent).not.toContain('⚠');
    expect(captureBox.textContent).not.toContain('1x1!');
  });
});
