import { Employee } from '../../types';
import { STORAGE_KEYS } from '../infrastructure/storage/storageKeys';

export type SaveChangeKind =
  | 'shift'
  | 'hour'
  | 'status'
  | 'employee'
  | 'vacation'
  | 'atestado'
  | 'profile'
  | 'config';

export interface SaveChangeItem {
  id: string;
  empId: string;
  empName: string;
  monthKey?: string;
  dayIdx?: number;
  dateLabel?: string;
  kind: SaveChangeKind;
  before: string;
  after: string;
  summary: string;
}

export type SaveHistorySource = 'manual_save' | 'auto_sync' | 'cloud_pull' | 'rollback';

export interface SaveHistoryEntry {
  id: string;
  timestamp: string;
  isoTimestamp: string;
  source: SaveHistorySource;
  changes: SaveChangeItem[];
}

const SAVE_HISTORY_STORAGE_KEY = 'rhescala_recent_save_history';
const LAST_SAVED_SNAPSHOT_KEY = 'rhescala_last_saved_employees_snapshot';
const MAX_HISTORY_ENTRIES = 20;

export function formatDateTimeBr(date: Date = new Date()): string {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

function formatShiftReadable(code: string): string {
  const c = (code || '').trim();
  if (!c) return '(vazio)';
  if (c === 'F') return 'Folga (F)';
  if (c === 'T') return 'Trabalho (T)';
  if (c === 'LF') return 'Loja Fechada (LF)';
  if (c === 'FE') return 'Férias (FE)';
  if (c === 'AT') return 'Atestado (AT)';
  if (c === 'DO') return 'Day Off (DO)';
  if (c === 'C') return 'Curso (C)';
  if (c === 'N/A') return 'N/A';
  if (c.startsWith('FF')) return `Folga Feriado (${c})`;
  return c;
}

function formatDayLabel(monthKey: string, dayIdx: number): string {
  const parts = monthKey.split('-');
  const mm = parts[1] || '01';
  const dd = String(dayIdx + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}

function formatIsoDateShort(iso?: string): string {
  if (!iso) return '';
  const parts = iso.split('-');
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  return iso;
}

const MONTH_NAMES_PT = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

function formatMonthKeyLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  const mIdx = Number(m) - 1;
  if (mIdx >= 0 && mIdx < 12) return `${MONTH_NAMES_PT[mIdx]}/${y}`;
  return monthKey;
}

/**
 * Resume alterações de células de escala por mês (ex.: ["3 células da grade de Janeiro/2027", "1 alteração de férias"]).
 */
export function summarizeSaveDiffs(diffs: SaveChangeItem[]): string[] {
  if (!Array.isArray(diffs) || diffs.length === 0) return [];
  const pills: string[] = [];
  const byMonth = new Map<string, number>();
  let vacationCount = 0;
  let atestadoCount = 0;
  let profileCount = 0;
  let teamCount = 0;
  let configCount = 0;

  for (const d of diffs) {
    if ((d.kind === 'shift' || d.kind === 'hour') && d.monthKey) {
      byMonth.set(d.monthKey, (byMonth.get(d.monthKey) || 0) + 1);
    } else if (d.kind === 'vacation') {
      vacationCount++;
    } else if (d.kind === 'atestado') {
      atestadoCount++;
    } else if (d.kind === 'profile' || d.kind === 'status') {
      profileCount++;
    } else if (d.kind === 'employee') {
      teamCount++;
    } else if (d.kind === 'config') {
      configCount++;
    }
  }

  for (const [mk, count] of Array.from(byMonth.entries()).sort()) {
    pills.push(`${count} célula(s) da grade de ${formatMonthKeyLabel(mk)}`);
  }
  if (vacationCount > 0) pills.push(`${vacationCount} alteração(ões) de férias`);
  if (atestadoCount > 0) pills.push(`${atestadoCount} alteração(ões) de atestado`);
  if (profileCount > 0) pills.push(`${profileCount} ajuste(s) cadastral(is)`);
  if (teamCount > 0) pills.push(`${teamCount} inclusão(ões)/remoção(ões) na equipe`);
  if (configCount > 0) pills.push(`${configCount} ajuste(s) de parâmetros/notas`);

  return pills;
}

/**
 * Gera resumo legível de diferenças para chaves que não são `Employee[]` (notas, meses oficializados, feriados, parâmetros).
 */
export function computeGenericKeyDiffs(
  key: string,
  previousVal: unknown,
  currentVal: unknown
): SaveChangeItem[] {
  if (key === STORAGE_KEYS.employees && Array.isArray(previousVal) && Array.isArray(currentVal)) {
    return computeEmployeeSaveDiffs(previousVal as Employee[], currentVal as Employee[]);
  }

  const prevStr = JSON.stringify(previousVal ?? null);
  const currStr = JSON.stringify(currentVal ?? null);
  if (prevStr === currStr) return [];

  if (
    key === STORAGE_KEYS.validatedMonths &&
    previousVal &&
    currentVal &&
    typeof previousVal === 'object' &&
    typeof currentVal === 'object'
  ) {
    const p = previousVal as Record<string, boolean>;
    const c = currentVal as Record<string, boolean>;
    const months = Array.from(new Set([...Object.keys(p), ...Object.keys(c)])).sort();
    return months
      .filter(mk => Boolean(p[mk]) !== Boolean(c[mk]))
      .map(mk => ({
        id: `val-${mk}`,
        empId: '__config__',
        empName: 'Oficialização',
        monthKey: mk,
        kind: 'config' as const,
        before: p[mk] ? 'Oficializada' : 'Rascunho',
        after: c[mk] ? 'Oficializada' : 'Rascunho',
        summary: `Escala de ${formatMonthKeyLabel(mk)}: ${p[mk] ? 'Oficializada' : 'Rascunho'} → ${c[mk] ? 'Oficializada' : 'Rascunho'}`,
      }));
  }

  if (
    key === STORAGE_KEYS.monthNotes &&
    previousVal &&
    currentVal &&
    typeof previousVal === 'object' &&
    typeof currentVal === 'object'
  ) {
    const p = previousVal as Record<string, string>;
    const c = currentVal as Record<string, string>;
    const months = Array.from(new Set([...Object.keys(p), ...Object.keys(c)])).sort();
    return months
      .filter(mk => (p[mk] || '') !== (c[mk] || ''))
      .map(mk => ({
        id: `note-${mk}`,
        empId: '__config__',
        empName: 'Notas do Mês',
        monthKey: mk,
        kind: 'config' as const,
        before: p[mk] || '(vazio)',
        after: c[mk] || '(vazio)',
        summary: `Observações de ${formatMonthKeyLabel(mk)} atualizadas`,
      }));
  }

  const labelMap: Record<string, string> = {
    [STORAGE_KEYS.jornadaSettings]: 'Configurações de Jornada e Horários',
    [STORAGE_KEYS.customHolidays]: 'Feriados Customizados / Loja Fechada',
    [STORAGE_KEYS.deletedNationalHolidays]: 'Feriados Nacionais Removidos',
    [STORAGE_KEYS.protectedDays]: 'Dias Protegidos e Picos do Mês',
    [STORAGE_KEYS.monthGuidelines]: 'Diretrizes Mensais de Cobertura',
    [STORAGE_KEYS.officialSnapshots]: 'Snapshot Oficial da Escala',
    [STORAGE_KEYS.sectionAssignments]: 'Distribuição de Setores da Loja',
    [STORAGE_KEYS.auditLogs]: 'Registros de Auditoria',
  };
  const friendly = labelMap[key] || key;

  return [
    {
      id: `cfg-${key}`,
      empId: '__config__',
      empName: friendly,
      kind: 'config',
      before: 'Versão anterior',
      after: 'Nova versão',
      summary: `${friendly}: parâmetros alterados na planilha remota`,
    },
  ];
}

/**
 * Compara dois snapshots de `Employee[]` e retorna uma lista legível de todas as
 * alterações relevantes (turnos, horários, inclusão/remoção ou status).
 */
export function computeEmployeeSaveDiffs(
  previousEmployees: Employee[] | null | undefined,
  currentEmployees: Employee[] | null | undefined
): SaveChangeItem[] {
  if (!Array.isArray(previousEmployees) || !Array.isArray(currentEmployees)) {
    return [];
  }

  const diffs: SaveChangeItem[] = [];
  const prevById = new Map<string, Employee>();
  const currById = new Map<string, Employee>();

  previousEmployees.forEach(e => prevById.set(e.id, e));
  currentEmployees.forEach(e => currById.set(e.id, e));

  for (const curr of currentEmployees) {
    const prev = prevById.get(curr.id);
    if (!prev) {
      diffs.push({
        id: `emp-add-${curr.id}`,
        empId: curr.id,
        empName: curr.name,
        kind: 'employee',
        before: 'Não cadastrado',
        after: 'Adicionado',
        summary: `${curr.name} foi adicionado(a) à equipe`,
      });
      continue;
    }

    if (prev.status !== curr.status) {
      const beforeStatus = prev.status === 'active' ? 'Ativo' : 'Desativado';
      const afterStatus = curr.status === 'active' ? 'Ativo' : 'Desativado';
      diffs.push({
        id: `status-${curr.id}`,
        empId: curr.id,
        empName: curr.name,
        kind: 'status',
        before: beforeStatus,
        after: afterStatus,
        summary: `${curr.name}: status mudou de ${beforeStatus} para ${afterStatus}`,
      });
    }

    const prevMatricula = (prev.matricula || '').trim();
    const currMatricula = (curr.matricula || '').trim();
    if (prevMatricula !== currMatricula) {
      diffs.push({
        id: `matricula-${curr.id}`,
        empId: curr.id,
        empName: curr.name,
        kind: 'profile',
        before: prevMatricula || '(sem matrícula)',
        after: currMatricula || '(sem matrícula)',
        summary: `${curr.name}: matrícula ${prevMatricula || '(vazio)'} → ${currMatricula || '(vazio)'}`,
      });
    }

    // Férias (ex.: "Erika: férias 16/06/2027 a 15/07/2027 → 19/07/2027 a 17/08/2027")
    const prevVac = prev.vacationStart
      ? `${formatIsoDateShort(prev.vacationStart)}${prev.vacationEnd ? ` a ${formatIsoDateShort(prev.vacationEnd)}` : ''}`
      : '';
    const currVac = curr.vacationStart
      ? `${formatIsoDateShort(curr.vacationStart)}${curr.vacationEnd ? ` a ${formatIsoDateShort(curr.vacationEnd)}` : ''}`
      : '';
    if (prevVac !== currVac) {
      diffs.push({
        id: `vac-${curr.id}`,
        empId: curr.id,
        empName: curr.name,
        kind: 'vacation',
        before: prevVac || '(sem férias)',
        after: currVac || '(sem férias)',
        summary: `${curr.name}: férias ${prevVac || '(nenhuma)'} → ${currVac || '(removidas)'}`,
      });
    }

    // Atestados médicos
    const prevAtList = (prev.atestados || []).map(a => `${formatIsoDateShort(a.start)} a ${formatIsoDateShort(a.end)}`).join(', ')
      || (prev.atestadoStart ? `${formatIsoDateShort(prev.atestadoStart)} a ${formatIsoDateShort(prev.atestadoEnd)}` : '');
    const currAtList = (curr.atestados || []).map(a => `${formatIsoDateShort(a.start)} a ${formatIsoDateShort(a.end)}`).join(', ')
      || (curr.atestadoStart ? `${formatIsoDateShort(curr.atestadoStart)} a ${formatIsoDateShort(curr.atestadoEnd)}` : '');
    if (prevAtList !== currAtList) {
      diffs.push({
        id: `at-${curr.id}`,
        empId: curr.id,
        empName: curr.name,
        kind: 'atestado',
        before: prevAtList || '(nenhum)',
        after: currAtList || '(nenhum)',
        summary: `${curr.name}: atestado ${prevAtList || '(nenhum)'} → ${currAtList || '(removido)'}`,
      });
    }

    // Cargo, Horário Base, Jornada e Folgas Prioritárias (Opção 1 / Opção 2)
    const prevRole = prev.primaryRole || prev.cargo || prev.role || '';
    const currRole = curr.primaryRole || curr.cargo || curr.role || '';
    if (prevRole !== currRole) {
      diffs.push({
        id: `role-${curr.id}`,
        empId: curr.id,
        empName: curr.name,
        kind: 'profile',
        before: prevRole || '(padrão)',
        after: currRole || '(padrão)',
        summary: `${curr.name}: função ${prevRole || '(padrão)'} → ${currRole || '(padrão)'}`,
      });
    }

    if ((prev.workPeriod || '') !== (curr.workPeriod || '')) {
      diffs.push({
        id: `wp-${curr.id}`,
        empId: curr.id,
        empName: curr.name,
        kind: 'profile',
        before: prev.workPeriod || '(padrão)',
        after: curr.workPeriod || '(padrão)',
        summary: `${curr.name}: horário base ${prev.workPeriod || '(padrão)'} → ${curr.workPeriod || '(padrão)'}`,
      });
    }

    const prevPref = [prev.preferredDayOff, prev.preferredDayOff2].filter(Boolean).join(' / ');
    const currPref = [curr.preferredDayOff, curr.preferredDayOff2].filter(Boolean).join(' / ');
    if (prevPref !== currPref) {
      diffs.push({
        id: `pref-${curr.id}`,
        empId: curr.id,
        empName: curr.name,
        kind: 'profile',
        before: prevPref || '(rotativa)',
        after: currPref || '(rotativa)',
        summary: `${curr.name}: folgas prioritárias ${prevPref || '(rotativa)'} → ${currPref || '(rotativa)'}`,
      });
    }

    if ((prev.hiredAt || '') !== (curr.hiredAt || '') || (prev.firedAt || '') !== (curr.firedAt || '')) {
      const prevContract = `${formatIsoDateShort(prev.hiredAt) || '—'} até ${formatIsoDateShort(prev.firedAt) || 'ativo'}`;
      const currContract = `${formatIsoDateShort(curr.hiredAt) || '—'} até ${formatIsoDateShort(curr.firedAt) || 'ativo'}`;
      diffs.push({
        id: `contract-${curr.id}`,
        empId: curr.id,
        empName: curr.name,
        kind: 'profile',
        before: prevContract,
        after: currContract,
        summary: `${curr.name}: vigência ${prevContract} → ${currContract}`,
      });
    }

    const monthKeys = new Set<string>([
      ...Object.keys(prev.shifts || {}),
      ...Object.keys(curr.shifts || {}),
      ...Object.keys(prev.dailyHours || {}),
      ...Object.keys(curr.dailyHours || {}),
    ]);

    const sortedMonths = Array.from(monthKeys).sort();
    for (const monthKey of sortedMonths) {
      const prevShifts = prev.shifts?.[monthKey] || [];
      const currShifts = curr.shifts?.[monthKey] || [];
      const maxShiftLen = Math.max(prevShifts.length, currShifts.length);

      for (let d = 0; d < maxShiftLen; d++) {
        const beforeVal = prevShifts[d] ?? '';
        const afterVal = currShifts[d] ?? '';
        if (beforeVal !== afterVal) {
          const dateLabel = formatDayLabel(monthKey, d);
          diffs.push({
            id: `shift-${curr.id}-${monthKey}-${d}`,
            empId: curr.id,
            empName: curr.name,
            monthKey,
            dayIdx: d,
            dateLabel,
            kind: 'shift',
            before: beforeVal || '(vazio)',
            after: afterVal || '(vazio)',
            summary: `${curr.name} — dia ${dateLabel}: ${formatShiftReadable(beforeVal)} → ${formatShiftReadable(afterVal)}`,
          });
        }
      }

      const prevHours = prev.dailyHours?.[monthKey] || [];
      const currHours = curr.dailyHours?.[monthKey] || [];
      const maxHourLen = Math.max(prevHours.length, currHours.length);

      for (let d = 0; d < maxHourLen; d++) {
        const beforeH = prevHours[d] ?? '';
        const afterH = currHours[d] ?? '';
        if (beforeH !== afterH) {
          const dateLabel = formatDayLabel(monthKey, d);
          diffs.push({
            id: `hour-${curr.id}-${monthKey}-${d}`,
            empId: curr.id,
            empName: curr.name,
            monthKey,
            dayIdx: d,
            dateLabel,
            kind: 'hour',
            before: beforeH || '(padrão)',
            after: afterH || '(padrão)',
            summary: `${curr.name} — dia ${dateLabel} (horário): ${beforeH || '(padrão)'} → ${afterH || '(padrão)'}`,
          });
        }
      }
    }
  }

  for (const prev of previousEmployees) {
    if (!currById.has(prev.id)) {
      diffs.push({
        id: `emp-rem-${prev.id}`,
        empId: prev.id,
        empName: prev.name,
        kind: 'employee',
        before: 'Na equipe',
        after: 'Removido',
        summary: `${prev.name} foi removido(a) da equipe`,
      });
    }
  }

  return diffs;
}

export function loadSaveHistory(): SaveHistoryEntry[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(SAVE_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendSaveHistory(
  changes: SaveChangeItem[],
  source: SaveHistorySource
): SaveHistoryEntry[] {
  const existing = loadSaveHistory();
  if (changes.length === 0) return existing;

  const now = new Date();
  const entry: SaveHistoryEntry = {
    id: `save-${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: formatDateTimeBr(now),
    isoTimestamp: now.toISOString(),
    source,
    changes: changes.slice(0, 120),
  };

  const next = [entry, ...existing].slice(0, MAX_HISTORY_ENTRIES);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(SAVE_HISTORY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignora erro de cota
    }
  }
  return next;
}

export function loadLastSavedEmployeesSnapshot(): Employee[] | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(LAST_SAVED_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function persistLastSavedEmployeesSnapshot(employees: Employee[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(LAST_SAVED_SNAPSHOT_KEY, JSON.stringify(employees));
  } catch {
    // ignora erro de cota
  }
}
