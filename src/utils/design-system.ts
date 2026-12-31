import { EmployeeRole, ShiftType, Employee, normalizeEmployeeRole, normalizeShiftCode } from '../../types';
import { migrateLegacyEmployeeData } from '../services/scheduleMigrationService';

export { normalizeEmployeeRole, normalizeShiftCode, migrateLegacyEmployeeData };
export type { EmployeeRole };

export const EMPLOYEE_ROLES: EmployeeRole[] = [
  'Caixa',
  'Pacote',
  'Vendas',
  'Apoio',
  'Fiscal',
  'Estoque'
];

export interface RoleVisualMeta {
  role: EmployeeRole;
  code: string;
  label: string;
  badgeClass: string;
  pillClass: string;
  textClass: string;
  dotClass: string;
}

/**
 * Identidade Cromática Semântica das 6 Funções Oficiais (WCAG AA/AAA Contraste >= 4.5:1):
 * - Caixa (CX): Família Emerald (Verde Esmeralda)
 * - Vendas (VEND): Família Orange (Laranja)
 * - Pacote (PC): Família Cyan (Ciano)
 * - Apoio (AP): Família Indigo (Índigo)
 * - Fiscal (FISC): Família Purple (Roxo)
 * - Estoque (ESTQ): Família Amber (Âmbar)
 */
export const ROLE_VISUAL_MAP: Record<EmployeeRole, RoleVisualMeta> = {
  Caixa: {
    role: 'Caixa',
    code: 'CX',
    label: 'Caixa',
    badgeClass: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30',
    pillClass: 'bg-emerald-600 text-white',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    dotClass: 'bg-emerald-500',
  },
  Vendas: {
    role: 'Vendas',
    code: 'VEND',
    label: 'Atendente',
    badgeClass: 'bg-orange-500/15 text-orange-800 dark:text-orange-300 border border-orange-500/30',
    pillClass: 'bg-orange-600 text-white',
    textClass: 'text-orange-700 dark:text-orange-400',
    dotClass: 'bg-orange-500',
  },
  Pacote: {
    role: 'Pacote',
    code: 'PC',
    label: 'Pacote',
    badgeClass: 'bg-cyan-500/15 text-cyan-800 dark:text-cyan-300 border border-cyan-500/30',
    pillClass: 'bg-cyan-600 text-white',
    textClass: 'text-cyan-700 dark:text-cyan-400',
    dotClass: 'bg-cyan-500',
  },
  Apoio: {
    role: 'Apoio',
    code: 'AP',
    label: 'Apoio',
    badgeClass: 'bg-indigo-500/15 text-indigo-800 dark:text-indigo-300 border border-indigo-500/30',
    pillClass: 'bg-indigo-600 text-white',
    textClass: 'text-indigo-700 dark:text-indigo-400',
    dotClass: 'bg-indigo-500',
  },
  Fiscal: {
    role: 'Fiscal',
    code: 'FISC',
    label: 'Fiscal',
    badgeClass: 'bg-purple-500/15 text-purple-800 dark:text-purple-300 border border-purple-500/30',
    pillClass: 'bg-purple-600 text-white',
    textClass: 'text-purple-700 dark:text-purple-400',
    dotClass: 'bg-purple-500',
  },
  Estoque: {
    role: 'Estoque',
    code: 'ESTQ',
    label: 'Estoque',
    badgeClass: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30',
    pillClass: 'bg-amber-600 text-white',
    textClass: 'text-amber-700 dark:text-amber-400',
    dotClass: 'bg-amber-500',
  },
};

/**
 * Tokens de Superfícies & Elevação padronizados exclusivamente na família Zinc
 */
export const SURFACE_TOKENS = {
  canvas: 'bg-[var(--color-background)]',
  primary: 'bg-[var(--color-surface)]',
  secondary: 'bg-[var(--color-surface-subtle)]',
  border: 'border-[var(--color-border)]',
  brand: 'bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white',
} as const;

/**
 * Tokens de Espaçamento (múltiplos de 4px: 4/8/12/16/24/32) e Raios (8/12/16px)
 */
export const SPACING_TOKENS = {
  xs: 'gap-1',
  sm: 'gap-2',
  md: 'gap-4',
  lg: 'gap-6',
  xl: 'gap-8',
} as const;

export const RADIUS_TOKENS = {
  sm: 'rounded-lg',
  md: 'rounded-xl',
  lg: 'rounded-2xl',
} as const;

/**
 * Tokens de Tipografia e Ergonomia (escala fixa: badge 11px · meta 12px · corpo 13px · nome 15px · título 18px · herói 24px)
 */
export const TYPOGRAPHY_TOKENS = {
  floor: 'text-[11px]',
  meta: 'text-xs',
  body: 'text-[13px]',
  name: 'text-[15px]',
  title: 'text-lg',
  hero: 'text-2xl',
  tabular: 'tabular-nums',
  touchMobile: 'min-h-[40px] min-w-[40px]',
  touchDesktop: 'min-h-[32px]',
} as const;

export interface ShiftCellStyle {
  bg: string;
  text: string;
  border: string;
  label: string;
  dotColor: string;
}

export const SHIFT_CELL_STYLES: Record<string, ShiftCellStyle> = {
  // Dia do mês vizinho sem escala gerada: nunca presumir trabalho/folga.
  '—': {
    bg: 'bg-[#F7F8FA] dark:bg-zinc-900/50',
    text: 'text-[#5B6774] dark:text-zinc-500 font-semibold',
    border: 'border-dashed border-[#CBD5E1] dark:border-zinc-700',
    label: 'Sem dados do mês vizinho',
    dotColor: 'bg-zinc-300',
  },
  T: {
    bg: 'bg-emerald-50 hover:bg-emerald-100/80 dark:bg-emerald-950/40 dark:hover:bg-emerald-950/60',
    text: 'text-emerald-900 dark:text-emerald-200 font-bold',
    border: 'border-emerald-300 dark:border-emerald-800/80 hover:border-emerald-500',
    label: 'Trabalho Regular',
    dotColor: 'bg-emerald-600',
  },
  // Folga neutra azul-acinzentada: descanso nunca usa vermelho de violação/erro
  F: {
    bg: 'bg-[#EFF3F8] hover:bg-[#E4EBF3] dark:bg-slate-800/80 dark:hover:bg-slate-800',
    text: 'text-[#243242] dark:text-slate-200 font-bold',
    border: 'border-[#CBD5E1] dark:border-slate-600 hover:border-slate-400',
    label: 'Folga Semanal',
    dotColor: 'bg-slate-500',
  },
  FF: {
    bg: 'bg-teal-50 hover:bg-teal-100/80 dark:bg-teal-950/40 dark:hover:bg-teal-950/60',
    text: 'text-teal-900 dark:text-teal-200 font-bold',
    border: 'border-teal-300 dark:border-teal-800/80 hover:border-teal-500',
    label: 'Folga Compensatória (Feriado)',
    dotColor: 'bg-teal-600',
  },
  LF: {
    bg: 'bg-slate-200 hover:bg-slate-300/80 dark:bg-zinc-800 dark:hover:bg-zinc-700/80',
    text: 'text-slate-800 dark:text-zinc-200 font-bold',
    border: 'border-slate-300 dark:border-zinc-700 hover:border-slate-500',
    label: 'Loja Fechada',
    dotColor: 'bg-slate-500',
  },
  // Roxo reservado exclusivamente para Férias (FE)
  FE: {
    bg: 'bg-purple-50 hover:bg-purple-100/80 dark:bg-purple-950/45 dark:hover:bg-purple-950/65',
    text: 'text-purple-900 dark:text-purple-200 font-bold',
    border: 'border-purple-300 dark:border-purple-800/80 hover:border-purple-500',
    label: 'Férias',
    dotColor: 'bg-purple-600',
  },
  AT: {
    bg: 'bg-amber-50 hover:bg-amber-100/80 dark:bg-amber-950/40 dark:hover:bg-amber-950/60',
    text: 'text-amber-900 dark:text-amber-200 font-bold',
    border: 'border-amber-300 dark:border-amber-800/80 hover:border-amber-500',
    label: 'Atestado Médico',
    dotColor: 'bg-amber-600',
  },
  DO: {
    bg: 'bg-sky-50 hover:bg-sky-100/80 dark:bg-sky-950/40 dark:hover:bg-sky-950/60',
    text: 'text-sky-900 dark:text-sky-200 font-bold',
    border: 'border-sky-300 dark:border-sky-800/80 hover:border-sky-500',
    label: 'Folga Aniversário (Day Off)',
    dotColor: 'bg-sky-600',
  },
  C: {
    bg: 'bg-indigo-50 hover:bg-indigo-100/80 dark:bg-indigo-950/40 dark:hover:bg-indigo-950/60',
    text: 'text-indigo-900 dark:text-indigo-200 font-bold',
    border: 'border-indigo-300 dark:border-indigo-800/80 hover:border-indigo-500',
    label: 'Curso Teórico (Aprendiz)',
    dotColor: 'bg-indigo-600',
  },
  'N/A': {
    bg: 'bg-slate-200 dark:bg-zinc-800 bg-[repeating-linear-gradient(-45deg,rgba(71,85,105,0.18)_0px,rgba(71,85,105,0.18)_2.5px,transparent_2.5px,transparent_6px)] dark:bg-[repeating-linear-gradient(-45deg,rgba(255,255,255,0.08)_0px,rgba(255,255,255,0.08)_2.5px,transparent_2.5px,transparent_6px)]',
    text: 'text-slate-800 dark:text-zinc-300 font-bold',
    border: 'border-slate-300 dark:border-zinc-700',
    label: 'Fora do Contrato',
    dotColor: 'bg-slate-400',
  },
};

export function getShiftCellStyle(shift?: string | null): ShiftCellStyle {
  if (!shift) return SHIFT_CELL_STYLES['T'];
  if (shift.startsWith('FF')) return SHIFT_CELL_STYLES['FF'];
  return SHIFT_CELL_STYLES[shift] || SHIFT_CELL_STYLES['T'];
}

/**
 * Sanitiza e normaliza um colaborador individual, convertendo qualquer cargo,
 * sigla ou código tático legado para as 6 funções oficiais.
 */
export function sanitizeEmployeeData(emp: Employee): Employee {
  const canonicalRole = normalizeEmployeeRole(emp.cargo || emp.role);
  
  const sanitizedShifts: Record<string, ShiftType[]> = {};
  if (emp.shifts) {
    for (const [monthKey, monthShifts] of Object.entries(emp.shifts)) {
      if (Array.isArray(monthShifts)) {
        sanitizedShifts[monthKey] = monthShifts.map(s => normalizeShiftCode(s));
      }
    }
  }

  const canonicalPrimary = normalizeEmployeeRole(emp.primaryRole || emp.cargo || emp.role);
  let secondary: 'Caixa' | 'Pacote' | 'Vendas' | 'Apoio' | undefined = undefined;
  if (emp.secondaryRole) {
    const normSec = normalizeEmployeeRole(emp.secondaryRole);
    if (['Caixa', 'Pacote', 'Vendas', 'Apoio'].includes(normSec) && normSec !== canonicalPrimary) {
      secondary = normSec as 'Caixa' | 'Pacote' | 'Vendas' | 'Apoio';
    }
  }

  return {
    ...emp,
    primaryRole: canonicalPrimary,
    secondaryRole: secondary,
    cargo: canonicalPrimary,
    role: canonicalPrimary,
    shifts: sanitizedShifts,
    dailyAssignedRoles: emp.dailyAssignedRoles || {},
  };
}

/**
 * Sanitiza uma lista completa de colaboradores recuperada do localStorage ou da nuvem.
 */
export function sanitizeEmployeesList(employees: Employee[]): Employee[] {
  if (!Array.isArray(employees)) return [];
  return employees.map(sanitizeEmployeeData);
}
