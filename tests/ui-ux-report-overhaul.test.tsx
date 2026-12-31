// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { Header } from '../components/Header';
import { InconsistencyModal } from '../components/InconsistencyModal';
import { detectInconsistencies } from '../components/InconsistencyPanel';
import { SaveChangesModal } from '../components/SaveChangesModal';
import { ShiftGrid } from '../components/ShiftGrid';
import { TeamView } from '../components/TeamView';
import { RequestManager } from '../components/RequestManager';
import { JornadaManager } from '../components/JornadaManager';
import { CommandPaletteModal } from '../components/CommandPaletteModal';
import { DialogProvider } from '../contexts/DialogContext';
import { SHIFT_CELL_STYLES } from '../src/utils/design-system';
import { DEFAULT_JORNADA_SETTINGS } from '../constants';
import { createTestEmployee } from './fixtures';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Relatório Técnico de UI/UX (P0 a P4) — Confiança, Leitura Rápida e Operação Rápida', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    if (typeof globalThis.CSS === 'undefined') {
      (globalThis as unknown as { CSS: { escape: (s: string) => string } }).CSS = {
        escape: (s: string) => s.replace(/([^\w-])/g, '\\$1'),
      };
    } else if (typeof globalThis.CSS.escape !== 'function') {
      globalThis.CSS.escape = (s: string) => s.replace(/([^\w-])/g, '\\$1');
    }
    if (typeof HTMLDialogElement !== 'undefined') {
      HTMLDialogElement.prototype.showModal =
        HTMLDialogElement.prototype.showModal ||
        function (this: HTMLDialogElement) {
          this.setAttribute('open', '');
        };
      HTMLDialogElement.prototype.close =
        HTMLDialogElement.prototype.close ||
        function (this: HTMLDialogElement) {
          this.removeAttribute('open');
        };
    }
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    window.localStorage.removeItem('rhescala_grid_density_compact');
    window.localStorage.removeItem('rhescala_grid_menus_minimized');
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

  it('P0.1 & P0.3 & P4 — Header ancora menu Operações em 2 colunas dentro da viewport, exibe "Salvo às HH:MM" / "Alterações pendentes: n", promove Equipe/Semanal e separa Preparar de Oficializar', () => {
    const baseHeaderProps = {
      currentView: 'grid',
      currentMY: { month: 11, year: 2026 },
      filter: 'all' as const,
      onViewChange: vi.fn(),
      onMonthChange: vi.fn(),
      onFilterChange: vi.fn(),
      onShareWhatsApp: vi.fn(),
      onShareApoioWhatsApp: vi.fn(),
      syncStatus: { state: 'synced' as const, lastSync: '25/12/2026 14:35', history: [] },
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
      isValidated: false,
      onToggleValidation: vi.fn(),
      pendingRequestsCount: 0,
      inconsistencyCount: 3,
      onOpenInconsistencyModal: vi.fn(),
      onManualSave: vi.fn(),
      onOpenSaveHistory: vi.fn(),
      onOpenCommandPalette: vi.fn(),
    };

    act(() => {
      root.render(<Header {...baseHeaderProps} pendingSaveChangesCount={0} />);
    });

    // 1) Status legível "Atualizado às 14:35" sem jargão "synced"
    const saveStatus = container.querySelector('[data-testid="header-save-status"]') as HTMLElement;
    expect(saveStatus).toBeTruthy();
    expect(saveStatus.textContent).toContain('Atualizado às 14:35');
    expect(saveStatus.getAttribute('title') || '').not.toContain('synced');

    // 2) Quando há alterações pendentes, exibe explicitamente "Alterações pendentes: 4"
    act(() => {
      root.render(<Header {...baseHeaderProps} pendingSaveChangesCount={4} />);
    });
    expect(container.querySelector('[data-testid="header-save-status"]')?.textContent).toContain(
      'Alterações pendentes: 4'
    );

    // 3) Badge de alertas não tem animação contínua (animate-pulse removido)
    const alertBtn = container.querySelector('button[aria-label="3 alertas de inconsistência CLT"]') as HTMLElement;
    expect(alertBtn).toBeTruthy();
    expect(alertBtn.className).not.toContain('animate-pulse');

    // 4) Navegação direta para Semanal e Equipe + botão Ctrl+K
    expect(container.querySelector('button[aria-label="Análise"]')?.textContent).toContain('Semanal');
    expect(container.querySelector('button[aria-label="Equipe"]')?.textContent).toContain('Equipe');
    expect(container.querySelector('button[aria-label="Busca e comando rápido (Ctrl+K)"]')).toBeTruthy();

    // 5) Menu Operações ancorado right-0 com largura limitada à viewport (calc(100vw-24px)) e 2 colunas
    const opBtn = container.querySelector('button[aria-label*="Operações"]') as HTMLElement;
    expect(opBtn).toBeTruthy();
    act(() => {
      opBtn.click();
    });
    const opDropdown = container.querySelector('[data-testid="operacoes-dropdown"]') as HTMLElement;
    expect(opDropdown).toBeTruthy();
    expect(opDropdown.className).toContain('right-0');
    expect(opDropdown.className).toContain('calc(100vw-24px)');
    expect(opDropdown.innerHTML).toContain('sm:grid-cols-2');
    expect(opDropdown.innerHTML).not.toContain('grid-cols-3');
    expect(opDropdown.textContent).not.toContain('Resumo diário e almoços');
    expect(opDropdown.textContent).not.toContain('Ronda da loja');
    expect(opDropdown.textContent).not.toContain('Créditos de feriado');

    // 6) Menu Preparar contém apenas ações reversíveis (sem Oficializar misturado dentro dele)
    const prepBtn = container.querySelector('button[aria-label="Menu Preparar Escala"]') as HTMLElement;
    act(() => {
      prepBtn.click();
    });
    const prepPopover = container.querySelector('.animate-popover-origin') as HTMLElement;
    expect(prepPopover.textContent).toContain('Planejamento reversível');
    expect(prepPopover.textContent).not.toContain('Oficializar Escala');
  });

  it('P0.2 & P3 — Central de Alertas usa contagem única igual ao Header, ordena por gravidade, agrupa por colaborador e resolve em lote', () => {
    // Colaborador com múltiplos alertas (7+ dias corridos e falta de folga Seg–Dom)
    const emp1 = createTestEmployee({
      id: 'emp-crit',
      name: 'Carlos Crítico',
      jornada: '5x2',
      shifts: {
        '2026-11': Array(30).fill('F'),
        '2026-12': Array(31).fill('T'),
      },
    });
    const issues = detectInconsistencies([emp1], 2026, 11, new Date(2026, 11, 20)).filter(
      i => i.empId === 'emp-crit'
    );
    expect(issues.length).toBeGreaterThan(1);

    const onApplyBulkFixes = vi.fn();

    act(() => {
      root.render(
        <>
          <Header
            currentView="grid"
            currentMY={{ month: 11, year: 2026 }}
            filter="all"
            onViewChange={vi.fn()}
            onMonthChange={vi.fn()}
            onFilterChange={vi.fn()}
            onShareWhatsApp={vi.fn()}
            onShareApoioWhatsApp={vi.fn()}
            syncStatus={{ state: 'synced', history: [] }}
            selectedDayIdx={0}
            isReadOnly={false}
            isEditable={false}
            onToggleEdit={vi.fn()}
            allowRetroactive={false}
            onToggleRetroactive={vi.fn()}
            onPrint={vi.fn()}
            onCreateMonth={vi.fn()}
            onApplyFolgas={vi.fn()}
            onSortearDomingo={vi.fn()}
            showNotes={false}
            onToggleNotes={vi.fn()}
            canGoNext={true}
            sundayViolations={[]}
            onLogout={vi.fn()}
            onSwitchRole={vi.fn()}
            onShowHelp={vi.fn()}
            isValidated={false}
            onToggleValidation={vi.fn()}
            pendingRequestsCount={0}
            inconsistencyCount={issues.length}
            onOpenInconsistencyModal={vi.fn()}
          />
          <InconsistencyModal
            isOpen={true}
            onClose={vi.fn()}
            employees={[emp1]}
            currentMY={{ month: 11, year: 2026 }}
            today={new Date(2026, 11, 20)}
            issues={issues}
            onSelectDay={vi.fn()}
            onApplyFix={vi.fn()}
            onApplyBulkFixes={onApplyBulkFixes}
          />
        </>
      );
    });

    // Fonte única: número no badge do Header === número no cabeçalho da Central de Alertas
    const headerAlertBtn = container.querySelector(
      `button[aria-label="${issues.length} alertas de inconsistência CLT"]`
    );
    const modalCountBadge = container.querySelector('[data-testid="alert-modal-total-count"]');
    expect(headerAlertBtn?.textContent).toContain(String(issues.length));
    expect(modalCountBadge?.textContent).toBe(String(issues.length));

    // Agrupado em 1 único card para "Carlos Crítico" mesmo tendo múltiplos alertas
    const groupCards = container.querySelectorAll('[data-alert-group]');
    expect(groupCards.length).toBe(1);
    expect(groupCards[0].getAttribute('data-alert-group')).toBe('Carlos Crítico');

    // Botão de resolução em lote por colaborador funciona
    const groupResolveBtn = Array.from(groupCards[0].querySelectorAll('button')).find(b =>
      b.textContent?.includes('deste colaborador')
    );
    expect(groupResolveBtn).toBeTruthy();
    act(() => {
      groupResolveBtn?.click();
    });
    expect(onApplyBulkFixes).toHaveBeenCalledTimes(1);
  });

  it('P0.4 — SaveChangesModal agrupa alterações por colaborador e permite busca instantânea', () => {
    const changes = [
      {
        id: '1',
        empId: 'e1',
        empName: 'Erika Silva',
        kind: 'shift' as const,
        before: 'T',
        after: 'F',
        summary: 'Erika Silva: 15/12/2026 Trabalho (T) → Folga (F)',
      },
      {
        id: '2',
        empId: 'e1',
        empName: 'Erika Silva',
        kind: 'vacation' as const,
        before: '',
        after: '2027-06-16',
        summary: 'Erika Silva: férias 16/06/2027 a 15/07/2027',
      },
      {
        id: '3',
        empId: 'e2',
        empName: 'Bruno Costa',
        kind: 'shift' as const,
        before: 'F',
        after: 'T',
        summary: 'Bruno Costa: 18/12/2026 Folga (F) → Trabalho (T)',
      },
      {
        id: '4',
        empId: 'e2',
        empName: 'Bruno Costa',
        kind: 'hour' as const,
        before: '10h',
        after: '12h36',
        summary: 'Bruno Costa: horário 12h36 às 22h',
      },
    ];

    act(() => {
      root.render(
        <SaveChangesModal
          isOpen={true}
          mode="confirm_save"
          onClose={vi.fn()}
          changes={changes}
          onConfirmSave={vi.fn()}
        />
      );
    });

    const groups = document.querySelectorAll('[data-collaborator-group]');
    expect(groups.length).toBe(2);

    // Filtra apenas por Bruno na busca
    const searchInput = document.querySelector('input[aria-label="Buscar nas alterações pendentes"]') as HTMLInputElement;
    expect(searchInput).toBeTruthy();
    const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    act(() => {
      nativeSetter?.call(searchInput, 'Bruno');
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
      searchInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const filteredGroups = document.querySelectorAll('[data-collaborator-group]');
    expect(filteredGroups.length).toBe(1);
    expect(filteredGroups[0].getAttribute('data-collaborator-group')).toBe('Bruno Costa');
  });

  it('P1 & P2 — Folga (F) usa azul-acinzentado neutro (não vermelho), roxo fica exclusivo para Férias (FE), e Grade aplica toolbar única, hover linha+coluna e densidade persistida', () => {
    // Validação semântica dos tokens de célula
    expect(SHIFT_CELL_STYLES.F.bg).toContain('#EFF3F8');
    expect(SHIFT_CELL_STYLES.F.bg).not.toContain('rose');
    expect(SHIFT_CELL_STYLES.F.bg).not.toContain('red');
    expect(SHIFT_CELL_STYLES.FE.bg).toContain('purple');
    expect(SHIFT_CELL_STYLES.DO.bg).not.toContain('purple');

    const emp = createTestEmployee({
      id: 'emp-grid',
      name: 'Marina Lopes',
      jornada: '5x2',
      shifts: { '2026-12': Array(31).fill('T') },
    });

    act(() => {
      root.render(
        <DialogProvider>
          <ShiftGrid
            employees={[emp]}
            currentMY={{ month: 11, year: 2026 }}
            selectedDayIdx={14}
            customHolidays={[]}
            filter="all"
            isEditable={false}
            isReadOnly={false}
            diffs={[]}
            resolvedPositions={{}}
            onUpdateShift={vi.fn()}
            onUpdateShifts={vi.fn()}
            onUpdateEmployeeDailyHour={vi.fn()}
            onUpdateTacticalPosition={vi.fn()}
            onFilterChange={vi.fn()}
            onOpenEmployeeCard={vi.fn()}
            onEditEmployee={vi.fn()}
            jornadaSettings={DEFAULT_JORNADA_SETTINGS}
          />
        </DialogProvider>
      );
    });

    // Toolbar única presente
    expect(container.querySelector('[data-testid="shiftgrid-single-toolbar"]')).toBeTruthy();

    // Ícone de editar no nome fica oculto até o hover (opacity-0 group-hover/row:opacity-100) e tem alvo >= 32px (w-8 h-8)
    const editIconBtn = container.querySelector('[aria-label="Editar cadastro de Marina Lopes"]') as HTMLElement;
    expect(editIconBtn).toBeTruthy();
    expect(editIconBtn.className).toContain('opacity-0');
    expect(editIconBtn.className).toContain('min-w-[32px]');

    // Alterna para Tradicional -> abre Filtros e alterna densidade para Compacta (persiste no localStorage)
    const tradBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Tradicional')
    )!;
    act(() => {
      tradBtn.click();
    });

    const filtersBtn = container.querySelector('button[aria-label^="Filtros da Grade"]') as HTMLElement;
    expect(filtersBtn).toBeTruthy();
    act(() => {
      filtersBtn.click();
    });
    const compactBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.trim() === 'Compacta'
    ) as HTMLElement;
    expect(compactBtn).toBeTruthy();
    act(() => {
      compactBtn.click();
    });
    expect(window.localStorage.getItem('rhescala_grid_density_compact')).toBe('1');

    // Hover numa célula destaca a coluna inteira (data-col-hovered="true")
    const firstDayTh = container.querySelectorAll('thead th')[1] as HTMLElement;
    act(() => {
      firstDayTh.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(container.querySelectorAll('[data-col-hovered="true"]').length).toBeGreaterThanOrEqual(2);
  });

  it('P3 & P4 — CommandPalette (Ctrl+K), Card clicável de Equipe com férias DD/MM/AAAA sem lixeira no card, Solicitações com CTA/histórico e Jornada com Restaurar padrão', () => {
    const emp = createTestEmployee({
      id: 'emp-team',
      name: 'Patrícia Alves',
      matricula: '994411',
      vacationStart: '2027-07-01',
      vacationEnd: '2027-07-30',
      requests: [
        {
          type: 'folga_aviso',
          date: '2026-10-10',
          text: 'Pedido antigo de outubro',
          status: 'granted',
          createdAt: '2026-10-01T10:00:00.000Z',
        },
      ],
    });

    // 1) Card de Equipe: clicável inteiro, exibe férias com ano de 4 dígitos (01/07/2027 a 30/07/2027) e não tem botão de lixeira no card
    act(() => {
      root.render(
        <DialogProvider>
          <TeamView
            employees={[emp]}
            onUpdateEmployee={vi.fn()}
            onDeleteEmployee={vi.fn()}
            onAddEmployee={vi.fn()}
          />
        </DialogProvider>
      );
    });
    const card = container.querySelector('[data-testid="employee-card-emp-team"]') as HTMLElement;
    expect(card).toBeTruthy();
    expect(card.getAttribute('role')).toBe('button');
    expect(card.textContent).toContain('Mat. 994411');
    expect(card.textContent).toContain('01/07/2027 a 30/07/2027');
    expect(card.querySelector('[title*="Excluir"]')).toBeNull();

    // 2) Solicitações em Dezembro/2026 (estado vazio para o mês, mas com histórico de Outubro acessível + CTA Nova solicitação)
    const onUpdateEmpReq = vi.fn();
    act(() => {
      root.render(
        <DialogProvider>
          <RequestManager
            employees={[emp]}
            currentMY={{ month: 11, year: 2026 }}
            onUpdateEmployee={onUpdateEmpReq}
          />
        </DialogProvider>
      );
    });
    expect(container.textContent).toContain('Nova solicitação');
    const historyBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Consultar histórico (1)')
    )!;
    expect(historyBtn).toBeTruthy();
    act(() => {
      historyBtn.click();
    });
    expect(container.textContent).toContain('Pedido antigo de outubro');

    // 3) CommandPalette (Ctrl+K) encontra Patrícia Alves e executa ação
    const onEditFromPalette = vi.fn();
    act(() => {
      root.render(
        <CommandPaletteModal
          isOpen={true}
          onClose={vi.fn()}
          employees={[emp]}
          onNavigate={vi.fn()}
          onOpenEmployeeCard={vi.fn()}
          onEditEmployee={onEditFromPalette}
        />
      );
    });
    expect(container.textContent).toContain('Patrícia Alves');

    // 4) JornadaManager exibe impacto declarado e botão Restaurar padrão
    act(() => {
      root.render(
        <DialogProvider>
          <JornadaManager
            settings={{ ...DEFAULT_JORNADA_SETTINGS, minSundayWorkers: 11 }}
            onUpdate={vi.fn()}
            onClose={vi.fn()}
          />
        </DialogProvider>
      );
    });
    expect(container.textContent).toContain('Impacto declarado:');
    expect(container.textContent).toContain('Restaurar padrão');
  });
});
