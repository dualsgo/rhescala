import { Employee } from '../../types';
import { apiStore, getConfiguredApiUrl } from '../gas-api';
import { STORAGE_KEYS } from '../infrastructure/storage/storageKeys';
import { formatDateTimeBr } from './saveChangeTracker';

export interface VersionStamp {
  hash: string;
  updatedAt: string;
  byteLength: number;
}

export type RollingBackupReason =
  | 'pre_overwrite'
  | 'conflict_backup'
  | 'pre_restore'
  | 'manual_checkpoint';

export interface RollingBackupSnapshot {
  id: string;
  timestamp: string;
  isoTimestamp: string;
  versionHash: string;
  reason: RollingBackupReason;
  label: string;
  changeSummary?: string;
  employeeCount: number;
  employees: Employee[];
}

export interface EmployeeMergeConflict {
  empId: string;
  empName: string;
  fields: string[];
}

export interface ThreeWayEmployeeMergeResult {
  canAutoMergeCleanly: boolean;
  mergedEmployees: Employee[];
  localOnlyNames: string[];
  cloudOnlyNames: string[];
  overlappingConflicts: EmployeeMergeConflict[];
}

const STAMPS_STORAGE_KEY = 'rhescala_cloud_version_stamps_v1';
const LOCAL_BACKUPS_STORAGE_KEY = 'rhescala_rolling_backups_v1';
const MAX_LOCAL_BACKUPS = 8;
const MAX_CLOUD_BACKUPS = 5;

const memoryStamps = new Map<string, VersionStamp>();

/**
 * Hash determinístico rápido de 64 bits (duplo FNV-1a de 32 bits em hex de 16 caracteres).
 * Funciona de forma síncrona em qualquer navegador e ambiente de teste (jsdom/Node).
 */
export function computeContentHash(serialized: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0xcbf29ce4;
  for (let i = 0; i < serialized.length; i++) {
    const code = serialized.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${hex1}${hex2}`;
}

function readPersistedStamps(): Record<string, VersionStamp> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(STAMPS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writePersistedStamps(mapObj: Record<string, VersionStamp>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STAMPS_STORAGE_KEY, JSON.stringify(mapObj));
  } catch {
    // ignora erro de cota
  }
}

export function getKeyCloudStamp(key: string): VersionStamp | null {
  if (typeof window !== 'undefined' && window.localStorage) {
    const persisted = readPersistedStamps();
    return persisted[key] || null;
  }
  return memoryStamps.get(key) || null;
}

export function setKeyCloudStamp(key: string, serializedValue: string): VersionStamp {
  const stamp: VersionStamp = {
    hash: computeContentHash(serializedValue),
    updatedAt: new Date().toISOString(),
    byteLength: serializedValue.length,
  };
  memoryStamps.set(key, stamp);
  const persisted = readPersistedStamps();
  persisted[key] = stamp;
  writePersistedStamps(persisted);
  return stamp;
}

export function clearAllCloudStamps(): void {
  memoryStamps.clear();
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(STAMPS_STORAGE_KEY);
    } catch {
      // ignora
    }
  }
}

export function loadLocalRollingBackups(): RollingBackupSnapshot[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_BACKUPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalRollingBackups(list: RollingBackupSnapshot[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  let trimmed = list.slice(0, MAX_LOCAL_BACKUPS);
  while (trimmed.length > 0) {
    try {
      window.localStorage.setItem(LOCAL_BACKUPS_STORAGE_KEY, JSON.stringify(trimmed));
      return;
    } catch {
      trimmed = trimmed.slice(0, trimmed.length - 1);
    }
  }
}

/**
 * Grava um snapshot reversível das últimas N versões (localmente e, de forma assíncrona e silenciosa,
 * também na chave `riHappyRollingBackups` da planilha quando configurada).
 * Nunca duplica snapshots com o mesmo `versionHash`.
 */
export function recordRollingBackup(params: {
  employees: Employee[];
  reason: RollingBackupReason;
  label: string;
  changeSummary?: string;
  syncToCloud?: boolean;
}): RollingBackupSnapshot | null {
  const { employees, reason, label, changeSummary, syncToCloud = false } = params;
  if (!Array.isArray(employees) || employees.length === 0) return null;
  if (employees.length === 1 && employees[0]?.id === '__placeholder__') return null;

  const serialized = JSON.stringify(employees);
  const versionHash = computeContentHash(serialized);
  const existing = loadLocalRollingBackups();

  if (existing.length > 0 && existing[0].versionHash === versionHash) {
    return existing[0];
  }

  const now = new Date();
  const snapshot: RollingBackupSnapshot = {
    id: `bkp-${now.getTime()}-${versionHash.slice(0, 6)}`,
    timestamp: formatDateTimeBr(now),
    isoTimestamp: now.toISOString(),
    versionHash,
    reason,
    label,
    changeSummary,
    employeeCount: employees.length,
    employees: JSON.parse(serialized) as Employee[],
  };

  const deduplicated = existing.filter(item => item.versionHash !== versionHash);
  const nextList = [snapshot, ...deduplicated].slice(0, MAX_LOCAL_BACKUPS);
  saveLocalRollingBackups(nextList);

  if (syncToCloud && getConfiguredApiUrl()) {
    const cloudSlice = nextList.slice(0, MAX_CLOUD_BACKUPS);
    void apiStore.set(STORAGE_KEYS.rollingBackups, cloudSlice).catch(() => {
      // falha silenciosa em backup auxiliar não interrompe fluxo principal
    });
  }

  return snapshot;
}

/**
 * Busca e combina backups locais + backups gravados na planilha (`riHappyRollingBackups`),
 * desduplicando pelo `versionHash` e ordenando do mais recente para o mais antigo.
 */
export async function fetchCombinedRollingBackups(): Promise<RollingBackupSnapshot[]> {
  const local = loadLocalRollingBackups();
  if (!getConfiguredApiUrl()) return local;

  try {
    const remote = await apiStore.get(STORAGE_KEYS.rollingBackups);
    if (!Array.isArray(remote)) return local;
    const byHash = new Map<string, RollingBackupSnapshot>();
    for (const item of [...local, ...remote]) {
      if (item && typeof item.versionHash === 'string' && Array.isArray(item.employees)) {
        const prev = byHash.get(item.versionHash);
        if (!prev || item.isoTimestamp > prev.isoTimestamp) {
          byHash.set(item.versionHash, item);
        }
      }
    }
    const merged = Array.from(byHash.values()).sort((a, b) =>
      b.isoTimestamp.localeCompare(a.isoTimestamp)
    );
    saveLocalRollingBackups(merged.slice(0, MAX_LOCAL_BACKUPS));
    return merged.slice(0, MAX_LOCAL_BACKUPS);
  } catch {
    return local;
  }
}

function empIdentityKey(emp: Employee): string {
  return emp.id;
}

const PROFILE_SCALAR_FIELDS: Array<keyof Employee> = [
  'name',
  'matricula',
  'status',
  'cargo',
  'role',
  'primaryRole',
  'secondaryRole',
  'contractType',
  'jornada',
  'workPeriod',
  'preferredDayOff',
  'preferredDayOff2',
  'shiftName',
  'vacationStart',
  'vacationEnd',
  'atestadoStart',
  'atestadoEnd',
  'hiredAt',
  'firedAt',
  'inactiveDate',
  'inactiveReason',
  'birthday',
  'isYoungApprentice',
  'courseDay',
  'isHidden',
];

/**
 * Mesclagem inteligente 3-vias por colaborador (e célula/campo quando a mesma pessoa foi tocada em partes distintas):
 * - Colaborador alterado apenas localmente -> mantém versão local
 * - Colaborador alterado apenas na planilha -> incorpora versão da planilha
 * - Colaborador alterado nos dois lados em campos/meses/dias diferentes -> combina ambos sem perda
 * - Mesmo campo ou mesma célula do mesmo colaborador alterada com valores diferentes -> reporta em `overlappingConflicts`
 */
export function mergeEmployeesThreeWay(
  baseEmployees: Employee[] | null | undefined,
  localEmployees: Employee[],
  cloudEmployees: Employee[]
): ThreeWayEmployeeMergeResult {
  if (!Array.isArray(baseEmployees) || baseEmployees.length === 0) {
    // Sem base comum conhecida: verifica se por acaso são idênticos
    const same = JSON.stringify(localEmployees) === JSON.stringify(cloudEmployees);
    return {
      canAutoMergeCleanly: same,
      mergedEmployees: localEmployees,
      localOnlyNames: [],
      cloudOnlyNames: [],
      overlappingConflicts: same
        ? []
        : [{ empId: '__no_base__', empName: 'Base anterior indisponível', fields: ['escala'] }],
    };
  }

  const baseById = new Map<string, Employee>();
  const localById = new Map<string, Employee>();
  const cloudById = new Map<string, Employee>();
  const matriculaToBaseId = new Map<string, string>();

  baseEmployees.forEach(e => {
    baseById.set(empIdentityKey(e), e);
    if (e.matricula?.trim()) matriculaToBaseId.set(e.matricula.trim(), e.id);
  });

  localEmployees.forEach(e => localById.set(empIdentityKey(e), e));
  cloudEmployees.forEach(e => {
    const mat = e.matricula?.trim();
    const mappedId = !baseById.has(e.id) && mat && matriculaToBaseId.has(mat)
      ? matriculaToBaseId.get(mat)!
      : e.id;
    cloudById.set(mappedId, { ...e, id: mappedId });
  });

  const orderedIds: string[] = [];
  const seen = new Set<string>();
  for (const list of [localEmployees, cloudEmployees, baseEmployees]) {
    for (const e of list) {
      const mat = e.matricula?.trim();
      const id = !baseById.has(e.id) && mat && matriculaToBaseId.has(mat)
        ? matriculaToBaseId.get(mat)!
        : e.id;
      if (!seen.has(id)) {
        seen.add(id);
        orderedIds.push(id);
      }
    }
  }

  const mergedEmployees: Employee[] = [];
  const localOnlyNames: string[] = [];
  const cloudOnlyNames: string[] = [];
  const overlappingConflicts: EmployeeMergeConflict[] = [];

  for (const id of orderedIds) {
    const base = baseById.get(id);
    const local = localById.get(id);
    const cloud = cloudById.get(id);

    // Novo colaborador adicionado
    if (!base) {
      if (local && !cloud) {
        mergedEmployees.push(local);
        localOnlyNames.push(local.name);
      } else if (!local && cloud) {
        mergedEmployees.push(cloud);
        cloudOnlyNames.push(cloud.name);
      } else if (local && cloud) {
        if (JSON.stringify(local) === JSON.stringify(cloud)) {
          mergedEmployees.push(local);
        } else {
          mergedEmployees.push(local);
          overlappingConflicts.push({ empId: id, empName: local.name, fields: ['novo cadastro duplicado'] });
        }
      }
      continue;
    }

    // Removido em um ou ambos os lados
    if (!local || !cloud) {
      const baseStr = JSON.stringify(base);
      if (!local && !cloud) continue;
      if (!local && cloud) {
        if (JSON.stringify(cloud) === baseStr) {
          // Removido localmente e intocado na nuvem -> respeita remoção local
          localOnlyNames.push(base.name);
        } else {
          mergedEmployees.push(cloud);
          overlappingConflicts.push({ empId: id, empName: cloud.name, fields: ['remoção vs edição'] });
        }
        continue;
      }
      if (local && !cloud) {
        if (JSON.stringify(local) === baseStr) {
          // Removido na nuvem e intocado localmente -> respeita remoção da nuvem
          cloudOnlyNames.push(base.name);
        } else {
          mergedEmployees.push(local);
          overlappingConflicts.push({ empId: id, empName: local.name, fields: ['edição vs remoção'] });
        }
        continue;
      }
    }

    const b = base!;
    const l = local!;
    const c = cloud!;
    const bStr = JSON.stringify(b);
    const lStr = JSON.stringify(l);
    const cStr = JSON.stringify(c);

    if (lStr === cStr) {
      mergedEmployees.push(l);
      continue;
    }
    if (lStr === bStr) {
      mergedEmployees.push(c);
      cloudOnlyNames.push(c.name);
      continue;
    }
    if (cStr === bStr) {
      mergedEmployees.push(l);
      localOnlyNames.push(l.name);
      continue;
    }

    // Ambos os lados alteraram este mesmo colaborador: tenta mesclar campo a campo e dia a dia!
    const mergedEmp: Employee = JSON.parse(lStr);
    const conflictFields: string[] = [];

    for (const field of PROFILE_SCALAR_FIELDS) {
      const bv = JSON.stringify(b[field] ?? null);
      const lv = JSON.stringify(l[field] ?? null);
      const cv = JSON.stringify(c[field] ?? null);
      if (lv === cv) continue;
      if (lv === bv) {
        (mergedEmp as unknown as Record<string, unknown>)[field] = c[field];
      } else if (cv !== bv) {
        conflictFields.push(String(field));
      }
    }

    if (JSON.stringify(l.atestados ?? []) !== JSON.stringify(c.atestados ?? [])) {
      const ba = JSON.stringify(b.atestados ?? []);
      const la = JSON.stringify(l.atestados ?? []);
      const ca = JSON.stringify(c.atestados ?? []);
      if (la === ba) mergedEmp.atestados = c.atestados;
      else if (ca !== ba) conflictFields.push('atestados');
    }

    // Mescla matrizes mensais dia a dia (shifts e dailyHours)
    const allMonths = new Set([
      ...Object.keys(b.shifts || {}),
      ...Object.keys(l.shifts || {}),
      ...Object.keys(c.shifts || {}),
    ]);
    mergedEmp.shifts = { ...(l.shifts || {}) };
    for (const mk of allMonths) {
      const bs = b.shifts?.[mk] || [];
      const ls = l.shifts?.[mk] || [];
      const cs = c.shifts?.[mk] || [];
      if (JSON.stringify(ls) === JSON.stringify(cs)) continue;
      if (JSON.stringify(ls) === JSON.stringify(bs)) {
        mergedEmp.shifts[mk] = [...cs];
        continue;
      }
      if (JSON.stringify(cs) === JSON.stringify(bs)) {
        mergedEmp.shifts[mk] = [...ls];
        continue;
      }
      const len = Math.max(bs.length, ls.length, cs.length);
      const combinedRow = [...ls];
      for (let d = 0; d < len; d++) {
        const bCell = bs[d] ?? '';
        const lCell = ls[d] ?? '';
        const cCell = cs[d] ?? '';
        if (lCell === cCell) continue;
        if (lCell === bCell) {
          combinedRow[d] = cCell;
        } else if (cCell !== bCell) {
          conflictFields.push(`turno ${String(d + 1).padStart(2, '0')}/${mk.slice(5, 7)}`);
        }
      }
      mergedEmp.shifts[mk] = combinedRow;
    }

    const allHourMonths = new Set([
      ...Object.keys(b.dailyHours || {}),
      ...Object.keys(l.dailyHours || {}),
      ...Object.keys(c.dailyHours || {}),
    ]);
    mergedEmp.dailyHours = { ...(l.dailyHours || {}) };
    for (const mk of allHourMonths) {
      const bh = b.dailyHours?.[mk] || [];
      const lh = l.dailyHours?.[mk] || [];
      const ch = c.dailyHours?.[mk] || [];
      if (JSON.stringify(lh) === JSON.stringify(ch)) continue;
      if (JSON.stringify(lh) === JSON.stringify(bh)) {
        mergedEmp.dailyHours[mk] = [...ch];
        continue;
      }
      if (JSON.stringify(ch) === JSON.stringify(bh)) {
        mergedEmp.dailyHours[mk] = [...lh];
        continue;
      }
      const len = Math.max(bh.length, lh.length, ch.length);
      const combinedH = [...lh];
      for (let d = 0; d < len; d++) {
        const bCell = bh[d] ?? '';
        const lCell = lh[d] ?? '';
        const cCell = ch[d] ?? '';
        if (lCell === cCell) continue;
        if (lCell === bCell) {
          combinedH[d] = cCell;
        } else if (cCell !== bCell) {
          conflictFields.push(`horário ${String(d + 1).padStart(2, '0')}/${mk.slice(5, 7)}`);
        }
      }
      mergedEmp.dailyHours[mk] = combinedH;
    }

    mergedEmployees.push(mergedEmp);
    if (conflictFields.length > 0) {
      overlappingConflicts.push({
        empId: id,
        empName: l.name,
        fields: conflictFields,
      });
    } else {
      localOnlyNames.push(l.name);
      cloudOnlyNames.push(c.name);
    }
  }

  return {
    canAutoMergeCleanly: overlappingConflicts.length === 0,
    mergedEmployees,
    localOnlyNames: Array.from(new Set(localOnlyNames)),
    cloudOnlyNames: Array.from(new Set(cloudOnlyNames)),
    overlappingConflicts,
  };
}
