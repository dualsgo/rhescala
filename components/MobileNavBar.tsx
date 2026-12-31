import React, { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';

interface MobileNavBarProps {
  currentView: string;
  onViewChange: (view: any) => void;
  pendingRequestsCount?: number;
  inconsistencyCount?: number;
  onOpenMenu: () => void;
  onGoToToday: () => void;
  isReadOnly?: boolean;
  viewerModeType?: 'personal' | 'grid';
  onToggleViewerMode?: () => void;
}

type ShortcutSection = 'grid' | 'today' | 'requests' | 'analysis' | null;

export const MobileNavBar: React.FC<MobileNavBarProps> = ({
  currentView,
  onViewChange,
  pendingRequestsCount = 0,
  inconsistencyCount = 0,
  onOpenMenu,
  onGoToToday,
  isReadOnly = false,
  viewerModeType = 'personal',
  onToggleViewerMode,
}) => {
  const [isCompact, setIsCompact] = useState(false);
  const [isHidden, setIsHidden] = useState(false);
  const [isActionMenuOpen, setIsActionMenuOpen] = useState(false);
  const [activeShortcut, setActiveShortcut] = useState<ShortcutSection>(null);
  const [tappedTab, setTappedTab] = useState<string | null>(null);

  const lastScrollTopRef = useRef(0);
  const longPressTimerRef = useRef<number | null>(null);
  const didLongPressRef = useRef(false);

  const isEscalaActive = currentView === 'grid';
  const isRequestsActive = currentView === 'requests';
  const isAnalysisActive = currentView === 'analysis';

  // Encolhe ao rolar + barra some ao rolar para baixo e volta ao rolar para cima
  useEffect(() => {
    const mainEl = document.querySelector('main');
    const target: EventTarget = mainEl || window;

    const handleScroll = () => {
      const currentTop = mainEl ? mainEl.scrollTop : window.scrollY;
      const delta = currentTop - lastScrollTopRef.current;

      setIsCompact(currentTop > 36);

      if (currentTop <= 24) {
        setIsHidden(false);
      } else if (delta > 16 && currentTop > 120 && !isActionMenuOpen && !activeShortcut) {
        setIsHidden(true);
      } else if (delta < -8) {
        setIsHidden(false);
      }

      lastScrollTopRef.current = currentTop;
    };

    target.addEventListener('scroll', handleScroll, { passive: true });
    return () => target.removeEventListener('scroll', handleScroll);
  }, [isActionMenuOpen, activeShortcut]);

  // Fechar menus com Escape
  useEffect(() => {
    if (!isActionMenuOpen && !activeShortcut) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsActionMenuOpen(false);
        setActiveShortcut(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActionMenuOpen, activeShortcut]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    };
  }, []);

  if (isReadOnly && viewerModeType === 'personal') {
    return null;
  }

  const triggerTabPop = (id: string) => {
    setTappedTab(id);
    window.setTimeout(() => {
      setTappedTab(prev => (prev === id ? null : prev));
    }, 200);
  };

  const startLongPress = (section: ShortcutSection) => {
    if (isReadOnly || !section) return;
    didLongPressRef.current = false;
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      didLongPressRef.current = true;
      setIsActionMenuOpen(false);
      setIsHidden(false);
      setActiveShortcut(section);
    }, 420);
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const shortcutOptions: Record<Exclude<ShortcutSection, null>, { title: string; items: { label: string; icon: string; action: () => void }[] }> = {
    grid: {
      title: 'Atalhos de Escala',
      items: [
        { label: 'Grade Mensal', icon: 'calendar_month', action: () => onViewChange('grid') },
        { label: 'Equipe e Cadastros', icon: 'groups', action: () => onViewChange('team') },
        { label: 'Ir para Hoje', icon: 'today', action: onGoToToday },
      ],
    },
    today: {
      title: 'Atalhos de Hoje',
      items: [
        { label: 'Focar Dia de Hoje', icon: 'today', action: onGoToToday },
        { label: 'Limpeza da Copa', icon: 'cleaning_services', action: () => onViewChange('cleaning') },
        { label: 'Donos de Seção', icon: 'category', action: () => onViewChange('sections') },
      ],
    },
    requests: {
      title: 'Atalhos de Pedidos',
      items: [
        { label: 'Abrir Solicitações', icon: 'assignment', action: () => onViewChange('requests') },
        { label: 'Equipe e Atestados', icon: 'groups', action: () => onViewChange('team') },
      ],
    },
    analysis: {
      title: 'Atalhos de Análise',
      items: [
        { label: 'Painel Semanal', icon: 'insights', action: () => onViewChange('analysis') },
        { label: 'Feriados e Folgas', icon: 'event_busy', action: () => onViewChange('feriados') },
        { label: 'Parâmetros de Jornada', icon: 'schedule', action: () => onViewChange('jornada') },
      ],
    },
  };

  return (
    <>
      {(isActionMenuOpen || activeShortcut) && (
        <div
          aria-hidden="true"
          onClick={() => {
            setIsActionMenuOpen(false);
            setActiveShortcut(null);
          }}
          className="lg:hidden fixed inset-0 z-30 bg-zinc-950/25 animate-fade-in"
        />
      )}

      <div
        data-mobile-nav-pill="true"
        data-compact={isCompact ? 'true' : 'false'}
        data-hidden={isHidden ? 'true' : 'false'}
        className={`lg:hidden fixed left-3 right-3 z-40 flex flex-col items-center pointer-events-none transition-[transform,opacity] duration-[180ms] ${
          isHidden
            ? 'translate-y-[130%] opacity-0 ease-in'
            : 'translate-y-0 opacity-100 ease-out'
        }`}
        style={{ bottom: 'max(env(safe-area-inset-bottom), 0.75rem)' }}
      >
        {/* Menu de atalhos ao segurar uma aba (long-press) */}
        {activeShortcut && (
          <div
            role="menu"
            aria-label={shortcutOptions[activeShortcut].title}
            className="pointer-events-auto mb-2 w-full max-w-xs rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border)] shadow-xl p-2 animate-pill-menu-in"
          >
            <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-[var(--color-border)] mb-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--color-muted)]">
                {shortcutOptions[activeShortcut].title}
              </span>
              <button
                type="button"
                onClick={() => setActiveShortcut(null)}
                aria-label="Fechar atalhos"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[var(--color-muted)] hover:bg-[var(--color-surface-subtle)]"
              >
                <Icon name="close" className="text-sm" />
              </button>
            </div>
            <div className="flex flex-col gap-1">
              {shortcutOptions[activeShortcut].items.map(item => (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    item.action();
                    setActiveShortcut(null);
                  }}
                  className="min-h-[42px] px-3 rounded-xl flex items-center gap-2.5 text-xs font-semibold text-[var(--color-text)] hover:bg-[var(--color-surface-subtle)] transition-colors text-left"
                >
                  <Icon name={item.icon} className="text-base text-[var(--color-primary)] shrink-0" />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Botão que cresce e vira menu flutuante (ancorado na cápsula) */}
        {!isReadOnly && isActionMenuOpen && (
          <div
            role="menu"
            aria-label="Menu rápido de ações"
            data-testid="mobile-expanding-action-menu"
            className="pointer-events-auto mb-2 w-full max-w-sm rounded-3xl bg-[var(--color-surface)] border border-[var(--color-border)] shadow-2xl p-2.5 animate-pill-menu-in"
          >
            <div className="flex items-center justify-between px-2.5 pb-2 mb-1.5 border-b border-[var(--color-border)]">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--color-muted)]">
                Ações e Rotinas
              </span>
              <button
                type="button"
                onClick={() => setIsActionMenuOpen(false)}
                aria-label="Fechar menu rápido"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-[var(--color-muted)] hover:bg-[var(--color-surface-subtle)]"
              >
                <Icon name="close" className="text-base" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {[
                { label: 'Equipe', icon: 'groups', view: 'team' },
                { label: 'Limpeza', icon: 'cleaning_services', view: 'cleaning' },
                { label: 'Seções', icon: 'category', view: 'sections' },
                { label: 'Feriados', icon: 'event_busy', view: 'feriados' },
                { label: 'Jornada', icon: 'schedule', view: 'jornada' },
                { label: 'Dados', icon: 'storage', view: 'data' },
              ].map(item => (
                <button
                  key={item.view}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onViewChange(item.view);
                    setIsActionMenuOpen(false);
                  }}
                  className="min-h-[44px] px-3 rounded-2xl flex items-center gap-2 text-xs font-semibold text-[var(--color-text)] bg-[var(--color-surface-subtle)] hover:bg-zinc-200/80 dark:hover:bg-zinc-700/80 transition-colors text-left"
                >
                  <Icon name={item.icon} className="text-base text-[var(--color-primary)] shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setIsActionMenuOpen(false);
                onOpenMenu();
              }}
              className="mt-2 w-full min-h-[42px] px-3 rounded-2xl bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
            >
              <Icon name="menu" className="text-base" />
              <span>Abrir Menu Completo</span>
            </button>
          </div>
        )}

        {/* Pílula Flutuante Principal */}
        <nav
          aria-label="Navegação móvel inferior"
          className={`pointer-events-auto w-full ${
            isReadOnly ? 'max-w-[232px]' : 'max-w-md'
          } rounded-full bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md border border-[var(--color-border)] shadow-[0_10px_28px_-6px_rgba(23,32,42,0.22)] transition-[transform,opacity] duration-[180ms] ease-out ${
            isCompact ? 'px-2 py-1 scale-[0.96]' : 'px-2.5 py-1.5 scale-100'
          }`}
        >
          <div className={`grid ${isReadOnly ? 'grid-cols-2' : 'grid-cols-5'} items-center gap-1`}>
            {/* 1. Escala / Alternador Viewer */}
            <button
              type="button"
              onPointerDown={() => startLongPress('grid')}
              onPointerUp={cancelLongPress}
              onPointerLeave={cancelLongPress}
              onPointerCancel={cancelLongPress}
              onContextMenu={(e) => {
                if (!isReadOnly) {
                  e.preventDefault();
                  setActiveShortcut('grid');
                }
              }}
              onClick={() => {
                if (didLongPressRef.current) {
                  didLongPressRef.current = false;
                  return;
                }
                triggerTabPop('grid');
                setIsActionMenuOpen(false);
                setActiveShortcut(null);
                if (isReadOnly && onToggleViewerMode) {
                  onToggleViewerMode();
                } else {
                  onViewChange('grid');
                }
              }}
              className={`tactile-press min-h-[44px] min-w-[44px] flex flex-col items-center justify-center rounded-full relative transition-colors ${
                isEscalaActive
                  ? 'text-[var(--color-primary)] font-bold bg-orange-500/10'
                  : 'text-[var(--color-muted)] font-medium hover:text-[var(--color-text)]'
              }`}
              title={isReadOnly ? (viewerModeType === 'personal' ? 'Ver Grade da Loja' : 'Voltar para Meu Dia') : 'Ver Escala (segure para atalhos)'}
            >
              <div className={tappedTab === 'grid' ? 'animate-tab-icon-pop' : ''}>
                <Icon
                  name={isReadOnly ? (viewerModeType === 'personal' ? 'grid_view' : 'badge') : 'calendar_month'}
                  className="text-xl block"
                />
              </div>
              {!isCompact && (
                <span className="text-[11px] tracking-tight truncate leading-none mt-0.5">
                  {isReadOnly ? (viewerModeType === 'personal' ? 'Grade' : 'Meu Dia') : 'Escala'}
                </span>
              )}
            </button>

            {/* 2. Hoje */}
            <button
              type="button"
              onPointerDown={() => startLongPress('today')}
              onPointerUp={cancelLongPress}
              onPointerLeave={cancelLongPress}
              onPointerCancel={cancelLongPress}
              onContextMenu={(e) => {
                if (!isReadOnly) {
                  e.preventDefault();
                  setActiveShortcut('today');
                }
              }}
              onClick={() => {
                if (didLongPressRef.current) {
                  didLongPressRef.current = false;
                  return;
                }
                triggerTabPop('today');
                setIsActionMenuOpen(false);
                setActiveShortcut(null);
                onGoToToday();
              }}
              className="tactile-press min-h-[44px] min-w-[44px] flex flex-col items-center justify-center rounded-full text-[var(--color-text)] hover:bg-[var(--color-surface-subtle)] font-semibold transition-colors"
              title="Ver o dia de hoje (segure para atalhos)"
            >
              <div className={tappedTab === 'today' ? 'animate-tab-icon-pop' : ''}>
                <Icon name="today" className="text-xl text-[var(--color-primary)] block" />
              </div>
              {!isCompact && (
                <span className="text-[11px] tracking-tight truncate leading-none mt-0.5">Hoje</span>
              )}
            </button>

            {/* 3. Solicitações */}
            {!isReadOnly && (
              <button
                type="button"
                onPointerDown={() => startLongPress('requests')}
                onPointerUp={cancelLongPress}
                onPointerLeave={cancelLongPress}
                onPointerCancel={cancelLongPress}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setActiveShortcut('requests');
                }}
                onClick={() => {
                  if (didLongPressRef.current) {
                    didLongPressRef.current = false;
                    return;
                  }
                  triggerTabPop('requests');
                  setIsActionMenuOpen(false);
                  setActiveShortcut(null);
                  onViewChange('requests');
                }}
                className={`tactile-press min-h-[44px] min-w-[44px] flex flex-col items-center justify-center rounded-full relative transition-colors ${
                  isRequestsActive
                    ? 'text-[var(--color-primary)] font-bold bg-orange-500/10'
                    : 'text-[var(--color-muted)] font-medium hover:text-[var(--color-text)]'
                }`}
                title="Solicitações (segure para atalhos)"
              >
                <div className={`relative ${tappedTab === 'requests' ? 'animate-tab-icon-pop' : ''}`}>
                  <Icon name="assignment" className="text-xl block" />
                  {pendingRequestsCount > 0 && (
                    <span className="absolute -top-1.5 -right-2 px-1.5 py-0.5 rounded-full bg-[var(--color-primary)] text-white text-[11px] font-bold leading-none tabular-nums">
                      {pendingRequestsCount > 9 ? '9+' : pendingRequestsCount}
                    </span>
                  )}
                </div>
                {!isCompact && (
                  <span className="text-[11px] tracking-tight truncate leading-none mt-0.5">Pedidos</span>
                )}
              </button>
            )}

            {/* 4. Análise */}
            {!isReadOnly && (
              <button
                type="button"
                onPointerDown={() => startLongPress('analysis')}
                onPointerUp={cancelLongPress}
                onPointerLeave={cancelLongPress}
                onPointerCancel={cancelLongPress}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setActiveShortcut('analysis');
                }}
                onClick={() => {
                  if (didLongPressRef.current) {
                    didLongPressRef.current = false;
                    return;
                  }
                  triggerTabPop('analysis');
                  setIsActionMenuOpen(false);
                  setActiveShortcut(null);
                  onViewChange('analysis');
                }}
                className={`tactile-press min-h-[44px] min-w-[44px] flex flex-col items-center justify-center rounded-full relative transition-colors ${
                  isAnalysisActive
                    ? 'text-[var(--color-primary)] font-bold bg-orange-500/10'
                    : 'text-[var(--color-muted)] font-medium hover:text-[var(--color-text)]'
                }`}
                title="Análise semanal (segure para atalhos)"
              >
                <div className={tappedTab === 'analysis' ? 'animate-tab-icon-pop' : ''}>
                  <Icon name="insights" className="text-xl block" />
                </div>
                {!isCompact && (
                  <span className="text-[11px] tracking-tight truncate leading-none mt-0.5">Análise</span>
                )}
              </button>
            )}

            {/* 5. Botão de Ação que cresce e vira menu */}
            {!isReadOnly && (
              <button
                type="button"
                aria-expanded={isActionMenuOpen}
                aria-haspopup="menu"
                onClick={() => {
                  triggerTabPop('menu');
                  setActiveShortcut(null);
                  setIsActionMenuOpen(prev => !prev);
                }}
                className={`tactile-press min-h-[44px] min-w-[44px] flex flex-col items-center justify-center rounded-full relative transition-[background-color,color,transform] duration-[180ms] ease-out ${
                  isActionMenuOpen
                    ? 'bg-[var(--color-primary)] text-white font-bold scale-105'
                    : 'text-[var(--color-muted)] hover:text-[var(--color-text)] font-medium'
                }`}
                title="Abrir ações rápidas"
              >
                <div className={`relative ${tappedTab === 'menu' ? 'animate-tab-icon-pop' : ''}`}>
                  <Icon name={isActionMenuOpen ? 'close' : 'apps'} className="text-xl block" />
                  {inconsistencyCount > 0 && !isActionMenuOpen && (
                    <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[var(--color-error)]" />
                  )}
                </div>
                {!isCompact && (
                  <span className="text-[11px] tracking-tight truncate leading-none mt-0.5">
                    {isActionMenuOpen ? 'Fechar' : 'Mais'}
                  </span>
                )}
              </button>
            )}
          </div>
        </nav>
      </div>
    </>
  );
};
