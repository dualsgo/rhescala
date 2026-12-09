// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { ShiftGrid } from '../components/ShiftGrid';
import { Header } from '../components/Header';
import { EmployeeScheduleCard } from '../components/EmployeeScheduleCard';
import { DialogProvider, useDialog } from '../contexts/DialogContext';
import { DEFAULT_JORNADA_SETTINGS } from '../constants';
import { createTestEmployee } from './fixtures';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Princípios Visuais, Física de Movimento e Microinterações UX', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    window.localStorage.removeItem('rhescala_grid_layout_mode');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('1. ShiftGrid aplica Antecipação no hover do OK, Continuidade/Trava OK, Shake em célula bloqueada, Pílula Deslizante e Profundidade de Scroll', () => {
    const emp1 = createTestEmployee({
      id: 'emp-1',
      name: 'Ana Silva',
      workPeriod: '10h às 18h20',
      shifts: { '2026-12': Array(31).fill('T') },
    });
    const emp2 = createTestEmployee({
      id: 'emp-2',
      name: 'Bruno Souza',
      workPeriod: '10h às 18h20',
      shifts: { '2026-12': Array(31).fill('T') },
    });

    act(() => {
      root.render(
        <DialogProvider>
          <ShiftGrid
            employees={[emp1, emp2]}
            currentMY={{ month: 11, year: 2026 }}
            selectedDayIdx={0}
            customHolidays={[]}
            filter="all"
            isEditable={true}
            isReadOnly={false}
            diffs={[]}
            resolvedPositions={{}}
            onUpdateShift={vi.fn()}
            onUpdateShifts={vi.fn()}
            onUpdateEmployeeDailyHour={vi.fn()}
            onUpdateTacticalPosition={vi.fn()}
            onFilterChange={vi.fn()}
            onOpenEmployeeCard={vi.fn()}
            jornadaSettings={DEFAULT_JORNADA_SETTINGS}
          />
        </DialogProvider>
      );
    });

    // 1) Pílula deslizante com Achatar e Esticar ao alternar Cubos -> Tradicional
    const tradBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Tradicional')
    )!;
    act(() => {
      tradBtn.click();
    });
    const layoutPill = container.querySelector('[data-sliding-pill="grid-layout"]') as HTMLElement;
    expect(layoutPill).toBeTruthy();
    expect(layoutPill.getAttribute('data-stretching')).toBe('true');
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(layoutPill.getAttribute('data-stretching')).toBe('false');

    // 2) Profundidade dinâmica na coluna fixa ao rolar horizontalmente
    const scrollBox = container.querySelector('[data-scrolled-x]') as HTMLElement;
    expect(scrollBox.getAttribute('data-scrolled-x')).toBe('false');
    act(() => {
      scrollBox.scrollLeft = 48;
      scrollBox.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    expect(scrollBox.getAttribute('data-scrolled-x')).toBe('true');

    // 3) Antecipação antes de clicar no OK de Bruno
    const brunoOkBtn = container.querySelector('[aria-label="Marcar escala de Bruno Souza como OK"]') as HTMLElement;
    expect(brunoOkBtn).toBeTruthy();
    act(() => {
      brunoOkBtn.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(container.querySelector('tr[data-anticipate-ok="true"]')).toBeTruthy();

    // 4) Clicar em OK trava a linha, move Bruno para o topo e clicar numa célula travada dispara Shake (Exagero cirúrgico)
    act(() => {
      brunoOkBtn.click();
    });
    const verifiedRow = container.querySelector('tr[data-verified="true"]') as HTMLElement;
    expect(verifiedRow).toBeTruthy();
    expect(verifiedRow.textContent?.toUpperCase()).toContain('BRUNO');

    const lockedDayCell = verifiedRow.querySelectorAll('td')[1] as HTMLElement;
    act(() => {
      lockedDayCell.click();
    });
    expect(lockedDayCell.getAttribute('data-shake-denied')).toBe('true');
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(lockedDayCell.getAttribute('data-shake-denied')).toBeNull();
  }, 15000); // render pesado da grade; evita timeout sob paralelismo

  it('2. DialogContext executa Entrada e Saída suaves (150ms) e permite Animação Interrompível se novo diálogo abrir durante o fechamento', async () => {
    let triggerDialog!: (msg: string) => Promise<string | boolean | null>;

    const Harness: React.FC = () => {
      const { showDialog } = useDialog();
      triggerDialog = (msg: string) => showDialog({ message: msg, type: 'confirm' });
      return null;
    };

    act(() => {
      root.render(
        <DialogProvider>
          <Harness />
        </DialogProvider>
      );
    });

    let result1: string | boolean | null | undefined;
    act(() => {
      triggerDialog('Primeiro aviso').then(res => {
        result1 = res;
      });
    });

    const dialogEl = container.querySelector('[role="dialog"]')!;
    expect(dialogEl.getAttribute('data-dialog-state')).toBe('open');

    // Clica em OK: resolve imediatamente e inicia saída suave ('closing')
    const okBtn = Array.from(dialogEl.querySelectorAll('button')).find(b => b.textContent === 'OK')!;
    await act(async () => {
      okBtn.click();
    });
    expect(result1).toBe(true);
    expect(container.querySelector('[role="dialog"]')?.getAttribute('data-dialog-state')).toBe('closing');

    // Antes dos 150ms terminarem, abre um segundo diálogo -> interrompe o fechamento sem piscar!
    act(() => {
      vi.advanceTimersByTime(60);
      triggerDialog('Segundo aviso imediato');
    });
    const interruptedDialog = container.querySelector('[role="dialog"]')!;
    expect(interruptedDialog.getAttribute('data-dialog-state')).toBe('open');
    expect(interruptedDialog.textContent).toContain('Segundo aviso imediato');

    // Fecha o segundo diálogo até concluir os 150ms
    const okBtn2 = Array.from(interruptedDialog.querySelectorAll('button')).find(b => b.textContent === 'OK')!;
    act(() => {
      okBtn2.click();
    });
    expect(container.querySelector('[role="dialog"]')?.getAttribute('data-dialog-state')).toBe('closing');
    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it('3. Header e EmployeeScheduleCard aplicam Regra do Pico-Fim (Oficializar Escala e Bloquear Sessão) e Origem do Toque nos menus', () => {
    const baseHeaderProps = {
      currentView: 'grid',
      currentMY: { month: 11, year: 2026 },
      filter: 'all' as const,
      onViewChange: vi.fn(),
      onMonthChange: vi.fn(),
      onFilterChange: vi.fn(),
      onShareWhatsApp: vi.fn(),
      onShareApoioWhatsApp: vi.fn(),
      syncStatus: { state: 'synced' as const, history: [] },
      selectedDayIdx: 0,
      isReadOnly: false,
      isEditable: false,
      onToggleEdit: vi.fn(),
      allowRetroactive: false,
      onToggleRetroactive: vi.fn(),
      onPrint: vi.fn(),
      onCreateMonth: vi.fn(),
      onApplyFolgas: vi.fn(),
      onSortearDomingo: vi.fn(),
      showNotes: false,
      onToggleNotes: vi.fn(),
      canGoNext: true,
      sundayViolations: [],
      onLogout: vi.fn(),
      onSwitchRole: vi.fn(),
      onShowHelp: vi.fn(),
      onToggleValidation: vi.fn(),
      pendingRequestsCount: 0,
    };

    act(() => {
      root.render(<Header {...baseHeaderProps} isValidated={false} />);
    });

    // Abre menu Preparar Escala -> ancorado na origem top right
    const prepBtn = container.querySelector('[aria-label="Menu Preparar Escala"]') as HTMLElement;
    act(() => {
      prepBtn.click();
    });
    const popover = container.querySelector('.animate-popover-origin') as HTMLElement;
    expect(popover).toBeTruthy();
    expect(popover.style.getPropertyValue('--popover-origin')).toBe('top right');

    // Transição Rascunho -> Oficializada dispara celebração de Pico-Fim
    act(() => {
      root.render(<Header {...baseHeaderProps} isValidated={true} />);
    });
    const officialBtn = container.querySelector('[data-just-officialized="true"]');
    expect(officialBtn).toBeTruthy();
    expect(officialBtn?.textContent).toContain('Oficializada!');

    // EmployeeScheduleCard: clicar em Bloquear exibe confirmação "Sessão Protegida" antes de bloquear
    const onLockSession = vi.fn();
    const emp = createTestEmployee({ id: 'emp-lock', name: 'Carla Dias' });
    act(() => {
      root.render(
          <DialogProvider>
            <EmployeeScheduleCard
              employee={emp}
              currentMY={{ month: 11, year: 2026 }}
              customHolidays={[]}
              holidayCredits={[]}
              onClose={vi.fn()}
              isAdmin={false}
              onLockSession={onLockSession}
            />
          </DialogProvider>
      );
    });

    const lockBtn = container.querySelector('[title*="Bloquear sessão individual"]') as HTMLElement;
    expect(lockBtn).toBeTruthy();
    act(() => {
      lockBtn.click();
    });
    expect(lockBtn.getAttribute('data-session-locked')).toBe('true');
    expect(lockBtn.textContent).toContain('Sessão Protegida');
    expect(onLockSession).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(230);
    });
    expect(onLockSession).toHaveBeenCalledTimes(1);
  });
});
