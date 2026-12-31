// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { Header } from '../components/Header';
import { ScheduleSkeleton } from '../components/ScheduleSkeleton';
import { SyncBlockingOverlay } from '../components/SyncBlockingOverlay';
import { useLocalStorage, CloudLoadState, keyGenerationMap } from '../hooks/useLocalStorage';
import { apiStore } from '../src/gas-api';
import { globalSyncQueue } from '../src/infrastructure/sync/syncQueue';
import { SyncStatus } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const baseHeaderProps = {
  currentView: 'grid',
  currentMY: { month: 11, year: 2026 },
  filter: 'all' as const,
  onViewChange: vi.fn(),
  onMonthChange: vi.fn(),
  onFilterChange: vi.fn(),
  onShareWhatsApp: vi.fn(),
  onShareApoioWhatsApp: vi.fn(),
  syncStatus: { state: 'synced' as const, operation: 'idle' as const, lastSync: '31/12/2026 09:42', history: [] },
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
  isValidated: true,
  onToggleValidation: vi.fn(),
  pendingRequestsCount: 0,
  inconsistencyCount: 0,
  onManualSave: vi.fn(),
  onOpenSaveHistory: vi.fn(),
};

describe('Estado de Carregamento Inicial da Nuvem (Velocidade Percebida)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.localStorage.clear();
    keyGenerationMap.clear();
    globalSyncQueue.clear();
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

  it('Header exibe "Carregando da nuvem" com aria-live, nunca "Salvando..." nem "Modo Rascunho", e bloqueia Salvar durante carga inicial', () => {
    act(() => {
      root.render(
        <Header
          {...baseHeaderProps}
          isValidated={false}
          isInitialCloudLoading={true}
          syncStatus={{ state: 'syncing', operation: 'loading', isSilent: true, history: [] }}
        />
      );
    });

    const statusPill = container.querySelector('[data-testid="header-save-status"]') as HTMLElement;
    expect(statusPill).toBeTruthy();
    expect(statusPill.getAttribute('aria-live')).toBe('polite');
    expect(statusPill.textContent).toContain('Carregando da nuvem');
    expect(statusPill.textContent).not.toContain('Salvando...');

    // Não rebaixa para Rascunho/Oficializar durante carga inicial; exibe skeleton no lugar
    expect(container.querySelector('[data-testid="header-official-skeleton"]')).toBeTruthy();
    expect(container.textContent).not.toContain('Modo Rascunho');

    // Botão Salvar fica desabilitado enquanto a nuvem não carrega
    const saveBtn = container.querySelector('button[aria-label*="Salvar escala"]') as HTMLButtonElement;
    expect(saveBtn).toBeTruthy();
    expect(saveBtn.disabled).toBe(true);
  });

  it('Header exibe "Atualizado às HH:MM" ao concluir, "Salvando..." apenas em gravação real e "Falha ao carregar — tentar de novo" com retry em erro', () => {
    // 1. Concluído
    act(() => {
      root.render(
        <Header
          {...baseHeaderProps}
          isInitialCloudLoading={false}
          isValidated={true}
          syncStatus={{ state: 'synced', operation: 'idle', lastSync: '31/12/2026 09:42', history: [] }}
        />
      );
    });
    const statusPill = container.querySelector('[data-testid="header-save-status"]') as HTMLElement;
    expect(statusPill.textContent).toContain('Atualizado às 09:42');
    expect(container.querySelector('[data-testid="header-official-skeleton"]')).toBeNull();
    expect(container.querySelector('button[aria-label="Status da Escala: Oficializada"]')).toBeTruthy();

    // 2. Salvando real originado pelo usuário
    act(() => {
      root.render(
        <Header
          {...baseHeaderProps}
          isInitialCloudLoading={false}
          isSaving={true}
          syncStatus={{ state: 'syncing', operation: 'saving', history: [] }}
        />
      );
    });
    expect(container.querySelector('[data-testid="header-save-status"]')?.textContent).toContain('Salvando...');

    // 3. Erro de carga com retry clicável
    const onRetry = vi.fn();
    act(() => {
      root.render(
        <Header
          {...baseHeaderProps}
          isInitialCloudLoading={false}
          initialCloudLoadError="Erro de rede"
          onRetryCloudLoad={onRetry}
          syncStatus={{ state: 'error', operation: 'loading', isSilent: true, history: [] }}
        />
      );
    });
    const errPill = container.querySelector('[data-testid="header-save-status"]') as HTMLButtonElement;
    expect(errPill.textContent).toContain('Falha ao carregar — tentar de novo');
    act(() => {
      errPill.click();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('ScheduleSkeleton exibe aria-busy, etapa detalhada, aviso >4s com retry e tela de erro sem grade falsa', () => {
    const onRetry = vi.fn();

    // 1. Carregando normal com etapa detalhada
    act(() => {
      root.render(<ScheduleSkeleton mode="table" stageText="Carregando escala de dezembro…" />);
    });
    const busyEl = container.querySelector('[aria-busy="true"]');
    expect(busyEl).toBeTruthy();
    expect(container.querySelector('[data-testid="cloud-load-progress"]')?.getAttribute('aria-live')).toBe('polite');
    expect(container.textContent).toContain('Carregando escala de dezembro…');
    expect(container.textContent).not.toContain('COLABORADOR');
    expect(container.querySelector('[data-testid="cloud-load-slow-retry-btn"]')).toBeNull();

    // 2. Demorando (>4s): oferece "Tentar de novo"
    act(() => {
      root.render(
        <ScheduleSkeleton
          mode="table"
          stageText="Carregando escala de dezembro…"
          isSlow={true}
          onRetry={onRetry}
        />
      );
    });
    const slowRetryBtn = container.querySelector('[data-testid="cloud-load-slow-retry-btn"]') as HTMLButtonElement;
    expect(slowRetryBtn).toBeTruthy();
    act(() => {
      slowRetryBtn.click();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);

    // 3. Erro de rede: mensagem clara + retry, sem linhas de grade falsa
    act(() => {
      root.render(
        <ScheduleSkeleton
          mode="table"
          errorMessage="Tempo limite excedido (25s)"
          onRetry={onRetry}
        />
      );
    });
    expect(container.querySelector('[data-testid="cloud-load-error"]')).toBeTruthy();
    expect(container.querySelectorAll('[data-testid="skeleton-table-row"]').length).toBe(0);
    const errRetryBtn = container.querySelector('[data-testid="cloud-load-retry-btn"]') as HTMLButtonElement;
    expect(errRetryBtn).toBeTruthy();
    act(() => {
      errRetryBtn.click();
    });
    expect(onRetry).toHaveBeenCalledTimes(2);
  });

  it('SyncBlockingOverlay não abre modal de "Atenção no Salvamento" quando ocorre erro de carregamento da nuvem', () => {
    const loadErrorStatus: SyncStatus = {
      state: 'error',
      operation: 'loading',
      isSilent: true,
      history: [{ timestamp: '31/12/2026 09:42', state: 'error', operation: 'loading', key: 'riHappyEmployeesData', message: 'Falha ao carregar da nuvem', isSilent: true }],
    };
    act(() => {
      root.render(<SyncBlockingOverlay syncStatus={loadErrorStatus} />);
    });
    expect(container.textContent).toBe('');
  });

  it('useLocalStorage expõe CloudLoadState (isLoading -> isLoaded / error) e emite operation="loading" durante busca inicial', async () => {
    let resolveGet!: (v: unknown) => void;
    let rejectGet!: (e: Error) => void;
    let callCount = 0;

    vi.spyOn(apiStore, 'get').mockImplementation(
      () =>
        new Promise((res, rej) => {
          callCount++;
          resolveGet = res;
          rejectGet = rej;
        })
    );

    const observedEvents: Array<{ state: string; operation?: string }> = [];
    const onSyncUpdate = (e: Event) => {
      const detail = (e as CustomEvent<SyncStatus>).detail;
      observedEvents.push({ state: detail.state, operation: detail.operation });
    };
    window.addEventListener('sync-update', onSyncUpdate);

    let latestState!: CloudLoadState;
    let triggerRetry!: () => Promise<void>;

    function Probe() {
      const [, , refresh, loadState] = useLocalStorage<string[]>('test_cloud_load_state', ['SEED']);
      latestState = loadState;
      triggerRetry = refresh;
      return null;
    }

    await act(async () => {
      root.render(<Probe />);
    });

    // Enquanto pendente: isLoading=true, isLoaded=false, operation='loading'
    expect(latestState.isLoading).toBe(true);
    expect(latestState.isLoaded).toBe(false);
    expect(latestState.error).toBeNull();
    expect(observedEvents.some((ev) => ev.state === 'syncing' && ev.operation === 'loading')).toBe(true);

    // Simula erro de rede na primeira carga
    await act(async () => {
      rejectGet(new Error('Falha de rede simulada'));
    });

    expect(latestState.isLoading).toBe(false);
    expect(latestState.isLoaded).toBe(false);
    expect(latestState.error).toContain('Falha de rede simulada');

    // Retry bem-sucedido
    let retryPromise!: Promise<void>;
    await act(async () => {
      retryPromise = triggerRetry();
    });
    expect(callCount).toBe(2);
    expect(latestState.isLoading).toBe(true);
    expect(latestState.error).toBeNull();

    await act(async () => {
      resolveGet(['REAL_DATA']);
      await retryPromise;
    });

    expect(latestState.isLoading).toBe(false);
    expect(latestState.isLoaded).toBe(true);
    expect(latestState.error).toBeNull();

    window.removeEventListener('sync-update', onSyncUpdate);
  });
});
