import { useState, useEffect, useRef } from 'react';
import { SyncOperation, SyncState, SyncStatus, SyncHistoryItem } from '../types';
import { apiStore, isGasAuthRequiredError } from '../src/gas-api';
import { formatDateTimeBr } from '../src/services/saveChangeTracker';
import { STORAGE_KEYS } from '../src/infrastructure/storage/storageKeys';
import { getAuthSession } from '../src/infrastructure/storage/sessionAuthAdapter';
import {
    computeContentHash,
    consumePendingAllowShrinkFlag,
    isPlaceholderOnlyEmployees,
    markKeyCloudReadFailed,
    markKeyCloudReadPending,
    markKeyCloudReadVerified,
    protectEmployeesAgainstAccidentalDrop,
    recordRollingBackup,
    sanitizeEmployeesForCloud,
    setKeyCloudStamp,
} from '../src/services/syncVersionControl';

export type SyncConflictResolution<T = any> =
    | boolean
    | {
          action: 'use_cloud' | 'keep_local' | 'overwrite_cloud' | 'use_merged';
          mergedData?: T;
      };

export interface SyncConflictEventDetail<T = any> {
    key: string;
    source: 'polling' | 'pre_save';
    baseData: T | null;
    localData: T;
    cloudData: T;
    localHash: string;
    cloudHash: string;
    resolve: (decision: SyncConflictResolution<T>) => void;
}

const LAST_SYNC_STORAGE_KEY = 'rhescala_last_sync_at';

function readPersistedLastSync(): string | undefined {
    if (typeof window === 'undefined' || !window.localStorage) return undefined;
    try {
        return window.localStorage.getItem(LAST_SYNC_STORAGE_KEY) || undefined;
    } catch {
        return undefined;
    }
}

function persistLastSync(val: string): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
        window.localStorage.setItem(LAST_SYNC_STORAGE_KEY, val);
    } catch {
        // ignora erro de cota
    }
}

// Registro opcional de guarda para impedir sobrescrita silenciosa de colaboradores vindos da nuvem
let cloudEmployeesGuardEnabled = false;
export function setCloudEmployeesGuardEnabled(enabled: boolean): void {
    cloudEmployeesGuardEnabled = enabled;
}

// Global state for sync status tracking
const GLOBAL_SYNC_STATUS: SyncStatus = {
    state: 'idle',
    operation: 'idle',
    lastSync: readPersistedLastSync(),
    history: []
};

import { globalSyncQueue } from '../src/infrastructure/sync/syncQueue';

/**
 * Mapa em memória que controla a geração/versão atual de cada chave persistida.
 * Permite invalidar tarefas de auto-sync e retry obsoletas no momento exato de sua execução.
 */
export const keyGenerationMap = new Map<string, number>();

/**
 * Conjunto global de chaves com alterações locais ainda não confirmadas na nuvem
 * (seja durante o debounce, em fila de envio ou em erro de rede).
 */
const dirtyKeysSet = new Set<string>();

export function markKeyDirty(key: string, dirty: boolean): void {
    if (dirty) dirtyKeysSet.add(key);
    else dirtyKeysSet.delete(key);
}

export function isKeyDirty(key: string): boolean {
    return dirtyKeysSet.has(key);
}

export function hasPendingCloudSync(): boolean {
    return dirtyKeysSet.size > 0 || globalSyncQueue.size > 0;
}

export function getLocalKeyGeneration(key: string): number {
    return keyGenerationMap.get(key) || 0;
}

export function updateGlobalSync(
    state: SyncState,
    key: string,
    message?: string,
    isSilent = false,
    operation?: SyncOperation
) {
    const resolvedOperation: SyncOperation =
        operation ?? (state === 'syncing' ? 'saving' : 'idle');

    GLOBAL_SYNC_STATUS.state = state;
    GLOBAL_SYNC_STATUS.operation = resolvedOperation;
    GLOBAL_SYNC_STATUS.isSilent = isSilent;
    if (state === 'synced') {
        const formatted = formatDateTimeBr(new Date());
        GLOBAL_SYNC_STATUS.lastSync = formatted;
        persistLastSync(formatted);
    }

    const newItem: SyncHistoryItem = {
        timestamp: formatDateTimeBr(new Date()),
        state,
        operation: resolvedOperation,
        key,
        message,
        isSilent
    };

    // Maintain a max history of 15 items for better debugging
    GLOBAL_SYNC_STATUS.history = [newItem, ...GLOBAL_SYNC_STATUS.history].slice(0, 15);

    // Dispatch event for components
    window.dispatchEvent(new CustomEvent('sync-update', { detail: GLOBAL_SYNC_STATUS }));
}

/**
 * Modo 100% Nuvem: dados operacionais da escala não são gravados no localStorage
 * para evitar cache obsoleto, erros de cota e conflitos entre dispositivos.
 */
function clearLegacyLocalStorageKey(key: string): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
        window.localStorage.removeItem(key);
    } catch {
        // ignora
    }
}

function safeWriteLocalStorage(_key: string, _serialized: string): void {
    // Intencionalmente vazio no modo 100% nuvem.
}

function safeBroadcast(key: string, data: unknown): void {
    if (typeof BroadcastChannel === 'undefined') return;
    let bc: BroadcastChannel | null = null;
    try {
        bc = new BroadcastChannel(`sync_${key}`);
        bc.postMessage(data);
    } catch {
        // Ignora indisponibilidade de BroadcastChannel
    } finally {
        bc?.close();
    }
}

export function useSyncStatus() {
    const [status, setStatus] = useState<SyncStatus>(GLOBAL_SYNC_STATUS);

    useEffect(() => {
        const handleUpdate = (e: any) => setStatus({ ...e.detail });
        window.addEventListener('sync-update', handleUpdate);
        return () => window.removeEventListener('sync-update', handleUpdate);
    }, []);

    return status;
}

export interface CloudLoadState {
    isLoading: boolean;
    isLoaded: boolean;
    error: string | null;
}

export function useLocalStorage<T>(key: string, initialValue: T): [T, (value: T | ((val: T) => T)) => void, () => Promise<void>, CloudLoadState] {
    // Modo 100% Nuvem: nunca carrega cache obsoleto do localStorage; a fonte única de verdade é a Planilha Google.
    const [storedValue, setStoredValue] = useState<T>(initialValue);
    const storedValueRef = useRef(storedValue);
    const [isInitialLoading, setIsInitialLoading] = useState(true);
    const [hasInitialLoadSucceeded, setHasInitialLoadSucceeded] = useState(false);
    const [initialLoadError, setInitialLoadError] = useState<string | null>(null);

    useEffect(() => {
        clearLegacyLocalStorageKey(key);
    }, [key]);

    useEffect(() => {
        storedValueRef.current = storedValue;
    }, [storedValue]);

    const isFirstLoadDone = useRef(false);
    const initialLoadSuccess = useRef(false);
    const lastCloudValue = useRef<string | null>(null);
    const pendingConflictRemoteStr = useRef<string | null>(null);
    const approvedOverwriteRemoteStr = useRef<string | null>(null);
    const isDirty = useRef(false);
    const retryCount = useRef(0);
    const syncInProgress = useRef(false);

    const parseJsonSafe = (raw: string | null): T | null => {
        if (!raw) return null;
        try {
            return JSON.parse(raw) as T;
        } catch {
            return null;
        }
    };

    const dispatchRichConflict = (params: {
        source: 'polling' | 'pre_save';
        cloudData: T;
        dataStr: string;
        localSnapshot: T;
        localStr: string;
    }) => {
        const { source, cloudData, dataStr, localSnapshot, localStr } = params;
        if (pendingConflictRemoteStr.current === dataStr) {
            return;
        }
        pendingConflictRemoteStr.current = dataStr;
        const baseSnapshot = parseJsonSafe(lastCloudValue.current);

        updateGlobalSync('error', key, 'Conflito de Versão Detectado', false);
        window.dispatchEvent(new CustomEvent<SyncConflictEventDetail<T>>('sync-conflict', {
            detail: {
                key,
                source,
                baseData: baseSnapshot,
                localData: localSnapshot,
                cloudData,
                localHash: computeContentHash(localStr),
                cloudHash: computeContentHash(dataStr),
                resolve: (decision: SyncConflictResolution<T>) => {
                    pendingConflictRemoteStr.current = null;
                    const action =
                        typeof decision === 'boolean'
                            ? (decision ? 'use_cloud' : 'keep_local')
                            : decision.action;

                    if (action === 'use_cloud') {
                        if (key === STORAGE_KEYS.employees && Array.isArray(localSnapshot)) {
                            recordRollingBackup({
                                employees: localSnapshot as unknown as any[],
                                reason: 'conflict_backup',
                                label: 'Backup automático das alterações locais antes de aplicar planilha',
                                syncToCloud: true,
                            });
                        }
                        setStoredValue(cloudData);
                        lastCloudValue.current = dataStr;
                        setKeyCloudStamp(key, dataStr);
                        isDirty.current = false;
                        markKeyDirty(key, false);
                        updateGlobalSync('synced', key, 'Nuvem Restaurada', false);
                        safeWriteLocalStorage(key, dataStr);
                        safeBroadcast(key, cloudData);
                        if (key === STORAGE_KEYS.employees) {
                            window.dispatchEvent(new CustomEvent('sync-employees-cloud-loaded', {
                                detail: { employees: cloudData }
                            }));
                        }
                        return;
                    }

                    if (action === 'overwrite_cloud') {
                        if (key === STORAGE_KEYS.employees && Array.isArray(cloudData)) {
                            recordRollingBackup({
                                employees: cloudData as unknown as any[],
                                reason: 'pre_overwrite',
                                label: 'Backup automático da versão da planilha antes de sobrescrever',
                                syncToCloud: true,
                            });
                        }
                        lastCloudValue.current = dataStr;
                        approvedOverwriteRemoteStr.current = dataStr;
                        isDirty.current = true;
                        markKeyDirty(key, true);
                        const nextGen = (keyGenerationMap.get(key) || 0) + 1;
                        keyGenerationMap.set(key, nextGen);
                        globalSyncQueue.enqueue(async () => {
                            try {
                                await apiStore.set(key, storedValueRef.current);
                                const latestLocalStr = JSON.stringify(storedValueRef.current);
                                lastCloudValue.current = latestLocalStr;
                                setKeyCloudStamp(key, latestLocalStr);
                                approvedOverwriteRemoteStr.current = null;
                                isDirty.current = false;
                                markKeyDirty(key, false);
                                updateGlobalSync('synced', key, 'Versão Local Salva na Planilha', false);
                                safeBroadcast(key, storedValueRef.current);
                            } catch (err) {
                                console.error('Falha ao salvar versão local após resolução:', err);
                                updateGlobalSync('error', key, 'Erro ao Salvar Resolução', false);
                            }
                        });
                        return;
                    }

                    if (action === 'use_merged' && typeof decision === 'object' && decision.mergedData !== undefined) {
                        const merged = decision.mergedData;
                        const mergedStr = JSON.stringify(merged);
                        if (key === STORAGE_KEYS.employees && Array.isArray(cloudData)) {
                            recordRollingBackup({
                                employees: cloudData as unknown as any[],
                                reason: 'conflict_backup',
                                label: 'Backup automático pré-mesclagem de conflito',
                                syncToCloud: true,
                            });
                        }
                        setStoredValue(merged);
                        safeWriteLocalStorage(key, mergedStr);
                        lastCloudValue.current = dataStr;
                        approvedOverwriteRemoteStr.current = dataStr;
                        isDirty.current = false;
                        markKeyDirty(key, false);
                        globalSyncQueue.enqueue(async () => {
                            try {
                                await apiStore.set(key, merged);
                                lastCloudValue.current = mergedStr;
                                setKeyCloudStamp(key, mergedStr);
                                approvedOverwriteRemoteStr.current = null;
                                updateGlobalSync('synced', key, 'Alterações Mescladas e Salvas', false);
                                safeBroadcast(key, merged);
                            } catch (err) {
                                isDirty.current = true;
                                markKeyDirty(key, true);
                                console.error('Falha ao salvar versão mesclada:', err);
                                updateGlobalSync('error', key, 'Mesclado Localmente (Pendente Nuvem)', false);
                            }
                        });
                        return;
                    }

                    // 'keep_local' (padrão quando resolve(false) é chamado): mantém local sem sobrescrever nuvem silenciosamente
                    lastCloudValue.current = dataStr;
                    isDirty.current = true;
                    markKeyDirty(key, true);
                    updateGlobalSync('error', key, 'Alterações Locais Preservadas', false);
                },
            },
        }));
    };

    // Sincronização entre abas no mesmo computador
    useEffect(() => {
        const channel = new BroadcastChannel(`sync_${key}`);
        channel.onmessage = (event) => {
            if (event.data && !isDirty.current) {
                const dataStr = JSON.stringify(event.data);
                if (dataStr !== JSON.stringify(storedValueRef.current)) {
                    setStoredValue(event.data);
                    lastCloudValue.current = dataStr;
                }
            }
        };
        return () => channel.close();
    }, [key]);

    // Sincronização imediata quando um gravador direto na nuvem (ex.: restauração de backup no DataManager)
    // conclui apiStore.set() com sucesso, evitando que o auto-sync trate o estado restaurado como edição suja.
    useEffect(() => {
        const handleExternalCloudCommit = (e: Event) => {
            const detail = (e as CustomEvent<{ key: string; value: T }>).detail;
            if (!detail || detail.key !== key) return;
            const committedStr = JSON.stringify(detail.value);
            lastCloudValue.current = committedStr;
            setKeyCloudStamp(key, committedStr);
            pendingConflictRemoteStr.current = null;
            approvedOverwriteRemoteStr.current = null;
            isDirty.current = false;
            markKeyDirty(key, false);
            retryCount.current = 0;
            const nextGen = (keyGenerationMap.get(key) || 0) + 1;
            keyGenerationMap.set(key, nextGen);
            setStoredValue(detail.value);
            safeBroadcast(key, detail.value);
            if (key === STORAGE_KEYS.employees) {
                window.dispatchEvent(new CustomEvent('sync-employees-cloud-loaded', {
                    detail: { employees: detail.value }
                }));
            }
        };
        window.addEventListener('sync-external-cloud-commit', handleExternalCloudCommit);
        return () => window.removeEventListener('sync-external-cloud-commit', handleExternalCloudCommit);
    }, [key]);

    const downloadFromCloud = async (force = false) => {
        if (syncInProgress.current) return;

        const isInitialAttempt = !initialLoadSuccess.current;
        if (isInitialAttempt) {
            setIsInitialLoading(true);
            setInitialLoadError(null);
        }

        // Durante a carga inicial (ou retry dela), o feedback é inline (skeleton/status), nunca modal de salvamento.
        const isSilentLoad = isInitialAttempt ? true : !force;
        markKeyCloudReadPending(key);
        updateGlobalSync(
            'syncing',
            key,
            isInitialAttempt ? 'Carregando da nuvem...' : (force ? 'Buscando Dados...' : 'Consultando Servidor...'),
            isSilentLoad,
            'loading'
        );
        try {
            const cloudData = await apiStore.get(key);

            initialLoadSuccess.current = true;
            setHasInitialLoadSucceeded(true);
            setInitialLoadError(null);
            markKeyCloudReadVerified(key);
            if (cloudData) {
                if (Array.isArray(initialValue) && !Array.isArray(cloudData)) {
                    console.warn(`[useLocalStorage] Ignorando cloudData inválido para ${key} (esperava Array)`);
                    updateGlobalSync('synced', key, 'Dados Atualizados', isSilentLoad, 'idle');
                    return;
                }
                const dataStr = JSON.stringify(cloudData);
                const localStr = JSON.stringify(storedValueRef.current);
                const isInitialCloudLoad = !isFirstLoadDone.current;

                if (dataStr !== lastCloudValue.current || force) {
                    // Conflito só existe quando a planilha JÁ havia sido carregada nesta sessão (!isInitialCloudLoad)
                    // e o usuário fez edições ativas locais (isDirty) enquanto outro aparelho também salvou na planilha.
                    // Ao abrir o app em outro dispositivo (isInitialCloudLoad), a versão da planilha SEMPRE prevalece por padrão!
                    if (!isInitialCloudLoad && isDirty.current && !force && dataStr !== localStr) {
                        dispatchRichConflict({
                            source: 'polling',
                            cloudData,
                            dataStr,
                            localSnapshot: storedValueRef.current,
                            localStr,
                        });
                        return;
                    }

                    // Proteção exclusiva contra planilha remota acidentalmente vazia ([]), nunca bloqueando atualizações legítimas entre dispositivos.
                    if (
                        key === STORAGE_KEYS.employees &&
                        cloudEmployeesGuardEnabled &&
                        !force &&
                        Array.isArray(cloudData) &&
                        cloudData.length === 0 &&
                        Array.isArray(storedValueRef.current) &&
                        storedValueRef.current.length > 0
                    ) {
                        window.dispatchEvent(new CustomEvent('sync-employees-guard', {
                            detail: {
                                localData: storedValueRef.current,
                                cloudData,
                                resolve: (useCloud: boolean) => {
                                    if (useCloud) {
                                        recordRollingBackup({
                                            employees: storedValueRef.current as unknown as any[],
                                            reason: 'conflict_backup',
                                            label: 'Backup automático local antes de aplicar planilha vazia',
                                            syncToCloud: false,
                                        });
                                        setStoredValue(cloudData as T);
                                        lastCloudValue.current = dataStr;
                                        setKeyCloudStamp(key, dataStr);
                                        isDirty.current = false;
                                        markKeyDirty(key, false);
                                        safeWriteLocalStorage(key, dataStr);
                                        safeBroadcast(key, cloudData);
                                        window.dispatchEvent(new CustomEvent('sync-employees-cloud-loaded', {
                                            detail: { employees: cloudData }
                                        }));
                                        updateGlobalSync('synced', key, 'Planilha Aplicada', false);
                                    } else {
                                        updateGlobalSync('synced', key, 'Escala Local Mantida (Planilha Vazia)', true);
                                    }
                                }
                            }
                        }));
                        return;
                    }

                    // Antes de substituir um cache local diferente pela versão oficial da planilha,
                    // guarda um ponto de restauração silencioso APENAS no dispositivo local (sem enviar à nuvem e sem interromper o usuário).
                    if (
                        key === STORAGE_KEYS.employees &&
                        dataStr !== localStr &&
                        Array.isArray(storedValueRef.current) &&
                        storedValueRef.current.length > 0
                    ) {
                        recordRollingBackup({
                            employees: storedValueRef.current as unknown as any[],
                            reason: 'conflict_backup',
                            label: 'Cache anterior deste dispositivo antes de carregar a versão da planilha',
                            syncToCloud: false,
                        });
                    }

                    setStoredValue(cloudData);
                    lastCloudValue.current = dataStr;
                    setKeyCloudStamp(key, dataStr);
                    isDirty.current = false;
                    markKeyDirty(key, false);
                    // Atualiza o cache local com a versão oficial da planilha
                    safeWriteLocalStorage(key, dataStr);
                    safeBroadcast(key, cloudData);
                    if (key === STORAGE_KEYS.employees) {
                        window.dispatchEvent(new CustomEvent('sync-employees-cloud-loaded', {
                            detail: { employees: cloudData }
                        }));
                    }
                    updateGlobalSync('synced', key, force ? 'Dados Atualizados' : 'Atualizado da Nuvem', isSilentLoad, 'idle');
                } else {
                    updateGlobalSync(
                        isDirty.current ? 'error' : 'synced',
                        key,
                        isDirty.current ? 'Alterações Locais Pendentes' : 'Atualizado da Nuvem',
                        isSilentLoad,
                        isDirty.current ? 'saving' : 'idle'
                    );
                }
            } else {
                // Caso cloudData seja null (planilha nova)
                updateGlobalSync('synced', key, 'Atualizado da Nuvem', isSilentLoad, 'idle');
                lastCloudValue.current = null;
            }
        } catch (err) {
            if (isGasAuthRequiredError(err)) {
                // Planilha protegida por token antes do login (ou sessão expirada): aguarda novo login sem poluir tela com erro fatal
                if (getAuthSession().isAuthenticated && typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('rhescala-auth-expired'));
                }
                updateGlobalSync('idle', key, 'Aguardando Autenticação', true, 'idle');
                return;
            }
            console.error('Download error:', err);
            const errMsg = err instanceof Error ? err.message : String(err);
            markKeyCloudReadFailed(key, errMsg);
            if (isInitialAttempt) {
                setInitialLoadError(errMsg || 'Falha de conexão ao carregar dados da nuvem.');
                updateGlobalSync('error', key, 'Falha ao carregar da nuvem', true, 'loading');
            } else {
                updateGlobalSync('error', key, 'Erro de Conexão', true, 'loading');
            }
        } finally {
            setIsInitialLoading(false);
            isFirstLoadDone.current = true;
        }
    };

    // 1. Polling Inteligente (60s), Carga Inicial e Recarga Imediata pós-login com token
    useEffect(() => {
        downloadFromCloud();
        const handleTokenUpdated = () => {
            setInitialLoadError(null);
            void downloadFromCloud(true);
        };
        window.addEventListener('rhescala-auth-token-updated', handleTokenUpdated);
        const interval = setInterval(() => {
            if (typeof document !== 'undefined' && document.hidden) return;
            downloadFromCloud();
        }, 60000);
        return () => {
            window.removeEventListener('rhescala-auth-token-updated', handleTokenUpdated);
            clearInterval(interval);
        };
    }, [key]);

    // 2. Upload Automático (Debounced em 2.5s - Silencioso em segundo plano)
    useEffect(() => {
        if (!isFirstLoadDone.current) return;

        const currentValueStr = JSON.stringify(storedValue);
        if (currentValueStr === lastCloudValue.current) {
            isDirty.current = false;
            markKeyDirty(key, false);
            return;
        }

        isDirty.current = true;
        markKeyDirty(key, true);

        // Avança a geração local da chave. Qualquer retry de geração anterior torna-se obsoleto.
        const taskGeneration = (keyGenerationMap.get(key) || 0) + 1;
        keyGenerationMap.set(key, taskGeneration);
        retryCount.current = 0;

        const buildSyncTask = () => {
            const syncTask = async () => {
                // Validação no momento em que a tarefa inicia execução
                if (taskGeneration !== (keyGenerationMap.get(key) || 0)) {
                    return;
                }

                if (syncInProgress.current) return;
                syncInProgress.current = true;

                updateGlobalSync('syncing', key, 'Salvando Alterações...', true, 'saving');
                let dataToSync = currentValueStr;

                try {
                    let parsedPayload: any = JSON.parse(dataToSync);

                    // 0. Bloqueio absoluto de envio do colaborador fictício (__placeholder__) para a planilha
                    if (key === STORAGE_KEYS.employees) {
                        if (isPlaceholderOnlyEmployees(parsedPayload)) {
                            isDirty.current = false;
                            markKeyDirty(key, false);
                            updateGlobalSync('synced', key, 'Aguardando Cadastro Real', true);
                            return;
                        }
                        if (Array.isArray(parsedPayload)) {
                            const cleaned = sanitizeEmployeesForCloud(parsedPayload);
                            if (cleaned.length !== parsedPayload.length) {
                                parsedPayload = cleaned;
                                dataToSync = JSON.stringify(cleaned);
                            }
                        }
                    }

                    // 0.5. Read-Before-Write Gate: se a leitura inicial da planilha falhou anteriormente,
                    // NUNCA sobrescreve às cegas! Primeiro exige uma leitura bem-sucedida para descobrir o que já está na planilha.
                    if (!initialLoadSuccess.current) {
                        const probeRemote = await apiStore.get(key);
                        initialLoadSuccess.current = true;
                        markKeyCloudReadVerified(key);
                        if (probeRemote !== null && probeRemote !== undefined) {
                            const probeStr = JSON.stringify(probeRemote);
                            setKeyCloudStamp(key, probeStr);
                            if (probeStr !== dataToSync) {
                                // Importante: lastCloudValue.current permanece null ao abrir o conflito porque este aparelho
                                // NUNCA carregou probeRemote como base de edição — assim mergeEmployeesThreeWay executa união aditiva!
                                dispatchRichConflict({
                                    source: 'pre_save',
                                    cloudData: probeRemote,
                                    dataStr: probeStr,
                                    localSnapshot: parsedPayload,
                                    localStr: dataToSync,
                                });
                                return;
                            }
                            lastCloudValue.current = probeStr;
                        }
                    }

                    // 1. Checagem otimista de versão antes de sobrescrever a planilha:
                    // Se já tínhamos uma versão base carregada da nuvem, confere se outro aparelho/aba
                    // salvou algo novo no meio-tempo. Se mudou, bloqueia a sobrescrita e abre o diff!
                    let latestRemoteForGuard: any = null;
                    if (lastCloudValue.current !== null && approvedOverwriteRemoteStr.current === null) {
                        const latestRemote = await apiStore.get(key);
                        latestRemoteForGuard = latestRemote;
                        if (latestRemote !== null && latestRemote !== undefined) {
                            const remoteStr = JSON.stringify(latestRemote);
                            if (remoteStr !== lastCloudValue.current && remoteStr !== dataToSync) {
                                dispatchRichConflict({
                                    source: 'pre_save',
                                    cloudData: latestRemote,
                                    dataStr: remoteStr,
                                    localSnapshot: parsedPayload,
                                    localStr: dataToSync,
                                });
                                return;
                            }
                        }
                    }

                    // 1.5. Trava Anti-Encolhimento (Anti-Drop Guard):
                    // Impede que qualquer colaborador desapareça silenciosamente sem ter ido para a Lixeira (deletedAt)
                    // ou sem ter sido expurgado explicitamente na Lixeira.
                    let allowShrink = false;
                    if (key === STORAGE_KEYS.employees && Array.isArray(parsedPayload)) {
                        allowShrink = consumePendingAllowShrinkFlag();
                        if (!allowShrink) {
                            const referenceEmployees =
                                Array.isArray(latestRemoteForGuard)
                                    ? latestRemoteForGuard
                                    : (parseJsonSafe(lastCloudValue.current) as unknown as any[]);
                            const antiDrop = protectEmployeesAgainstAccidentalDrop(parsedPayload, referenceEmployees);
                            if (antiDrop.hadAccidentalDrop) {
                                parsedPayload = antiDrop.protectedEmployees;
                                dataToSync = JSON.stringify(parsedPayload);
                                setStoredValue(parsedPayload as T);
                                safeWriteLocalStorage(key, dataToSync);
                                window.dispatchEvent(
                                    new CustomEvent('sync-anti-drop-rescued', {
                                        detail: { rescuedEmployees: antiDrop.rescuedEmployees },
                                    })
                                );
                            }
                        }
                    }

                    // 2. Backup automático reversível antes de sobrescrever a versão anterior de colaboradores
                    if (key === STORAGE_KEYS.employees && lastCloudValue.current) {
                        const prevEmps = parseJsonSafe(lastCloudValue.current);
                        if (Array.isArray(prevEmps) && prevEmps.length > 0) {
                            recordRollingBackup({
                                employees: prevEmps as unknown as any[],
                                reason: 'pre_overwrite',
                                label: 'Ponto de restauração automático antes de atualização',
                                syncToCloud: true,
                            });
                        }
                    }

                    if (allowShrink) {
                        await apiStore.set(key, parsedPayload, { allowShrink: true });
                    } else {
                        await apiStore.set(key, parsedPayload);
                    }

                    // Validação pós-rede: descarta finalização se nova alteração ocorreu durante a requisição
                    if (taskGeneration !== (keyGenerationMap.get(key) || 0)) {
                        return;
                    }

                    lastCloudValue.current = dataToSync;
                    setKeyCloudStamp(key, dataToSync);
                    approvedOverwriteRemoteStr.current = null;
                    pendingConflictRemoteStr.current = null;
                    isDirty.current = false;
                    markKeyDirty(key, false);
                    retryCount.current = 0;
                    updateGlobalSync('synced', key, 'Salvo na Planilha', true);
                    safeBroadcast(key, parsedPayload);
                    if (key === STORAGE_KEYS.employees) {
                        window.dispatchEvent(new CustomEvent('sync-employees-saved', {
                            detail: { employees: parsedPayload, source: 'auto_sync' }
                        }));
                    }
                } catch (err) {
                    console.error('Sync failure:', err);

                    // Validação no catch: se a versão ficou obsoleta, não agenda retries
                    if (taskGeneration !== (keyGenerationMap.get(key) || 0)) {
                        return;
                    }

                    if (retryCount.current < 2) {
                        retryCount.current++;
                        updateGlobalSync('error', key, `Tentando Salvar... (${retryCount.current}/2)`, false, 'saving');
                        setTimeout(() => {
                            // Validação no disparo do timer: enfileira somente se ainda for a versão atual
                            if (taskGeneration === (keyGenerationMap.get(key) || 0)) {
                                globalSyncQueue.enqueue(syncTask);
                            }
                        }, 5000);
                    } else {
                        updateGlobalSync('error', key, 'Erro ao Salvar na Nuvem', false, 'saving');
                        // Dispara evento para sugerir backup
                        window.dispatchEvent(new CustomEvent('sync-persistent-error', {
                            detail: { key, data: dataToSync }
                        }));
                    }
                } finally {
                    syncInProgress.current = false;
                }
            };
            return syncTask;
        };

        const syncTask = buildSyncTask();
        const timer = setTimeout(() => {
            globalSyncQueue.enqueue(syncTask);
        }, 2500);

        const handleOnline = () => {
            if (isDirty.current && taskGeneration === (keyGenerationMap.get(key) || 0) && !syncInProgress.current) {
                retryCount.current = 0;
                globalSyncQueue.enqueue(syncTask);
            }
        };
        window.addEventListener('online', handleOnline);

        return () => {
            clearTimeout(timer);
            window.removeEventListener('online', handleOnline);
        };
    }, [storedValue, key]);

    const setValue = (value: T | ((val: T) => T)) => {
        setStoredValue(prev => {
            const next = value instanceof Function ? value(prev) : value;
            const nextStr = JSON.stringify(next);
            if (nextStr !== JSON.stringify(prev)) {
                isDirty.current = true;
                markKeyDirty(key, true);
            }
            return next;
        });
    };

    return [
        storedValue,
        setValue,
        () => downloadFromCloud(true),
        {
            isLoading: isInitialLoading,
            isLoaded: hasInitialLoadSucceeded,
            error: initialLoadError,
        },
    ];
}

/**
 * Hook para persistência local simples (sem sincronização com nuvem).
 * Ideal para preferências de UI como Tema Escuro, etc.
 */
export function useLocalPreference<T>(key: string, initialValue: T): [T, (value: T | ((val: T) => T)) => void] {
    const [storedValue, setStoredValue] = useState<T>(() => {
        try {
            const item = window.localStorage.getItem(key);
            return item ? JSON.parse(item) : initialValue;
        } catch (error) {
            return initialValue;
        }
    });

    const setValue = (value: T | ((val: T) => T)) => {
        setStoredValue(prev => {
            const valueToStore = value instanceof Function ? value(prev) : value;
            try {
                window.localStorage.setItem(key, JSON.stringify(valueToStore));
            } catch (error) {
                console.error('Error saving to localStorage', error);
            }
            return valueToStore;
        });
    };

    return [storedValue, setValue];
}
