import { Employee } from '../../types';

export type SaveChangeKind = 'shift' | 'hour' | 'status' | 'employee';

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
        kind: 'employee',
        before: prevMatricula || '(sem matrícula)',
        after: currMatricula || '(sem matrícula)',
        summary: `${curr.name}: matrícula atualizada (${prevMatricula || 'vazio'} → ${currMatricula || 'vazio'})`,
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
