import React from 'react';
import { Icon } from './Icon';

interface ScheduleSkeletonProps {
  mode?: 'auto' | 'table' | 'mobile' | 'selector';
  rowsCount?: number;
  stageText?: string;
  isSlow?: boolean;
  errorMessage?: string | null;
  onRetry?: () => void;
}

export const ScheduleSkeleton: React.FC<ScheduleSkeletonProps> = ({
  mode = 'auto',
  rowsCount = 8,
  stageText,
  isSlow = false,
  errorMessage = null,
  onRetry,
}) => {
  if (errorMessage) {
    return (
      <div
        role="alert"
        aria-live="assertive"
        data-testid="cloud-load-error"
        className="w-full h-full flex items-center justify-center p-4 sm:p-8"
      >
        <div className="max-w-md w-full bg-white dark:bg-zinc-900 border border-red-200 dark:border-red-900/60 rounded-2xl p-6 sm:p-8 text-center shadow-sm space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 flex items-center justify-center">
            <Icon name="cloud_off" className="text-3xl" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-100">
              Falha ao carregar da nuvem
            </h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Não foi possível buscar a escala atualizada na planilha. Verifique sua conexão e tente novamente.
            </p>
            <p className="text-xs text-red-600/90 dark:text-red-400/90 font-medium break-words">
              {errorMessage}
            </p>
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              data-testid="cloud-load-retry-btn"
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-bold shadow-xs transition-colors cursor-pointer"
            >
              <Icon name="refresh" className="text-base" />
              <span>Tentar de novo</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      aria-busy="true"
      className="w-full h-full flex flex-col gap-3 p-2 sm:p-4 select-none"
    >
      {/* Faixa de progresso detalhado + ação após >4s (ilusão do trabalho + espera com prazo) */}
      {(stageText || isSlow) && (
        <div
          aria-live="polite"
          data-testid="cloud-load-progress"
          className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-xs"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-4 h-4 rounded-full border-2 border-zinc-300 dark:border-zinc-700 border-t-orange-500 animate-spin shrink-0"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-zinc-800 dark:text-zinc-100 truncate">
                {stageText || 'Carregando dados da nuvem…'}
              </p>
              {isSlow && (
                <p className="text-xs text-amber-700 dark:text-amber-300 mt-0.5">
                  Está demorando mais que o normal para responder da nuvem.
                </p>
              )}
            </div>
          </div>
          {isSlow && onRetry && (
            <button
              type="button"
              onClick={onRetry}
              data-testid="cloud-load-slow-retry-btn"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/50 dark:hover:bg-amber-950/80 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-800 text-xs font-semibold transition-colors cursor-pointer shrink-0"
            >
              <Icon name="refresh" className="text-sm" />
              <span>Tentar de novo</span>
            </button>
          )}
        </div>
      )}

      <div
        aria-label={stageText || 'Carregando escala...'}
        role="status"
        className="w-full flex-1 flex flex-col gap-3 animate-pulse overflow-hidden"
      >
      {/* 1. Modo Selector Onboarding */}
      {mode === 'selector' && (
        <div className="max-w-md mx-auto w-full flex flex-col gap-4">
          {/* Header da Loja Skeleton */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-zinc-200 dark:bg-zinc-800" />
              <div className="space-y-1.5">
                <div className="w-24 h-3 bg-zinc-200 dark:bg-zinc-800 rounded" />
                <div className="w-16 h-2.5 bg-zinc-100 dark:bg-zinc-800/60 rounded" />
              </div>
            </div>
            <div className="w-24 h-10 rounded-xl bg-zinc-200 dark:bg-zinc-800" />
          </div>

          {/* Título & Subtítulo Skeleton */}
          <div className="space-y-2 mt-2">
            <div className="w-52 h-7 bg-zinc-200 dark:bg-zinc-800 rounded-xl" />
            <div className="w-64 h-3.5 bg-zinc-100 dark:bg-zinc-800/60 rounded-md" />
          </div>

          {/* Barra de Busca Skeleton */}
          <div className="w-full h-12 rounded-2xl bg-zinc-200 dark:bg-zinc-800" />

          {/* Chips de Função Skeleton */}
          <div className="flex items-center gap-2 overflow-hidden">
            <div className="w-18 h-10 rounded-xl bg-zinc-200 dark:bg-zinc-800 shrink-0" />
            <div className="w-20 h-10 rounded-xl bg-zinc-200 dark:bg-zinc-800 shrink-0" />
            <div className="w-20 h-10 rounded-xl bg-zinc-200 dark:bg-zinc-800 shrink-0" />
            <div className="w-20 h-10 rounded-xl bg-zinc-200 dark:bg-zinc-800 shrink-0" />
          </div>

          {/* Cards de Colaboradores Skeleton */}
          <div className="space-y-2.5 mt-1">
            {Array.from({ length: 5 }).map((_, i) => (
              <div 
                key={i}
                className="w-full min-h-[60px] p-3 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between shadow-xs"
              >
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-zinc-200 dark:bg-zinc-800 shrink-0" />
                  <div className="space-y-2">
                    <div className="w-32 h-3.5 bg-zinc-200 dark:bg-zinc-800 rounded-md" />
                    <div className="w-24 h-2.5 bg-zinc-100 dark:bg-zinc-800/60 rounded-md" />
                  </div>
                </div>
                <div className="w-14 h-6 rounded-lg bg-zinc-200 dark:bg-zinc-800 shrink-0" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2. Modo Mobile (< lg) */}
      <div className={`${mode === 'table' || mode === 'selector' ? 'hidden' : mode === 'mobile' ? 'flex' : 'flex lg:hidden'} flex-col gap-3.5 max-w-lg mx-auto w-full`}>
        {/* Header Colaborador Skeleton */}
        <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-zinc-200 dark:border-zinc-800 p-4 flex flex-col gap-3 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-zinc-200 dark:bg-zinc-800" />
              <div className="space-y-1.5">
                <div className="w-24 h-3.5 bg-zinc-200 dark:bg-zinc-800 rounded-md" />
                <div className="w-16 h-2.5 bg-zinc-100 dark:bg-zinc-800/60 rounded-md" />
              </div>
            </div>
            <div className="w-16 h-8 rounded-xl bg-zinc-200 dark:bg-zinc-800" />
          </div>
          <div className="h-px bg-zinc-100 dark:bg-zinc-800" />
          <div className="flex items-center justify-between">
            <div className="w-10 h-10 rounded-xl bg-zinc-200 dark:bg-zinc-800" />
            <div className="w-28 h-4 bg-zinc-200 dark:bg-zinc-800 rounded-md" />
            <div className="w-10 h-10 rounded-xl bg-zinc-200 dark:bg-zinc-800" />
          </div>
        </div>

        {/* Hero Card Skeleton */}
        <div className="rounded-3xl p-6 bg-zinc-200 dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div className="w-28 h-6 bg-zinc-300 dark:bg-zinc-800 rounded-xl" />
            <div className="w-20 h-6 bg-zinc-300 dark:bg-zinc-800 rounded-xl" />
          </div>
          <div className="w-44 h-10 bg-zinc-300 dark:bg-zinc-800 rounded-xl mt-2" />
          <div className="grid grid-cols-2 gap-2.5 pt-3 border-t border-zinc-300/60 dark:border-zinc-800">
            <div className="h-14 bg-zinc-300 dark:bg-zinc-800/80 rounded-2xl" />
            <div className="h-14 bg-zinc-300 dark:bg-zinc-800/80 rounded-2xl" />
          </div>
        </div>

        {/* Agenda Cards Skeleton */}
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div 
              key={i} 
              className="p-3.5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between min-h-[56px]"
            >
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-zinc-200 dark:bg-zinc-800" />
                <div className="space-y-1.5">
                  <div className="w-24 h-3.5 bg-zinc-200 dark:bg-zinc-800 rounded-md" />
                  <div className="w-16 h-2.5 bg-zinc-100 dark:bg-zinc-800/60 rounded-md" />
                </div>
              </div>
              <div className="w-16 h-6 rounded-xl bg-zinc-200 dark:bg-zinc-800" />
            </div>
          ))}
        </div>
      </div>

      {/* 3. Modo Desktop Tabela (>= lg) */}
      <div className={`${mode === 'mobile' || mode === 'selector' ? 'hidden' : mode === 'table' ? 'flex' : 'hidden lg:flex'} flex-col gap-3 w-full h-full overflow-hidden bg-white dark:bg-zinc-950 rounded-2xl border border-zinc-200 dark:border-zinc-800 p-3 shadow-sm`}>
        {/* Table Toolbar Skeleton */}
        <div className="flex items-center justify-between pb-2 border-b border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <div className="w-28 h-8 rounded-xl bg-zinc-200 dark:bg-zinc-800" />
            <div className="w-20 h-8 rounded-xl bg-zinc-200 dark:bg-zinc-800" />
          </div>
          <div className="flex items-center gap-2">
            <div className="w-24 h-8 rounded-xl bg-zinc-200 dark:bg-zinc-800" />
            <div className="w-32 h-8 rounded-xl bg-zinc-200 dark:bg-zinc-800" />
          </div>
        </div>

        {/* Table Skeleton Header & Rows */}
        <div className="w-full flex-1 overflow-hidden flex flex-col gap-1.5">
          {/* Header Row (Cols 1 to 31) */}
          <div className="flex items-center gap-1 pb-1 border-b border-zinc-200 dark:border-zinc-800">
            <div className="w-36 h-9 rounded-lg bg-zinc-200 dark:bg-zinc-800 shrink-0" />
            <div className="hidden sm:block w-28 h-9 rounded-lg bg-zinc-200 dark:bg-zinc-800 shrink-0" />
            <div className="flex items-center gap-1 flex-1 overflow-hidden">
              {Array.from({ length: 24 }).map((_, i) => (
                <div key={i} className="flex-1 min-w-[34px] h-9 rounded-lg bg-zinc-200 dark:bg-zinc-800 shrink-0" />
              ))}
            </div>
          </div>

          {/* Body Rows */}
          {Array.from({ length: rowsCount }).map((_, rIdx) => (
            <div key={rIdx} data-testid="skeleton-table-row" className="flex items-center gap-1 py-1">
              <div className="w-36 h-10 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/60 dark:border-zinc-800/80 shrink-0 flex items-center gap-2 px-2">
                <div className="w-6 h-6 rounded-full bg-zinc-200 dark:bg-zinc-800" />
                <div className="w-20 h-3 bg-zinc-200 dark:bg-zinc-800 rounded" />
              </div>
              <div className="hidden sm:block w-28 h-10 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/60 dark:border-zinc-800/80 shrink-0 p-2">
                <div className="w-16 h-3 bg-zinc-200 dark:bg-zinc-800 rounded mt-1" />
              </div>
              <div className="flex items-center gap-1 flex-1 overflow-hidden">
                {Array.from({ length: 24 }).map((_, cIdx) => (
                  <div 
                    key={cIdx} 
                    className="flex-1 min-w-[34px] h-10 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/60 dark:border-zinc-800/80 shrink-0" 
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
      </div>
      <span className="sr-only">{stageText || 'Carregando dados da escala...'}</span>
    </div>
  );
};
