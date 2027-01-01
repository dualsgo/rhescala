import { Employee } from '../types';
import {
    computeRelationalEmployeeDelta,
    getRelationalBaseline,
    isRelationalDeltaEmpty,
    normalizeEmployeesForCloud,
    normalizeMonthKeyRecord,
    resetRelationalBaseline,
    setRelationalBaseline,
} from './services/relationalEmployeeSync';

declare const google: any;

const STORAGE_KEY_API_URL = 'escala_gas_api_url';
const STORAGE_KEY_GAS_TOKEN = 'rhescala_gas_auth_token';
const EMPLOYEES_STORAGE_KEY = 'riHappyEmployeesData';
const MONTH_KEYED_STORAGE_KEYS = new Set<string>([
    'riHappyValidatedMonths',
    'riHappyMonthNotes',
    'riHappyOfficialSnapshots',
    'riHappyProtectedDays',
    'riHappyMonthGuidelines',
    'riHappySectionAssignments',
]);

function normalizeOutboundPayload(key: string, value: any): any {
    if (key === EMPLOYEES_STORAGE_KEY && Array.isArray(value)) {
        return normalizeEmployeesForCloud(value as Employee[]);
    }
    if (MONTH_KEYED_STORAGE_KEYS.has(key) && value && typeof value === 'object' && !Array.isArray(value)) {
        return normalizeMonthKeyRecord(value as Record<string, unknown>);
    }
    return value;
}

/**
 * Retorna a URL do GAS configurada pelo usuário (salva no localStorage).
 */
export function getConfiguredApiUrl(): string {
    return localStorage.getItem(STORAGE_KEY_API_URL) || '';
}

/**
 * Salva a URL do GAS no localStorage após validar que utiliza protocolo seguro (HTTPS ou localhost).
 */
export function setConfiguredApiUrl(url: string): void {
    const trimmed = url.trim();
    if (!trimmed) {
        throw new Error('URL da API não pode ser vazia.');
    }
    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        throw new Error('URL da API inválida.');
    }
    const isLocalDev = parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (parsed.protocol !== 'https:' && !isLocalDev) {
        throw new Error('A URL da API deve utilizar HTTPS.');
    }
    localStorage.setItem(STORAGE_KEY_API_URL, trimmed);
}

export function getStoredGasToken(): string {
    try {
        if (typeof window === 'undefined' || !window.sessionStorage) return '';
        return window.sessionStorage.getItem(STORAGE_KEY_GAS_TOKEN) || '';
    } catch {
        return '';
    }
}

export function setStoredGasToken(token: string): void {
    try {
        if (typeof window === 'undefined' || !window.sessionStorage) return;
        if (token) {
            window.sessionStorage.setItem(STORAGE_KEY_GAS_TOKEN, token);
        } else {
            window.sessionStorage.removeItem(STORAGE_KEY_GAS_TOKEN);
        }
    } catch {
        // Ignora ambientes com sessionStorage restrito
    }
}

export function clearStoredGasToken(): void {
    setStoredGasToken('');
}

function appendAuthTokenQuery(endpointUrl: string): { finalUrl: string; hadToken: boolean } {
    const token = getStoredGasToken();
    if (!token) return { finalUrl: endpointUrl, hadToken: false };
    const sep = endpointUrl.includes('?') ? '&' : '?';
    return {
        finalUrl: `${endpointUrl}${sep}authToken=${encodeURIComponent(token)}`,
        hadToken: true,
    };
}

export class GasAuthRequiredError extends Error {
    readonly code = 'AUTH_REQUIRED';
    constructor(message = 'Sessão expirada ou não autenticada. Faça login novamente.') {
        super(message);
        this.name = 'GasAuthRequiredError';
    }
}

export function isGasAuthRequiredError(err: unknown): err is GasAuthRequiredError {
    return (
        err instanceof GasAuthRequiredError ||
        (typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'AUTH_REQUIRED')
    );
}

function handlePotentialAuthRequired(payload: any, hadToken: boolean): void {
    if (payload && typeof payload === 'object' && payload.code === 'AUTH_REQUIRED') {
        clearStoredGasToken();
        if (hadToken && typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('rhescala-auth-expired'));
        }
        throw new GasAuthRequiredError(payload.error || 'Sessão expirada ou não autenticada. Faça login novamente.');
    }
}

/**
 * Remove a configuração (para trocar de loja/planilha).
 */
export function clearConfiguredApiUrl(): void {
    resetRelationalBaseline();
    clearStoredGasToken();
    localStorage.removeItem(STORAGE_KEY_API_URL);
}

const DEFAULT_FETCH_TIMEOUT_MS = 25000;

async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS): Promise<Response> {
    if (typeof AbortController === 'undefined') {
        return fetch(input, init);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(input, { ...init, signal: controller.signal });
    } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') {
            throw new Error(`Tempo limite excedido (${Math.round(timeoutMs / 1000)}s) ao comunicar com o servidor.`);
        }
        throw err;
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Adapter para chamadas ao servidor Google Apps Script via fetch.
 * A URL do Web App é configurada pelo usuário na tela de setup.
 */
export interface GasSetOptions {
    allowShrink?: boolean;
    forceFullSync?: boolean;
}

export interface CloudEmployeeHistoryEntry {
    source: 'Database' | 'Vault_Snapshots' | 'Colaboradores_v3';
    updatedAt: string;
    hash: string;
    employeeCount: number;
    employees: any[];
}

export interface RelationalMigrationResult {
    success: boolean;
    migratedNow?: boolean;
    totalEmployees?: number;
    totalMonthRows?: number;
    storageVersion?: string;
    legacyBackend?: boolean;
    error?: string;
}

export const apiStore = {
    async get(key: string): Promise<any> {
        const url = getConfiguredApiUrl();
        if (!url) {
            console.warn('URL do GAS não configurada.');
            return null;
        }

        try {
            const { finalUrl, hadToken } = appendAuthTokenQuery(`${url}?key=${encodeURIComponent(key)}`);
            const response = await fetchWithTimeout(finalUrl, {
                method: 'GET',
                redirect: 'follow',
            });
            if (!response.ok) throw new Error(`Erro na API: ${response.statusText}`);
            const data = await response.json();
            handlePotentialAuthRequired(data, hadToken);
            if (
                data &&
                typeof data === 'object' &&
                !Array.isArray(data) &&
                (data.__gasError === true ||
                    (typeof data.error === 'string' && Object.keys(data).every((k) => k === 'error' || k === '__gasError' || k === 'code' || k === 'success')))
            ) {
                throw new Error(data.error || 'Erro interno ao ler dados da Planilha Google.');
            }
            if (key === EMPLOYEES_STORAGE_KEY && Array.isArray(data)) {
                setRelationalBaseline(data as Employee[]);
            }
            return data;
        } catch (e) {
            console.error(`Erro ao buscar ${key}:`, e);
            throw e;
        }
    },

    async set(key: string, value: any, options?: GasSetOptions): Promise<void> {
        const url = getConfiguredApiUrl();
        if (!url) return;

        const shrinkSuffix = options?.allowShrink ? '&allowShrink=true' : '';
        const normalizedValue = normalizeOutboundPayload(key, value);
        try {
            // Para colaboradores (riHappyEmployeesData), utiliza SEMPRE o protocolo relacional v3 por ID
            // (`?action=upsert_employees`), gravando perfis em `Colaboradores` e cada mês em `Escalas_Mensais`
            // sem reenviar todo o histórico de shifts/dailyHours na aba `Database`.
            // Em `forceFullSync`, passa baseline=null para sincronizar todos os registros via v3;
            // só faz fallback para `?key=riHappyEmployeesData` se o backend legado retornar "Key not provided".
            if (key === EMPLOYEES_STORAGE_KEY && Array.isArray(normalizedValue)) {
                const baseline = options?.forceFullSync ? null : getRelationalBaseline();
                const delta = computeRelationalEmployeeDelta(baseline, normalizedValue as Employee[], {
                    allowShrink: options?.allowShrink,
                });

                if (isRelationalDeltaEmpty(delta)) {
                    return;
                }

                const { finalUrl: v3Url, hadToken: v3HadToken } = appendAuthTokenQuery(
                    `${url}?action=upsert_employees${shrinkSuffix}`
                );
                const v3Resp = await fetchWithTimeout(v3Url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                    body: JSON.stringify(delta),
                    redirect: 'follow',
                });
                if (!v3Resp.ok) throw new Error(`Erro na API: ${v3Resp.statusText}`);

                const v3Text = typeof v3Resp.text === 'function' ? await v3Resp.text() : '';
                let needsLegacyFallback = false;
                if (v3Text) {
                    try {
                        const parsed = JSON.parse(v3Text);
                        handlePotentialAuthRequired(parsed, v3HadToken);
                        if (
                            parsed &&
                            typeof parsed.error === 'string' &&
                            parsed.error.includes('Key not provided')
                        ) {
                            needsLegacyFallback = true;
                        } else if (parsed && (parsed.success === false || typeof parsed.error === 'string')) {
                            throw new Error(parsed.error || 'Falha retornada pelo servidor ao salvar colaboradores.');
                        }
                    } catch (parseErr) {
                        if (!(parseErr instanceof SyntaxError)) {
                            throw parseErr;
                        }
                    }
                }

                if (!needsLegacyFallback) {
                    setRelationalBaseline(normalizedValue as Employee[]);
                    return;
                }
            }

            const { finalUrl: setUrl, hadToken: setHadToken } = appendAuthTokenQuery(
                `${url}?key=${encodeURIComponent(key)}${shrinkSuffix}`
            );
            const response = await fetchWithTimeout(setUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify(normalizedValue),
                redirect: 'follow',
            });
            if (!response.ok) throw new Error(`Erro na API: ${response.statusText}`);

            // GAS pode responder 200 OK com payload JSON de erro lógico
            const text = typeof response.text === 'function' ? await response.text() : '';
            if (text) {
                try {
                    const parsed = JSON.parse(text);
                    handlePotentialAuthRequired(parsed, setHadToken);
                    if (parsed && (parsed.success === false || typeof parsed.error === 'string')) {
                        throw new Error(parsed.error || 'Falha retornada pelo servidor ao salvar dados.');
                    }
                } catch (parseErr) {
                    if (parseErr instanceof SyntaxError) {
                        // Resposta não-JSON (ex: "OK" em texto puro) é válida
                    } else {
                        throw parseErr;
                    }
                }
            }
            if (key === EMPLOYEES_STORAGE_KEY && Array.isArray(normalizedValue)) {
                setRelationalBaseline(normalizedValue as Employee[]);
            }
        } catch (e) {
            console.error(`Erro ao salvar ${key}:`, e);
            throw e;
        }
    },

    async login(password: string): Promise<{ success: boolean, role?: 'admin' | 'viewer', error?: string }> {
        const url = getConfiguredApiUrl();
        if (!url) return { success: false, error: 'URL da Planilha não configurada.' };

        let data: { success: boolean, role?: 'admin' | 'viewer', token?: string, error?: string } | null;
        try {
            // Login via POST (padrão seguro, evita expor senha na URL e nos logs)
            const response = await fetch(`${url}?action=login`, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify({ action: 'login', password }),
                redirect: 'follow',
            });
            if (!response.ok) throw new Error('Erro na conexão com o servidor.');
            data = await response.json();
        } catch (e) {
            // Falhas de rede NÃO fazem downgrade para GET (evita vazar a senha na URL).
            console.error('Erro no login:', e);
            return { success: false, error: 'Falha na autenticação. Verifique a conexão.' };
        }

        // Fallback para GET somente quando o backend legado (sem suporte a login via POST)
        // responde explicitamente que a chave não foi informada.
        if (!data || (typeof data.error === 'string' && data.error.includes('Key not provided'))) {
            try {
                return await this.loginFallbackGet(url, password);
            } catch (fallbackErr) {
                console.error('Erro no login (backend legado):', fallbackErr);
                return { success: false, error: 'Falha na autenticação. Verifique a conexão.' };
            }
        }
        if (data.success && typeof data.token === 'string' && data.token) {
            setStoredGasToken(data.token);
            if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('rhescala-auth-token-updated'));
            }
        }
        return {
            success: Boolean(data.success),
            ...(data.role ? { role: data.role } : {}),
            ...(data.error ? { error: data.error } : {}),
        };
    },

    async loginFallbackGet(url: string, password: string): Promise<{ success: boolean, role?: 'admin' | 'viewer', error?: string }> {
        const response = await fetch(`${url}?action=login&password=${encodeURIComponent(password)}`, {
            method: 'GET',
            redirect: 'follow',
        });
        if (!response.ok) throw new Error('Erro na conexão com o servidor.');
        const data = await response.json();
        if (data && data.success && typeof data.token === 'string' && data.token) {
            setStoredGasToken(data.token);
            if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('rhescala-auth-token-updated'));
            }
        }
        return {
            success: Boolean(data?.success),
            ...(data?.role ? { role: data.role } : {}),
            ...(data?.error ? { error: data.error } : {}),
        };
    },

    async updatePassword(role: 'admin' | 'viewer', newPassword: string, currentAdminPassword?: string): Promise<{ success: boolean, error?: string }> {
        const url = getConfiguredApiUrl();
        if (!url) return { success: false, error: 'URL da Planilha não configurada.' };

        try {
            const hadActiveToken = Boolean(getStoredGasToken());
            const response = await fetchWithTimeout(`${url}?action=update_password`, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify({ role, newPassword, currentAdminPassword }),
                redirect: 'follow',
            });
            if (!response.ok) throw new Error('Erro ao atualizar senha.');
            const parsed = await response.json();
            if (hadActiveToken && parsed && parsed.success && typeof parsed.token === 'string' && parsed.token) {
                setStoredGasToken(parsed.token);
            }
            return {
                success: Boolean(parsed?.success),
                ...(parsed?.error ? { error: parsed.error } : {}),
            };
        } catch (e) {
            console.error('Erro ao atualizar senha:', e);
            return { success: false, error: 'Falha ao atualizar senha.' };
        }
    },

    async checkSetup(tempUrl?: string): Promise<{ initialized: boolean }> {
        const url = tempUrl || getConfiguredApiUrl();
        if (!url) return { initialized: false };

        try {
            const response = await fetch(`${url}?action=check_setup`, {
                method: 'GET',
                redirect: 'follow',
            });
            if (!response.ok) return { initialized: false };
            return await response.json();
        } catch (e) {
            console.error('Erro ao verificar setup:', e);
            return { initialized: false };
        }
    },

    async vacuum(): Promise<{ success: boolean, removedRows?: number, error?: string }> {
        const url = getConfiguredApiUrl();
        if (!url) return { success: false, error: 'URL da Planilha não configurada.' };

        try {
            const { finalUrl, hadToken } = appendAuthTokenQuery(`${url}?action=cleanup`);
            const response = await fetch(finalUrl, {
                method: 'POST',
                redirect: 'follow',
            });
            if (!response.ok) throw new Error('Erro ao processar limpeza.');
            const parsed = await response.json();
            handlePotentialAuthRequired(parsed, hadToken);
            return parsed;
        } catch (e) {
            console.error('Erro na limpeza:', e);
            return { success: false, error: 'Falha ao realizar limpeza.' };
        }
    },

    async getHistory(key = 'riHappyEmployeesData'): Promise<{
        success: boolean;
        versions: CloudEmployeeHistoryEntry[];
        legacyBackend?: boolean;
        error?: string;
    }> {
        const url = getConfiguredApiUrl();
        if (!url) {
            return { success: false, versions: [], error: 'URL da Planilha não configurada.' };
        }
        try {
            const { finalUrl, hadToken } = appendAuthTokenQuery(
                `${url}?action=history&key=${encodeURIComponent(key)}`
            );
            const response = await fetchWithTimeout(
                finalUrl,
                { method: 'GET', redirect: 'follow' }
            );
            if (!response.ok) throw new Error(`Erro HTTP ${response.status}`);
            const parsed = await response.json();
            handlePotentialAuthRequired(parsed, hadToken);
            if (parsed && parsed.status === 'ok' && !Array.isArray(parsed.versions)) {
                // Backend Código.gs legado (anterior à action=history) respondeu o ping padrão
                return { success: true, versions: [], legacyBackend: true };
            }
            if (parsed && Array.isArray(parsed.versions)) {
                return { success: true, versions: parsed.versions };
            }
            return { success: false, versions: [], error: parsed?.error || 'Resposta inesperada do servidor.' };
        } catch (e) {
            return {
                success: false,
                versions: [],
                error: e instanceof Error ? e.message : 'Falha ao consultar histórico da planilha.',
            };
        }
    },

    async migrateRelational(currentEmployees?: Employee[]): Promise<RelationalMigrationResult> {
        const url = getConfiguredApiUrl();
        if (!url) {
            return { success: false, error: 'URL da Planilha não configurada.' };
        }
        const normalizedSeed = Array.isArray(currentEmployees)
            ? normalizeEmployeesForCloud(currentEmployees)
            : undefined;
        try {
            const { finalUrl, hadToken } = appendAuthTokenQuery(`${url}?action=migrate_relational`);
            const response = await fetchWithTimeout(finalUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify({
                    seedEmployees: normalizedSeed,
                }),
                redirect: 'follow',
            });
            if (!response.ok) throw new Error(`Erro HTTP ${response.status}`);
            const parsed = await response.json();
            handlePotentialAuthRequired(parsed, hadToken);
            if (parsed && typeof parsed.error === 'string' && parsed.error.includes('Key not provided')) {
                return {
                    success: false,
                    legacyBackend: true,
                    error: 'A planilha ainda está executando o Código.gs antigo. Copie o Código.gs v3.0, cole no Apps Script e publique uma Nova Versão.',
                };
            }
            if (parsed && parsed.success) {
                if (Array.isArray(currentEmployees)) {
                    setRelationalBaseline(currentEmployees);
                }
                return parsed as RelationalMigrationResult;
            }
            return {
                success: false,
                error: parsed?.error || 'Não foi possível estruturar as abas relacionais.',
            };
        } catch (e) {
            return {
                success: false,
                error: e instanceof Error ? e.message : 'Falha de conexão com a planilha.',
            };
        }
    }
};

