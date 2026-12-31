import {
  DecisionReason,
  Employee,
  EmployeeRole,
  ShiftType,
} from '../../types';

const PLACEHOLDER_EMP_ID = '__placeholder__';

export const VALID_MONTH_KEY_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isValidMonthKey(key: string): boolean {
  return typeof key === 'string' && VALID_MONTH_KEY_REGEX.test(key.trim());
}

export function normalizeMonthKeyRecord<T>(
  record: Record<string, T> | undefined | null
): Record<string, T> {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return {};
  const out: Record<string, T> = {};
  for (const [rawKey, val] of Object.entries(record)) {
    const trimmedKey = rawKey.trim();
    if (VALID_MONTH_KEY_REGEX.test(trimmedKey)) {
      out[trimmedKey] = val;
    }
  }
  return out;
}

export function normalizeEmployeeForCloud(emp: Employee): Employee {
  const normalizedName = typeof emp.name === 'string' ? emp.name.trim() : emp.name;
  const normalizedMatricula =
    typeof emp.matricula === 'string' ? emp.matricula.trim() || undefined : emp.matricula;
  return {
    ...emp,
    name: normalizedName,
    ...(emp.matricula !== undefined ? { matricula: normalizedMatricula } : {}),
    shifts: normalizeMonthKeyRecord(emp.shifts),
    dailyHours: normalizeMonthKeyRecord(emp.dailyHours),
    ...(emp.dailyAssignedRoles !== undefined
      ? { dailyAssignedRoles: normalizeMonthKeyRecord(emp.dailyAssignedRoles) }
      : {}),
    ...(emp.tacticalPositions !== undefined
      ? { tacticalPositions: normalizeMonthKeyRecord(emp.tacticalPositions) }
      : {}),
    ...(emp.decisionReasons !== undefined
      ? { decisionReasons: normalizeMonthKeyRecord(emp.decisionReasons) }
      : {}),
    ...(emp.crossoverLockedDays !== undefined
      ? { crossoverLockedDays: normalizeMonthKeyRecord(emp.crossoverLockedDays) }
      : {}),
  };
}

export function normalizeEmployeesForCloud(employees: Employee[]): Employee[] {
  if (!Array.isArray(employees)) return [];
  return employees
    .filter((emp) => emp && emp.id !== PLACEHOLDER_EMP_ID)
    .map(normalizeEmployeeForCloud);
}

let relationalBaselineMemory: Employee[] | null = null;

export function getRelationalBaseline(): Employee[] | null {
  return relationalBaselineMemory;
}

export function setRelationalBaseline(employees: Employee[] | null): void {
  if (!Array.isArray(employees)) {
    relationalBaselineMemory = null;
    return;
  }
  relationalBaselineMemory = JSON.parse(
    JSON.stringify(normalizeEmployeesForCloud(employees))
  ) as Employee[];
}

export function resetRelationalBaseline(): void {
  relationalBaselineMemory = null;
}

function hashRelationalRow(serialized: string): string {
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

function filterValidEmployees(employees: Employee[]): Employee[] {
  return normalizeEmployeesForCloud(employees);
}

/**
 * Gera um ID único, estável e legível para novos colaboradores (chave primária na aba `Colaboradores`).
 * Cadastros antigos mantêm seu `id` original intacto para preservar vínculos históricos.
 */
export function generateStableEmployeeId(): string {
  const tsPart = Date.now().toString(36);
  const randPart = Math.random().toString(36).substring(2, 8);
  return `emp_${tsPart}_${randPart}`;
}

export type EmployeeProfilePayload = Omit<
  Employee,
  | 'shifts'
  | 'dailyHours'
  | 'dailyAssignedRoles'
  | 'tacticalPositions'
  | 'decisionReasons'
  | 'crossoverLockedDays'
>;

export interface EmployeeProfileRecord {
  empId: string;
  matricula: string;
  name: string;
  status: 'active' | 'inactive';
  deletedAt: string;
  cargo: string;
  secondaryRole: string;
  contractType: string;
  jornada: string;
  workPeriod: string;
  preferredDayOff: string;
  preferredDayOff2: string;
  hiredAt: string;
  firedAt: string;
  vacationSummary: string;
  profilePayload: EmployeeProfilePayload;
  rowHash: string;
}

export interface EmployeeMonthMeta {
  dailyAssignedRoles?: Record<number, EmployeeRole>;
  tacticalPositions?: (string | null)[];
  decisionReasons?: Record<number, DecisionReason>;
  crossoverLockedDays?: number[];
}

export interface EmployeeMonthScheduleRecord {
  rowKey: string; // "${monthKey}::${empId}"
  monthKey: string;
  empId: string;
  empName: string;
  visualSummary: string;
  shifts: ShiftType[];
  dailyHours: string[];
  meta: EmployeeMonthMeta;
  rowHash: string;
}

export interface RelationalDecomposition {
  profiles: EmployeeProfileRecord[];
  monthSchedules: EmployeeMonthScheduleRecord[];
}

export interface RelationalUpsertPayload {
  schemaVersion: 3;
  isFullSync: boolean;
  upsertProfiles: EmployeeProfileRecord[];
  upsertMonthSchedules: EmployeeMonthScheduleRecord[];
  deleteMonthRowKeys: string[];
  purgeEmployeeIds: string[];
}

function buildVisualMonthSummary(shifts: ShiftType[]): string {
  if (!Array.isArray(shifts) || shifts.length === 0) return '';
  return shifts
    .map((code, idx) => `${String(idx + 1).padStart(2, '0')}:${code || 'T'}`)
    .join(' ');
}

function extractProfilePayload(emp: Employee): EmployeeProfilePayload {
  const {
    shifts: _shifts,
    dailyHours: _dailyHours,
    dailyAssignedRoles: _dailyAssignedRoles,
    tacticalPositions: _tacticalPositions,
    decisionReasons: _decisionReasons,
    crossoverLockedDays: _crossoverLockedDays,
    ...profileOnly
  } = emp;
  return profileOnly;
}

/**
 * Decompõe a lista de colaboradores em registros relacionais normalizados por `empId`:
 * - 1 registro em `profiles` por colaborador (aba `Colaboradores`)
 * - 1 registro em `monthSchedules` por `YYYY-MM::empId` (aba `Escalas_Mensais`)
 */
export function decomposeEmployeesToRelational(employees: Employee[]): RelationalDecomposition {
  const cleanList = filterValidEmployees(employees);
  const profiles: EmployeeProfileRecord[] = [];
  const monthSchedules: EmployeeMonthScheduleRecord[] = [];

  for (const emp of cleanList) {
    const profilePayload = extractProfilePayload(emp);
    const profileHash = hashRelationalRow(JSON.stringify(profilePayload));
    const vacationSummary = emp.vacationStart
      ? `${emp.vacationStart}${emp.vacationEnd ? ` a ${emp.vacationEnd}` : ''}`
      : '';

    profiles.push({
      empId: emp.id,
      matricula: emp.matricula?.trim() || '',
      name: emp.name,
      status: emp.status,
      deletedAt: emp.deletedAt || '',
      cargo: String(emp.primaryRole || emp.cargo || emp.role || 'Apoio'),
      secondaryRole: emp.secondaryRole || '',
      contractType: emp.contractType || 'CLT',
      jornada: emp.jornada || '5x2',
      workPeriod: emp.workPeriod || '',
      preferredDayOff: emp.preferredDayOff || '',
      preferredDayOff2: emp.preferredDayOff2 || '',
      hiredAt: emp.hiredAt || '',
      firedAt: emp.firedAt || '',
      vacationSummary,
      profilePayload,
      rowHash: profileHash,
    });

    const monthKeysSet = new Set<string>([
      ...Object.keys(emp.shifts || {}),
      ...Object.keys(emp.dailyHours || {}),
      ...Object.keys(emp.dailyAssignedRoles || {}),
      ...Object.keys(emp.tacticalPositions || {}),
      ...Object.keys(emp.decisionReasons || {}),
      ...Object.keys(emp.crossoverLockedDays || {}),
    ]);

    const sortedMonths = Array.from(monthKeysSet)
      .map((mk) => mk.trim())
      .filter((mk) => VALID_MONTH_KEY_REGEX.test(mk))
      .sort();
    for (const monthKey of sortedMonths) {
      const shifts = emp.shifts?.[monthKey] || [];
      const dailyHours = emp.dailyHours?.[monthKey] || [];
      const meta: EmployeeMonthMeta = {};
      if (emp.dailyAssignedRoles?.[monthKey] !== undefined) {
        meta.dailyAssignedRoles = emp.dailyAssignedRoles[monthKey];
      }
      if (emp.tacticalPositions?.[monthKey] !== undefined) {
        meta.tacticalPositions = emp.tacticalPositions[monthKey];
      }
      if (emp.decisionReasons?.[monthKey] !== undefined) {
        meta.decisionReasons = emp.decisionReasons[monthKey];
      }
      if (emp.crossoverLockedDays?.[monthKey] !== undefined) {
        meta.crossoverLockedDays = emp.crossoverLockedDays[monthKey];
      }

      const rowHash = hashRelationalRow(
        JSON.stringify({ shifts, dailyHours, meta })
      );

      monthSchedules.push({
        rowKey: `${monthKey}::${emp.id}`,
        monthKey,
        empId: emp.id,
        empName: emp.name,
        visualSummary: buildVisualMonthSummary(shifts),
        shifts,
        dailyHours,
        meta,
        rowHash,
      });
    }
  }

  return { profiles, monthSchedules };
}

/**
 * Remonta o array `Employee[]` completo a partir das linhas relacionais das abas
 * `Colaboradores` e `Escalas_Mensais`, preservando 100% dos campos e da ordem de cadastro.
 */
export function assembleEmployeesFromRelational(
  profiles: EmployeeProfileRecord[],
  monthSchedules: EmployeeMonthScheduleRecord[]
): Employee[] {
  const byId = new Map<string, Employee>();
  const orderedIds: string[] = [];

  for (const prof of profiles) {
    if (!prof || !prof.empId || prof.empId === '__placeholder__') continue;
    const basePayload = prof.profilePayload || ({} as EmployeeProfilePayload);
    const emp: Employee = {
      ...basePayload,
      id: prof.empId,
      name: prof.name || basePayload.name || 'Colaborador',
      matricula: prof.matricula || basePayload.matricula || undefined,
      status: prof.status || basePayload.status || 'active',
      deletedAt: prof.deletedAt || basePayload.deletedAt || undefined,
      statusColor: basePayload.statusColor || '#ff8400',
      isYoungApprentice: Boolean(basePayload.isYoungApprentice),
      workPeriod: prof.workPeriod || basePayload.workPeriod || '10h às 19h24',
      preferredDayOff:
        prof.preferredDayOff !== undefined
          ? prof.preferredDayOff
          : basePayload.preferredDayOff || '',
      preferredDayOff2:
        prof.preferredDayOff2 || basePayload.preferredDayOff2 || undefined,
      shiftName: basePayload.shiftName || 'Abertura',
      shifts: {},
      dailyHours: {},
      dailyAssignedRoles: {},
      tacticalPositions: {},
    };
    byId.set(prof.empId, emp);
    orderedIds.push(prof.empId);
  }

  for (const sched of monthSchedules) {
    if (!sched || !sched.empId || !sched.monthKey) continue;
    const emp = byId.get(sched.empId);
    if (!emp) continue;
    if (Array.isArray(sched.shifts) && sched.shifts.length > 0) {
      emp.shifts[sched.monthKey] = sched.shifts;
    } else if (sched.shifts) {
      emp.shifts[sched.monthKey] = [];
    }
    if (Array.isArray(sched.dailyHours) && sched.dailyHours.length > 0) {
      emp.dailyHours[sched.monthKey] = sched.dailyHours;
    }
    if (sched.meta?.dailyAssignedRoles !== undefined) {
      if (!emp.dailyAssignedRoles) emp.dailyAssignedRoles = {};
      emp.dailyAssignedRoles[sched.monthKey] = sched.meta.dailyAssignedRoles;
    }
    if (sched.meta?.tacticalPositions !== undefined) {
      if (!emp.tacticalPositions) emp.tacticalPositions = {};
      emp.tacticalPositions[sched.monthKey] = sched.meta.tacticalPositions;
    }
    if (sched.meta?.decisionReasons !== undefined) {
      if (!emp.decisionReasons) emp.decisionReasons = {};
      emp.decisionReasons[sched.monthKey] = sched.meta.decisionReasons;
    }
    if (sched.meta?.crossoverLockedDays !== undefined) {
      if (!emp.crossoverLockedDays) emp.crossoverLockedDays = {};
      emp.crossoverLockedDays[sched.monthKey] = sched.meta.crossoverLockedDays;
    }
  }

  return orderedIds.map((id) => byId.get(id)!);
}

/**
 * Calcula o delta cirúrgico por `empId` e `YYYY-MM::empId` entre a última versão sincronizada
 * e a nova versão local. Garante que editar 1 colaborador ou 1 mês envie APENAS as linhas alteradas,
 * tornando impossível sobrescrever os demais cadastros ou meses na planilha.
 */
export function computeRelationalEmployeeDelta(
  baseEmployees: Employee[] | null | undefined,
  nextEmployees: Employee[],
  options: { allowShrink?: boolean; explicitlyPurgedIds?: string[] } = {}
): RelationalUpsertPayload {
  const nextRel = decomposeEmployeesToRelational(nextEmployees);

  if (!Array.isArray(baseEmployees) || baseEmployees.length === 0) {
    return {
      schemaVersion: 3,
      isFullSync: true,
      upsertProfiles: nextRel.profiles,
      upsertMonthSchedules: nextRel.monthSchedules,
      deleteMonthRowKeys: [],
      purgeEmployeeIds: options.allowShrink ? options.explicitlyPurgedIds || [] : [],
    };
  }

  const baseRel = decomposeEmployeesToRelational(baseEmployees);
  const baseProfileHashById = new Map<string, string>();
  for (const p of baseRel.profiles) {
    baseProfileHashById.set(p.empId, p.rowHash);
  }

  const baseMonthHashByKey = new Map<string, string>();
  for (const m of baseRel.monthSchedules) {
    baseMonthHashByKey.set(m.rowKey, m.rowHash);
  }

  const nextProfileIds = new Set(nextRel.profiles.map((p) => p.empId));
  const nextMonthKeys = new Set(nextRel.monthSchedules.map((m) => m.rowKey));

  const upsertProfiles = nextRel.profiles.filter(
    (p) => baseProfileHashById.get(p.empId) !== p.rowHash
  );

  const upsertMonthSchedules = nextRel.monthSchedules.filter(
    (m) => baseMonthHashByKey.get(m.rowKey) !== m.rowHash
  );

  const deleteMonthRowKeys: string[] = [];
  for (const m of baseRel.monthSchedules) {
    // Só remove uma linha de mês se o colaborador ainda existe, mas aquele mês específico foi limpo
    if (nextProfileIds.has(m.empId) && !nextMonthKeys.has(m.rowKey)) {
      deleteMonthRowKeys.push(m.rowKey);
    }
  }

  const purgeSet = new Set<string>(options.explicitlyPurgedIds || []);
  const purgeEmployeeIds: string[] = [];
  if (options.allowShrink) {
    for (const p of baseRel.profiles) {
      if (!nextProfileIds.has(p.empId)) {
        purgeEmployeeIds.push(p.empId);
      }
    }
    for (const explicitId of purgeSet) {
      if (!nextProfileIds.has(explicitId) && !purgeEmployeeIds.includes(explicitId)) {
        purgeEmployeeIds.push(explicitId);
      }
    }
  }

  return {
    schemaVersion: 3,
    isFullSync: false,
    upsertProfiles,
    upsertMonthSchedules,
    deleteMonthRowKeys,
    purgeEmployeeIds,
  };
}

export function isRelationalDeltaEmpty(delta: RelationalUpsertPayload): boolean {
  return (
    !delta.isFullSync &&
    delta.upsertProfiles.length === 0 &&
    delta.upsertMonthSchedules.length === 0 &&
    delta.deleteMonthRowKeys.length === 0 &&
    delta.purgeEmployeeIds.length === 0
  );
}
