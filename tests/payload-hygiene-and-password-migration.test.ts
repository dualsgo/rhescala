// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  VALID_MONTH_KEY_REGEX,
  isValidMonthKey,
  normalizeEmployeeForCloud,
  normalizeEmployeesForCloud,
  normalizeMonthKeyRecord,
  decomposeEmployeesToRelational,
  resetRelationalBaseline,
  setRelationalBaseline,
} from '../src/services/relationalEmployeeSync';
import { apiStore } from '../src/gas-api';
import { STORAGE_KEYS } from '../src/infrastructure/storage/storageKeys';
import { hashEmployeePassword, isHashedPassword, verifyEmployeePassword } from '../src/utils/passwordHash';
import { createTestEmployee } from './fixtures';
import { Employee } from '../types';

describe('Higiene de Payload, Normalização Pré-GAS e Migração de Senhas', () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetRelationalBaseline();
    window.localStorage.setItem('escala_gas_api_url', 'https://script.google.com/macros/s/fake/exec');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetRelationalBaseline();
  });

  it('valida chaves de mês estritamente com /^\\d{4}-(0[1-9]|1[0-2])$/ e descarta malformadas como 202-01', () => {
    expect(VALID_MONTH_KEY_REGEX.test('2026-01')).toBe(true);
    expect(VALID_MONTH_KEY_REGEX.test('2026-12')).toBe(true);
    expect(isValidMonthKey(' 2026-09 ')).toBe(true);

    expect(isValidMonthKey('202-01')).toBe(false);
    expect(isValidMonthKey('2026-00')).toBe(false);
    expect(isValidMonthKey('2026-13')).toBe(false);
    expect(isValidMonthKey('2026-1')).toBe(false);
    expect(isValidMonthKey('')).toBe(false);

    const cleaned = normalizeMonthKeyRecord({
      '2026-12': true,
      ' 2027-01 ': true,
      '202-01': true,
      '2026-13': true,
      '': false,
    });
    expect(cleaned).toEqual({ '2026-12': true, '2027-01': true });
  });

  it('aplica .trim() no nome/matrícula e remove meses inválidos antes de enviar ao Apps Script', async () => {
    const dirtyEmp: Employee = createTestEmployee({
      id: 'emp_aline',
      name: '  ALINE   ',
      matricula: ' 4567 ',
      shifts: {
        '2026-12': ['T', 'F'],
        '202-01': ['T', 'T'],
        '2026-13': ['F'],
      },
      dailyHours: {
        '2026-12': ['10h às 19h24', ''],
        '202-01': ['10h às 19h24'],
      },
    });

    const normalized = normalizeEmployeeForCloud(dirtyEmp);
    expect(normalized.name).toBe('ALINE');
    expect(normalized.matricula).toBe('4567');
    expect(Object.keys(normalized.shifts)).toEqual(['2026-12']);
    expect(Object.keys(normalized.dailyHours)).toEqual(['2026-12']);

    const decomposed = decomposeEmployeesToRelational([dirtyEmp]);
    expect(decomposed.profiles[0].name).toBe('ALINE');
    expect(decomposed.monthSchedules.map((m) => m.monthKey)).toEqual(['2026-12']);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => JSON.stringify({ success: true, storageMode: 'relational_v3' }),
    } as Response);

    await apiStore.set(STORAGE_KEYS.employees, [dirtyEmp]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toContain('action=upsert_employees');
    const sentBody = JSON.parse(String(init?.body));
    expect(sentBody.upsertProfiles[0].name).toBe('ALINE');
    expect(sentBody.upsertMonthSchedules).toHaveLength(1);
    expect(sentBody.upsertMonthSchedules[0].monthKey).toBe('2026-12');

    // Também normaliza registros indexados por mês como validatedMonths
    await apiStore.set(STORAGE_KEYS.validatedMonths, {
      '2026-12': true,
      '202-01': true,
    });
    const [, valInit] = fetchSpy.mock.calls[1];
    expect(JSON.parse(String(valInit?.body))).toEqual({ '2026-12': true });
  });

  it('evita reenviar todo o histórico de shifts/dailyHours em riHappyEmployeesData na Database quando usando Escalas_Mensais (inclusive com forceFullSync)', async () => {
    const empBase = createTestEmployee({
      id: 'emp_1',
      name: 'Carlos',
      shifts: {
        '2026-10': ['T', 'T'],
        '2026-11': ['T', 'F'],
        '2026-12': ['F', 'T'],
      },
      dailyHours: {
        '2026-10': ['10h às 19h24', '10h às 19h24'],
        '2026-11': ['10h às 19h24', ''],
        '2026-12': ['', '10h às 19h24'],
      },
    });
    setRelationalBaseline([empBase]);

    const empEditedDec: Employee = {
      ...empBase,
      shifts: {
        ...empBase.shifts,
        '2026-12': ['T', 'T'],
      },
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => JSON.stringify({ success: true, storageMode: 'relational_v3' }),
    } as Response);

    // 1. Atualização normal envia APENAS o mês alterado (2026-12) via upsert_employees, nunca para ?key=riHappyEmployeesData
    await apiStore.set(STORAGE_KEYS.employees, [empEditedDec]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0][0])).toContain('action=upsert_employees');
    expect(String(fetchSpy.mock.calls[0][0])).not.toContain('key=riHappyEmployeesData');
    const deltaBody = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(deltaBody.upsertProfiles).toHaveLength(0);
    expect(deltaBody.upsertMonthSchedules.map((m: { monthKey: string }) => m.monthKey)).toEqual(['2026-12']);

    // 2. Mesmo com forceFullSync: true, usa action=upsert_employees (Colaboradores + Escalas_Mensais) sem gravar em Database
    await apiStore.set(STORAGE_KEYS.employees, [empEditedDec], { forceFullSync: true, allowShrink: true });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[1][0])).toContain('action=upsert_employees');
    expect(String(fetchSpy.mock.calls[1][0])).not.toContain('key=riHappyEmployeesData');
  });

  it('migra senhas legadas em texto puro para o padrão sha256v1: e mantém validação consistente', async () => {
    const empId = 'emp_legacy_pw';
    const legacyPlain = 'senhaAntiga99';

    expect(isHashedPassword(legacyPlain)).toBe(false);
    expect(await verifyEmployeePassword(legacyPlain, legacyPlain, empId)).toBe(true);

    const migrated = await hashEmployeePassword(legacyPlain, empId);
    expect(isHashedPassword(migrated)).toBe(true);
    expect(migrated.startsWith('sha256v1:')).toBe(true);
    expect(await verifyEmployeePassword(legacyPlain, migrated, empId)).toBe(true);
    expect(await verifyEmployeePassword('outraSenha', migrated, empId)).toBe(false);

    // normalizeEmployeesForCloud preserva o hash sha256v1: intacto
    const emp = createTestEmployee({ id: empId, name: '  Maria  ', password: migrated });
    const [norm] = normalizeEmployeesForCloud([emp]);
    expect(norm.name).toBe('Maria');
    expect(norm.password).toBe(migrated);
  });
});
