import React, { useEffect, useState } from 'react';
import { SyncStatus } from '../types';
import { Icon } from './Icon';

interface SyncBlockingOverlayProps {
  syncStatus: SyncStatus;
  onRetrySync?: () => void;
}

export const SyncBlockingOverlay: React.FC<SyncBlockingOverlayProps> = ({ syncStatus, onRetrySync }) => {
  const [showOverlay, setShowOverlay] = useState(false);
  const [successPhase, setSuccessPhase] = useState(false);

  const isSyncing = syncStatus.state === 'syncing' && !syncStatus.isSilent;
  const isError = syncStatus.state === 'error' && !syncStatus.isSilent && syncStatus.operation !== 'loading';
  const isSynced = syncStatus.state === 'synced';

  const currentMessage = syncStatus.history && syncStatus.history.length > 0
    ? syncStatus.history[0].message
    : 'Processando alterações...';

  useEffect(() => {
    let timer: NodeJS.Timeout;

    if (isSyncing) {
      setShowOverlay(true);
      setSuccessPhase(false);
    } else if (isError) {
      setShowOverlay(true);
      setSuccessPhase(false);
    } else if (isSynced && showOverlay) {
      // Exibe brevemente a fase de sucesso antes de fechar
      setSuccessPhase(true);
      timer = setTimeout(() => {
        setShowOverlay(false);
        setSuccessPhase(false);
      }, 600);
    }

    return () => clearTimeout(timer);
  }, [syncStatus.state, isSyncing, isError, isSynced]);

  if (!showOverlay) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-live="polite"
      aria-label={
        successPhase
          ? 'Alterações salvas na planilha'
          : isError
          ? 'Erro ao salvar alterações'
          : 'Sincronizando alterações com a planilha'
      }
      className="fixed inset-0 z-[9999] bg-zinc-950/70 glass-overlay flex items-center justify-center p-4 select-none animate-fade-in"
    >
      <div className="glass-card bg-[var(--color-surface)] border border-[var(--color-border)] shadow-2xl rounded-2xl p-6 sm:p-8 max-w-md w-full text-center relative overflow-hidden animate-scale-in">
        
        {/* Top status accent bar (sem shimmer decorativo) */}
        <div className="absolute top-0 left-0 right-0 h-1 bg-[var(--color-surface-subtle)] overflow-hidden">
          {isSyncing && (
            <div className="h-full w-full bg-[var(--color-primary)]" />
          )}
          {successPhase && (
            <div className="h-full w-full bg-[var(--color-success)]" />
          )}
          {isError && (
            <div className="h-full w-full bg-[var(--color-error)]" />
          )}
        </div>

        {/* Icon & Status Indicator */}
        <div className="relative mx-auto w-16 h-16 mb-5 flex items-center justify-center">
          {isSyncing && (
            <>
              <div className="absolute inset-0 rounded-full border-[3px] border-[var(--color-border)] border-t-[var(--color-primary)] animate-spin" />
              <div className="w-12 h-12 rounded-full bg-[var(--color-surface-subtle)] flex items-center justify-center">
                <Icon name="cloud_sync" className="text-2xl text-[var(--color-primary)]" />
              </div>
            </>
          )}

          {successPhase && (
            <div className="w-14 h-14 rounded-full bg-emerald-500/15 text-[var(--color-success)] flex items-center justify-center animate-scale-in">
              <Icon name="check_circle" className="text-3xl" />
            </div>
          )}

          {isError && !successPhase && (
            <div className="w-14 h-14 rounded-full bg-red-600/15 text-[var(--color-error)] flex items-center justify-center animate-scale-in">
              <Icon name="cloud_off" className="text-3xl" />
            </div>
          )}
        </div>

        {/* Header Title */}
        <h3 className="text-lg font-bold text-[var(--color-text)] mb-2 tracking-tight">
          {successPhase
            ? 'Alterações Salvas!'
            : isError
            ? 'Atenção no Salvamento'
            : 'Sincronizando com a Planilha'}
        </h3>

        {/* Dynamic Status Pill */}
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold mb-4 bg-[var(--color-surface-subtle)] text-[var(--color-text)] border border-[var(--color-border)]">
          <span className={`w-2 h-2 rounded-full shrink-0 ${
            successPhase
              ? 'bg-[var(--color-success)]'
              : isError
              ? 'bg-[var(--color-error)]'
              : 'bg-[var(--color-primary)]'
          }`} />
          {currentMessage || 'Gravando alterações no Google Sheets...'}
        </div>

        {/* Informative Description */}
        <p className="text-sm text-[var(--color-muted)] mb-6 leading-relaxed">
          {successPhase ? (
            'Seus dados foram atualizados no servidor com sucesso. A tela está pronta para uso.'
          ) : isError ? (
            'Não foi possível confirmar o salvamento na nuvem. Suas alterações permanecem salvas localmente.'
          ) : (
            'A tela está bloqueada temporariamente para evitar o acúmulo de edições simultâneas e garantir a integridade dos dados.'
          )}
        </p>

        {/* Bottom Lock Tag / Error Actions */}
        {isError && !successPhase ? (
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            {onRetrySync && (
              <button
                type="button"
                onClick={onRetrySync}
                className="w-full sm:w-auto min-h-[40px] px-5 py-2 rounded-xl bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white font-semibold text-sm transition-colors flex items-center justify-center gap-2"
              >
                <Icon name="refresh" className="text-lg" />
                Tentar Novamente
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowOverlay(false)}
              className="w-full sm:w-auto min-h-[40px] px-5 py-2 rounded-xl bg-[var(--color-surface-subtle)] hover:bg-zinc-200 dark:hover:bg-zinc-700 text-[var(--color-text)] font-semibold text-sm transition-colors border border-[var(--color-border)]"
            >
              Continuar Offline
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-center gap-2 text-xs font-semibold text-[var(--color-muted)] bg-[var(--color-surface-subtle)] py-2.5 px-4 rounded-xl border border-[var(--color-border)]">
            <Icon name="lock" className="text-sm text-[var(--color-primary)]" />
            <span>Bloqueio temporário de edições ativo</span>
          </div>
        )}

      </div>
    </div>
  );
};
