// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import {
  assembleEmployeesFromRelational,
  computeRelationalEmployeeDelta,
  decomposeEmployeesToRelational,
  generateStableEmployeeId,
  resetRelationalBaseline,
} from '../src/services/relationalEmployeeSync';
import { apiStore } from '../src/gas-api';
import { STORAGE_KEYS } from '../src/infrastructure/storage/storageKeys';
import { APPS_SCRIPT_CODE } from '../src/constants/appsScriptCode';
import { DataManager } from '../components/DataManager';
import { DialogProvider } from '../contexts/DialogContext';
import { createTestEmployee } from './fixtures';
import { Employee } from '../types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * Simulador em memória do Google Apps Script (SpreadsheetApp + LockService + ContentService)
 * para executar o próprio `APPS_SCRIPT_CODE` v3.0 real e provar a migração e o upsert por linha/ID!
 */
function createInMemoryGasSandbox() {
  class MockSheet {
    name: string;
    rows: any[][] = [];
    frozenRows = 0;

    constructor(name: string) {
      this.name = name;
    }

    appendRow(row: any[]) {
      this.rows.push([...row]);
    }

    getLastRow() {
      return this.rows.length;
    }

    getLastColumn() {
      return this.rows[0]?.length || 1;
    }

    setFrozenRows(n: number) {
      this.frozenRows = n;
    }

    clearContents() {
      this.rows = [];
    }

    deleteRow(oneBasedRow: number) {
      this.rows.splice(oneBasedRow - 1, 1);
    }

    deleteRows(oneBasedStart: number, count: number) {
      this.rows.splice(oneBasedStart - 1, count);
    }

    getDataRange() {
      const self = this;
      return {
        getValues() {
          return self.rows.map((r) => [...r]);
        },
      };
    }

    getRange(row: number, col: number, numRows = 1, numCols = 1) {
      const self = this;
      const chain = {
        setFontWeight() {
          return chain;
        },
        setBackground() {
          return chain;
        },
        setNumberFormat() {
          return chain;
        },
        setValue(val: any) {
          while (self.rows.length < row) self.rows.push([]);
          self.rows[row - 1][col - 1] = val;
          return chain;
        },
        setValues(matrix: any[][]) {
          for (let r = 0; r < numRows; r++) {
            const targetIdx = row - 1 + r;
            while (self.rows.length <= targetIdx) self.rows.push([]);
            for (let c = 0; c < numCols; c++) {
              self.rows[targetIdx][col - 1 + c] = matrix[r][c];
            }
          }
          return chain;
        },
      };
      return chain;
    }
  }

  const sheets = new Map<string, MockSheet>();
  const SpreadsheetApp = {
    getActiveSpreadsheet() {
      return {
        getSheetByName(name: string) {
          return sheets.get(name) || null;
        },
        insertSheet(name: string) {
          const s = new MockSheet(name);
          sheets.set(name, s);
          return s;
        },
        getSheets() {
          return Array.from(sheets.values());
        },
        deleteSheet(s: MockSheet) {
          sheets.delete(s.name);
        },
      };
    },
    flush() {},
  };

  const LockService = {
    getScriptLock() {
      return {
        waitLock(_ms: number) {},
        releaseLock() {},
      };
    },
  };

  const ContentService = {
    MimeType: { JSON: 'application/json' },
    createTextOutput(str: string) {
      const out = {
        _content: str,
        setMimeType() {
          return out;
        },
        getContent() {
          return str;
        },
      };
      return out;
    },
  };

  const CacheService = {
    getScriptCache() {
      const map = new Map<string, string>();
      return {
        get: (k: string) => map.get(k) || null,
        put: (k: string, v: string) => map.set(k, v),
        remove: (k: string) => map.delete(k),
      };
    },
  };

  const Utilities = {
    DigestAlgorithm: { SHA_256: 'SHA_256' },
    Charset: { UTF_8: 'UTF_8' },
    computeDigest: (_alg: string, text: string) => Array.from(text).map((c) => c.charCodeAt(0) & 0x7f),
    getUuid: () => '12345678-90ab-cdef-1234-567890abcdef',
  };

  const factory = new Function(
    'SpreadsheetApp',
    'LockService',
    'ContentService',
    'CacheService',
    'Utilities',
    `${APPS_SCRIPT_CODE}\nreturn { doGet: doGet, doPost: doPost };`
  );

  const runtime = factory(SpreadsheetApp, LockService, ContentService, CacheService, Utilities);

  return {
    sheets,
    getSheet: (name: string) => sheets.get(name),
    callGet(params: Record<string, string>) {
      const res = runtime.doGet({ parameter: params });
      return JSON.parse(res.getContent());
    },
    callPost(params: Record<string, string>, bodyObj: unknown) {
      const res = runtime.doPost({
        parameter: params,
        postData: { contents: typeof bodyObj === 'string' ? bodyObj : JSON.stringify(bodyObj) },
      });
      return JSON.parse(res.getContent());
    },
  };
}

describe('Storage v3 Relacional por ID (Abas Colaboradores + Escalas_Mensais)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.localStorage.clear();
    resetRelationalBaseline();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it('1. Decomposição e remontagem relacional preservam 100% dos campos e calculam delta cirúrgico de 1 único mês/ID', () => {
    const id1 = generateStableEmployeeId();
    const id2 = generateStableEmployeeId();
    expect(id1).toMatch(/^emp_/);
    expect(id1).not.toBe(id2);

    const erika: Employee = {
      ...createTestEmployee({
        id: id1,
        name: 'Erika Melo',
        matricula: '110883',
        cargo: 'Caixa',
        primaryRole: 'Caixa',
        secondaryRole: 'Vendas',
        vacationStart: '2027-07-01',
        vacationEnd: '2027-07-30',
        shifts: {
          '2026-12': ['T', 'F', 'T'],
          '2027-01': ['T', 'T', 'F'],
        },
        dailyHours: {
          '2026-12': ['10h às 19h24', '', '10h às 19h24'],
          '2027-01': ['10h às 19h24', '10h às 19h24', ''],
        },
      }),
      atestados: [{ id: 'at-1', start: '2026-11-10', end: '2026-11-12' }],
      crossoverLockedDays: { '2027-01': [0, 1, 2] },
    };

    const marcos = createTestEmployee({
      id: id2,
      name: 'Marcos Oliveira',
      matricula: '110994',
      shifts: { '2026-12': ['F', 'T', 'T'] },
    });

    const team = [erika, marcos];
    const rel = decomposeEmployeesToRelational(team);
    expect(rel.profiles).toHaveLength(2);
    expect(rel.monthSchedules).toHaveLength(3); // 2 meses Erika + 1 mês Marcos

    const reassembled = assembleEmployeesFromRelational(rel.profiles, rel.monthSchedules);
    expect(reassembled).toHaveLength(2);
    expect(reassembled[0].atestados).toEqual(erika.atestados);
    expect(reassembled[0].crossoverLockedDays).toEqual({ '2027-01': [0, 1, 2] });
    expect(reassembled[0].shifts['2027-01']).toEqual(['T', 'T', 'F']);

    // Altera SOMENTE 1 célula de Janeiro/2027 da Erika -> delta deve conter 0 perfis e 1 única linha de mês!
    const editedTeam: Employee[] = [
      {
        ...erika,
        shifts: {
          ...erika.shifts,
          '2027-01': ['F', 'T', 'F'],
        },
      },
      marcos,
    ];

    const delta = computeRelationalEmployeeDelta(team, editedTeam);
    expect(delta.isFullSync).toBe(false);
    expect(delta.upsertProfiles).toHaveLength(0);
    expect(delta.upsertMonthSchedules).toHaveLength(1);
    expect(delta.upsertMonthSchedules[0].rowKey).toBe(`2027-01::${id1}`);
    expect(delta.purgeEmployeeIds).toHaveLength(0);
  });

  it('2. Execução real do Código.gs v3.0: migra automaticamente o JSON antigo da aba Database para Colaboradores + Escalas_Mensais e permite edições simultâneas sem sobrescrita', () => {
    const gas = createInMemoryGasSandbox();

    // Simula planilha antiga que só tinha o JSON único na aba Database
    const legacyTeam: Employee[] = [
      createTestEmployee({
        id: 'emp_erika',
        name: 'Erika Melo',
        matricula: '1001',
        shifts: { '2026-12': ['T', 'F', 'T'], '2027-01': ['T', 'T', 'T'] },
      }),
      createTestEmployee({
        id: 'emp_marcos',
        name: 'Marcos Silva',
        matricula: '1002',
        shifts: { '2026-12': ['F', 'T', 'T'], '2027-01': ['T', 'F', 'T'] },
      }),
    ];

    const dbSheet = gas.sheets.get('Database') || (() => {
      gas.callGet({ key: 'monthNotes' }); // Inicializa aba Database padrão
      return gas.sheets.get('Database')!;
    })();
    dbSheet.appendRow(['riHappyEmployeesData', JSON.stringify(legacyTeam), new Date(), 'legacyhash']);

    // 1ª leitura de riHappyEmployeesData dispara migração automática para Colaboradores e Escalas_Mensais!
    const loaded = gas.callGet({ key: 'riHappyEmployeesData' }) as Employee[];
    expect(loaded).toHaveLength(2);

    const colSheet = gas.getSheet('Colaboradores')!;
    const escSheet = gas.getSheet('Escalas_Mensais')!;
    expect(colSheet).toBeDefined();
    expect(escSheet).toBeDefined();
    expect(colSheet.getLastRow()).toBe(3); // 1 cabeçalho + 2 colaboradores
    expect(escSheet.getLastRow()).toBe(5); // 1 cabeçalho + 4 linhas (2 meses x 2 colaboradores)

    // Aparelho A altera APENAS as férias do Marcos (upsert de 1 perfil)
    const marcosUpdated: Employee = {
      ...loaded[1],
      vacationStart: '2027-08-01',
      vacationEnd: '2027-08-30',
    };
    const deltaDeviceA = computeRelationalEmployeeDelta(loaded, [loaded[0], marcosUpdated]);
    expect(deltaDeviceA.upsertProfiles).toHaveLength(1);
    expect(deltaDeviceA.upsertMonthSchedules).toHaveLength(0);

    const resA = gas.callPost({ action: 'upsert_employees' }, deltaDeviceA);
    expect(resA.success).toBe(true);
    expect(resA.updatedProfiles).toBe(1);
    expect(resA.updatedMonths).toBe(0);

    // Aparelho B (que ainda tinha o Marcos antigo!) altera APENAS a escala de Janeiro da Erika e cadastra Juliana!
    const erikaJanUpdated: Employee = {
      ...loaded[0],
      shifts: { ...loaded[0].shifts, '2027-01': ['F', 'F', 'T'] },
    };
    const julianaNova = createTestEmployee({
      id: 'emp_juliana',
      name: 'Juliana Nova',
      matricula: '1003',
      shifts: { '2027-01': ['T', 'T', 'F'] },
    });
    const deltaDeviceB = computeRelationalEmployeeDelta(loaded, [
      erikaJanUpdated,
      loaded[1], // Marcos antigo na memória do Aparelho B — NÃO entra no delta!
      julianaNova,
    ]);
    expect(deltaDeviceB.upsertProfiles.map((p) => p.empId)).toEqual(['emp_juliana']);
    expect(deltaDeviceB.upsertMonthSchedules.map((m) => m.rowKey)).toEqual([
      '2027-01::emp_erika',
      '2027-01::emp_juliana',
    ]);

    const resB = gas.callPost({ action: 'upsert_employees' }, deltaDeviceB);
    expect(resB.success).toBe(true);
    expect(resB.totalEmployees).toBe(3);

    // Resultado final na planilha: férias do Marcos (Aparelho A) + Janeiro da Erika (Aparelho B) + Juliana Nova (Aparelho B)! Zero perda!
    const finalTeam = gas.callGet({ key: 'riHappyEmployeesData' }) as Employee[];
    expect(finalTeam).toHaveLength(3);
    expect(finalTeam.find((e) => e.id === 'emp_marcos')?.vacationStart).toBe('2027-08-01');
    expect(finalTeam.find((e) => e.id === 'emp_erika')?.shifts['2027-01']).toEqual(['F', 'F', 'T']);
    expect(finalTeam.find((e) => e.id === 'emp_juliana')?.name).toBe('Juliana Nova');
  });

  it('3. apiStore.set envia delta v3 via action=upsert_employees e faz fallback transparente se a planilha ainda estiver no Código.gs antigo', async () => {
    window.localStorage.setItem(STORAGE_KEYS.gasApiUrl, 'https://script.google.com/macros/s/fake/exec');
    const emp1 = createTestEmployee({ id: 'emp_1', name: 'Ana', shifts: { '2027-01': ['T', 'F'] } });

    // Cenário A: Planilha já em v3.0 aceita action=upsert_employees na primeira chamada
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => JSON.stringify({ success: true, storageMode: 'relational_v3' }),
    } as Response);

    await apiStore.set(STORAGE_KEYS.employees, [emp1]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0][0])).toContain('action=upsert_employees');

    // Segunda chamada alterando apenas o turno envia somente o mês no delta (0 perfis!)
    fetchSpy.mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => JSON.stringify({ success: true, storageMode: 'relational_v3' }),
    } as Response);

    await apiStore.set(STORAGE_KEYS.employees, [{ ...emp1, shifts: { '2027-01': ['F', 'F'] } }]);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const sentDelta = JSON.parse(String((fetchSpy.mock.calls[1][1] as RequestInit).body));
    expect(sentDelta.upsertProfiles).toHaveLength(0);
    expect(sentDelta.upsertMonthSchedules).toHaveLength(1);

    // Cenário B: Planilha ainda no Código.gs antigo responde "Key not provided" -> fallback automático para ?key=riHappyEmployeesData!
    resetRelationalBaseline();
    fetchSpy.mockClear();
    fetchSpy
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () => JSON.stringify({ error: 'Key not provided' }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () => JSON.stringify({ success: true }),
      } as Response);

    await apiStore.set(STORAGE_KEYS.employees, [emp1]);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[0][0])).toContain('action=upsert_employees');
    expect(String(fetchSpy.mock.calls[1][0])).toContain('key=riHappyEmployeesData');
  });

  it('4. DataManager permite acionar em 1 clique a criação/migração das abas Colaboradores e Escalas_Mensais', async () => {
    vi.spyOn(apiStore, 'get').mockResolvedValue([]);
    const migSpy = vi.spyOn(apiStore, 'migrateRelational').mockResolvedValue({
      success: true,
      migratedNow: true,
      totalEmployees: 18,
      totalMonthRows: 54,
      storageVersion: '3.0',
    });

    const team = [createTestEmployee({ id: 'emp_1', name: 'Maria' })];
    act(() => {
      root.render(
        <DialogProvider>
          <DataManager
            syncStatus={{ state: 'synced', history: [] }}
            employees={team}
            setEmployees={vi.fn()}
            validatedMonths={{}}
            setValidatedMonths={vi.fn()}
            onClose={vi.fn()}
            role="admin"
          />
        </DialogProvider>
      );
    });

    const migBtn = container.querySelector('[data-testid="migrate-relational-sheets-btn"]') as HTMLButtonElement;
    expect(migBtn).not.toBeNull();

    await act(async () => {
      migBtn.click();
    });

    expect(migSpy).toHaveBeenCalledWith(team);
    const msgEl = container.querySelector('[data-testid="migration-status-msg"]');
    expect(msgEl?.textContent).toContain('18 cadastro(s) por ID');
    expect(msgEl?.textContent).toContain('54 mês(es)/colaborador');
  });
});
