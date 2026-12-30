import React, { useMemo, useState } from 'react';
import { Badge, Button, Dialog, DialogHeader } from '@astryxdesign/core';
import { Icon } from './Icon';
import {
  SaveChangeItem,
  SaveChangeKind,
  SaveHistoryEntry,
  SaveHistorySource,
  summarizeSaveDiffs,
} from '../src/services/saveChangeTracker';
import { ThreeWayEmployeeMergeResult } from '../src/services/syncVersionControl';

export type SaveChangesModalMode = 'confirm_save' | 'cloud_guard' | 'sync_conflict' | 'history';

export interface SyncConflictModalContext {
  keyLabel: string;
  source: 'polling' | 'pre_save';
  localHash?: string;
  cloudHash?: string;
  cloudChanges: SaveChangeItem[];
  localChanges: SaveChangeItem[];
  mergeResult?: ThreeWayEmployeeMergeResult | null;
}

interface SaveChangesModalProps {
  isOpen: boolean;
  mode: SaveChangesModalMode;
  onClose: () => void;
  changes: SaveChangeItem[];
  history?: SaveHistoryEntry[];
  lastSync?: string;
  conflictContext?: SyncConflictModalContext | null;
  onConfirmSave?: () => void;
  onRevertChanges?: () => void;
  onAcceptCloud?: () => void;
  onKeepLocal?: () => void;
  onOverwriteCloudWithLocal?: () => void;
  onMergeConflict?: () => void;
}

const KIND_BADGE: Record<SaveChangeKind, { label: string; variant: 'warning' | 'info' | 'neutral' | 'success' }> = {
  shift: { label: 'Turno', variant: 'warning' },
  hour: { label: 'Horário', variant: 'info' },
  status: { label: 'Status', variant: 'neutral' },
  employee: { label: 'Equipe', variant: 'success' },
  vacation: { label: 'Férias', variant: 'info' },
  atestado: { label: 'Atestado', variant: 'warning' },
  profile: { label: 'Cadastro', variant: 'neutral' },
  config: { label: 'Parâmetro', variant: 'neutral' },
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
  conflictContext,
  onConfirmSave,
  onRevertChanges,
  onAcceptCloud,
  onKeepLocal,
  onOverwriteCloudWithLocal,
  onMergeConflict,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<SaveChangeKind | 'all'>('all');
  const [collapsedEmpIds, setCollapsedEmpIds] = useState<Record<string, boolean>>({});

  if (!isOpen) return null;

  const isBlockingConflict = mode === 'cloud_guard' || mode === 'sync_conflict';
  const summaryPills = summarizeSaveDiffs(
    mode === 'sync_conflict' && conflictContext
      ? [...conflictContext.cloudChanges, ...conflictContext.localChanges]
      : changes
  );

  const title =
    mode === 'confirm_save'
      ? 'Revisar alterações antes de salvar'
      : mode === 'sync_conflict'
      ? `Conflito detectado: ${conflictContext?.keyLabel || 'Planilha alterada'}`
      : mode === 'cloud_guard'
      ? 'Proteção de escala: diferença na planilha'
      : 'Histórico de salvamentos';

  const subtitle =
    mode === 'confirm_save'
      ? `${changes.length} alteração(ões) pendente(s) desde o último salvamento`
      : mode === 'sync_conflict'
      ? conflictContext?.source === 'pre_save'
        ? 'A planilha mudou após você abrir a tela — revise antes de gravar'
        : 'Outra aba ou aparelho salvou na planilha enquanto você editava'
      : mode === 'cloud_guard'
      ? `${changes.length} diferença(s) entre a planilha e a escala aberta`
      : lastSync
      ? `Último salvamento concluído em ${lastSync}`
      : 'Registro de alterações entre salvamentos';

  const toggleGroupCollapse = (groupKey: string) => {
    setCollapsedEmpIds((prev) => ({ ...prev, [groupKey]: !prev[groupKey] }));
  };

  const renderDiffList = (items: SaveChangeItem[], emptyLabel: string, listNamespace = 'main') => {
    if (items.length === 0) {
      return (
        <div className="px-3 py-2.5 rounded-xl bg-[#F7F8FA] dark:bg-zinc-800/40 border border-[#E2E6EC] dark:border-zinc-700/50 text-xs text-[#5B6774]">
          {emptyLabel}
        </div>
      );
    }

    const q = searchQuery.trim().toLowerCase();
    const filtered = items.filter((ch) => {
      if (kindFilter !== 'all' && ch.kind !== kindFilter) return false;
      if (!q) return true;
      const kindLabel = (KIND_BADGE[ch.kind]?.label || '').toLowerCase();
      return (
        (ch.empName || '').toLowerCase().includes(q) ||
        (ch.summary || '').toLowerCase().includes(q) ||
        kindLabel.includes(q) ||
        (ch.dateLabel || '').toLowerCase().includes(q)
      );
    });

    const availableKinds = Array.from(new Set(items.map((i) => i.kind)));

    // Agrupamento por colaborador (P0.4: leitura rápida sem centenas de linhas soltas)
    const groupsMap = new Map<string, { empId: string; empName: string; items: SaveChangeItem[] }>();
    for (const ch of filtered) {
      const key = ch.empId || ch.empName || 'geral';
      const existing = groupsMap.get(key);
      if (existing) {
        existing.items.push(ch);
      } else {
        groupsMap.set(key, {
          empId: key,
          empName: ch.empName || 'Configuração geral',
          items: [ch],
        });
      }
    }
    const groups = Array.from(groupsMap.values());

    return (
      <div className="space-y-2.5">
        {items.length > 3 && (
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Icon name="search" className="text-sm text-[#5B6774] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar colaborador, data ou tipo de alteração..."
                aria-label="Buscar nas alterações pendentes"
                className="w-full min-h-[34px] pl-8 pr-3 py-1.5 rounded-lg border border-[#E2E6EC] dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs text-[#17202A] dark:text-zinc-100"
              />
            </div>
            {availableKinds.length > 1 && (
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => setKindFilter('all')}
                  className={`px-2.5 min-h-[32px] rounded-lg text-xs font-semibold border transition-colors ${
                    kindFilter === 'all'
                      ? 'bg-orange-500 border-orange-600 text-white'
                      : 'bg-white dark:bg-zinc-800 border-[#E2E6EC] dark:border-zinc-700 text-[#5B6774] dark:text-zinc-300'
                  }`}
                >
                  Todos ({items.length})
                </button>
                {availableKinds.map((k) => {
                  const count = items.filter((i) => i.kind === k).length;
                  const meta = KIND_BADGE[k] || KIND_BADGE.profile;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setKindFilter(k)}
                      className={`px-2.5 min-h-[32px] rounded-lg text-xs font-semibold border transition-colors ${
                        kindFilter === k
                          ? 'bg-orange-500 border-orange-600 text-white'
                          : 'bg-white dark:bg-zinc-800 border-[#E2E6EC] dark:border-zinc-700 text-[#5B6774] dark:text-zinc-300'
                      }`}
                    >
                      {meta.label} ({count})
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {groups.length === 0 ? (
          <div className="px-3 py-4 rounded-xl bg-[#F7F8FA] dark:bg-zinc-800/40 border border-[#E2E6EC] dark:border-zinc-700/50 text-xs text-[#5B6774] text-center">
            Nenhuma alteração encontrada para o filtro "{searchQuery}".
          </div>
        ) : (
          <div className="max-h-72 overflow-y-auto space-y-2 pr-1" data-testid="grouped-save-changes">
            {groups.map((group) => {
              const groupKey = `${listNamespace}_${group.empId}`;
              const isCollapsed = Boolean(collapsedEmpIds[groupKey]);
              const kindSummary = Array.from(
                group.items.reduce((acc, it) => {
                  const label = (KIND_BADGE[it.kind] || KIND_BADGE.profile).label.toLowerCase();
                  acc.set(label, (acc.get(label) || 0) + 1);
                  return acc;
                }, new Map<string, number>())
              )
                .map(([lbl, n]) => `${n} ${lbl}`)
                .join(', ');

              return (
                <div
                  key={groupKey}
                  data-collaborator-group={group.empName}
                  className="rounded-xl border border-[#E2E6EC] dark:border-zinc-700/70 bg-white dark:bg-zinc-900/70 overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => toggleGroupCollapse(groupKey)}
                    aria-expanded={!isCollapsed}
                    className="w-full min-h-[36px] px-3 py-2 bg-[#F7F8FA] dark:bg-zinc-800/70 flex items-center justify-between gap-2 text-left hover:bg-[#EFF3F8] dark:hover:bg-zinc-800 transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Icon
                        name={isCollapsed ? 'chevron_right' : 'expand_more'}
                        className="text-sm text-[#5B6774] shrink-0"
                      />
                      <span className="text-[13px] font-semibold text-[#17202A] dark:text-zinc-100 truncate">
                        {group.empName}
                      </span>
                      <span className="text-xs text-[#5B6774] dark:text-zinc-400 truncate">
                        ({kindSummary})
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-white dark:bg-zinc-900 border border-[#E2E6EC] dark:border-zinc-700 text-[11px] font-bold tabular-nums text-[#17202A] dark:text-zinc-200 shrink-0">
                      {group.items.length}
                    </span>
                  </button>

                  {!isCollapsed && (
                    <div className="divide-y divide-[#E2E6EC]/70 dark:divide-zinc-800">
                      {group.items.slice(0, 25).map((ch) => {
                        const badge = KIND_BADGE[ch.kind] || KIND_BADGE.profile;
                        return (
                          <div
                            key={ch.id}
                            className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                          >
                            <span className="font-medium text-[#17202A] dark:text-zinc-100 break-words">
                              {ch.summary}
                            </span>
                            <Badge variant={badge.variant} label={badge.label} />
                          </div>
                        );
                      })}
                      {group.items.length > 25 && (
                        <p className="text-xs text-[#5B6774] px-3 py-1.5">
                          + {group.items.length - 25} alteração(ões) deste colaborador...
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div data-astryx-theme="neutral">
      <Dialog
        isOpen={isOpen}
        onOpenChange={(open) => {
          if (!open && !isBlockingConflict) onClose();
        }}
        purpose="form"
        width={720}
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
                  if (isBlockingConflict && onKeepLocal) onKeepLocal();
                  else onClose();
                }
              }}
            />
          </div>

          <div className="p-6 overflow-y-auto space-y-4">
            {/* Pílulas executivas de resumo (ex.: "3 células da grade de Janeiro/2027", "1 alteração de férias") */}
            {summaryPills.length > 0 && mode !== 'history' && (
              <div className="flex flex-wrap items-center gap-1.5">
                {summaryPills.map((pill, idx) => (
                  <span
                    key={idx}
                    className="px-2.5 py-1 rounded-lg bg-orange-50 dark:bg-orange-950/40 text-orange-800 dark:text-orange-200 border border-orange-200 dark:border-orange-800/60 text-[11px] font-bold"
                  >
                    {pill}
                  </span>
                ))}
              </div>
            )}

            {mode === 'sync_conflict' && conflictContext && (
              <div className="space-y-4">
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-start justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
                  <div className="flex items-start gap-2.5">
                    <Icon name="shield" className="text-base text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">Nenhuma alteração foi perdida — um backup automático será salvo antes da sua escolha.</p>
                      <p className="mt-0.5 opacity-90">
                        Compare abaixo o que está diferente na planilha e neste computador para decidir com total visibilidade.
                      </p>
                    </div>
                  </div>
                  {(conflictContext.localHash || conflictContext.cloudHash) && (
                    <div className="shrink-0 text-[10px] font-mono font-bold text-amber-800 dark:text-amber-300 text-right">
                      {conflictContext.localHash && <div>Local #{conflictContext.localHash.slice(0, 6)}</div>}
                      {conflictContext.cloudHash && <div>Nuvem #{conflictContext.cloudHash.slice(0, 6)}</div>}
                    </div>
                  )}
                </div>

                {conflictContext.mergeResult?.canAutoMergeCleanly && (
                  <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 flex items-start gap-2.5 text-xs text-emerald-900 dark:text-emerald-200">
                    <Icon name="merge" className="text-base text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">Mesclagem inteligente por colaborador disponível (zero conflito direto!)</p>
                      <p className="mt-0.5 opacity-90">
                        As edições tocaram colaboradores ou campos diferentes. Você pode clicar em <strong>Mesclar Tudo Automaticamente</strong> para somar as duas alterações sem descartar nada.
                      </p>
                    </div>
                  </div>
                )}

                {conflictContext.mergeResult &&
                  !conflictContext.mergeResult.canAutoMergeCleanly &&
                  conflictContext.mergeResult.overlappingConflicts.length > 0 &&
                  conflictContext.mergeResult.overlappingConflicts[0].empId !== '__no_base__' && (
                    <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 text-xs text-rose-900 dark:text-rose-200">
                      <p className="font-bold">Edição simultânea no mesmo registro:</p>
                      <ul className="mt-1 list-disc list-inside space-y-0.5">
                        {conflictContext.mergeResult.overlappingConflicts.slice(0, 5).map((c) => (
                          <li key={c.empId}>
                            <strong>{c.empName}</strong>: {c.fields.slice(0, 4).join(', ')}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                <div className="space-y-2">
                  <div className="text-[11px] font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                    Diferenças vindas da Planilha ({conflictContext.cloudChanges.length})
                  </div>
                  {renderDiffList(
                    conflictContext.cloudChanges,
                    'Sem itens detalhados adicionais na versão da planilha.',
                    'cloud'
                  )}
                </div>

                {conflictContext.localChanges.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[11px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                      Suas alterações neste computador ({conflictContext.localChanges.length})
                    </div>
                    {renderDiffList(
                      conflictContext.localChanges,
                      'Nenhuma alteração local listada.',
                      'local'
                    )}
                  </div>
                )}
              </div>
            )}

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

            {/* Lista de mudanças pendentes ou detectadas (modos confirm_save, cloud_guard e history) */}
            {mode !== 'sync_conflict' && changes.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] font-black uppercase tracking-wider text-zinc-400">
                  {mode === 'history'
                    ? `Alterações pendentes ainda não salvas (${changes.length})`
                    : mode === 'cloud_guard'
                    ? `O que mudaria se você carregar a planilha (${changes.length})`
                    : `Alterações deste salvamento (${changes.length})`}
                </div>
                {renderDiffList(changes, '')}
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
                          <li key="more" className="px-3.5 py-1.5 text-[11px] text-zinc-400 italic">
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

            {mode === 'sync_conflict' && (
              <>
                {onOverwriteCloudWithLocal && (
                  <Button
                    variant="secondary"
                    size="sm"
                    label="Salvar Minha Versão (com Backup)"
                    onClick={onOverwriteCloudWithLocal}
                  />
                )}
                <Button
                  variant={conflictContext?.mergeResult?.canAutoMergeCleanly ? 'secondary' : 'primary'}
                  size="sm"
                  label="Usar Versão da Planilha"
                  onClick={onAcceptCloud}
                />
                {conflictContext?.mergeResult?.canAutoMergeCleanly && onMergeConflict && (
                  <Button
                    variant="primary"
                    size="sm"
                    label="Mesclar Tudo Automaticamente"
                    onClick={onMergeConflict}
                  />
                )}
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
