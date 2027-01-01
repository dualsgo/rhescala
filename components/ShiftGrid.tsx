import React, { useState, useMemo, useRef, useEffect, useLayoutEffect, useCallback } from 'react';
import { Employee, ShiftType, MonthYear, Holiday, JornadaSettings, ScheduleDiffItem, TacticalDisplayMode, ProtectedDaysConfig, DECISION_REASON_LABELS } from '../types';
import { Icon } from './Icon';
import { SHIFT_HOURS, buildHolidaySet, getNationalHolidays, getShortName, getDefaultHourForDay, DEFAULT_JORNADA_SETTINGS, isEmployeeActiveInMonth, isEmployeeHiddenInMonth, isEmployeeEligibleForMonth, PLACEHOLDER_EMPLOYEE_ID, normalizeProtectedDaysConfig, getTacticalLabel, getTacticalEmoji } from '../constants';
import {
  FIVE_BY_TWO_EFFECTIVE_DATE,
  getEffectiveJornadaOnDate,
  SUNDAY_ONE_BY_ONE_EFFECTIVE_DATE,
  diagnoseEmployeeMonthVisibility,
} from '../src/engine/config/schedule-constants';
import {
  getFiveByTwoWeeksForMonth,
  evaluateEmployeeFiveByTwoWindow,
  FiveByTwoDaySlot,
  EmployeeFiveByTwoEvaluation,
} from '../src/engine/config/five-by-two-weeks';
import {
  getMondayWeekSlotsForMonth,
  mondayWeekStartIdxForDay,
  formatDayMonth,
} from '../src/engine/config/monday-weeks';
import { getShiftClassification, isWorkingShift, resolveEffectiveShift, getPrevMonthWorkStreak, getPrevMonthConsecutive, calculateLunches, calculateDetailedLunches, DetailedLunchAssignment } from '../hooks/useScheduleEngine';
import { countWorkingOnDay, resolveDecisionReason } from '../src/engine/shifts/effective-shift';
import { getEmployeeCycleMetrics, CycleDayMetric } from '../src/engine/audit/schedule-intelligence';
import { evaluateMonthShiftCoverage, DayShiftCoverageEvaluation } from '../src/engine/audit/shift-coverage-audit';
import { OperationalGuideModal } from './OperationalGuideModal';
import { MobileDayScheduleView } from './MobileDayScheduleView';
import { MobileFilterDrawer } from './MobileFilterDrawer';

import { toLocalISODate } from '../src/utils/date';
import { getAtestadoOnDate } from '../src/utils/atestado';
import { SHIFT_CELL_STYLES, getShiftCellStyle } from '../src/utils/design-system';

interface ShiftGridProps {
  employees: Employee[];
  currentMY: MonthYear;
  selectedDayIdx: number;
  today?: Date;
  customHolidays: Holiday[];
  filter: 'all' | 'sunday' | 'holiday' | 'week';
  onSelectDay?: (idx: number) => void;
  onUpdateShift?: (empId: string, dayIdx: number, newShift: ShiftType) => void;
  onUpdateShiftInMonth?: (empId: string, targetMonthKey: string, dayIdx: number, newShift: ShiftType) => void;
  onUpdateShifts?: (updates: { empId: string, dayIdx: number, newShift: ShiftType }[]) => void;
  lfCountsAsRest?: boolean;
  onUpdateEmployeeDailyHour: (empId: string, dayIdx: number, newHour: string) => void;
  onUpdateTacticalPosition: (empId: string, dayIdx: number, newPos: string | null) => void;
  onShareWhatsApp?: (dayIdx: number) => void;
  onResetMonth?: () => void;
  onApplyFolgas?: () => void;
  onSortearDomingo?: () => void;
  onOpenAnalysis?: () => void;
  onShowHolidayManager?: () => void;
  onNextMonth?: () => void;
  onPrevMonth?: () => void;
  monthNotes?: string;
  onUpdateMonthNotes?: (text: string) => void;
  isReadOnly?: boolean;
  isEditable: boolean;
  onToggleEdit?: () => void;
  allowRetroactive?: boolean;
  onToggleRetroactive?: () => void;
  showNotes?: boolean;
  onCloseNotes?: () => void;
  onFilterChange: (f: 'all' | 'sunday' | 'holiday' | 'week') => void;
  jornadaSettings?: JornadaSettings;
  resolvedPositions: Record<string, string>;
  onOpenEmployeeCard: (emp: Employee, tab?: 'mes' | 'atual' | 'pedidos' | 'atestado', initialDate?: string) => void;
  diffs?: ScheduleDiffItem[];
  onOpenPresetForEmployee?: (empId: string) => void;
  tacticalDisplayMode?: TacticalDisplayMode;
  onToggleTacticalDisplayMode?: (mode?: TacticalDisplayMode) => void;
  highlightedEmpId?: string;
  onHighlightEmp?: (empId: string) => void;
  onExportCsv?: () => void;
  contractFilter?: 'all' | 'clt' | 'sazonal';
  onContractFilterChange?: (c: 'all' | 'clt' | 'sazonal') => void;
  onlyWorkingToday?: boolean;
  onToggleOnlyWorkingToday?: () => void;
  selectedGroup?: string | null;
  onSelectedGroupChange?: (g: string | null) => void;
  densityMode?: 'clean' | 'audit';
  onToggleDensityMode?: () => void;
  protectedDaysConfig?: ProtectedDaysConfig;
  onEditEmployee?: (empId: string) => void;
  onToggleHideEmployee?: (empId: string) => void;
  onOpenRefreshModal?: () => void;
  openVisibilityModalSignal?: number;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  lastUndoDescription?: string | null;
  lastRedoDescription?: string | null;
  onManualSave?: () => void;
  isSaving?: boolean;
  isJustSaved?: boolean;
  isCloudPending?: boolean;
  onClearFilters?: () => void;
}

export const ShiftGrid: React.FC<ShiftGridProps> = ({

  employees,
  currentMY,
  selectedDayIdx,
  today = new Date(),
  customHolidays,
  filter,
  onSelectDay = () => {},
  onUpdateShift = () => {},
  onUpdateShiftInMonth,
  onUpdateShifts = () => {},
  lfCountsAsRest,
  onUpdateEmployeeDailyHour,
  onUpdateTacticalPosition,
  monthNotes = '',
  onUpdateMonthNotes = () => {},
  isReadOnly = false,
  isEditable,
  onToggleEdit,
  allowRetroactive = false,
  onToggleRetroactive,
  showNotes = false,
  onCloseNotes = () => {},
  onFilterChange,
  jornadaSettings = DEFAULT_JORNADA_SETTINGS,
  resolvedPositions,
  onOpenEmployeeCard,
  onShareWhatsApp,
  diffs = [],
  onOpenPresetForEmployee,
  tacticalDisplayMode = 'off',
  onToggleTacticalDisplayMode,
  highlightedEmpId,
  onHighlightEmp,
  onExportCsv,
  contractFilter: propContractFilter,
  onContractFilterChange,
  onlyWorkingToday: propOnlyWorkingToday,
  onToggleOnlyWorkingToday,
  selectedGroup: propSelectedGroup,
  onSelectedGroupChange,
  densityMode: propDensityMode,
  onToggleDensityMode,
  protectedDaysConfig,
  onEditEmployee,
  onToggleHideEmployee,
  onOpenRefreshModal,
  openVisibilityModalSignal = 0,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  lastUndoDescription = null,
  lastRedoDescription = null,
  onManualSave,
  isSaving = false,
  isJustSaved = false,
  isCloudPending = false,
  onClearFilters,
}) => {
  const [isSectorCoverageExpanded, setIsSectorCoverageExpanded] = useState(true);
  const monthKey = `${currentMY.year}-${String(currentMY.month + 1).padStart(2, '0')}`;
  const [showVisibilityModal, setShowVisibilityModal] = useState(false);
  const [showFilterPopover, setShowFilterPopover] = useState(false);

  useEffect(() => {
    if (openVisibilityModalSignal > 0) {
      setShowVisibilityModal(true);
    }
  }, [openVisibilityModalSignal]);

  useEffect(() => {
    if (!showFilterPopover) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowFilterPopover(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showFilterPopover]);

  const eligibleEmployeesInMonth = useMemo(() => {
    return employees.filter(e => e.id !== PLACEHOLDER_EMPLOYEE_ID && isEmployeeEligibleForMonth(e, currentMY.year, currentMY.month));
  }, [employees, currentMY.year, currentMY.month]);

  const hiddenEmployeesInMonth = useMemo(() => {
    return eligibleEmployeesInMonth.filter(e => isEmployeeHiddenInMonth(e, monthKey));
  }, [eligibleEmployeesInMonth, monthKey]);

  const outOfScopeEmployeesInMonth = useMemo(() => {
    return employees
      .filter(e => e.id !== PLACEHOLDER_EMPLOYEE_ID && !e.deletedAt && !isEmployeeEligibleForMonth(e, currentMY.year, currentMY.month))
      .map(emp => ({
        emp,
        diagnosis: diagnoseEmployeeMonthVisibility(emp, currentMY.year, currentMY.month),
      }));
  }, [employees, currentMY.year, currentMY.month]);

  const totalNonVisibleCount = hiddenEmployeesInMonth.length + outOfScopeEmployeesInMonth.length;

  const [hasScrolled, setHasScrolled] = useState(false);
  const [isHorizontallyScrolled, setIsHorizontallyScrolled] = useState(false);
  const [internalSelectedGroup, setInternalSelectedGroup] = useState<string | null>(null);
  const selectedGroup = propSelectedGroup !== undefined ? propSelectedGroup : internalSelectedGroup;

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [showLegend, setShowLegend] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);

  const [internalContractFilter, setInternalContractFilter] = useState<'all' | 'clt' | 'sazonal'>('all');
  const contractFilter = propContractFilter !== undefined ? propContractFilter : internalContractFilter;
  const setContractFilter = onContractFilterChange || setInternalContractFilter;

  const [hidePastDays, setHidePastDays] = useState(false);

  const [internalOnlyWorkingToday, setInternalOnlyWorkingToday] = useState(false);
  const onlyWorkingToday = propOnlyWorkingToday !== undefined ? propOnlyWorkingToday : internalOnlyWorkingToday;

  const setSelectedGroup = (group: string | null) => {
    if (onSelectedGroupChange) {
      onSelectedGroupChange(group);
    } else {
      setInternalSelectedGroup(group);
    }
    if (group === 'Folgas/Outros' && onlyWorkingToday) {
      if (onToggleOnlyWorkingToday) onToggleOnlyWorkingToday();
      else setInternalOnlyWorkingToday(false);
    }
  };

  const setOnlyWorkingToday = (val: boolean) => {
    if (val && selectedGroup === 'Folgas/Outros') {
      if (onSelectedGroupChange) onSelectedGroupChange(null);
      else setInternalSelectedGroup(null);
    }
    if (onToggleOnlyWorkingToday) {
      if (val !== onlyWorkingToday) onToggleOnlyWorkingToday();
    } else {
      setInternalOnlyWorkingToday(val);
    }
  };

  const [isCompactMode, setIsCompactMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('rhescala_grid_density_compact') === '1';
    } catch {
      return false;
    }
  });
  const handleToggleCompactMode = useCallback(() => {
    setIsCompactMode(prev => {
      const next = !prev;
      try {
        localStorage.setItem('rhescala_grid_density_compact', next ? '1' : '0');
      } catch {}
      return next;
    });
  }, []);
  const [hoveredColDate, setHoveredColDate] = useState<string | null>(null);
  const [recentlyEditedCellKey, setRecentlyEditedCellKey] = useState<string | null>(null);
  const prevMonthSerialRef = useRef(currentMY.year * 12 + currentMY.month);
  const [monthSlideDir, setMonthSlideDir] = useState<'next' | 'prev' | null>(null);

  useEffect(() => {
    const nextSerial = currentMY.year * 12 + currentMY.month;
    if (nextSerial !== prevMonthSerialRef.current) {
      setMonthSlideDir(nextSerial > prevMonthSerialRef.current ? 'next' : 'prev');
      prevMonthSerialRef.current = nextSerial;
      const t = window.setTimeout(() => setMonthSlideDir(null), 200);
      return () => window.clearTimeout(t);
    }
  }, [currentMY.year, currentMY.month]);

  const markCellEdited = useCallback((key: string) => {
    setRecentlyEditedCellKey(key);
    window.setTimeout(() => {
      setRecentlyEditedCellKey(prev => (prev === key ? null : prev));
    }, 320);
  }, []);
  const [hoveredCell, setHoveredCell] = useState<{
    empName: string;
    dateLabel: string;
    weekday: string;
    shift: string;
    hours?: string;
    lunch?: string;
    cycleText?: string;
    sundayText?: string;
    alertText?: string;
    diffText?: string;
  } | null>(null);
  const [showMoreToolbarMenu, setShowMoreToolbarMenu] = useState(false);
  const [gridLayoutMode, setGridLayoutMode] = useState<'cubes' | 'traditional'>(() => {
    try {
      const saved = localStorage.getItem('rhescala_grid_layout_mode');
      if (saved === 'traditional' || saved === 'cubes') return saved;
    } catch {}
    return 'cubes';
  });

  const [layoutPillStretching, setLayoutPillStretching] = useState(false);
  const handleSetGridLayoutMode = useCallback((mode: 'cubes' | 'traditional') => {
    setGridLayoutMode(prev => {
      if (prev !== mode) {
        setLayoutPillStretching(true);
        window.setTimeout(() => setLayoutPillStretching(false), 180);
      }
      return mode;
    });
    try {
      localStorage.setItem('rhescala_grid_layout_mode', mode);
    } catch {}
  }, []);

  const [menusMinimized, setMenusMinimized] = useState<boolean>(() => {
    try {
      return localStorage.getItem('rhescala_grid_menus_minimized') === '1';
    } catch {
      return false;
    }
  });

  const handleToggleMenusMinimized = useCallback(() => {
    setMenusMinimized(prev => {
      const next = !prev;
      try {
        localStorage.setItem('rhescala_grid_menus_minimized', next ? '1' : '0');
      } catch {}
      return next;
    });
  }, []);

  const [focusSelectedDay, setFocusSelectedDay] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [verifiedEmpIds, setVerifiedEmpIds] = useState<string[]>([]);
  const [previewVerifyEmpId, setPreviewVerifyEmpId] = useState<string | null>(null);
  const [deniedCellKey, setDeniedCellKey] = useState<string | null>(null);
  const [deniedRowEmpId, setDeniedRowEmpId] = useState<string | null>(null);
  const deniedTimerRef = useRef<number | null>(null);
  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());
  const pendingFlipTops = useRef<Map<string, number>>(new Map());

  const triggerDeniedFeedback = useCallback((cellKey: string, lockedEmpId?: string) => {
    if (deniedTimerRef.current) window.clearTimeout(deniedTimerRef.current);
    setDeniedCellKey(cellKey);
    setDeniedRowEmpId(lockedEmpId || null);
    deniedTimerRef.current = window.setTimeout(() => {
      setDeniedCellKey(null);
      setDeniedRowEmpId(null);
    }, 260);
  }, []);

  useEffect(() => {
    return () => {
      if (deniedTimerRef.current) window.clearTimeout(deniedTimerRef.current);
    };
  }, []);

  // Limpa automaticamente as marcações temporárias "OK" ao sair do Modo Editor ou trocar de mês
  useEffect(() => {
    if (!isEditable) {
      setVerifiedEmpIds([]);
      setPreviewVerifyEmpId(null);
    }
  }, [isEditable, monthKey]);

  const verifiedSet = useMemo(() => new Set(verifiedEmpIds), [verifiedEmpIds]);

  const toggleVerifyEmployee = useCallback((empId: string) => {
    pendingFlipTops.current.clear();
    rowRefs.current.forEach((el, id) => {
      pendingFlipTops.current.set(id, el.getBoundingClientRect().top);
    });
    setPreviewVerifyEmpId(null);
    setVerifiedEmpIds(prev =>
      prev.includes(empId) ? prev.filter(id => id !== empId) : [...prev, empId]
    );
  }, []);

  // Continuidade Espacial (FLIP) e Animação Interrompível ao mover linha marcada "OK" para o topo
  useLayoutEffect(() => {
    if (pendingFlipTops.current.size === 0) return;
    const prevTops = new Map<string, number>(pendingFlipTops.current);
    pendingFlipTops.current.clear();

    prevTops.forEach((prevTop, id) => {
      const el = rowRefs.current.get(id);
      if (!el) return;
      const nextTop = el.getBoundingClientRect().top;
      const deltaY = prevTop - nextTop;
      if (Math.abs(deltaY) > 1) {
        el.style.transition = 'none';
        el.style.transform = `translate3d(0, ${deltaY}px, 0)`;
        if (typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(() => {
            el.style.transition = 'transform 240ms var(--ease-ios)';
            el.style.transform = '';
          });
        }
      }
    });
  }, [verifiedEmpIds]);

  const VERIFIED_GROUP_NAME = '✓ Conferidos (OK)';

  const toggleGroupCollapse = useCallback((groupName: string) => {
    setCollapsedGroups(prev => ({
      ...prev,
      [groupName]: !prev[groupName]
    }));
  }, []);

  const currentGroupOrder = useMemo(() => {
    const shiftGroups = ['Abertura', 'Intermediário', 'Fechamento', 'Folgas/Outros'];
    return isEditable && !isReadOnly && verifiedEmpIds.length > 0
      ? [VERIFIED_GROUP_NAME, ...shiftGroups]
      : shiftGroups;
  }, [isEditable, isReadOnly, verifiedEmpIds.length]);

  const areAllGroupsCollapsed = useMemo(() => {
    return currentGroupOrder.length > 0 && currentGroupOrder.every(g => Boolean(collapsedGroups[g]));
  }, [currentGroupOrder, collapsedGroups]);

  const toggleCollapseAllGroups = useCallback(() => {
    if (areAllGroupsCollapsed) {
      setCollapsedGroups({});
    } else {
      const next: Record<string, boolean> = {};
      currentGroupOrder.forEach(g => { next[g] = true; });
      setCollapsedGroups(next);
    }
  }, [areAllGroupsCollapsed, currentGroupOrder]);

  // Modo de Densidade Visual (clean = Visão Limpa [Padrão], audit = Visão de Auditoria Completa)
  const [internalDensityMode, setInternalDensityMode] = useState<'clean' | 'audit'>(() => {
    try {
      const saved = localStorage.getItem('rhescala_cycle_badges_mode');
      if (saved === 'audit' || saved === 'all') return 'audit';
    } catch {}
    return 'clean';
  });

  const densityMode = propDensityMode !== undefined ? propDensityMode : internalDensityMode;
  const handleToggleDensityMode = onToggleDensityMode || (() => {
    setInternalDensityMode(prev => {
      const next = prev === 'clean' ? 'audit' : 'clean';
      try {
        localStorage.setItem('rhescala_cycle_badges_mode', next);
      } catch {}
      return next;
    });
  });

  const legacyCycleMode: 'all' | 'alerts' | 'off' = densityMode === 'audit' ? 'all' : 'alerts';
  const setLegacyCycleMode = () => {
    handleToggleDensityMode();
  };

  // Mobile Redesign States
  const [mobileViewMode, setMobileViewMode] = useState<'daily' | 'table'>('daily');
  const [showMobileFilterDrawer, setShowMobileFilterDrawer] = useState(false);
  const mobileCarouselRef = useRef<HTMLDivElement>(null);

  const isCurrentMonth = currentMY.year === today.getFullYear() && currentMY.month === today.getMonth();
  const todayDayNum = today.getDate();

  // Auto-scroll mobile carousel to selectedDayIdx
  useEffect(() => {
    if (mobileCarouselRef.current) {
      const activeEl = mobileCarouselRef.current.children[selectedDayIdx] as HTMLElement;
      if (activeEl && typeof activeEl.scrollIntoView === 'function') {
        activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      }
    }
  }, [selectedDayIdx]);

  // Count active filters for mobile badge
  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (filter !== 'all') count++;
    if (onlyWorkingToday) count++;
    if (selectedGroup) count++;
    if (contractFilter !== 'all') count++;
    if (hidePastDays) count++;
    return count;
  }, [filter, onlyWorkingToday, selectedGroup, contractFilter, hidePastDays]);

  // Auto-scroll logic to today's day on initial render
  useEffect(() => {
    if (!hasScrolled && isCurrentMonth && !hidePastDays) {
      const todayDay = new Date().getDate();
      if (todayDay > 1) {
        setHasScrolled(true);
        const colWidth = isCompactMode ? 38 : 52;
        const scrollPos = (todayDay - 1) * colWidth;
        
        const timeout = setTimeout(() => {
          if (scrollContainerRef.current) {
            if (typeof scrollContainerRef.current.scrollTo === 'function') {
              scrollContainerRef.current.scrollTo({ left: scrollPos, behavior: 'smooth' });
            } else {
              scrollContainerRef.current.scrollLeft = scrollPos;
            }
          }
        }, 300);
        return () => clearTimeout(timeout);
      }
    }
  }, [currentMY.month, currentMY.year, hidePastDays, isCompactMode]);

  const legendItems = useMemo(() => {
    const baseItems = [
      { code: 'T', label: 'Trabalho Regular (T)', color: 'bg-emerald-600' },
      { code: 'F', label: 'Folga Semanal — Descanso (F)', color: 'bg-slate-400' },
      { code: 'FF', label: 'Folga Feriado (FF)', color: 'bg-teal-600' },
      { code: 'FE', label: 'Férias (FE)', color: 'bg-purple-600' },
      { code: 'DO', label: 'Aniversário / Day Off (DO)', color: 'bg-sky-500' },
      { code: 'C', label: 'Curso Aprendiz (C)', color: 'bg-indigo-600' },
      { code: 'AT', label: 'Atestado Médico (AT)', color: 'bg-amber-500' },
      { code: 'LF', label: 'Loja Fechada (LF)', color: 'bg-slate-600' },
      { code: '1/5..5/5', label: 'Ciclo 5x2 (Modo Auditoria)', color: 'bg-zinc-600' },
      { code: '⚠', label: 'Folga Obrigatória p/ Fechar 5x2', color: 'bg-amber-500' },
      { code: '7º / 1x1!', label: 'Violação Crítica CLT / Domingo', color: 'bg-red-600' },
    ];

    return baseItems;
  }, []);

  const prevWorkStreaks = useMemo(() => {
    return getPrevMonthWorkStreak(employees, currentMY.year, currentMY.month);
  }, [employees, currentMY.year, currentMY.month]);

  const prevMonthConsecs = useMemo(() => {
    return getPrevMonthConsecutive(employees.filter(e => e.status === 'active' && !e.isYoungApprentice), currentMY.year, currentMY.month);
  }, [employees, currentMY.year, currentMY.month]);

  const allHolidays = useMemo(() => {
    return [...getNationalHolidays(currentMY.year), ...customHolidays]
      .filter(h => h.date.startsWith(String(currentMY.year)))
      .filter((h, i, self) => i === self.findIndex(t => t.date === h.date))
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [currentMY.year, customHolidays]);

  const daysInMonth = new Date(currentMY.year, currentMY.month + 1, 0).getDate();
  const safeSelectedDayIdx = Math.min(Math.max(0, selectedDayIdx), Math.max(0, daysInMonth - 1));
  const holidaySet = useMemo(() => buildHolidaySet(currentMY.year, customHolidays), [currentMY.year, customHolidays]);

  const MONTHS_SHORT_LABELS = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'] as const;

  const days = useMemo<FiveByTwoDaySlot[]>(() => {
    return Array.from({ length: daysInMonth }, (_, i) => {
      const date = new Date(currentMY.year, currentMY.month, i + 1);
      const dow = date.getDay();
      const dateStr = `${currentMY.year}-${String(currentMY.month + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`;
      const isHoliday = holidaySet.has(dateStr);
      const holidayObj = allHolidays.find(h => h.date === dateStr);
      return {
        num: i + 1,
        dayIdx: i,
        dow,
        year: currentMY.year,
        month: currentMY.month,
        monthKey,
        shortMonthLabel: MONTHS_SHORT_LABELS[currentMY.month],
        weekday: ['DOM','SEG','TER','QUA','QUI','SEX','SAB'][dow],
        isSunday: dow === 0,
        isHoliday,
        holidayName: holidayObj?.name,
        dateStr,
        isFromPrevMonth: false,
        isFromNextMonth: false,
        isAdjacentMonth: false,
      };
    });
  }, [currentMY.year, currentMY.month, monthKey, daysInMonth, holidaySet, allHolidays]);

  // Semanas completas do calendário (sempre Segunda a Domingo) via fonte única monday-weeks.ts
  const cubeFullWeeks = useMemo<FiveByTwoDaySlot[]>(() => {
    return getMondayWeekSlotsForMonth(currentMY.year, currentMY.month, customHolidays);
  }, [currentMY.year, currentMY.month, customHolidays]);

  // Janelas contínuas de 7 dias do Filtro 5x2 (semanas do ano Seg–Dom a partir de 14/12/2026)
  const fiveByTwoWindows = useMemo(() => {
    return getFiveByTwoWeeksForMonth(currentMY.year, currentMY.month, customHolidays);
  }, [currentMY.year, currentMY.month, customHolidays]);

  const [selected5x2CycleIdx, setSelected5x2CycleIdx] = useState<number | null>(null);
  const [fiveByTwoDisplayMode, setFiveByTwoDisplayMode] = useState<'isolate' | 'highlight'>('highlight');
  const prevFilterFor5x2Ref = useRef(filter);

  const handleSetFiveByTwoDisplayMode = useCallback((mode: 'isolate' | 'highlight') => {
    setFiveByTwoDisplayMode(mode);
    try {
      localStorage.setItem('rhescala_5x2_display_mode', mode);
    } catch {}
  }, []);

  useEffect(() => {
    if (prevFilterFor5x2Ref.current !== 'week' && filter === 'week') {
      setFiveByTwoDisplayMode('highlight');
    }
    prevFilterFor5x2Ref.current = filter;
  }, [filter]);

  useEffect(() => {
    if (fiveByTwoWindows.length === 0) {
      setSelected5x2CycleIdx(null);
      return;
    }
    setSelected5x2CycleIdx(prev => {
      if (prev !== null && fiveByTwoWindows.some(w => w.cycleIndex === prev)) {
        return prev;
      }
      const now = new Date();
      const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const containingToday = fiveByTwoWindows.find(w => todayIso >= w.startDate && todayIso <= w.endDate);
      if (containingToday) return containingToday.cycleIndex;
      const selDate = `${currentMY.year}-${String(currentMY.month + 1).padStart(2, '0')}-${String(safeSelectedDayIdx + 1).padStart(2, '0')}`;
      const containing = fiveByTwoWindows.find(w => selDate >= w.startDate && selDate <= w.endDate);
      return (containing || fiveByTwoWindows[0]).cycleIndex;
    });
  }, [fiveByTwoWindows, currentMY.year, currentMY.month, safeSelectedDayIdx]);

  const active5x2Window = useMemo(() => {
    if (filter !== 'week' || fiveByTwoWindows.length === 0) return null;
    return fiveByTwoWindows.find(w => w.cycleIndex === selected5x2CycleIdx) || fiveByTwoWindows[0];
  }, [filter, fiveByTwoWindows, selected5x2CycleIdx]);

  const active5x2WindowIdxInList = useMemo(() => {
    if (!active5x2Window) return -1;
    return fiveByTwoWindows.findIndex(w => w.cycleIndex === active5x2Window.cycleIndex);
  }, [active5x2Window, fiveByTwoWindows]);

  const handleStep5x2Window = useCallback(
    (delta: -1 | 1) => {
      if (fiveByTwoWindows.length === 0) return;
      const curIdx = active5x2WindowIdxInList >= 0 ? active5x2WindowIdxInList : 0;
      const nextIdx = Math.min(fiveByTwoWindows.length - 1, Math.max(0, curIdx + delta));
      setSelected5x2CycleIdx(fiveByTwoWindows[nextIdx].cycleIndex);
    },
    [fiveByTwoWindows, active5x2WindowIdxInList]
  );

  const handleClickWeekGroupHeader = useCallback(
    (firstDateStr: string) => {
      if (!firstDateStr || fiveByTwoWindows.length === 0) return;
      const matchingWin = fiveByTwoWindows.find(
        w => firstDateStr >= w.startDate && firstDateStr <= w.endDate
      );
      if (!matchingWin) return;

      if (filter === 'week' && active5x2Window && active5x2Window.cycleIndex === matchingWin.cycleIndex) {
        onFilterChange('all');
        return;
      }

      setSelected5x2CycleIdx(matchingWin.cycleIndex);
      if (filter !== 'week') {
        handleSetFiveByTwoDisplayMode('highlight');
        onFilterChange('week');
      }
    },
    [fiveByTwoWindows, filter, active5x2Window, onFilterChange, handleSetFiveByTwoDisplayMode]
  );

  const active5x2DateSet = useMemo(() => {
    return new Set<string>(active5x2Window ? active5x2Window.days.map(d => d.dateStr) : []);
  }, [active5x2Window]);

  const effectiveLayoutMode: 'cubes' | 'traditional' =
    filter === 'week' && fiveByTwoDisplayMode === 'highlight' ? 'traditional' : gridLayoutMode;

  const protectedConfig = useMemo(() => normalizeProtectedDaysConfig(protectedDaysConfig), [protectedDaysConfig]);

  const activeMonthEmployees = useMemo(() => {
    return employees.filter(emp => isEmployeeActiveInMonth(emp, currentMY.year, currentMY.month));
  }, [employees, currentMY.year, currentMY.month]);

  const diffsMap = useMemo(() => {
    const map = new Map<string, ScheduleDiffItem>();
    if (!diffs || diffs.length === 0) return map;
    for (const diff of diffs) {
      map.set(`${diff.empId}_${diff.dayIdx}`, diff);
    }
    return map;
  }, [diffs]);

  const cellMetricsMap = useMemo(() => {
    const map = new Map<string, {
      streak: number;
      currentSunCount: number;
      finalSundayStreak: number;
      isSundayViolation: boolean;
      isSundayWarning: boolean;
    }>();

    const prevAdjacent = filter === 'week'
      ? (active5x2Window ? active5x2Window.days.filter(d => d.isFromPrevMonth) : [])
      : cubeFullWeeks.filter(d => d.isFromPrevMonth);
    const nextAdjacent = filter === 'week'
      ? (active5x2Window ? active5x2Window.days.filter(d => d.isFromNextMonth) : [])
      : cubeFullWeeks.filter(d => d.isFromNextMonth);

    // Se houver dias do mês anterior na janela 5x2 dividida, reconstrói desde o início do mês anterior para continuidade exata
    let timelineDays: FiveByTwoDaySlot[] = days;
    let baseStreaks = prevWorkStreaks;
    let baseSunConsecs = prevMonthConsecs;

    if (prevAdjacent.length > 0) {
      const pYear = prevAdjacent[0].year;
      const pMonth = prevAdjacent[0].month;
      const pKey = prevAdjacent[0].monthKey;
      const pDaysCount = new Date(pYear, pMonth + 1, 0).getDate();
      const pHolSet = buildHolidaySet(pYear, customHolidays);
      const fullPrevDays: FiveByTwoDaySlot[] = Array.from({ length: pDaysCount }, (_, idx) => {
        const dt = new Date(pYear, pMonth, idx + 1);
        const dw = dt.getDay();
        const ds = `${pKey}-${String(idx + 1).padStart(2, '0')}`;
        return {
          num: idx + 1,
          dayIdx: idx,
          dow: dw,
          year: pYear,
          month: pMonth,
          monthKey: pKey,
          shortMonthLabel: MONTHS_SHORT_LABELS[pMonth],
          weekday: ['DOM','SEG','TER','QUA','QUI','SEX','SAB'][dw],
          isSunday: dw === 0,
          isHoliday: pHolSet.has(ds),
          dateStr: ds,
          isFromPrevMonth: true,
          isFromNextMonth: false,
          isAdjacentMonth: true,
        };
      });
      timelineDays = [...fullPrevDays, ...days, ...nextAdjacent];
      baseStreaks = getPrevMonthWorkStreak(employees, pYear, pMonth);
      baseSunConsecs = getPrevMonthConsecutive(
        employees.filter(e => e.status === 'active' && !e.isYoungApprentice),
        pYear,
        pMonth
      );
    } else if (nextAdjacent.length > 0) {
      timelineDays = [...days, ...nextAdjacent];
    }

    for (const emp of activeMonthEmployees) {
      let runningStreak = baseStreaks.get(emp.id) || 0;
      let runningSunCount = baseSunConsecs.get(emp.id) || 0;

      for (let i = 0; i < timelineDays.length; i++) {
        const d = timelineDays[i];
        const checkDate = d.dateStr;
        // Turno efetivo (única fonte de verdade, igual à grade/auditoria):
        // vigência, atestado, férias e aniversário aplicados; dia ausente = 'T'.
        // AT, C e demais ausências NÃO contam como dia trabalhado.
        const s = resolveEffectiveShift(emp, checkDate, d.monthKey, d.dayIdx);

        const isWorking = isWorkingShift(s);
        if (isWorking) {
          runningStreak++;
        } else {
          runningStreak = 0;
        }

        let finalSundayStreak = 0;
        let isSundayViolation = false;
        let isSundayWarning = false;
        const sunBefore = runningSunCount;

        if (d.isSunday && !emp.isYoungApprentice) {
          // Marco zero do 1x1 (20/12/2026): 13/12 não conta.
          if (checkDate === SUNDAY_ONE_BY_ONE_EFFECTIVE_DATE) runningSunCount = 0;
          if (isWorking) {
            finalSundayStreak = sunBefore + 1;
            runningSunCount = finalSundayStreak;
            if (finalSundayStreak >= 3) isSundayViolation = true;
            else if (finalSundayStreak === 2) isSundayWarning = true;
          } else {
            runningSunCount = 0;
          }
        }

        map.set(`${emp.id}_${d.dateStr}`, {
          streak: runningStreak,
          currentSunCount: sunBefore,
          finalSundayStreak,
          isSundayViolation,
          isSundayWarning,
        });
      }
    }

    return map;
  }, [activeMonthEmployees, employees, days, filter, cubeFullWeeks, active5x2Window, customHolidays, prevWorkStreaks, prevMonthConsecs]);

  const todayStr = useMemo(() => toLocalISODate(), [currentMY.month, currentMY.year]);

  const daysRemainingCount = isCurrentMonth ? Math.max(0, daysInMonth - todayDayNum + 1) : 0;

  const filteredDays = useMemo<FiveByTwoDaySlot[]>(() => {
    if (filter === 'week') {
      if (!active5x2Window) return days;
      if (fiveByTwoDisplayMode === 'isolate') {
        return active5x2Window.days;
      }
      const prevAdj = active5x2Window.days.filter(d => d.isFromPrevMonth);
      const nextAdj = active5x2Window.days.filter(d => d.isFromNextMonth);
      return [...prevAdj, ...days, ...nextAdj];
    }

    let result = days;
    if (filter === 'sunday') result = result.filter(d => d.isSunday);
    else if (filter === 'holiday') result = result.filter(d => d.isHoliday);

    if (hidePastDays && isCurrentMonth) {
      const remaining = result.filter(d => d.num >= todayDayNum);
      if (remaining.length > 0) return remaining;
    }
    return result;
  }, [days, filter, active5x2Window, fiveByTwoDisplayMode, hidePastDays, isCurrentMonth, todayDayNum]);

  // Cubos 7D alinhados às segundas-feiras (Seg–Dom), incluindo dias reais do mês vizinho nas pontas
  const cubeDaysPool = useMemo<FiveByTwoDaySlot[]>(() => {
    if (filter !== 'all') return filteredDays;
    if (hidePastDays && isCurrentMonth) {
      const remainingWeeks: FiveByTwoDaySlot[] = [];
      for (let i = 0; i < cubeFullWeeks.length; i += 7) {
        const weekChunk = cubeFullWeeks.slice(i, i + 7);
        if (weekChunk.length === 7 && weekChunk[6].dateStr >= todayStr) {
          remainingWeeks.push(...weekChunk);
        }
      }
      if (remainingWeeks.length >= 7) return remainingWeeks;
    }
    return cubeFullWeeks;
  }, [filter, filteredDays, cubeFullWeeks, hidePastDays, isCurrentMonth, todayStr]);

  const getSnappedCubeStartForDay = useCallback(
    (dayNum: number, pool: FiveByTwoDaySlot[], snapMonday: boolean) => {
      const maxStart = Math.max(0, pool.length - 7);
      const idx = pool.findIndex(d => !d.isAdjacentMonth && d.num === dayNum);
      if (idx === -1) return 0;
      if (snapMonday) {
        return Math.min(Math.floor(idx / 7) * 7, maxStart);
      }
      return Math.min(idx, maxStart);
    },
    []
  );

  const [cubeStartIdx, setCubeStartIdx] = useState<number>(() => {
    if (filter === 'all' && !hidePastDays) {
      return mondayWeekStartIdxForDay(currentMY.year, currentMY.month, safeSelectedDayIdx + 1);
    }
    return getSnappedCubeStartForDay(safeSelectedDayIdx + 1, cubeDaysPool, filter === 'all');
  });

  const maxCubeStart = Math.max(0, cubeDaysPool.length - 7);
  const safeCubeStartIdx = useMemo(() => {
    const clamped = Math.min(Math.max(0, cubeStartIdx), maxCubeStart);
    if (filter === 'all') {
      return Math.min(Math.floor(clamped / 7) * 7, maxCubeStart);
    }
    return clamped;
  }, [cubeStartIdx, maxCubeStart, filter]);

  const prevSelectedDayRef = useRef<{ dayIdx: number; month: number; year: number; filter: string }>({
    dayIdx: safeSelectedDayIdx,
    month: currentMY.month,
    year: currentMY.year,
    filter,
  });

  useEffect(() => {
    const prev = prevSelectedDayRef.current;
    if (
      prev.dayIdx === safeSelectedDayIdx &&
      prev.month === currentMY.month &&
      prev.year === currentMY.year &&
      prev.filter === filter
    ) {
      return;
    }
    const monthChanged = prev.month !== currentMY.month || prev.year !== currentMY.year || prev.filter !== filter;
    prevSelectedDayRef.current = {
      dayIdx: safeSelectedDayIdx,
      month: currentMY.month,
      year: currentMY.year,
      filter,
    };

    const selectedNum = safeSelectedDayIdx + 1;
    const idxInPool = cubeDaysPool.findIndex(d => !d.isAdjacentMonth && d.num === selectedNum);
    if (idxInPool !== -1) {
      if (filter === 'all') {
        const weekMondayStart = Math.min(Math.floor(idxInPool / 7) * 7, maxCubeStart);
        setCubeStartIdx(weekMondayStart);
      } else {
        setCubeStartIdx(prevIdx => {
          const clampedPrev = Math.min(Math.max(0, prevIdx), maxCubeStart);
          if (idxInPool < clampedPrev) return idxInPool;
          if (idxInPool >= clampedPrev + 7) return Math.min(idxInPool, maxCubeStart);
          return clampedPrev;
        });
      }
    } else if (monthChanged) {
      setCubeStartIdx(0);
    }
  }, [safeSelectedDayIdx, currentMY.month, currentMY.year, filter, cubeDaysPool, maxCubeStart]);

  const visibleDays = useMemo<FiveByTwoDaySlot[]>(() => {
    if (filter === 'week') {
      return filteredDays;
    }
    if (effectiveLayoutMode === 'cubes') {
      return cubeDaysPool.slice(safeCubeStartIdx, safeCubeStartIdx + 7);
    }
    return filteredDays;
  }, [filter, effectiveLayoutMode, filteredDays, cubeDaysPool, safeCubeStartIdx]);

  // Identifica dias de Loja Fechada (LF) para destaque visual da coluna inteira
  const closedDayDateSet = useMemo<Set<string>>(() => {
    const closed = new Set<string>();
    visibleDays.forEach(d => {
      let activeCount = 0;
      let lfCount = 0;
      let workingCount = 0;
      for (const emp of activeMonthEmployees) {
        if (d.isAdjacentMonth && !emp.shifts?.[d.monthKey]) continue;
        const s = resolveEffectiveShift(emp, d.dateStr, d.monthKey, d.dayIdx);
        if (s === 'N/A') continue;
        activeCount++;
        if (s === 'LF') lfCount++;
        else if (isWorkingShift(s)) workingCount++;
      }
      if (activeCount > 0 && lfCount > 0 && (workingCount === 0 || lfCount >= Math.ceil(activeCount * 0.5))) {
        closed.add(d.dateStr);
      }
    });
    return closed;
  }, [visibleDays, activeMonthEmployees]);

  // Agrupamento de cabeçalho em dois níveis por semana ISO (ex.: Semana 51, 52 e 53)
  const visibleWeekGroups = useMemo(() => {
    const getISOWeek = (y: number, m: number, d: number) => {
      const dt = new Date(Date.UTC(y, m, d));
      const dayNum = dt.getUTCDay() || 7;
      dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
      const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
      return Math.ceil((((dt.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
    };
    const groups: Array<{ key: string; isoWeek: number; label: string; days: FiveByTwoDaySlot[] }> = [];
    for (const d of visibleDays) {
      const isoWeek = getISOWeek(d.year, d.month, d.num);
      const key = `${d.year}-W${isoWeek}`;
      const last = groups[groups.length - 1];
      if (last && last.isoWeek === isoWeek) {
        last.days.push(d);
      } else {
        groups.push({ key: `${key}-${groups.length}`, isoWeek, label: `Semana ${isoWeek}`, days: [d] });
      }
    }
    return groups;
  }, [visibleDays]);

  const weekStartDateSet = useMemo(() => {
    const s = new Set<string>();
    visibleWeekGroups.forEach((g, idx) => {
      if (idx > 0 && g.days[0]) s.add(g.days[0].dateStr);
    });
    return s;
  }, [visibleWeekGroups]);

  // Mapa de avaliação de cobertura mínima por dia e turno (Abertura / Fechamento / Intermediário / Domingo)
  const dayShiftCoverageMap = useMemo<Map<string, DayShiftCoverageEvaluation>>(() => {
    const evals = evaluateMonthShiftCoverage(employees, currentMY.year, currentMY.month, {
      jornadaSettings,
      minSundayWorkers: jornadaSettings.minSundayWorkers,
      customHolidays,
    });
    return new Map(evals.map(ev => [ev.dateStr, ev]));
  }, [employees, currentMY.year, currentMY.month, jornadaSettings, customHolidays]);

  const dailyDetailedLunchesMap = useMemo(() => {
    const map = new Map<string, DetailedLunchAssignment>();
    visibleDays.forEach(d => {
      const dayIdx = d.dayIdx;
      const dMonthKey = d.monthKey;
      const isSun = d.isSunday;
      const isHol = d.isHoliday;
      const workingInDay = activeMonthEmployees.filter(emp => {
        if (d.isAdjacentMonth && !emp.shifts?.[dMonthKey]) return false;
        // Turno efetivo (única fonte de verdade): atestado/férias/vigência
        // aplicados; C (curso) não é presença na loja, logo não recebe
        // horário de almoço da loja.
        const s = resolveEffectiveShift(emp, d.dateStr, dMonthKey, dayIdx);
        return isWorkingShift(s);
      });
      const detailedLunches = calculateDetailedLunches(workingInDay, isHol, isSun, undefined, jornadaSettings, {
        monthKey: dMonthKey,
        dayIdx,
      });
      detailedLunches.forEach((dl) => {
        map.set(`${dl.employeeId || dl.member?.id}_${d.dateStr}`, dl);
      });
    });
    return map;
  }, [visibleDays, activeMonthEmployees, jornadaSettings]);

  const dailyLunchesMap = useMemo(() => {
    const map = new Map<string, string>();
    dailyDetailedLunchesMap.forEach((dl, key) => {
      if (dl.lunchSlot) map.set(key, dl.lunchSlot);
    });
    return map;
  }, [dailyDetailedLunchesMap]);

  const handleStepCubeDays = useCallback((delta: number) => {
    const step = filter === 'all' ? (delta < 0 ? -7 : 7) : delta;
    setCubeStartIdx(prev => {
      const base = filter === 'all'
        ? Math.min(Math.floor(Math.max(0, prev) / 7) * 7, maxCubeStart)
        : Math.min(Math.max(0, prev), maxCubeStart);
      return Math.min(maxCubeStart, Math.max(0, base + step));
    });
  }, [maxCubeStart, filter]);

  const weekBlocks = useMemo(() => {
    // Blocos = semanas Seg–Dom (com datas reais, ex.: 30/11–06/12 na
    // virada do mês) quando a fonte é o calendário Seg–Dom.
    const blocks: { label: string; startIdx: number; endNum: number; startNum: number }[] = [];
    for (let i = 0; i < cubeDaysPool.length; i += 7) {
      const slice = cubeDaysPool.slice(i, i + 7);
      if (slice.length > 0) {
        const first = slice[0];
        const last = slice[slice.length - 1];
        blocks.push({
          label: first.month === last.month
            ? `${String(first.num).padStart(2, '0')}–${formatDayMonth(last.num, last.month)}`
            : `${formatDayMonth(first.num, first.month)}–${formatDayMonth(last.num, last.month)}`,
          startIdx: Math.min(i, maxCubeStart),
          startNum: first.num,
          endNum: last.num,
        });
      }
    }
    return blocks;
  }, [cubeDaysPool, maxCubeStart]);

  const visibleRangeLabel = visibleDays.length > 0
    ? `${formatDayMonth(visibleDays[0].num, visibleDays[0].month)} a ${formatDayMonth(visibleDays[visibleDays.length - 1].num, visibleDays[visibleDays.length - 1].month)}`
    : '';

  const selectedDayDateStr = days[safeSelectedDayIdx]?.dateStr
    || `${currentMY.year}-${String(currentMY.month + 1).padStart(2, '0')}-${String(safeSelectedDayIdx + 1).padStart(2, '0')}`;

  const displayedEmployees = useMemo(() => {
    let list = employees.filter(e =>
      isEmployeeActiveInMonth(e, currentMY.year, currentMY.month) &&
      (!e.hiredAt || selectedDayDateStr >= e.hiredAt)
    );
    if (contractFilter === 'clt') list = list.filter(e => e.contractType !== 'Sazonal');
    else if (contractFilter === 'sazonal') list = list.filter(e => e.contractType === 'Sazonal');

    if (onlyWorkingToday) {
      list = list.filter(emp => {
        const effectiveShift = resolveEffectiveShift(emp, selectedDayDateStr, monthKey, safeSelectedDayIdx);
        return isWorkingShift(effectiveShift);
      });
    }

    if (selectedGroup) {
      list = list.filter(emp => {
        const isSun = Boolean(days[safeSelectedDayIdx]?.isSunday);
        const isHol = Boolean(days[safeSelectedDayIdx]?.isHoliday);
        const effectiveShift = resolveEffectiveShift(emp, selectedDayDateStr, monthKey, safeSelectedDayIdx);
        const isOff = !isWorkingShift(effectiveShift);
        const hour = (emp.dailyHours[monthKey] || [])[safeSelectedDayIdx] || emp.workPeriod || getDefaultHourForDay(emp, isHol, isSun);
        const classification = getShiftClassification(hour, isSun, jornadaSettings);

        if (selectedGroup === 'Folgas/Outros') return isOff;
        if (isOff) return false;
        return classification === selectedGroup;
      });
    }

    const parseHourStartMinutes = (hourStr: string): number => {
      const m = (hourStr || '').match(/^(\d{1,2})[h:](\d{2})?/);
      if (!m) return 9999;
      return parseInt(m[1], 10) * 60 + parseInt(m[2] || '0', 10);
    };

    const isSunSelected = Boolean(days[safeSelectedDayIdx]?.isSunday);
    const isHolSelected = Boolean(days[safeSelectedDayIdx]?.isHoliday);
    const originalOrder = new Map<string, number>();
    list.forEach((emp, idx) => originalOrder.set(emp.id, idx));

    return list.sort((a, b) => {
      const hourA = (a.dailyHours[monthKey] || [])[safeSelectedDayIdx] || a.workPeriod || getDefaultHourForDay(a, isHolSelected, isSunSelected);
      const hourB = (b.dailyHours[monthKey] || [])[safeSelectedDayIdx] || b.workPeriod || getDefaultHourForDay(b, isHolSelected, isSunSelected);
      const diff = parseHourStartMinutes(hourA) - parseHourStartMinutes(hourB);
      if (diff !== 0) return diff;
      return (originalOrder.get(a.id) ?? 0) - (originalOrder.get(b.id) ?? 0);
    });
  }, [employees, currentMY.year, currentMY.month, contractFilter, onlyWorkingToday, selectedGroup, monthKey, safeSelectedDayIdx, selectedDayDateStr, days, jornadaSettings]);

  const effectiveLfCountsAsRest = Boolean(lfCountsAsRest ?? jornadaSettings?.rulesConfig?.lfCountsAsRest);

  // Métricas centrais A/C: contador x/5 que pausa na 1ª folga,
  // marcador 1ª/2ª folga, alerta de folga obrigatória e domingo 1x1.
  const cycleMetricsByEmp = useMemo(() => {
    const map = new Map<string, Map<string, CycleDayMetric>>();
    for (const emp of activeMonthEmployees) {
      map.set(emp.id, getEmployeeCycleMetrics(emp, currentMY.year, currentMY.month, customHolidays, effectiveLfCountsAsRest));
    }
    return map;
  }, [activeMonthEmployees, currentMY.year, currentMY.month, customHolidays, effectiveLfCountsAsRest]);

  const highlightedWeekWindow = useMemo(() => {
    if (filter === 'week' && active5x2Window) return active5x2Window;
    if (effectiveLayoutMode === 'cubes' && visibleDays.length === 7) {
      return {
        startDate: visibleDays[0].dateStr,
        endDate: visibleDays[6].dateStr,
        days: visibleDays,
      };
    }
    if (fiveByTwoWindows.length === 0) return null;
    const bySelected = fiveByTwoWindows.find(
      w => selectedDayDateStr >= w.startDate && selectedDayDateStr <= w.endDate
    );
    return bySelected || fiveByTwoWindows[0];
  }, [filter, active5x2Window, effectiveLayoutMode, visibleDays, fiveByTwoWindows, selectedDayDateStr]);

  const highlightedWeekDateSet = useMemo(() => {
    return new Set<string>(highlightedWeekWindow ? highlightedWeekWindow.days.map(d => d.dateStr) : []);
  }, [highlightedWeekWindow]);

  // Avaliação 5x2 nativa: funciona automaticamente em Cubos (7d) e na semana
  // vigente (Seg–Dom) em destaque no modo Tradicional, sem depender de Filtro 5x2.
  const activeEvalDays = useMemo<FiveByTwoDaySlot[] | null>(() => {
    return highlightedWeekWindow ? highlightedWeekWindow.days : null;
  }, [highlightedWeekWindow]);

  const fiveByTwoEvalByEmp = useMemo(() => {
    const map = new Map<string, EmployeeFiveByTwoEvaluation>();
    if (!activeEvalDays) return map;
    for (const emp of activeMonthEmployees) {
      map.set(emp.id, evaluateEmployeeFiveByTwoWindow(emp, activeEvalDays, effectiveLfCountsAsRest));
    }
    return map;
  }, [activeEvalDays, activeMonthEmployees, effectiveLfCountsAsRest]);

  const fiveByTwoSummary = useMemo(() => {
    let ok = 0;
    let deficit = 0;
    let surplus = 0;
    if (activeEvalDays) {
      displayedEmployees.forEach(emp => {
        const ev = fiveByTwoEvalByEmp.get(emp.id);
        if (!ev) return;
        if (ev.status === 'ok') ok++;
        else if (ev.status === 'deficit') deficit++;
        else if (ev.status === 'surplus') surplus++;
      });
    }
    return { ok, deficit, surplus };
  }, [activeEvalDays, displayedEmployees, fiveByTwoEvalByEmp]);

  return (
    <div className={`flex flex-col ${menusMinimized ? 'gap-1' : 'gap-1.5'} relative h-full min-h-0`}>
      {/* ============================================================ */}
      {/* MOBILE CONTROLS & HEADER (< lg)                              */}
      {/* ============================================================ */}
      <div className="flex flex-col gap-2 lg:hidden">
        {/* Row 1: Alternador Diário/Tabela + Botão Filtros + WhatsApp */}
        <div className="flex items-center justify-between gap-2 bg-white dark:bg-zinc-900 p-2 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 shadow-sm">
          {/* Alternador Diário vs Tabela */}
          <div className="flex items-center bg-zinc-100 dark:bg-zinc-800 p-0.5 rounded-xl">
            <button
              type="button"
              onClick={() => setMobileViewMode('daily')}
              className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-black uppercase transition-all ${
                mobileViewMode === 'daily'
                  ? 'bg-orange-500 text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <Icon name="view_agenda" className="text-sm" />
              <span>Diário</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileViewMode('table')}
              className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-black uppercase transition-all ${
                mobileViewMode === 'table'
                  ? 'bg-orange-500 text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <Icon name="grid_on" className="text-sm" />
              <span>Tabela</span>
            </button>
          </div>

          {/* Ações Rápidas: WhatsApp do Dia, Salvar CSV e Filtros */}
          <div className="flex items-center gap-1.5">
            {onExportCsv && (
              <button
                type="button"
                onClick={onExportCsv}
                className="p-2 rounded-xl bg-zinc-800 text-white dark:bg-zinc-800 shadow-sm active:scale-95 transition-all"
                title="Salvar Escala Completa em CSV (.csv)"
              >
                <Icon name="table_view" className="text-base text-emerald-400" />
              </button>
            )}

            {!isReadOnly && onShareWhatsApp && (
              <button
                type="button"
                onClick={() => onShareWhatsApp(safeSelectedDayIdx)}
                className="p-2 rounded-xl bg-emerald-600 text-white shadow-sm active:scale-95 transition-all"
                title="Compartilhar Escala do Dia no WhatsApp"
              >
                <Icon name="chat" className="text-base" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowMobileFilterDrawer(true)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all ${
                activeFiltersCount > 0
                  ? 'bg-orange-50 dark:bg-orange-950/40 border-orange-500 text-orange-600 dark:text-orange-400 font-black shadow-sm'
                  : 'bg-zinc-50 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
              }`}
            >
              <Icon name="tune" className="text-sm text-orange-500" />
              <span>Filtros</span>
              {activeFiltersCount > 0 && (
                <span className="w-4 h-4 rounded-full bg-orange-500 text-white text-[11px] font-black flex items-center justify-center">
                  {activeFiltersCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Row 2: Carrossel Horizontal de Dias (1 a 31) */}
        <div 
          ref={mobileCarouselRef}
          className="flex items-center gap-1.5 overflow-x-auto py-1 px-0.5 custom-scrollbar no-scrollbar scroll-smooth"
        >
          {days.map((d, idx) => {
            const isSelected = safeSelectedDayIdx === idx;
            const isToday = isCurrentMonth && (idx + 1) === todayDayNum;
            const isSun = d.isSunday;
            const isHol = d.isHoliday;

            return (
              <button
                key={idx}
                type="button"
                onClick={() => onSelectDay?.(idx)}
                className={`shrink-0 w-11 py-2 rounded-2xl flex flex-col items-center justify-center transition-all relative select-none ${
                  isSelected
                    ? 'bg-gradient-to-b from-orange-500 to-amber-600 text-white shadow-md shadow-orange-500/25 scale-105 font-black z-10'
                    : isToday
                    ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 font-black'
                    : isSun
                    ? 'bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-400 font-bold'
                    : isHol
                    ? 'bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-400 font-bold'
                    : 'bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 font-bold'
                }`}
              >
                <span className={`text-[11px] uppercase tracking-tighter ${isSelected ? 'text-white/90' : 'text-zinc-400 dark:text-zinc-500'}`}>
                  {d.weekday}
                </span>
                <span className="text-sm font-black leading-tight">
                  {idx + 1}
                </span>
                <div className="flex items-center gap-0.5 mt-0.5 h-1.5">
                  {isToday && (
                    <span className={`w-1.5 h-1.5 rounded-full ${isSelected ? 'bg-white' : 'bg-amber-500'}`} />
                  )}
                  {isHol && (
                    <span className={`w-1 h-1 rounded-full ${isSelected ? 'bg-white' : 'bg-rose-500'}`} />
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Top Controls: Barra Contextual do Dia Selecionado (Desktop >= lg) */}
      {menusMinimized ? (
        <div
          data-grid-menus-minimized="true"
          className="hidden lg:flex items-center justify-between gap-2 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-sm px-3 py-1.5 rounded-xl border border-zinc-200/80 dark:border-zinc-800 shadow-xs w-full"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-orange-600 dark:text-orange-400 shrink-0">
              <Icon name="view_week" className="text-sm" />
              <span>Semana (Seg–Dom):</span>
            </span>
            <span className="text-xs font-black text-zinc-900 dark:text-zinc-100 tabular-nums px-2 py-0.5 rounded-lg bg-orange-500/10 border border-orange-500/25 shrink-0">
              {visibleRangeLabel}
            </span>
            {gridLayoutMode === 'cubes' && filter !== 'week' && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleStepCubeDays(-7)}
                  disabled={safeCubeStartIdx === 0}
                  aria-label="Semana anterior"
                  className="p-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 disabled:opacity-40 disabled:pointer-events-none"
                  title="Semana anterior (segunda a domingo)"
                >
                  <Icon name="chevron_left" className="text-xs" />
                </button>
                <button
                  type="button"
                  onClick={() => handleStepCubeDays(7)}
                  disabled={safeCubeStartIdx >= maxCubeStart}
                  aria-label="Próxima semana"
                  className="p-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 disabled:opacity-40 disabled:pointer-events-none"
                  title="Próxima semana (segunda a domingo)"
                >
                  <Icon name="chevron_right" className="text-xs" />
                </button>
                {isCurrentMonth && (
                  <button
                    type="button"
                    onClick={() => {
                      const snapped = getSnappedCubeStartForDay(todayDayNum, cubeDaysPool, filter === 'all');
                      setCubeStartIdx(snapped);
                      onSelectDay(todayDayNum - 1);
                    }}
                    className="px-2 py-0.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[10px] font-black uppercase tracking-wider"
                    title="Voltar para a semana atual (segunda a domingo)"
                  >
                    Semana atual
                  </button>
                )}
              </div>
            )}
                {!isReadOnly && activeEvalDays && (
                  <div className="flex items-center gap-1.5 text-[10px] font-black tabular-nums ml-1">
                    <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                      {fiveByTwoSummary.ok} OK (5x2)
                    </span>
                    {fiveByTwoSummary.deficit > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                        {fiveByTwoSummary.deficit} Falta
                      </span>
                    )}
                    {fiveByTwoSummary.surplus > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                        {fiveByTwoSummary.surplus} Extra
                      </span>
                    )}
                  </div>
                )}
                {filter === 'week' && (
                  <div className="flex items-center gap-1 ml-1">
                    <div className="flex items-center bg-zinc-100 dark:bg-zinc-800 p-0.5 rounded-lg border border-zinc-200 dark:border-zinc-700">
                      <button
                        type="button"
                        onClick={() => handleSetFiveByTwoDisplayMode('highlight')}
                        aria-pressed={fiveByTwoDisplayMode === 'highlight'}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors ${
                          fiveByTwoDisplayMode === 'highlight'
                            ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                            : 'text-zinc-500 dark:text-zinc-400'
                        }`}
                      >
                        Destacar na Grade
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSetFiveByTwoDisplayMode('isolate')}
                        aria-pressed={fiveByTwoDisplayMode === 'isolate'}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors ${
                          fiveByTwoDisplayMode === 'isolate'
                            ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                            : 'text-zinc-500 dark:text-zinc-400'
                        }`}
                      >
                        Somente 7 Dias
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => onFilterChange('all')}
                      aria-label="Sair do Filtro 5x2"
                      title="Sair do recorte 5x2 e voltar ao Mês Todo"
                      className="p-1 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                    >
                      <Icon name="close" className="text-xs" />
                    </button>
                  </div>
                )}
          </div>
          <button
            type="button"
            onClick={handleToggleMenusMinimized}
            aria-expanded={false}
            aria-label="Expandir menus superiores da grade"
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-[11px] font-black uppercase tracking-wider text-zinc-600 dark:text-zinc-300 shrink-0 transition-all"
            title="Expandir os menus superiores da grade"
          >
            <Icon name="expand_more" className="text-sm" />
            <span>Expandir Menus</span>
          </button>
        </div>
      ) : isReadOnly ? (
        <div className="hidden lg:flex flex-col gap-2 w-full">
          <div className="flex items-center justify-between gap-2 bg-white dark:bg-zinc-900 p-2 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 shadow-sm w-full">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/80 text-xs font-black uppercase tracking-wider text-zinc-700 dark:text-zinc-200">
                <span className={`w-2 h-2 rounded-full ${isCurrentMonth && (safeSelectedDayIdx + 1) === todayDayNum ? 'bg-amber-500 animate-pulse' : 'bg-zinc-400'}`} />
                <span>
                  {isCurrentMonth && (safeSelectedDayIdx + 1) === todayDayNum ? 'Hoje' : 'Dia'}: {String(safeSelectedDayIdx + 1).padStart(2, '0')}/{String(currentMY.month + 1).padStart(2, '0')} {days[safeSelectedDayIdx]?.weekday ? `(${days[safeSelectedDayIdx].weekday})` : ''}
                </span>
              </div>
              {filter === 'week' && active5x2Window && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="px-2.5 py-1 rounded-xl bg-orange-500/10 border border-orange-500/30 text-xs font-black text-orange-700 dark:text-orange-300 tabular-nums">
                    Recorte 5x2 • {active5x2Window.label}
                  </span>
                  <div className="flex items-center bg-zinc-100 dark:bg-zinc-800 p-0.5 rounded-xl border border-zinc-200 dark:border-zinc-700">
                    <button
                      type="button"
                      onClick={() => handleSetFiveByTwoDisplayMode('highlight')}
                      aria-pressed={fiveByTwoDisplayMode === 'highlight'}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                        fiveByTwoDisplayMode === 'highlight'
                          ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      Destacar na Grade
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetFiveByTwoDisplayMode('isolate')}
                      aria-pressed={fiveByTwoDisplayMode === 'isolate'}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                        fiveByTwoDisplayMode === 'isolate'
                          ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      Somente 7 Dias
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => onFilterChange('all')}
                    aria-label="Sair do Filtro 5x2"
                    title="Sair do recorte 5x2 e voltar ao Mês Todo"
                    className="w-8 h-8 flex items-center justify-center rounded-xl text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                  >
                    <Icon name="close" className="text-base" />
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              {/* Alternador Cubos (7 Dias) vs Tradicional com Pílula Deslizante Elástica */}
              <div className="relative grid grid-cols-2 items-center bg-zinc-100 dark:bg-zinc-800 p-0.5 rounded-xl border border-zinc-200 dark:border-zinc-700 overflow-hidden">
                <span
                  aria-hidden="true"
                  data-sliding-pill="grid-layout"
                  data-stretching={layoutPillStretching ? 'true' : 'false'}
                  style={{
                    '--pill-x': gridLayoutMode === 'traditional' ? '100%' : '0%',
                    transform: layoutPillStretching
                      ? undefined
                      : `translateX(${gridLayoutMode === 'traditional' ? '100%' : '0%'})`,
                  } as React.CSSProperties}
                  className="sliding-pill pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 w-[calc(50%-2px)] rounded-lg bg-orange-500 shadow-sm"
                />
                <button
                  type="button"
                  onClick={() => handleSetGridLayoutMode('cubes')}
                  aria-pressed={gridLayoutMode === 'cubes'}
                  className={`tactile-press relative z-10 flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-black uppercase tracking-wider whitespace-nowrap ${
                    gridLayoutMode === 'cubes'
                      ? 'text-white'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                  title="Visão em Cubos por semana de calendário (segunda a domingo), com dias do mês vizinho esmaecidos nas pontas"
                >
                  <Icon name="view_module" className="text-xs" />
                  <span>Cubos (7d)</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSetGridLayoutMode('traditional')}
                  aria-pressed={gridLayoutMode === 'traditional'}
                  className={`tactile-press relative z-10 flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-black uppercase tracking-wider whitespace-nowrap ${
                    gridLayoutMode === 'traditional'
                      ? 'text-white'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                  title="Visão Tradicional com todos os dias do mês lado a lado"
                >
                  <Icon name="grid_on" className="text-xs" />
                  <span>Tradicional</span>
                </button>
              </div>
              <button
                type="button"
                onClick={handleToggleMenusMinimized}
                aria-expanded={true}
                aria-label="Minimizar menus superiores da grade"
                className="flex items-center gap-1 px-2 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-[11px] font-black uppercase tracking-wider text-zinc-600 dark:text-zinc-300 transition-all whitespace-nowrap"
                title="Minimizar os dois menus superiores para manter a grade fixa em destaque"
              >
                <Icon name="expand_less" className="text-sm" />
                <span>Minimizar</span>
              </button>
            </div>
          </div>

          {gridLayoutMode === 'cubes' && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 shadow-xs w-full">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-black uppercase tracking-wider text-orange-600 dark:text-orange-400 flex items-center gap-1">
                  <Icon name="date_range" className="text-sm" />
                  <span>Semana (Seg–Dom):</span>
                </span>
                <span className="text-xs font-black text-zinc-800 dark:text-zinc-100 tabular-nums px-2 py-0.5 rounded-lg bg-orange-500/10 border border-orange-500/20">
                  {visibleRangeLabel} (Seg–Dom)
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleStepCubeDays(-7)}
                  disabled={safeCubeStartIdx === 0}
                  className="px-2 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-[11px] font-black text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 disabled:opacity-40 disabled:pointer-events-none transition-all flex items-center gap-0.5"
                  title="Semana anterior (segunda a domingo)"
                >
                  <Icon name="keyboard_double_arrow_left" className="text-xs" />
                  <span>Sem. Ant.</span>
                </button>

                <div className="flex items-center bg-zinc-100 dark:bg-zinc-800/80 p-0.5 rounded-xl border border-zinc-200/70 dark:border-zinc-700/70 mx-1">
                  {weekBlocks.map((b, idx) => {
                    const isBlockActive = safeCubeStartIdx === b.startIdx;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setCubeStartIdx(b.startIdx)}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-black tabular-nums transition-all ${
                          isBlockActive
                            ? 'bg-orange-500 text-white shadow-2xs'
                            : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                        }`}
                        title={`Ir para a semana ${b.label} (Seg–Dom)`}
                      >
                        {b.label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => handleStepCubeDays(7)}
                  disabled={safeCubeStartIdx >= maxCubeStart}
                  className="px-2 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-[11px] font-black text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 disabled:opacity-40 disabled:pointer-events-none transition-all flex items-center gap-0.5"
                  title="Próxima semana (segunda a domingo)"
                >
                  <span>Próx. Sem.</span>
                  <Icon name="keyboard_double_arrow_right" className="text-xs" />
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="hidden lg:flex flex-col gap-1.5">
        {/* Barra da grade contextual, enxuta: Bloco único de edição + Visão/Auditoria/Filtros/Legenda */}
        <div
          data-testid="shiftgrid-single-toolbar"
          className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-xl border border-[#E2E6EC] dark:border-zinc-800 w-full"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Bloco único de Edição junto da grade: Editar + (Salvar / Desfazer / Refazer / Passado só em modo edição) */}
            {!isReadOnly && onToggleEdit && (
              <div
                className={`inline-flex items-center gap-1 rounded-lg border p-0.5 transition-colors ${
                  isEditable
                    ? 'bg-zinc-100 dark:bg-zinc-800/90 border-zinc-300 dark:border-zinc-700'
                    : 'bg-transparent border-transparent p-0'
                }`}
                role="group"
                aria-label="Controles de edição da grade"
              >
                <button
                  type="button"
                  onClick={onToggleEdit}
                  aria-pressed={isEditable}
                  aria-label={isEditable ? 'Modo de Edição Ativo. Clique para bloquear.' : 'Habilitar Modo de Edição da Grade.'}
                  className={`flex items-center gap-1.5 px-2.5 min-h-[36px] rounded-md border text-xs font-semibold transition-colors whitespace-nowrap ${
                    isEditable
                      ? 'bg-zinc-900 dark:bg-zinc-100 border-zinc-900 dark:border-zinc-100 text-white dark:text-zinc-900'
                      : 'bg-white dark:bg-zinc-800 border-[#E2E6EC] dark:border-zinc-700 text-[#17202A] dark:text-zinc-200 hover:bg-[#F7F8FA] dark:hover:bg-zinc-700'
                  }`}
                  title={
                    isEditable
                      ? 'Modo Edição ativo: clique para encerrar edição'
                      : 'Clique para editar turnos e folgas na grade'
                  }
                >
                  <Icon name={isEditable ? 'edit' : 'edit_off'} className="text-sm" />
                  <span>{isEditable ? 'Edição ativa' : 'Editar'}</span>
                </button>

                {isEditable && (
                  <>
                    {onManualSave && (
                      <button
                        type="button"
                        onClick={onManualSave}
                        disabled={isSaving || isCloudPending}
                        aria-label={isSaving ? 'Salvando escala...' : isJustSaved ? 'Escala salva com sucesso' : 'Salvar escala agora (Atalho Ctrl+S)'}
                        className={`tactile-press flex items-center gap-1 px-2.5 min-h-[36px] rounded-md border text-xs font-semibold transition-colors whitespace-nowrap ${
                          isCloudPending
                            ? 'bg-zinc-100 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-400 cursor-not-allowed'
                            : isJustSaved
                            ? 'bg-emerald-600 border-emerald-700 text-white'
                            : isSaving
                            ? 'bg-zinc-200 dark:bg-zinc-700 border-zinc-300 dark:border-zinc-600 text-zinc-700 dark:text-zinc-200'
                            : 'bg-white dark:bg-zinc-900 border-[#E2E6EC] dark:border-zinc-700 text-[#17202A] dark:text-zinc-100 hover:bg-[#F7F8FA] dark:hover:bg-zinc-800'
                        }`}
                        title="Salvar alterações agora (Ctrl+S)"
                      >
                        {isJustSaved ? (
                          <svg className="w-3.5 h-3.5 text-white shrink-0" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                            <path d="M4.5 10.5L8.2 14.2L15.5 6.5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="animate-check-draw" />
                          </svg>
                        ) : (
                          <Icon
                            name={isSaving ? 'sync' : 'save'}
                            className={`text-sm shrink-0 ${isSaving ? 'animate-spin' : ''}`}
                          />
                        )}
                        <span>{isJustSaved ? 'Salvo!' : isSaving ? 'Salvando...' : 'Salvar'}</span>
                      </button>
                    )}

                    {onUndo && (
                      <button
                        type="button"
                        onClick={onUndo}
                        disabled={!canUndo}
                        aria-label={canUndo ? `Desfazer: ${lastUndoDescription || 'última alteração'} (Ctrl+Z)` : 'Nada para desfazer (Ctrl+Z)'}
                        title={canUndo ? `Desfazer: ${lastUndoDescription || 'última alteração'} (Ctrl+Z)` : 'Nada para desfazer (Ctrl+Z)'}
                        className={`flex items-center gap-1 px-2 min-h-[36px] rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                          canUndo
                            ? 'text-[#17202A] dark:text-zinc-200 hover:bg-white dark:hover:bg-zinc-700'
                            : 'text-zinc-400 dark:text-zinc-600 cursor-not-allowed opacity-50'
                        }`}
                      >
                        <Icon name="undo" className="text-sm shrink-0" />
                        <span>Desfazer</span>
                      </button>
                    )}

                    {onRedo && (
                      <button
                        type="button"
                        onClick={onRedo}
                        disabled={!canRedo}
                        aria-label={canRedo ? `Refazer: ${lastRedoDescription || 'alteração'} (Ctrl+Y)` : 'Nada para refazer (Ctrl+Y)'}
                        title={canRedo ? `Refazer: ${lastRedoDescription || 'alteração'} (Ctrl+Y)` : 'Nada para refazer (Ctrl+Y)'}
                        className={`flex items-center gap-1 px-2 min-h-[36px] rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                          canRedo
                            ? 'text-[#17202A] dark:text-zinc-200 hover:bg-white dark:hover:bg-zinc-700'
                            : 'text-zinc-400 dark:text-zinc-600 cursor-not-allowed opacity-50'
                        }`}
                      >
                        <Icon name="redo" className="text-sm shrink-0" />
                        <span>Refazer</span>
                      </button>
                    )}

                    {onToggleRetroactive && (
                      <button
                        type="button"
                        onClick={onToggleRetroactive}
                        aria-pressed={allowRetroactive}
                        className={`flex items-center gap-1 px-2 min-h-[36px] rounded-md border text-xs font-semibold transition-colors whitespace-nowrap ${
                          allowRetroactive
                            ? 'bg-zinc-800 dark:bg-zinc-200 border-zinc-800 dark:border-zinc-200 text-white dark:text-zinc-900'
                            : 'bg-white dark:bg-zinc-900 border-[#E2E6EC] dark:border-zinc-700 text-[#5B6774] dark:text-zinc-400 hover:bg-[#F7F8FA]'
                        }`}
                        title="Permitir editar dias anteriores a hoje"
                      >
                        <Icon name={allowRetroactive ? 'history' : 'history_toggle_off'} className="text-sm" />
                        <span>Passado</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Seletor compacto de semana em Cubos (7d) + placar 5x2 */}
            {gridLayoutMode === 'cubes' && filter !== 'week' && (
              <div className="flex flex-wrap items-center gap-1.5 pl-1.5 ml-0.5 border-l border-[#E2E6EC] dark:border-zinc-800">
                <div className="inline-flex items-center bg-[#F1F4F8] dark:bg-zinc-800/80 p-0.5 rounded-lg border border-[#E2E6EC] dark:border-zinc-700">
                  <button
                    type="button"
                    onClick={() => handleStepCubeDays(-7)}
                    disabled={safeCubeStartIdx === 0}
                    className="min-w-[36px] min-h-[36px] rounded-md text-[#17202A] dark:text-zinc-200 hover:bg-white dark:hover:bg-zinc-700 disabled:opacity-40 disabled:pointer-events-none transition-colors flex items-center justify-center"
                    title="Semana anterior (segunda a domingo)"
                    aria-label="Semana anterior"
                  >
                    <Icon name="chevron_left" className="text-base" />
                    <span className="sr-only">Semana Anterior</span>
                  </button>

                  <select
                    aria-label="Selecionar semana Seg–Dom"
                    value={safeCubeStartIdx}
                    onChange={(e) => setCubeStartIdx(Number(e.target.value))}
                    className="bg-transparent px-1.5 min-h-[28px] text-xs font-semibold tabular-nums text-[#17202A] dark:text-zinc-100 outline-none cursor-pointer"
                  >
                    {weekBlocks.map((b, idx) => (
                      <option key={idx} value={b.startIdx} className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100">
                        {b.startIdx === safeCubeStartIdx ? `${visibleRangeLabel} (Seg–Dom)` : `${b.label} (Seg–Dom)`}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => handleStepCubeDays(7)}
                    disabled={safeCubeStartIdx >= maxCubeStart}
                    className="min-w-[36px] min-h-[36px] rounded-md text-[#17202A] dark:text-zinc-200 hover:bg-white dark:hover:bg-zinc-700 disabled:opacity-40 disabled:pointer-events-none transition-colors flex items-center justify-center"
                    title="Próxima semana (segunda a domingo)"
                    aria-label="Próxima semana"
                  >
                    <span className="sr-only">Próxima Semana</span>
                    <Icon name="chevron_right" className="text-base" />
                  </button>
                </div>

                {activeEvalDays && (
                  <div className="flex items-center gap-1 text-[11px] font-bold tabular-nums">
                    <span
                      className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                      title="Colaboradores com 2 folgas regulares na semana 5x2"
                    >
                      {fiveByTwoSummary.ok} OK
                    </span>
                    {fiveByTwoSummary.deficit > 0 && (
                      <span
                        className="px-2 py-0.5 rounded-md bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800"
                        title="Colaboradores com menos de 2 folgas regulares na semana 5x2"
                      >
                        {fiveByTwoSummary.deficit} Falta
                      </span>
                    )}
                    {fiveByTwoSummary.surplus > 0 && (
                      <span
                        className="px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700"
                        title="Colaboradores com mais de 2 folgas regulares na semana 5x2"
                      >
                        {fiveByTwoSummary.surplus} Extra
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Controles unificados do Recorte 5x2 na 2ª barra (ativados ao clicar no cabeçalho da semana) */}
            {filter === 'week' && (
              <div className="flex flex-wrap items-center gap-1.5 pl-1.5 ml-0.5 border-l border-[#E2E6EC] dark:border-zinc-800">
                {fiveByTwoWindows.length === 0 ? (
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-[#17202A] dark:text-zinc-200">
                      Recorte 5x2 indisponível neste mês
                    </span>
                    <button
                      type="button"
                      onClick={() => onFilterChange('all')}
                      aria-label="Sair do Filtro 5x2"
                      className="px-2.5 min-h-[30px] rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold transition-colors"
                    >
                      Voltar ao mês todo
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="inline-flex items-center gap-0.5 bg-orange-50 dark:bg-orange-950/35 px-1 py-0.5 rounded-lg border border-orange-300/80 dark:border-orange-800/70">
                      <button
                        type="button"
                        onClick={() => handleStep5x2Window(-1)}
                        disabled={active5x2WindowIdxInList <= 0}
                        aria-label="Ciclo 5x2 anterior"
                        title="Semana anterior (Seg–Dom)"
                        className="w-6 h-6 rounded flex items-center justify-center text-orange-700 dark:text-orange-300 hover:bg-orange-200/60 dark:hover:bg-orange-900/50 disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
                      >
                        <Icon name="chevron_left" className="text-sm" />
                      </button>
                      <span className="px-1.5 text-xs font-bold tabular-nums text-orange-800 dark:text-orange-200 whitespace-nowrap">
                        5x2 • {active5x2Window?.label}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleStep5x2Window(1)}
                        disabled={active5x2WindowIdxInList >= fiveByTwoWindows.length - 1}
                        aria-label="Próximo ciclo 5x2"
                        title="Próxima semana (Seg–Dom)"
                        className="w-6 h-6 rounded flex items-center justify-center text-orange-700 dark:text-orange-300 hover:bg-orange-200/60 dark:hover:bg-orange-900/50 disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
                      >
                        <Icon name="chevron_right" className="text-sm" />
                      </button>
                    </div>

                    {active5x2Window?.hasPrevMonthDays && (
                      <span
                        className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700"
                        title="Esta semana 5x2 começou no mês anterior — os dias do mês anterior estão incluídos na visualização"
                      >
                        + Mês Anterior
                      </span>
                    )}
                    {active5x2Window?.hasNextMonthDays && (
                      <span
                        className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700"
                        title="Esta semana 5x2 termina no próximo mês — os dias finais estão incluídos para fechar os 7 dias"
                      >
                        + Próximo Mês
                      </span>
                    )}

                    {!isReadOnly && (
                      <div className="flex items-center gap-1.5 text-xs font-semibold tabular-nums px-2 py-1 rounded-lg bg-[#F7F8FA] dark:bg-zinc-800 border border-[#E2E6EC] dark:border-zinc-700">
                        <span className="text-emerald-700 dark:text-emerald-400">
                          ● {fiveByTwoSummary.ok} OK (2F)
                        </span>
                        <span className="text-zinc-300 dark:text-zinc-600">|</span>
                        <span className="text-red-600 dark:text-red-400">
                          ● {fiveByTwoSummary.deficit} Falta (&lt;2F)
                        </span>
                        {fiveByTwoSummary.surplus > 0 && (
                          <>
                            <span className="text-zinc-300 dark:text-zinc-600">|</span>
                            <span className="text-zinc-700 dark:text-zinc-300">
                              ● {fiveByTwoSummary.surplus} Extra (3+F)
                            </span>
                          </>
                        )}
                      </div>
                    )}

                    <div className="flex items-center bg-[#F1F4F8] dark:bg-zinc-800 p-0.5 rounded-lg border border-[#E2E6EC] dark:border-zinc-700">
                      <button
                        type="button"
                        onClick={() => handleSetFiveByTwoDisplayMode('highlight')}
                        aria-pressed={fiveByTwoDisplayMode === 'highlight'}
                        className={`flex items-center gap-1 px-2 min-h-[28px] rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          fiveByTwoDisplayMode === 'highlight'
                            ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                            : 'text-[#5B6774] dark:text-zinc-400 hover:text-[#17202A] dark:hover:text-zinc-200'
                        }`}
                      >
                        <Icon name="select_all" className="text-xs" />
                        <span>Destacar na Grade</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSetFiveByTwoDisplayMode('isolate')}
                        aria-pressed={fiveByTwoDisplayMode === 'isolate'}
                        className={`flex items-center gap-1 px-2 min-h-[28px] rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          fiveByTwoDisplayMode === 'isolate'
                            ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                            : 'text-[#5B6774] dark:text-zinc-400 hover:text-[#17202A] dark:hover:text-zinc-200'
                        }`}
                      >
                        <Icon name="filter_alt" className="text-xs" />
                        <span>Somente 7 Dias</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => onFilterChange('all')}
                      className="w-8 h-8 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-[#5B6774] hover:text-[#17202A] dark:hover:text-zinc-100 hover:bg-[#F7F8FA] dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                      title="Sair do recorte 5x2 e voltar ao Mês Todo"
                      aria-label="Sair do Filtro 5x2"
                    >
                      <Icon name="close" className="text-base" />
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Visão: Cubos 7d | Tradicional */}
            <div className="relative grid grid-cols-2 items-center bg-[#F1F4F8] dark:bg-zinc-800 p-0.5 rounded-lg border border-[#E2E6EC] dark:border-zinc-700 overflow-hidden">
              <span
                aria-hidden="true"
                data-sliding-pill="grid-layout"
                data-stretching={layoutPillStretching ? 'true' : 'false'}
                style={{
                  '--pill-x': gridLayoutMode === 'traditional' ? '100%' : '0%',
                  transform: layoutPillStretching
                    ? undefined
                    : `translateX(${gridLayoutMode === 'traditional' ? '100%' : '0%'})`,
                } as React.CSSProperties}
                className="sliding-pill pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 w-[calc(50%-2px)] rounded-md bg-zinc-900 dark:bg-zinc-100"
              />
              <button
                type="button"
                onClick={() => handleSetGridLayoutMode('cubes')}
                aria-pressed={gridLayoutMode === 'cubes'}
                className={`tactile-press relative z-10 flex items-center justify-center gap-1 px-2.5 min-h-[30px] rounded-md text-xs font-semibold whitespace-nowrap ${
                  gridLayoutMode === 'cubes'
                    ? 'text-white dark:text-zinc-900'
                    : 'text-[#5B6774] dark:text-zinc-400 hover:text-[#17202A] dark:hover:text-zinc-200'
                }`}
                title="Visão por semana Seg–Dom em cubos de 7 dias"
              >
                <Icon name="view_module" className="text-xs" />
                <span>Cubos 7d</span>
              </button>
              <button
                type="button"
                onClick={() => handleSetGridLayoutMode('traditional')}
                aria-pressed={gridLayoutMode === 'traditional'}
                className={`tactile-press relative z-10 flex items-center justify-center gap-1 px-2.5 min-h-[30px] rounded-md text-xs font-semibold whitespace-nowrap ${
                  gridLayoutMode === 'traditional'
                    ? 'text-white dark:text-zinc-900'
                    : 'text-[#5B6774] dark:text-zinc-400 hover:text-[#17202A] dark:hover:text-zinc-200'
                }`}
                title="Visão mensal completa com todos os dias lado a lado"
              >
                <Icon name="grid_on" className="text-xs" />
                <span>Tradicional</span>
              </button>
            </div>

            {/* Botão do Menu Lateral Recolhível (Filtros, Auditoria, Densidade e Legenda) */}
            <button
              type="button"
              onClick={() => setShowFilterPopover(prev => !prev)}
              aria-expanded={showFilterPopover}
              aria-haspopup="dialog"
              aria-label={`Filtros da Grade${activeFiltersCount > 0 ? ` (${activeFiltersCount} ativo${activeFiltersCount === 1 ? '' : 's'})` : ''}`}
              className={`flex items-center gap-1.5 px-2.5 min-h-[36px] rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                showFilterPopover || activeFiltersCount > 0
                  ? 'bg-zinc-900 dark:bg-zinc-100 border-zinc-900 dark:border-zinc-100 text-white dark:text-zinc-900'
                  : 'bg-white dark:bg-zinc-800 border-[#E2E6EC] dark:border-zinc-700 text-[#5B6774] dark:text-zinc-300 hover:text-[#17202A] hover:bg-[#F7F8FA]'
              }`}
              title="Abrir painel lateral recolhível (Filtros, Auditoria, Densidade e Legenda)"
            >
              <Icon name={showFilterPopover ? 'right_panel_close' : 'right_panel_open'} className="text-sm shrink-0" />
              <span>Filtros e opções</span>
              {activeFiltersCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-white/20 dark:bg-zinc-900/20 text-[11px] font-bold tabular-nums">
                  {activeFiltersCount}
                </span>
              )}
            </button>

            {/* Recolher barra */}
            <button
              type="button"
              onClick={handleToggleMenusMinimized}
              aria-expanded={true}
              aria-label="Minimizar menus superiores da grade"
              className="flex items-center gap-1 px-2 min-h-[32px] rounded-lg border border-[#E2E6EC] dark:border-zinc-700 bg-[#F7F8FA] dark:bg-zinc-800 hover:bg-[#EFF3F8] dark:hover:bg-zinc-700 text-xs font-medium text-[#5B6774] dark:text-zinc-300 transition-colors whitespace-nowrap"
              title="Recolher barra de controles para ampliar a área útil da tabela"
            >
              <Icon name="expand_less" className="text-sm" />
              <span>Recolher</span>
            </button>
          </div>
        </div>

        {/* Linha 2: Barra de Filtros (Oculta no Desktop - agora unificada no menu superior) */}
        <div className="hidden">
          {/* Lado Esquerdo: Filtros de Equipe e Presença */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Filtro: Presença Diária */}
            <button
              type="button"
              onClick={() => setOnlyWorkingToday(!onlyWorkingToday)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-[11px] font-black uppercase tracking-wider transition-all shadow-sm whitespace-nowrap ${
                onlyWorkingToday 
                  ? 'bg-emerald-600 border-emerald-600 text-white shadow-emerald-500/20' 
                  : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-50'
              }`}
              title="Filtrar apenas colaboradores escalados para trabalhar no dia selecionado"
            >
              <Icon name={onlyWorkingToday ? 'check_circle' : 'person_pin_circle'} className="text-xs" />
              <span>{onlyWorkingToday ? 'Apenas Escalados Hoje' : 'Quem Trabalha Hoje'}</span>
            </button>

            {/* Filtro: Turno do Colaborador */}
            <div className="flex items-center bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-0.5 rounded-xl shadow-sm shrink-0 overflow-x-auto custom-scrollbar">
              <button 
                type="button"
                onClick={() => setSelectedGroup(null)}
                className={`px-2 py-1 rounded-lg text-[11px] font-black uppercase tracking-wider transition-all whitespace-nowrap ${
                  !selectedGroup ? 'bg-orange-500 text-white shadow-sm' : 'text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                Todos os Turnos
              </button>
              {['Abertura', 'Fechamento', 'Folgas/Outros'].map(group => (
                <button 
                  type="button"
                  key={group}
                  onClick={() => setSelectedGroup(group)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-black uppercase tracking-wider transition-all whitespace-nowrap ${
                    selectedGroup === group ? 'bg-orange-500 text-white shadow-sm' : 'text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200'
                  }`}
                >
                  {group.split('/')[0]}
                </button>
              ))}
            </div>

            {/* Filtro: Tipo de Contrato */}
            <div className="flex items-center bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-0.5 rounded-xl shadow-sm shrink-0">
              {[
                { id: 'all', label: 'Todos' },
                { id: 'clt', label: 'CLT' },
                { id: 'sazonal', label: 'Sazonais' }
              ].map(f => (
                <button
                  type="button"
                  key={f.id}
                  onClick={() => setContractFilter(f.id as any)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-black uppercase tracking-wider transition-all whitespace-nowrap ${
                    contractFilter === f.id 
                      ? 'bg-orange-500 text-white shadow-sm' 
                      : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Lado Direito: Filtro de Período da Grade */}
          <div className="flex items-center bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-0.5 rounded-xl shadow-sm shrink-0">
            {[
              { id: 'all', label: 'Mês Completo', short: 'Mês' },
              { id: 'sunday', label: 'Domingos', short: 'Dom' },
              { id: 'holiday', label: 'Feriados', short: 'Fer' }
            ].map(f => (
              <button
                type="button"
                key={f.id}
                onClick={() => onFilterChange(f.id as any)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black uppercase tracking-wider transition-all whitespace-nowrap ${
                  filter === f.id 
                    ? 'bg-orange-500 text-white shadow-sm' 
                    : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                }`}
              >
                <span className="hidden sm:inline">{f.label}</span>
                <span className="inline sm:hidden">{f.short}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Linha 3: Legenda Retrátil com Animação Suave */}
        {showLegend && (
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-3.5 py-2 rounded-xl shadow-sm animate-in fade-in slide-in-from-top-1 duration-150 w-full">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              {legendItems.map(item => (
                <div key={item.code} className="flex items-center gap-1.5">
                  <div className={`w-2.5 h-2.5 rounded-full ${item.color}`} />
                  <span className="text-[11px] font-bold text-zinc-700 dark:text-zinc-300 tracking-tight whitespace-nowrap">{item.label}</span>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-1 text-[11px] font-medium text-zinc-400 dark:text-zinc-500 ml-auto select-none">
              <Icon name="touch_app" className="text-orange-400 text-xs" />
              <span>Toque no nome do colaborador para ver detalhes</span>
            </div>
          </div>
        )}
      </div>
      )}

      {/* Mobile Day Schedule View (< lg) */}
      <div className="lg:hidden">
        {mobileViewMode === 'daily' && (
          <MobileDayScheduleView
            employees={displayedEmployees}
            allEmployees={employees}
            jornadaSettings={jornadaSettings}
            currentMY={currentMY}
            selectedDayIdx={safeSelectedDayIdx}
            monthKey={monthKey}
            isHoliday={days[safeSelectedDayIdx]?.isHoliday || false}
            holidayName={days[safeSelectedDayIdx]?.holidayName}
            isSunday={days[safeSelectedDayIdx]?.isSunday || false}
            resolvedPositions={resolvedPositions}
            tacticalDisplayMode={tacticalDisplayMode}
            isReadOnly={Boolean(isReadOnly)}
            highlightedEmpId={highlightedEmpId}
            onUpdateShift={onUpdateShift || (() => {})}
            onUpdateEmployeeDailyHour={onUpdateEmployeeDailyHour}
            onUpdateTacticalPosition={(empId, dayIdx, pos) => onUpdateTacticalPosition(empId, dayIdx, pos)}
            onOpenEmployeeCard={onOpenEmployeeCard}
            onToggleHideEmployee={onToggleHideEmployee}
            diffs={diffs}
          />
        )}
      </div>

      {/* Grid Container + Painel Lateral Recolhível */}
      <div className={`flex-1 min-h-0 flex gap-2 relative ${
        mobileViewMode === 'daily' ? 'hidden lg:flex' : 'flex'
      }`}>
      <div className="bg-white dark:bg-zinc-950 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-xl overflow-hidden flex-1 min-h-0 flex flex-col min-w-0 relative">
        <div 
          ref={scrollContainerRef}
          data-scrolled-x={isHorizontallyScrolled ? 'true' : 'false'}
          className="overflow-auto custom-scrollbar flex-1 min-h-0"
          onScroll={(e) => {
            const sl = e.currentTarget.scrollLeft;
            if (!hasScrolled && sl > 10) setHasScrolled(true);
            const nextScrolled = sl > 4;
            if (nextScrolled !== isHorizontallyScrolled) setIsHorizontallyScrolled(nextScrolled);
          }}
        >
          <table
            key={monthKey}
            className={`w-full border-separate border-spacing-0 ${
              monthSlideDir === 'next' ? 'animate-month-next' : monthSlideDir === 'prev' ? 'animate-month-prev' : ''
            }`}
            onMouseLeave={() => {
              setHoveredColDate(null);
              setHoveredCell(null);
            }}
          >
            <thead className="sticky top-0 z-40 bg-zinc-50 dark:bg-zinc-900 shadow-[0_4px_12px_-2px_rgba(0,0,0,0.08)] dark:shadow-[0_4px_12px_-2px_rgba(0,0,0,0.45)]">
              {/* Nível 1 do Cabeçalho: Agrupamento por Semana ISO (Semana 51, 52, 53...) */}
              <tr data-testid="week-group-header-row" className="bg-zinc-100/90 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800">
                <td className="sticky-scroll-shadow sticky left-0 z-50 bg-zinc-100 dark:bg-zinc-900 border-b border-r border-zinc-200 dark:border-zinc-800 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 w-[240px] min-w-[240px] max-w-[240px]">
                  Semanas (Seg–Dom)
                </td>
                {visibleWeekGroups.map((grp, grpIdx) => {
                  const firstDayStr = grp.days[0]?.dateStr || '';
                  const matchingWin = firstDayStr
                    ? fiveByTwoWindows.find(w => firstDayStr >= w.startDate && firstDayStr <= w.endDate)
                    : undefined;
                  const isWeekActiveIn5x2 = Boolean(
                    filter === 'week' &&
                      active5x2Window &&
                      matchingWin &&
                      active5x2Window.cycleIndex === matchingWin.cycleIndex
                  );

                  return (
                    <td
                      key={grp.key}
                      colSpan={grp.days.length}
                      data-week-group={grp.isoWeek}
                      data-week-active={isWeekActiveIn5x2 ? 'true' : undefined}
                      role="button"
                      tabIndex={0}
                      aria-pressed={isWeekActiveIn5x2}
                      onClick={() => handleClickWeekGroupHeader(firstDayStr)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleClickWeekGroupHeader(firstDayStr);
                        }
                      }}
                      title={
                        isWeekActiveIn5x2
                          ? `${grp.label}${matchingWin ? ` (${matchingWin.label})` : ''} em destaque 5x2 — clique para voltar ao mês todo`
                          : `Destacar ${grp.label}${matchingWin ? ` (${matchingWin.label})` : ''} no Recorte 5x2`
                      }
                      className={`py-1 px-2 text-center text-[11px] font-bold tracking-tight border-b border-zinc-200 dark:border-zinc-800 cursor-pointer select-none transition-colors ${
                        grpIdx > 0 ? 'border-l-2 border-l-zinc-300 dark:border-l-zinc-700' : ''
                      } ${
                        isWeekActiveIn5x2
                          ? 'bg-orange-500 text-white dark:bg-orange-500 dark:text-white shadow-2xs'
                          : `${
                              grpIdx % 2 === 1
                                ? 'bg-zinc-200/45 dark:bg-zinc-800/60'
                                : 'bg-zinc-100/80 dark:bg-zinc-900'
                            } text-zinc-700 dark:text-zinc-200 hover:bg-orange-100/80 hover:text-orange-700 dark:hover:bg-orange-950/50 dark:hover:text-orange-300`
                      }`}
                    >
                      {grp.label}
                    </td>
                  );
                })}
              </tr>
              <tr className="bg-zinc-50 dark:bg-zinc-900">
                <th className="sticky-scroll-shadow sticky left-0 z-50 bg-zinc-50 dark:bg-zinc-900 border-b border-r border-zinc-200 dark:border-zinc-800 py-1.5 px-3 text-left w-[240px] min-w-[240px] max-w-[240px]">
                  <div className="flex flex-col justify-center gap-1 min-h-[44px]">
                    {/* Linha 1: Título e Visibilidade de Ocultos */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[11px] font-black text-zinc-400 uppercase tracking-wider truncate">Colaborador</span>
                        {!isReadOnly && onToggleHideEmployee && hiddenEmployeesInMonth.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setShowVisibilityModal(true)}
                            className="p-0.5 px-1 rounded-md transition-colors flex items-center gap-1 text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50"
                            title={`${hiddenEmployeesInMonth.length} colaborador(es) oculto(s) neste mês. Clique para gerenciar visibilidade.`}
                            aria-label="Gerenciar visibilidade de colaboradores na grade"
                          >
                            <Icon name="visibility_off" className="text-[11px]" />
                            <span className="text-[10px] font-black">
                              {hiddenEmployeesInMonth.length}
                            </span>
                          </button>
                        )}
                      </div>

                      {!isReadOnly && onToggleHideEmployee && hiddenEmployeesInMonth.length === 0 && (
                        <button
                          type="button"
                          onClick={() => setShowVisibilityModal(true)}
                          className="p-1 rounded-md transition-colors text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                          title="Gerenciar visibilidade de colaboradores neste mês"
                          aria-label="Gerenciar visibilidade de colaboradores na grade"
                        >
                          <Icon name="visibility" className="text-xs" />
                        </button>
                      )}
                    </div>

                    {/* Linha 2: Controles da Grade (Recolher + Indicador Por Turno) */}
                    <div className="flex items-center justify-between gap-1 pt-0.5 border-t border-zinc-200/60 dark:border-zinc-800/60">
                      <button
                        type="button"
                        onClick={toggleCollapseAllGroups}
                        className="text-[10px] font-bold text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200 flex items-center gap-1 cursor-pointer transition-colors"
                        title={areAllGroupsCollapsed ? "Expandir todos os grupos" : "Recolher todos os grupos"}
                        aria-label={areAllGroupsCollapsed ? "Expandir todos os grupos" : "Recolher todos os grupos"}
                      >
                        <Icon name={areAllGroupsCollapsed ? "unfold_more" : "unfold_less"} className="text-xs shrink-0" />
                        <span>{areAllGroupsCollapsed ? "Expandir" : "Recolher"}</span>
                      </button>

                      <span
                        className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-orange-50 dark:bg-orange-950/50 text-orange-600 dark:text-orange-400 shrink-0 select-none"
                        title="Colaboradores agrupados por turno"
                      >
                        Por Turno
                      </span>
                    </div>

                    {/* Linha 3 (Modo Cubos): Navegação Rápida de 7 Dias no Cabeçalho */}
                    {effectiveLayoutMode === 'cubes' && filter !== 'week' && (
                      <div className="flex items-center justify-between gap-1 pt-1 border-t border-zinc-200/60 dark:border-zinc-800/60">
                        <button
                          type="button"
                          onClick={() => handleStepCubeDays(-7)}
                          disabled={safeCubeStartIdx === 0}
                          className="px-1.5 py-0.5 rounded bg-zinc-200/70 dark:bg-zinc-800 text-[10px] font-black text-zinc-700 dark:text-zinc-300 hover:bg-orange-500 hover:text-white disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
                          title="Semana anterior (segunda a domingo)"
                        >
                          « 7d
                        </button>
                        <span className="text-[10px] font-black text-orange-600 dark:text-orange-400 tabular-nums">
                          {visibleRangeLabel}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleStepCubeDays(7)}
                          disabled={safeCubeStartIdx >= maxCubeStart}
                          className="px-1.5 py-0.5 rounded bg-zinc-200/70 dark:bg-zinc-800 text-[10px] font-black text-zinc-700 dark:text-zinc-300 hover:bg-orange-500 hover:text-white disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
                          title="Próxima semana (segunda a domingo)"
                        >
                          7d »
                        </button>
                      </div>
                    )}
                  </div>
                </th>
                {visibleDays.map(d => {
                  const dayIdx = d.dayIdx;
                  const dMonthKey = d.monthKey;
                  // Total do dia contado a partir da MESMA população das linhas
                  // exibidas (`displayedEmployees`) e do MESMO turno efetivo das
                  // células (`countWorkingOnDay`): antes o cabeçalho contava todos
                  // os `employees` (incluindo quem a grade nem exibe no dia
                  // selecionado, ex.: admitido depois do dia selecionado) e o
                  // rodapé contava só os exibidos — por isso T:1 no dia 25/12
                  // sem nenhuma célula T visível, e totais divergentes.
                  // Dia do mês vizinho: conta só quem tem escala daquele
                  // mês (sem presumir trabalho de quem não tem dado) e
                  // nunca entra nos totais do mês exibido.
                  const headerPool = d.isAdjacentMonth
                    ? displayedEmployees.filter(emp => Boolean(emp.shifts?.[dMonthKey]))
                    : displayedEmployees;
                  const stats = {
                    total: countWorkingOnDay(headerPool, d.year, d.month, dayIdx),
                    hasData: !d.isAdjacentMonth || headerPool.length > 0,
                  };

                  const isSelected = !d.isAdjacentMonth && safeSelectedDayIdx === dayIdx;
                  const todayStr = toLocalISODate();
                  const isToday = d.dateStr === todayStr;
                  const isWeekend = d.isSunday || d.weekday === 'SÁB' || d.weekday === 'SAB' || d.weekday === 'DOM';
                  const isStoreClosed = closedDayDateSet.has(d.dateStr);
                  const isProtected = !d.isAdjacentMonth && Boolean(protectedConfig && protectedConfig[d.num]);
                  const isPast = d.dateStr < todayStr;
                  const pastDimInnerClass = filter !== 'week' && isPast && !isSelected && (!isEditable || !allowRetroactive) ? 'opacity-45 grayscale select-none' : '';
                  const in5x2Win = Boolean(highlightedWeekWindow && highlightedWeekDateSet.has(d.dateStr));
                  const is5x2Start = Boolean(highlightedWeekWindow && d.dateStr === highlightedWeekWindow.startDate);
                  const is5x2End = Boolean(highlightedWeekWindow && d.dateStr === highlightedWeekWindow.endDate);
                  const non5x2DimInnerClass = filter === 'week' && fiveByTwoDisplayMode === 'highlight' && active5x2Window && !in5x2Win
                    ? 'opacity-45 hover:opacity-95 transition-opacity'
                    : '';
                  const focusHighlight = isSelected ? 'bg-orange-50 dark:bg-orange-950 ring-2 ring-inset ring-orange-500/50' : '';
                  const isColHovered = hoveredColDate === d.dateStr;
                  const fiveByTwoHeaderFrame = in5x2Win
                    ? `border-t-4 border-t-orange-500 bg-orange-50/70 dark:bg-zinc-900 ${is5x2Start ? 'border-l-2 border-l-orange-500' : ''} ${is5x2End ? 'border-r-2 border-r-orange-500' : ''}`
                    : '';

                  return (
                    <th 
                      key={d.dateStr}
                      data-col-type={isStoreClosed ? 'closed' : d.isHoliday ? 'holiday' : d.isSunday ? 'sunday' : 'regular'}
                      data-col-hovered={isColHovered ? 'true' : undefined}
                      onMouseEnter={() => setHoveredColDate(d.dateStr)}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (d.isAdjacentMonth) return;
                        onSelectDay(dayIdx);
                      }}
                      data-adjacent-month={d.isAdjacentMonth || undefined}
                      title={d.isAdjacentMonth ? 'Dia do mês vizinho (conferência da semana Seg–Dom) — não entra nos totais deste mês' : undefined}
                      className={`border-b border-[#E2E6EC] dark:border-zinc-800 ${d.isAdjacentMonth ? 'cursor-default' : 'cursor-pointer'} transition-colors ${
                        weekStartDateSet.has(d.dateStr) ? 'border-l-2 border-l-zinc-300 dark:border-l-zinc-700' : 'border-r border-r-zinc-200/70 dark:border-r-zinc-800/70'
                      } ${
                        effectiveLayoutMode === 'cubes'
                          ? 'p-2.5 min-w-[116px] w-[calc((100%-240px)/7)]'
                          : 'py-1.5 px-0.5 min-w-[42px]'
                      } ${
                        fiveByTwoHeaderFrame
                          ? fiveByTwoHeaderFrame
                          : isToday
                          ? 'border-t-4 border-t-orange-500 bg-orange-50 dark:bg-zinc-900'
                          : isStoreClosed
                          ? 'border-t-4 border-t-slate-600 dark:border-t-slate-400 border-x border-x-slate-300 dark:border-x-zinc-700'
                          : d.isHoliday
                          ? 'border-t-4 border-t-amber-500 border-x border-x-amber-300/80 dark:border-x-amber-800/70'
                          : d.isSunday
                          ? 'border-t-4 border-t-slate-400 border-x border-x-slate-200 dark:border-x-zinc-700'
                          : ''
                      } ${
                        focusHighlight 
                          ? focusHighlight 
                          : isColHovered
                          ? 'bg-[#EFF3F8] dark:bg-zinc-800'
                          : !fiveByTwoHeaderFrame && isStoreClosed
                          ? 'bg-slate-200 dark:bg-zinc-800'
                          : !fiveByTwoHeaderFrame && d.isHoliday 
                          ? 'bg-amber-100 dark:bg-amber-950' 
                          : !fiveByTwoHeaderFrame && d.isSunday
                          ? 'bg-[#F1F4F8] dark:bg-zinc-850'
                          : !fiveByTwoHeaderFrame && isWeekend 
                          ? 'bg-[#F7F8FA] dark:bg-zinc-900' 
                          : !fiveByTwoHeaderFrame
                          ? 'bg-white dark:bg-zinc-900'
                          : ''
                      }`}
                    >
                      <div className={`flex flex-col items-center gap-0.5 relative w-full h-full ${d.isAdjacentMonth ? 'opacity-60 saturate-50' : ''} ${pastDimInnerClass} ${non5x2DimInnerClass}`}>
                        <div className="flex items-center gap-1">
                          <span className={`text-[11px] font-bold uppercase ${isStoreClosed ? 'text-slate-700 dark:text-zinc-200 font-black' : d.isHoliday ? 'text-amber-800 dark:text-amber-300 font-black' : d.isSunday ? 'text-[#243242] dark:text-slate-200 font-bold' : 'text-[#5B6774]'}`}>{d.weekday}</span>
                          {d.isAdjacentMonth && (
                            <span
                              className="text-[11px] font-bold px-1 rounded bg-slate-200 text-slate-700 dark:bg-zinc-800 dark:text-zinc-300"
                              title={`Dia pertencente a ${d.shortMonthLabel}/${d.year}`}
                            >
                              {d.shortMonthLabel}
                            </span>
                          )}
                          {isStoreClosed && (
                            <span className="text-[11px] font-bold px-1 rounded bg-slate-700 text-white dark:bg-zinc-200 dark:text-zinc-900" title="Loja Fechada (LF)">
                              LF
                            </span>
                          )}
                          {d.isHoliday && (
                            <span className="text-[11px] font-bold px-1 rounded bg-amber-600 text-white dark:bg-amber-500 dark:text-zinc-950" title={`Feriado: ${d.holidayName || 'Feriado'}`}>
                              FER
                            </span>
                          )}
                          {isProtected && !d.isHoliday && (
                            <span className="text-[11px] font-bold px-1 rounded bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300" title="Dia Protegido (Pico Sazonal)">
                              🛡️
                            </span>
                          )}
                          {d.dateStr === FIVE_BY_TWO_EFFECTIVE_DATE && (
                            <span
                              className="text-[11px] font-bold px-1 rounded bg-orange-500 text-white"
                              title="Início da jornada 5x2 (42h semanais)"
                            >
                              5x2
                            </span>
                          )}
                        </div>
                        <span className={`${effectiveLayoutMode === 'cubes' ? 'text-[15px] font-bold' : 'text-[13px] font-bold'} tabular-nums ${isToday ? 'text-orange-600 dark:text-orange-400 font-black' : 'text-[#17202A] dark:text-zinc-100'}`}>
                          {d.num}
                        </span>
                        <div className="flex items-center justify-center gap-1 flex-wrap">
                          <span className={`text-[11px] font-bold tabular-nums ${effectiveLayoutMode === 'cubes' ? 'px-2 py-0.5 rounded-full bg-zinc-200/70 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 mt-0.5' : 'text-zinc-400'}`}>
                            {stats.hasData ? `T:${stats.total}` : 'T:—'}
                          </span>
                          {!isReadOnly && !d.isAdjacentMonth && (() => {
                            const dayCov = dayShiftCoverageMap.get(d.dateStr);
                            if (!dayCov || dayCov.totalWarningsCount === 0) return null;
                            const details: string[] = [];
                            for (const sw of dayCov.shiftWarnings) {
                              details.push(`${sw.shift}: ${sw.actual}/${sw.required} (falta${sw.deficit > 1 ? 'm' : ''} ${sw.deficit})`);
                            }
                            if (dayCov.sundayUnderstaffedWarning) {
                              const sw = dayCov.sundayUnderstaffedWarning;
                              details.push(`Domingo: ${sw.actual}/${sw.required} (falta${sw.deficit > 1 ? 'm' : ''} ${sw.deficit})`);
                            }
                            const warnLabel = `${dayCov.totalWarningsCount} aviso${dayCov.totalWarningsCount > 1 ? 's' : ''} de cobertura em ${String(d.num).padStart(2, '0')}/${String(d.month + 1).padStart(2, '0')}: ${details.join(' • ')}`;
                            return (
                              <span
                                data-day-warnings={dayCov.totalWarningsCount}
                                title={warnLabel}
                                aria-label={warnLabel}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[11px] leading-none font-bold tabular-nums"
                              >
                                ⚠ {dayCov.totalWarningsCount}
                              </span>
                            );
                          })()}
                        </div>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {(() => {
                if (displayedEmployees.length === 0) {
                  return (
                    <tr>
                      <td
                        colSpan={visibleDays.length + 1}
                        className="py-10 px-4 text-center text-zinc-500 dark:text-zinc-400"
                      >
                        <div className="flex flex-col items-center justify-center gap-2">
                          <Icon name="event_busy" className="text-2xl text-zinc-400" />
                          <p className="text-xs font-bold">
                            Nenhum colaborador encontrado para o dia {String(safeSelectedDayIdx + 1).padStart(2, '0')}/{String(currentMY.month + 1).padStart(2, '0')} com os filtros ativos.
                          </p>
                          {(onlyWorkingToday || selectedGroup || contractFilter !== 'all') && (
                            <button
                              type="button"
                              onClick={() => {
                                setOnlyWorkingToday(false);
                                setSelectedGroup(null);
                                setContractFilter('all');
                              }}
                              className="mt-1 px-3 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-[11px] font-black uppercase tracking-wider transition-all"
                            >
                              Mostrar Toda a Equipe
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                }

                const groups: Record<string, Employee[]> = {
                  [VERIFIED_GROUP_NAME]: [],
                  'Abertura': [],
                  'Intermediário': [],
                  'Fechamento': [],
                  'Folgas/Outros': []
                };

                const isSunSelected = Boolean(days[safeSelectedDayIdx]?.isSunday);
                const isHolSelected = Boolean(days[safeSelectedDayIdx]?.isHoliday);
                const displayedById = new Map<string, Employee>();
                displayedEmployees.forEach(emp => displayedById.set(emp.id, emp));

                if (isEditable && !isReadOnly && verifiedEmpIds.length > 0) {
                  verifiedEmpIds.forEach(id => {
                    const found = displayedById.get(id);
                    if (found) groups[VERIFIED_GROUP_NAME].push(found);
                  });
                }

                displayedEmployees.forEach(emp => {
                  if (isEditable && !isReadOnly && verifiedSet.has(emp.id)) {
                    return;
                  }
                  const hour = (emp.dailyHours[monthKey] || [])[safeSelectedDayIdx] || emp.workPeriod || getDefaultHourForDay(emp, isHolSelected, isSunSelected);
                  const effectiveShift = resolveEffectiveShift(emp, selectedDayDateStr, monthKey, safeSelectedDayIdx);
                  const classification = getShiftClassification(hour, isSunSelected, jornadaSettings);
                  const isOff = !isWorkingShift(effectiveShift);

                  if (isOff) {
                    groups['Folgas/Outros'].push(emp);
                  } else {
                    if (groups[classification]) groups[classification].push(emp);
                    else groups['Fechamento'].push(emp);
                  }
                });

                return currentGroupOrder.map(groupName => {
                  const emps = groups[groupName] || [];
                  if (emps.length === 0) return null;
                  const isCollapsed = Boolean(collapsedGroups[groupName]);
                  const isVerifiedGroup = groupName === VERIFIED_GROUP_NAME;

                  return (
                    <React.Fragment key={groupName}>
                      {/* Group Header Row */}
                      <tr 
                        onClick={() => toggleGroupCollapse(groupName)}
                        tabIndex={0}
                        role="button"
                        aria-expanded={!isCollapsed}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            toggleGroupCollapse(groupName);
                          }
                        }}
                        className={`${
                          isVerifiedGroup
                            ? 'bg-emerald-100/80 hover:bg-emerald-200/70 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/50 border-y border-emerald-300 dark:border-emerald-800'
                            : 'bg-zinc-100 hover:bg-zinc-200/80 dark:bg-zinc-900 dark:hover:bg-zinc-850 border-y border-zinc-200 dark:border-zinc-800'
                        } cursor-pointer select-none transition-colors group/groupheader`}
                        title={isCollapsed ? `Clique para expandir ${groupName}` : `Clique para minimizar ${groupName}`}
                      >
                        <td className={`sticky left-0 z-20 py-1.5 px-3 font-bold text-[11px] uppercase border-r border-b shadow-[4px_0_12px_-2px_rgba(0,0,0,0.08)] w-[240px] min-w-[240px] max-w-[240px] ${
                          isVerifiedGroup
                            ? 'text-emerald-800 dark:text-emerald-200 border-emerald-300 dark:border-emerald-800 bg-emerald-100 dark:bg-emerald-950'
                            : 'text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900'
                        }`}>
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <Icon 
                                name={isCollapsed ? "chevron_right" : "expand_more"} 
                                className={`text-sm shrink-0 transition-transform ${
                                  isVerifiedGroup
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-zinc-400 group-hover/groupheader:text-zinc-700 dark:group-hover/groupheader:text-zinc-200'
                                }`} 
                              />
                              <span className="truncate">{groupName}</span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {isCollapsed && (
                                <span className="text-[10px] text-zinc-400 font-normal lowercase">recolhido</span>
                              )}
                              <span className={`text-[11px] font-black px-1.5 py-0.5 rounded-full ${
                                isVerifiedGroup
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
                              }`}>
                                {emps.length}
                              </span>
                            </div>
                          </div>
                        </td>
                        {visibleDays.map(d => {
                          const dayIdx = d.dayIdx;
                          const dMonthKey = d.monthKey;
                          const countWorking = emps.filter(emp => {
                            const s = resolveEffectiveShift(emp, d.dateStr, dMonthKey, dayIdx);
                            return isWorkingShift(s);
                          }).length;
                          const isWeekend = d.isSunday || d.weekday === 'SÁB' || d.weekday === 'SAB' || d.weekday === 'DOM';
                          const isStoreClosed = closedDayDateSet.has(d.dateStr);
                          const isSelected = !d.isAdjacentMonth && safeSelectedDayIdx === dayIdx;
                          const in5x2Win = Boolean(active5x2Window && active5x2DateSet.has(d.dateStr));
                          const non5x2DimClass = filter === 'week' && fiveByTwoDisplayMode === 'highlight' && active5x2Window && !in5x2Win ? 'opacity-35' : '';
                          return (
                            <td 
                              key={d.dateStr} 
                              className={`h-7 border-b border-zinc-200/80 dark:border-zinc-800 ${
                                weekStartDateSet.has(d.dateStr) ? 'border-l-2 border-l-zinc-300 dark:border-l-zinc-700' : ''
                              } ${
                                effectiveLayoutMode === 'cubes' ? 'min-w-[116px] w-[calc((100%-240px)/7)]' : 'min-w-[42px]'
                              } text-center font-bold text-[11px] tabular-nums transition-colors ${non5x2DimClass} ${
                                isSelected 
                                  ? 'bg-orange-500/10 dark:bg-orange-950/20' 
                                  : isStoreClosed
                                  ? 'bg-slate-200/80 dark:bg-zinc-800 border-x border-x-slate-300/80 dark:border-x-zinc-700'
                                  : d.isHoliday
                                  ? 'bg-amber-100/65 dark:bg-amber-950/35 border-x border-x-amber-200/80 dark:border-x-amber-900/50'
                                  : d.isSunday
                                  ? 'bg-rose-100/60 dark:bg-rose-950/30 border-x border-x-rose-200/80 dark:border-x-rose-900/50'
                                  : isWeekend 
                                  ? 'bg-zinc-200/50 dark:bg-zinc-850' 
                                  : 'bg-zinc-100/50 dark:bg-zinc-900'
                              }`} 
                            >
                              {countWorking > 0 ? (
                                <span className="font-black text-zinc-800 dark:text-zinc-200">{countWorking}</span>
                              ) : isStoreClosed ? (
                                <span className="text-[9px] font-black uppercase text-slate-600 dark:text-zinc-300">LF</span>
                              ) : (
                                <span className="text-zinc-300 dark:text-zinc-600 font-normal">-</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>

                      {/* Employee Rows */}
                      {!isCollapsed && emps.map(emp => {
                        const isRowVerified = Boolean(isEditable && !isReadOnly && verifiedSet.has(emp.id));
                        const isAnticipatingVerify = Boolean(isEditable && !isReadOnly && previewVerifyEmpId === emp.id && !isRowVerified);
                        const isRowDenied = deniedRowEmpId === emp.id;
                        return (
                          <tr 
                            key={emp.id}
                            ref={(el) => {
                              if (el) rowRefs.current.set(emp.id, el);
                              else rowRefs.current.delete(emp.id);
                            }}
                            data-verified={isRowVerified ? 'true' : undefined}
                            data-anticipate-ok={isAnticipatingVerify ? 'true' : undefined}
                            className={`transition-colors group/row ${
                              isRowVerified
                                ? 'bg-emerald-50/70 hover:bg-emerald-100/60 dark:bg-emerald-950/25 dark:hover:bg-emerald-950/40'
                                : isAnticipatingVerify
                                  ? 'bg-emerald-50/40 dark:bg-emerald-950/15 ring-1 ring-inset ring-emerald-400/60'
                                  : 'hover:bg-[#EFF3F8]/80 dark:hover:bg-zinc-800/60'
                            }`}
                          >
                             <td className={`sticky-scroll-shadow sticky left-0 z-[10] border-b border-r py-1.5 px-2.5 w-[240px] min-w-[240px] max-w-[240px] ${
                               isRowVerified
                                 ? 'bg-emerald-50 dark:bg-emerald-950/70 border-emerald-200 dark:border-emerald-800/70 border-l-4 border-l-emerald-500'
                                 : isAnticipatingVerify
                                   ? 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 border-l-4 border-l-emerald-400'
                                   : 'bg-white dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800'
                             }`}>
                               <button 
                                 type="button"
                                 onClick={() => onOpenEmployeeCard(emp)}
                                 title={isReadOnly ? `${emp.name.toUpperCase()} • Clique para acessar cartão individual (requer senha pessoal)` : `${emp.name.toUpperCase()} • Clique para ver escala completa, solicitações ou lançar atestado médico por período`}
                                 className={`flex flex-col w-full text-left p-1 rounded-xl transition-all group/name ${
                                   isRowVerified
                                     ? 'hover:bg-emerald-100/70 dark:hover:bg-emerald-900/40'
                                     : 'hover:bg-orange-50 dark:hover:bg-orange-950/20'
                                 }`}
                               >
                                 <div className="flex items-center justify-between gap-1.5 w-full">
                                   <div className="flex items-center gap-1.5 min-w-0">
                                     <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold border shrink-0 transition-colors ${
                                       isRowVerified
                                         ? 'bg-emerald-500 text-white border-emerald-600'
                                         : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-800 group-hover/name:bg-orange-100 group-hover/name:text-orange-600 group-hover/name:border-orange-200'
                                     }`}>
                                       {isRowVerified ? '✓' : emp.name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase()}
                                     </div>
                                     <span className={`text-sm font-semibold truncate transition-colors ${
                                       isRowVerified
                                         ? 'text-emerald-900 dark:text-emerald-100'
                                         : 'text-zinc-900 dark:text-zinc-100 group-hover/name:text-orange-600'
                                     }`} title={emp.name.toUpperCase()}>
                                       {getShortName(emp.name, employees)}
                                     </span>
                                   </div>
                                   <div className="flex items-center gap-1 shrink-0">
                                     {isEditable && !isReadOnly && (
                                       <span
                                         role="button"
                                         tabIndex={0}
                                         aria-pressed={isRowVerified}
                                         onMouseEnter={() => setPreviewVerifyEmpId(emp.id)}
                                         onMouseLeave={() => setPreviewVerifyEmpId(prev => (prev === emp.id ? null : prev))}
                                         onFocus={() => setPreviewVerifyEmpId(emp.id)}
                                         onBlur={() => setPreviewVerifyEmpId(prev => (prev === emp.id ? null : prev))}
                                         onClick={(e) => {
                                           e.stopPropagation();
                                           toggleVerifyEmployee(emp.id);
                                         }}
                                         onKeyDown={(e) => {
                                           if (e.key === 'Enter' || e.key === ' ') {
                                             e.preventDefault();
                                             e.stopPropagation();
                                             toggleVerifyEmployee(emp.id);
                                           }
                                         }}
                                         title={
                                           isRowVerified
                                             ? `Escala de ${emp.name} conferida e travada. Clique para destravar e voltar a editar.`
                                             : `Marcar escala de ${emp.name} como OK (trava edições na linha e move para o topo)`
                                         }
                                         aria-label={
                                           isRowVerified
                                             ? `Destravar escala de ${emp.name}`
                                             : `Marcar escala de ${emp.name} como OK`
                                         }
                                         className={`tactile-press min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase tracking-wider flex items-center gap-0.5 cursor-pointer select-none ${
                                           isRowDenied ? 'animate-shake-deny ring-2 ring-amber-500' : ''
                                         } ${
                                           isRowVerified
                                             ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs ring-1 ring-emerald-700/40 animate-badge-pop'
                                             : 'border border-emerald-300 dark:border-emerald-700/80 bg-emerald-50/90 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500 hover:text-white hover:border-emerald-500'
                                         }`}
                                       >
                                         <Icon name={isRowVerified ? 'lock' : 'check'} className="text-xs" />
                                         <span>OK</span>
                                       </span>
                                     )}
                                     {!isReadOnly && !isRowVerified && onOpenPresetForEmployee && (
                                       <span
                                         role="button"
                                         tabIndex={0}
                                         onClick={(e) => {
                                           e.stopPropagation();
                                           onOpenPresetForEmployee(emp.id);
                                         }}
                                         onKeyDown={(e) => {
                                           if (e.key === 'Enter' || e.key === ' ') {
                                             e.stopPropagation();
                                             onOpenPresetForEmployee(emp.id);
                                           }
                                         }}
                                         title={`Atualizar pré-definições de ${emp.name} (horários, folgas ou completo)`}
                                         aria-label={`Atualizar pré-definições de ${emp.name}`}
                                         className="tactile-press w-8 h-8 min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center text-[#5B6774] opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 focus:opacity-100 hover:text-[#17202A] hover:bg-[#EFF3F8] dark:hover:text-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                                       >
                                         <Icon name="tune" className="text-sm" />
                                       </span>
                                     )}
                                     {!isReadOnly && onToggleHideEmployee && (
                                       <span
                                         role="button"
                                         tabIndex={0}
                                         onClick={(e) => {
                                           e.stopPropagation();
                                           onToggleHideEmployee(emp.id);
                                         }}
                                         onKeyDown={(e) => {
                                           if (e.key === 'Enter' || e.key === ' ') {
                                             e.stopPropagation();
                                             onToggleHideEmployee(emp.id);
                                           }
                                         }}
                                         title={`Ocultar ${emp.name} da grade neste mês`}
                                         aria-label={`Ocultar ${emp.name} da grade neste mês`}
                                         className="w-8 h-8 min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center text-[#5B6774] opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 focus:opacity-100 hover:text-[#17202A] dark:hover:text-zinc-100 hover:bg-[#EFF3F8] dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                                       >
                                         <Icon name="visibility_off" className="text-sm" />
                                       </span>
                                     )}
                                     {!isReadOnly && onEditEmployee && (
                                       <span
                                         role="button"
                                         tabIndex={0}
                                         onClick={(e) => {
                                           e.stopPropagation();
                                           onEditEmployee(emp.id);
                                         }}
                                         onKeyDown={(e) => {
                                           if (e.key === 'Enter' || e.key === ' ') {
                                             e.stopPropagation();
                                             onEditEmployee(emp.id);
                                           }
                                         }}
                                         title={`Editar cadastro de ${emp.name}`}
                                         aria-label={`Editar cadastro de ${emp.name}`}
                                         className="w-8 h-8 min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center text-[#5B6774] opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 focus:opacity-100 hover:text-[#17202A] dark:hover:text-zinc-100 hover:bg-[#EFF3F8] dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                                       >
                                         <Icon name="edit_square" className="text-sm" />
                                       </span>
                                     )}
                                   </div>
                                 </div>
                               </button>
                             </td>

                            {/* Shift Cells */}
                            {visibleDays.map(d => {
                              const dayIdx = d.dayIdx;
                              const cellMonthKey = d.monthKey;
                              const fullDate = d.dateStr;
                              const rawShift = resolveEffectiveShift(emp, fullDate, cellMonthKey, dayIdx);
                              // Dia do mês vizinho sem escala gerada: o fallback
                              // 'T' da matriz ausente NÃO é trabalho presumido.
                              // Exibe '—' (sem dados); overrides legais reais
                              // (N/A, AT, FE, DO) continuam valendo.
                              const hasAdjacentData = !d.isAdjacentMonth || Boolean(emp.shifts?.[cellMonthKey]);
                              const shift = !hasAdjacentData && rawShift === 'T'
                                ? '—'
                                : isWorkingShift(rawShift) ? 'T' : rawShift;

                              const metrics = cellMetricsMap.get(`${emp.id}_${fullDate}`);
                              const cycleMetric = cycleMetricsByEmp.get(emp.id)?.get(fullDate);
                              const streak = cycleMetric?.consecutiveStreak ?? metrics?.streak ?? 0;
                              const isSunday = d.isSunday;
                              const isSundayViolation = cycleMetric?.sunday?.breaksRotation ?? metrics?.isSundayViolation ?? false;
                              const isSundayWarning = Boolean(
                                cycleMetric?.sunday?.regime === '2x1' &&
                                cycleMetric.sunday.worked &&
                                cycleMetric.sunday.consecutiveSundaysWorked === 2
                              );
                              const mandatoryRest = Boolean(cycleMetric?.mandatoryRest);
                              const weekImpossible = Boolean(cycleMetric?.weekImpossible);

                              // Badge do ciclo (canto superior esquerdo):
                              // - trabalho no 5x2: contador x/5 que PAUSA na 1ª
                              //   folga e continua depois dela (não reinicia);
                              // - folga da jornada: marcador 1ª/2ª folga da
                              //   semana Seg–Dom (3ª+ = excedente);
                              // - 6x1: sequência consecutiva x/6, como antes.
                              const isWorkingDay = isWorkingShift(shift); // AT/C não contam como trabalho
                              const maxStreak = 5;
                              const cycleCounter = cycleMetric?.cycleCounter ?? streak;
                              let sixByOneBadge: { text: string; className: string; title: string; isHoverOnly?: boolean } | null = null;

                              if (!isReadOnly && shift !== 'N/A' && isWorkingDay) {
                                if (streak > 6) {
                                  sixByOneBadge = {
                                    text: `${streak}º`,
                                    className: 'bg-rose-600 text-white shadow-md ring-2 ring-white dark:ring-zinc-900 animate-pulse',
                                    title: `VIOLAÇÃO CLT: ${streak}º dia consecutivo sem folga! Limite legal absoluto (Art. 67 CLT / OJ 410) é de 6 dias seguidos.`
                                  };
                                } else if (cycleCounter > maxStreak) {
                                  sixByOneBadge = {
                                    text: `${cycleCounter}/${maxStreak}`,
                                    className: 'bg-orange-500 text-white shadow-sm ring-1 ring-white dark:ring-zinc-900',
                                    title: `${cycleCounter}/${maxStreak} no ciclo 5x2: já são ${cycleCounter} dias trabalhados nesta semana Seg–Dom, acima dos 5 da jornada. Folga obrigatória para fechar a jornada.`
                                  };
                                } else if (cycleCounter === maxStreak) {
                                  sixByOneBadge = {
                                    text: `${cycleCounter}/${maxStreak}`,
                                    className: 'bg-amber-500 text-white shadow-xs ring-1 ring-white dark:ring-zinc-900',
                                    title: `${cycleCounter}/${maxStreak} no ciclo 5x2: limite da jornada na semana Seg–Dom (faltam ${cycleMetric?.missingRestsInWeek ?? 0} folga(s) nesta semana).`,
                                    isHoverOnly: densityMode === 'clean' && !mandatoryRest
                                  };
                                } else if (cycleCounter === maxStreak - 1) {
                                  sixByOneBadge = {
                                    text: `${cycleCounter}/${maxStreak}`,
                                    className: 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-800 shadow-2xs',
                                    title: `${cycleCounter}/${maxStreak} no ciclo 5x2. O contador pausa na 1ª folga e continua no próximo dia trabalhado.`,
                                    isHoverOnly: densityMode === 'clean' && !mandatoryRest
                                  };
                                } else if (cycleCounter >= 1) {
                                  sixByOneBadge = {
                                    text: `${cycleCounter}/${maxStreak}`,
                                    className: 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 shadow-2xs opacity-55 group-hover/row:opacity-100',
                                    title: `${cycleCounter}/${maxStreak} no ciclo 5x2 (semana Seg–Dom com ${cycleMetric?.restsInWeek ?? 0}/${cycleMetric?.requiredRests ?? 2} folgas).`,
                                    isHoverOnly: densityMode === 'clean' && !mandatoryRest
                                  };
                                }
                              } else if (!isReadOnly && cycleMetric?.restOrdinal) {
                                const ordinal = cycleMetric.restOrdinal;
                                sixByOneBadge = {
                                  text: ordinal > 2 ? `${ordinal}ª+` : `${ordinal}ª`,
                                  className: ordinal > 2
                                    ? 'bg-amber-500 text-white shadow-xs ring-1 ring-white dark:ring-zinc-900'
                                    : 'bg-emerald-600 text-white shadow-xs ring-1 ring-white dark:ring-zinc-900',
                                  title: `${cycleMetric.restLabel} da semana Seg–Dom (${cycleMetric.restsInWeek}/${cycleMetric.requiredRests} folgas da jornada).${ordinal === 1 ? ' O contador x/5 pausa aqui e continua no próximo dia trabalhado — não reinicia.' : ''}${ordinal > 2 ? ' Folga excedente: candidata a retirada pela Central de Alertas.' : ''}`,
                                  isHoverOnly: densityMode === 'clean' && ordinal <= 2
                                };
                              }

                              // Alerta de folga obrigatória / semana impossível.
                              const mandatoryBadge = !isReadOnly && (mandatoryRest || weekImpossible)
                                ? {
                                    text: '⚠',
                                    className: mandatoryRest
                                      ? 'bg-amber-500 text-white shadow-md ring-2 ring-white dark:ring-zinc-900 animate-pulse'
                                      : 'bg-rose-600 text-white shadow-md ring-2 ring-white dark:ring-zinc-900',
                                    title: mandatoryRest
                                      ? 'FOLGA OBRIGATÓRIA: os dias que restam nesta semana Seg–Dom são exatamente os necessários para completar as folgas do 5x2. Este dia precisa virar folga (ainda corrigível).'
                                      : 'SEMANA SEM FECHO 5x2: mesmo convertendo todos os dias restantes, as folgas da jornada não completam. Precisa de ajuste manual.',
                                  }
                                : null;

                              // Badge de domingo (canto superior direito):
                              // revezamento 1x1 na nova jornada; 2x1 antes dela.
                              let sundayBadge: { text: string; className: string; title: string; isHoverOnly?: boolean } | null = null;

                              if (!isReadOnly && isSunday && shift !== 'N/A' && shift !== '—') {
                                if (emp.isYoungApprentice) {
                                  if (isWorkingShift(shift)) {
                                    sundayBadge = {
                                      text: 'D!',
                                      className: 'bg-rose-600 text-white shadow-md ring-2 ring-white dark:ring-zinc-900 animate-pulse',
                                      title: 'VIOLAÇÃO LEGAL: Jovem Aprendiz não pode trabalhar aos domingos!'
                                    };
                                  } else {
                                    sundayBadge = {
                                      text: 'D✓',
                                      className: 'bg-zinc-500/80 text-white shadow-xs ring-1 ring-white dark:ring-zinc-900',
                                      title: 'Jovem Aprendiz: Folga legal de domingo garantida por lei.',
                                      isHoverOnly: densityMode === 'clean'
                                    };
                                  }
                                } else if (cycleMetric?.sunday) {
                                  const sun = cycleMetric.sunday;
                                  sundayBadge = {
                                    text: sun.badgeText,
                                    className: sun.breaksRotation
                                      ? 'bg-rose-600 text-white shadow-md ring-2 ring-white dark:ring-zinc-900 animate-pulse'
                                      : sun.worked
                                        ? 'bg-zinc-700 text-white shadow-xs ring-1 ring-white dark:ring-zinc-900'
                                        : sun.expected === 'rest'
                                          ? 'bg-emerald-600 text-white shadow-xs ring-1 ring-white dark:ring-zinc-900 font-black'
                                          : 'bg-teal-600 text-white shadow-xs ring-1 ring-white dark:ring-zinc-900 font-black',
                                    title: sun.tooltip,
                                    isHoverOnly: densityMode === 'clean' && !sun.breaksRotation
                                  };
                                }
                              }

                              const is7thDay = streak === 7;
                              const hasAlert = streak > 6 && isWorkingDay;
                              // Contorno vermelho também quando a semana Seg–Dom
                              // já não fecha as folgas da jornada (weekImpossible),
                              // não só no 7+ dias corridos / quebra de domingo.
                              const hasCellViolation = hasAlert || isSundayViolation || weekImpossible;
                              const isPast = d.dateStr < todayStr;
                              const isSelectedCol = !d.isAdjacentMonth && safeSelectedDayIdx === dayIdx;
                              const pastDimClass = filter !== 'week' && isPast && !isSelectedCol && (!isEditable || !allowRetroactive) ? 'opacity-30 grayscale' : '';
                              const dayRequest = !isReadOnly ? (emp.requests || []).find(r => r.date === fullDate) : undefined;
                              const cellDiff = !d.isAdjacentMonth ? diffsMap.get(`${emp.id}_${dayIdx}`) : undefined;
                               const focusDimColClass = focusSelectedDay && !isSelectedCol ? 'opacity-40 hover:opacity-100 transition-opacity duration-150' : '';
                               const focusHighlight = isSelectedCol && focusSelectedDay ? 'ring-2 ring-inset ring-orange-500 bg-orange-500/10 dark:bg-orange-950/30' : isSelectedCol ? 'ring-2 ring-inset ring-orange-400/40' : '';

                               const in5x2Win = Boolean(highlightedWeekWindow && highlightedWeekDateSet.has(d.dateStr));
                               const is5x2Start = Boolean(highlightedWeekWindow && d.dateStr === highlightedWeekWindow.startDate);
                               const is5x2End = Boolean(highlightedWeekWindow && d.dateStr === highlightedWeekWindow.endDate);
                               const non5x2DimClass = filter === 'week' && fiveByTwoDisplayMode === 'highlight' && active5x2Window && !in5x2Win
                                 ? 'opacity-35 hover:opacity-95 transition-opacity'
                                 : '';
                               const emp5x2Eval = in5x2Win ? fiveByTwoEvalByEmp.get(emp.id) : undefined;
                               const fiveByTwoContourClass = in5x2Win
                                 ? (() => {
                                     const st = isReadOnly ? 'viewer' : emp5x2Eval?.status || 'ok';
                                     if (st === 'ok') {
                                       return `border-t-2 border-b-2 border-t-emerald-500 border-b-emerald-500 bg-emerald-500/10 dark:bg-emerald-950/30 ${
                                         is5x2Start ? 'border-l-2 border-l-emerald-500' : ''
                                       } ${is5x2End ? 'border-r-2 border-r-emerald-500' : ''}`;
                                     }
                                     if (st === 'deficit') {
                                       return `border-t-2 border-b-2 border-t-rose-500 border-b-rose-500 bg-rose-500/12 dark:bg-rose-950/35 ${
                                         is5x2Start ? 'border-l-2 border-l-rose-500' : ''
                                       } ${is5x2End ? 'border-r-2 border-r-rose-500' : ''}`;
                                     }
                                     if (st === 'surplus') {
                                       return `border-t-2 border-b-2 border-t-amber-500 border-b-amber-500 bg-amber-500/10 dark:bg-amber-950/30 ${
                                         is5x2Start ? 'border-l-2 border-l-amber-500' : ''
                                       } ${is5x2End ? 'border-r-2 border-r-amber-500' : ''}`;
                                     }
                                     return `border-t-2 border-b-2 border-t-orange-400/80 border-b-orange-400/80 bg-orange-500/5 ${
                                       is5x2Start ? 'border-l-2 border-l-orange-500' : ''
                                     } ${is5x2End ? 'border-r-2 border-r-orange-500' : ''}`;
                                   })()
                                 : '';

                                const isWeekend = d.isSunday || d.weekday === 'SÁB' || d.weekday === 'SAB' || d.weekday === 'DOM';
                                const isStoreClosed = closedDayDateSet.has(d.dateStr);
                                const specialColBodyClass = isStoreClosed
                                  ? 'bg-slate-200/55 dark:bg-zinc-800/60 border-x border-x-slate-300/80 dark:border-x-zinc-700'
                                  : d.isHoliday
                                    ? 'bg-amber-50/75 dark:bg-amber-950/25 border-x border-x-amber-200/80 dark:border-x-amber-900/45'
                                    : d.isSunday
                                      ? 'bg-rose-50/65 dark:bg-rose-950/20 border-x border-x-rose-200/75 dark:border-x-rose-900/40'
                                      : isWeekend
                                        ? 'bg-zinc-100/60 dark:bg-zinc-900/60'
                                        : '';
                                const cellStyle = getShiftCellStyle(shift);
                                const dayHour = (emp.dailyHours[cellMonthKey] || [])[dayIdx] || emp.workPeriod || getDefaultHourForDay(emp, d.isHoliday, d.isSunday);
                                const dayLunch = dailyLunchesMap.get(`${emp.id}_${fullDate}`);
                                const buttonTitle = (() => {
                                  const decisionReason = emp.decisionReasons?.[cellMonthKey]?.[dayIdx];
                                  // Motivo sempre derivado do status efetivo da célula:
                                  // um motivo de folga gravado nunca aparece numa célula
                                  // de trabalho (e vice-versa).
                                  const reasonLabel = decisionReason ? DECISION_REASON_LABELS[resolveDecisionReason(shift, decisionReason)] : undefined;
                                  let baseTitle: string | undefined = undefined;

                                  if (shift === '—') {
                                    baseTitle = 'Dia do mês vizinho sem escala gerada — sem folga/trabalho presumido';
                                  } else if (shift === 'N/A') {
                                    baseTitle = emp.hiredAt && fullDate < emp.hiredAt 
                                      ? `Não admitido nesta data (Início: ${emp.hiredAt.split('-').reverse().join('/')})` 
                                      : emp.firedAt && fullDate > emp.firedAt 
                                      ? `Contrato encerrado nesta data (Término: ${emp.firedAt.split('-').reverse().join('/')})`
                                      : 'Desconsiderado (N/A)';
                                  } else if (shift?.startsWith('FF')) {
                                    baseTitle = 'Folga Feriado (FF)';
                                  } else if (shift === 'LF') {
                                    baseTitle = 'Loja Fechada (LF) — Sem funcionamento';
                                  } else if (shift === 'FE') {
                                    baseTitle = 'Férias (FE)';
                                  } else if (shift === 'AT') {
                                    baseTitle = 'Atestado Médico (AT)';
                                  } else if (shift === 'DO') {
                                    baseTitle = 'Day Off / Aniversário (DO)';
                                  } else if (shift === 'C') {
                                    baseTitle = 'Curso Jovem Aprendiz (C)';
                                  } else if (shift === 'F') {
                                    baseTitle = d.isSunday ? 'Folga de Domingo (F)' : 'Folga Semanal (F)';
                                  } else if (isWorkingShift(shift)) {
                                    const hour = (emp.dailyHours[monthKey] || [])[d.num - 1] || emp.workPeriod;
                                    baseTitle = `Trabalho (${shift}): ${hour}`;
                                  }

                                  const alertNotes = [
                                    cycleMetric?.restLabel ? `${cycleMetric.restLabel} da semana` : null,
                                    mandatoryRest ? '⚠ Folga obrigatória para fechar o 5x2' : null,
                                    weekImpossible ? '⚠ Semana sem fecho 5x2' : null,
                                    cycleMetric?.sunday ? cycleMetric.sunday.tooltip : null,
                                  ].filter(Boolean).join(' • ');
                                  const fullBaseTitle = [baseTitle, alertNotes].filter(Boolean).join(' • ');
                                  if (reasonLabel) {
                                    return fullBaseTitle ? `${fullBaseTitle} • Motivo: ${reasonLabel}` : `Motivo: ${reasonLabel}`;
                                  }
                                  return fullBaseTitle || undefined;
                                })();

                                const cellIdentityKey = `${emp.id}_${d.dateStr}`;
                                const isCellDenied = deniedCellKey === cellIdentityKey;
                                const handleBlockedCellTap = () => {
                                  if (isEditable && !isReadOnly && (isRowVerified || shift === 'N/A')) {
                                    triggerDeniedFeedback(cellIdentityKey, isRowVerified ? emp.id : undefined);
                                  }
                                };

                                const isColHovered = hoveredColDate === d.dateStr;
                                const isWeekStartCol = weekStartDateSet.has(d.dateStr);
                                const softEdgeFill = (() => {
                                  if (shift === 'N/A' || shift === '—') return 'bg-zinc-100/75 dark:bg-zinc-900/70 text-zinc-400 dark:text-zinc-500';
                                  if (isWorkingShift(shift)) return 'bg-emerald-50/90 dark:bg-emerald-950/35 text-emerald-950 dark:text-emerald-100 hover:bg-emerald-100/90 dark:hover:bg-emerald-950/55';
                                  if (shift === 'F') return 'bg-slate-600 dark:bg-slate-200 text-white dark:text-slate-950 font-black hover:bg-slate-700 dark:hover:bg-slate-300';
                                  if (shift?.startsWith('FF')) return 'bg-teal-600/90 dark:bg-teal-300 text-white dark:text-teal-950';
                                  if (shift === 'FE') return 'bg-purple-100 dark:bg-purple-950/55 text-purple-900 dark:text-purple-200';
                                  if (shift === 'AT') return 'bg-rose-100 dark:bg-rose-950/55 text-rose-800 dark:text-rose-200';
                                  if (shift === 'LF') return 'bg-zinc-300/85 dark:bg-zinc-700 text-zinc-800 dark:text-zinc-200';
                                  if (shift === 'DO') return 'bg-fuchsia-100 dark:bg-fuchsia-950/50 text-fuchsia-900 dark:text-fuchsia-200';
                                  if (shift === 'C') return 'bg-sky-100 dark:bg-sky-950/50 text-sky-900 dark:text-sky-200';
                                  return `${cellStyle.bg} ${cellStyle.text}`;
                                })();

                                return (
                                  <td
                                    key={d.dateStr}
                                    data-adjacent-month={d.isAdjacentMonth || undefined}
                                    data-mandatory-rest={mandatoryRest || undefined}
                                    data-week-impossible={weekImpossible || undefined}
                                    data-rest-ordinal={cycleMetric?.restOrdinal || undefined}
                                    data-5x2-cell={in5x2Win ? (emp5x2Eval?.status || 'active') : undefined}
                                    data-col-hovered={isColHovered ? 'true' : undefined}
                                    data-shake-denied={isCellDenied ? 'true' : undefined}
                                    onMouseEnter={() => {
                                      setHoveredColDate(d.dateStr);
                                      setHoveredCell({
                                        empName: getShortName(emp.name, employees),
                                        dateLabel: `${String(d.num).padStart(2, '0')}/${String(d.month + 1).padStart(2, '0')}`,
                                        weekday: d.weekday,
                                        shift: shift === 'N/A' ? 'Fora de vigência' : shift === 'T' ? 'Trabalho (T)' : shift === 'F' ? 'Folga (F)' : shift,
                                        hours: isWorkingDay ? dayHour : undefined,
                                        lunch: isWorkingDay ? dayLunch : undefined,
                                        cycleText: isWorkingDay ? `${cycleCounter}/${maxStreak}` : cycleMetric?.restLabel || undefined,
                                        sundayText: isSunday && cycleMetric?.sunday ? cycleMetric.sunday.badgeText : undefined,
                                        alertText: hasCellViolation ? 'Violação CLT' : mandatoryRest ? 'Folga obrigatória' : undefined,
                                        diffText: cellDiff ? `Oficial ${cellDiff.officialVal} → Atual ${cellDiff.currentVal}` : undefined,
                                      });
                                    }}
                                    onClick={handleBlockedCellTap}
                                    className={`${
                                      effectiveLayoutMode === 'cubes'
                                        ? 'p-1.5 min-w-[116px] w-[calc((100%-240px)/7)] align-middle'
                                        : `p-0 min-w-[42px] ${isCompactMode ? 'h-[36px]' : 'h-[42px]'}`
                                    } ${
                                      isWeekStartCol ? 'border-l-2 border-l-zinc-300 dark:border-l-zinc-700' : 'border-r border-r-zinc-200/70 dark:border-r-zinc-800/70'
                                    } ${
                                      fiveByTwoContourClass
                                        ? fiveByTwoContourClass
                                        : `border-b ${
                                            isRowVerified
                                              ? 'border-emerald-200/70 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/25'
                                              : shift === 'N/A'
                                                ? 'border-zinc-200/80 dark:border-zinc-800 bg-zinc-100/75 dark:bg-zinc-900/80'
                                                : `border-[#E2E6EC] dark:border-zinc-800 ${isColHovered ? 'ring-1 ring-inset ring-zinc-300 dark:ring-zinc-600' : ''}`
                                          }`
                                    } text-center transition-colors relative ${mandatoryRest ? 'mandatory-rest-cell' : ''} ${weekImpossible ? 'week-impossible-cell' : ''} ${d.isAdjacentMonth ? 'opacity-65 saturate-50' : ''} ${isCellDenied ? 'animate-shake-deny' : ''} ${pastDimClass} ${non5x2DimClass} ${focusDimColClass} ${focusHighlight} ${
                                      !isReadOnly && hasCellViolation
                                        ? 'ring-2 ring-inset ring-red-600 bg-red-600/10'
                                        : !isReadOnly && isSundayWarning
                                        ? 'ring-2 ring-inset ring-amber-500/50 bg-amber-50/20'
                                        : ''
                                    }`}
                                  >
                                    {effectiveLayoutMode === 'cubes' ? (
                                      /* ============================================================ */
                                      /* MODO CUBOS (7 EM 7 DIAS) — ESTILO TABELA PERIÓDICA           */
                                      /* ============================================================ */
                                      <div
                                        onClick={() => {
                                          if (!d.isAdjacentMonth) onSelectDay(dayIdx);
                                          handleBlockedCellTap();
                                        }}
                                        className={`tactile-press relative group flex flex-col justify-between w-full min-h-[100px] p-2 rounded-2xl border-2 shadow-xs hover:shadow-md cursor-pointer select-none ${cellStyle.bg} ${cellStyle.border} ${
                                          dayRequest
                                            ? dayRequest.status === 'granted'
                                              ? 'ring-2 ring-emerald-500/80'
                                              : dayRequest.status === 'refused'
                                              ? 'ring-2 ring-red-500/80'
                                              : dayRequest.status === 'seen'
                                              ? 'ring-2 ring-blue-500/80'
                                              : 'ring-2 ring-orange-500'
                                            : ''
                                        }`}
                                      >
                                        {/* Topo do Cubo: Ciclo (Esq) + Domingo / Função (Dir) DENTRO do Cubo */}
                                        <div className={`flex items-center justify-between gap-1 w-full min-h-[18px] z-10 ${isEditable && !isReadOnly && !isRowVerified ? 'pointer-events-none' : ''}`}>
                                          <div className="flex items-center gap-1 min-w-0">
                                            {sixByOneBadge && (
                                              <span
                                                onClick={(e) => { e.stopPropagation(); onSelectDay(d.num - 1); }}
                                                data-audit-only={sixByOneBadge.isHoverOnly ? 'true' : undefined}
                                                className={`px-1.5 py-0.5 text-[11px] leading-none font-bold rounded-md transition-opacity cursor-help tracking-tighter ${sixByOneBadge.className} ${sixByOneBadge.isHoverOnly ? 'opacity-0 pointer-events-none group-hover:opacity-100' : ''}`}
                                                title={sixByOneBadge.title}
                                                aria-label={sixByOneBadge.title}
                                                role="status"
                                              >
                                                {sixByOneBadge.text}
                                              </span>
                                            )}
                                            {mandatoryBadge && (
                                              <span
                                                className={`px-1.5 py-0.5 text-[10px] leading-none font-black rounded-md cursor-help ${mandatoryBadge.className}`}
                                                title={mandatoryBadge.title}
                                                aria-label={mandatoryBadge.title}
                                                role="status"
                                              >
                                                {mandatoryBadge.text}
                                              </span>
                                            )}
                                            {!isReadOnly && cellDiff && (
                                              <span
                                                className="px-1 py-0.5 rounded bg-amber-500 text-white text-[9px] leading-none font-black shadow-2xs cursor-help"
                                                title={`Alteração pós-oficialização (${cellDiff.type}): Oficial [${cellDiff.officialVal}] ➔ Atual [${cellDiff.currentVal}]`}
                                                aria-label={`Alteração pós-oficialização (${cellDiff.type}): Oficial [${cellDiff.officialVal}] para Atual [${cellDiff.currentVal}]`}
                                                role="status"
                                              >
                                                DIFF
                                              </span>
                                            )}
                                          </div>

                                          <div className="flex items-center gap-1 shrink-0 ml-auto">
                                            {sundayBadge && (
                                              <span
                                                onClick={(e) => { e.stopPropagation(); if (!d.isAdjacentMonth) onSelectDay(dayIdx); }}
                                                data-audit-only={sundayBadge.isHoverOnly ? 'true' : undefined}
                                                className={`px-1.5 py-0.5 text-[11px] leading-none font-bold rounded-md transition-opacity cursor-help tracking-tighter ${sundayBadge.className} ${sundayBadge.isHoverOnly ? 'opacity-0 pointer-events-none group-hover:opacity-100' : ''}`}
                                                title={sundayBadge.title}
                                                aria-label={sundayBadge.title}
                                                role="status"
                                              >
                                                {sundayBadge.text}
                                              </span>
                                            )}
                                          </div>
                                        </div>

                                        {/* Centro do Cubo: Símbolo Principal do Elemento (Turno) */}
                                        <div className={`flex flex-col items-center justify-center my-0.5 z-10 ${isEditable && !isReadOnly && !isRowVerified ? 'pointer-events-none' : ''}`}>
                                          <button
                                            type="button"
                                            onClick={(e) => { e.stopPropagation(); onSelectDay(d.num - 1); }}
                                            aria-label={`${emp.name}: Dia ${d.num}, ${d.weekday}. Turno: ${shift === 'N/A' ? 'Fora de vigência' : shift}${emp.decisionReasons?.[monthKey]?.[d.num - 1] ? ' • Motivo: ' + DECISION_REASON_LABELS[resolveDecisionReason(shift, emp.decisionReasons[monthKey][d.num - 1])] : ''}`}
                                            title={buttonTitle}
                                            className={`flex items-center justify-center font-black transition-all leading-none ${cellStyle.text}`}
                                          >
                                            {shift === 'AT' ? (
                                              <div className="flex items-center gap-0.5 text-rose-600 dark:text-rose-400 font-black leading-none">
                                                <Icon name="add" className="text-base" />
                                                {(() => {
                                                  const atRec = getAtestadoOnDate(emp, fullDate);
                                                  if (atRec) {
                                                    const s = new Date(atRec.start + 'T00:00:00').getTime();
                                                    const e = new Date(atRec.end + 'T00:00:00').getTime();
                                                    const c = new Date(fullDate + 'T00:00:00').getTime();
                                                    const total = Math.round((e - s) / 86400000) + 1;
                                                    const cur = Math.round((c - s) / 86400000) + 1;
                                                    return <span className="text-sm">{cur}/{total}</span>;
                                                  }
                                                  return <span className="text-lg font-black uppercase">AT</span>;
                                                })()}
                                              </div>
                                            ) : shift === 'FE' ? (
                                              <div className="flex items-baseline gap-1 leading-none">
                                                <span className="text-xl font-black">FE</span>
                                                {(() => {
                                                  if (emp.vacationStart && emp.vacationEnd && fullDate >= emp.vacationStart && fullDate <= emp.vacationEnd) {
                                                    const s = new Date(emp.vacationStart + 'T00:00:00').getTime();
                                                    const e = new Date(emp.vacationEnd + 'T00:00:00').getTime();
                                                    const c = new Date(fullDate + 'T00:00:00').getTime();
                                                    const total = Math.round((e - s) / 86400000) + 1;
                                                    const cur = Math.round((c - s) / 86400000) + 1;
                                                    return <span className="text-[11px] opacity-85">{cur}/{total}</span>;
                                                  }
                                                  return null;
                                                })()}
                                              </div>
                                            ) : shift === 'C' ? (
                                              <span className="text-xl font-black">C</span>
                                            ) : shift === 'N/A' ? (
                                              <span className="text-base font-mono font-black tracking-tighter text-slate-600 dark:text-zinc-300 select-none">///</span>
                                            ) : isWorkingShift(shift) ? (
                                              <span className="text-xl font-black tracking-tight">T</span>
                                            ) : (
                                              <span className="text-xl font-black tracking-tight">{shift.startsWith('FF') ? 'FF' : shift}</span>
                                            )}
                                          </button>
                                        </div>

                                        {/* Base do Cubo: Horário, Almoço / Legenda do Elemento e Pedido DENTRO do Cubo */}
                                        <div className={`flex flex-col items-center justify-end gap-0.5 w-full pt-1 border-t border-black/5 dark:border-white/5 z-10 ${isEditable && !isReadOnly && !isRowVerified ? 'pointer-events-none' : ''}`}>
                                          {isWorkingDay ? (
                                            <>
                                              <span className="text-[10px] font-bold tabular-nums leading-tight truncate max-w-full opacity-90">
                                                {dayHour}
                                              </span>
                                              <div className="flex items-center justify-center gap-1 w-full">
                                                {dayLunch && (
                                                  <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-black/5 dark:bg-white/10 tabular-nums truncate">
                                                    🍽️ {dayLunch.split(' ')[0]}
                                                  </span>
                                                )}
                                                {dayRequest && (
                                                  <div
                                                    className="px-1.5 py-0.2 rounded-full text-[9px] font-black text-white flex items-center gap-0.5 cursor-help relative group/balloon"
                                                    role="status"
                                                    aria-label={`Pedido do colaborador: ${dayRequest.text} (${dayRequest.status})`}
                                                  >
                                                    <span className={`px-1 rounded ${
                                                      dayRequest.status === 'granted' ? 'bg-emerald-500' :
                                                      dayRequest.status === 'refused' ? 'bg-red-500' :
                                                      dayRequest.status === 'seen' ? 'bg-blue-500' :
                                                      'bg-orange-500 animate-pulse'
                                                    }`}>
                                                      💬
                                                    </span>
                                                  </div>
                                                )}
                                              </div>
                                            </>
                                          ) : (
                                            <div className="flex items-center justify-center gap-1 w-full">
                                              <span className="text-[10px] font-bold uppercase tracking-tight truncate opacity-80">
                                                {shift === 'F'
                                                  ? d.isSunday ? 'Folga Dom' : 'Folga Sem'
                                                  : shift?.startsWith('FF')
                                                  ? 'Folga Fer'
                                                  : shift === 'FE'
                                                  ? 'Férias'
                                                  : shift === 'AT'
                                                  ? 'Atestado'
                                                  : shift === 'DO'
                                                  ? 'Aniversário'
                                                  : shift === 'C'
                                                  ? 'Curso'
                                                  : shift === '—'
                                                  ? 'Sem dados'
                                                  : 'Fora Vig.'}
                                              </span>
                                              {dayRequest && (
                                                <div
                                                  className="w-2.5 h-2.5 rounded-full z-30 ring-1 ring-white dark:ring-zinc-900 cursor-help flex items-center justify-center group/balloon shrink-0"
                                                  role="status"
                                                  aria-label={`Pedido do colaborador: ${dayRequest.text} (${dayRequest.status})`}
                                                >
                                                  <div className={`w-full h-full rounded-full ${
                                                    dayRequest.status === 'granted' ? 'bg-emerald-500' :
                                                    dayRequest.status === 'refused' ? 'bg-red-500' :
                                                    dayRequest.status === 'seen' ? 'bg-blue-500' :
                                                    'bg-orange-500 animate-pulse'
                                                  }`} />
                                                </div>
                                              )}
                                            </div>
                                          )}
                                        </div>

                                        {isEditable && !isReadOnly && !isRowVerified && shift !== '—' && (
                                          <select
                                            value={isWorkingShift(shift) ? 'T' : shift}
                                            onClick={(e) => e.stopPropagation()}
                                            onChange={(e) => {
                                              const val = e.target.value;
                                              if (val === 'AT_PERIOD') {
                                                onOpenEmployeeCard(emp, 'atestado', fullDate);
                                                return;
                                              }
                                              markCellEdited(cellIdentityKey);
                                              if (d.isAdjacentMonth && onUpdateShiftInMonth) {
                                                onUpdateShiftInMonth(emp.id, cellMonthKey, dayIdx, val as ShiftType);
                                              } else if (!d.isAdjacentMonth) {
                                                onUpdateShift(emp.id, dayIdx, val as ShiftType);
                                              }
                                            }}
                                            className="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-20"
                                          >
                                            {shift === 'N/A' && <option value="N/A">Fora do Contrato (N/A)</option>}
                                            <option value="T">Trabalha (T)</option>
                                            <option value="F">Folga (F)</option>
                                            <option value="LF">Loja Fechada (LF)</option>
                                            <option value="AT">Atestado Médico (Apenas este dia) 🩺</option>
                                            <option value="AT_PERIOD">🩺 Lançar Atestado por Período / Intervalo...</option>
                                            {shift?.startsWith('FF') && (
                                              <option value={shift}>FF — Folga Feriado (histórico)</option>
                                            )}
                                            <option value="FE">Férias (FE)</option>
                                            <option value="C">Curso (C)</option>
                                            <option value="DO">Aniversário / Day Off (DO)</option>
                                          </select>
                                        )}
                                      </div>
                                    ) : (
                                      /* ============================================================ */
                                      /* MODO TRADICIONAL — CÉLULA BORDA-A-BORDA SEM COLISÃO          */
                                      /* Topo-Esq: Ciclo 1/5–5/5 · Centro: Turno · Inf-Dir: 1D/1D✓    */
                                      /* ============================================================ */
                                      <div className="relative group w-full h-full flex items-center justify-center">
                                        {/* Diferença pós-oficialização (Canto Inferior Esquerdo) */}
                                        {!isReadOnly && cellDiff && (
                                          <span 
                                            className="absolute bottom-0.5 left-1 w-1.5 h-1.5 rounded-full bg-orange-500 z-30 cursor-help pointer-events-none"
                                            title={`Alteração pós-oficialização (${cellDiff.type}): Oficial [${cellDiff.officialVal}] ➔ Atual [${cellDiff.currentVal}]`}
                                            aria-label={`Alteração pós-oficialização (${cellDiff.type}): Oficial [${cellDiff.officialVal}] para Atual [${cellDiff.currentVal}]`}
                                            role="status"
                                          />
                                        )}

                                        {/* Contador de Ciclo 1/5–5/5 (Canto Superior Esquerdo) */}
                                        {sixByOneBadge && (
                                          <span
                                            onClick={(e) => { e.stopPropagation(); onSelectDay(d.num - 1); }}
                                            className={`absolute top-0.5 left-0.5 px-1 py-0 text-[9.5px] leading-tight font-bold rounded z-30 transition-all cursor-help tracking-tighter ${sixByOneBadge.className} ${sixByOneBadge.isHoverOnly ? 'opacity-0 group-hover:opacity-100' : ''}`}
                                            title={sixByOneBadge.title}
                                            aria-label={sixByOneBadge.title}
                                            role="status"
                                          >
                                            {sixByOneBadge.text}
                                          </span>
                                        )}

                                        {mandatoryBadge && (
                                          <span
                                            className={`absolute bottom-0.5 left-0.5 px-1 py-0 text-[9px] leading-tight font-bold rounded z-30 cursor-help ${mandatoryBadge.className}`}
                                            title={mandatoryBadge.title}
                                            aria-label={mandatoryBadge.title}
                                            role="status"
                                          >
                                            {mandatoryBadge.text}
                                          </span>
                                        )}

                                        {/* Marcação Dominical 1D / 1D✓ (Canto Inferior Direito — zero colisão com ciclo) */}
                                        {sundayBadge && (
                                          <span
                                            onClick={(e) => { e.stopPropagation(); onSelectDay(d.num - 1); }}
                                            className={`absolute bottom-0.5 right-0.5 px-1 py-0 text-[9.5px] leading-tight font-bold rounded z-30 transition-all cursor-help tracking-tighter ${sundayBadge.className} ${sundayBadge.isHoverOnly ? 'opacity-0 group-hover:opacity-100' : ''}`}
                                            title={sundayBadge.title}
                                            aria-label={sundayBadge.title}
                                            role="status"
                                          >
                                            {sundayBadge.text}
                                          </span>
                                        )}

                                        {/* Pedido de Colaborador (Canto Superior Direito) */}
                                        {dayRequest && (
                                          <div 
                                            className="absolute top-0.5 right-1 w-2 h-2 rounded-full z-30 ring-1 ring-white dark:ring-zinc-900 cursor-help flex items-center justify-center group/balloon"
                                            role="status"
                                            aria-label={`Pedido do colaborador: ${dayRequest.text} (${dayRequest.status})`}
                                          >
                                            <div className={`w-full h-full rounded-full ${
                                              dayRequest.status === 'granted' ? 'bg-emerald-500' : 
                                              dayRequest.status === 'refused' ? 'bg-red-500' :
                                              dayRequest.status === 'seen' ? 'bg-blue-500' : 
                                              'bg-orange-500 animate-pulse'
                                            }`} />
                                            
                                            <div className="absolute bottom-full right-0 mb-2 w-48 bg-zinc-900 dark:bg-zinc-800 text-white p-3 rounded-2xl shadow-xl opacity-0 invisible group-hover/balloon:opacity-100 group-hover/balloon:visible transition-all z-[100] pointer-events-none scale-95 group-hover/balloon:scale-100 origin-bottom-right">
                                              <div className="absolute top-full right-2 -mt-1 border-4 border-transparent border-t-zinc-900 dark:border-t-zinc-800" />
                                              <p className="text-[11px] font-black uppercase text-zinc-400 mb-1 border-b border-zinc-700 pb-1">Pedido do Colaborador</p>
                                              <p className="text-xs font-bold leading-snug">{dayRequest.text}</p>
                                              {dayRequest.feedback && (
                                                <div className="mt-2 pt-2 border-t border-zinc-700">
                                                  <p className="text-[11px] font-black uppercase text-orange-400 mb-0.5">Resposta do Gerente</p>
                                                  <p className="text-[11px] font-bold text-zinc-300 italic">{dayRequest.feedback}</p>
                                                </div>
                                              )}
                                            </div>
                                          </div>
                                        )}

                                        {/* Botão Principal Borda-a-Borda com Preenchimento Semântico Suave */}
                                        <button
                                          type="button"
                                          onClick={() => {
                                            onSelectDay(d.num - 1);
                                            handleBlockedCellTap();
                                          }}
                                          aria-label={`${emp.name}: Dia ${d.num}, ${d.weekday}. Turno: ${shift === 'N/A' ? 'Fora de vigência' : shift}${emp.decisionReasons?.[monthKey]?.[d.num - 1] ? ' • Motivo: ' + DECISION_REASON_LABELS[resolveDecisionReason(shift, emp.decisionReasons[monthKey][d.num - 1])] : ''}`}
                                          title={buttonTitle}
                                          className={`w-full h-full flex items-center justify-center font-bold relative transition-colors duration-120 ${softEdgeFill} ${
                                            recentlyEditedCellKey === cellIdentityKey ? 'animate-cell-edited' : ''
                                          } ${
                                            dayRequest ? (
                                              dayRequest.status === 'granted' ? 'ring-1 ring-inset ring-emerald-500/80' :
                                              dayRequest.status === 'refused' ? 'ring-1 ring-inset ring-red-500/80' :
                                              dayRequest.status === 'seen' ? 'ring-1 ring-inset ring-blue-500/80' :
                                              'ring-2 ring-inset ring-orange-500'
                                            ) : ''
                                          }`}>
                                        {shift === 'AT' ? (
                                          <div className="flex flex-col items-center justify-center text-rose-500 font-black leading-none">
                                            <Icon name="add" className="text-sm" />
                                            {(() => {
                                              const atRec = getAtestadoOnDate(emp, fullDate);
                                              if (atRec) {
                                                const s = new Date(atRec.start + 'T00:00:00').getTime();
                                                const e = new Date(atRec.end + 'T00:00:00').getTime();
                                                const c = new Date(fullDate + 'T00:00:00').getTime();
                                                const total = Math.round((e - s) / 86400000) + 1;
                                                const cur = Math.round((c - s) / 86400000) + 1;
                                                return <span className="text-[11px] opacity-80 mt-0.5">{cur}/{total}</span>;
                                              }
                                              return <span className="text-[11px] font-black uppercase mt-0.5">AT</span>;
                                            })()}
                                          </div>
                                        ) : shift === 'FE' ? (
                                          <div className="flex flex-col items-center justify-center leading-none">
                                            <span>FE</span>
                                            {(() => {
                                              if (emp.vacationStart && emp.vacationEnd && fullDate >= emp.vacationStart && fullDate <= emp.vacationEnd) {
                                                const s = new Date(emp.vacationStart + 'T00:00:00').getTime();
                                                const e = new Date(emp.vacationEnd + 'T00:00:00').getTime();
                                                const c = new Date(fullDate + 'T00:00:00').getTime();
                                                const total = Math.round((e - s) / 86400000) + 1;
                                                const cur = Math.round((c - s) / 86400000) + 1;
                                                return <span className="text-[11px] opacity-80 mt-0.5">{cur}/{total}</span>;
                                              }
                                              return null;
                                            })()}
                                          </div>
                                        ) : shift === 'C' ? (
                                          <span className="text-[13px] font-bold">C</span>
                                        ) : shift === 'N/A' ? (
                                           <span className="text-[11px] font-mono font-black tracking-tighter text-slate-600 dark:text-zinc-300 select-none">///</span>
                                          ) : isWorkingShift(shift) ? (
                                            <span className="text-[13px] font-bold">T</span>
                                          ) : (
                                            <span className="text-[13px] font-bold">{shift.startsWith('FF') ? 'FF' : shift}</span>
                                          )}
                                      </button>

                                      
                                      {isEditable && !isReadOnly && !isRowVerified && shift !== '—' && (
                                        <select
                                          value={isWorkingShift(shift) ? 'T' : shift}
                                          onClick={(e) => e.stopPropagation()}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            if (val === 'AT_PERIOD') {
                                              onOpenEmployeeCard(emp, 'atestado', fullDate);
                                              return;
                                            }
                                            if (d.isAdjacentMonth && onUpdateShiftInMonth) {
                                              onUpdateShiftInMonth(emp.id, cellMonthKey, dayIdx, val as ShiftType);
                                            } else if (!d.isAdjacentMonth) {
                                              onUpdateShift(emp.id, dayIdx, val as ShiftType);
                                            }
                                          }}
                                          className="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-20"
                                        >
                                          {shift === 'N/A' && <option value="N/A">Fora do Contrato (N/A)</option>}
                                          <option value="T">Trabalha (T)</option>
                                          <option value="F">Folga (F)</option>
                                          <option value="LF">Loja Fechada (LF)</option>
                                          <option value="AT">Atestado Médico (Apenas este dia) 🩺</option>
                                          <option value="AT_PERIOD">🩺 Lançar Atestado por Período / Intervalo...</option>
                                          {shift?.startsWith('FF') && (
                                            <option value={shift}>FF — Folga Feriado (histórico)</option>
                                          )}
                                          <option value="FE">Férias (FE)</option>
                                          <option value="C">Curso (C)</option>
                                          <option value="DO">Aniversário / Day Off (DO)</option>
                                        </select>
                                      )}

                                      {/* Tooltip Rico de Detalhes ao Hover */}
                                      <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-64 bg-zinc-900/95 dark:bg-zinc-800/95 backdrop-blur-md text-white p-3 rounded-xl shadow-2xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-50 pointer-events-none scale-95 group-hover:scale-100 origin-bottom border border-zinc-700/60 text-left">
                                        <div className="absolute top-full left-1/2 -translate-x-1/2 -mt-1 border-4 border-transparent border-t-zinc-900/95 dark:border-t-zinc-800/95" />
                                        <div className="flex items-center justify-between border-b border-zinc-700/80 pb-1.5 mb-2">
                                          <div className="flex items-center gap-1.5">
                                            <span className="text-xs font-black text-orange-400 tabular-nums">
                                              {String(d.num).padStart(2, '0')}/{String(currentMY.month + 1).padStart(2, '0')}
                                            </span>
                                            <span className="text-[11px] font-bold uppercase text-zinc-300">({d.weekday})</span>
                                          </div>
                                          <span className={`text-[11px] font-black uppercase px-1.5 py-0.5 rounded ${
                                            isWorkingDay ? 'bg-orange-500/20 text-orange-300' : 'bg-emerald-500/20 text-emerald-300'
                                          }`}>
                                            {shift === 'T' ? 'Trabalho (T)' : shift === 'F' ? 'Folga (F)' : shift}
                                          </span>
                                        </div>

                                        <div className="space-y-1.5 text-[11px]">
                                          {isWorkingDay && (
                                            <div className="flex items-start justify-between gap-2">
                                              <span className="text-zinc-400 font-medium">Jornada:</span>
                                              <span className="font-semibold text-zinc-100 tabular-nums text-right">
                                                {(emp.dailyHours[cellMonthKey] || [])[dayIdx] || emp.workPeriod || 'Padrão'}
                                              </span>
                                            </div>
                                          )}

                                          {isWorkingDay && dayLunch && (
                                            <div className="flex items-start justify-between gap-2">
                                              <span className="text-zinc-400 font-medium">Intervalo Almoço:</span>
                                              <span className="font-semibold text-amber-300 tabular-nums text-right">
                                                {dayLunch}
                                              </span>
                                            </div>
                                          )}

                                          {isWorkingDay && (
                                            <div className="flex items-start justify-between gap-2">
                                              <span className="text-zinc-400 font-medium">Ciclo 5x2:</span>
                                              <span className={`font-semibold tabular-nums text-right ${cycleCounter > maxStreak ? 'text-rose-400 font-black' : 'text-zinc-200'}`}>
                                                {streak > 6 ? `⚠️ ${streak}º dia seguido (Violação CLT)` : `${cycleCounter}/${maxStreak}${mandatoryRest ? ' • ⚠ folga obrigatória' : ''}`}
                                              </span>
                                            </div>
                                          )}

                                          {isSunday && (
                                            <div className="flex items-start justify-between gap-2">
                                              <span className="text-zinc-400 font-medium">Domingo:</span>
                                              <span className={`font-semibold text-right ${cycleMetric?.sunday?.breaksRotation ? 'text-rose-400 font-black' : 'text-zinc-200'}`}>
                                                {cycleMetric?.sunday ? `${cycleMetric.sunday.badgeText} — ${cycleMetric.sunday.tooltip}` : isWorkingDay ? 'Domingo trabalhado' : 'Folga de domingo'}
                                              </span>
                                            </div>
                                          )}

                                          {emp.decisionReasons?.[monthKey]?.[d.num - 1] && (
                                            <div className="pt-1.5 border-t border-zinc-700/60 mt-1">
                                              <span className="text-[11px] uppercase font-bold text-zinc-400 block mb-0.5">Motivo da Alocação:</span>
                                              <span className="text-zinc-200 font-medium leading-tight block">
                                                {DECISION_REASON_LABELS[resolveDecisionReason(shift, emp.decisionReasons[monthKey][d.num - 1])]}
                                              </span>
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                      </div>
                                    )}
                                  </td>
                                );
                            })}
                          </tr>
                        );
                      })}
                    </React.Fragment>
                  );
                });
              })()}
            </tbody>
            {/* Rodapé Fixo (Congelado e 100% opaco): Cobertura (T) destacando dias abaixo do piso */}
            <tfoot className="sticky bottom-0 z-40 bg-zinc-100 dark:bg-zinc-900 border-t-2 border-zinc-300 dark:border-zinc-700 shadow-[0_-6px_16px_-4px_rgba(0,0,0,0.12)] dark:shadow-[0_-6px_16px_-4px_rgba(0,0,0,0.55)]">
              {/* Linha Principal: Cobertura (T) */}
              <tr className="bg-zinc-100 dark:bg-zinc-900 font-bold border-b border-zinc-200 dark:border-zinc-800">
                <td className="sticky-scroll-shadow sticky left-0 z-50 bg-zinc-100 dark:bg-zinc-900 py-2 px-3 text-xs font-black uppercase text-zinc-800 dark:text-zinc-100 border-r border-zinc-300 dark:border-zinc-700 w-[240px] min-w-[240px] max-w-[240px]">
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Icon name="groups" className="text-zinc-500 text-sm shrink-0" />
                      <span className="truncate">Cobertura (T)</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsSectorCoverageExpanded(!isSectorCoverageExpanded)}
                      className="p-0.5 hover:bg-zinc-200 dark:hover:bg-zinc-800 rounded text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors flex items-center gap-0.5 text-[10px] font-semibold shrink-0"
                      title={isSectorCoverageExpanded ? 'Recolher quantitativo por turno' : 'Expandir quantitativo por turno'}
                      aria-label={isSectorCoverageExpanded ? 'Recolher quantitativo por turno' : 'Expandir quantitativo por turno'}
                    >
                      <Icon name={isSectorCoverageExpanded ? 'expand_less' : 'expand_more'} className="text-sm" />
                    </button>
                  </div>
                </td>
                {visibleDays.map(d => {
                  const dayIdx = d.dayIdx;
                  const dMonthKey = d.monthKey;
                  const count = displayedEmployees.filter(emp => {
                    if (d.isAdjacentMonth && !emp.shifts?.[dMonthKey]) return false;
                    const s = resolveEffectiveShift(emp, d.dateStr, dMonthKey, dayIdx);
                    return isWorkingShift(s);
                  }).length;
                  const isWeekend = d.isSunday || d.weekday === 'SÁB' || d.weekday === 'SAB' || d.weekday === 'DOM';
                  const isStoreClosed = closedDayDateSet.has(d.dateStr);
                  const dayCov = !d.isAdjacentMonth ? dayShiftCoverageMap.get(d.dateStr) : undefined;
                  const minFloor = d.isSunday
                    ? (jornadaSettings.minSundayWorkers ?? 0)
                    : dayCov?.target
                    ? (dayCov.target.abertura + dayCov.target.fechamento + (dayCov.target.intermediario ?? 0))
                    : 0;
                  const isBelowFloor = !d.isAdjacentMonth && !isStoreClosed && (
                    Boolean(dayCov?.sundayUnderstaffedWarning) ||
                    (dayCov ? dayCov.totalWarningsCount > 0 : false) ||
                    (minFloor > 0 && count < minFloor)
                  );
                  return (
                    <td
                      key={d.dateStr}
                      data-adjacent-month={d.isAdjacentMonth || undefined}
                      data-coverage-below-floor={isBelowFloor ? 'true' : undefined}
                      title={
                        isBelowFloor
                          ? `Cobertura abaixo do piso em ${String(d.num).padStart(2, '0')}/${String(d.month + 1).padStart(2, '0')}: ${count} escalado(s)${minFloor > 0 ? ` (piso: ${minFloor})` : ''}`
                          : `${count} colaborador(es) trabalhando em ${String(d.num).padStart(2, '0')}/${String(d.month + 1).padStart(2, '0')}`
                      }
                      className={`py-2 px-0.5 text-center font-bold text-xs tabular-nums border-b border-zinc-200 dark:border-zinc-800 transition-colors duration-150 ${
                        weekStartDateSet.has(d.dateStr) ? 'border-l-2 border-l-zinc-300 dark:border-l-zinc-700' : 'border-r border-r-zinc-200/70 dark:border-r-zinc-800/70'
                      } ${
                        isBelowFloor
                          ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 ring-1 ring-inset ring-red-300 dark:ring-red-800'
                          : isWeekend
                          ? 'bg-zinc-200 dark:bg-zinc-800'
                          : 'bg-zinc-100 dark:bg-zinc-900'
                      }`}
                    >
                      <span className={`${
                        isBelowFloor
                          ? 'text-red-700 dark:text-red-300 font-black'
                          : d.isAdjacentMonth
                          ? 'text-zinc-400 dark:text-zinc-500'
                          : 'text-zinc-900 dark:text-zinc-100'
                      } font-extrabold`}>
                        {count}
                      </span>
                    </td>
                  );
                })}
              </tr>

              {/* Quantitativo estritamente por Turno (Abertura, Intermediário quando houver, Fechamento) — sem funções */}
              {isSectorCoverageExpanded && (() => {
                const shiftDefs = [
                  { id: 'Abertura' as const, label: 'Abertura', dotClass: 'bg-amber-500' },
                  { id: 'Intermediário' as const, label: 'Intermediário', dotClass: 'bg-sky-500' },
                  { id: 'Fechamento' as const, label: 'Fechamento', dotClass: 'bg-indigo-500' },
                ];

                const countsByShift = new Map<string, number[]>();
                shiftDefs.forEach(sd => countsByShift.set(sd.id, []));

                visibleDays.forEach(d => {
                  const dayIdx = d.dayIdx;
                  const dMonthKey = d.monthKey;
                  let ab = 0;
                  let inter = 0;
                  let fech = 0;

                  displayedEmployees.forEach(emp => {
                    if (d.isAdjacentMonth && !emp.shifts?.[dMonthKey]) return;
                    const s = resolveEffectiveShift(emp, d.dateStr, dMonthKey, dayIdx);
                    if (!isWorkingShift(s)) return;
                    const h = (emp.dailyHours[dMonthKey] || [])[dayIdx] || emp.workPeriod || getDefaultHourForDay(emp, d.isHoliday, d.isSunday, d.dateStr);
                    const group = getShiftClassification(h, d.isSunday, jornadaSettings);
                    if (group === 'Abertura') ab++;
                    else if (group === 'Intermediário') inter++;
                    else fech++;
                  });

                  countsByShift.get('Abertura')!.push(ab);
                  countsByShift.get('Intermediário')!.push(inter);
                  countsByShift.get('Fechamento')!.push(fech);
                });

                const hasIntermediario = (countsByShift.get('Intermediário') || []).some(c => c > 0);
                const visibleShiftDefs = shiftDefs.filter(sd => sd.id !== 'Intermediário' || hasIntermediario);

                return visibleShiftDefs.map(sd => {
                  const dayCounts = countsByShift.get(sd.id) || [];
                  return (
                    <tr key={sd.id} data-footer-shift-row={sd.id} className="bg-white dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 text-xs">
                      <td className="sticky-scroll-shadow sticky left-0 z-50 bg-white dark:bg-zinc-900 py-1.5 px-3 border-r border-zinc-300 dark:border-zinc-700 w-[240px] min-w-[240px] max-w-[240px]">
                        <div className="flex items-center gap-2">
                          <span className={`w-2 h-2 rounded-full ${sd.dotClass}`} />
                          <span className="text-[11px] font-bold text-zinc-700 dark:text-zinc-200">{sd.label}</span>
                        </div>
                      </td>
                      {visibleDays.map((d, idx) => {
                        const count = dayCounts[idx] ?? 0;
                        const isWeekend = d.isSunday || d.weekday === 'SÁB' || d.weekday === 'SAB' || d.weekday === 'DOM';
                        const dayCov = !isReadOnly && !d.isAdjacentMonth ? dayShiftCoverageMap.get(d.dateStr) : undefined;
                        const requiredForShift = dayCov?.target
                          ? sd.id === 'Abertura'
                            ? dayCov.target.abertura
                            : sd.id === 'Fechamento'
                            ? dayCov.target.fechamento
                            : dayCov.target.intermediario ?? 0
                          : 0;
                        const shiftWarn = dayCov?.shiftWarnings.find(w => w.shift === sd.id);

                        return (
                          <td
                            key={d.dateStr}
                            data-shift-deficit={shiftWarn ? 'true' : undefined}
                            className={`py-1.5 px-1 text-center text-[11px] tabular-nums border-b border-zinc-200 dark:border-zinc-800 ${
                              shiftWarn
                                ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 font-bold ring-1 ring-inset ring-amber-400'
                                : count > 0
                                ? 'text-zinc-700 dark:text-zinc-200 font-semibold'
                                : 'text-zinc-400 dark:text-zinc-600'
                            } ${!shiftWarn ? (isWeekend ? 'bg-zinc-100 dark:bg-zinc-950' : 'bg-white dark:bg-zinc-900') : ''}`}
                            title={
                              shiftWarn
                                ? `Aviso no turno ${sd.label} em ${String(d.num).padStart(2, '0')}/${String(d.month + 1).padStart(2, '0')}: ${shiftWarn.actual} escalado(s) de no mínimo ${shiftWarn.required} (falta${shiftWarn.deficit > 1 ? 'm' : ''} ${shiftWarn.deficit})`
                                : `${count} colaborador(es) no turno ${sd.label} em ${String(d.num).padStart(2, '0')}/${String(d.month + 1).padStart(2, '0')}${requiredForShift > 0 ? ` (mínimo: ${requiredForShift})` : ''}`
                            }
                          >
                            {shiftWarn ? `${shiftWarn.actual}/${shiftWarn.required}` : count}
                          </td>
                        );
                      })}
                    </tr>
                  );
                });
              })()}
            </tfoot>
          </table>
        </div>

        {/* Inspetor Contextual Flutuante (0px de altura fixa — aparece apenas ao passar o cursor sobre uma célula) */}
        {hoveredCell && (
          <div
            data-testid="contextual-cell-inspector"
            className="animate-fade-in pointer-events-none hidden lg:flex items-center gap-2.5 px-3 py-1.5 fixed bottom-3 right-4 z-[90] rounded-xl bg-zinc-900/95 dark:bg-zinc-800/95 text-white shadow-xl border border-zinc-700/70 text-[11px] tabular-nums"
          >
            <span className="font-bold">{hoveredCell.empName}</span>
            <span className="text-zinc-400">·</span>
            <span className="font-semibold text-zinc-200">{hoveredCell.weekday} {hoveredCell.dateLabel}</span>
            <span className="text-zinc-400">·</span>
            <span className="font-semibold">{hoveredCell.shift}</span>
            {hoveredCell.hours && (
              <>
                <span className="text-zinc-400">·</span>
                <span className="text-zinc-200">{hoveredCell.hours}</span>
              </>
            )}
            {hoveredCell.cycleText && (
              <>
                <span className="text-zinc-400">·</span>
                <span>Ciclo <strong>{hoveredCell.cycleText}</strong></span>
              </>
            )}
            {hoveredCell.sundayText && (
              <>
                <span className="text-zinc-400">·</span>
                <span>Dom <strong>{hoveredCell.sundayText}</strong></span>
              </>
            )}
            {hoveredCell.alertText && (
              <span className="px-1.5 py-0.2 rounded bg-red-600 text-white font-bold">
                {hoveredCell.alertText}
              </span>
            )}
            {hoveredCell.diffText && (
              <span className="px-1.5 py-0.2 rounded bg-orange-500 text-white font-bold">
                {hoveredCell.diffText}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Menu Lateral Recolhível: Filtros, Auditoria, Densidade e Legenda */}
      {showFilterPopover && (
        <aside
          data-testid="grid-side-drawer"
          aria-label="Painel lateral de filtros e opções da grade"
          className="animate-drawer-in hidden lg:flex flex-col w-72 shrink-0 bg-white dark:bg-zinc-950 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-xl overflow-hidden"
        >
          <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900">
            <div className="flex items-center gap-1.5">
              <Icon name="tune" className="text-sm text-zinc-500" />
              <span className="text-xs font-bold uppercase tracking-wider text-zinc-800 dark:text-zinc-100">
                Filtros e opções
              </span>
            </div>
            <div className="flex items-center gap-1">
              {activeFiltersCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (onClearFilters) {
                      onClearFilters();
                    } else {
                      onFilterChange('all');
                      setContractFilter('all');
                      if (onlyWorkingToday) setOnlyWorkingToday(false);
                      setSelectedGroup(null);
                      setHidePastDays(false);
                    }
                  }}
                  className="text-[11px] font-semibold text-red-600 hover:underline px-1.5 py-0.5"
                >
                  Limpar
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowFilterPopover(false)}
                aria-label="Fechar painel lateral"
                className="p-1 rounded-lg hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-500 transition-colors"
                title="Recolher painel lateral"
              >
                <Icon name="close" className="text-base" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto custom-scrollbar p-3.5 space-y-4 text-xs">
            {/* Período */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Período da grade</label>
              <div className="grid grid-cols-2 gap-1 bg-zinc-100 dark:bg-zinc-800/70 p-1 rounded-xl">
                {[
                  { id: 'all', label: 'Mês Todo' },
                  { id: 'week', label: 'Recorte 5x2' },
                  { id: 'sunday', label: 'Domingos' },
                  { id: 'holiday', label: 'Feriados' }
                ].map(p => (
                  <button
                    type="button"
                    key={p.id}
                    onClick={() => onFilterChange(p.id as any)}
                    className={`py-1.5 text-[11px] font-semibold rounded-lg transition-colors text-center ${
                      filter === p.id
                        ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Presença no dia */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Presença ({String(safeSelectedDayIdx + 1).padStart(2, '0')}/{String(currentMY.month + 1).padStart(2, '0')})
              </label>
              <button
                type="button"
                onClick={() => setOnlyWorkingToday(!onlyWorkingToday)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                  onlyWorkingToday
                    ? 'bg-zinc-900 dark:bg-zinc-100 border-zinc-900 dark:border-zinc-100 text-white dark:text-zinc-900'
                    : 'bg-zinc-50 dark:bg-zinc-800/60 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100'
                }`}
              >
                <span>Apenas quem trabalha</span>
                <span className="text-[11px] uppercase">{onlyWorkingToday ? 'Ativo' : 'Todos'}</span>
              </button>
            </div>

            {/* Turno */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Turno</label>
              <div className="grid grid-cols-2 gap-1 bg-zinc-100 dark:bg-zinc-800/70 p-1 rounded-xl text-center">
                <button
                  type="button"
                  onClick={() => setSelectedGroup(null)}
                  className={`col-span-2 py-1 text-[11px] font-semibold rounded-lg transition-colors ${
                    !selectedGroup ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900' : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  Todos os Turnos
                </button>
                {['Abertura', 'Fechamento', 'Folgas/Outros'].map(group => (
                  <button
                    type="button"
                    key={group}
                    onClick={() => setSelectedGroup(group)}
                    className={`py-1 text-[11px] font-semibold rounded-lg transition-colors ${
                      selectedGroup === group ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900' : 'text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    {group.split('/')[0]}
                  </button>
                ))}
              </div>
            </div>

            {/* Contrato */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Contrato</label>
              <div className="grid grid-cols-3 gap-1 bg-zinc-100 dark:bg-zinc-800/70 p-1 rounded-xl">
                {[
                  { id: 'all', label: 'Todos' },
                  { id: 'clt', label: 'CLT' },
                  { id: 'sazonal', label: 'Sazonais' }
                ].map(c => (
                  <button
                    type="button"
                    key={c.id}
                    onClick={() => setContractFilter(c.id as any)}
                    className={`py-1 text-[11px] font-semibold rounded-lg transition-colors text-center ${
                      contractFilter === c.id
                        ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                        : 'text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Auditoria & Microcontadores */}
            <div className="space-y-1.5 pt-2 border-t border-zinc-100 dark:border-zinc-800">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Auditoria visual</label>
              <button
                type="button"
                onClick={handleToggleDensityMode}
                aria-pressed={densityMode === 'audit'}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                  densityMode === 'audit'
                    ? 'bg-zinc-900 dark:bg-zinc-100 border-zinc-900 dark:border-zinc-100 text-white dark:text-zinc-900'
                    : 'bg-zinc-50 dark:bg-zinc-800/60 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Icon name={densityMode === 'audit' ? 'troubleshoot' : 'visibility'} className="text-sm" />
                  <span>Microcontadores 5x2</span>
                </span>
                <span className="text-[11px] uppercase">{densityMode === 'audit' ? 'Ativo' : 'Limpo'}</span>
              </button>
            </div>

            {/* Densidade da grade */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Densidade das células</label>
              <div className="grid grid-cols-2 gap-1 bg-zinc-100 dark:bg-zinc-800/70 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => { if (isCompactMode) handleToggleCompactMode(); }}
                  className={`py-1.5 text-[11px] font-semibold rounded-lg transition-colors ${
                    !isCompactMode ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900' : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  Confortável
                </button>
                <button
                  type="button"
                  onClick={() => { if (!isCompactMode) handleToggleCompactMode(); }}
                  className={`py-1.5 text-[11px] font-semibold rounded-lg transition-colors ${
                    isCompactMode ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900' : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  Compacta
                </button>
              </div>
            </div>

            {/* Legenda integrada */}
            <div className="space-y-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Legenda da matriz</label>
              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                <div className="flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded bg-emerald-50 border border-emerald-200 text-emerald-950 font-bold flex items-center justify-center text-[10px]">T</span>
                  <span className="text-zinc-600 dark:text-zinc-300">Trabalho</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded bg-slate-600 text-white font-black flex items-center justify-center text-[10px]">F</span>
                  <span className="text-zinc-600 dark:text-zinc-300">Folga</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded bg-purple-100 border border-purple-200 text-purple-900 font-bold flex items-center justify-center text-[10px]">FE</span>
                  <span className="text-zinc-600 dark:text-zinc-300">Férias</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded bg-rose-100 border border-rose-200 text-rose-800 font-bold flex items-center justify-center text-[10px]">AT</span>
                  <span className="text-zinc-600 dark:text-zinc-300">Atestado</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded bg-zinc-300 text-zinc-800 font-bold flex items-center justify-center text-[10px]">LF</span>
                  <span className="text-zinc-600 dark:text-zinc-300">Loja Fechada</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded bg-fuchsia-100 border border-fuchsia-200 text-fuchsia-900 font-bold flex items-center justify-center text-[10px]">DO</span>
                  <span className="text-zinc-600 dark:text-zinc-300">Aniversário</span>
                </div>
              </div>
            </div>

            {/* Aviso de cadastros não exibidos no mês (movido do rodapé da grade para o painel lateral) */}
            {!isReadOnly && totalNonVisibleCount > 0 && (
              <div
                data-testid="grid-non-visible-employees-banner"
                className="p-2.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/50 space-y-2 text-[11px]"
              >
                <div className="flex items-start gap-1.5 text-amber-900 dark:text-amber-200 font-medium leading-snug">
                  <Icon name="visibility_off" className="text-sm text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    <strong>{totalNonVisibleCount}</strong>{' '}
                    {totalNonVisibleCount === 1 ? 'colaborador cadastrado não aparece' : 'colaboradores cadastrados não aparecem'} na grade deste mês
                    {hiddenEmployeesInMonth.length > 0 ? ` (${hiddenEmployeesInMonth.length} oculto${hiddenEmployeesInMonth.length > 1 ? 's' : ''}` : ' ('}
                    {hiddenEmployeesInMonth.length > 0 && outOfScopeEmployeesInMonth.length > 0 ? ' • ' : ''}
                    {outOfScopeEmployeesInMonth.length > 0 ? `${outOfScopeEmployeesInMonth.length} fora de vigência/desativado${outOfScopeEmployeesInMonth.length > 1 ? 's' : ''}` : ''}
                    {')'}. Os dados continuam salvos no banco.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowVisibilityModal(true)}
                  className="w-full py-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200 hover:bg-amber-100/60 font-bold text-[11px] transition-colors"
                >
                  Ver motivos / Reexibir
                </button>
              </div>
            )}
          </div>
        </aside>
      )}
      </div>

      {/* Recados Box in UI */}
      {showNotes && (
        <div className="bg-white dark:bg-zinc-950 p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm mt-2">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Icon name="campaign" className="text-orange-500" />
              <h3 className="text-[12px] font-black uppercase text-zinc-800 dark:text-zinc-100">Recados Importantes do Mês (Para Impressão)</h3>
            </div>
            <button 
              onClick={onCloseNotes}
              className="w-8 h-8 rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center justify-center text-zinc-400 hover:text-zinc-600 transition-all"
            >
              <Icon name="close" />
            </button>
          </div>
          <textarea
            value={monthNotes}
            onChange={(e) => onUpdateMonthNotes(e.target.value)}
            placeholder="Digite aqui os recados que devem aparecer no rodapé do PDF... (aprox. 450 caracteres cabem no espaço)"
            maxLength={450}
            className="w-full h-24 bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 text-sm font-medium focus:ring-2 focus:ring-orange-500 focus:border-transparent resize-none outline-none text-zinc-700 dark:text-zinc-300"
          />
          <div className="text-right mt-1 text-[11px] font-bold text-zinc-400">
            {monthNotes.length} / 450 caracteres
          </div>
        </div>
      )}

      {showGuideModal && (
        <OperationalGuideModal onClose={() => setShowGuideModal(false)} />
      )}

      {/* Modal / Painel Discreto de Visibilidade da Equipe */}
      {showVisibilityModal && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-zinc-950/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-zinc-900 rounded-[2rem] max-w-lg w-full shadow-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden flex flex-col max-h-[85vh]">
            {/* Modal Header */}
            <div className="p-5 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between bg-zinc-50/50 dark:bg-zinc-800/30">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-orange-500/10 text-orange-600 dark:text-orange-400 flex items-center justify-center font-bold">
                  <Icon name="visibility" className="text-xl" />
                </div>
                <div>
                  <h3 className="text-base font-black uppercase text-zinc-900 dark:text-zinc-100">Visibilidade da Equipe</h3>
                  <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                    Oculte colaboradores para planejar rascunhos de escala com discrição ou reexiba quando desejar.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowVisibilityModal(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                title="Fechar"
              >
                <Icon name="close" className="text-base" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto space-y-5 custom-scrollbar flex-1">
              {/* Seção 1: Ocultos neste mês */}
              {hiddenEmployeesInMonth.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase tracking-wider text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                      <Icon name="visibility_off" className="text-sm" />
                      <span>Ocultos na Grade deste Mês ({hiddenEmployeesInMonth.length})</span>
                    </span>
                    {onToggleHideEmployee && hiddenEmployeesInMonth.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          hiddenEmployeesInMonth.forEach(emp => onToggleHideEmployee(emp.id));
                        }}
                        className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline"
                      >
                        Exibir Todos
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-zinc-100 dark:divide-zinc-800 border border-amber-200 dark:border-amber-900/40 rounded-2xl bg-amber-50/30 dark:bg-amber-950/20 overflow-hidden">
                    {hiddenEmployeesInMonth.map(emp => (
                      <div key={emp.id} className="p-3 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-xl bg-zinc-200 dark:bg-zinc-700 text-zinc-600 dark:text-zinc-300 font-black text-xs flex items-center justify-center shrink-0">
                            {emp.name.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200 truncate block">
                              {emp.name}
                            </span>
                            <span className="text-[11px] text-zinc-400 font-medium">
                              {emp.cargo || 'Colaborador'}
                            </span>
                          </div>
                        </div>
                        {onToggleHideEmployee && (
                          <button
                            type="button"
                            onClick={() => onToggleHideEmployee(emp.id)}
                            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black uppercase tracking-wider flex items-center gap-1 shadow-sm transition-all active:scale-95 shrink-0"
                          >
                            <Icon name="visibility" className="text-xs" />
                            <span>Exibir</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Seção 2: Visíveis na grade */}
              <div className="space-y-2">
                <span className="text-xs font-black uppercase tracking-wider text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                  <Icon name="group" className="text-sm" />
                  <span>Visíveis na Grade ({eligibleEmployeesInMonth.filter(e => !isEmployeeHiddenInMonth(e, monthKey)).length})</span>
                </span>
                <div className="divide-y divide-zinc-100 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-2xl bg-white dark:bg-zinc-900 overflow-hidden">
                  {eligibleEmployeesInMonth
                    .filter(e => !isEmployeeHiddenInMonth(e, monthKey))
                    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
                    .map(emp => (
                      <div key={emp.id} className="p-3 flex items-center justify-between gap-3 hover:bg-zinc-50 dark:hover:bg-zinc-800/40 transition-colors">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-orange-400 to-amber-500 text-white font-black text-xs flex items-center justify-center shrink-0">
                            {emp.name.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200 truncate block">
                              {emp.name}
                            </span>
                            <span className="text-[11px] text-zinc-400 font-medium">
                              {emp.cargo || 'Colaborador'}
                            </span>
                          </div>
                        </div>
                        {onToggleHideEmployee && (
                          <button
                            type="button"
                            onClick={() => onToggleHideEmployee(emp.id)}
                            className="px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-500 dark:text-zinc-400 hover:text-rose-600 hover:border-rose-300 dark:hover:border-rose-800 text-[11px] font-bold uppercase tracking-wider flex items-center gap-1 transition-all active:scale-95 shrink-0"
                            title={`Ocultar ${emp.name} da grade neste mês`}
                          >
                            <Icon name="visibility_off" className="text-xs" />
                            <span>Ocultar</span>
                          </button>
                        )}
                      </div>
                    ))}
                </div>
              </div>

              {/* Seção 3: Fora de vigência contratual ou desativados neste mês (transparência contra sumiço visual) */}
              {outOfScopeEmployeesInMonth.length > 0 && (
                <div className="space-y-2">
                  <span className="text-xs font-black uppercase tracking-wider text-zinc-500 dark:text-zinc-400 flex items-center gap-1.5">
                    <Icon name="event_busy" className="text-sm" />
                    <span>Fora de Vigência / Desativados neste Mês ({outOfScopeEmployeesInMonth.length})</span>
                  </span>
                  <div className="divide-y divide-zinc-100 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-2xl bg-zinc-50/70 dark:bg-zinc-900/60 overflow-hidden">
                    {outOfScopeEmployeesInMonth.map(({ emp, diagnosis }) => (
                      <div key={emp.id} className="p-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200 truncate block">
                            {emp.name}
                          </span>
                          <span className="text-[11px] text-amber-700 dark:text-amber-300 font-semibold block">
                            {diagnosis.reasonLabel}
                          </span>
                        </div>
                        {onEditEmployee && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowVisibilityModal(false);
                              onEditEmployee(emp.id);
                            }}
                            className="px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:border-orange-400 text-[11px] font-bold shrink-0"
                          >
                            Ver Cadastro
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-800/30 flex justify-end">
              <button
                type="button"
                onClick={() => setShowVisibilityModal(false)}
                className="px-5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-900 font-black text-xs uppercase tracking-wider transition-all"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Filter Bottom Sheet Drawer */}
      <MobileFilterDrawer
        isOpen={showMobileFilterDrawer}
        onClose={() => setShowMobileFilterDrawer(false)}
        filter={filter}
        onFilterChange={onFilterChange}
        onlyWorkingToday={onlyWorkingToday}
        setOnlyWorkingToday={setOnlyWorkingToday}
        selectedGroup={selectedGroup}
        setSelectedGroup={setSelectedGroup}
        contractFilter={contractFilter}
        setContractFilter={setContractFilter}
        tacticalDisplayMode={tacticalDisplayMode}
        onToggleTacticalDisplayMode={onToggleTacticalDisplayMode}
        isCompactMode={isCompactMode}
        setIsCompactMode={setIsCompactMode}
        hidePastDays={hidePastDays}
        setHidePastDays={setHidePastDays}
        isCurrentMonth={isCurrentMonth}
        cycleBadgesMode={legacyCycleMode}
        setCycleBadgesMode={setLegacyCycleMode}
        onResetFilters={() => {
          onFilterChange('all');
          setOnlyWorkingToday(false);
          setSelectedGroup(null);
          setContractFilter('all');
          setHidePastDays(false);
        }}
      />
    </div>
  );
};
