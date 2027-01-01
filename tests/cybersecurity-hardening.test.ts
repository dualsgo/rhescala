// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import { APPS_SCRIPT_CODE } from '../src/constants/appsScriptCode';
import {
  apiStore,
  setConfiguredApiUrl,
  clearConfiguredApiUrl,
  getStoredGasToken,
  clearStoredGasToken,
} from '../src/gas-api';

/**
 * Sandbox em memória do Google Apps Script com CacheService COMPARTILHADO entre requisições
 * para testar rate-limiting anti-DDoS/flood, tokens HMAC de sessão, RBAC e revogação.
 */
function createSharedCacheGasSandbox() {
  class MockSheet {
    name: string;
    rows: unknown[][] = [];
    frozenRows = 0;

    constructor(name: string) {
      this.name = name;
    }
    appendRow(row: unknown[]) {
      this.rows.push([...row]);
    }
    getLastRow() {
      return this.rows.length;
    }
    getLastColumn() {
      return this.rows[0]?.length || 1;
    }
    setFrozenRows(n: number) {
      this.frozenRows = n;
    }
    clearContents() {
      this.rows = [];
    }
    deleteRow(oneBasedRow: number) {
      this.rows.splice(oneBasedRow - 1, 1);
    }
    deleteRows(oneBasedStart: number, count: number) {
      this.rows.splice(oneBasedStart - 1, count);
    }
    getDataRange() {
      return {
        getValues: () => this.rows.map((r) => [...r]),
      };
    }
    getRange(row: number, col: number, numRows = 1, numCols = 1) {
      const chain = {
        setFontWeight: () => chain,
        setBackground: () => chain,
        setNumberFormat: () => chain,
        setValue: (val: unknown) => {
          while (this.rows.length < row) this.rows.push([]);
          this.rows[row - 1][col - 1] = val;
          return chain;
        },
        setValues: (matrix: unknown[][]) => {
          for (let r = 0; r < numRows; r++) {
            const targetIdx = row - 1 + r;
            while (this.rows.length <= targetIdx) this.rows.push([]);
            for (let c = 0; c < numCols; c++) {
              this.rows[targetIdx][col - 1 + c] = matrix[r][c];
            }
          }
          return chain;
        },
      };
      return chain;
    }
  }

  const sheets = new Map<string, MockSheet>();
  const sharedCache = new Map<string, string>();
  let uuidCounter = 1;

  const SpreadsheetApp = {
    getActiveSpreadsheet() {
      return {
        getSheetByName: (name: string) => sheets.get(name) || null,
        insertSheet: (name: string) => {
          const s = new MockSheet(name);
          sheets.set(name, s);
          return s;
        },
        getSheets: () => Array.from(sheets.values()),
        deleteSheet: (s: MockSheet) => sheets.delete(s.name),
      };
    },
    flush() {},
  };

  const LockService = {
    getScriptLock: () => ({
      waitLock() {},
      releaseLock() {},
    }),
  };

  const ContentService = {
    MimeType: { JSON: 'application/json' },
    createTextOutput(str: string) {
      const out = {
        setMimeType: () => out,
        getContent: () => str,
      };
      return out;
    },
  };

  const CacheService = {
    getScriptCache() {
      return {
        get: (k: string) => sharedCache.get(k) || null,
        put: (k: string, v: string) => {
          sharedCache.set(k, String(v));
        },
        remove: (k: string) => {
          sharedCache.delete(k);
        },
      };
    },
  };

  // Hash determinístico sensível ao conteúdo completo (secret + payload)
  const Utilities = {
    DigestAlgorithm: { SHA_256: 'SHA_256' },
    Charset: { UTF_8: 'UTF_8' },
    computeDigest: (_alg: string, text: string) => {
      const out = new Array<number>(32).fill(0);
      for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        const slot = i % 32;
        out[slot] = ((out[slot] * 31 + code + i * 7) & 0xff) - 128;
      }
      return out;
    },
    getUuid: () => {
      const hex = (uuidCounter++).toString(16).padStart(12, '0');
      return `12345678-90ab-4def-8000-${hex}`;
    },
  };

  const factory = new Function(
    'SpreadsheetApp',
    'LockService',
    'ContentService',
    'CacheService',
    'Utilities',
    `${APPS_SCRIPT_CODE}\nreturn { doGet: doGet, doPost: doPost };`
  );

  const runtime = factory(SpreadsheetApp, LockService, ContentService, CacheService, Utilities);

  return {
    sheets,
    sharedCache,
    getSheet: (name: string) => sheets.get(name),
    callGet(params: Record<string, string>) {
      const res = runtime.doGet({ parameter: params });
      return JSON.parse(res.getContent());
    },
    callPost(params: Record<string, string>, bodyObj: unknown = {}) {
      const res = runtime.doPost({
        parameter: params,
        postData: { contents: typeof bodyObj === 'string' ? bodyObj : JSON.stringify(bodyObj) },
      });
      return JSON.parse(res.getContent());
    },
  };
}

describe('Hardening de Cibersegurança e Proteção Anti-DDoS (Vercel + GAS + Express)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    clearConfiguredApiUrl();
    clearStoredGasToken();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('1. Vercel Edge Security Headers (vercel.json)', () => {
    it('configura headers de segurança HTTP completos (CSP, HSTS, anti-clickjacking, no-referrer, nosniff, Permissions-Policy)', () => {
      const vercelJsonPath = path.resolve(__dirname, '../vercel.json');
      const config = JSON.parse(fs.readFileSync(vercelJsonPath, 'utf-8'));

      expect(Array.isArray(config.headers)).toBe(true);
      const globalRule = config.headers.find(
        (h: { source: string; headers: Array<{ key: string; value: string }> }) => h.source === '/(.*)'
      );
      expect(globalRule).toBeDefined();

      const headerMap = new Map<string, string>(
        globalRule.headers.map((h: { key: string; value: string }) => [h.key.toLowerCase(), h.value])
      );

      expect(headerMap.get('x-content-type-options')).toBe('nosniff');
      expect(headerMap.get('x-frame-options')).toBe('DENY');
      expect(headerMap.get('referrer-policy')).toBe('no-referrer');
      expect(headerMap.get('strict-transport-security')).toContain('max-age=');
      expect(headerMap.get('permissions-policy')).toContain('camera=()');
      expect(headerMap.get('cross-origin-opener-policy')).toBe('same-origin');

      const csp = headerMap.get('content-security-policy') || '';
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("object-src 'none'");
      expect(csp).toContain('https://cdn.tailwindcss.com');
      expect(csp).toContain('https://fonts.googleapis.com');
      expect(csp).toContain('https://fonts.gstatic.com');
    });
  });

  describe('2. Google Apps Script — Tokens de Sessão Assinados, RBAC e Rate-Limit Anti-Flood', () => {
    it('bloqueia leitura e escrita não autenticadas após setup de senhas e libera com authToken válido', () => {
      const gas = createSharedCacheGasSandbox();

      // Inicializa senhas da loja (como na SetupScreen)
      expect(gas.callPost({ action: 'update_password' }, { role: 'admin', newPassword: 'adminStrong' }).success).toBe(true);
      expect(
        gas.callPost(
          { action: 'update_password' },
          { role: 'viewer', newPassword: 'viewerPass', currentAdminPassword: 'adminStrong' }
        ).success
      ).toBe(true);

      // Sem token: leitura de dados sensíveis (LGPD) e histórico devem ser negadas
      const unauthGet = gas.callGet({ key: 'riHappyEmployeesData' });
      expect(unauthGet.__gasError).toBe(true);
      expect(unauthGet.code).toBe('AUTH_REQUIRED');

      const unauthHistory = gas.callGet({ action: 'history', key: 'riHappyEmployeesData' });
      expect(unauthHistory.success).toBe(false);
      expect(unauthHistory.code).toBe('AUTH_REQUIRED');

      // Sem token: escrita e limpeza devem ser negadas
      const unauthWrite = gas.callPost({ key: 'riHappyMonthNotes' }, { '2027-01': 'hack' });
      expect(unauthWrite.success).toBe(false);
      expect(unauthWrite.code).toBe('AUTH_REQUIRED');

      const unauthCleanup = gas.callPost({ action: 'cleanup' });
      expect(unauthCleanup.success).toBe(false);
      expect(unauthCleanup.code).toBe('AUTH_REQUIRED');

      // Login como viewer emite token assinado
      const viewerLogin = gas.callPost({ action: 'login' }, { password: 'viewerPass' });
      expect(viewerLogin.success).toBe(true);
      expect(viewerLogin.role).toBe('viewer');
      expect(typeof viewerLogin.token).toBe('string');
      expect(viewerLogin.token.startsWith('viewer.')).toBe(true);

      // Com token de viewer: leitura funciona (null em planilha recém-criada, sem __gasError), mas ações administrativas destrutivas (cleanup / migrate_relational) são bloqueadas por RBAC
      const viewerReadEmpty = gas.callGet({ key: 'riHappyEmployeesData', authToken: viewerLogin.token });
      expect(viewerReadEmpty).toBeNull();

      const viewerCleanup = gas.callPost({ action: 'cleanup', authToken: viewerLogin.token });
      expect(viewerCleanup.success).toBe(false);
      expect(viewerCleanup.code).toBe('FORBIDDEN');

      // Login como admin permite cleanup e escrita administrativa
      const adminLogin = gas.callPost({ action: 'login' }, { password: 'adminStrong' });
      expect(adminLogin.success).toBe(true);
      expect(adminLogin.role).toBe('admin');
      expect(typeof adminLogin.token).toBe('string');

      const adminWrite = gas.callPost({ key: 'riHappyMonthNotes', authToken: adminLogin.token }, { '2027-01': 'ok' });
      expect(adminWrite.success).toBe(true);

      // Viewer autenticado lê o dado salvo normalmente
      const viewerReadNotes = gas.callGet({ key: 'riHappyMonthNotes', authToken: viewerLogin.token });
      expect(viewerReadNotes).toEqual({ '2027-01': 'ok' });

      const adminCleanup = gas.callPost({ action: 'cleanup', authToken: adminLogin.token });
      expect(adminCleanup.success).toBe(true);

      // DebugLog NUNCA grava o authToken em texto puro
      const debugSheet = gas.getSheet('DebugLog');
      const allLogs = JSON.stringify(debugSheet?.rows || []);
      expect(allLogs).not.toContain(adminLogin.token);
      expect(allLogs).not.toContain(viewerLogin.token);
    });

    it('revoga tokens antigos imediatamente quando uma senha é alterada (rotação de segredo HMAC)', () => {
      const gas = createSharedCacheGasSandbox();

      gas.callPost({ action: 'update_password' }, { role: 'admin', newPassword: 'admin1' });
      const firstLogin = gas.callPost({ action: 'login' }, { password: 'admin1' });
      const oldToken = firstLogin.token;
      expect(typeof oldToken).toBe('string');

      // Troca a senha de admin -> rotaciona segredo e devolve novo token de admin
      const rotated = gas.callPost(
        { action: 'update_password' },
        { role: 'admin', newPassword: 'admin2', currentAdminPassword: 'admin1' }
      );
      expect(rotated.success).toBe(true);
      expect(typeof rotated.token).toBe('string');
      expect(rotated.token).not.toBe(oldToken);

      // Token antigo não funciona mais
      const oldAttempt = gas.callGet({ key: 'riHappyMonthNotes', authToken: oldToken });
      expect(oldAttempt.__gasError).toBe(true);
      expect(oldAttempt.code).toBe('AUTH_REQUIRED');

      // Novo token funciona normalmente
      const newAttempt = gas.callGet({ key: 'riHappyMonthNotes', authToken: rotated.token });
      expect(newAttempt?.__gasError).toBeUndefined();
    });

    it('protege o GAS contra flood/DoS de requisições aplicando rate-limit rápido via CacheService', () => {
      const gas = createSharedCacheGasSandbox();
      let rateLimited = false;

      for (let i = 0; i < 90; i++) {
        const res = gas.callPost({ key: 'riHappyMonthNotes' }, { ping: i });
        if (res && res.code === 'RATE_LIMITED') {
          rateLimited = true;
          break;
        }
      }

      expect(rateLimited).toBe(true);
    });
  });

  describe('3. Cliente apiStore — Armazenamento CORS-safe de authToken e Expiração', () => {
    it('salva o token do login no sessionStorage, anexa como query param CORS-safe e limpa ao desconectar', async () => {
      setConfiguredApiUrl('https://script.google.com/macros/s/fake/exec');

      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ success: true, role: 'admin', token: 'admin.9999999999.sig123' }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ '2027-01': 'nota' }),
        });
      vi.stubGlobal('fetch', fetchMock);

      const loginRes = await apiStore.login('adminStrong');
      // Mantém shape limpo esperado pelos consumidores existentes
      expect(loginRes).toEqual({ success: true, role: 'admin' });
      expect(getStoredGasToken()).toBe('admin.9999999999.sig123');

      await apiStore.get('riHappyMonthNotes');
      const [calledUrl, calledInit] = fetchMock.mock.calls[1];
      expect(String(calledUrl)).toContain('authToken=admin.9999999999.sig123');
      // Não deve enviar header Authorization customizado (evita falha de CORS OPTIONS no Google Apps Script)
      expect(calledInit?.headers?.Authorization).toBeUndefined();

      clearConfiguredApiUrl();
      expect(getStoredGasToken()).toBe('');
    });
  });

  describe('4. Servidor Express Alternativo (server/security.js + server/index.js) — Rate Limit, Security Headers e Limite de Memória', () => {
    it('aplica security headers, rate-limit HTTP 429 por IP e limite máximo de chaves em memória contra DoS', async () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const serverSec = require('../server/security.js');
      expect(typeof serverSec.createRateLimiter).toBe('function');
      expect(typeof serverSec.applySecurityHeaders).toBe('function');
      expect(typeof serverSec.setBoundedMemoryEntry).toBe('function');

      // Verifica headers de segurança aplicados na resposta Express
      const headersSent: Record<string, string> = {};
      const fakeRes = {
        setHeader: (k: string, v: string) => {
          headersSent[k.toLowerCase()] = v;
        },
        status: vi.fn().mockReturnThis(),
        json: vi.fn().mockReturnThis(),
      };
      let nextCalled = false;
      serverSec.applySecurityHeaders({}, fakeRes, () => {
        nextCalled = true;
      });
      expect(nextCalled).toBe(true);
      expect(headersSent['x-content-type-options']).toBe('nosniff');
      expect(headersSent['x-frame-options']).toBe('DENY');
      expect(headersSent['referrer-policy']).toBe('no-referrer');

      // Verifica rate limiter por IP bloqueando rajadas acima do limite com HTTP 429
      const limiter = serverSec.createRateLimiter({ windowMs: 60_000, max: 3 });
      const fakeReq = { ip: '203.0.113.10', headers: {} };
      let allowed = 0;
      for (let i = 0; i < 5; i++) {
        let passed = false;
        limiter(fakeReq, fakeRes, () => {
          passed = true;
        });
        if (passed) allowed++;
      }
      expect(allowed).toBe(3);
      expect(fakeRes.status).toHaveBeenCalledWith(429);

      // Verifica proteção contra OOM no cache em memória
      const mem: Record<string, unknown> = {};
      for (let i = 0; i < 12; i++) {
        serverSec.setBoundedMemoryEntry(mem, `k_${i}`, { big: i }, 5);
      }
      expect(Object.keys(mem).length).toBe(5);
      expect(mem.k_0).toBeUndefined();
      expect(mem.k_11).toEqual({ big: 11 });

      // Garante que server/index.js conecta os middlewares nas rotas
      const serverSource = fs.readFileSync(path.resolve(__dirname, '../server/index.js'), 'utf-8');
      expect(serverSource).toContain("app.disable('x-powered-by')");
      expect(serverSource).toContain('app.use(applySecurityHeaders)');
      expect(serverSource).toContain('readLimiter');
      expect(serverSource).toContain('writeLimiter');
      expect(serverSource).toContain('setBoundedMemoryEntry(memoryDB');
    });
  });
});
