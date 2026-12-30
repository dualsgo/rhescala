// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { useLocalStorage, keyGenerationMap, setCloudEmployeesGuardEnabled, SyncConflictEventDetail } from '../hooks/useLocalStorage';
import { apiStore } from '../src/gas-api';
import { globalSyncQueue } from '../src/infrastructure/sync/syncQueue';
import { STORAGE_KEYS } from '../src/infrastructure/storage/storageKeys';
import {
  flushCloudStorage,
  PersistencePayload,
} from '../src/infrastructure/storage/persistenceCoordinator';
import { DEFAULT_JORNADA_SETTINGS } from '../src/engine/config/schedule-constants';
import {
  computeEmployeeSaveDiffs,
  summarizeSaveDiffs,
} from '../src/services/saveChangeTracker';
import {
  clearAllCloudStamps,
  loadLocalRollingBackups,
  mergeEmployeesThreeWay,
} from '../src/services/syncVersionControl';
import { SaveChangesModal } from '../components/SaveChangesModal';
import { APPS_SCRIPT_CODE } from '../src/constants/appsScriptCode';
import { createTestEmployee } from './fixtures';
import { Employee } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Proteção Completa de Sincronização (Pilares 1 a 5: Versão, Diff, Backup, Merge por Pessoa e Envio Seletivo)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    if (typeof globalThis.CSS === 'undefined') {
      (globalThis as unknown as { CSS: { escape: (s: string) => string } }).CSS = {
        escape: (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, '\\$&'),
      };
    }
    if (typeof HTMLDialogElement !== 'undefined') {
      if (!HTMLDialogElement.prototype.showModal) {
        HTMLDialogElement.prototype.showModal = function showModal() {
          this.setAttribute('open', '');
        };
      }
      if (!HTMLDialogElement.prototype.close) {
        HTMLDialogElement.prototype.close = function close() {
          this.removeAttribute('open');
        };
      }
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

  it('1. Checagem de versão pré-save bloqueia sobrescrita silenciosa quando a planilha mudou após carregar e permite resolver com backup', async () => {
    vi.useFakeTimers();
    const erikaBase = createTestEmployee({ id: 'erika', name: 'Erika', matricula: '1001' });
    const marcosBase = createTestEmployee({ id: 'marcos', name: 'Marcos', matricula: '1002' });

    let remoteState: Employee[] = [erikaBase, marcosBase];
    vi.spyOn(apiStore, 'get').mockImplementation(async (key) => {
      if (key === STORAGE_KEYS.employees) return remoteState;
      return null;
    });
    const setSpy = vi.spyOn(apiStore, 'set').mockImplementation(async (key, val) => {
      if (key === STORAGE_KEYS.employees) remoteState = val;
    });

    let current!: Employee[];
    let setVal!: (v: Employee[]) => void;
    function Harness() {
      const [v, s] = useLocalStorage<Employee[]>(STORAGE_KEYS.employees, []);
      current = v;
      setVal = s;
      return null;
    }

    let capturedConflict: SyncConflictEventDetail<Employee[]> | null = null;
    const onConflict = (e: Event) => {
      capturedConflict = (e as CustomEvent<SyncConflictEventDetail<Employee[]>>).detail;
    };
    window.addEventListener('sync-conflict', onConflict);

    try {
      act(() => root.render(<Harness />));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20);
      });
      expect(current).toHaveLength(2);

      // Outro aparelho altera férias da Erika na planilha remota
      remoteState = [
        { ...erikaBase, vacationStart: '2027-07-19', vacationEnd: '2027-08-17' },
        marcosBase,
      ];

      // Este computador altera escala de Janeiro do Marcos e tenta auto-salvar (2.5s)
      act(() => {
        setVal([
          erikaBase,
          { ...marcosBase, shifts: { '2027-01': ['F', 'T', 'T'] } },
        ]);
      });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(2600);
      });

      // Sobrescrita foi bloqueada ANTES de apiStore.set(employees)!
      const employeeWrites = setSpy.mock.calls.filter(c => c[0] === STORAGE_KEYS.employees);
      expect(employeeWrites).toHaveLength(0);
      expect(capturedConflict).not.toBeNull();
      expect(capturedConflict!.source).toBe('pre_save');

      // Mesclagem 3-vias limpa (Erika na nuvem + Marcos local) + gravação de backup reversível
      const merge = mergeEmployeesThreeWay(
        capturedConflict!.baseData,
        capturedConflict!.localData,
        capturedConflict!.cloudData
      );
      expect(merge.canAutoMergeCleanly).toBe(true);

      await act(async () => {
        capturedConflict!.resolve({ action: 'use_merged', mergedData: merge.mergedEmployees });
        await vi.advanceTimersByTimeAsync(50);
      });

      expect(current[0].vacationStart).toBe('2027-07-19');
      expect(current[1].shifts['2027-01']).toEqual(['F', 'T', 'T']);
      expect(loadLocalRollingBackups().length).toBeGreaterThanOrEqual(1);
    } finally {
      window.removeEventListener('sync-conflict', onConflict);
    }
  });

  it('2. Diff detalhado exibe férias, atestados, cadastro e resumo mensal de células no modal de conflito', () => {
    const base = [
      createTestEmployee({
        id: 'erika',
        name: 'Erika',
        vacationStart: '2027-06-16',
        vacationEnd: '2027-07-15',
        shifts: { '2027-01': ['T', 'T', 'T', 'T'] },
      }),
    ];
    const cloud = [
      createTestEmployee({
        id: 'erika',
        name: 'Erika',
        vacationStart: '2027-07-19',
        vacationEnd: '2027-08-17',
        shifts: { '2027-01': ['F', 'F', 'F', 'T'] },
      }),
    ];

    const diffs = computeEmployeeSaveDiffs(base, cloud);
    const pills = summarizeSaveDiffs(diffs);

    expect(diffs.some(d => d.kind === 'vacation' && d.summary.includes('Erika: férias 16/06/2027'))).toBe(true);
    expect(pills).toContain('3 célula(s) da grade de Janeiro/2027');
    expect(pills).toContain('1 alteração(ões) de férias');

    act(() => {
      root.render(
        <SaveChangesModal
          isOpen={true}
          mode="sync_conflict"
          onClose={() => {}}
          changes={diffs}
          conflictContext={{
            keyLabel: 'Colaboradores e Escala',
            source: 'pre_save',
            localHash: '1122334455667788',
            cloudHash: 'aabbccddeeff0011',
            cloudChanges: diffs,
            localChanges: [],
            mergeResult: {
              canAutoMergeCleanly: true,
              mergedEmployees: cloud,
              localOnlyNames: [],
              cloudOnlyNames: ['Erika'],
              overlappingConflicts: [],
            },
          }}
          onAcceptCloud={() => {}}
          onOverwriteCloudWithLocal={() => {}}
          onMergeConflict={() => {}}
        />
      );
    });

    const text = document.body.textContent || '';
    expect(text).toContain('Erika: férias 16/06/2027');
    expect(text).toContain('3 célula(s) da grade de Janeiro/2027');
    expect(text).toContain('Mesclar Tudo Automaticamente');
    expect(text).toContain('Local #112233');
    expect(text).toContain('Nuvem #aabbcc');
  });

  it('3. mergeEmployeesThreeWay detecta conflito real apenas quando o mesmo campo/dia da mesma pessoa muda nos dois lados', () => {
    const base = [
      createTestEmployee({ id: 'e1', name: 'Erika', shifts: { '2027-01': ['T', 'T'] } }),
    ];
    // Mesmo colaborador, mas dias diferentes (dia 01 local vs dia 02 nuvem) -> mescla sem conflito!
    const localDifferentDay = [
      createTestEmployee({ id: 'e1', name: 'Erika', shifts: { '2027-01': ['F', 'T'] } }),
    ];
    const cloudDifferentDay = [
      createTestEmployee({ id: 'e1', name: 'Erika', shifts: { '2027-01': ['T', 'F'] } }),
    ];
    const cleanMerge = mergeEmployeesThreeWay(base, localDifferentDay, cloudDifferentDay);
    expect(cleanMerge.canAutoMergeCleanly).toBe(true);
    expect(cleanMerge.mergedEmployees[0].shifts['2027-01']).toEqual(['F', 'F']);

    // Mesmo colaborador E mesmo dia com valores opostos ('F' vs 'AT') -> reporta conflito explícito!
    const cloudSameDay = [
      createTestEmployee({ id: 'e1', name: 'Erika', shifts: { '2027-01': ['AT', 'T'] } }),
    ];
    const overlap = mergeEmployeesThreeWay(base, localDifferentDay, cloudSameDay);
    expect(overlap.canAutoMergeCleanly).toBe(false);
    expect(overlap.overlappingConflicts[0].empName).toBe('Erika');
  });

  it('4. Envio seletivo (Pilar 5) + Apps Script retém últimas 10 versões: após 1º save, reenvia apenas o conjunto que mudou', async () => {
    window.localStorage.setItem(STORAGE_KEYS.gasApiUrl, 'https://script.google.com/macros/s/test/exec');
    const payload: PersistencePayload = {
      employees: [createTestEmployee({ id: 'emp-1', name: 'Maria' })],
      jornadaSettings: DEFAULT_JORNADA_SETTINGS,
      customHolidays: [],
      deletedNationalHolidays: [],
      monthNotes: { '2027-01': 'Nota inicial' },
      trackingStartDate: '2026-01-01',
      officialSnapshots: {},
      protectedDaysMap: {},
      sectionAssignments: {},
      validatedMonths: {},
      auditLogs: [],
    };

    vi.spyOn(apiStore, 'get').mockImplementation(async (key) => {
      if (key === STORAGE_KEYS.employees) return payload.employees;
      if (key === STORAGE_KEYS.monthNotes) return payload.monthNotes;
      return null;
    });
    const setSpy = vi.spyOn(apiStore, 'set').mockResolvedValue(undefined);

    // 1º save estabelece carimbos das 10 chaves principais (+ backup auxiliar opcional)
    const first = await flushCloudStorage(payload);
    expect(first.succeeded).toBe(10);

    setSpy.mockClear();

    // 2º save alterando SOMENTE monthNotes -> apenas 1 chave principal é enviada (9 puladas!)
    const updatedPayload: PersistencePayload = {
      ...payload,
      monthNotes: { '2027-01': 'Nota atualizada' },
    };
    const second = await flushCloudStorage(updatedPayload);
    expect(second.total).toBe(1);
    expect(second.succeeded).toBe(1);
    expect(second.unchangedSkipped).toBe(9);
    expect(setSpy).toHaveBeenCalledTimes(1);
    expect(setSpy).toHaveBeenCalledWith(STORAGE_KEYS.monthNotes, updatedPayload.monthNotes);

    // Verifica que o código Apps Script inclui carimbo hash e retenção de 10 versões no Vacuum
    expect(APPS_SCRIPT_CODE).toContain('Carimbo Hash');
    expect(APPS_SCRIPT_CODE).toContain('keepLimit');
  });

  it('5. Abrir em outro dispositivo com cache offline antigo carrega automaticamente a versão da planilha por padrão (sem modal offline vs planilha e sem sobrescrever nuvem)', async () => {
    vi.useFakeTimers();
    setCloudEmployeesGuardEnabled(true);

    // Simula cache offline antigo salvo no navegador deste segundo dispositivo
    const staleDeviceCache: Employee[] = [
      createTestEmployee({
        id: 'erika',
        name: 'Erika',
        shifts: { '2027-01': ['T', 'T', 'T'] },
      }),
    ];
    window.localStorage.setItem(STORAGE_KEYS.employees, JSON.stringify(staleDeviceCache));

    // Versão atualizada na Planilha Google (salva a partir de outro computador/celular)
    const sheetLatestVersion: Employee[] = [
      createTestEmployee({
        id: 'erika',
        name: 'Erika',
        vacationStart: '2027-07-01',
        vacationEnd: '2027-07-30',
        shifts: { '2027-01': ['F', 'F', 'T'] },
      }),
      createTestEmployee({
        id: 'novo',
        name: 'Lucas Novo',
        shifts: { '2027-01': ['T', 'T', 'F'] },
      }),
    ];

    vi.spyOn(apiStore, 'get').mockImplementation(async (key) => {
      if (key === STORAGE_KEYS.employees) return sheetLatestVersion;
      return null;
    });
    const setSpy = vi.spyOn(apiStore, 'set').mockResolvedValue(undefined);

    let guardFired = false;
    let conflictFired = false;
    let cloudLoadedSnapshot: Employee[] | null = null;
    const onGuard = () => {
      guardFired = true;
    };
    const onConflict = () => {
      conflictFired = true;
    };
    const onCloudLoaded = (e: Event) => {
      cloudLoadedSnapshot = (e as CustomEvent<{ employees: Employee[] }>).detail.employees;
    };

    window.addEventListener('sync-employees-guard', onGuard);
    window.addEventListener('sync-conflict', onConflict);
    window.addEventListener('sync-employees-cloud-loaded', onCloudLoaded);

    let current!: Employee[];
    function SecondDeviceApp() {
      const [emps, setEmps] = useLocalStorage<Employee[]>(STORAGE_KEYS.employees, []);
      current = emps;
      // Mesmo se uma migração de startup tocar o cache local antes da resposta da rede, a planilha prevalece na carga inicial
      React.useEffect(() => {
        if (emps.length === 1 && !emps[0].matricula) {
          setEmps(prev => prev.map(e => ({ ...e, matricula: '999' })));
        }
      }, []);
      return null;
    }

    try {
      act(() => root.render(<SecondDeviceApp />));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });

      // 1) Nenhum modal "offline vs planilha" ou conflito foi disparado
      expect(guardFired).toBe(false);
      expect(conflictFired).toBe(false);

      // 2) A versão oficial da planilha foi carregada automaticamente por padrão
      expect(current).toHaveLength(2);
      expect(current[0].shifts['2027-01']).toEqual(['F', 'F', 'T']);
      expect(current[0].vacationStart).toBe('2027-07-01');
      expect(current[1].name).toBe('Lucas Novo');

      // 3) Baseline local notificado para zerar falsas "alterações pendentes"
      expect(cloudLoadedSnapshot).toEqual(sheetLatestVersion);

      // 4) Nenhuma gravação sobrescreveu a planilha (nem mesmo após o debounce de 2.5s!)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4000);
      });
      const employeeWrites = setSpy.mock.calls.filter(c => c[0] === STORAGE_KEYS.employees);
      expect(employeeWrites).toHaveLength(0);

      // 5) Cache local anterior ficou salvo silenciosamente apenas nos backups locais deste navegador
      expect(loadLocalRollingBackups().length).toBeGreaterThanOrEqual(1);
    } finally {
      setCloudEmployeesGuardEnabled(false);
      window.removeEventListener('sync-employees-guard', onGuard);
      window.removeEventListener('sync-conflict', onConflict);
      window.removeEventListener('sync-employees-cloud-loaded', onCloudLoaded);
    }
  });
});
