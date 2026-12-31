// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { useLocalStorage, keyGenerationMap, SyncConflictEventDetail } from '../hooks/useLocalStorage';
import { apiStore } from '../src/gas-api';
import { globalSyncQueue } from '../src/infrastructure/sync/syncQueue';
import { STORAGE_KEYS } from '../src/infrastructure/storage/storageKeys';
import { flushCloudStorage, PersistencePayload } from '../src/infrastructure/storage/persistenceCoordinator';
import {
  clearAllCloudStamps,
  mergeEmployeesThreeWay,
  protectEmployeesAgainstAccidentalDrop,
  registerExplicitEmployeePurge,
} from '../src/services/syncVersionControl';
import {
  DEFAULT_JORNADA_SETTINGS,
  diagnoseEmployeeMonthVisibility,
  isEmployeeActiveOnDay,
  isEmployeeEligibleForMonth,
} from '../src/engine/config/schedule-constants';
import { PLACEHOLDER_EMPLOYEE } from '../constants';
import { APPS_SCRIPT_CODE } from '../src/constants/appsScriptCode';
import { TeamView } from '../components/TeamView';
import { DataManager } from '../components/DataManager';
import { ShiftGrid } from '../components/ShiftGrid';
import { DialogProvider } from '../contexts/DialogContext';
import { createTestEmployee } from './fixtures';
import { Employee } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Blindagem Zero Perda de Dados (5 Camadas)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    if (typeof globalThis.CSS === 'undefined') {
      (globalThis as unknown as { CSS: { escape: (s: string) => string } }).CSS = {
        escape: (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, '\\$&'),
      };
    }
    window.localStorage.clear();
    clearAllCloudStamps();
    keyGenerationMap.clear();
    globalSyncQueue.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('Camada 1A: Nunca envia PLACEHOLDER_EMPLOYEE sozinho para a Planilha Google (auto-sync e save manual)', async () => {
    vi.useFakeTimers();
    window.localStorage.setItem(STORAGE_KEYS.gasApiUrl, 'https://script.google.com/macros/s/fake/exec');
    vi.spyOn(apiStore, 'get').mockResolvedValue(null);
    const setSpy = vi.spyOn(apiStore, 'set').mockResolvedValue(undefined);

    let triggerSet!: (v: Employee[]) => void;
    function PlaceholderHarness() {
      const [, setEmps] = useLocalStorage<Employee[]>(STORAGE_KEYS.employees, [PLACEHOLDER_EMPLOYEE]);
      triggerSet = setEmps;
      return null;
    }

    act(() => root.render(<PlaceholderHarness />));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    act(() => {
      triggerSet([{ ...PLACEHOLDER_EMPLOYEE, workPeriod: '10h às 19h24' }]);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });

    const empCalls = setSpy.mock.calls.filter((c) => c[0] === STORAGE_KEYS.employees);
    expect(empCalls).toHaveLength(0);

    vi.useRealTimers();

    // Também no salvamento manual via flushCloudStorage
    const manualPayload: PersistencePayload = {
      employees: [PLACEHOLDER_EMPLOYEE],
      jornadaSettings: DEFAULT_JORNADA_SETTINGS,
      customHolidays: [],
      deletedNationalHolidays: [],
      monthNotes: {},
      trackingStartDate: '2026-01-01',
      officialSnapshots: {},
      protectedDaysMap: {},
      sectionAssignments: {},
      validatedMonths: {},
      auditLogs: [],
    };
    await flushCloudStorage(manualPayload);
    const empCallsAfterManual = setSpy.mock.calls.filter((c) => c[0] === STORAGE_KEYS.employees);
    expect(empCallsAfterManual).toHaveLength(0);
  });

  it('Camada 1B: Read-Before-Write Gate bloqueia sobrescrita quando o GET inicial falha e protege a equipe existente quando a rede volta', async () => {
    vi.useFakeTimers();
    const existingTeam: Employee[] = [
      createTestEmployee({ id: 'emp-a', name: 'Ana Veterana', matricula: '2001' }),
      createTestEmployee({ id: 'emp-b', name: 'Bruno Veterano', matricula: '2002' }),
    ];

    let networkOnline = false;
    vi.spyOn(apiStore, 'get').mockImplementation(async (key) => {
      if (!networkOnline) {
        throw new Error('Timeout temporário ao abrir app');
      }
      if (key === STORAGE_KEYS.employees) return existingTeam;
      return null;
    });
    const setSpy = vi.spyOn(apiStore, 'set').mockResolvedValue(undefined);

    let setEmps!: (val: Employee[]) => void;
    function UnverifiedDeviceApp() {
      const [, s] = useLocalStorage<Employee[]>(STORAGE_KEYS.employees, [PLACEHOLDER_EMPLOYEE]);
      setEmps = s;
      return null;
    }

    let conflictCaptured: SyncConflictEventDetail<Employee[]> | null = null;
    const onConflict = (e: Event) => {
      conflictCaptured = (e as CustomEvent<SyncConflictEventDetail<Employee[]>>).detail;
    };
    window.addEventListener('sync-conflict', onConflict);

    try {
      act(() => root.render(<UnverifiedDeviceApp />));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });

      // Usuário cadastra 1 colaborador enquanto a leitura inicial havia falhado
      const novo = createTestEmployee({ id: 'emp-novo', name: 'Carlos Novo', matricula: '2003' });
      act(() => {
        setEmps([novo]);
      });

      // Enquanto offline, o gate tenta ler primeiro, falha e NÃO chama apiStore.set!
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(setSpy).not.toHaveBeenCalled();

      // Rede volta no retry de 5s: o gate lê os 2 veteranos da planilha e abre conflito/merge em vez de atropelar!
      networkOnline = true;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5500);
      });

      expect(setSpy).not.toHaveBeenCalled();
      expect(conflictCaptured).not.toBeNull();

      // A união aditiva sem base preserva Ana + Bruno (da planilha) + Carlos Novo (local) = 3 colaboradores!
      const additiveMerge = mergeEmployeesThreeWay(
        conflictCaptured!.baseData,
        conflictCaptured!.localData,
        conflictCaptured!.cloudData
      );
      expect(additiveMerge.canAutoMergeCleanly).toBe(true);
      expect(additiveMerge.mergedEmployees.map((e) => e.name)).toEqual([
        'Ana Veterana',
        'Bruno Veterano',
        'Carlos Novo',
      ]);
    } finally {
      window.removeEventListener('sync-conflict', onConflict);
    }
  });

  it('Camada 2: Trava Anti-Drop reincorpora automaticamente colaboradores que sumiram sem Lixeira e respeita expurgo explícito', () => {
    const cloudTeam: Employee[] = [
      createTestEmployee({ id: 'e1', name: 'Maria', matricula: '101' }),
      createTestEmployee({ id: 'e2', name: 'João', matricula: '102' }),
      createTestEmployee({ id: 'e3', name: 'Paula', matricula: '103' }),
    ];

    // Payload local perdeu João e Paula acidentalmente (sem deletedAt e sem expurgo na Lixeira)
    const accidentalPartial = [cloudTeam[0]];
    const guard1 = protectEmployeesAgainstAccidentalDrop(accidentalPartial, cloudTeam);
    expect(guard1.hadAccidentalDrop).toBe(true);
    expect(guard1.rescuedEmployees.map((e) => e.name)).toEqual(['João', 'Paula']);
    expect(guard1.protectedEmployees).toHaveLength(3);

    // Se Paula foi movida para a Lixeira (Soft Delete: continua no array com deletedAt), NÃO há falso alarme
    const withSoftDeletedPaula: Employee[] = [
      cloudTeam[0],
      cloudTeam[1],
      { ...cloudTeam[2], deletedAt: '2026-12-30T15:00:00.000Z' },
    ];
    const guard2 = protectEmployeesAgainstAccidentalDrop(withSoftDeletedPaula, cloudTeam);
    expect(guard2.hadAccidentalDrop).toBe(false);
    expect(guard2.protectedEmployees).toHaveLength(3);

    // Se João foi explicitamente expurgado da Lixeira pelo gestor, a remoção definitiva é respeitada
    registerExplicitEmployeePurge('e2', '102');
    const afterExplicitPurge = [cloudTeam[0], cloudTeam[2]];
    const guard3 = protectEmployeesAgainstAccidentalDrop(afterExplicitPurge, cloudTeam);
    expect(guard3.hadAccidentalDrop).toBe(false);
    expect(guard3.protectedEmployees.map((e) => e.id)).toEqual(['e1', 'e3']);
  });

  it('Camada 3: Lixeira de Segurança (Soft Delete) oculta da escala ativa e permite restaurar em 1 clique', () => {
    const activeEmp = createTestEmployee({ id: 'ativo-1', name: 'Fernanda Ativa' });
    const trashedEmp: Employee = {
      ...createTestEmployee({ id: 'lixeira-1', name: 'Roberto Na Lixeira', matricula: '5544' }),
      deletedAt: '2026-12-30T12:00:00.000Z',
    };

    expect(isEmployeeEligibleForMonth(trashedEmp, 2026, 11)).toBe(false);
    expect(isEmployeeActiveOnDay(trashedEmp, '2026-12-15', '2026-12', 14)).toBe(false);

    const onRestore = vi.fn();
    const onPurge = vi.fn();

    act(() => {
      root.render(
        <DialogProvider>
          <TeamView
            employees={[activeEmp, trashedEmp]}
            onUpdateEmployee={vi.fn()}
            onDeleteEmployee={vi.fn()}
            onRestoreDeletedEmployee={onRestore}
            onPermanentDeleteEmployee={onPurge}
            onAddEmployee={vi.fn()}
          />
        </DialogProvider>
      );
    });

    expect(container.querySelector('[data-testid="trash-employees-section"]')).not.toBeNull();
    expect(container.textContent).toContain('Roberto Na Lixeira');
    expect(container.textContent).toContain('1 cadastro'); // Apenas Fernanda conta no total ativo

    const restoreBtn = container.querySelector('[data-testid="restore-trash-lixeira-1"]') as HTMLButtonElement;
    expect(restoreBtn).not.toBeNull();
    act(() => {
      restoreBtn.click();
    });
    expect(onRestore).toHaveBeenCalledWith('lixeira-1');
  });

  it('Camada 4: apiStore.get rejeita __gasError (nunca confunde falha do Google com planilha vazia), Código.gs v2.2 possui LockService/Vault e DataManager resgata sumidos', async () => {
    window.localStorage.setItem(STORAGE_KEYS.gasApiUrl, 'https://script.google.com/macros/s/fake/exec');

    // 1) apiStore.get converte __gasError em exceção real
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => ({ __gasError: true, error: 'Service Spreadsheets timed out' }),
    } as Response);

    await expect(apiStore.get(STORAGE_KEYS.employees)).rejects.toThrow('Service Spreadsheets timed out');

    // 2) Verificação estática das travas do Código.gs v3.0
    expect(APPS_SCRIPT_CODE).toContain('LockService.getScriptLock()');
    expect(APPS_SCRIPT_CODE).toContain('Vault_Snapshots');
    expect(APPS_SCRIPT_CODE).toContain('Colaboradores');
    expect(APPS_SCRIPT_CODE).toContain('Escalas_Mensais');
    expect(APPS_SCRIPT_CODE).toContain("action === 'upsert_employees'");
    expect(APPS_SCRIPT_CODE).toContain("action === 'history'");
    expect(APPS_SCRIPT_CODE).toContain('__gasError: true');

    // 3) Varredura e resgate de colaborador sumido no DataManager
    const currentTeam = [createTestEmployee({ id: 'e1', name: 'Erika Atual', matricula: '1001' })];
    const missingFromOldRow = createTestEmployee({
      id: 'sumido-99',
      name: ' Juliana Resgatada ',
      matricula: '9988',
      shifts: { '2026-12': ['T', 'F', 'T'] },
    });

    vi.spyOn(apiStore, 'getHistory').mockResolvedValue({
      success: true,
      versions: [
        {
          source: 'Database',
          updatedAt: '2026-12-28T14:00:00.000Z',
          hash: 'abc12345',
          employeeCount: 2,
          employees: [...currentTeam, missingFromOldRow],
        },
      ],
    });
    vi.spyOn(apiStore, 'get').mockResolvedValue([]);
    vi.spyOn(apiStore, 'set').mockResolvedValue(undefined);

    let updatedTeam = currentTeam;
    const setEmployees = (updater: Employee[] | ((prev: Employee[]) => Employee[])) => {
      updatedTeam = typeof updater === 'function' ? updater(updatedTeam) : updater;
    };

    act(() => {
      root.render(
        <DialogProvider>
          <DataManager
            syncStatus={{ state: 'synced', history: [] }}
            employees={currentTeam}
            setEmployees={setEmployees}
            validatedMonths={{}}
            setValidatedMonths={vi.fn()}
            onClose={vi.fn()}
            role="admin"
          />
        </DialogProvider>
      );
    });

    const scanBtn = container.querySelector('[data-testid="scan-missing-employees-btn"]') as HTMLButtonElement;
    expect(scanBtn).not.toBeNull();

    await act(async () => {
      scanBtn.click();
    });

    expect(container.textContent).toContain('Juliana Resgatada');
    const rescueButtons = Array.from(container.querySelectorAll('button')).filter(
      (b) => b.textContent?.trim() === 'Resgatar'
    );
    expect(rescueButtons).toHaveLength(1);

    act(() => {
      rescueButtons[0].click();
    });

    expect(updatedTeam).toHaveLength(2);
    expect(updatedTeam.some((e) => e.id === 'sumido-99')).toBe(true);
  });

  it('Camada 5: ShiftGrid explica quando colaboradores cadastrados não aparecem no mês (ocultos ou fim de contrato)', () => {
    const visibleEmp = createTestEmployee({ id: 'v1', name: 'Visível Dezembro' });
    const expiredSazonal = createTestEmployee({
      id: 'saz-1',
      name: 'Sazonal Novembro',
      contractType: 'Sazonal',
      firedAt: '2026-11-30',
    });
    const hiddenEmp: Employee = {
      ...createTestEmployee({ id: 'hid-1', name: 'Oculto Manual' }),
      hiddenMonths: { '2026-12': true },
    };

    const diagExpired = diagnoseEmployeeMonthVisibility(expiredSazonal, 2026, 11);
    expect(diagExpired.visible).toBe(false);
    expect(diagExpired.code).toBe('after_fired_date');
    expect(diagExpired.reasonLabel).toContain('30/11/2026');

    act(() => {
      root.render(
        <ShiftGrid
          employees={[visibleEmp, expiredSazonal, hiddenEmp]}
          currentMY={{ year: 2026, month: 11 }}
          selectedDayIdx={0}
          customHolidays={[]}
          filter="all"
          isEditable={false}
          onToggleEdit={vi.fn()}
          onFilterChange={vi.fn()}
          onToggleHideEmployee={vi.fn()}
          onUpdateEmployeeDailyHour={vi.fn()}
          onUpdateTacticalPosition={vi.fn()}
          resolvedPositions={{}}
          onOpenEmployeeCard={vi.fn()}
        />
      );
    });

    const filtersBtn = container.querySelector('button[aria-label^="Filtros da Grade"]') as HTMLElement;
    expect(filtersBtn).toBeTruthy();
    act(() => {
      filtersBtn.click();
    });

    const banner = container.querySelector('[data-testid="grid-non-visible-employees-banner"]');
    expect(banner).not.toBeNull();
    expect(banner?.textContent).toContain('2 colaboradores cadastrados não aparecem na grade deste mês');
    expect(banner?.textContent).toContain('1 oculto');
    expect(banner?.textContent).toContain('1 fora de vigência/desativado');
  });
});
