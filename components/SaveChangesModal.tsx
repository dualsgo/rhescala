import React from 'react';
import { Badge, Button, Dialog, DialogHeader } from '@astryxdesign/core';
import { Icon } from './Icon';
import { SaveChangeItem, SaveChangeKind, SaveHistoryEntry, SaveHistorySource } from '../src/services/saveChangeTracker';

export type SaveChangesModalMode = 'confirm_save' | 'cloud_guard' | 'history';

interface SaveChangesModalProps {
  isOpen: boolean;
  mode: SaveChangesModalMode;
  onClose: () => void;
  changes: SaveChangeItem[];
  history?: SaveHistoryEntry[];
  lastSync?: string;
  onConfirmSave?: () => void;
  onRevertChanges?: () => void;
  onAcceptCloud?: () => void;
  onKeepLocal?: () => void;
}

const KIND_BADGE: Record<SaveChangeKind, { label: string; variant: 'warning' | 'info' | 'neutral' | 'success' }> = {
  shift: { label: 'Turno', variant: 'warning' },
  hour: { label: 'Horário', variant: 'info' },
  status: { label: 'Status', variant: 'neutral' },
  employee: { label: 'Equipe', variant: 'success' },
};

const SOURCE_LABEL: Record<SaveHistorySource, string> = {
  manual_save: 'Salvamento Manual',
  auto_sync: 'Sincronização Automática',
  cloud_pull: 'Atualização da Planilha',
  rollback: 'Alterações Revertidas',
};

export const SaveChangesModal: React.FC<SaveChangesModalProps> = ({
  isOpen,
  mode,
  onClose,
  changes,
  history = [],
  lastSync,
  onConfirmSave,
  onRevertChanges,
  onAcceptCloud,
  onKeepLocal,
}) => {
  if (!isOpen) return null;

  const title =
    mode === 'confirm_save'
      ? 'Revisar Mudanças Antes de Salvar'
      : mode === 'cloud_guard'
      ? 'Proteção de Escala: Diferença Detectada na Planilha'
      : 'Histórico de Mudanças Recentes';

  const subtitle =
    mode === 'confirm_save'
      ? `${changes.length} alteração(ões) detectada(s) desde o último salvamento`
      : mode === 'cloud_guard'
      ? `${changes.length} diferença(s) entre a planilha remota e a escala aberta`
      : lastSync
      ? `Última atualização registrada: ${lastSync}`
      : 'Acompanhamento de alterações entre salvamentos';

  return (
    <div data-astryx-theme="neutral">
      <Dialog
        isOpen={isOpen}
        onOpenChange={(open) => {
          if (!open && mode !== 'cloud_guard') onClose();
        }}
        purpose="form"
        width={680}
        maxHeight="90dvh"
        padding={0}
      >
        <div className="flex flex-col max-h-[90dvh] bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-800">
            <DialogHeader
              title={title}
              subtitle={subtitle}
              onOpenChange={(open) => {
                if (!open) {
                  if (mode === 'cloud_guard' && onKeepLocal) onKeepLocal();
                  else onClose();
                }
              }}
            />
          </div>

          <div className="p-6 overflow-y-auto space-y-4">
            {mode === 'cloud_guard' && (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                <Icon name="shield" className="text-base text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Sobrescrita automática bloqueada por segurança.</p>
                  <p className="mt-0.5 opacity-90">
                    A planilha remota retornou dados diferentes dos que estão abertos neste computador. Revise o que mudaria abaixo antes de decidir.
                  </p>
                </div>
              </div>
            )}

            {mode === 'confirm_save' && (
              <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                <p className="font-bold text-zinc-800 dark:text-zinc-100 flex items-center gap-1.5">
                  <Icon name="verified_user" className="text-sm text-emerald-500" />
                  Prevenção contra alterações acidentais
                </p>
                <p className="mt-1">
                  Confira abaixo o que mudou desde o último save. Se algo foi alterado sem querer, você pode descartar ou cancelar antes de gravar na planilha.
                </p>
              </div>
            )}

            {/* Lista de mudanças pendentes ou detectadas */}
            {changes.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] font-black uppercase tracking-wider text-zinc-400">
                  {mode === 'history'
                    ? `Alterações pendentes ainda não salvas (${changes.length})`
                    : mode === 'cloud_guard'
                    ? `O que mudaria se você carregar a planilha (${changes.length})`
                    : `Alterações deste salvamento (${changes.length})`}
                </div>
                <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
                  {changes.slice(0, 80).map((ch) => {
                    const badge = KIND_BADGE[ch.kind];
                    return (
                      <div
                        key={ch.id}
                        className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/80 dark:border-zinc-700/60 text-xs"
                      >
                        <span className="font-medium text-zinc-800 dark:text-zinc-100 break-words">
                          {ch.summary}
                        </span>
                        <Badge variant={badge.variant} label={badge.label} />
                      </div>
                    );
                  })}
                  {changes.length > 80 && (
                    <p className="text-[11px] text-zinc-400 text-center py-1">
                      + {changes.length - 80} alteração(ões) adicional(is)...
                    </p>
                  )}
                </div>
              </div>
            )}

            {mode === 'history' && changes.length === 0 && history.length === 0 && (
              <div className="py-10 text-center text-zinc-400 text-xs space-y-2">
                <Icon name="history" className="text-3xl opacity-50 mx-auto" />
                <p className="font-bold text-zinc-600 dark:text-zinc-300">Nenhuma mudança recente registrada ainda.</p>
                <p>Assim que você salvar alterações na escala, o histórico aparecerá aqui automaticamente.</p>
              </div>
            )}

            {/* Histórico dos últimos saves */}
            {mode === 'history' && history.length > 0 && (
              <div className="space-y-3">
                <div className="text-[11px] font-black uppercase tracking-wider text-zinc-400">
                  Últimos salvamentos registrados ({history.length})
                </div>
                <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                  {history.map((entry) => (
                    <div
                      key={entry.id}
                      className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/80 overflow-hidden"
                    >
                      <div className="px-3.5 py-2 bg-zinc-50 dark:bg-zinc-800/70 border-b border-zinc-200/70 dark:border-zinc-800 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-bold text-zinc-700 dark:text-zinc-200">
                          <Icon name="schedule" className="text-sm text-orange-500" />
                          <span>{entry.timestamp}</span>
                        </div>
                        <Badge variant="neutral" label={`${SOURCE_LABEL[entry.source]} (${entry.changes.length})`} />
                      </div>
                      <ul className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                        {entry.changes.slice(0, 20).map((ch) => (
                          <li key={ch.id} className="px-3.5 py-2 text-xs text-zinc-700 dark:text-zinc-300">
                            {ch.summary}
                          </li>
                        ))}
                        {entry.changes.length > 20 && (
                          <li className="px-3.5 py-1.5 text-[11px] text-zinc-400 italic">
                            + {entry.changes.length - 20} alteração(ões) neste save...
                          </li>
                        )}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/90 flex flex-wrap items-center justify-end gap-2">
            {mode === 'confirm_save' && (
              <>
                {onRevertChanges && (
                  <Button variant="secondary" size="sm" label="Descartar Mudanças" onClick={onRevertChanges} />
                )}
                <Button variant="secondary" size="sm" label="Cancelar" onClick={onClose} />
                <Button variant="primary" size="sm" label="Confirmar e Salvar" onClick={onConfirmSave} />
              </>
            )}

            {mode === 'cloud_guard' && (
              <>
                <Button variant="secondary" size="sm" label="Manter Minha Escala Local" onClick={onKeepLocal} />
                <Button variant="primary" size="sm" label="Aplicar Versão da Planilha" onClick={onAcceptCloud} />
              </>
            )}

            {mode === 'history' && (
              <Button variant="primary" size="sm" label="Fechar" onClick={onClose} />
            )}
          </div>
        </div>
      </Dialog>
    </div>
  );
};
