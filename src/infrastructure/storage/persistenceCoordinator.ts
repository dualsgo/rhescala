import { 
  Employee, 
  Holiday, 
  JornadaSettings, 
  OfficialScheduleSnapshot, 
  ProtectedDaysMap, 
  AuditLogEntry 
} from '../../../types';
import { STORAGE_KEYS, BROADCAST_CHANNELS } from './storageKeys';
import { apiStore, getConfiguredApiUrl } from '../../gas-api';
import { globalSyncQueue } from '../sync/syncQueue';
import {
  isKeyDirty,
  markKeyDirty,
  SyncConflictEventDetail,
  updateGlobalSync,
} from '../../../hooks/useLocalStorage';
import {
  computeContentHash,
  consumePendingAllowShrinkFlag,
  getKeyCloudReadState,
  getKeyCloudStamp,
  hasPendingAllowShrinkFlag,
  isPlaceholderOnlyEmployees,
  markKeyCloudReadVerified,
  protectEmployeesAgainstAccidentalDrop,
  recordRollingBackup,
  sanitizeEmployeesForCloud,
  setKeyCloudStamp,
} from '../../services/syncVersionControl';

export interface PersistencePayload {
  employees: Employee[];
  jornadaSettings: JornadaSettings;
  customHolidays: Holiday[];
  deletedNationalHolidays: string[];
  monthNotes: Record<string, string>;
  trackingStartDate: string;
  officialSnapshots: Record<string, OfficialScheduleSnapshot>;
  protectedDaysMap: ProtectedDaysMap;
  monthGuidelines?: Record<string, unknown>;
  sectionAssignments: Record<string, unknown>;
  validatedMonths: Record<string, boolean>;
  auditLogs: AuditLogEntry[];
}

/**
 * Grava imediatamente todos os dados da aplicação no localStorage síncrono
 * para proteção instantânea contra perda de dados.
 */
export function flushLocalStorage(payload: PersistencePayload): void {
  if (typeof window === 'undefined' || !window.localStorage) return;

  try {
    window.localStorage.setItem(STORAGE_KEYS.employees, JSON.stringify(payload.employees));
    window.localStorage.setItem(STORAGE_KEYS.jornadaSettings, JSON.stringify(payload.jornadaSettings));
    window.localStorage.setItem(STORAGE_KEYS.customHolidays, JSON.stringify(payload.customHolidays));
    window.localStorage.setItem(STORAGE_KEYS.deletedNationalHolidays, JSON.stringify(payload.deletedNationalHolidays));
    window.localStorage.setItem(STORAGE_KEYS.monthNotes, JSON.stringify(payload.monthNotes));
    window.localStorage.setItem(STORAGE_KEYS.trackingStart, JSON.stringify(payload.trackingStartDate));
    window.localStorage.setItem(STORAGE_KEYS.officialSnapshots, JSON.stringify(payload.officialSnapshots));
    window.localStorage.setItem(STORAGE_KEYS.protectedDays, JSON.stringify(payload.protectedDaysMap));
    if (payload.monthGuidelines) {
      window.localStorage.setItem(STORAGE_KEYS.monthGuidelines, JSON.stringify(payload.monthGuidelines));
    }
    window.localStorage.setItem(STORAGE_KEYS.sectionAssignments, JSON.stringify(payload.sectionAssignments));
    window.localStorage.setItem(STORAGE_KEYS.validatedMonths, JSON.stringify(payload.validatedMonths));
    window.localStorage.setItem(STORAGE_KEYS.auditLogs, JSON.stringify(payload.auditLogs));
  } catch (err) {
    console.error('[persistenceCoordinator] Erro ao gravar no localStorage:', err);
    throw err;
  }
}

/**
 * Notifica outras abas abertas no mesmo navegador através de canais BroadcastChannel.
 */
export function broadcastPersistenceSync(payload: PersistencePayload): void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;

  let empBc: BroadcastChannel | null = null;
  let valBc: BroadcastChannel | null = null;
  try {
    empBc = new BroadcastChannel(BROADCAST_CHANNELS.employeesSync);
    empBc.postMessage(payload.employees);
    valBc = new BroadcastChannel(BROADCAST_CHANNELS.validatedMonthsSync);
    valBc.postMessage(payload.validatedMonths);
  } catch (err) {
    console.warn('[persistenceCoordinator] Aviso ao transmitir via BroadcastChannel:', err);
  } finally {
    empBc?.close();
    valBc?.close();
  }
}

export interface CloudSyncResult {
  total: number;
  succeeded: number;
  failed: number;
  unchangedSkipped?: number;
  conflictKeys?: string[];
  failedKeys: string[];
  errors: Array<{ key: string; error: unknown }>;
  skipped?: boolean;
}

export interface FlushCloudOptions {
  forceAll?: boolean;
  skipVersionCheck?: boolean;
}

export interface ManualSaveResult {
  localSuccess: boolean;
  cloudResult: CloudSyncResult;
}

export type SaveFeedbackStatus = 'full_success' | 'local_only' | 'partial_failure';

export interface SaveFeedback {
  status: SaveFeedbackStatus;
  title?: string;
  message?: string;
}

/**
 * Avalia o resultado do salvamento manual e define o feedback semântico adequado para a UI.
 */
export function determineSaveFeedback(saveResult: ManualSaveResult): SaveFeedback {
  if (saveResult.cloudResult.skipped) {
    return {
      status: 'local_only',
      title: 'Nuvem Não Configurada',
      message: 'A conexão com a planilha Google não está configurada. Conecte a unidade para salvar os dados na nuvem.'
    };
  }

  if (saveResult.cloudResult.conflictKeys && saveResult.cloudResult.conflictKeys.length > 0) {
    return {
      status: 'partial_failure',
      title: 'Diferença Detectada na Planilha',
      message: 'A planilha foi alterada em outro aparelho/aba desde que você abriu a tela. Revise as diferenças exibidas antes de concluir a gravação.'
    };
  }

  if (saveResult.cloudResult.failed > 0) {
    return {
      status: 'partial_failure',
      title: 'Falha ao Salvar na Nuvem',
      message: `${saveResult.cloudResult.failed} item(ns) não puderam ser salvos na planilha Google. Verifique a conexão e tente novamente.`
    };
  }

  return {
    status: 'full_success'
  };
}

/**
 * Envia o lote de dados para a nuvem GAS caso a URL esteja configurada.
 * Utiliza globalSyncQueue para garantir que as 10 operações sejam executadas
 * estritamente em série, sem atropelar outros sincronismos e sem sobrecarregar o GAS.
 * Mantém Promise.allSettled para tolerância a falhas parciais e retorna o relatório estruturado.
 */
export async function flushCloudStorage(
  payload: PersistencePayload,
  options: FlushCloudOptions = {}
): Promise<CloudSyncResult> {
  const url = getConfiguredApiUrl();
  if (!url) {
    return {
      total: 0,
      succeeded: 0,
      failed: 0,
      unchangedSkipped: 0,
      failedKeys: [],
      errors: [],
      skipped: true
    };
  }

  const allEntries: Array<{ key: string; value: unknown }> = [
    { key: STORAGE_KEYS.employees, value: payload.employees },
    { key: STORAGE_KEYS.validatedMonths, value: payload.validatedMonths },
    { key: STORAGE_KEYS.protectedDays, value: payload.protectedDaysMap },
    { key: STORAGE_KEYS.monthNotes, value: payload.monthNotes },
    { key: STORAGE_KEYS.officialSnapshots, value: payload.officialSnapshots },
    { key: STORAGE_KEYS.customHolidays, value: payload.customHolidays },
    { key: STORAGE_KEYS.deletedNationalHolidays, value: payload.deletedNationalHolidays },
    { key: STORAGE_KEYS.jornadaSettings, value: payload.jornadaSettings },
    { key: STORAGE_KEYS.sectionAssignments, value: payload.sectionAssignments },
    { key: STORAGE_KEYS.auditLogs, value: payload.auditLogs }
  ];

  // Envia apenas os conjuntos que mudaram desde o último carimbo sincronizado (ou que ainda não possuem carimbo conhecido)
  let unchangedSkipped = 0;
  const changedEntries = allEntries.filter(({ key, value }) => {
    if (key === STORAGE_KEYS.employees && isPlaceholderOnlyEmployees(value)) {
      unchangedSkipped++;
      return false;
    }
    if (options.forceAll) return true;
    const knownStamp = getKeyCloudStamp(key);
    if (!knownStamp) return true;
    const effectiveValue =
      key === STORAGE_KEYS.employees && Array.isArray(value)
        ? sanitizeEmployeesForCloud(value as Employee[])
        : value;
    const currentHash = computeContentHash(JSON.stringify(effectiveValue));
    if (knownStamp.hash === currentHash && !isKeyDirty(key)) {
      unchangedSkipped++;
      return false;
    }
    return true;
  });

  if (changedEntries.length === 0) {
    if (typeof window !== 'undefined') {
      updateGlobalSync('synced', STORAGE_KEYS.employees, 'Salvo na Planilha (Sem pendências)', false);
    }
    return {
      total: 0,
      succeeded: 0,
      failed: 0,
      unchangedSkipped,
      conflictKeys: [],
      failedKeys: [],
      errors: [],
      skipped: false,
    };
  }

  const conflictKeys: string[] = [];

  const items: Array<{ key: string; task: () => Promise<void> }> = changedEntries.map(({ key, value }) => ({
    key,
    task: async () => {
      let effectiveValue: unknown =
        key === STORAGE_KEYS.employees && Array.isArray(value)
          ? sanitizeEmployeesForCloud(value as Employee[])
          : value;
      let serialized = JSON.stringify(effectiveValue);
      let localHash = computeContentHash(serialized);
      let knownStamp = getKeyCloudStamp(key);
      const readState = getKeyCloudReadState(key);

      // Read-Before-Write Gate: se useLocalStorage tentou ler da planilha e falhou (ou ainda está pendente),
      // obriga leitura prévia antes de permitir salvamento manual na nuvem!
      let preflightRemoteVal: any = undefined;
      if (!options.skipVersionCheck && (readState === 'failed' || readState === 'pending')) {
        preflightRemoteVal = await apiStore.get(key);
        markKeyCloudReadVerified(key);
        if (preflightRemoteVal !== null && preflightRemoteVal !== undefined) {
          knownStamp = setKeyCloudStamp(key, JSON.stringify(preflightRemoteVal));
        }
      }

      // Checagem de versão pré-salvamento quando há carimbo base conhecido (ou recuperado pelo gate)
      if (!options.skipVersionCheck && knownStamp) {
        const remoteVal =
          preflightRemoteVal !== undefined ? preflightRemoteVal : await apiStore.get(key);
        if (remoteVal !== null && remoteVal !== undefined) {
          const remoteStr = JSON.stringify(remoteVal);
          const remoteHash = computeContentHash(remoteStr);
          if (remoteHash !== knownStamp.hash && remoteHash !== localHash) {
            conflictKeys.push(key);
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent<SyncConflictEventDetail>('sync-conflict', {
                  detail: {
                    key,
                    source: 'pre_save',
                    baseData: null,
                    localData: effectiveValue,
                    cloudData: remoteVal,
                    localHash,
                    cloudHash: remoteHash,
                    resolve: (decision) => {
                      const action =
                        typeof decision === 'boolean'
                          ? (decision ? 'use_cloud' : 'keep_local')
                          : decision.action;
                      if (action === 'overwrite_cloud') {
                        if (key === STORAGE_KEYS.employees && Array.isArray(remoteVal)) {
                          recordRollingBackup({
                            employees: remoteVal,
                            reason: 'pre_overwrite',
                            label: 'Backup automático da planilha antes de sobrescrever manualmente',
                            syncToCloud: true,
                          });
                        }
                        void globalSyncQueue.enqueue(async () => {
                          await apiStore.set(key, effectiveValue);
                          setKeyCloudStamp(key, serialized);
                          markKeyDirty(key, false);
                          updateGlobalSync('synced', key, 'Salvo na Planilha', false);
                        });
                      } else if (action === 'use_merged' && typeof decision === 'object' && decision.mergedData !== undefined) {
                        const mergedStr = JSON.stringify(decision.mergedData);
                        if (key === STORAGE_KEYS.employees && Array.isArray(remoteVal)) {
                          recordRollingBackup({
                            employees: remoteVal,
                            reason: 'conflict_backup',
                            label: 'Backup automático pré-mesclagem manual',
                            syncToCloud: true,
                          });
                        }
                        void globalSyncQueue.enqueue(async () => {
                          await apiStore.set(key, decision.mergedData);
                          setKeyCloudStamp(key, mergedStr);
                          markKeyDirty(key, false);
                          updateGlobalSync('synced', key, 'Mesclado e Salvo na Planilha', false);
                        });
                      }
                    },
                  },
                })
              );
            }
            return;
          }

          // Trava Anti-Encolhimento (Anti-Drop) mesmo quando o carimbo remoto bateu
          if (
            key === STORAGE_KEYS.employees &&
            Array.isArray(effectiveValue) &&
            Array.isArray(remoteVal) &&
            !hasPendingAllowShrinkFlag()
          ) {
            const antiDrop = protectEmployeesAgainstAccidentalDrop(
              effectiveValue as Employee[],
              remoteVal as Employee[]
            );
            if (antiDrop.hadAccidentalDrop) {
              effectiveValue = antiDrop.protectedEmployees;
              serialized = JSON.stringify(effectiveValue);
              localHash = computeContentHash(serialized);
              if (typeof window !== 'undefined') {
                window.dispatchEvent(
                  new CustomEvent('sync-anti-drop-rescued', {
                    detail: { rescuedEmployees: antiDrop.rescuedEmployees },
                  })
                );
              }
            }
          }
        }
      }

      if (key === STORAGE_KEYS.employees && Array.isArray(effectiveValue)) {
        recordRollingBackup({
          employees: effectiveValue as Employee[],
          reason: 'manual_checkpoint',
          label: 'Ponto de restauração em salvamento manual',
          syncToCloud: false,
        });
      }

      const allowShrink = key === STORAGE_KEYS.employees && consumePendingAllowShrinkFlag();
      if (allowShrink) {
        await apiStore.set(key, effectiveValue, { allowShrink: true });
      } else {
        await apiStore.set(key, effectiveValue);
      }
      setKeyCloudStamp(key, serialized);
    },
  }));

  // Ativa o bloqueio visual temporário durante o salvamento manual na planilha
  if (typeof window !== 'undefined') {
    updateGlobalSync('syncing', STORAGE_KEYS.employees, 'Salvando na Planilha (Aguarde)...', false, 'saving');
  }

  const results = await Promise.allSettled(items.map(item => globalSyncQueue.enqueue(item.task)));

  const failedKeys: string[] = [];
  const errors: Array<{ key: string; error: unknown }> = [];
  let succeeded = 0;

  results.forEach((res, idx) => {
    const key = items[idx].key;
    if (conflictKeys.includes(key)) {
      return;
    }
    if (res.status === 'fulfilled') {
      succeeded++;
      markKeyDirty(key, false);
    } else {
      failedKeys.push(key);
      errors.push({ key, error: res.reason });
    }
  });

  if (typeof window !== 'undefined') {
    if (conflictKeys.length > 0) {
      updateGlobalSync('error', conflictKeys[0], 'Conflito de Versão Detectado', false, 'saving');
    } else if (failedKeys.length > 0) {
      updateGlobalSync('error', failedKeys[0], `${failedKeys.length} item(ns) falharam ao salvar`, false, 'saving');
    } else {
      updateGlobalSync('synced', STORAGE_KEYS.employees, 'Salvo na Planilha', false, 'idle');
    }
  }

  return {
    total: items.length,
    succeeded,
    failed: failedKeys.length,
    unchangedSkipped,
    conflictKeys,
    failedKeys,
    errors,
    skipped: false
  };
}

/**
 * Orquestra o ciclo completo de salvamento manual (Modo 100% Nuvem):
 * 1. Envio direto para a nuvem GAS (fonte única de verdade)
 * 2. Transmissão via BroadcastChannel para abas irmãs após confirmação
 */
export async function executeManualSave(payload: PersistencePayload): Promise<ManualSaveResult> {
  const cloudResult = await flushCloudStorage(payload);
  if (!cloudResult.skipped && cloudResult.failed === 0) {
    broadcastPersistenceSync(payload);
  }
  return {
    localSuccess: !cloudResult.skipped && cloudResult.failed === 0,
    cloudResult
  };
}
