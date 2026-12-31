
import React, { useState, useMemo, useCallback, useEffect, useRef, Suspense, lazy } from 'react';
import { useDialog } from './contexts/DialogContext';
import { useLocalStorage, useLocalPreference, useSyncStatus, hasPendingCloudSync, setCloudEmployeesGuardEnabled, SyncConflictEventDetail } from './hooks/useLocalStorage';
import { useScheduleFilters } from './hooks/useScheduleFilters';
import { 
  applyMonthUpdate, 
  applyHoursOnly,
  applyFolgasOnly,
  generateCleanMonthSchedule,
  generateMonthForEmployee,
  getShiftClassification,
  detectScheduleDiffs,
  resolveTacticalDay, 
  findSundayViolations, 
  optimizeProtectedDays,
} from './hooks/useScheduleEngine';

import { Header } from './components/Header';

import { ShiftGrid } from './components/ShiftGrid';
import { DaySummaryCard } from './components/DaySummaryCard';
import { Icon } from './components/Icon';
import { Login } from './components/Login';
import { useHolidayCredits } from './hooks/useHolidayCredits';
import { PLACEHOLDER_EMPLOYEE, PLACEHOLDER_EMPLOYEE_ID, buildHolidaySet, DEFAULT_JORNADA_SETTINGS, getDefaultProtectedDays, isEmployeeHiddenInMonth, APPRENTICE_WORK_PERIOD } from './constants';
import { Employee, MonthYear, Holiday, JornadaSettings, OfficialScheduleSnapshot, TacticalDisplayMode, ProtectedDaysConfig, ProtectedDaysMap, AuditLogEntry, MonthGuidelines, AllocationReport, SchedulePublishConfig } from './types';
import { EmployeeScheduleCard } from './components/EmployeeScheduleCard';
import { InconsistencyModal } from './components/InconsistencyModal';
import { detectInconsistencies } from './components/InconsistencyPanel';
import { buildScheduleSuggestions } from './src/engine/audit/schedule-intelligence';
import { SyncBlockingOverlay } from './components/SyncBlockingOverlay';
import { PresetOptionsModal } from './components/PresetOptionsModal';
import { ScheduleDiffModal } from './components/ScheduleDiffModal';
import { MobileEmployerViewer } from './components/MobileEmployerViewer';
import { ProtectedDaysModal } from './components/ProtectedDaysModal';
import { CreateMonthModal } from './components/CreateMonthModal';
import { DailyScheduleModulatorModal } from './components/DailyScheduleModulatorModal';
import { RefreshMonthModal } from './components/RefreshMonthModal';
import { SaveChangesModal, SaveChangesModalMode, SyncConflictModalContext } from './components/SaveChangesModal';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import {
  SaveChangeItem,
  SaveHistoryEntry,
  appendSaveHistory,
  computeEmployeeSaveDiffs,
  computeGenericKeyDiffs,
  loadLastSavedEmployeesSnapshot,
  loadSaveHistory,
  persistLastSavedEmployeesSnapshot,
} from './src/services/saveChangeTracker';
import {
  isPlaceholderOnlyEmployees,
  mergeEmployeesThreeWay,
  registerExplicitEmployeePurge,
} from './src/services/syncVersionControl';
import { generateStableEmployeeId } from './src/services/relationalEmployeeSync';
import { PrintPeriodModal } from './components/PrintPeriodModal';
import { analyzeMonthRefresh, applyMonthRefresh } from './src/engine/orchestration/refresh-month';
import { applyMonthUpdateWithReport, generateCleanMonthScheduleWithReport } from './src/engine/orchestration/month-generator';
import { normalizeProtectedDaysDetails } from './src/engine/config/schedule-constants';
import { resolveMonthGuidelines } from './src/engine/config/guidelines';
import { migrateJornadaSettings, migrateMonthGuidelines } from './src/services/scheduleMigrationService';
import { verifyEmployeePassword, hashEmployeePassword, isHashedPassword } from './src/utils/passwordHash';
import { AuditJustificationModal, AuditImpactPreview } from './components/AuditJustificationModal';
import { MobileNavBar } from './components/MobileNavBar';
import { ScheduleSkeleton } from './components/ScheduleSkeleton';

// Lazy-loaded secondary views to keep the initial PWA bundle lean (bundle-dynamic-imports)
const TeamView = lazy(() => import('./components/TeamView').then(m => ({ default: m.TeamView })));
const AnalysisPanel = lazy(() => import('./components/AnalysisPanel').then(m => ({ default: m.AnalysisPanel })));
const HolidayManager = lazy(() => import('./components/HolidayManager').then(m => ({ default: m.HolidayManager })));
const DataManager = lazy(() => import('./components/DataManager').then(m => ({ default: m.DataManager })));
const WorkedHolidaysList = lazy(() => import('./components/WorkedHolidaysList').then(m => ({ default: m.WorkedHolidaysList })));
const CleaningSchedule = lazy(() => import('./components/CleaningSchedule').then(m => ({ default: m.CleaningSchedule })));
const PatrolSchedule = lazy(() => import('./components/PatrolSchedule').then(m => ({ default: m.PatrolSchedule })));
const SectionManager = lazy(() => import('./components/SectionManager').then(m => ({ default: m.SectionManager })));
const PrintableSchedule = lazy(() => import('./components/PrintableSchedule').then(m => ({ default: m.PrintableSchedule })));
const HelpCenter = lazy(() => import('./components/HelpCenter').then(m => ({ default: m.HelpCenter })));
const JornadaManager = lazy(() => import('./components/JornadaManager').then(m => ({ default: m.JornadaManager })));
const RequestManager = lazy(() => import('./components/RequestManager').then(m => ({ default: m.RequestManager })));
import { migrateLegacyEmployeeData } from './src/services/scheduleMigrationService';
import { getEffectiveShiftsForMonth, resolveDecisionReason } from './src/engine/shifts/effective-shift';
import { getLeadingCrossoverWeekDaysCount } from './src/engine/config/monday-weeks';
import { useScheduleExport } from './hooks/useScheduleExport';
import { useHolidayHandlers } from './hooks/useHolidayHandlers';
import { useScheduleCommands } from './hooks/useScheduleCommands';
import { useScheduleHistory } from './hooks/useScheduleHistory';
import { STORAGE_KEYS } from './src/infrastructure/storage/storageKeys';
import { getAuthSession, setAuthSession, AuthSession } from './src/infrastructure/storage/sessionAuthAdapter';
import { executeManualSave, determineSaveFeedback } from './src/infrastructure/storage/persistenceCoordinator';

const App: React.FC = () => {
  const [employeesRaw, setEmployeesRaw, refreshEmployees, employeesLoadState] = useLocalStorage<Employee[]>(STORAGE_KEYS.employees, [PLACEHOLDER_EMPLOYEE]);
  const {
    employees,
    setEmployees,
    undo,
    redo,
    canUndo,
    canRedo,
    lastUndoDescription,
    lastRedoDescription,
  } = useScheduleHistory(employeesRaw, setEmployeesRaw);

  const [historyToast, setHistoryToast] = useState<{
    message: string;
    actionLabel?: string;
    onAction?: () => void;
    type?: 'info' | 'success' | 'undo';
  } | null>(null);

  const handleUndoRef = useRef<() => void>(() => {});
  const handleRedoRef = useRef<() => void>(() => {});

  const handleUndo = useCallback(() => {
    const undone = undo();
    if (undone) {
      setHistoryToast({
        message: `Desfeito: ${undone.description}`,
        actionLabel: 'Refazer (Ctrl+Y)',
        onAction: () => handleRedoRef.current(),
        type: 'undo',
      });
    }
  }, [undo]);

  const handleRedo = useCallback(() => {
    const redone = redo();
    if (redone) {
      setHistoryToast({
        message: `Refeito: ${redone.description}`,
        actionLabel: 'Desfazer (Ctrl+Z)',
        onAction: () => handleUndoRef.current(),
        type: 'success',
      });
    }
  }, [redo]);

  handleUndoRef.current = handleUndo;
  handleRedoRef.current = handleRedo;

  useEffect(() => {
    if (!historyToast) return;
    const timer = setTimeout(() => {
      setHistoryToast(null);
    }, 7000);
    return () => clearTimeout(timer);
  }, [historyToast]);

  const [jornadaSettings, setJornadaSettings] = useLocalStorage<JornadaSettings>(STORAGE_KEYS.jornadaSettings, DEFAULT_JORNADA_SETTINGS);
  const [showCreateMonthModal, setShowCreateMonthModal] = useState(false);
  const [createMonthTargetMY, setCreateMonthTargetMY] = useState<MonthYear | null>(null);

  const activeJornadaSettings = useMemo(() => ({
    ...DEFAULT_JORNADA_SETTINGS,
    ...jornadaSettings,
    shiftHours: {
      ...DEFAULT_JORNADA_SETTINGS.shiftHours,
      ...(jornadaSettings?.shiftHours || {}),
    },
    lunchRules: {
      ...DEFAULT_JORNADA_SETTINGS.lunchRules,
      ...(jornadaSettings?.lunchRules || {}),
    },
    shiftCoverage: {
      ...DEFAULT_JORNADA_SETTINGS.shiftCoverage!,
      ...(jornadaSettings?.shiftCoverage || {}),
      defaultWeekday: {
        ...DEFAULT_JORNADA_SETTINGS.shiftCoverage!.defaultWeekday,
        ...(jornadaSettings?.shiftCoverage?.defaultWeekday || {}),
      },
      byWeekday: {
        ...(jornadaSettings?.shiftCoverage?.byWeekday || {}),
      },
    },
  }), [jornadaSettings]);

  const migratedJornadaSettings = useMemo(
    () => migrateJornadaSettings(activeJornadaSettings),
    [activeJornadaSettings]
  );

  const [customHolidays, setCustomHolidays] = useLocalStorage<Holiday[]>(STORAGE_KEYS.customHolidays, []);
  const [deletedNationalHolidays, setDeletedNationalHolidays] = useLocalStorage<string[]>(STORAGE_KEYS.deletedNationalHolidays, []);
  const [monthNotes, setMonthNotes] = useLocalStorage<Record<string, string>>(STORAGE_KEYS.monthNotes, {});
  const [trackingStartDate, setTrackingStartDate] = useLocalStorage<string>(STORAGE_KEYS.trackingStart, `${new Date().getFullYear()}-01-01`);
  const [officialSnapshots, setOfficialSnapshots] = useLocalStorage<Record<string, OfficialScheduleSnapshot>>(STORAGE_KEYS.officialSnapshots, {});
  const [protectedDaysMap, setProtectedDaysMap] = useLocalStorage<ProtectedDaysMap>(STORAGE_KEYS.protectedDays, {});
  const [monthGuidelines, setMonthGuidelines] = useLocalStorage<Record<string, MonthGuidelines>>(STORAGE_KEYS.monthGuidelines, {});
  const [lastAllocationReport, setLastAllocationReport] = useState<AllocationReport | null>(null);
  const [showProtectedModal, setShowProtectedModal] = useState(false);
  
  const syncStatus = useSyncStatus();
  const [showDayDetail, setShowDayDetail] = useState(false);
  const [showPresetModal, setShowPresetModal] = useState(false);
  const [presetInitialEmpId, setPresetInitialEmpId] = useState<string | null>(null);
  const [editingTeamEmpId, setEditingTeamEmpId] = useState<string | null>(null);
  const [showDiffModal, setShowDiffModal] = useState(false);
  const [showPrintPeriodModal, setShowPrintPeriodModal] = useState(false);
  const [publishConfig, setPublishConfig] = useState<SchedulePublishConfig>({ periodType: 'full_month' });
  const [currentView, setCurrentView] = useState<string>('grid');
  const [currentMY, setCurrentMY] = useState<MonthYear>({ month: new Date().getMonth(), year: new Date().getFullYear() });
  const handleMonthChange = useCallback((newMY: MonthYear | ((prev: MonthYear) => MonthYear)) => {
    setCurrentMY(newMY);
  }, []);
  const [sectionAssignments, setSectionAssignments] = useLocalStorage<Record<string, any>>(STORAGE_KEYS.sectionAssignments, {});
  const [validatedMonths, setValidatedMonths, refreshValidatedMonths, validatedMonthsLoadState] = useLocalStorage<Record<string, boolean>>(STORAGE_KEYS.validatedMonths, {});

  const isCloudReady = employeesLoadState.isLoaded && validatedMonthsLoadState.isLoaded;
  const initialCloudLoadError =
    (!employeesLoadState.isLoaded && employeesLoadState.error) ||
    (!validatedMonthsLoadState.isLoaded && validatedMonthsLoadState.error) ||
    null;
  const isInitialCloudLoading = !isCloudReady && !initialCloudLoadError;

  const [isCloudLoadSlow, setIsCloudLoadSlow] = useState(false);
  const [loadStageTick, setLoadStageTick] = useState(0);

  useEffect(() => {
    if (!isInitialCloudLoading) {
      setIsCloudLoadSlow(false);
      setLoadStageTick(0);
      return;
    }
    const stageTimer = window.setTimeout(() => setLoadStageTick(1), 1500);
    const slowTimer = window.setTimeout(() => setIsCloudLoadSlow(true), 4000);
    return () => {
      window.clearTimeout(stageTimer);
      window.clearTimeout(slowTimer);
    };
  }, [isInitialCloudLoading]);

  const monthNamesLower = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const currentMonthLabelLower = monthNamesLower[currentMY.month] || 'mês atual';
  const cloudLoadingStageText =
    !employeesLoadState.isLoaded && loadStageTick === 0
      ? 'Carregando equipe…'
      : `Carregando escala de ${currentMonthLabelLower}…`;

  const handleRetryInitialCloudLoad = useCallback(() => {
    setIsCloudLoadSlow(false);
    setLoadStageTick(0);
    if (!employeesLoadState.isLoaded) void refreshEmployees();
    if (!validatedMonthsLoadState.isLoaded) void refreshValidatedMonths();
  }, [employeesLoadState.isLoaded, validatedMonthsLoadState.isLoaded, refreshEmployees, refreshValidatedMonths]);
  const [selectedDayIdx, setSelectedDayIdx] = useState(new Date().getDate() - 1);
  const [showInconsistencyModal, setShowInconsistencyModal] = useState(false);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  // Preferências por dispositivo: NÃO sincronizam com a nuvem (evita propagar a escolha de um celular para toda a loja)
  const [viewerModeType, setViewerModeType] = useLocalPreference<'personal' | 'grid'>(STORAGE_KEYS.viewerModeType, 'personal');
  const [viewerSelectedEmpId, setViewerSelectedEmpId] = useLocalPreference<string>(STORAGE_KEYS.viewerSelectedEmpId, '');
  const [auditLogs, setAuditLogs] = useLocalStorage<AuditLogEntry[]>(STORAGE_KEYS.auditLogs, []);
  const [pendingAuditAction, setPendingAuditAction] = useState<{
    impacts: AuditImpactPreview[];
    onConfirm: (justification: string) => void;
  } | null>(null);
  const [auth, setAuth] = useState<AuthSession>(() => getAuthSession());

  const updateAuth = useCallback((newAuth: AuthSession | ((prev: AuthSession) => AuthSession)) => {
    setAuth(prev => {
      const next = typeof newAuth === 'function' ? newAuth(prev) : newAuth;
      setAuthSession(next);
      return next;
    });
  }, []);
  const [authenticatedEmployeeId, setAuthenticatedEmployeeId] = useState<string | null>(null);
  const {
    filter,
    contractFilter,
    onlyWorkingToday,
    selectedGroup,
    setFilter,
    setContractFilter,
    setOnlyWorkingToday,
    setSelectedGroup,
    clearFilters: handleClearFilters,
  } = useScheduleFilters();

  const [isDarkMode] = useLocalPreference<boolean>(STORAGE_KEYS.darkMode, false);
  const [tacticalDisplayMode, setTacticalDisplayMode] = useLocalPreference<TacticalDisplayMode>(STORAGE_KEYS.tacticalDisplayMode, 'off');
  const [densityMode, setDensityMode] = useLocalPreference<'clean' | 'audit'>('rhescala_cycle_badges_mode', 'clean');
  const { showDialog } = useDialog();
  const [waModal, setWaModal] = useState<{ show: boolean; dayIdx: number }>({ show: false, dayIdx: 0 });
  const [showHelp, setShowHelp] = useState(false);
  const [selectedEmployeeForCard, setSelectedEmployeeForCard] = useState<Employee | null>(null);
  const [employeeCardInitialTab, setEmployeeCardInitialTab] = useState<'mes' | 'atual' | 'pedidos' | 'atestado'>('mes');
  const [employeeCardInitialDate, setEmployeeCardInitialDate] = useState<string | undefined>(undefined);

  const monthKey = `${currentMY.year}-${String(currentMY.month + 1).padStart(2, '0')}`;
  const isReadOnly = auth.role === 'viewer';
  const isValidated = validatedMonths[monthKey] || false;

  useEffect(() => {
    if (isReadOnly && currentView !== 'grid') {
      setCurrentView('grid');
    }
  }, [isReadOnly, currentView]);

  useEffect(() => {
    const maxDayIdx = new Date(currentMY.year, currentMY.month + 1, 0).getDate() - 1;
    setSelectedDayIdx(prev => Math.min(Math.max(0, prev), Math.max(0, maxDayIdx)));
  }, [currentMY.year, currentMY.month]);

  const activeProtectedDays = useMemo<ProtectedDaysConfig>(() => {
    return protectedDaysMap[monthKey] ?? getDefaultProtectedDays(currentMY.month);
  }, [protectedDaysMap, monthKey, currentMY.month]);

  const handleSaveProtectedConfig = useCallback((newConfig: ProtectedDaysConfig) => {
    if (auth.role === 'viewer') return;
    setProtectedDaysMap(prev => ({
      ...prev,
      [monthKey]: newConfig
    }));
  }, [auth.role, monthKey, setProtectedDaysMap]);

  const handleOptimizeScheduleWithProtectedDays = useCallback((configToUse?: ProtectedDaysConfig) => {
    const config = configToUse ?? activeProtectedDays;
    const details = normalizeProtectedDaysDetails(config);
    const peakDaysFromConfig = Object.keys(details).map(Number).filter(n => !isNaN(n));
    const resolvedGuidelines = resolveMonthGuidelines(
      currentMY.month,
      migratedJornadaSettings,
      monthGuidelines[monthKey],
      peakDaysFromConfig.length > 0 ? { peakDays: peakDaysFromConfig } : undefined
    );

    const { data: optimized, report } = applyMonthUpdateWithReport(
      employees,
      currentMY.year,
      currentMY.month,
      customHolidays,
      deletedNationalHolidays,
      migratedJornadaSettings,
      config,
      'suggested_retro',
      undefined,
      undefined,
      resolvedGuidelines
    );
    setLastAllocationReport(report);

    setEmployees(prev => prev.map(emp => {
      if (optimized[emp.id]) {
        return {
          ...emp,
          shifts: { ...emp.shifts, [monthKey]: optimized[emp.id].shifts },
          decisionReasons: {
            ...(emp.decisionReasons || {}),
            [monthKey]: optimized[emp.id].decisionReasons || {}
          },
          dailyAssignedRoles: {
            ...(emp.dailyAssignedRoles || {}),
            [monthKey]: optimized[emp.id].dailyAssignedRoles || {}
          }
        };
      }
      return emp;
    }));

    showDialog({
      title: 'Otimização Concluída',
      message: 'Escala sazonal e dias protegidos otimizados preservando piso de 70% e meta de 80% nos dias úteis/sábados e regras específicas de domingo!'
    });
  }, [activeProtectedDays, employees, currentMY.year, currentMY.month, monthKey, customHolidays, deletedNationalHolidays, migratedJornadaSettings, monthGuidelines, setEmployees, showDialog]);

  const scheduleDiffs = useMemo(
    () => detectScheduleDiffs(officialSnapshots[monthKey], employees, currentMY),
    [officialSnapshots, employees, currentMY, monthKey]
  );

  const activeInconsistencies = useMemo(
    () => detectInconsistencies(employees, currentMY.year, currentMY.month, new Date(), {
      lfCountsAsRest: Boolean(migratedJornadaSettings.rulesConfig?.lfCountsAsRest),
      customHolidays,
      deletedNationalHolidays,
      minSundayWorkers: migratedJornadaSettings.minSundayWorkers,
      jornadaSettings: migratedJornadaSettings,
    }),
    [employees, currentMY, migratedJornadaSettings, customHolidays, deletedNationalHolidays]
  );

  const activeSuggestionsCount = useMemo(
    () => {
      const floorRatio = migratedJornadaSettings.rulesConfig?.coverageMinFloor ?? 0.7;
      const eligibleCount = employees.filter(
        e => e.status === 'active' && !e.isYoungApprentice && !isEmployeeHiddenInMonth(e, monthKey)
      ).length;
      return buildScheduleSuggestions(employees, currentMY.year, currentMY.month, {
        customHolidays,
        lfCountsAsRest: Boolean(migratedJornadaSettings.rulesConfig?.lfCountsAsRest),
        minSundayWorkers: migratedJornadaSettings.minSundayWorkers,
        minWorkersPerDay: eligibleCount > 0 ? Math.max(1, Math.ceil(eligibleCount * floorRatio)) : undefined,
      }).length;
    },
    [employees, currentMY, monthKey, customHolidays, migratedJornadaSettings]
  );

  const [isSaving, setIsSaving] = useState(false);
  const [isJustSaved, setIsJustSaved] = useState(false);

  // Rastreamento de mudanças entre saves e guarda contra sobrescritas silenciosas
  const lastSavedEmployeesRef = useRef<Employee[]>(
    loadLastSavedEmployeesSnapshot() || employees
  );
  const [saveBaselineVersion, setSaveBaselineVersion] = useState(0);
  const [saveHistory, setSaveHistory] = useState<SaveHistoryEntry[]>(() => loadSaveHistory());
  const [saveChangesModal, setSaveChangesModal] = useState<{
    isOpen: boolean;
    mode: SaveChangesModalMode;
  }>({ isOpen: false, mode: 'history' });
  const [pendingCloudGuard, setPendingCloudGuard] = useState<{
    diffs: SaveChangeItem[];
    cloudData: Employee[];
    resolve: (useCloud: boolean) => void;
  } | null>(null);
  const [pendingSyncConflict, setPendingSyncConflict] = useState<{
    detail: SyncConflictEventDetail;
    context: SyncConflictModalContext;
  } | null>(null);

  const pendingSaveChanges = useMemo(
    () => computeEmployeeSaveDiffs(lastSavedEmployeesRef.current, employees),
    [employees, saveBaselineVersion]
  );
  const pendingSaveChangesCountRef = useRef(0);
  pendingSaveChangesCountRef.current = pendingSaveChanges.length;

  // Inicializa snapshot persistido somente após a carga real da nuvem (nunca grava o estado semente)
  useEffect(() => {
    if (!isCloudReady) return;
    if (!loadLastSavedEmployeesSnapshot() && employees.length > 0 && !isPlaceholderOnlyEmployees(employees)) {
      lastSavedEmployeesRef.current = employees;
      persistLastSavedEmployeesSnapshot(employees);
      setSaveBaselineVersion(v => v + 1);
    }
  }, [isCloudReady, employees]);

  const performManualSave = useCallback(async () => {
    if (!isCloudReady || isSaving) return;
    setIsSaving(true);

    try {
      const diffsToRecord = computeEmployeeSaveDiffs(lastSavedEmployeesRef.current, employees);
      const saveResult = await executeManualSave({
        employees,
        jornadaSettings,
        customHolidays,
        deletedNationalHolidays,
        monthNotes,
        trackingStartDate,
        officialSnapshots,
        protectedDaysMap,
        sectionAssignments,
        validatedMonths,
        auditLogs
      });

      const feedback = determineSaveFeedback(saveResult);

      if (saveResult.localSuccess) {
        if (diffsToRecord.length > 0) {
          setSaveHistory(appendSaveHistory(diffsToRecord, 'manual_save'));
        }
        lastSavedEmployeesRef.current = employees;
        persistLastSavedEmployeesSnapshot(employees);
        setSaveBaselineVersion(v => v + 1);
      }

      if (feedback.status === 'full_success') {
        setIsJustSaved(true);
        setTimeout(() => setIsJustSaved(false), 3000);
      } else {
        showDialog({
          title: feedback.title || 'Aviso de Sincronização',
          message: feedback.message || '',
          type: 'alert'
        });
      }
    } catch (err) {
      console.error('Erro no salvamento local:', err);
      showDialog({
        title: 'Erro de Salvamento Local',
        message: 'Não foi possível concluir o salvamento local das alterações. O armazenamento do navegador pode estar indisponível ou esgotado. Tente novamente.',
        type: 'alert'
      });
    } finally {
      setIsSaving(false);
    }
  }, [
    employees,
    jornadaSettings,
    customHolidays,
    deletedNationalHolidays,
    monthNotes,
    trackingStartDate,
    officialSnapshots,
    protectedDaysMap,
    sectionAssignments,
    validatedMonths,
    auditLogs,
    isCloudReady,
    isSaving,
    showDialog
  ]);

  const handleManualSave = useCallback(async () => {
    if (!isCloudReady || isSaving) return;
    const diffs = computeEmployeeSaveDiffs(lastSavedEmployeesRef.current, employees);
    if (diffs.length > 0) {
      setSaveChangesModal({ isOpen: true, mode: 'confirm_save' });
      return;
    }
    await performManualSave();
  }, [isCloudReady, isSaving, employees, performManualSave]);

  // Atalhos de teclado globais: Ctrl+S (Salvar), Ctrl+Z (Desfazer), Ctrl+Y / Ctrl+Shift+Z (Refazer)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const modifier = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      // Ctrl+K / Cmd+K funciona mesmo quando um campo está focado (P3: Busca / Comando Rápido)
      if (modifier && key === 'k') {
        e.preventDefault();
        if (auth.role === 'admin') {
          setShowCommandPalette(prev => !prev);
        }
        return;
      }

      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }

      if (!modifier) return;

      if (key === 's') {
        e.preventDefault();
        if (auth.role === 'admin') {
          handleManualSave();
        }
      } else if (!e.shiftKey && key === 'z') {
        e.preventDefault();
        if (auth.role === 'admin' && canUndo) {
          handleUndo();
        }
      } else if (key === 'y' || (e.shiftKey && key === 'z')) {
        e.preventDefault();
        if (auth.role === 'admin' && canRedo) {
          handleRedo();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleManualSave, auth.role, canUndo, canRedo, handleUndo, handleRedo]);

  // Listeners globais para eventos de conflito e falha persistente de sincronização
  useEffect(() => {
    const handleSyncConflict = (event: Event) => {
      const customEvent = event as CustomEvent<SyncConflictEventDetail>;
      if (!customEvent.detail || typeof customEvent.detail.resolve !== 'function') return;

      const detail = customEvent.detail;
      const { key, baseData, localData, cloudData, source = 'polling', localHash, cloudHash } = detail;
      const keyLabel =
        key === STORAGE_KEYS.employees
          ? 'Colaboradores e Escala'
          : key === STORAGE_KEYS.validatedMonths
            ? 'Oficialização do Mês'
            : key === STORAGE_KEYS.monthNotes
              ? 'Observações do Mês'
              : key === STORAGE_KEYS.jornadaSettings
                ? 'Configurações de Jornada'
                : key === STORAGE_KEYS.protectedDays
                  ? 'Dias Protegidos / Picos'
                  : key === STORAGE_KEYS.customHolidays
                    ? 'Feriados Customizados'
                    : key;

      const baselineForCloudDiff = baseData ?? localData;
      const cloudChanges = computeGenericKeyDiffs(key, baselineForCloudDiff, cloudData);
      const localChanges = baseData ? computeGenericKeyDiffs(key, baseData, localData) : [];

      const mergeResult =
        key === STORAGE_KEYS.employees && Array.isArray(localData) && Array.isArray(cloudData)
          ? mergeEmployeesThreeWay(
              Array.isArray(baseData) ? (baseData as Employee[]) : null,
              localData as Employee[],
              cloudData as Employee[]
            )
          : null;

      setPendingSyncConflict({
        detail,
        context: {
          keyLabel,
          source,
          localHash,
          cloudHash,
          cloudChanges,
          localChanges,
          mergeResult,
        },
      });
      setSaveChangesModal({ isOpen: true, mode: 'sync_conflict' });
    };

    const handleSyncPersistentError = (event: Event) => {
      const customEvent = event as CustomEvent<{ key: string; data?: unknown }>;
      const key = customEvent.detail?.key || 'dados';
      const keyLabel = key === STORAGE_KEYS.employees ? 'Colaboradores / Escala' : key;

      showDialog({
        title: 'Falha na Sincronização em Nuvem',
        message: `Não foi possível enviar os dados de "${keyLabel}" para a planilha após várias tentativas. As alterações continuam salvas com segurança no cache local deste computador. Verifique a conexão com a internet ou realize um backup no Painel de Dados.`,
        type: 'alert'
      });
    };

    const handleLocalStorageError = (event: Event) => {
      const customEvent = event as CustomEvent<{ key: string; error?: unknown }>;
      const key = customEvent.detail?.key || 'dados';
      showDialog({
        title: 'Armazenamento Local Indisponível',
        message: `Não foi possível gravar "${key}" no cache local do navegador (cota cheia ou modo privado restrito). Faça um backup imediato ou libere espaço antes de fechar a página.`,
        type: 'alert'
      });
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasPendingCloudSync() || isSaving || pendingSaveChangesCountRef.current > 0) {
        e.preventDefault();
        e.returnValue = 'Existem alterações pendentes ainda não salvas na planilha. Deseja realmente sair?';
        return e.returnValue;
      }
    };

    const handleCloudEmployeesGuard = (event: Event) => {
      const customEvent = event as CustomEvent<{
        localData: Employee[];
        cloudData: Employee[];
        resolve: (useCloud: boolean) => void;
      }>;
      if (!customEvent.detail || typeof customEvent.detail.resolve !== 'function') return;
      const { localData, cloudData, resolve } = customEvent.detail;
      const diffs = computeEmployeeSaveDiffs(localData, cloudData);
      if (diffs.length === 0) {
        resolve(true);
        return;
      }
      setPendingCloudGuard({ diffs, cloudData, resolve });
      setSaveChangesModal({ isOpen: true, mode: 'cloud_guard' });
    };

    const handleEmployeesAutoSaved = (event: Event) => {
      const customEvent = event as CustomEvent<{ employees: Employee[]; source: 'auto_sync' }>;
      const savedEmps = customEvent.detail?.employees;
      if (!Array.isArray(savedEmps)) return;
      const diffs = computeEmployeeSaveDiffs(lastSavedEmployeesRef.current, savedEmps);
      if (diffs.length > 0) {
        setSaveHistory(appendSaveHistory(diffs, 'auto_sync'));
      }
      lastSavedEmployeesRef.current = savedEmps;
      persistLastSavedEmployeesSnapshot(savedEmps);
      setSaveBaselineVersion(v => v + 1);
    };

    const handleEmployeesCloudLoaded = (event: Event) => {
      const customEvent = event as CustomEvent<{ employees: Employee[] }>;
      const loadedEmps = customEvent.detail?.employees;
      if (!Array.isArray(loadedEmps)) return;
      lastSavedEmployeesRef.current = loadedEmps;
      persistLastSavedEmployeesSnapshot(loadedEmps);
      setSaveBaselineVersion(v => v + 1);
    };

    const handleAntiDropRescued = (event: Event) => {
      const customEvent = event as CustomEvent<{ rescuedEmployees: Employee[] }>;
      const rescued = customEvent.detail?.rescuedEmployees || [];
      if (rescued.length === 0) return;
      const names = rescued.slice(0, 3).map(e => e.name).join(', ');
      const extra = rescued.length > 3 ? ` e +${rescued.length - 3}` : '';
      setHistoryToast({
        message: `Proteção Anti-Perda: ${rescued.length} cadastro(s) preservado(s) da planilha (${names}${extra})`,
        type: 'success',
      });
    };

    setCloudEmployeesGuardEnabled(true);
    window.addEventListener('sync-conflict', handleSyncConflict);
    window.addEventListener('sync-employees-guard', handleCloudEmployeesGuard);
    window.addEventListener('sync-employees-saved', handleEmployeesAutoSaved);
    window.addEventListener('sync-employees-cloud-loaded', handleEmployeesCloudLoaded);
    window.addEventListener('sync-anti-drop-rescued', handleAntiDropRescued);
    window.addEventListener('sync-persistent-error', handleSyncPersistentError);
    window.addEventListener('local-storage-error', handleLocalStorageError);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      setCloudEmployeesGuardEnabled(false);
      window.removeEventListener('sync-conflict', handleSyncConflict);
      window.removeEventListener('sync-employees-guard', handleCloudEmployeesGuard);
      window.removeEventListener('sync-employees-saved', handleEmployeesAutoSaved);
      window.removeEventListener('sync-employees-cloud-loaded', handleEmployeesCloudLoaded);
      window.removeEventListener('sync-anti-drop-rescued', handleAntiDropRescued);
      window.removeEventListener('sync-persistent-error', handleSyncPersistentError);
      window.removeEventListener('local-storage-error', handleLocalStorageError);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [showDialog, isSaving]);

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const handleGoToToday = useCallback(() => {
    const now = new Date();
    setCurrentMY({ month: now.getMonth(), year: now.getFullYear() });
    setSelectedDayIdx(now.getDate() - 1);
    setCurrentView('grid');
    setIsMobileMenuOpen(false);
  }, []);
  
  const onToggleValidation = useCallback(async () => {
    const newVal = !isValidated;
    const monthName = new Date(currentMY.year, currentMY.month).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

    if (newVal) {
      // Oficializar com resumo explícito de impacto (P4)
      const hasExistingSnapshot = !!officialSnapshots[monthKey];
      const activeTeamCount = employees.filter(e => e.status === 'active' && !isEmployeeHiddenInMonth(e, monthKey)).length;
      const alertSummaryLine =
        activeInconsistencies.length > 0
          ? `\n• Alertas pendentes na escala: ${activeInconsistencies.length} (recomendado revisar antes de publicar)`
          : '\n• Conformidade CLT / 5x2: 0 alertas pendentes';
      const pendingSaveLine =
        pendingSaveChanges.length > 0
          ? `\n• Alterações locais aguardando salvamento: ${pendingSaveChanges.length}`
          : '';
      const impactSummary = `\n\nResumo de impacto:\n• Colaboradores ativos publicados: ${activeTeamCount}${alertSummaryLine}${pendingSaveLine}`;
      let createSnapshot = true;

      if (hasExistingSnapshot) {
        const choice = await showDialog({
          title: 'Oficializar e Publicar Escala',
          message: `A escala de ${monthName} já possui uma versão oficial anterior. Deseja gravar um novo marco oficial para auditoria de mudanças futuras?${impactSummary}`,
          type: 'confirm'
        });
        createSnapshot = !!choice;
      } else {
        const confirmed = await showDialog({
          title: 'Oficializar e Publicar Escala',
          message: `Confirmar publicação oficial da escala de ${monthName}? Ela ficará visível para toda a equipe e congelará um marco oficial para rastrear ajustes posteriores.${impactSummary}`,
          type: 'confirm'
        });
        if (!confirmed) return;
      }

      setValidatedMonths(prev => ({ ...prev, [monthKey]: true }));

      if (createSnapshot) {
        const currentGuidelines = resolveMonthGuidelines(
          currentMY.month,
          migratedJornadaSettings,
          monthGuidelines[monthKey]
        );
        const newSnapshot: OfficialScheduleSnapshot = {
          validatedAt: new Date().toISOString(),
          monthKey,
          shifts: {},
          dailyHours: {},
          tacticalPositions: {},
          guidelines: currentGuidelines
        };
        employees.forEach(emp => {
          if (emp.shifts[monthKey]) newSnapshot.shifts[emp.id] = [...emp.shifts[monthKey]];
          if (emp.dailyHours[monthKey]) newSnapshot.dailyHours[emp.id] = [...emp.dailyHours[monthKey]];
          if (emp.tacticalPositions?.[monthKey] && newSnapshot.tacticalPositions) newSnapshot.tacticalPositions[emp.id] = [...emp.tacticalPositions[monthKey]];
        });
        setOfficialSnapshots(prev => ({ ...prev, [monthKey]: newSnapshot }));
      }
    } else {
      // Retornar para rascunho
      const confirmed = await showDialog({
        title: 'Retornar para Rascunho',
        message: 'A escala voltará ao modo rascunho e ficará oculta para a equipe. O histórico oficial de auditoria será preservado. Continuar?',
        type: 'confirm'
      });
      if (confirmed) {
        setValidatedMonths(prev => ({ ...prev, [monthKey]: false }));
      }
    }
  }, [isValidated, monthKey, currentMY, setValidatedMonths, showDialog, officialSnapshots, setOfficialSnapshots, employees]);

  // Sync validatedMonths to GAS
  // We'll handle this in the useEffect that syncs all data, or add a specific one.
  // Actually, DataManager should handle it, but for real-time we can add it here.

  const holidayCredits = useHolidayCredits(
    employees, 
    customHolidays, 
    currentMY.year, 
    trackingStartDate, 
    deletedNationalHolidays, 
    validatedMonths
  );

  const pendingCreditsByEmp = useMemo(() => {
    const map: Record<string, Array<{ id: string; holidayDate: string; holidayName: string }>> = {};
    Object.entries(holidayCredits).forEach(([empId, list]) => {
      const pending = list.filter(c => c.status === 'pending').map(c => ({
        id: c.id,
        holidayDate: c.holidayDate,
        holidayName: c.holidayName,
      }));
      if (pending.length > 0) map[empId] = pending;
    });
    return map;
  }, [holidayCredits]);

  const pendingRequestsCount = useMemo(() => {
    let count = 0;
    employees.forEach(emp => {
      if (!emp.deletedAt && !emp.isHidden && emp.status === 'active') {
        count += (emp.requests || []).filter(r => r.status === 'pending').length;
      }
    });
    return count;
  }, [employees]);

  const onUpdateEmployee = useCallback((empId: string, data: Partial<Employee>) => {
    const normalizedData: Partial<Employee> = {
      ...data,
      ...(typeof data.name === 'string' ? { name: data.name.trim() } : {}),
      ...(typeof data.matricula === 'string' ? { matricula: data.matricula.trim() || undefined } : {}),
    };

    if (
      typeof normalizedData.password === 'string' &&
      normalizedData.password.trim().length > 0 &&
      !isHashedPassword(normalizedData.password)
    ) {
      const plain = normalizedData.password;
      const { password: _omittedPlain, ...restData } = normalizedData;
      if (Object.keys(restData).length > 0) {
        setEmployees(prev => prev.map(emp => emp.id === empId ? { ...emp, ...restData } : emp));
      }
      void hashEmployeePassword(plain, empId).then(hashed => {
        setEmployees(prev => prev.map(emp => emp.id === empId ? { ...emp, password: hashed } : emp));
      });
      return;
    }

    setEmployees(prev => prev.map(emp => emp.id === empId ? { ...emp, ...normalizedData } : emp));
  }, [setEmployees]);

  const sundayViolations = useMemo(() => findSundayViolations(employees, currentMY), [employees, currentMY]);

  const onRestoreDeletedEmployee = useCallback((empId: string) => {
    setEmployees(prev => prev.map(emp => emp.id === empId ? {
      ...emp,
      deletedAt: undefined,
      deletedReason: undefined,
    } : emp));
  }, [setEmployees]);

  const onPermanentDeleteEmployee = useCallback((empId: string) => {
    setEmployees(prev => {
      const target = prev.find(e => e.id === empId);
      registerExplicitEmployeePurge(empId, target?.matricula);
      return prev.filter(emp => emp.id !== empId);
    });
  }, [setEmployees]);

  const onDeleteEmployee = useCallback((empId: string) => {
    const nowIso = new Date().toISOString();
    let movedName = '';
    setEmployees(prev => prev.map(emp => {
      if (emp.id === empId) {
        movedName = emp.name;
        return {
          ...emp,
          deletedAt: nowIso,
          deletedReason: 'Movido para a Lixeira pelo gestor',
        };
      }
      return emp;
    }));
    if (movedName) {
      setHistoryToast({
        message: `${movedName} movido(a) para a Lixeira de Segurança`,
        actionLabel: 'Restaurar',
        onAction: () => onRestoreDeletedEmployee(empId),
        type: 'undo',
      });
    }
  }, [setEmployees, onRestoreDeletedEmployee]);

  const onAddEmployee = useCallback(async (name: string, isYoung: boolean, courseDay: string, cargo: any, birthday: string, contractType?: 'CLT' | 'Sazonal', jornada?: '6x1' | '5x2', hiredAt?: string, firedAt?: string, secondaryRole?: 'Caixa' | 'Pacote' | 'Vendas' | 'Apoio', workPeriod?: string, preferredDayOffParam?: string, preferredDayOff2Param?: string, matricula?: string) => {
    let preferredDayOff = preferredDayOffParam === 'Nenhum' ? '' : (preferredDayOffParam || '');
    let preferredDayOff2 = preferredDayOff2Param === 'Nenhum' ? '' : (preferredDayOff2Param || '');
    if (cargo === 'Estoquista' || cargo === 'Estoque') preferredDayOff = 'Domingo';
    if (cargo === 'Aprendiz') preferredDayOff = 'Sábado';
    if (preferredDayOff2 && preferredDayOff2 === preferredDayOff) {
      preferredDayOff2 = '';
    }

    // Horário base explícito (escolhido no cadastro; aprendiz tem jornada fixa).
    const baseWorkPeriod = isYoung
      ? APPRENTICE_WORK_PERIOD
      : (workPeriod || '10h às 19h24');
    const classification = getShiftClassification(baseWorkPeriod, false, migratedJornadaSettings);
    const shiftName = classification === 'N/A' ? 'Abertura' : classification;

    const newEmpId = generateStableEmployeeId();
    const initialPasswordHash = await hashEmployeePassword('1234', newEmpId);

    const newEmp: Employee = {
      ...PLACEHOLDER_EMPLOYEE,
      id: newEmpId,
      name: name.trim(),
      password: initialPasswordHash,
      matricula: matricula?.trim() || undefined,
      isYoungApprentice: isYoung,
      courseDay: isYoung ? courseDay : undefined,
      contractType: contractType || 'CLT',
      jornada: jornada || '5x2',
      primaryRole: cargo,
      secondaryRole: secondaryRole || undefined,
      cargo,
      role: cargo,
      birthday,
      hiredAt: hiredAt || undefined,
      firedAt: firedAt || undefined,
      preferredDayOff,
      preferredDayOff2: preferredDayOff2 || undefined,
      workPeriod: baseWorkPeriod,
      shiftName,
      status: 'active',
      shifts: {},
      dailyHours: {},
      dailyAssignedRoles: {},
      tacticalPositions: {},
    };

    // Gera a grade inicial do mês em exibição aplicando a jornada escolhida
    // (6x1/5x2, folga fixa, rotação de domingos, feriados e loja fechada)
    // com o mesmo motor usado em "Aplicar pré-definições" — só para o novo
    // colaborador, sem tocar na escala dos demais. Antes o cadastro deixava
    // `shifts: {}` e a grade exibia 'T' em todos os dias por fallback,
    // enquanto auditoria e detalhada liam "sem escala": o colaborador
    // nascia trabalhando 31 dias seguidos, inclusive no Natal, sem nenhum
    // alerta. A partir daqui a escala nasce materializada e auditável.
    try {
      const resolvedGuidelines = resolveMonthGuidelines(currentMY.month, migratedJornadaSettings, monthGuidelines[monthKey]);
      const candidates = [...employees.filter(e => e.id !== PLACEHOLDER_EMPLOYEE_ID), newEmp];
      const { data } = applyMonthUpdateWithReport(candidates, currentMY.year, currentMY.month, customHolidays, deletedNationalHolidays, migratedJornadaSettings, protectedDaysMap[monthKey], 'suggested_retro', newEmp.id, pendingCreditsByEmp, resolvedGuidelines);
      const generated = data[newEmp.id];
      if (generated) {
        newEmp.shifts = { [monthKey]: generated.shifts };
        newEmp.dailyHours = { [monthKey]: generated.hours };
        newEmp.decisionReasons = { [monthKey]: generated.decisionReasons || {} };
        newEmp.dailyAssignedRoles = { [monthKey]: generated.dailyAssignedRoles || {} };
      } else {
        throw new Error('Geração individual sem resultado');
      }
    } catch {
      // Fallback: materializa ao menos a grade básica da jornada (folga
      // fixa, feriados, loja fechada, vigência) para o mês não ficar vazio.
      const { shifts, hours } = generateMonthForEmployee(newEmp, currentMY.year, currentMY.month, new Set(), customHolidays, deletedNationalHolidays, migratedJornadaSettings);
      newEmp.shifts = { [monthKey]: shifts };
      newEmp.dailyHours = { [monthKey]: hours };
    }

    setEmployees(prev => [...prev.filter(e => e.id !== PLACEHOLDER_EMPLOYEE_ID), newEmp]);
  }, [setEmployees, employees, currentMY, monthKey, customHolidays, deletedNationalHolidays, migratedJornadaSettings, monthGuidelines, protectedDaysMap, pendingCreditsByEmp]);

  const { onAddHoliday, onRemoveHoliday, onEditHoliday } = useHolidayHandlers({
    setCustomHolidays,
    setDeletedNationalHolidays,
  });

  const [isEditable, setIsEditable] = useState(false);
  const [allowRetroactive, setAllowRetroactive] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  
  const canGoNext = useMemo(() => {
    const today = new Date();
    const targetDate = new Date(currentMY.year, currentMY.month, 1);
    const currentMonthDate = new Date(today.getFullYear(), today.getMonth(), 1);
    
    // Admins can go to next month (to prepare it)
    // Viewers are locked to current/past months, unless next month is validated
    if (isReadOnly) {
      if (targetDate < currentMonthDate) return true;
      if (targetDate.getTime() === currentMonthDate.getTime()) {
        const nextDate = new Date(currentMY.year, currentMY.month + 1, 1);
        const nextKey = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, '0')}`;
        return validatedMonths[nextKey] === true;
      }
      return false;
    }
    
    const limitDate = new Date(today.getFullYear(), today.getMonth() + 1, 1);
    return targetDate < limitDate;
  }, [currentMY, isReadOnly, validatedMonths]);

  // Dark mode effect
  React.useEffect(() => {
    document.documentElement.classList.toggle('dark', isDarkMode);
  }, [isDarkMode]);

  // Migration: Abbreviate ESTOQUE to ESTQ in existing data (only after real cloud data loads)
  useEffect(() => {
    if (!isCloudReady) return;
    const { employees: migrated, hasChanged } = migrateLegacyEmployeeData(employees);
    if (hasChanged) {
      setEmployees(migrated);
    }
  }, [isCloudReady, employees, setEmployees]);


  const {
    handleUpdateShift,
    handleUpdateShifts,
    onUpdateEmployeeDailyHour,
    onUpdateTacticalPosition,
  } = useScheduleCommands({
    employees,
    setEmployees,
    currentMY,
    monthKey,
    isReadOnly,
    isValidated,
    setAuditLogs,
    setPendingAuditAction,
    customHolidays,
    deletedNationalHolidays,
    jornadaSettings,
  });

  const handleUpdateShiftInMonth = useCallback((empId: string, targetMonthKey: string, dayIdx: number, newShift: Employee['shifts'][string][number]) => {
    if (isReadOnly) return;
    if (targetMonthKey === monthKey) {
      handleUpdateShift(empId, dayIdx, newShift);
      return;
    }
    const [yStr, mStr] = targetMonthKey.split('-');
    const targetYear = Number(yStr);
    const targetMonth = Number(mStr) - 1;
    const leadingCrossoverCount = getLeadingCrossoverWeekDaysCount(targetYear, targetMonth);
    setEmployees(prev => prev.map(emp => {
      if (emp.id !== empId) return emp;
      const existing = emp.shifts[targetMonthKey] || getEffectiveShiftsForMonth(emp, targetYear, targetMonth);
      const next = [...existing];
      next[dayIdx] = newShift;
      const monthReasons = { ...(emp.decisionReasons?.[targetMonthKey] || {}) };
      monthReasons[dayIdx] = resolveDecisionReason(newShift, monthReasons[dayIdx]);
      const nextCrossoverLocked = { ...(emp.crossoverLockedDays || {}) };
      if (targetMonthKey > monthKey && leadingCrossoverCount > 0 && dayIdx < leadingCrossoverCount) {
        nextCrossoverLocked[targetMonthKey] = Array.from({ length: leadingCrossoverCount }, (_, k) => k);
      }
      return {
        ...emp,
        shifts: { ...emp.shifts, [targetMonthKey]: next },
        decisionReasons: { ...(emp.decisionReasons || {}), [targetMonthKey]: monthReasons },
        crossoverLockedDays: nextCrossoverLocked,
      };
    }), `Alteração de turno (${targetMonthKey})`);
  }, [isReadOnly, monthKey, handleUpdateShift, setEmployees]);

  const {
    handleShareApoioWhatsApp,
    handleExportScheduleCsv,
    handleExportDayImage,
  } = useScheduleExport({
    employees,
    currentMY,
    jornadaSettings: activeJornadaSettings,
    customHolidays,
    deletedNationalHolidays,
    tacticalDisplayMode,
    showDialog,
  });

  const handleApplyGranularPresets = useCallback((options: {
    scope: 'all' | 'single';
    targetEmpId?: string;
    applyMode: 'hours_only' | 'folgas_only' | 'full';
  }) => {
    const { scope, targetEmpId, applyMode } = options;
    const empId = scope === 'single' ? targetEmpId : undefined;

    if (applyMode === 'hours_only') {
      const updatedHours = applyHoursOnly(employees, currentMY.year, currentMY.month, empId, customHolidays, deletedNationalHolidays, activeJornadaSettings);
      setEmployees(prev => prev.map(emp => {
        if (updatedHours[emp.id]) {
          return { ...emp, dailyHours: { ...emp.dailyHours, [monthKey]: updatedHours[emp.id] } };
        }
        return emp;
      }), 'Aplicação de horários padrão');
      setHistoryToast({
        message: 'Horários padrão recalculados preservando folgas.',
        actionLabel: 'Desfazer (Ctrl+Z)',
        onAction: () => handleUndo(),
        type: 'info',
      });
      showDialog({
        title: 'Sucesso',
        message: 'Horários padrão recalculados com sucesso! Todas as folgas e turnos foram preservados.\n\n💡 Dica: Se aplicou por engano, você pode clicar em "Desfazer" na barra superior ou pressionar Ctrl+Z para reverter.'
      });
    } else if (applyMode === 'folgas_only') {
      const resolvedGuidelines = resolveMonthGuidelines(currentMY.month, migratedJornadaSettings, monthGuidelines[monthKey]);
      const updatedShifts = applyFolgasOnly(employees, currentMY.year, currentMY.month, empId, customHolidays, deletedNationalHolidays, migratedJornadaSettings, protectedDaysMap[monthKey], pendingCreditsByEmp, resolvedGuidelines);
      setEmployees(prev => prev.map(emp => {
        if (updatedShifts[emp.id]) {
          return { ...emp, shifts: { ...emp.shifts, [monthKey]: updatedShifts[emp.id] } };
        }
        return emp;
      }), 'Aplicação de folgas');
      setHistoryToast({
        message: 'Folgas e domingos recalculados.',
        actionLabel: 'Desfazer (Ctrl+Z)',
        onAction: () => handleUndo(),
        type: 'info',
      });
      showDialog({
        title: 'Sucesso',
        message: 'Folgas e rotação de domingos recalculadas com sucesso respeitando piso de 70%, meta de 80% e dias protegidos/sazonais!\n\n💡 Dica: Se aplicou por engano, você pode clicar em "Desfazer" na barra superior ou pressionar Ctrl+Z para reverter.'
      });

    } else if (applyMode === 'full') {
      const resolvedGuidelines = resolveMonthGuidelines(currentMY.month, migratedJornadaSettings, monthGuidelines[monthKey]);
      const { data: updatedData, report } = applyMonthUpdateWithReport(employees, currentMY.year, currentMY.month, customHolidays, deletedNationalHolidays, migratedJornadaSettings, protectedDaysMap[monthKey], 'suggested_retro', empId, pendingCreditsByEmp, resolvedGuidelines);
      if (!empId) setLastAllocationReport(report);
      setEmployees(prev => prev.map(emp => {
        if (empId && emp.id !== empId) return emp;
        if (updatedData[emp.id]) {
          return {
            ...emp,
            shifts: { ...emp.shifts, [monthKey]: updatedData[emp.id].shifts },
            dailyHours: { ...emp.dailyHours, [monthKey]: updatedData[emp.id].hours },
            decisionReasons: {
              ...(emp.decisionReasons || {}),
              [monthKey]: updatedData[emp.id].decisionReasons || {}
            },
            dailyAssignedRoles: {
              ...(emp.dailyAssignedRoles || {}),
              [monthKey]: updatedData[emp.id].dailyAssignedRoles || {}
            }
          };
        }
        return emp;
      }), 'Redefinição geral completa');
      setHistoryToast({
        message: 'Redefinição geral completa aplicada na escala.',
        actionLabel: 'Desfazer (Ctrl+Z)',
        onAction: () => handleUndo(),
        type: 'info',
      });
      showDialog({
        title: 'Sucesso',
        message: 'Redefinição geral completa aplicada com sucesso respeitando regras sazonais!\n\n💡 Dica: Se aplicou por engano, você pode clicar em "Desfazer" na barra superior ou pressionar Ctrl+Z para reverter.'
      });
    }
  }, [employees, currentMY, monthKey, customHolidays, deletedNationalHolidays, activeJornadaSettings, migratedJornadaSettings, monthGuidelines, protectedDaysMap, pendingCreditsByEmp, setEmployees, showDialog, handleUndo]);

  const handleApplyFolgas = (targetMY = currentMY, targetKey = monthKey) => {
    const resolvedGuidelines = resolveMonthGuidelines(targetMY.month, migratedJornadaSettings, monthGuidelines[targetKey]);
    const { data: updatedData, report } = applyMonthUpdateWithReport(employees, targetMY.year, targetMY.month, customHolidays, deletedNationalHolidays, migratedJornadaSettings, protectedDaysMap[targetKey], 'suggested_retro', undefined, pendingCreditsByEmp, resolvedGuidelines);
    setLastAllocationReport(report);
    setEmployees(prev => prev.map(emp => {
      if (updatedData[emp.id]) {
        return {
          ...emp,
          shifts: { ...emp.shifts, [targetKey]: updatedData[emp.id].shifts },
          dailyHours: { ...emp.dailyHours, [targetKey]: updatedData[emp.id].hours },
          decisionReasons: {
            ...(emp.decisionReasons || {}),
            [targetKey]: updatedData[emp.id].decisionReasons || {}
          },
          dailyAssignedRoles: {
            ...(emp.dailyAssignedRoles || {}),
            [targetKey]: updatedData[emp.id].dailyAssignedRoles || {}
          }
        };
      }
      return emp;
    }), 'Aplicação de folgas');
    setHistoryToast({
      message: 'Folgas do mês aplicadas na escala.',
      actionLabel: 'Desfazer (Ctrl+Z)',
      onAction: () => handleUndo(),
      type: 'info',
    });
  };

  const handleSortearDomingo = (targetMY = currentMY, targetKey = monthKey, skipConfirm = false) => {
    const perform = () => {
      const resolvedGuidelines = resolveMonthGuidelines(targetMY.month, migratedJornadaSettings, monthGuidelines[targetKey]);
      const { data: updatedData, report } = applyMonthUpdateWithReport(
        employees,
        targetMY.year,
        targetMY.month,
        customHolidays,
        deletedNationalHolidays,
        migratedJornadaSettings,
        protectedDaysMap[targetKey],
        'suggested_retro',
        undefined,
        pendingCreditsByEmp,
        resolvedGuidelines
      );
      setLastAllocationReport(report);
      setEmployees(prev => prev.map(emp => {
        if (updatedData[emp.id]) {
          return {
            ...emp,
            shifts: { ...emp.shifts, [targetKey]: updatedData[emp.id].shifts },
            dailyHours: { ...emp.dailyHours, [targetKey]: updatedData[emp.id].hours },
            decisionReasons: {
              ...(emp.decisionReasons || {}),
              [targetKey]: updatedData[emp.id].decisionReasons || {}
            },
            dailyAssignedRoles: {
              ...(emp.dailyAssignedRoles || {}),
              [targetKey]: updatedData[emp.id].dailyAssignedRoles || {}
            }
          };
        }
        return emp;
      }), 'Sorteio de domingos');
      setHistoryToast({
        message: 'Sorteio de domingos aplicado.',
        actionLabel: 'Desfazer (Ctrl+Z)',
        onAction: () => handleUndo(),
        type: 'info',
      });
    };

    if (skipConfirm) {
      perform();
    } else {
      showDialog({ title: 'Sortear Domingos', message: 'Deseja realizar o sorteio dos domingos para este mês?', type: 'confirm' }).then(ok => {
        if (ok) perform();
      });
    }
  };

  

  

  const [isRefreshModalOpen, setIsRefreshModalOpen] = useState(false);
  const [refreshContextBanner, setRefreshContextBanner] = useState<string | null>(null);

  const refreshAnalysis = useMemo(() => {
    if (!isRefreshModalOpen) return null;
    return analyzeMonthRefresh(
      employees,
      currentMY.year,
      currentMY.month,
      customHolidays,
      deletedNationalHolidays,
      activeJornadaSettings
    );
  }, [isRefreshModalOpen, employees, currentMY.year, currentMY.month, customHolidays, deletedNationalHolidays, activeJornadaSettings]);

  const handleConfirmRefreshMonth = useCallback((generateForEmpIds: string[]) => {
    const now = new Date();
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const cutoffIdx =
      monthKey === todayKey
        ? now.getDate() - 1
        : monthKey > todayKey
          ? 0
          : undefined;

    setEmployees(
      prev => applyMonthRefresh(prev, currentMY.year, currentMY.month, {
        generateForEmpIds,
        customHolidays,
        deletedNationalHolidays,
        settings: migratedJornadaSettings,
        protectedDays: protectedDaysMap[monthKey],
        pendingCreditsByEmp,
        guidelines: monthGuidelines[monthKey],
        officialSnapshot: officialSnapshots[monthKey],
        reoptimizeFromDayIdx: migratedJornadaSettings.rulesConfig?.useSmartRestAllocatorV2 ? cutoffIdx : undefined,
      }),
      'Atualização de dados da grade'
    );
    setIsRefreshModalOpen(false);
    setRefreshContextBanner(null);
    setHistoryToast({
      message: 'Grade atualizada com sucesso com os dados do cadastro.',
      actionLabel: 'Desfazer (Ctrl+Z)',
      onAction: () => handleUndo(),
      type: 'info',
    });
  }, [currentMY.year, currentMY.month, customHolidays, deletedNationalHolidays, migratedJornadaSettings, protectedDaysMap, monthKey, pendingCreditsByEmp, monthGuidelines, officialSnapshots, setEmployees, handleUndo]);

  const handleToggleEmployeeVisibilityInMonth = useCallback((empId: string) => {
    const targetEmp = employees.find(e => e.id === empId);
    const wasHidden = targetEmp ? isEmployeeHiddenInMonth(targetEmp, monthKey) : false;

    setEmployees(prev => prev.map(emp => {
      if (emp.id !== empId) return emp;
      const currentlyHidden = isEmployeeHiddenInMonth(emp, monthKey);
      if (currentlyHidden) {
        const nextHiddenMonths = { ...(emp.hiddenMonths || {}) };
        delete nextHiddenMonths[monthKey];
        return {
          ...emp,
          isHidden: false,
          hiddenMonths: nextHiddenMonths,
        };
      } else {
        return {
          ...emp,
          hiddenMonths: {
            ...(emp.hiddenMonths || {}),
            [monthKey]: true,
          },
        };
      }
    }));

    // Ao reexibir um colaborador que ficou sem escala/folgas geradas no mês, abre o modal de contexto
    if (wasHidden && targetEmp && !targetEmp.isYoungApprentice) {
      const mShifts = targetEmp.shifts?.[monthKey] || [];
      const daysInM = new Date(currentMY.year, currentMY.month + 1, 0).getDate();
      const hasAnyRest = mShifts.slice(0, daysInM).some(s =>
        ['F', 'LF', 'FE', 'AT', 'DO', 'N/A'].includes(s) || (typeof s === 'string' && s.startsWith('FF'))
      );
      if (mShifts.length < daysInM || !hasAnyRest) {
        setRefreshContextBanner(
          `${targetEmp.name} foi reexibido(a) na grade, mas não possui folgas/escala geradas neste mês (estava oculto quando o mês foi criado). Confira abaixo e confirme para aplicar a escala sugerida apenas para ele(a).`
        );
        setIsRefreshModalOpen(true);
      }
    }
  }, [employees, monthKey, currentMY.year, currentMY.month, setEmployees]);

  const handleSaveDayPositions = useCallback((dayIdx: number, posMap: Record<string, string>) => {
    setEmployees(prev => prev.map(emp => {
      if (posMap[emp.id] !== undefined) {
        const existing = [...(emp.tacticalPositions?.[monthKey] || [])];
        existing[dayIdx] = posMap[emp.id];
        return {
          ...emp,
          tacticalPositions: {
            ...emp.tacticalPositions,
            [monthKey]: existing
          }
        };
      }
      return emp;
    }));
  }, [monthKey]);

  const handleShareWhatsApp = useCallback((dayIdx: number) => {
    setSelectedDayIdx(dayIdx);
    setWaModal({ show: true, dayIdx });
  }, []);



  const handleCreateMonth = () => {
    const nextDate = new Date(currentMY.year, currentMY.month + 1, 1);
    const nextMY = { month: nextDate.getMonth(), year: nextDate.getFullYear() };
    setCreateMonthTargetMY(nextMY);
    setShowCreateMonthModal(true);
  };

  const handleConfirmCreateMonth = (
    mode: 'suggested_retro' | 'all_working',
    guidelines?: Partial<MonthGuidelines>
  ) => {
    if (!createMonthTargetMY) return;
    const monthNames = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
    const targetMonthName = monthNames[createMonthTargetMY.month];
    const targetKey = `${createMonthTargetMY.year}-${String(createMonthTargetMY.month + 1).padStart(2, '0')}`;

    const resolvedGuidelines = resolveMonthGuidelines(
      createMonthTargetMY.month,
      migratedJornadaSettings,
      monthGuidelines[targetKey],
      guidelines
    );
    setMonthGuidelines((prev) => ({
      ...prev,
      [targetKey]: resolvedGuidelines,
    }));

    const { employees: updatedEmployees, report } = generateCleanMonthScheduleWithReport(
      employees,
      createMonthTargetMY.year,
      createMonthTargetMY.month,
      customHolidays,
      deletedNationalHolidays,
      migratedJornadaSettings,
      protectedDaysMap[targetKey],
      mode,
      resolvedGuidelines
    );
    setEmployees(updatedEmployees);
    setLastAllocationReport(report);
    setCurrentMY(createMonthTargetMY);

    const relaxationSuffix =
      report && report.relaxations.length > 0
        ? `\n\nAvisos do motor (${report.relaxations.length}): ${report.relaxations[0].reason}`
        : '';

    showDialog({
      title: 'Sucesso!',
      message: (mode === 'all_working'
        ? `Escala base 100% trabalhada de ${targetMonthName}/${createMonthTargetMY.year} gerada com sucesso! Você pode lançar as folgas manualmente no grid.`
        : `Escala de ${targetMonthName}/${createMonthTargetMY.year} criada com sucesso e validada com verificação retroativa CLT!`) + relaxationSuffix,
      type: 'alert'
    });
  };

  const handleOpenEmployeeCard = useCallback(async (
    emp: Employee, 
    tab: 'mes' | 'atual' | 'pedidos' | 'atestado' = 'mes', 
    initialDate?: string
  ) => {
    // Administrador acessa diretamente qualquer cartão
    if (auth.role === 'admin') {
      setEmployeeCardInitialTab(tab);
      setEmployeeCardInitialDate(initialDate);
      setSelectedEmployeeForCard(emp);
      return;
    }

    // Se já autenticado para este colaborador nesta sessão
    if (authenticatedEmployeeId === emp.id) {
      setEmployeeCardInitialTab(tab);
      setEmployeeCardInitialDate(initialDate);
      setSelectedEmployeeForCard(emp);
      return;
    }

    // Solicitar senha pessoal do colaborador
    const password = await showDialog({
      type: 'prompt',
      title: `🔒 Acesso Individual: ${emp.name}`,
      message: 'Digite sua senha pessoal de colaborador para acessar seu cartão individual e dados de solicitações:'
    });

    if (typeof password === 'string') {
      const entered = password.trim();
      const isValid = await verifyEmployeePassword(entered, emp.password, emp.id);
      if (isValid) {
        // Migração transparente: se a senha ainda estava em texto puro ou vazia, converte para hash sha256v1:
        let employeeForCard = emp;
        if (!isHashedPassword(emp.password)) {
          const hashed = await hashEmployeePassword(entered, emp.id);
          employeeForCard = { ...emp, password: hashed };
          setEmployees(prev => prev.map(e => (e.id === emp.id ? { ...e, password: hashed } : e)));
        }
        setAuthenticatedEmployeeId(emp.id);
        setEmployeeCardInitialTab(tab);
        setEmployeeCardInitialDate(initialDate);
        setSelectedEmployeeForCard(employeeForCard);
      } else {
        showDialog({ 
          title: 'Senha Incorreta', 
          message: 'A senha informada não confere. Caso tenha esquecido, solicite a redefinição ao seu gerente.', 
          type: 'alert' 
        });
      }
    }
  }, [auth.role, authenticatedEmployeeId, showDialog]);

  if (!auth.isAuthenticated) {
    return <Login onLogin={(role) => updateAuth({ isAuthenticated: true, role })} />;
  }

  return (
    <>
      <div className={`h-screen flex flex-col overflow-hidden ${isDarkMode ? 'dark bg-zinc-950 text-zinc-100' : 'bg-zinc-50 text-zinc-900'} transition-colors font-sans ${currentView === 'analysis' ? 'print:h-auto print:overflow-visible print:bg-white print:text-black' : 'print:hidden'}`}>
        <Header 
              currentView={currentView}
              currentMY={currentMY}
              filter={filter}
              onViewChange={setCurrentView}
              onMonthChange={handleMonthChange}
              onFilterChange={setFilter}
              onShareWhatsApp={() => handleShareWhatsApp(selectedDayIdx)}
              onShareApoioWhatsApp={() => handleShareApoioWhatsApp(selectedDayIdx)}
              syncStatus={syncStatus}
              selectedDayIdx={selectedDayIdx}
              isReadOnly={auth.role === 'viewer'}
              isEditable={isEditable}
              onToggleEdit={() => setIsEditable(!isEditable)}
              allowRetroactive={allowRetroactive}
              onToggleRetroactive={() => setAllowRetroactive(!allowRetroactive)}
              onPrint={() => setShowPrintPeriodModal(true)}
              onCreateMonth={handleCreateMonth}
              onApplyFolgas={handleApplyFolgas}
              onSortearDomingo={handleSortearDomingo}
              showNotes={showNotes}
              onToggleNotes={() => setShowNotes(!showNotes)}
              onLogout={() => updateAuth({ isAuthenticated: false, role: 'viewer' })}
              onSwitchRole={() => {
                if (auth.role === 'admin') {
                  updateAuth(prev => ({ ...prev, role: 'viewer' }));
                } else {
                  // If switching from viewer to admin, we must logout to force password entry
                  updateAuth({ isAuthenticated: false, role: 'viewer' });
                }
              }}
              onShowHelp={() => setShowHelp(true)}
              canGoNext={canGoNext}
              sundayViolations={sundayViolations}
              isValidated={isValidated}
              onToggleValidation={onToggleValidation}
              pendingRequestsCount={pendingRequestsCount}
              inconsistencyCount={activeInconsistencies.length}
              onOpenInconsistencyModal={() => setShowInconsistencyModal(true)}
              onOpenCommandPalette={auth.role === 'admin' ? () => setShowCommandPalette(true) : undefined}
              diffCount={scheduleDiffs.length}
              onOpenDiffModal={() => setShowDiffModal(true)}
              onOpenPresetModal={() => {
                setPresetInitialEmpId(null);
                setShowPresetModal(true);
              }}
              onOpenProtectedDaysModal={() => setShowProtectedModal(true)}
              tacticalDisplayMode={tacticalDisplayMode}
              onToggleTacticalDisplayMode={(mode) => { if (mode) setTacticalDisplayMode(mode); else setTacticalDisplayMode(prev => prev === "off" ? "positions" : prev === "positions" ? "roles" : "off"); }}
              canUndo={canUndo}
              canRedo={canRedo}
              onUndo={handleUndo}
              onRedo={handleRedo}
              lastUndoDescription={lastUndoDescription}
              lastRedoDescription={lastRedoDescription}
              onManualSave={handleManualSave}
              isSaving={isSaving}
              isJustSaved={isJustSaved}
              isMobileMenuOpen={isMobileMenuOpen}
              onToggleMobileMenu={setIsMobileMenuOpen}
              onExportCsv={handleExportScheduleCsv}
              contractFilter={contractFilter}
              onContractFilterChange={setContractFilter}
              onlyWorkingToday={onlyWorkingToday}
              onToggleOnlyWorkingToday={() => setOnlyWorkingToday(prev => !prev)}
              selectedGroup={selectedGroup}
              onSelectedGroupChange={setSelectedGroup}
              pendingSaveChangesCount={pendingSaveChanges.length}
              onOpenSaveHistory={() => setSaveChangesModal({ isOpen: true, mode: 'history' })}
              onClearFilters={handleClearFilters}
              densityMode={densityMode}
              onToggleDensityMode={() => setDensityMode(prev => prev === 'clean' ? 'audit' : 'clean')}
              isInitialCloudLoading={isInitialCloudLoading}
              initialCloudLoadError={initialCloudLoadError}
              onRetryCloudLoad={handleRetryInitialCloudLoad}
            />

       <main
         aria-busy={isInitialCloudLoading}
         className="flex-1 overflow-y-auto print:overflow-visible p-2 sm:p-4 pb-24 lg:pb-4 print:p-0"
       >
         <Suspense fallback={<ScheduleSkeleton />}>
         {!isCloudReady ? (
           <ScheduleSkeleton
             mode="auto"
             stageText={cloudLoadingStageText}
             isSlow={isCloudLoadSlow}
             errorMessage={initialCloudLoadError}
             onRetry={handleRetryInitialCloudLoad}
           />
         ) : (() => {
           const dateStr = `${currentMY.year}-${String(currentMY.month + 1).padStart(2, '0')}-${String(selectedDayIdx + 1).padStart(2, '0')}`;
           const isHoliday = buildHolidaySet(currentMY.year, customHolidays, deletedNationalHolidays).has(dateStr);
           const isSunday = new Date(currentMY.year, currentMY.month, selectedDayIdx + 1).getDay() === 0;
             const selectedDayResolvedPositions = resolveTacticalDay(
               employees.filter(e => !isEmployeeHiddenInMonth(e, monthKey) && e.status === 'active'),
               monthKey,
               selectedDayIdx,
               isHoliday,
               isSunday,
               jornadaSettings
             );

           switch (currentView) {
             case 'grid': {
               if (isReadOnly && !isValidated) {
                 return (
                   <div className="h-full flex flex-col items-center justify-center p-8 text-center animate-fade-in">
                     <div className="w-24 h-24 bg-amber-100 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400 rounded-[2.5rem] flex items-center justify-center mb-8 shadow-xl shadow-amber-500/10">
                       <Icon name="construction" className="text-5xl" />
                     </div>
                     <h3 className="text-2xl font-black text-zinc-800 dark:text-zinc-100 uppercase tracking-tight mb-3">Escala em Construção</h3>
                     <p className="text-zinc-500 dark:text-zinc-400 font-bold text-sm max-w-sm leading-relaxed">
                       O gerente ainda está preparando a escala para este mês. 
                       Assim que for oficializada, você poderá visualizá-la aqui.
                     </p>
                     <div className="mt-10 flex gap-4">
                        <button onClick={() => setCurrentMY(prev => prev.month === 0 ? { month: 11, year: prev.year - 1 } : { ...prev, month: prev.month - 1 })} className="px-6 py-3 bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 rounded-xl font-bold hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors">Voltar</button>
                     </div>
                   </div>
                 );
                }

                const renderShiftGrid = () => (
                  <ShiftGrid
                    employees={employees}
                    currentMY={currentMY}
                    selectedDayIdx={selectedDayIdx}
                    today={new Date()}
                    customHolidays={customHolidays}
                    holidayCredits={holidayCredits}
                    filter={filter}
                    onFilterChange={setFilter}
                    contractFilter={contractFilter}
                    onContractFilterChange={setContractFilter}
                    onlyWorkingToday={onlyWorkingToday}
                    onToggleOnlyWorkingToday={() => setOnlyWorkingToday(prev => !prev)}
                    selectedGroup={selectedGroup}
                    onSelectedGroupChange={setSelectedGroup}
                    isReadOnly={isReadOnly}
                    isEditable={isEditable}
                    onToggleEdit={() => setIsEditable(prev => !prev)}
                    allowRetroactive={allowRetroactive}
                    onToggleRetroactive={() => setAllowRetroactive(prev => !prev)}
                    showNotes={showNotes}
                    onCloseNotes={() => setShowNotes(false)}
                    resolvedPositions={selectedDayResolvedPositions}
                    onSelectDay={setSelectedDayIdx}
                    tacticalDisplayMode={tacticalDisplayMode}
                    onToggleTacticalDisplayMode={(mode) => { if (mode) setTacticalDisplayMode(mode); else setTacticalDisplayMode(prev => prev === "off" ? "positions" : prev === "positions" ? "roles" : "off"); }}
                    onUpdateShift={handleUpdateShift}
                    onUpdateShiftInMonth={handleUpdateShiftInMonth}
                    onUpdateShifts={handleUpdateShifts}
                    lfCountsAsRest={Boolean(monthGuidelines[monthKey]?.lfCountsAsRest ?? migratedJornadaSettings.rulesConfig?.lfCountsAsRest)}
                    onUpdateEmployeeDailyHour={onUpdateEmployeeDailyHour}
                    onUpdateTacticalPosition={onUpdateTacticalPosition}
                    onShareWhatsApp={handleShareWhatsApp}
                    onOpenDayDetail={(idx) => {
                      setSelectedDayIdx(idx);
                      setShowDayDetail(true);
                    }}
                    onResetMonth={handleCreateMonth}
                    onApplyFolgas={handleApplyFolgas}
                    onSortearDomingo={handleSortearDomingo}
                    onOpenAnalysis={() => setCurrentView('analysis')}
                    onShowHolidayManager={() => setCurrentView('feriados')}
                    onNextMonth={() => handleMonthChange(prev => prev.month === 11 ? { month: 0, year: prev.year + 1 } : { ...prev, month: prev.month + 1 })}
                    onPrevMonth={() => handleMonthChange(prev => prev.month === 0 ? { month: 11, year: prev.year - 1 } : { ...prev, month: prev.month - 1 })}
                    monthNotes={monthNotes[monthKey] || ''}
                    onUpdateMonthNotes={(text) => {
                      if (isReadOnly) return;
                      setMonthNotes(prev => ({ ...prev, [monthKey]: text }));
                    }}
                    jornadaSettings={migratedJornadaSettings}
                    diffs={scheduleDiffs}
                    onOpenPresetForEmployee={(empId) => {
                      setPresetInitialEmpId(empId);
                      setShowPresetModal(true);
                    }}
                    onExportCsv={isReadOnly ? undefined : handleExportScheduleCsv}
                    highlightedEmpId=""
                    onHighlightEmp={(empId) => {
                      setViewerSelectedEmpId(empId);
                    }}
                    onOpenEmployeeCard={handleOpenEmployeeCard}
                    densityMode={densityMode}
                    onToggleDensityMode={() => setDensityMode(prev => prev === 'clean' ? 'audit' : 'clean')}
                    protectedDaysConfig={protectedDaysMap[monthKey]}
                    onEditEmployee={(empId) => {
                      setEditingTeamEmpId(empId);
                      setCurrentView('team');
                    }}
                    onToggleHideEmployee={isReadOnly ? undefined : handleToggleEmployeeVisibilityInMonth}
                    onOpenRefreshModal={isReadOnly ? undefined : () => {
                      setRefreshContextBanner(null);
                      setIsRefreshModalOpen(true);
                    }}
                  />
                );

                if (isReadOnly && viewerModeType === 'personal') {
                  return (
                    <>
                      <div className="lg:hidden flex-1 overflow-y-auto px-2 pt-2">
                        <MobileEmployerViewer
                          employees={employees}
                          currentMY={currentMY}
                          customHolidays={customHolidays}
                          deletedNationalHolidays={deletedNationalHolidays}
                          jornadaSettings={jornadaSettings}
                          holidayCredits={holidayCredits}
                          selectedEmployeeId={viewerSelectedEmpId}
                          onSelectEmployee={(empId) => setViewerSelectedEmpId(empId)}
                          onOpenEmployeeCard={handleOpenEmployeeCard}
                          onSwitchToFullGrid={() => setViewerModeType('grid')}
                          onMonthChange={handleMonthChange}
                          onUpdateEmployee={onUpdateEmployee}
                          tacticalDisplayMode={tacticalDisplayMode}
                          onToggleTacticalDisplayMode={(mode) => { if (mode) setTacticalDisplayMode(mode); else setTacticalDisplayMode(prev => prev === "off" ? "positions" : prev === "positions" ? "roles" : "off"); }}
                          isLoading={isInitialCloudLoading}
                        />
                      </div>
                      <div className="hidden lg:block h-full">
                        {renderShiftGrid()}
                      </div>
                    </>
                  );
                }

                return renderShiftGrid();
              }
              case 'daily': {
                return (
                  <div className="flex-1 overflow-y-auto p-4 md:p-6 bg-zinc-50 dark:bg-zinc-950 flex flex-col items-center">
                    <div className="max-w-4xl w-full space-y-4">
                      <div className="flex items-center justify-between bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3 rounded-2xl shadow-sm">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedDayIdx(prev => Math.max(0, prev - 1))}
                            disabled={selectedDayIdx === 0}
                            className="min-h-[38px] min-w-[38px] p-2 rounded-xl border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-30 disabled:pointer-events-none transition-all flex items-center justify-center"
                            title="Dia anterior"
                            aria-label="Dia anterior"
                          >
                            <Icon name="chevron_left" className="text-base" />
                          </button>
                          <div className="px-3 py-1.5 bg-zinc-100 dark:bg-zinc-800 rounded-xl text-center">
                            <span className="text-xs font-black uppercase text-zinc-800 dark:text-zinc-100 tabular-nums">
                              Dia {String(selectedDayIdx + 1).padStart(2, '0')}/{String(currentMY.month + 1).padStart(2, '0')}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setSelectedDayIdx(prev => Math.min(new Date(currentMY.year, currentMY.month + 1, 0).getDate() - 1, prev + 1))}
                            disabled={selectedDayIdx >= new Date(currentMY.year, currentMY.month + 1, 0).getDate() - 1}
                            className="min-h-[38px] min-w-[38px] p-2 rounded-xl border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-30 disabled:pointer-events-none transition-all flex items-center justify-center"
                            title="Próximo dia"
                            aria-label="Próximo dia"
                          >
                            <Icon name="chevron_right" className="text-base" />
                          </button>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleShareWhatsApp(selectedDayIdx)}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-all shadow-sm active:scale-95"
                            title="Compartilhar escala do dia via WhatsApp"
                          >
                            <Icon name="campaign" className="text-sm" />
                            <span>WhatsApp do Dia</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setCurrentView('grid')}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-bold text-zinc-700 dark:text-zinc-300 transition-all"
                          >
                            <Icon name="grid_view" className="text-sm text-orange-500" />
                            <span>Voltar à Grade</span>
                          </button>
                        </div>
                      </div>

                      <DaySummaryCard
                        selectedDayIdx={selectedDayIdx}
                        employees={employees}
                        currentMY={currentMY}
                        customHolidays={customHolidays}
                        jornadaSettings={jornadaSettings}
                      />
                    </div>
                  </div>
                );
              }
              case 'analysis':
               if (isReadOnly) {
                 return (
                   <div className="h-full flex flex-col items-center justify-center p-8 text-center animate-fade-in">
                     <div className="w-16 h-16 bg-amber-100 dark:bg-amber-950/40 text-amber-600 rounded-2xl flex items-center justify-center mb-4 shadow-sm">
                       <Icon name="lock" className="text-3xl" />
                     </div>
                     <h3 className="text-lg font-black text-zinc-800 dark:text-zinc-100 mb-1">Acesso Exclusivo da Gestão</h3>
                     <p className="text-zinc-500 dark:text-zinc-400 text-xs max-w-sm mb-6">
                       O painel analítico de cobertura de equipe é reservado aos administradores da loja.
                     </p>
                     <button onClick={() => setCurrentView('grid')} className="px-5 py-2.5 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded-xl font-bold text-xs text-zinc-700 dark:text-zinc-200 transition-colors">
                       Voltar para a Escala
                     </button>
                   </div>
                 );
               }
               return (
                 <AnalysisPanel 
                   employees={employees} 
                   currentMY={currentMY} 
                   customHolidays={customHolidays} 
                   jornadaSettings={jornadaSettings}
                   holidayCredits={holidayCredits}
                   onOpenWorkedHolidays={() => setCurrentView('worked-holidays')}
                   onClose={() => setCurrentView('grid')} 
                   onUpdateShift={(empId, dayIdx, shift) => handleUpdateShifts([{ empId, dayIdx, newShift: shift }])}
                   onUpdateShiftInMonth={handleUpdateShiftInMonth}
                   onUpdateHour={onUpdateEmployeeDailyHour}
                   publishConfig={publishConfig}
                   onPublishConfigChange={setPublishConfig}
                 />
               );
             case 'team':
               return (
                 <TeamView 
                   employees={employees} 
                   isReadOnly={isReadOnly}
                   onUpdateEmployee={onUpdateEmployee}
                   onDeleteEmployee={onDeleteEmployee}
                   onRestoreDeletedEmployee={onRestoreDeletedEmployee}
                   onPermanentDeleteEmployee={onPermanentDeleteEmployee}
                   onAddEmployee={onAddEmployee}
                   onClose={() => setCurrentView('grid')}
                   initialEditingEmpId={editingTeamEmpId}
                   onClearInitialEditingEmp={() => setEditingTeamEmpId(null)}
                   onOpenPresetForEmployee={(empId) => {
                     setPresetInitialEmpId(empId);
                     setShowPresetModal(true);
                   }}
                 />
               );
             case 'data':
               return (
                 <DataManager 
                   syncStatus={syncStatus} 
                   employees={employees} 
                   setEmployees={setEmployees} 
                   validatedMonths={validatedMonths}
                   setValidatedMonths={setValidatedMonths}
                   officialSnapshots={officialSnapshots}
                   setOfficialSnapshots={setOfficialSnapshots}
                   jornadaSettings={jornadaSettings}
                   setJornadaSettings={setJornadaSettings}
                   customHolidays={customHolidays}
                   setCustomHolidays={setCustomHolidays}
                   deletedNationalHolidays={deletedNationalHolidays}
                   setDeletedNationalHolidays={setDeletedNationalHolidays}
                   monthNotes={monthNotes}
                   setMonthNotes={setMonthNotes}
                   trackingStartDate={trackingStartDate}
                   setTrackingStartDate={setTrackingStartDate}
                   sectionAssignments={sectionAssignments}
                   setSectionAssignments={setSectionAssignments}
                   protectedDaysMap={protectedDaysMap}
                   setProtectedDaysMap={setProtectedDaysMap}
                   auditLogs={auditLogs}
                   setAuditLogs={setAuditLogs}
                   onExportScheduleCsv={handleExportScheduleCsv}
                   onClose={() => setCurrentView('grid')} 
                   role={auth.role}
                 />
               );

             case 'feriados':
               return (
                 <div className="max-w-xl mx-auto mt-6">
                   <HolidayManager 
                     year={currentMY.year}
                     customHolidays={customHolidays}
                     deletedNationalHolidays={deletedNationalHolidays}
                     isReadOnly={isReadOnly}
                     onAdd={onAddHoliday}
                     onRemove={onRemoveHoliday}
                     onEdit={onEditHoliday}
                     trackingStartDate={trackingStartDate}
                     onUpdateTrackingStartDate={setTrackingStartDate}
                     onViewWorkedHolidays={() => setCurrentView('worked-holidays')}
                     onClose={() => setCurrentView('grid')} 
                   />
                 </div>
               );
             case 'worked-holidays':
               return (
                 <WorkedHolidaysList
                   employees={employees}
                   currentMY={currentMY}
                   customHolidays={customHolidays}
                   holidayCredits={holidayCredits}
                   deletedNationalHolidays={deletedNationalHolidays}
                   validatedMonths={validatedMonths}
                   trackingStartDate={trackingStartDate}
                   onUpdateTrackingStartDate={setTrackingStartDate}
                   onClose={() => setCurrentView('grid')}
                 />
               );
             case 'cleaning':
               return (
                 <CleaningSchedule
                   employees={employees}
                   currentMY={currentMY}
                   customHolidays={customHolidays}
                   deletedNationalHolidays={deletedNationalHolidays}
                   onClose={() => setCurrentView('grid')}
                 />
               );
             case 'patrol':
               return (
                 <PatrolSchedule
                   employees={employees}
                   currentMY={currentMY}
                   customHolidays={customHolidays}
                   jornadaSettings={jornadaSettings}
                   onClose={() => setCurrentView('grid')}
                 />
               );
             case 'sections':
               return (
                 <SectionManager
                   employees={employees}
                   currentMY={currentMY}
                   assignments={sectionAssignments[monthKey] || { Q1: {}, Q2: {} }}
                   onUpdateAssignments={(newData) => setSectionAssignments(prev => ({ ...prev, [monthKey]: newData }))}
                   jornadaSettings={jornadaSettings}
                   onClose={() => setCurrentView('grid')}
                 />
               );
             case 'jornada':
               return (
                 <div className="max-w-4xl mx-auto mt-6">
                   <JornadaManager 
                     settings={migratedJornadaSettings}
                     onUpdate={(nextSettings) => {
                       setJornadaSettings(nextSettings);
                       // Sincroniza diretrizes globais atualizadas com meses já existentes (preservando peakDays específicos de cada mês)
                       setMonthGuidelines(prev => {
                         const entries = Object.entries(prev || {});
                         if (entries.length === 0) return prev;
                         const updated: Record<string, MonthGuidelines> = {};
                         for (const [k, g] of entries) {
                           updated[k] = {
                             ...g,
                             minSundayWorkers: nextSettings.minSundayWorkers,
                             lfCountsAsRest: Boolean(nextSettings.rulesConfig?.lfCountsAsRest),
                             fiveByTwoRestMode: nextSettings.rulesConfig?.fiveByTwoRestMode ?? g.fiveByTwoRestMode,
                             coverageMinFloor: nextSettings.rulesConfig?.coverageMinFloor ?? g.coverageMinFloor,
                             coverageTargetCap: nextSettings.rulesConfig?.coverageTargetCap ?? g.coverageTargetCap,
                             estoqueFixedOffEnabled: Boolean(nextSettings.rulesConfig?.estoqueFixedSundayOff?.enabled),
                             prioritizeSeasonalRestOnPeaks: nextSettings.rulesConfig?.prioritizeSeasonalRestOnPeaks ?? g.prioritizeSeasonalRestOnPeaks,
                           };
                         }
                         return updated;
                       });
                     }}
                     onClose={() => setCurrentView('grid')}
                     isReadOnly={isReadOnly}
                   />
                 </div>
               );
             case 'requests':
                if (isReadOnly) {
                  return (
                    <div className="h-full flex flex-col items-center justify-center p-8 text-center animate-fade-in">
                      <div className="w-16 h-16 bg-rose-100 dark:bg-rose-950/40 text-rose-600 rounded-2xl flex items-center justify-center mb-4 shadow-sm">
                        <Icon name="lock" className="text-3xl" />
                      </div>
                      <h3 className="text-lg font-black text-zinc-800 dark:text-zinc-100 mb-1">Privacidade Protegida</h3>
                      <p className="text-zinc-500 dark:text-zinc-400 text-xs max-w-sm mb-6">
                        O mural geral de solicitações é exclusivo para a gestão da loja. Para consultar e enviar seus próprios pedidos com privacidade, acesse seu Cartão Individual.
                      </p>
                      <button onClick={() => setCurrentView('grid')} className="px-5 py-2.5 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 rounded-xl font-bold text-xs text-zinc-700 dark:text-zinc-200 transition-colors">
                        Voltar para a Escala
                      </button>
                    </div>
                  );
                }
                return (
                 <RequestManager
                   employees={employees}
                   currentMY={currentMY}
                   onUpdateEmployee={onUpdateEmployee}
                   isReadOnly={isReadOnly}
                   onClose={() => setCurrentView('grid')}
                 />
               );
             default:
               return null;
           }
         })()}
          </Suspense>
       </main>


       {showHelp && (
         <Suspense fallback={null}>
           <HelpCenter onClose={() => setShowHelp(false)} />
         </Suspense>
       )}

       {showProtectedModal && (
         <ProtectedDaysModal
           isOpen={showProtectedModal}
           onClose={() => setShowProtectedModal(false)}
           currentMY={currentMY}
           protectedConfig={activeProtectedDays}
           employees={employees}
           onSaveConfig={handleSaveProtectedConfig}
           onOptimizeSchedule={handleOptimizeScheduleWithProtectedDays}
           isReadOnly={isReadOnly}
         />
       )}

       {showCreateMonthModal && createMonthTargetMY && (
         <CreateMonthModal
           isOpen={showCreateMonthModal}
           onClose={() => setShowCreateMonthModal(false)}
           targetMY={createMonthTargetMY}
           employees={employees}
           customHolidays={customHolidays}
           deletedNationalHolidays={deletedNationalHolidays}
           settings={migratedJornadaSettings}
           savedGuidelines={
             monthGuidelines[
               `${createMonthTargetMY.year}-${String(createMonthTargetMY.month + 1).padStart(2, '0')}`
             ]
           }
           onConfirm={handleConfirmCreateMonth}
         />
       )}

       {selectedEmployeeForCard && (
         <EmployeeScheduleCard 
           employees={employees}
           employee={employees.find(e => e.id === selectedEmployeeForCard.id) || selectedEmployeeForCard}
           currentMY={currentMY}
           customHolidays={customHolidays}
           holidayCredits={holidayCredits[selectedEmployeeForCard.id] || []}
           onUpdateEmployee={onUpdateEmployee}
           isAdmin={auth.role === 'admin'}
           isValidated={isValidated}
           initialTab={employeeCardInitialTab}
           initialDate={employeeCardInitialDate}
           auditLogs={auditLogs}
           onLockSession={() => {
             setAuthenticatedEmployeeId(null);
             setSelectedEmployeeForCard(null);
           }}
           onEditEmployeeData={(empId) => {
             setSelectedEmployeeForCard(null);
             setEditingTeamEmpId(empId);
             setCurrentView('team');
           }}
           onOpenPresetForEmployee={(empId) => {
             setPresetInitialEmpId(empId);
             setShowPresetModal(true);
           }}
           onClose={() => setSelectedEmployeeForCard(null)}
         />
       )}

       {/* Day Detail Modal */}
       {showDayDetail && (
         <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-zinc-900/40 dark:bg-zinc-950/60 backdrop-blur-sm animate-fade-in">
           <div className="bg-white dark:bg-zinc-900 rounded-[2.5rem] w-full max-w-2xl shadow-2xl border border-zinc-200 dark:border-zinc-800 flex flex-col max-h-[90vh] overflow-hidden">
             <div className="px-8 py-6 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between sticky top-0 bg-white dark:bg-zinc-900 z-10 no-print">
               <div className="flex items-center gap-4">
                 <div className="w-10 h-10 bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 rounded-xl flex items-center justify-center">
                   <Icon name="event_available" className="text-xl" />
                 </div>
                 <div>
                   <h4 className="text-lg font-black text-zinc-800 dark:text-zinc-100 uppercase tracking-tight">Escala do Dia</h4>
                   <div className="flex items-center gap-2">
                     <button 
                       onClick={() => setSelectedDayIdx(prev => Math.max(0, prev - 1))}
                       className="p-1 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg text-zinc-400"
                     >
                       <Icon name="chevron_left" />
                     </button>
                     <p className="text-[11px] font-bold text-zinc-400 dark:text-zinc-500 uppercase tracking-widest">{selectedDayIdx + 1}/{currentMY.month + 1}/{currentMY.year}</p>
                     <button 
                       onClick={() => setSelectedDayIdx(prev => Math.min(new Date(currentMY.year, currentMY.month + 1, 0).getDate() - 1, prev + 1))}
                       className="p-1 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg text-zinc-400"
                     >
                       <Icon name="chevron_right" />
                     </button>
                   </div>
                 </div>
               </div>
               <div className="flex items-center gap-2">
                 <button 
                   onClick={() => handleExportDayImage('day-detail-screenshot', selectedDayIdx)}
                   className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-xl text-[11px] font-black uppercase tracking-widest hover:bg-indigo-700 transition-all shadow-md active:scale-95"
                   title="Baixar Imagem"
                 >
                   <Icon name="download" className="text-sm" /> Baixar Imagem
                 </button>
                 <button 
                   onClick={() => handleShareWhatsApp(selectedDayIdx)}
                   className="flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white rounded-xl text-[11px] font-black uppercase tracking-widest hover:bg-emerald-700 transition-all shadow-md active:scale-95"
                 >
                   <Icon name="content_copy" className="text-sm" /> Copiar Texto
                 </button>
                 <button onClick={() => setShowDayDetail(false)} className="p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-full transition-colors text-zinc-400">
                   <Icon name="close" />
                 </button>
               </div>
             </div>
             <div className="flex-1 overflow-y-auto p-8 custom-scrollbar bg-white dark:bg-zinc-900">
               <div id="day-detail-screenshot" className="bg-white dark:bg-zinc-900">
                 <DaySummaryCard 
                   selectedDayIdx={selectedDayIdx} 
                   employees={employees} 
                   currentMY={currentMY} 
                   customHolidays={customHolidays} 
                   jornadaSettings={jornadaSettings}
                 />
               </div>
             </div>
           </div>
         </div>
       )}

       {/* Modulador da Escala Diária (WhatsApp) */}
       {waModal.show && (
         <DailyScheduleModulatorModal
           isOpen={waModal.show}
           onClose={() => setWaModal(prev => ({ ...prev, show: false }))}
           dayIdx={waModal.dayIdx}
           currentMY={currentMY}
           employees={employees}
           customHolidays={customHolidays}
           deletedNationalHolidays={deletedNationalHolidays}
           jornadaSettings={activeJornadaSettings}
           tacticalDisplayMode={tacticalDisplayMode}
           onSaveDayPositions={handleSaveDayPositions}
         />
       )}
       </div>

        {showInconsistencyModal && (
          <InconsistencyModal
            isOpen={showInconsistencyModal}
            onClose={() => setShowInconsistencyModal(false)}
            employees={employees}
            currentMY={currentMY}
            today={new Date()}
            issues={activeInconsistencies}
            allocationReport={lastAllocationReport}
            customHolidays={customHolidays}
            deletedNationalHolidays={deletedNationalHolidays}
            lfCountsAsRest={Boolean(migratedJornadaSettings.rulesConfig?.lfCountsAsRest)}
            minSundayWorkers={migratedJornadaSettings.minSundayWorkers}
            jornadaSettings={migratedJornadaSettings}
            onSelectDay={(idx) => {
              setSelectedDayIdx(idx);
              setCurrentView('grid');
            }}
            onApplyFix={(empId, dayIdx, shift) => {
              handleUpdateShift(empId, dayIdx, shift);
            }}
            onApplyBulkFixes={(updates) => {
              handleUpdateShifts(updates);
            }}
          />
        )}

        {showCommandPalette && auth.role === 'admin' && (
          <CommandPaletteModal
            isOpen={showCommandPalette}
            onClose={() => setShowCommandPalette(false)}
            employees={employees}
            onNavigate={(view) => setCurrentView(view)}
            onOpenEmployeeCard={handleOpenEmployeeCard}
            onEditEmployee={(empId) => {
              setEditingTeamEmpId(empId);
              setCurrentView('team');
            }}
            onManualSave={handleManualSave}
            onOpenAlerts={() => setShowInconsistencyModal(true)}
            onToggleDensityMode={() => setDensityMode(prev => (prev === 'clean' ? 'audit' : 'clean'))}
            densityMode={densityMode}
            onToggleEdit={() => setIsEditable(prev => !prev)}
            isEditable={isEditable}
            onPrint={() => setShowPrintPeriodModal(true)}
            onExportCsv={handleExportScheduleCsv}
          />
        )}

        {showPresetModal && (
          <PresetOptionsModal
            isOpen={showPresetModal}
            onClose={() => setShowPresetModal(false)}
            employees={employees}
            currentMY={currentMY}
            initialEmployeeId={presetInitialEmpId}
            onApply={handleApplyGranularPresets}
          />
        )}

        {showDiffModal && (
          <ScheduleDiffModal
            isOpen={showDiffModal}
            onClose={() => setShowDiffModal(false)}
            snapshot={officialSnapshots[monthKey]}
            diffs={scheduleDiffs}
            currentMY={currentMY}
            auditLogs={auditLogs}
            onSelectDay={(idx) => {
              setSelectedDayIdx(idx);
              setCurrentView('grid');
            }}
          />
        )}

        {pendingAuditAction && (
          <AuditJustificationModal
            isOpen={!!pendingAuditAction}
            impacts={pendingAuditAction.impacts}
            onConfirm={pendingAuditAction.onConfirm}
            onCancel={() => setPendingAuditAction(null)}
          />
        )}

        <PrintPeriodModal
          isOpen={showPrintPeriodModal}
          onClose={() => setShowPrintPeriodModal(false)}
          currentMY={currentMY}
          initialConfig={publishConfig}
          onConfirmPrint={(cfg) => {
            setPublishConfig(cfg);
            setShowPrintPeriodModal(false);
            setTimeout(() => window.print(), 80);
          }}
        />

        {currentView !== 'analysis' && (
          <Suspense fallback={null}>
            <PrintableSchedule 
              employees={employees} 
              currentMY={currentMY} 
              customHolidays={customHolidays} 
              monthNotes={monthNotes[monthKey] || ''}
              jornadaSettings={jornadaSettings}
              publishConfig={publishConfig}
            />
          </Suspense>
        )}

        {/* Barra de Navegação Inferior Mobile (< lg) */}
        <MobileNavBar
          currentView={currentView}
          onViewChange={(v) => {
            setCurrentView(v);
            setIsMobileMenuOpen(false);
          }}
          pendingRequestsCount={pendingRequestsCount}
          inconsistencyCount={activeInconsistencies.length + activeSuggestionsCount}
          onOpenMenu={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
          onGoToToday={handleGoToToday}
          isReadOnly={isReadOnly}
          viewerModeType={viewerModeType}
          onToggleViewerMode={() => setViewerModeType(prev => prev === 'personal' ? 'grid' : 'personal')}
        />

        {/* Feedback Flutuante de Desfazer / Refazer */}
        {historyToast && (
          <aside 
            role="status"
            aria-live="polite"
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[130] flex items-center gap-3 px-4 py-3 rounded-2xl bg-zinc-900/95 dark:bg-zinc-800/95 text-white shadow-2xl border border-zinc-700/60 backdrop-blur-md animate-in fade-in slide-in-from-bottom-3 duration-200 text-xs sm:text-sm font-medium"
          >
            <div className="flex items-center gap-2">
              <Icon 
                name={historyToast.type === 'undo' ? 'undo' : historyToast.type === 'success' ? 'check_circle' : 'info'} 
                className={`text-base ${historyToast.type === 'undo' ? 'text-amber-400' : 'text-emerald-400'}`} 
              />
              <span>{historyToast.message}</span>
            </div>

            {historyToast.actionLabel && historyToast.onAction && (
              <button
                type="button"
                onClick={() => {
                  historyToast.onAction?.();
                }}
                className="ml-1 px-2.5 py-1 rounded-lg bg-orange-500 hover:bg-orange-600 active:scale-95 text-white font-bold text-xs uppercase tracking-wider transition-all shadow-xs flex items-center gap-1"
              >
                <span>{historyToast.actionLabel}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setHistoryToast(null)}
              aria-label="Fechar notificação"
              className="p-1 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white transition-colors"
            >
              <Icon name="close" className="text-sm" />
            </button>
          </aside>
        )}

        <RefreshMonthModal
          isOpen={isRefreshModalOpen}
          onClose={() => {
            setIsRefreshModalOpen(false);
            setRefreshContextBanner(null);
          }}
          monthLabel={`${new Date(currentMY.year, currentMY.month, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}`}
          analysis={refreshAnalysis}
          contextBanner={refreshContextBanner}
          onConfirm={handleConfirmRefreshMonth}
        />

        <SaveChangesModal
          isOpen={saveChangesModal.isOpen}
          mode={saveChangesModal.mode}
          onClose={() => setSaveChangesModal(prev => ({ ...prev, isOpen: false }))}
          changes={
            saveChangesModal.mode === 'cloud_guard' && pendingCloudGuard
              ? pendingCloudGuard.diffs
              : saveChangesModal.mode === 'sync_conflict' && pendingSyncConflict
                ? pendingSyncConflict.context.cloudChanges
                : pendingSaveChanges
          }
          conflictContext={pendingSyncConflict?.context || null}
          history={saveHistory}
          lastSync={syncStatus.lastSync}
          onConfirmSave={async () => {
            setSaveChangesModal(prev => ({ ...prev, isOpen: false }));
            await performManualSave();
          }}
          onRevertChanges={() => {
            const snapshot = lastSavedEmployeesRef.current;
            if (Array.isArray(snapshot) && snapshot.length > 0) {
              setEmployees(snapshot);
              setSaveHistory(appendSaveHistory(pendingSaveChanges, 'rollback'));
            }
            setSaveChangesModal(prev => ({ ...prev, isOpen: false }));
          }}
          onAcceptCloud={() => {
            if (saveChangesModal.mode === 'sync_conflict' && pendingSyncConflict) {
              const { detail, context } = pendingSyncConflict;
              if (detail.key === STORAGE_KEYS.employees && Array.isArray(detail.cloudData)) {
                setSaveHistory(appendSaveHistory(context.cloudChanges, 'cloud_pull'));
                lastSavedEmployeesRef.current = detail.cloudData;
                persistLastSavedEmployeesSnapshot(detail.cloudData);
                setSaveBaselineVersion(v => v + 1);
              }
              detail.resolve({ action: 'use_cloud' });
              setPendingSyncConflict(null);
            } else if (pendingCloudGuard) {
              setSaveHistory(appendSaveHistory(pendingCloudGuard.diffs, 'cloud_pull'));
              lastSavedEmployeesRef.current = pendingCloudGuard.cloudData;
              persistLastSavedEmployeesSnapshot(pendingCloudGuard.cloudData);
              setSaveBaselineVersion(v => v + 1);
              pendingCloudGuard.resolve(true);
              setPendingCloudGuard(null);
            }
            setSaveChangesModal(prev => ({ ...prev, isOpen: false }));
          }}
          onKeepLocal={() => {
            if (saveChangesModal.mode === 'sync_conflict' && pendingSyncConflict) {
              pendingSyncConflict.detail.resolve({ action: 'keep_local' });
              setPendingSyncConflict(null);
            } else if (pendingCloudGuard) {
              pendingCloudGuard.resolve(false);
              setPendingCloudGuard(null);
            }
            setSaveChangesModal(prev => ({ ...prev, isOpen: false }));
          }}
          onOverwriteCloudWithLocal={() => {
            if (pendingSyncConflict) {
              const { detail, context } = pendingSyncConflict;
              if (detail.key === STORAGE_KEYS.employees && Array.isArray(detail.localData)) {
                if (context.localChanges.length > 0) {
                  setSaveHistory(appendSaveHistory(context.localChanges, 'manual_save'));
                }
                lastSavedEmployeesRef.current = detail.localData;
                persistLastSavedEmployeesSnapshot(detail.localData);
                setSaveBaselineVersion(v => v + 1);
              }
              detail.resolve({ action: 'overwrite_cloud' });
              setPendingSyncConflict(null);
            }
            setSaveChangesModal(prev => ({ ...prev, isOpen: false }));
          }}
          onMergeConflict={() => {
            if (pendingSyncConflict?.context.mergeResult) {
              const merged = pendingSyncConflict.context.mergeResult.mergedEmployees;
              const { detail } = pendingSyncConflict;
              if (detail.key === STORAGE_KEYS.employees) {
                setEmployees(merged);
                lastSavedEmployeesRef.current = merged;
                persistLastSavedEmployeesSnapshot(merged);
                setSaveBaselineVersion(v => v + 1);
              }
              detail.resolve({ action: 'use_merged', mergedData: merged });
              setPendingSyncConflict(null);
            }
            setSaveChangesModal(prev => ({ ...prev, isOpen: false }));
          }}
        />

        <SyncBlockingOverlay syncStatus={syncStatus} onRetrySync={handleManualSave} />
      </>
    );
};

export default App;
