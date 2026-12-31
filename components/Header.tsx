import React, { useState, useEffect, useRef } from 'react';
import { Icon } from './Icon';
import { MonthYear, SyncStatus, TacticalDisplayMode } from '../types';
import { ActionsOptionsModal } from './ActionsOptionsModal';

interface HeaderProps {
  currentView: string;
  currentMY: MonthYear;
  filter: 'all' | 'sunday' | 'holiday' | 'week';
  onViewChange: (view: any) => void;
  onMonthChange: (my: MonthYear) => void;
  onFilterChange: (f: any) => void;
  onShareWhatsApp: () => void;
  onShareApoioWhatsApp: () => void;
  syncStatus: SyncStatus;
  selectedDayIdx: number;
  // Action Props
  isReadOnly: boolean;
  isEditable: boolean;
  onToggleEdit: () => void;
  allowRetroactive: boolean;
  onToggleRetroactive: () => void;
  onPrint: () => void;
  onCreateMonth: () => void;
  onApplyFolgas: () => void;
  onSortearDomingo: () => void;
  onDistributePositions?: () => void;
  showNotes: boolean;
  onToggleNotes: () => void;
  canGoNext: boolean;
  sundayViolations: { empName: string, date: string }[];
  onLogout: () => void;
  onSwitchRole: () => void;
  onShowHelp: () => void;
  isValidated: boolean;
  onToggleValidation: () => void;
  pendingRequestsCount: number;
  inconsistencyCount?: number;
  onOpenInconsistencyModal?: () => void;
  diffCount?: number;
  onOpenDiffModal?: () => void;
  onOpenPresetModal?: () => void;
  onOpenProtectedDaysModal?: () => void;
  tacticalDisplayMode?: TacticalDisplayMode;
  onToggleTacticalDisplayMode?: (mode?: TacticalDisplayMode) => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  lastUndoDescription?: string | null;
  lastRedoDescription?: string | null;
  isSaving?: boolean;
  isJustSaved?: boolean;
  isMobileMenuOpen?: boolean;
  onToggleMobileMenu?: (open: boolean) => void;
  onExportCsv?: () => void;
  onManualSave?: () => void;
  contractFilter?: 'all' | 'clt' | 'sazonal';
  onContractFilterChange?: (c: 'all' | 'clt' | 'sazonal') => void;
  onlyWorkingToday?: boolean;
  onToggleOnlyWorkingToday?: () => void;
  selectedGroup?: string | null;
  onSelectedGroupChange?: (g: string | null) => void;
  onClearFilters?: () => void;
  densityMode?: 'clean' | 'audit';
  onToggleDensityMode?: () => void;
  pendingSaveChangesCount?: number;
  onOpenSaveHistory?: () => void;
  onOpenCommandPalette?: () => void;
  isInitialCloudLoading?: boolean;
  initialCloudLoadError?: string | null;
  onRetryCloudLoad?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentView,
  currentMY,
  filter,
  onViewChange,
  onMonthChange,
  onFilterChange,
  onShareWhatsApp,
  onShareApoioWhatsApp,
  syncStatus,
  selectedDayIdx,
  isReadOnly,
  isEditable,
  onToggleEdit,
  allowRetroactive,
  onToggleRetroactive,
  onPrint,
  onCreateMonth,
  onApplyFolgas,
  onSortearDomingo,
  onDistributePositions = () => {},
  showNotes,
  onToggleNotes,
  canGoNext,
  sundayViolations,
  onLogout,
  onSwitchRole,
  onShowHelp,
  isValidated,
  onToggleValidation,
  pendingRequestsCount,
  inconsistencyCount = 0,
  onOpenInconsistencyModal,
  diffCount = 0,
  onOpenDiffModal,
  onOpenPresetModal,
  onOpenProtectedDaysModal,
  tacticalDisplayMode = 'off',
  onToggleTacticalDisplayMode,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  lastUndoDescription = null,
  lastRedoDescription = null,
  onManualSave,
  isSaving = false,
  isJustSaved = false,
  isMobileMenuOpen,
  onToggleMobileMenu,
  onExportCsv,
  contractFilter = 'all',
  onContractFilterChange,
  onlyWorkingToday = false,
  onToggleOnlyWorkingToday,
  selectedGroup = null,
  onSelectedGroupChange,
  onClearFilters,
  densityMode = 'clean',
  onToggleDensityMode,
  pendingSaveChangesCount = 0,
  onOpenSaveHistory,
  onOpenCommandPalette,
  isInitialCloudLoading = false,
  initialCloudLoadError = null,
  onRetryCloudLoad,
}) => {
  const [showConfigMenu, setShowConfigMenu] = useState(false); // Mantido por compatibilidade interna (Rotinas)
  const [showRoutinesMenu, setShowRoutinesMenu] = useState(false);
  const [showShareMenu, setShowShareMenu] = useState(false);
  const [showManagementMenu, setShowManagementMenu] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showFilterMenu, setShowFilterMenu] = useState(false);
  const [showPrepareMenu, setShowPrepareMenu] = useState(false);
  const [showActionsModal, setShowActionsModal] = useState(false);
  const [internalMobileMenu, setInternalMobileMenu] = useState(false);
  const showMobileMenu = isMobileMenuOpen !== undefined ? isMobileMenuOpen : internalMobileMenu;
  const setShowMobileMenu = onToggleMobileMenu || setInternalMobileMenu;

  // Regra do Pico-Fim + Ação Secundária: brilho e pop celebratório ao Oficializar a Escala
  const prevValidatedRef = useRef(isValidated);
  const prevCloudPendingRef = useRef(isInitialCloudLoading || Boolean(initialCloudLoadError));
  const [justOfficialized, setJustOfficialized] = useState(false);
  const [viewPillStretching, setViewPillStretching] = useState(false);

  const isCloudPending = isInitialCloudLoading || Boolean(initialCloudLoadError);

  useEffect(() => {
    if (!isCloudPending && !prevCloudPendingRef.current && !prevValidatedRef.current && isValidated) {
      setJustOfficialized(true);
      const t = window.setTimeout(() => setJustOfficialized(false), 1400);
      prevValidatedRef.current = isValidated;
      prevCloudPendingRef.current = isCloudPending;
      return () => window.clearTimeout(t);
    }
    prevValidatedRef.current = isValidated;
    prevCloudPendingRef.current = isCloudPending;
  }, [isValidated, isCloudPending]);

  const handlePrimaryViewSwitch = (nextView: 'grid' | 'analysis') => {
    if (currentView !== nextView) {
      setViewPillStretching(true);
      window.setTimeout(() => setViewPillStretching(false), 180);
    }
    closeAllMenus();
    onViewChange(nextView);
  };

  const closeAllMenus = () => {
    setShowConfigMenu(false);
    setShowRoutinesMenu(false);
    setShowShareMenu(false);
    setShowManagementMenu(false);
    setShowFilterMenu(false);
    setShowProfileMenu(false);
    setShowPrepareMenu(false);
  };

  const activeFiltersCount = (
    (filter !== 'all' ? 1 : 0) +
    (contractFilter !== 'all' ? 1 : 0) +
    (onlyWorkingToday ? 1 : 0) +
    (selectedGroup ? 1 : 0)
  );

  const months = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  const currentMonthName = months[currentMY.month];

  const navItems = [
    { id: 'grid', label: 'Grade', fullLabel: 'Grade Mensal', icon: 'grid_view' },
    { id: 'team', label: 'Equipe', fullLabel: 'Equipe Operacional', icon: 'groups' },
    { id: 'analysis', label: 'Análise', fullLabel: 'Relatórios/Análise', icon: 'insights' },
    { id: 'requests', label: 'Solicitações', fullLabel: 'Solicitações', icon: 'assignment' },
  ];

  const operationsSections = [
    {
      title: 'Rotinas da Loja',
      items: [
        { id: 'daily', label: 'Calendário Diário', icon: 'calendar_view_day' },
        { id: 'cleaning', label: 'Limpeza da Copa', icon: 'cleaning_services' },
        { id: 'patrol', label: 'Ronda da Loja', icon: 'local_police' },
        { id: 'sections', label: 'Donos de Seção', icon: 'category' },
      ]
    },
    {
      title: 'Gestão Operacional',
      items: [
        { id: 'team', label: 'Equipe Operacional', icon: 'groups' },
        { id: 'jornada', label: 'Parâmetros de Jornada', icon: 'schedule' },
        { id: 'feriados', label: 'Feriados & Folgas', icon: 'event_busy' },
        { id: 'worked-holidays', label: 'Feriados Trabalhados', icon: 'list_alt' },
      ]
    },
    {
      title: 'Sistema & Dados',
      items: [
        { id: 'data', label: 'Banco de Dados & Backup', icon: 'storage' },
      ]
    }
  ];

  const configItems = operationsSections.flatMap(s => s.items);

  const renderFilterDropdown = (embedded = false) => {
    if (currentView !== 'grid') return null;

    return (
      <div className="relative">
        <button
          type="button"
          onClick={() => {
            const next = !showFilterMenu;
            closeAllMenus();
            setShowFilterMenu(next);
          }}
          className={embedded ? `flex items-center gap-1.5 px-2.5 min-h-[34px] rounded-md text-xs font-semibold uppercase tracking-wider transition-all ${
            activeFiltersCount > 0
              ? 'bg-orange-50 dark:bg-orange-950/40 text-orange-600 dark:text-orange-400 font-black'
              : 'text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800'
          }` : `flex items-center gap-1.5 px-3 min-h-[38px] rounded-lg border text-xs font-semibold uppercase tracking-wider transition-all shadow-xs ${
            activeFiltersCount > 0
              ? 'bg-orange-50 dark:bg-orange-950/40 border-orange-500 text-orange-600 dark:text-orange-400 font-black shadow-sm'
              : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:border-orange-400'
          }`}
          aria-label={`Filtros da Escala${activeFiltersCount > 0 ? ` (${activeFiltersCount} ativo${activeFiltersCount === 1 ? '' : 's'})` : ''}`}
          title="Filtros da Escala (Turnos, Presença, Contrato e Período)"
        >
          <Icon name="tune" className={`text-sm shrink-0 ${activeFiltersCount > 0 ? 'text-orange-500' : 'text-zinc-500 dark:text-zinc-400'}`} />
          <span className="hidden 2xl:inline">Filtros</span>
          {activeFiltersCount > 0 && (
            <span className="w-4 h-4 rounded-full bg-orange-500 text-white text-[11px] font-black flex items-center justify-center shrink-0">
              {activeFiltersCount}
            </span>
          )}
          <Icon name={showFilterMenu ? 'expand_less' : 'expand_more'} className="text-xs opacity-70 shrink-0" />
        </button>

        {showFilterMenu && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute top-full right-0 mt-2 w-80 max-w-[90vw] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-2xl z-50 p-3.5 space-y-3 animate-in fade-in slide-in-from-top-1 duration-150 text-zinc-800 dark:text-zinc-100"
          >
            {/* Header do Menu Filtros */}
            <div className="flex items-center justify-between pb-2 border-b border-zinc-100 dark:border-zinc-800">
              <div className="flex items-center gap-1.5 font-black text-xs uppercase tracking-wider text-zinc-800 dark:text-zinc-100">
                <Icon name="tune" className="text-sm text-orange-500" />
                <span>Filtros da Grade</span>
              </div>
              {activeFiltersCount > 0 && onClearFilters && (
                <button
                  type="button"
                  onClick={() => {
                    onClearFilters();
                  }}
                  className="text-[11px] font-bold text-rose-500 hover:text-rose-600 hover:underline uppercase tracking-wider"
                >
                  Limpar Todos
                </button>
              )}
            </div>


            {/* 2. Período da Grade */}
            <div className="space-y-1">
              <label className="text-[11px] font-black uppercase tracking-wider text-zinc-400">Período da Grade</label>
              <div className="grid grid-cols-2 gap-1 bg-zinc-100 dark:bg-zinc-800/70 p-1 rounded-xl">
                {[
                  { id: 'all', label: 'Mês Todo' },
                  { id: 'week', label: 'Filtro 5x2' },
                  { id: 'sunday', label: 'Domingos' },
                  { id: 'holiday', label: 'Feriados' }
                ].map(p => (
                  <button
                    type="button"
                    key={p.id}
                    onClick={() => onFilterChange(p.id)}
                    className={`py-1.5 text-[11px] font-black uppercase rounded-lg transition-all text-center ${
                      filter === p.id
                        ? p.id === 'week'
                          ? 'bg-purple-600 text-white shadow-sm'
                          : 'bg-orange-500 text-white shadow-sm'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 3. Presença Diária */}
            {onToggleOnlyWorkingToday && (
              <div className="space-y-1">
                <label className="text-[11px] font-black uppercase tracking-wider text-zinc-400">
                  Presença no Dia ({String(selectedDayIdx + 1).padStart(2, '0')}/{String(currentMY.month + 1).padStart(2, '0')})
                </label>
                <button
                  type="button"
                  onClick={onToggleOnlyWorkingToday}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl border text-xs font-bold transition-all ${
                    onlyWorkingToday
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-700 dark:text-emerald-300 shadow-xs'
                      : 'bg-zinc-50 dark:bg-zinc-800/60 border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Icon name={onlyWorkingToday ? 'check_circle' : 'group'} className="text-sm text-emerald-600 dark:text-emerald-400" />
                    <span>Apenas quem trabalha (ocultar folgas)</span>
                  </div>
                  <span className={`text-[11px] font-black uppercase px-2 py-0.5 rounded-full ${
                    onlyWorkingToday ? 'bg-emerald-600 text-white' : 'bg-zinc-200 dark:bg-zinc-700 text-zinc-600 dark:text-zinc-300'
                  }`}>
                    {onlyWorkingToday ? 'Ativo' : 'Todos'}
                  </span>
                </button>
              </div>
            )}

            {/* 4. Turnos da Equipe */}
            {onSelectedGroupChange && (
              <div className="space-y-1">
                <label className="text-[11px] font-black uppercase tracking-wider text-zinc-400">Turno</label>
                <div className="grid grid-cols-2 gap-1 bg-zinc-100 dark:bg-zinc-800/70 p-1 rounded-xl text-center">
                  <button
                    type="button"
                    onClick={() => onSelectedGroupChange(null)}
                    className={`col-span-2 py-1 text-[11px] font-black uppercase rounded-lg transition-all ${
                      !selectedGroup ? 'bg-orange-500 text-white shadow-sm' : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900'
                    }`}
                  >
                    Todos os Turnos
                  </button>
                  {['Abertura', 'Intermediário', 'Fechamento', 'Folgas/Outros'].map(group => (
                    <button
                      type="button"
                      key={group}
                      onClick={() => onSelectedGroupChange(group)}
                      className={`py-1 text-[11px] font-bold rounded-lg transition-all ${
                        selectedGroup === group ? 'bg-orange-500 text-white shadow-sm' : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900'
                      }`}
                    >
                      {group.split('/')[0]}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 5. Tipo de Contrato */}
            {onContractFilterChange && (
              <div className="space-y-1">
                <label className="text-[11px] font-black uppercase tracking-wider text-zinc-400">Tipo de Contrato</label>
                <div className="grid grid-cols-3 gap-1 bg-zinc-100 dark:bg-zinc-800/70 p-1 rounded-xl">
                  {[
                    { id: 'all', label: 'Todos' },
                    { id: 'clt', label: 'CLT' },
                    { id: 'sazonal', label: 'Sazonais' }
                  ].map(c => (
                    <button
                      type="button"
                      key={c.id}
                      onClick={() => onContractFilterChange(c.id as any)}
                      className={`py-1 text-[11px] font-black uppercase rounded-lg transition-all text-center ${
                        contractFilter === c.id
                          ? 'bg-orange-500 text-white shadow-sm'
                          : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 6. Densidade / Modo de Visão */}
            {onToggleDensityMode && (
              <div className="space-y-1 pt-1 border-t border-zinc-100 dark:border-zinc-800">
                <label className="text-[11px] font-black uppercase tracking-wider text-zinc-400">Modo de Exibição da Grade</label>
                <div className="grid grid-cols-2 gap-1 bg-zinc-100 dark:bg-zinc-800/70 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => { if (densityMode !== 'clean') onToggleDensityMode(); }}
                    className={`py-1 text-[11px] font-black uppercase rounded-lg transition-all text-center flex items-center justify-center gap-1 ${
                      densityMode === 'clean'
                        ? 'bg-orange-500 text-white shadow-sm'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900'
                    }`}
                  >
                    <Icon name="visibility" className="text-xs" />
                    <span>Visão Limpa</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { if (densityMode !== 'audit') onToggleDensityMode(); }}
                    className={`py-1 text-[11px] font-black uppercase rounded-lg transition-all text-center flex items-center justify-center gap-1 ${
                      densityMode === 'audit'
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900'
                    }`}
                  >
                    <Icon name="troubleshoot" className="text-xs" />
                    <span>Auditoria</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <header className="bg-white dark:bg-zinc-950 border-b border-zinc-200 dark:border-zinc-800 sticky top-0 z-50 shadow-xs transition-colors h-16 px-2 sm:px-4 lg:px-6">
      {/* Backdrop overlay to prevent clicking behind open dropdowns */}
      {(showConfigMenu || showRoutinesMenu || showShareMenu || showProfileMenu || showFilterMenu || showPrepareMenu || showManagementMenu) && (
        <div 
          className="fixed inset-0 z-40 bg-black/10 backdrop-blur-[0.5px]" 
          onClick={(e) => {
            e.stopPropagation();
            closeAllMenus();
          }}
        />
      )}

      <div className="flex items-center justify-between h-full gap-1.5 sm:gap-2.5 lg:gap-3 w-full relative z-50">
        
        {/* ============================================================== */}
        {/* BLOCO 1 (ESQUERDA): CONTEXTO & STATUS                          */}
        {/* Seletor Mês/Ano + Sincronização + Status                       */}
        {/* ============================================================== */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* Seletor de Mês/Ano (com botões < e > de min-h-[38px] min-w-[38px]) */}
          <div className="flex items-center bg-zinc-100 dark:bg-zinc-900 rounded-xl p-0.5 border border-zinc-200/80 dark:border-zinc-800 shadow-inner">
            <button
              type="button"
              onClick={() => {
                let newMonth = currentMY.month - 1;
                let newYear = currentMY.year;
                if (newMonth < 0) {
                  newMonth = 11;
                  newYear--;
                }
                onMonthChange({ month: newMonth, year: newYear });
              }}
              className="min-h-[38px] min-w-[38px] p-1 sm:p-1.5 rounded-lg hover:bg-white dark:hover:bg-zinc-800 text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 transition-all flex items-center justify-center active:scale-95"
              title="Mês Anterior"
              aria-label="Mês Anterior"
            >
              <Icon name="chevron_left" className="text-base" />
            </button>

            <div className="px-1.5 sm:px-2.5 text-center select-none min-w-[64px] sm:min-w-[76px]">
              <span className="block text-xs sm:text-sm font-black text-zinc-800 dark:text-zinc-100 uppercase tracking-tight">
                {currentMonthName}
              </span>
              <span className="block text-[11px] font-bold text-zinc-400 tracking-widest tabular-nums">
                {currentMY.year}
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                if (!canGoNext) return;
                let newMonth = currentMY.month + 1;
                let newYear = currentMY.year;
                if (newMonth > 11) {
                  newMonth = 0;
                  newYear++;
                }
                onMonthChange({ month: newMonth, year: newYear });
              }}
              disabled={!canGoNext}
              className={`min-h-[38px] min-w-[38px] p-1 sm:p-1.5 rounded-lg text-zinc-500 transition-all flex items-center justify-center ${
                canGoNext ? 'hover:bg-white dark:hover:bg-zinc-800 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer active:scale-95' : 'opacity-30 cursor-not-allowed'
              }`}
              title={canGoNext ? 'Próximo Mês' : 'Avanço restrito pelo perfil'}
              aria-label={canGoNext ? 'Próximo Mês' : 'Avanço restrito pelo perfil'}
            >
              <Icon name="chevron_right" className="text-base" />
            </button>
          </div>

          {/* Indicador de Status Honesto e Permanente ("Carregando da nuvem" / "Atualizado às HH:MM" / "Salvando..." / "Falha ao carregar") */}
          {(() => {
            const timeMatch = syncStatus.lastSync?.match(/(\d{2}:\d{2})/);
            const timeHHMM = timeMatch ? timeMatch[1] : null;
            const isLoadError =
              Boolean(initialCloudLoadError) ||
              (syncStatus.state === 'error' && syncStatus.operation === 'loading');
            const isLoadingFromCloud =
              !isLoadError &&
              (isInitialCloudLoading || (syncStatus.state === 'syncing' && syncStatus.operation === 'loading'));
            const isSavingNow =
              !isInitialCloudLoading &&
              !isLoadError &&
              (isSaving || (syncStatus.state === 'syncing' && syncStatus.operation !== 'loading'));
            const isSaveError =
              !isInitialCloudLoading &&
              !isLoadError &&
              syncStatus.state === 'error' &&
              syncStatus.operation !== 'loading';
            const hasPending =
              !isReadOnly &&
              !isInitialCloudLoading &&
              !isLoadError &&
              pendingSaveChangesCount > 0;

            const statusLabel = isLoadError
              ? 'Falha ao carregar — tentar de novo'
              : isLoadingFromCloud
              ? 'Carregando da nuvem'
              : isSavingNow
              ? 'Salvando...'
              : hasPending
              ? `Alterações pendentes: ${pendingSaveChangesCount}`
              : isSaveError
              ? 'Falha ao salvar na planilha'
              : timeHHMM
              ? `Atualizado às ${timeHHMM}`
              : 'Atualizado';

            const statusTooltip = isLoadError
              ? `${initialCloudLoadError || 'Erro ao buscar dados da nuvem'} • Clique para tentar novamente`
              : isLoadingFromCloud
              ? 'Buscando dados atualizados da planilha na nuvem...'
              : isSavingNow
              ? 'Gravando alterações na planilha...'
              : hasPending
              ? `${pendingSaveChangesCount} alteração(ões) pendente(s) de revisão • Clique para revisar por colaborador`
              : isSaveError
              ? 'Não foi possível enviar para a planilha'
              : syncStatus.lastSync
              ? `Última sincronização concluída em ${syncStatus.lastSync}${!isReadOnly && onOpenSaveHistory ? ' • Clique para ver histórico' : ''}`
              : 'Sincronizado com a nuvem';

            const handleStatusClick = isLoadError && onRetryCloudLoad
              ? onRetryCloudLoad
              : !isReadOnly && !isInitialCloudLoading && onOpenSaveHistory
              ? onOpenSaveHistory
              : undefined;

            return (
              <button
                type="button"
                data-testid="header-save-status"
                aria-live="polite"
                onClick={handleStatusClick}
                className={`hidden sm:flex items-center gap-1.5 px-2.5 min-h-[32px] rounded-lg border shrink-0 text-xs font-medium tabular-nums transition-colors ${
                  isLoadError || isSaveError
                    ? 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 font-semibold'
                    : isLoadingFromCloud
                    ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200 font-medium'
                    : hasPending
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 font-semibold'
                    : 'bg-[#F7F8FA] dark:bg-zinc-800/80 border-[#E2E6EC] dark:border-zinc-700/70 text-[#5B6774] dark:text-zinc-300'
                } ${handleStatusClick ? 'hover:bg-zinc-200/70 dark:hover:bg-zinc-700/80 cursor-pointer' : 'cursor-default'}`}
                title={statusTooltip}
              >
                <span className={`w-2 h-2 rounded-full shrink-0 ${
                  isLoadError || isSaveError ? 'bg-red-600' :
                  isLoadingFromCloud ? 'bg-sky-500 animate-pulse' :
                  isSavingNow ? 'bg-amber-500 animate-pulse' :
                  hasPending ? 'bg-amber-500' :
                  'bg-emerald-600'
                }`} />
                <span className="hidden md:inline whitespace-nowrap">
                  {statusLabel}
                </span>
                {hasPending && (
                  <span className="md:hidden px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-800 dark:text-amber-200 text-[11px] font-bold tabular-nums">
                    {pendingSaveChangesCount}
                  </span>
                )}
              </button>
            );
          })()}

          {/* Publicação / Oficialização separada de Preparar (P4 + Regra do Pico-Fim) */}
          {isCloudPending ? (
            <div
              data-testid="header-official-skeleton"
              aria-hidden="true"
              className="hidden md:flex items-center gap-1.5 px-2.5 min-h-[34px] w-[92px] rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 animate-pulse shrink-0"
            />
          ) : (
            <button
              type="button"
              onClick={isReadOnly ? undefined : onToggleValidation}
              data-just-officialized={justOfficialized ? 'true' : undefined}
              aria-label={`Status da Escala: ${isValidated ? 'Oficializada' : 'Modo Rascunho'}`}
              className={`tactile-press hidden md:flex items-center gap-1.5 px-2.5 min-h-[34px] rounded-lg border font-semibold text-xs tabular-nums shrink-0 ${
                isValidated
                  ? `bg-emerald-600 text-white border-emerald-700 ${justOfficialized ? 'animate-badge-pop official-sheen ring-2 ring-emerald-400/50' : ''}`
                  : 'bg-amber-50 text-amber-900 hover:bg-amber-100 dark:bg-amber-950/50 dark:text-amber-200 border-amber-300 dark:border-amber-800'
              } ${isReadOnly ? 'cursor-default' : ''}`}
              title={isReadOnly ? 'Status da Escala' : (isValidated ? 'Escala oficializada • Clique para reabrir como rascunho' : 'Escala em rascunho • Clique para oficializar e publicar com resumo de impacto')}
            >
              <Icon name={isValidated ? 'verified' : 'publish'} className="text-sm shrink-0" />
              <span className="hidden xl:inline">{justOfficialized ? 'Oficializada!' : isValidated ? 'Oficial' : 'Oficializar'}</span>
            </button>
          )}
        </div>

        {/* ============================================================== */}
        {/* BLOCO 2 (CENTRAL): NAVEGAÇÃO POR INTENÇÃO                      */}
        {/* [Grade · Semanal · Equipe · Solicitações] + Menu Operações     */}
        {/* ============================================================== */}
        {!isReadOnly && (
          <div className="hidden lg:flex items-center justify-center shrink-0">
            <nav className="flex items-center gap-1 xl:gap-1.5 shrink-0" aria-label="Navegação principal">
              {/* 1. GRUPO VISÃO: GRADE & SEMANAL COM PÍLULA DESLIZANTE */}
              <div 
                className="relative grid grid-cols-2 items-center bg-[#F1F4F8] dark:bg-zinc-900 p-0.5 rounded-lg border border-[#E2E6EC] dark:border-zinc-800 shrink-0 overflow-hidden"
                role="group"
                aria-label="Modos de Visão da Escala"
              >
                {(currentView === 'grid' || currentView === 'analysis') && (
                  <span
                    aria-hidden="true"
                    data-sliding-pill="header-view"
                    data-stretching={viewPillStretching ? 'true' : 'false'}
                    style={{
                      '--pill-x': currentView === 'analysis' ? '100%' : '0%',
                      transform: viewPillStretching
                        ? undefined
                        : `translateX(${currentView === 'analysis' ? '100%' : '0%'})`,
                    } as React.CSSProperties}
                    className="sliding-pill pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 w-[calc(50%-2px)] rounded-md bg-white dark:bg-zinc-800 shadow-2xs"
                  />
                )}
                <button
                  type="button"
                  onClick={() => handlePrimaryViewSwitch('grid')}
                  aria-label="Grade"
                  title="Visualizar Grade"
                  className={`tactile-press relative z-10 px-2 xl:px-3.5 min-h-[32px] rounded-md text-[13px] font-medium flex items-center justify-center gap-1 xl:gap-1.5 whitespace-nowrap shrink-0 ${
                    currentView === 'grid' 
                      ? 'text-orange-600 dark:text-orange-400 font-semibold' 
                      : 'text-[#5B6774] hover:text-[#17202A] dark:text-zinc-400 dark:hover:text-zinc-100'
                  }`}
                >
                  <Icon name="grid_view" className="text-sm shrink-0" />
                  <span>Grade</span>
                </button>

                <button
                  type="button"
                  onClick={() => handlePrimaryViewSwitch('analysis')}
                  aria-label="Análise"
                  title="Visualizar Escala Semanal e Individual"
                  className={`tactile-press relative z-10 px-2 xl:px-3.5 min-h-[32px] rounded-md text-[13px] font-medium flex items-center justify-center gap-1 xl:gap-1.5 whitespace-nowrap shrink-0 ${
                    currentView === 'analysis' 
                      ? 'text-orange-600 dark:text-orange-400 font-semibold' 
                      : 'text-[#5B6774] hover:text-[#17202A] dark:text-zinc-400 dark:hover:text-zinc-100'
                  }`}
                >
                  <Icon name="calendar_view_week" className="text-sm shrink-0" />
                  <span>Semanal</span>
                </button>
              </div>

              {/* 2. EQUIPE (Acesso direto de 1º nível conforme layout aprovado) */}
              <button
                type="button"
                onClick={() => {
                  closeAllMenus();
                  onViewChange('team');
                }}
                aria-label="Equipe"
                title="Gestão de Equipe e Cadastros"
                className={`px-2 xl:px-3 min-h-[34px] rounded-lg text-[13px] font-medium transition-colors flex items-center gap-1 xl:gap-1.5 border whitespace-nowrap shrink-0 ${
                  currentView === 'team'
                    ? 'bg-orange-500 border-orange-600 text-white font-semibold'
                    : 'bg-white dark:bg-zinc-900 border-[#E2E6EC] dark:border-zinc-800 text-[#5B6774] hover:text-[#17202A] hover:bg-[#F7F8FA] dark:text-zinc-400 dark:hover:text-zinc-100'
                }`}
              >
                <Icon name="groups" className="text-sm shrink-0" />
                <span>Equipe</span>
              </button>

              {/* 3. SOLICITAÇÕES / PEDIDOS COM BADGE ESTÁVEL (sem ping contínuo) */}
              <button
                type="button"
                onClick={() => {
                  closeAllMenus();
                  onViewChange('requests');
                }}
                aria-label="Solicitações"
                title="Visualizar Solicitações"
                className={`relative px-2 xl:px-3.5 min-h-[34px] rounded-lg text-[13px] font-medium transition-colors flex items-center gap-1 xl:gap-1.5 border whitespace-nowrap shrink-0 ${
                  currentView === 'requests' 
                    ? 'bg-orange-500 border-orange-600 text-white font-semibold' 
                    : 'bg-white dark:bg-zinc-900 border-[#E2E6EC] dark:border-zinc-800 text-[#5B6774] hover:text-[#17202A] hover:bg-[#F7F8FA] dark:text-zinc-400 dark:hover:text-zinc-100'
                }`}
              >
                <Icon name="assignment" className="text-sm shrink-0" />
                <span className="hidden xl:inline">Solicitações</span>
                <span className="inline xl:hidden">Pedidos</span>
                {pendingRequestsCount > 0 && (
                  <span 
                    className="inline-flex rounded-full min-w-[18px] h-[18px] px-1 ml-0.5 shrink-0 bg-amber-500 items-center justify-center text-[11px] font-bold text-white tabular-nums" 
                    aria-label={`${pendingRequestsCount} solicitações pendentes`}
                  >
                    {pendingRequestsCount > 9 ? '9+' : pendingRequestsCount}
                  </span>
                )}
              </button>

              {/* 4. MENU OPERAÇÕES ANCORADO DENTRO DA VIEWPORT (2 colunas máx., caixa normal, sem corte em ~1438px) */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    const next = !showRoutinesMenu;
                    closeAllMenus();
                    setShowRoutinesMenu(next);
                  }}
                  aria-label="Menu Operações & Loja"
                  aria-expanded={showRoutinesMenu}
                  title="Menu Operações & Loja (Rotinas, Exportar, Jornada, Feriados e Dados)"
                  className={`px-2 xl:px-3 min-h-[34px] rounded-lg text-[13px] font-medium transition-colors flex items-center gap-1 xl:gap-1.5 whitespace-nowrap shrink-0 border ${
                    ['daily','cleaning','patrol','sections','jornada','feriados','worked-holidays','data'].includes(currentView)
                      ? 'bg-orange-500 border-orange-600 text-white font-semibold'
                      : showRoutinesMenu
                      ? 'bg-[#E2E6EC] dark:bg-zinc-800 border-zinc-300 dark:border-zinc-700 text-[#17202A] dark:text-zinc-100'
                      : 'bg-white dark:bg-zinc-900 border-[#E2E6EC] dark:border-zinc-800 text-[#5B6774] dark:text-zinc-300 hover:text-[#17202A] hover:bg-[#F7F8FA] dark:hover:text-zinc-100'
                  }`}
                >
                  <Icon name={showRoutinesMenu ? 'close' : 'apps'} className="text-sm shrink-0" />
                  <span>
                    {currentView === 'jornada' ? 'Operações • Jornada' :
                     currentView === 'feriados' ? 'Operações • Feriados' :
                     currentView === 'worked-holidays' ? 'Operações • Folgas FF' :
                     currentView === 'data' ? 'Operações • Dados' :
                     currentView === 'daily' ? 'Operações • Resumo' :
                     currentView === 'cleaning' ? 'Operações • Copa' :
                     currentView === 'patrol' ? 'Operações • Ronda' :
                     currentView === 'sections' ? 'Operações • Setores' :
                     'Operações'}
                  </span>
                  <Icon name={showRoutinesMenu ? 'expand_less' : 'expand_more'} className="text-xs shrink-0 opacity-75" />
                </button>

                {showRoutinesMenu && (
                  <div
                    data-testid="operacoes-dropdown"
                    onClick={(e) => e.stopPropagation()}
                    style={{ '--popover-origin': 'top right' } as React.CSSProperties}
                    className="animate-popover-origin absolute top-full right-0 mt-2 w-[min(540px,calc(100vw-24px))] max-h-[82vh] overflow-y-auto custom-scrollbar bg-white dark:bg-zinc-900 border border-[#E2E6EC] dark:border-zinc-800 rounded-2xl shadow-xl z-50 p-3 text-[#17202A] dark:text-zinc-100"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {/* Coluna 1: Rotinas de Loja */}
                      <div className="space-y-1">
                        <div className="px-2.5 pb-1.5 mb-1 border-b border-[#E2E6EC] dark:border-zinc-800">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5B6774] dark:text-zinc-400 block">Rotinas da loja</span>
                        </div>
                        {[
                          { id: 'daily', label: 'Resumo diário e almoços', desc: 'Presentes por turno e intervalos', icon: 'today' },
                          { id: 'cleaning', label: 'Limpeza da copa', desc: '1 responsável por dia', icon: 'cleaning_services' },
                          { id: 'patrol', label: 'Ronda da loja', desc: 'Abertura e fechamento', icon: 'local_police' },
                          { id: 'sections', label: 'Donos de seção', desc: 'Setores da quinzena', icon: 'category' },
                        ].map(item => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => { onViewChange(item.id as any); closeAllMenus(); }}
                            className={`w-full min-h-[38px] flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors text-left ${
                              currentView === item.id
                                ? 'bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 font-semibold border border-orange-200 dark:border-orange-800/60'
                                : 'text-[#17202A] dark:text-zinc-200 hover:bg-[#F7F8FA] dark:hover:bg-zinc-800'
                            }`}
                          >
                            <Icon name={item.icon} className="text-base text-[#5B6774] dark:text-zinc-400 shrink-0" />
                            <div className="flex flex-col min-w-0">
                              <span className="text-[13px] leading-tight truncate">{item.label}</span>
                              <span className="text-xs text-[#5B6774] dark:text-zinc-400 truncate">{item.desc}</span>
                            </div>
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => { onToggleNotes(); closeAllMenus(); }}
                          className={`w-full min-h-[38px] flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors text-left ${
                            showNotes
                              ? 'bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 font-semibold border border-orange-200 dark:border-orange-800/60'
                              : 'text-[#17202A] dark:text-zinc-200 hover:bg-[#F7F8FA] dark:hover:bg-zinc-800'
                          }`}
                        >
                          <Icon name="edit_note" className="text-base text-[#5B6774] dark:text-zinc-400 shrink-0" />
                          <div className="flex flex-col min-w-0">
                            <span className="text-[13px] leading-tight truncate">{showNotes ? 'Ocultar mural de recados' : 'Mural de recados'}</span>
                            <span className="text-xs text-[#5B6774] dark:text-zinc-400 truncate">Notas no rodapé da impressão</span>
                          </div>
                        </button>
                      </div>

                      {/* Coluna 2: Configurações, RH & Exportação Única */}
                      <div className="space-y-1">
                        <div className="px-2.5 pb-1.5 mb-1 border-b border-[#E2E6EC] dark:border-zinc-800">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5B6774] dark:text-zinc-400 block">Configurações e dados</span>
                        </div>
                        {[
                          { id: 'jornada', label: 'Parâmetros de jornada', desc: 'Turnos, almoços e domingos', icon: 'schedule' },
                          { id: 'feriados', label: 'Feriados da loja', desc: 'Nacionais, estaduais e municipais', icon: 'event_busy' },
                          { id: 'worked-holidays', label: 'Créditos de feriado (FF)', desc: 'Folgas compensatórias pendentes', icon: 'list_alt' },
                          { id: 'data', label: 'Dados, backup e senhas', desc: 'JSON, vendas e manutenção', icon: 'storage' },
                        ].map(item => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => { onViewChange(item.id as any); closeAllMenus(); }}
                            className={`w-full min-h-[38px] flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors text-left ${
                              currentView === item.id
                                ? 'bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 font-semibold border border-orange-200 dark:border-orange-800/60'
                                : 'text-[#17202A] dark:text-zinc-200 hover:bg-[#F7F8FA] dark:hover:bg-zinc-800'
                            }`}
                          >
                            <Icon name={item.icon} className="text-base text-[#5B6774] dark:text-zinc-400 shrink-0" />
                            <div className="flex flex-col min-w-0">
                              <span className="text-[13px] leading-tight truncate">{item.label}</span>
                              <span className="text-xs text-[#5B6774] dark:text-zinc-400 truncate">{item.desc}</span>
                            </div>
                          </button>
                        ))}
                        <div className="pt-1 mt-1 border-t border-[#E2E6EC] dark:border-zinc-800 flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => { onPrint(); closeAllMenus(); }}
                            className="flex-1 min-h-[36px] flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E2E6EC] dark:border-zinc-700 hover:bg-[#F7F8FA] dark:hover:bg-zinc-800 text-xs font-semibold text-[#17202A] dark:text-zinc-200 transition-colors"
                          >
                            <Icon name="print" className="text-sm text-[#5B6774]" />
                            <span>Imprimir / PDF</span>
                          </button>
                          {onExportCsv && (
                            <button
                              type="button"
                              onClick={() => { onExportCsv(); closeAllMenus(); }}
                              className="flex-1 min-h-[36px] flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E2E6EC] dark:border-zinc-700 hover:bg-[#F7F8FA] dark:hover:bg-zinc-800 text-xs font-semibold text-[#17202A] dark:text-zinc-200 transition-colors"
                            >
                              <Icon name="table_view" className="text-sm text-[#5B6774]" />
                              <span>Planilha CSV</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </nav>
          </div>
        )}

        {/* ============================================================== */}
        {/* BLOCO 3 (DIREITA): AÇÕES AGRUPADAS & FERRAMENTAS               */}
        {/* ============================================================== */}
        {isReadOnly ? (
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Indicador de Nuvem / Sync + Última Atualização */}
            <div
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200/50 dark:border-zinc-700/50 text-[11px] font-bold text-zinc-600 dark:text-zinc-300"
              title={syncStatus.lastSync ? `Última atualização: ${syncStatus.lastSync}` : `Sincronização Nuvem: ${syncStatus.state}`}
            >
              <div className={`w-2 h-2 rounded-full shrink-0 ${
                syncStatus.state === 'idle' || syncStatus.state === 'synced' ? 'bg-emerald-500' :
                syncStatus.state === 'syncing' ? 'bg-amber-500 animate-pulse' :
                syncStatus.state === 'error' ? 'bg-rose-500' : 'bg-zinc-400'
              }`} />
              {syncStatus.lastSync && (
                <span className="hidden md:inline tabular-nums whitespace-nowrap">
                  {syncStatus.lastSync}
                </span>
              )}
            </div>

            {/* Menu de Filtros (Colaborador) */}
            {renderFilterDropdown()}

            {/* Botão Acesso Gerencial (Admin) */}
            <button
              type="button"
              onClick={onSwitchRole}
              aria-label="Entrar com acesso gerencial de Administrador"
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 hover:bg-orange-50 hover:border-orange-300 dark:hover:bg-orange-950/40 text-zinc-700 dark:text-zinc-200 text-xs font-bold transition-all shadow-xs"
              title="Entrar com a senha de Administrador/Gerente da loja"
            >
              <Icon name="admin_panel_settings" className="text-sm text-orange-500 shrink-0" />
              <span className="hidden sm:inline">Acesso Gerencial</span>
              <span className="inline sm:hidden">Admin</span>
            </button>

            {/* Sair da Conta */}
            <button
              type="button"
              onClick={onLogout}
              aria-label="Sair da conta"
              className="flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50/60 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 text-xs font-bold hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-all shadow-xs"
              title="Sair do modo de visualização"
            >
              <Icon name="logout" className="text-sm shrink-0" />
              <span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1 sm:gap-1.5 lg:gap-2 shrink-0">
            {/* 0. BUSCA / COMANDO RÁPIDO (Ctrl+K — P3) */}
            {onOpenCommandPalette && (
              <button
                type="button"
                onClick={onOpenCommandPalette}
                aria-label="Busca e comando rápido (Ctrl+K)"
                title="Buscar colaborador, tela ou ação frequente (Atalho: Ctrl+K)"
                className="hidden md:inline-flex items-center gap-1.5 px-2.5 min-h-[34px] rounded-lg border border-[#E2E6EC] dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-[#F7F8FA] dark:hover:bg-zinc-800 text-[#5B6774] dark:text-zinc-300 text-xs font-medium transition-colors shrink-0"
              >
                <Icon name="search" className="text-sm shrink-0" />
                <span className="hidden 2xl:inline">Buscar</span>
                <kbd className="px-1.5 py-0.5 rounded bg-[#F1F4F8] dark:bg-zinc-800 border border-[#E2E6EC] dark:border-zinc-700 text-[11px] font-mono font-semibold text-[#17202A] dark:text-zinc-200">
                  Ctrl+K
                </kbd>
              </button>
            )}

            {/* 1. GRUPO AUDITORIA & ALERTAS (Fonte única de contagem, sem animação contínua) */}
            {((isValidated && onOpenDiffModal && diffCount > 0) || (onOpenInconsistencyModal && inconsistencyCount > 0)) && (
              <div className="hidden sm:inline-flex items-center rounded-lg border border-[#E2E6EC] dark:border-zinc-800 bg-[#F7F8FA] dark:bg-zinc-800/80 p-0.5 shrink-0">
                {onOpenInconsistencyModal && inconsistencyCount > 0 && (
                  <button
                    type="button"
                    onClick={onOpenInconsistencyModal}
                    aria-label={`${inconsistencyCount} alerta${inconsistencyCount === 1 ? '' : 's'} de inconsistência CLT`}
                    className="flex items-center gap-1 px-2.5 min-h-[34px] rounded-md bg-red-600 hover:bg-red-700 text-white font-semibold text-[11px] tabular-nums uppercase tracking-wider transition-colors"
                    title={`Central de Alertas: ${inconsistencyCount} inconformidade${inconsistencyCount === 1 ? '' : 's'} detectada${inconsistencyCount === 1 ? '' : 's'} na escala`}
                  >
                    <Icon name="warning" className="text-xs shrink-0" />
                    <span className="font-bold">{inconsistencyCount}</span>
                    <span className="hidden 2xl:inline">{inconsistencyCount === 1 ? 'Alerta' : 'Alertas'}</span>
                  </button>
                )}

                {isValidated && onOpenDiffModal && diffCount > 0 && (
                  <button
                    type="button"
                    onClick={onOpenDiffModal}
                    aria-label={`${diffCount} divergência${diffCount === 1 ? '' : 's'} pós-oficialização`}
                    className={`flex items-center gap-1 px-2.5 min-h-[34px] rounded-md bg-amber-600 hover:bg-amber-700 text-white font-semibold text-[11px] tabular-nums uppercase tracking-wider transition-colors ${
                      onOpenInconsistencyModal && inconsistencyCount > 0 ? 'ml-0.5' : ''
                    }`}
                    title={`Alterações após oficializar: ${diffCount} mudança${diffCount === 1 ? '' : 's'} em relação à escala publicada`}
                  >
                    <Icon name="difference" className="text-xs shrink-0" />
                    <span className="font-bold">{diffCount}</span>
                    <span className="hidden 2xl:inline">{diffCount === 1 ? 'Mudança' : 'Mudanças'}</span>
                  </button>
                )}
              </div>
            )}

            {/* 2. GRUPO VISUALIZAÇÃO & FILTROS (Filtros da Grade) */}
            <div className="hidden lg:inline-flex items-center rounded-lg border border-[#E2E6EC] dark:border-zinc-800 bg-white dark:bg-zinc-900 p-0.5 shrink-0">
              {renderFilterDropdown(true)}
            </div>

            {/* GRUPO DESFAZER / REFAZER COM ATALHOS VISÍVEIS (Ctrl+Z / Ctrl+Y) */}
            {!isReadOnly && (onUndo || onRedo) && (
              <div 
                className="hidden sm:inline-flex items-center rounded-lg border border-[#E2E6EC] dark:border-zinc-800 bg-white dark:bg-zinc-900 p-0.5 shrink-0"
                role="group"
                aria-label="Histórico de alterações da escala"
              >
                <button
                  type="button"
                  onClick={onUndo}
                  disabled={!canUndo}
                  aria-label={canUndo ? `Desfazer: ${lastUndoDescription || 'última alteração'} (Ctrl+Z)` : 'Nada para desfazer (Ctrl+Z)'}
                  title={canUndo ? `Desfazer: ${lastUndoDescription || 'última alteração'} (Atalho: Ctrl+Z)` : 'Nada para desfazer (Atalho: Ctrl+Z)'}
                  className={`flex items-center gap-1 px-2 min-h-[32px] rounded-md text-xs font-medium transition-colors ${
                    canUndo 
                      ? 'text-[#17202A] dark:text-zinc-200 hover:bg-[#F7F8FA] dark:hover:bg-zinc-800' 
                      : 'text-zinc-300 dark:text-zinc-700 cursor-not-allowed opacity-50'
                  }`}
                >
                  <Icon name="undo" className="text-sm shrink-0" />
                  <span className="hidden min-[1520px]:inline text-[11px] font-mono text-[#5B6774] dark:text-zinc-400">Ctrl+Z</span>
                  <span className="sr-only">Desfazer</span>
                </button>
                <div className="w-[1px] h-4 bg-[#E2E6EC] dark:bg-zinc-800 mx-0.5" />
                <button
                  type="button"
                  onClick={onRedo}
                  disabled={!canRedo}
                  aria-label={canRedo ? `Refazer: ${lastRedoDescription || 'alteração'} (Ctrl+Y)` : 'Nada para refazer (Ctrl+Y)'}
                  title={canRedo ? `Refazer: ${lastRedoDescription || 'alteração'} (Atalho: Ctrl+Y)` : 'Nada para refazer (Atalho: Ctrl+Y)'}
                  className={`flex items-center gap-1 px-2 min-h-[32px] rounded-md text-xs font-medium transition-colors ${
                    canRedo 
                      ? 'text-[#17202A] dark:text-zinc-200 hover:bg-[#F7F8FA] dark:hover:bg-zinc-800' 
                      : 'text-zinc-300 dark:text-zinc-700 cursor-not-allowed opacity-50'
                  }`}
                >
                  <Icon name="redo" className="text-sm shrink-0" />
                  <span className="sr-only">Refazer</span>
                </button>
              </div>
            )}

            {/* 3. SALVAR MANUAL COM ATALHO CTRL+S */}
            {onManualSave && (
              <button
                type="button"
                onClick={onManualSave}
                disabled={isSaving || isCloudPending}
                aria-label={isSaving ? 'Salvando escala...' : isJustSaved ? 'Escala salva com sucesso' : 'Salvar escala agora (Atalho Ctrl+S)'}
                className={`tactile-press hidden sm:flex items-center gap-1 px-2.5 min-h-[34px] rounded-lg border font-bold text-[11px] sm:text-xs tabular-nums uppercase tracking-wider shadow-xs shrink-0 ${
                  isCloudPending
                    ? 'bg-zinc-100 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-400 dark:text-zinc-500 cursor-not-allowed'
                    : isJustSaved
                    ? 'bg-emerald-600 border-emerald-700 text-white shadow-emerald-500/30 animate-badge-pop official-sheen'
                    : isSaving
                    ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-800 text-indigo-600 dark:text-indigo-400 animate-pulse'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700 hover:scale-[1.02] shadow-emerald-500/20'
                }`}
                title={isCloudPending ? 'Aguarde o carregamento da nuvem concluir' : 'Salvar escala agora para garantir que as alterações sejam preservadas (Atalho: Ctrl+S)'}
              >
                <Icon 
                  name={isJustSaved ? 'check_circle' : isSaving ? 'sync' : 'save'} 
                  className={`text-xs sm:text-sm shrink-0 ${isSaving ? 'animate-spin' : ''}`} 
                />
                <span className="hidden xl:inline">
                  {isJustSaved ? 'Salvo!' : isSaving ? 'Salvando...' : 'Salvar'}
                </span>
                <span className="hidden min-[1440px]:inline text-[11px] sm:text-[11px] opacity-80 bg-black/25 px-1 py-0.5 rounded font-mono">
                  Ctrl+S
                </span>
              </button>
            )}

            {/* 4. PREPARAR ESCALA (Apenas ações reversíveis de planejamento — P4: separado de Oficializar) */}
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => {
                  const next = !showPrepareMenu;
                  closeAllMenus();
                  setShowPrepareMenu(next);
                }}
                aria-label="Menu Preparar Escala"
                className={`flex items-center gap-1.5 px-2.5 sm:px-3 min-h-[34px] rounded-lg text-[13px] font-semibold transition-colors ${
                  !isValidated
                    ? 'bg-orange-500 hover:bg-orange-600 text-white'
                    : showPrepareMenu
                    ? 'bg-zinc-800 text-white'
                    : 'bg-white dark:bg-zinc-900 hover:bg-[#F7F8FA] dark:hover:bg-zinc-800 text-[#17202A] dark:text-zinc-200 border border-[#E2E6EC] dark:border-zinc-700'
                }`}
                title="Preparar Escala: ferramentas reversíveis de geração, sorteio de domingos, folgas 5x2 e pré-definições"
              >
                <Icon name="auto_fix_high" className="text-sm shrink-0" />
                <span className="hidden xl:inline">Preparar</span>
                <Icon name={showPrepareMenu ? 'expand_less' : 'expand_more'} className="text-xs opacity-75 shrink-0" />
              </button>

              {showPrepareMenu && (
                <div 
                  onClick={(e) => e.stopPropagation()}
                  style={{ '--popover-origin': 'top right' } as React.CSSProperties}
                  className="animate-popover-origin absolute top-full right-0 mt-2 w-[min(320px,calc(100vw-24px))] bg-white dark:bg-zinc-900 border border-[#E2E6EC] dark:border-zinc-800 rounded-2xl shadow-xl z-50 p-2.5 flex flex-col gap-1.5 text-[#17202A] dark:text-zinc-100"
                >
                  <div className="px-2.5 py-1.5 border-b border-[#E2E6EC] dark:border-zinc-800">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5B6774] dark:text-zinc-400 block">
                      Planejamento reversível
                    </span>
                    <span className="text-xs text-[#5B6774] dark:text-zinc-400">
                      Todas as ações abaixo podem ser desfeitas com Ctrl+Z
                    </span>
                  </div>

                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        onCreateMonth();
                        closeAllMenus();
                      }}
                      className="w-full min-h-[40px] flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium text-[#17202A] dark:text-zinc-200 hover:bg-[#F7F8FA] dark:hover:bg-zinc-800 transition-colors text-left"
                    >
                      <Icon name="add_circle" className="text-base text-orange-500 shrink-0" />
                      <div className="flex flex-col min-w-0">
                        <span className="font-semibold text-[13px]">Gerar nova escala</span>
                        <span className="text-xs text-[#5B6774] dark:text-zinc-400">Sugestão inteligente 5x2 ou base limpa</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onSortearDomingo();
                        closeAllMenus();
                      }}
                      className="w-full min-h-[40px] flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium text-[#17202A] dark:text-zinc-200 hover:bg-[#F7F8FA] dark:hover:bg-zinc-800 transition-colors text-left"
                    >
                      <Icon name="casino" className="text-base text-[#5B6774] dark:text-zinc-400 shrink-0" />
                      <div className="flex flex-col min-w-0">
                        <span className="font-semibold text-[13px]">Sortear domingos</span>
                        <span className="text-xs text-[#5B6774] dark:text-zinc-400">Revezamento 1x1 com piso de equipe</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onApplyFolgas();
                        closeAllMenus();
                      }}
                      className="w-full min-h-[40px] flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium text-[#17202A] dark:text-zinc-200 hover:bg-[#F7F8FA] dark:hover:bg-zinc-800 transition-colors text-left"
                    >
                      <Icon name="event_available" className="text-base text-[#5B6774] dark:text-zinc-400 shrink-0" />
                      <div className="flex flex-col min-w-0">
                        <span className="font-semibold text-[13px]">Redistribuir folgas 5x2</span>
                        <span className="text-xs text-[#5B6774] dark:text-zinc-400">Respeita opções prioritárias da equipe</span>
                      </div>
                    </button>

                    {onOpenProtectedDaysModal && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenProtectedDaysModal();
                          closeAllMenus();
                        }}
                        className="w-full min-h-[40px] flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium text-[#17202A] dark:text-zinc-200 hover:bg-[#F7F8FA] dark:hover:bg-zinc-800 transition-colors text-left"
                      >
                        <Icon name="shield" className="text-base text-[#5B6774] dark:text-zinc-400 shrink-0" />
                        <div className="flex flex-col min-w-0">
                          <span className="font-semibold text-[13px]">Dias protegidos e picos</span>
                          <span className="text-xs text-[#5B6774] dark:text-zinc-400">Limitar folgas em datas de alta demanda</span>
                        </div>
                      </button>
                    )}

                    {(onOpenPresetModal || showActionsModal) && (
                      <button
                        type="button"
                        onClick={() => {
                          if (onOpenPresetModal) onOpenPresetModal();
                          else setShowActionsModal(true);
                          closeAllMenus();
                        }}
                        className="w-full min-h-[40px] flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium text-[#17202A] dark:text-zinc-200 hover:bg-[#F7F8FA] dark:hover:bg-zinc-800 transition-colors text-left"
                      >
                        <Icon name="tune" className="text-base text-[#5B6774] dark:text-zinc-400 shrink-0" />
                        <div className="flex flex-col min-w-0">
                          <span className="font-semibold text-[13px]">Aplicar pré-definições</span>
                          <span className="text-xs text-[#5B6774] dark:text-zinc-400">Atualizar horários ou folgas por pessoa</span>
                        </div>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* 5. Menu do Usuário & Perfil */}
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => {
                  const next = !showProfileMenu;
                  closeAllMenus();
                  setShowProfileMenu(next);
                }}
                className="flex items-center gap-1.5 p-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-all border border-zinc-200 dark:border-zinc-700 shrink-0"
                title="Conta e Sessão"
              >
                <div className="w-6 h-6 rounded-lg bg-orange-500 text-white flex items-center justify-center font-black text-[11px] uppercase shadow-sm shrink-0">
                  RH
                </div>
                <Icon name="expand_more" className="text-xs text-zinc-400 shrink-0" />
              </button>

              {showProfileMenu && (
                <div 
                  onClick={(e) => e.stopPropagation()}
                  className="absolute top-full right-0 mt-2 w-52 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-2xl z-50 p-1.5 animate-in fade-in slide-in-from-top-1 duration-200"
                >
                  <div className="px-3 py-2 border-b border-zinc-100 dark:border-zinc-800 mb-1">
                    <span className="block text-xs font-black uppercase text-zinc-800 dark:text-zinc-200">Gestão Loja</span>
                    <span className="block text-[11px] font-bold text-zinc-400">{isReadOnly ? 'Visualizador' : 'Administrador'}</span>
                  </div>

                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onShowHelp();
                      setShowProfileMenu(false);
                    }}
                    className="w-full flex items-center gap-2.5 p-2 rounded-xl text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-all text-left"
                  >
                    <Icon name="badge" className="text-base text-orange-500" />
                    <span>Guia de Funções (Correlatas)</span>
                  </button>

                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onSwitchRole();
                      setShowProfileMenu(false);
                    }}
                    className="w-full flex items-center gap-2.5 p-2 rounded-xl text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-all text-left"
                  >
                    <Icon name="swap_horiz" className="text-base text-zinc-400" />
                    <span>{isReadOnly ? 'Entrar como Admin' : 'Modo Visualizador'}</span>
                  </button>

                  <div className="h-px bg-zinc-100 dark:bg-zinc-800 my-1" />

                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onLogout();
                      setShowProfileMenu(false);
                    }}
                    className="w-full flex items-center gap-2.5 p-2 rounded-xl text-xs font-black uppercase text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-all text-left"
                  >
                    <Icon name="logout" className="text-base text-rose-500" />
                    <span>Sair da Conta</span>
                  </button>
                </div>
              )}
            </div>

            {/* 8. Mobile Alerts Trigger (< lg) */}
            <div className="flex items-center gap-1.5 lg:hidden">
              {isValidated && onOpenDiffModal && diffCount > 0 && (
                <button
                  type="button"
                  onClick={onOpenDiffModal}
                  className="flex items-center gap-1 px-2 py-1 rounded-xl bg-amber-500 text-white font-black text-[11px] shadow-sm"
                  title="Divergências pós-oficialização"
                >
                  <Icon name="difference" className="text-xs" />
                  <span>{diffCount}</span>
                </button>
              )}

              {onOpenInconsistencyModal && inconsistencyCount > 0 && (
                <button
                  type="button"
                  onClick={onOpenInconsistencyModal}
                  className="flex items-center gap-1 px-2 py-1 rounded-xl bg-rose-500 text-white font-black text-[11px] shadow-sm animate-pulse"
                  title="Alertas CLT"
                >
                  <Icon name="warning" className="text-xs" />
                  <span>{inconsistencyCount}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowMobileMenu(!showMobileMenu)}
                className="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-all active:scale-95"
                title="Menu da Loja"
              >
                <Icon name={showMobileMenu ? 'close' : 'menu'} className="text-lg" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Mobile Navigation Drawer Overlay - Apenas Gestão */}
      {!isReadOnly && showMobileMenu && (
        <div className="lg:hidden fixed inset-0 z-[60] bg-zinc-950/60 backdrop-blur-sm animate-fade-in flex flex-col justify-end">
          <div className="bg-white dark:bg-zinc-900 rounded-t-3xl p-5 border-t border-zinc-200 dark:border-zinc-800 max-h-[85vh] overflow-y-auto space-y-4 custom-scrollbar">
            {/* Handle */}
            <div className="w-12 h-1.5 bg-zinc-300 dark:bg-zinc-700 rounded-full mx-auto -mt-1 mb-2" />

            {/* Header */}
            <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3">
              <div>
                <span className="text-base font-black text-zinc-900 dark:text-zinc-100 uppercase tracking-tight block">
                  {isReadOnly ? 'Painel do Colaborador' : 'Menu Operacional'}
                </span>
                <span className="text-[11px] font-bold text-zinc-400">
                  {isReadOnly ? 'Consulta rápida da escala' : 'Gestão de equipe e rotinas'}
                </span>
              </div>
              <button 
                onClick={() => setShowMobileMenu(false)} 
                className="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-500 hover:text-zinc-800"
              >
                <Icon name="close" className="text-lg" />
              </button>
            </div>

            {isReadOnly ? (
              <div className="space-y-2 pt-1">
                <button
                  onClick={() => {
                    onViewChange('grid');
                    setShowMobileMenu(false);
                  }}
                  className="w-full p-3 rounded-2xl bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-800 text-orange-700 dark:text-orange-300 flex items-center gap-3 text-xs font-black uppercase shadow-xs"
                >
                  <Icon name="calendar_month" className="text-lg text-orange-500" />
                  <span>Ver Grade da Escala</span>
                </button>

                <button
                  onClick={() => {
                    onViewChange('requests');
                    setShowMobileMenu(false);
                  }}
                  className="w-full p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 flex items-center gap-3 text-xs font-black uppercase"
                >
                  <Icon name="assignment" className="text-lg text-zinc-400" />
                  <span>Minhas Solicitações de Folga</span>
                </button>

                <button
                  onClick={() => {
                    onViewChange('feriados');
                    setShowMobileMenu(false);
                  }}
                  className="w-full p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 flex items-center gap-3 text-xs font-black uppercase"
                >
                  <Icon name="event_busy" className="text-lg text-zinc-400" />
                  <span>Feriados da Loja</span>
                </button>

                <button
                  onClick={() => {
                    onShowHelp();
                    setShowMobileMenu(false);
                  }}
                  className="w-full p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 flex items-center gap-3 text-xs font-black uppercase"
                >
                  <Icon name="info" className="text-lg text-zinc-400" />
                  <span>Manual & Regras</span>
                </button>

                <button
                  onClick={() => {
                    onSwitchRole();
                    setShowMobileMenu(false);
                  }}
                  className="w-full p-3.5 rounded-2xl bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 flex items-center gap-3 text-xs font-black uppercase shadow-sm mt-3"
                >
                  <div className="p-1.5 rounded-xl bg-orange-100 dark:bg-orange-950 text-orange-600">
                    <Icon name="admin_panel_settings" className="text-base" />
                  </div>
                  <div className="flex flex-col text-left">
                    <span>Acesso Gerencial</span>
                    <span className="text-[11px] font-normal text-zinc-400 lowercase">entrar como administrador</span>
                  </div>
                </button>
              </div>
            ) : (
              <div className="space-y-4 pt-1">
                {/* Destaque: Salvar Escala & Status Oficial */}
                <div className="space-y-2 bg-zinc-50 dark:bg-zinc-800/60 p-3 rounded-2xl border border-zinc-200/80 dark:border-zinc-700/80">
                  {onManualSave && (
                    <button
                      onClick={() => {
                        onManualSave();
                        setShowMobileMenu(false);
                      }}
                      disabled={isSaving}
                      className={`w-full p-3 rounded-xl flex items-center justify-center gap-2 text-xs font-black uppercase shadow-md transition-all ${
                        isJustSaved
                          ? 'bg-emerald-600 text-white'
                          : isSaving
                          ? 'bg-indigo-600 text-white animate-pulse'
                          : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      }`}
                    >
                      <Icon name={isJustSaved ? 'check_circle' : isSaving ? 'sync' : 'save'} className={`text-base ${isSaving ? 'animate-spin' : ''}`} />
                      <span>{isJustSaved ? 'Escala Salva com Sucesso!' : isSaving ? 'Salvando...' : 'Salvar Escala Agora'}</span>
                    </button>
                  )}

                  {/* Ações Rápidas: Desfazer e Refazer */}
                  {(onUndo || onRedo) && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (onUndo) onUndo();
                          setShowMobileMenu(false);
                        }}
                        disabled={!canUndo}
                        className={`p-2.5 rounded-xl border flex items-center justify-center gap-1.5 text-xs font-bold transition-all ${
                          canUndo
                            ? 'bg-white dark:bg-zinc-800 text-zinc-800 dark:text-zinc-100 border-zinc-200 dark:border-zinc-700 active:scale-95 shadow-xs'
                            : 'opacity-40 cursor-not-allowed border-dashed border-zinc-300 dark:border-zinc-700 text-zinc-400'
                        }`}
                        title={canUndo ? `Desfazer: ${lastUndoDescription || 'última alteração'}` : 'Nada para desfazer'}
                      >
                        <Icon name="undo" className="text-base text-amber-500" />
                        <span>Desfazer</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (onRedo) onRedo();
                          setShowMobileMenu(false);
                        }}
                        disabled={!canRedo}
                        className={`p-2.5 rounded-xl border flex items-center justify-center gap-1.5 text-xs font-bold transition-all ${
                          canRedo
                            ? 'bg-white dark:bg-zinc-800 text-zinc-800 dark:text-zinc-100 border-zinc-200 dark:border-zinc-700 active:scale-95 shadow-xs'
                            : 'opacity-40 cursor-not-allowed border-dashed border-zinc-300 dark:border-zinc-700 text-zinc-400'
                        }`}
                        title={canRedo ? `Refazer: ${lastRedoDescription || 'alteração'}` : 'Nada para refazer'}
                      >
                        <Icon name="redo" className="text-base text-blue-500" />
                        <span>Refazer</span>
                      </button>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs font-bold text-zinc-600 dark:text-zinc-300">Status da Escala:</span>
                    {isCloudPending ? (
                      <div
                        aria-hidden="true"
                        className="w-28 h-7 rounded-xl bg-zinc-200 dark:bg-zinc-800 animate-pulse"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={onToggleValidation}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1 border shadow-xs ${
                          isValidated
                            ? 'bg-emerald-500 text-white border-emerald-600'
                            : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border-amber-300 dark:border-amber-700'
                        }`}
                      >
                        <Icon name={isValidated ? 'verified' : 'pending_actions'} className="text-xs" />
                        <span>{isValidated ? 'Oficializada' : 'Modo Rascunho'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* 1. Modos de Visão & Solicitações */}
                <div className="space-y-2">
                  <span className="text-[11px] font-black uppercase text-orange-600 dark:text-orange-400 tracking-wider block px-1">
                    Visão & Solicitações
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => {
                        onViewChange('grid');
                        setShowMobileMenu(false);
                      }}
                      className={`p-2.5 rounded-xl border flex items-center gap-2 text-xs font-bold text-left ${
                        currentView === 'grid'
                          ? 'bg-orange-500 text-white border-orange-600'
                          : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700/80'
                      }`}
                    >
                      <Icon name="grid_view" className="text-sm shrink-0" />
                      <span className="truncate">Grade Mensal</span>
                    </button>

                    <button
                      onClick={() => {
                        onViewChange('analysis');
                        setShowMobileMenu(false);
                      }}
                      className={`p-2.5 rounded-xl border flex items-center gap-2 text-xs font-bold text-left ${
                        currentView === 'analysis'
                          ? 'bg-orange-500 text-white border-orange-600'
                          : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700/80'
                      }`}
                    >
                      <Icon name="insights" className="text-sm shrink-0" />
                      <span className="truncate">Visão Detalhada</span>
                    </button>

                    <button
                      onClick={() => {
                        onViewChange('requests');
                        setShowMobileMenu(false);
                      }}
                      className={`col-span-2 p-2.5 rounded-xl border flex items-center justify-between text-xs font-bold text-left ${
                        currentView === 'requests'
                          ? 'bg-orange-500 text-white border-orange-600'
                          : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700/80'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Icon name="assignment" className="text-sm shrink-0" />
                        <span>Solicitações da Equipe</span>
                      </div>
                      {pendingRequestsCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black">
                          {pendingRequestsCount}
                        </span>
                      )}
                    </button>
                  </div>
                </div>

                {/* 2. Preparar Escala (Planejamento da Nova Escala) */}
                <div className="space-y-2">
                  <span className="text-[11px] font-black uppercase text-amber-600 dark:text-amber-400 tracking-wider block px-1">
                    Preparar Escala (Planejamento)
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => {
                        setShowMobileMenu(false);
                        onCreateMonth();
                      }}
                      className="p-2.5 rounded-xl bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-800 text-orange-700 dark:text-orange-300 flex items-center gap-2 text-xs font-black uppercase text-left shadow-xs"
                    >
                      <Icon name="add_circle" className="text-sm text-orange-500 shrink-0" />
                      <span className="truncate">Gerar Mês</span>
                    </button>

                    <button
                      onClick={() => {
                        setShowMobileMenu(false);
                        onSortearDomingo();
                      }}
                      className="p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700/80 text-zinc-700 dark:text-zinc-200 flex items-center gap-2 text-xs font-bold text-left"
                    >
                      <Icon name="casino" className="text-sm text-amber-500 shrink-0" />
                      <span className="truncate">Sortear Domingos</span>
                    </button>

                    <button
                      onClick={() => {
                        setShowMobileMenu(false);
                        onApplyFolgas();
                      }}
                      className="p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700/80 text-zinc-700 dark:text-zinc-200 flex items-center gap-2 text-xs font-bold text-left"
                    >
                      <Icon name="event_available" className="text-sm text-emerald-500 shrink-0" />
                      <span className="truncate">Folgas 5x2</span>
                    </button>

                    {onOpenProtectedDaysModal && (
                      <button
                        onClick={() => {
                          setShowMobileMenu(false);
                          onOpenProtectedDaysModal();
                        }}
                        className="p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700/80 text-zinc-700 dark:text-zinc-200 flex items-center gap-2 text-xs font-bold text-left"
                      >
                        <Icon name="shield" className="text-sm text-amber-500 shrink-0" />
                        <span className="truncate">Dias Protegidos</span>
                      </button>
                    )}

                    {(onOpenPresetModal || showActionsModal) && (
                      <button
                        onClick={() => {
                          setShowMobileMenu(false);
                          if (onOpenPresetModal) onOpenPresetModal();
                          else setShowActionsModal(true);
                        }}
                        className="col-span-2 p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700/80 text-zinc-700 dark:text-zinc-200 flex items-center gap-2 text-xs font-bold text-left"
                      >
                        <Icon name="tune" className="text-sm text-purple-500 shrink-0" />
                        <span className="truncate">Aplicar Presets (Horários/Folgas/Geral)</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* 3. Rotinas de Loja (Operação Diária) */}
                <div className="space-y-2">
                  <span className="text-[11px] font-black uppercase text-zinc-500 dark:text-zinc-400 tracking-wider block px-1">
                    Rotinas de Loja (Operação)
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => {
                        onViewChange('daily');
                        setShowMobileMenu(false);
                      }}
                      className={`p-2.5 rounded-xl border flex items-center gap-2 text-xs font-bold text-left ${
                        currentView === 'daily'
                          ? 'bg-orange-500 text-white border-orange-600'
                          : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700/80'
                      }`}
                    >
                      <Icon name="today" className="text-sm shrink-0" />
                      <span className="truncate">Resumo do Dia</span>
                    </button>

                    <button
                      onClick={() => {
                        onViewChange('cleaning');
                        setShowMobileMenu(false);
                      }}
                      className={`p-2.5 rounded-xl border flex items-center gap-2 text-xs font-bold text-left ${
                        currentView === 'cleaning'
                          ? 'bg-orange-500 text-white border-orange-600'
                          : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700/80'
                      }`}
                    >
                      <Icon name="cleaning_services" className="text-sm shrink-0" />
                      <span className="truncate">Limpeza Copa</span>
                    </button>

                    <button
                      onClick={() => {
                        onViewChange('patrol');
                        setShowMobileMenu(false);
                      }}
                      className={`p-2.5 rounded-xl border flex items-center gap-2 text-xs font-bold text-left ${
                        currentView === 'patrol'
                          ? 'bg-orange-500 text-white border-orange-600'
                          : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700/80'
                      }`}
                    >
                      <Icon name="local_police" className="text-sm shrink-0" />
                      <span className="truncate">Ronda da Loja</span>
                    </button>

                    <button
                      onClick={() => {
                        onViewChange('sections');
                        setShowMobileMenu(false);
                      }}
                      className={`p-2.5 rounded-xl border flex items-center gap-2 text-xs font-bold text-left ${
                        currentView === 'sections'
                          ? 'bg-orange-500 text-white border-orange-600'
                          : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700/80'
                      }`}
                    >
                      <Icon name="category" className="text-sm shrink-0" />
                      <span className="truncate">Donos de Seção</span>
                    </button>

                    <button
                      onClick={() => {
                        onToggleNotes();
                        setShowMobileMenu(false);
                      }}
                      className={`col-span-2 p-2.5 rounded-xl border flex items-center gap-2 text-xs font-bold text-left ${
                        showNotes
                          ? 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 border-indigo-200'
                          : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700/80'
                      }`}
                    >
                      <Icon name="edit_note" className="text-sm text-indigo-500 shrink-0" />
                      <span className="truncate">{showNotes ? 'Ocultar Mural de Recados' : 'Exibir Mural de Recados'}</span>
                    </button>
                  </div>
                </div>

                {/* 4. Compartilhar & Exportar */}
                <div className="space-y-2">
                  <span className="text-[11px] font-black uppercase text-emerald-600 dark:text-emerald-400 tracking-wider block px-1">
                    Compartilhar & Exportar
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => {
                        onShareWhatsApp();
                        setShowMobileMenu(false);
                      }}
                      className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 flex items-center gap-2 text-xs font-bold text-left shadow-xs"
                    >
                      <Icon name="chat" className="text-sm text-emerald-600 shrink-0" />
                      <span className="truncate">WhatsApp Dia</span>
                    </button>

                    <button
                      onClick={() => {
                        onShareApoioWhatsApp();
                        setShowMobileMenu(false);
                      }}
                      className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 flex items-center gap-2 text-xs font-bold text-left shadow-xs"
                    >
                      <Icon name="assignment" className="text-sm text-blue-600 shrink-0" />
                      <span className="truncate">WhatsApp Apoio</span>
                    </button>

                    <button
                      onClick={() => {
                        onPrint();
                        setShowMobileMenu(false);
                      }}
                      className="p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700/80 text-zinc-700 dark:text-zinc-200 flex items-center gap-2 text-xs font-bold text-left"
                    >
                      <Icon name="print" className="text-sm text-rose-500 shrink-0" />
                      <span className="truncate">Imprimir PDF</span>
                    </button>

                    {onExportCsv && (
                      <button
                        onClick={() => {
                          onExportCsv();
                          setShowMobileMenu(false);
                        }}
                        className="p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700/80 text-zinc-700 dark:text-zinc-200 flex items-center gap-2 text-xs font-bold text-left"
                      >
                        <Icon name="table_view" className="text-sm text-zinc-500 shrink-0" />
                        <span className="truncate">Planilha (CSV)</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* 5. Gestão & Cadastros */}
                <div className="space-y-2">
                  <span className="text-[11px] font-black uppercase text-purple-600 dark:text-purple-400 tracking-wider block px-1">
                    Gestão & Cadastros
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => {
                        onViewChange('team');
                        setShowMobileMenu(false);
                      }}
                      className={`p-2.5 rounded-xl border flex items-center gap-2 text-xs font-bold text-left ${
                        currentView === 'team'
                          ? 'bg-orange-500 text-white border-orange-600'
                          : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700/80'
                      }`}
                    >
                      <Icon name="groups" className="text-sm shrink-0" />
                      <span className="truncate">Equipe</span>
                    </button>

                    <button
                      onClick={() => {
                        onViewChange('jornada');
                        setShowMobileMenu(false);
                      }}
                      className={`p-2.5 rounded-xl border flex items-center gap-2 text-xs font-bold text-left ${
                        currentView === 'jornada'
                          ? 'bg-orange-500 text-white border-orange-600'
                          : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700/80'
                      }`}
                    >
                      <Icon name="schedule" className="text-sm shrink-0" />
                      <span className="truncate">Parâm. Jornada</span>
                    </button>

                    <button
                      onClick={() => {
                        onViewChange('feriados');
                        setShowMobileMenu(false);
                      }}
                      className={`p-2.5 rounded-xl border flex items-center gap-2 text-xs font-bold text-left ${
                        currentView === 'feriados'
                          ? 'bg-orange-500 text-white border-orange-600'
                          : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700/80'
                      }`}
                    >
                      <Icon name="event_busy" className="text-sm shrink-0" />
                      <span className="truncate">Feriados</span>
                    </button>

                    <button
                      onClick={() => {
                        onViewChange('worked-holidays');
                        setShowMobileMenu(false);
                      }}
                      className={`p-2.5 rounded-xl border flex items-center gap-2 text-xs font-bold text-left ${
                        currentView === 'worked-holidays'
                          ? 'bg-orange-500 text-white border-orange-600'
                          : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700/80'
                      }`}
                    >
                      <Icon name="list_alt" className="text-sm shrink-0" />
                      <span className="truncate">Folgas Feriado</span>
                    </button>

                    <button
                      onClick={() => {
                        onViewChange('data');
                        setShowMobileMenu(false);
                      }}
                      className={`col-span-2 p-2.5 rounded-xl border flex items-center gap-2 text-xs font-bold text-left ${
                        currentView === 'data'
                          ? 'bg-orange-500 text-white border-orange-600'
                          : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200/80 dark:border-zinc-700/80'
                      }`}
                    >
                      <Icon name="storage" className="text-sm shrink-0" />
                      <span className="truncate">Banco de Dados & Backup</span>
                    </button>
                  </div>
                </div>

                {/* Sessão */}
                <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-2">
                  <button
                    onClick={() => {
                      onSwitchRole();
                      setShowMobileMenu(false);
                    }}
                    className="w-full p-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 font-bold text-xs flex items-center justify-center gap-2"
                  >
                    <Icon name="visibility" className="text-base text-zinc-400" />
                    <span>Alternar para Modo Colaborador</span>
                  </button>

                  <button
                    onClick={() => {
                      onLogout();
                      setShowMobileMenu(false);
                    }}
                    className="w-full p-2.5 rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-bold text-xs flex items-center justify-center gap-2"
                  >
                    <Icon name="logout" className="text-base text-rose-500" />
                    <span>Sair da Conta</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal de Ações & Opções da Escala (Sem sobreposição falha sobre a grade) */}
      <ActionsOptionsModal
        isOpen={showActionsModal}
        onClose={() => setShowActionsModal(false)}
        currentMY={currentMY}
        isEditable={isEditable}
        onToggleEdit={onToggleEdit}
        allowRetroactive={allowRetroactive}
        onToggleRetroactive={onToggleRetroactive}
        onCreateMonth={onCreateMonth}
        onOpenPresetModal={onOpenPresetModal}
        onApplyFolgas={onApplyFolgas}
        onSortearDomingo={onSortearDomingo}
        onDistributePositions={onDistributePositions}
        tacticalDisplayMode={tacticalDisplayMode}
        onToggleTacticalDisplayMode={onToggleTacticalDisplayMode}
        onExportCsv={onExportCsv}
      />
    </header>
  );
};
