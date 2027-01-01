/* eslint-disable no-useless-escape */
export const APPS_SCRIPT_CODE = `/**
 * Backend do Google Apps Script para Gestão de Escala (Rhescala)
 * Versão: Multi-Loja v3.0 — Banco Relacional por ID + Blindagem Zero Perda de Dados
 * Abas Relacionais:
 *   - Colaboradores   (1 linha por emp_id — sem limite de 50.000 caracteres!)
 *   - Escalas_Mensais (1 linha por Ano-Mês::emp_id — upsert cirúrgico por pessoa/mês)
 *   - Database        (parâmetros e configurações leves da loja)
 *   - Vault_Snapshots (cofre histórico imune ao Vacuum)
 */

var COLABORADORES_HEADERS = [
  'ID Colaborador',
  'Matrícula',
  'Nome',
  'Status',
  'Na Lixeira (deletedAt)',
  'Função Principal',
  '2ª Aptidão',
  'Contrato',
  'Jornada',
  'Horário Base',
  'Folga Opção 1',
  'Folga Opção 2',
  'Admissão',
  'Desligamento',
  'Férias',
  'Última Atualização',
  'Carimbo Hash',
  'Profile JSON'
];

var ESCALAS_MENSAIS_HEADERS = [
  'Chave (Mês::ID)',
  'Ano-Mês',
  'ID Colaborador',
  'Colaborador (Ref)',
  'Resumo Visual do Mês',
  'Turnos (JSON)',
  'Horários (JSON)',
  'Metadados (JSON)',
  'Última Atualização',
  'Carimbo Hash'
];

var CHUNK_PREFIX = '__CHUNKED__:';
var CELL_CHUNK_SIZE = 45000;

function doGet(e) {
  try {
    if (!checkApiRateLimit('get', 180)) {
      return buildCorsResponse(JSON.stringify({
        __gasError: true,
        success: false,
        code: 'RATE_LIMITED',
        error: 'Limite de requisições por minuto excedido. Aguarde alguns segundos.'
      }));
    }

    logDebug('GET', sanitizeLog(JSON.stringify(e.parameter)));
    var action = e.parameter.action;
    var key = e.parameter.key;

    // Login/Verificação de Senha
    if (action === 'login') {
      return handleLoginRequest(e.parameter.password);
    }

    // Verificar se a planilha já está configurada (público para SetupScreen)
    if (action === 'check_setup') {
      var adminSet = !!getConfig('admin_password');
      var viewerSet = !!getConfig('viewer_password');
      return buildCorsResponse(JSON.stringify({ 
        initialized: adminSet && viewerSet,
        storageVersion: '3.1'
      }));
    }

    // Varredura de Histórico Completo para Resgate de Colaboradores (Colaboradores_v3 + Database + Vault_Snapshots)
    if (action === 'history') {
      var histAuth = authorizeGasRequest(e, null, false);
      if (!histAuth.allowed) {
        return buildCorsResponse(JSON.stringify({
          __gasError: true,
          success: false,
          code: histAuth.code,
          error: histAuth.error
        }));
      }
      var targetKey = key || 'riHappyEmployeesData';
      var versions = getKeyHistory(targetKey);
      return buildCorsResponse(JSON.stringify({
        success: true,
        versions: versions
      }));
    }

    // Requisição de dados normal (API) — exige token válido quando senhas estão configuradas (proteção LGPD)
    if (key) {
      var readAuth = authorizeGasRequest(e, null, false);
      if (!readAuth.allowed) {
        return buildCorsResponse(JSON.stringify({
          __gasError: true,
          success: false,
          code: readAuth.code,
          error: readAuth.error
        }));
      }
      if (key === 'riHappyEmployeesData') {
        var relEmployees = getRelationalEmployees();
        return buildCorsResponse(JSON.stringify(relEmployees));
      }
      var data = getData(key);
      var response = data ? JSON.parse(data) : null;
      return buildCorsResponse(JSON.stringify(response));
    }

    // Ping de teste de conexão
    return buildCorsResponse(JSON.stringify({
      status: 'ok',
      version: '3.1',
      storageMode: 'relational_v3',
      message: 'Escala API Relacional v3.1 ativa!'
    }));
  } catch (err) {
    logDebug('GET_ERROR', err.toString());
    return buildCorsResponse(JSON.stringify({ __gasError: true, error: err.toString() }));
  }
}

function doPost(e) {
  try {
    if (!checkApiRateLimit('post', 60)) {
      return buildCorsResponse(JSON.stringify({
        success: false,
        code: 'RATE_LIMITED',
        error: 'Limite de gravações por minuto excedido. Aguarde alguns segundos.'
      }));
    }

    var action = e.parameter.action;
    var key = e.parameter.key;
    var allowShrink = e.parameter.allowShrink === 'true';
    logDebug('POST', sanitizeLog(JSON.stringify(e.parameter)), sanitizeLog(e.postData ? e.postData.contents : 'sem body'));

    // Login seguro via POST (evita exposição de senha na URL e no histórico)
    if (action === 'login') {
      var body = {};
      try { body = JSON.parse(e.postData.contents); } catch (err) {}
      var password = body.password || e.parameter.password;
      return handleLoginRequest(password);
    }

    // Atualização de Senha (exige senha atual de admin quando já configurado + rotaciona segredo de tokens)
    if (action === 'update_password') {
      var body = JSON.parse(e.postData.contents);
      var role = body.role; // 'admin' ou 'viewer'
      var newPassword = body.newPassword;
      var currentAdminPassword = body.currentAdminPassword;

      if (!newPassword || typeof newPassword !== 'string' || newPassword.length < 4) {
        return buildCorsResponse(JSON.stringify({ success: false, error: 'A nova senha deve ter pelo menos 4 caracteres.' }));
      }

      var existingAdminPass = getConfig('admin_password');
      if (existingAdminPass) {
        var authCheck = verifyStoredPassword(currentAdminPassword, existingAdminPass);
        if (!authCheck.valid) {
          return buildCorsResponse(JSON.stringify({ success: false, error: 'Senha atual de administrador inválida ou não informada.' }));
        }
      }
      
      if (role === 'admin' || role === 'viewer') {
        setConfig(role + '_password', hashPasswordWithSalt(newPassword));
        rotateTokenSecret();
        return buildCorsResponse(JSON.stringify({
          success: true,
          token: issueSessionToken('admin')
        }));
      }
      return buildCorsResponse(JSON.stringify({ success: false, error: 'Role inválido' }));
    }

    // Upsert Incremental Relacional v3 (exige sessão autenticada)
    if (action === 'upsert_employees') {
      var deltaPayload = JSON.parse(e.postData.contents);
      var upsertAuth = authorizeGasRequest(e, deltaPayload, false);
      if (!upsertAuth.allowed) {
        return buildCorsResponse(JSON.stringify({ success: false, code: upsertAuth.code, error: upsertAuth.error }));
      }
      var upsertRes = upsertRelationalEmployees(deltaPayload, allowShrink);
      return buildCorsResponse(JSON.stringify(upsertRes));
    }

    // Migração / Estruturação explícita sob demanda (restrita a admin)
    if (action === 'migrate_relational') {
      var migBody = {};
      try { migBody = JSON.parse(e.postData ? e.postData.contents : '{}'); } catch (errMig) {}
      var migAuth = authorizeGasRequest(e, migBody, true);
      if (!migAuth.allowed) {
        return buildCorsResponse(JSON.stringify({ success: false, code: migAuth.code, error: migAuth.error }));
      }
      var migRes = runExplicitRelationalMigration(migBody.seedEmployees);
      return buildCorsResponse(JSON.stringify(migRes));
    }

    // Limpeza de histórico (Vacuum protegido por LockService — restrita a admin)
    if (action === 'cleanup') {
      var cleanAuth = authorizeGasRequest(e, null, true);
      if (!cleanAuth.allowed) {
        return buildCorsResponse(JSON.stringify({ success: false, code: cleanAuth.code, error: cleanAuth.error }));
      }
      var count = cleanupDatabase();
      return buildCorsResponse(JSON.stringify({ success: true, removedRows: count }));
    }

    if (!key) {
      return buildCorsResponse(JSON.stringify({ error: 'Key not provided' }));
    }

    var writeAuth = authorizeGasRequest(e, null, false);
    if (!writeAuth.allowed) {
      return buildCorsResponse(JSON.stringify({ success: false, code: writeAuth.code, error: writeAuth.error }));
    }

    var valueStr = e.postData.contents;
    var writeRes = setData(key, valueStr, allowShrink);

    return buildCorsResponse(JSON.stringify({
      success: true,
      rescuedCount: writeRes.rescuedCount || 0,
      versionHash: writeRes.versionHash || ''
    }));
  } catch (err) {
    logDebug('POST_ERROR', err.toString());
    return buildCorsResponse(JSON.stringify({ success: false, error: err.toString() }));
  }
}

/**
 * Cria uma resposta JSON com headers CORS.
 */
function buildCorsResponse(jsonString) {
  return ContentService
    .createTextOutput(jsonString)
    .setMimeType(ContentService.MimeType.JSON);
}

// ─── CONFIGURAÇÕES (ABA CONFIG) ─────────────────────────────────────────────

function getConfig(key, defaultValue) {
  try {
    var sheet = getOrCreateSheet('Config');
    var data = sheet.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (data[i][0] === key) return data[i][1].toString();
    }
    // Se não existir, cria com o valor padrão
    if (defaultValue !== undefined) {
      setConfig(key, defaultValue);
      return defaultValue;
    }
    return null;
  } catch (e) {
    return defaultValue;
  }
}

function setConfig(key, value) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sheet = getOrCreateSheet('Config');
    var data = sheet.getDataRange().getValues();
    var found = false;
    
    for (var i = 1; i < data.length; i++) {
      if (data[i][0] === key) {
        sheet.getRange(i + 1, 2).setValue(value);
        sheet.getRange(i + 1, 3).setValue(new Date());
        found = true;
        break;
      }
    }
    
    if (!found) {
      sheet.appendRow([key, value, new Date()]);
    }
  } finally {
    lock.releaseLock();
  }
}

// ─── BANCO DE DADOS BLINDADO (SPREADSHEET + LOCKSERVICE + VAULT) ────────────

function splitIntoChunksGas(str, size) {
  var chunks = [];
  for (var i = 0; i < str.length; i += size) {
    chunks.push(str.substring(i, i + size));
  }
  return chunks;
}

function readChunkedValueGas(row, valColIdx, legacyChunkStartIdx, v3ChunkStartIdx) {
  if (!row || row.length <= valColIdx) return null;
  var rawVal = row[valColIdx];
  if (rawVal === null || rawVal === undefined || rawVal === '') return null;
  var strVal = String(rawVal);
  if (strVal.indexOf(CHUNK_PREFIX) !== 0) {
    return strVal;
  }
  var totalChunks = parseInt(strVal.substring(CHUNK_PREFIX.length), 10) || 0;
  if (totalChunks <= 0) return '';
  var startCol = legacyChunkStartIdx;
  if (
    v3ChunkStartIdx !== undefined &&
    v3ChunkStartIdx !== legacyChunkStartIdx &&
    row.length > v3ChunkStartIdx &&
    row[v3ChunkStartIdx] !== '' &&
    row[v3ChunkStartIdx] !== null &&
    row[v3ChunkStartIdx] !== undefined
  ) {
    var cLegacy = String(row[legacyChunkStartIdx] || '');
    var cV3 = String(row[v3ChunkStartIdx] || '');
    if (/^[0-9a-f]{1,16}$/i.test(cLegacy) && (cV3.charAt(0) === '{' || cV3.charAt(0) === '[' || cV3.charAt(0) === '"')) {
      startCol = v3ChunkStartIdx;
    }
  }
  var parts = [];
  for (var c = 0; c < totalChunks; c++) {
    var part = row[startCol + c];
    if (part !== undefined && part !== null) {
      parts.push(String(part));
    }
  }
  return parts.join('');
}

function readDatabaseRowValueGas(row) {
  return readChunkedValueGas(row, 1, 3, 4);
}

function buildDatabaseRowCellsGas(key, valueStr, now, versionHash) {
  var safeStr = typeof valueStr === 'string' ? valueStr : JSON.stringify(valueStr);
  if (safeStr.length <= CELL_CHUNK_SIZE) {
    return [key, safeStr, now, versionHash];
  }
  var chunks = splitIntoChunksGas(safeStr, CELL_CHUNK_SIZE);
  var row = [key, CHUNK_PREFIX + chunks.length, now, versionHash];
  for (var i = 0; i < chunks.length; i++) {
    row.push(chunks[i]);
  }
  return row;
}

function getData(key) {
  // Adquire lock breve caso cleanupDatabase esteja reescrevendo a aba Database neste exato instante
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sheet = getOrCreateSheet('Database');
    var values = sheet.getDataRange().getValues();
    for (var i = values.length - 1; i >= 1; i--) {
      if (String(values[i][0]) === String(key)) return readDatabaseRowValueGas(values[i]);
    }
    return null;
  } finally {
    lock.releaseLock();
  }
}

function computeGasHash(text) {
  var str = String(text || '');
  var h1 = 2166136261;
  for (var i = 0; i < str.length; i++) {
    h1 ^= str.charCodeAt(i);
    h1 = Math.imul(h1, 16777619);
  }
  return (h1 >>> 0).toString(16);
}

function stripPlaceholders(list) {
  if (!Array.isArray(list)) return [];
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var item = list[i];
    if (item && item.id && item.id !== '__placeholder__') {
      out.push(item);
    }
  }
  return out;
}

// ─── CAMADA RELACIONAL V3 (ABAS COLABORADORES + ESCALAS_MENSAIS POR ID) ─────

function buildVisualMonthSummaryGas(shifts) {
  if (!Array.isArray(shifts) || shifts.length === 0) return '';
  var parts = [];
  for (var i = 0; i < shifts.length; i++) {
    var dayNum = (i + 1) < 10 ? '0' + (i + 1) : String(i + 1);
    parts.push(dayNum + ':' + (shifts[i] || 'T'));
  }
  return parts.join(' ');
}

function extractProfileOnlyGas(emp) {
  var copy = {};
  for (var k in emp) {
    if (
      emp.hasOwnProperty(k) &&
      k !== 'shifts' &&
      k !== 'dailyHours' &&
      k !== 'dailyAssignedRoles' &&
      k !== 'tacticalPositions' &&
      k !== 'decisionReasons' &&
      k !== 'crossoverLockedDays'
    ) {
      copy[k] = emp[k];
    }
  }
  return copy;
}

function profileRecordToSheetRow(prof, now) {
  var trimmedName = String(prof.name || '').trim();
  var payloadObj = prof.profilePayload || {};
  if (payloadObj && typeof payloadObj.name === 'string') {
    payloadObj = Object.assign({}, payloadObj, { name: payloadObj.name.trim() });
  }
  var payloadStr = JSON.stringify(payloadObj);
  var rHash = prof.rowHash || computeGasHash(payloadStr);
  return [
    String(prof.empId || ''),
    String(prof.matricula || '').trim(),
    trimmedName,
    String(prof.status || 'active'),
    String(prof.deletedAt || ''),
    String(prof.cargo || 'Apoio'),
    String(prof.secondaryRole || ''),
    String(prof.contractType || 'CLT'),
    String(prof.jornada || '5x2'),
    String(prof.workPeriod || ''),
    String(prof.preferredDayOff || ''),
    String(prof.preferredDayOff2 || ''),
    String(prof.hiredAt || ''),
    String(prof.firedAt || ''),
    String(prof.vacationSummary || ''),
    now,
    rHash,
    payloadStr
  ];
}

function isValidMonthKeyGas(mk) {
  return /^\\d{4}-(0[1-9]|1[0-2])$/.test(String(mk || '').trim());
}

function normalizeMonthKeyGas(rawMonthVal, rowKey) {
  var rk = String(rowKey || '').trim();
  var rkMatch = rk.match(/^(\\d{4}-(0[1-9]|1[0-2]))::/);
  if (rkMatch) return rkMatch[1];

  if (rawMonthVal instanceof Date && !isNaN(rawMonthVal.getTime())) {
    try {
      var fmt1 = Utilities.formatDate(rawMonthVal, Session.getScriptTimeZone() || 'America/Sao_Paulo', 'yyyy-MM');
      if (isValidMonthKeyGas(fmt1)) return fmt1;
    } catch (eFmt) {
      var y = rawMonthVal.getFullYear();
      var m = rawMonthVal.getMonth() + 1;
      var fb1 = y + '-' + (m < 10 ? '0' + m : String(m));
      if (isValidMonthKeyGas(fb1)) return fb1;
    }
  }

  var str = String(rawMonthVal || '').trim();
  if (isValidMonthKeyGas(str)) return str;

  var parsedDate = new Date(str);
  if (str && !isNaN(parsedDate.getTime())) {
    try {
      var fmt2 = Utilities.formatDate(parsedDate, Session.getScriptTimeZone() || 'America/Sao_Paulo', 'yyyy-MM');
      if (isValidMonthKeyGas(fmt2)) return fmt2;
    } catch (eFmt2) {
      var y2 = parsedDate.getFullYear();
      var m2 = parsedDate.getMonth() + 1;
      var fb2 = y2 + '-' + (m2 < 10 ? '0' + m2 : String(m2));
      if (isValidMonthKeyGas(fb2)) return fb2;
    }
  }
  return '';
}

function monthRecordToSheetRow(sched, now) {
  var normalizedMonth = normalizeMonthKeyGas(sched.monthKey, sched.rowKey);
  var shiftsStr = JSON.stringify(sched.shifts || []);
  var hoursStr = JSON.stringify(sched.dailyHours || []);
  var metaStr = JSON.stringify(sched.meta || {});
  var rHash = sched.rowHash || computeGasHash(shiftsStr + '|' + hoursStr + '|' + metaStr);
  return [
    String(sched.rowKey || (normalizedMonth + '::' + sched.empId)),
    String(normalizedMonth || ''),
    String(sched.empId || ''),
    String(sched.empName || ''),
    String(sched.visualSummary || buildVisualMonthSummaryGas(sched.shifts || [])),
    shiftsStr,
    hoursStr,
    metaStr,
    now,
    rHash
  ];
}

function decomposeRawEmployeesGas(empList) {
  var clean = stripPlaceholders(empList);
  var profiles = [];
  var monthSchedules = [];

  for (var i = 0; i < clean.length; i++) {
    var emp = clean[i];
    var trimmedEmpName = String(emp.name || 'Colaborador').trim();
    var profOnly = extractProfileOnlyGas(emp);
    profOnly.name = trimmedEmpName;
    var vacSummary = emp.vacationStart
      ? (emp.vacationStart + (emp.vacationEnd ? ' a ' + emp.vacationEnd : ''))
      : '';
    profiles.push({
      empId: emp.id,
      matricula: emp.matricula ? String(emp.matricula).trim() : '',
      name: trimmedEmpName,
      status: emp.status || 'active',
      deletedAt: emp.deletedAt || '',
      cargo: String(emp.primaryRole || emp.cargo || emp.role || 'Apoio'),
      secondaryRole: emp.secondaryRole || '',
      contractType: emp.contractType || 'CLT',
      jornada: emp.jornada || '5x2',
      workPeriod: emp.workPeriod || '',
      preferredDayOff: emp.preferredDayOff || '',
      preferredDayOff2: emp.preferredDayOff2 || '',
      hiredAt: emp.hiredAt || '',
      firedAt: emp.firedAt || '',
      vacationSummary: vacSummary,
      profilePayload: profOnly,
      rowHash: computeGasHash(JSON.stringify(profOnly))
    });

    var monthsMap = {};
    var mapsToScan = [
      emp.shifts,
      emp.dailyHours,
      emp.dailyAssignedRoles,
      emp.tacticalPositions,
      emp.decisionReasons,
      emp.crossoverLockedDays
    ];
    for (var mIdx = 0; mIdx < mapsToScan.length; mIdx++) {
      var mp = mapsToScan[mIdx];
      if (mp && typeof mp === 'object') {
        for (var mk in mp) {
          if (mp.hasOwnProperty(mk) && isValidMonthKeyGas(mk)) monthsMap[String(mk).trim()] = true;
        }
      }
    }
    var sortedMonths = Object.keys(monthsMap).sort();
    for (var sm = 0; sm < sortedMonths.length; sm++) {
      var monthKey = sortedMonths[sm];
      var shifts = (emp.shifts && emp.shifts[monthKey]) ? emp.shifts[monthKey] : [];
      var dailyHours = (emp.dailyHours && emp.dailyHours[monthKey]) ? emp.dailyHours[monthKey] : [];
      var meta = {};
      if (emp.dailyAssignedRoles && emp.dailyAssignedRoles[monthKey] !== undefined) {
        meta.dailyAssignedRoles = emp.dailyAssignedRoles[monthKey];
      }
      if (emp.tacticalPositions && emp.tacticalPositions[monthKey] !== undefined) {
        meta.tacticalPositions = emp.tacticalPositions[monthKey];
      }
      if (emp.decisionReasons && emp.decisionReasons[monthKey] !== undefined) {
        meta.decisionReasons = emp.decisionReasons[monthKey];
      }
      if (emp.crossoverLockedDays && emp.crossoverLockedDays[monthKey] !== undefined) {
        meta.crossoverLockedDays = emp.crossoverLockedDays[monthKey];
      }
      monthSchedules.push({
        rowKey: monthKey + '::' + emp.id,
        monthKey: monthKey,
        empId: emp.id,
        empName: emp.name || '',
        visualSummary: buildVisualMonthSummaryGas(shifts),
        shifts: shifts,
        dailyHours: dailyHours,
        meta: meta
      });
    }
  }

  return { profiles: profiles, monthSchedules: monthSchedules };
}

function findLatestLegacyEmployeesInDatabaseUnlocked() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var dbSheet = ss.getSheetByName('Database');
  if (!dbSheet || dbSheet.getLastRow() <= 1) return null;
  var rows = dbSheet.getDataRange().getValues();
  for (var r = rows.length - 1; r >= 1; r--) {
    if (String(rows[r][0]) === 'riHappyEmployeesData' && rows[r][1]) {
      try {
        var rawEmpStr = readDatabaseRowValueGas(rows[r]);
        var parsed = stripPlaceholders(JSON.parse(String(rawEmpStr || '[]')));
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch (e) {}
    }
  }
  return null;
}

function ensureRelationalMigrationUnlocked(optionalSeedEmployees) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var colSheet = ss.getSheetByName('Colaboradores');
  if (colSheet && colSheet.getLastRow() > 1) {
    var escExisting = getOrCreateSheet('Escalas_Mensais');
    return {
      migratedNow: false,
      totalEmployees: colSheet.getLastRow() - 1,
      totalMonthRows: Math.max(0, escExisting.getLastRow() - 1)
    };
  }

  var sourceList = findLatestLegacyEmployeesInDatabaseUnlocked();
  if ((!sourceList || sourceList.length === 0) && Array.isArray(optionalSeedEmployees)) {
    sourceList = stripPlaceholders(optionalSeedEmployees);
  }
  if (!sourceList || sourceList.length === 0) {
    return { migratedNow: false, totalEmployees: 0, totalMonthRows: 0 };
  }

  saveVaultSnapshotLocked(JSON.stringify(sourceList), sourceList.length, 'pre_v3_migration');

  var decomposed = decomposeRawEmployeesGas(sourceList);
  var targetColSheet = getOrCreateSheet('Colaboradores');
  var targetEscSheet = getOrCreateSheet('Escalas_Mensais');
  var now = new Date();

  if (decomposed.profiles.length > 0) {
    var colRows = [];
    for (var i = 0; i < decomposed.profiles.length; i++) {
      colRows.push(profileRecordToSheetRow(decomposed.profiles[i], now));
    }
    targetColSheet.getRange(2, 1, colRows.length, COLABORADORES_HEADERS.length).setValues(colRows);
  }

  if (decomposed.monthSchedules.length > 0) {
    var escRows = [];
    for (var j = 0; j < decomposed.monthSchedules.length; j++) {
      escRows.push(monthRecordToSheetRow(decomposed.monthSchedules[j], now));
    }
    targetEscSheet.getRange(2, 2, escRows.length, 1).setNumberFormat('@');
    targetEscSheet.getRange(2, 1, escRows.length, ESCALAS_MENSAIS_HEADERS.length).setValues(escRows);
  }

  SpreadsheetApp.flush();
  logDebug('MIGRATION_V3_OK', 'Migrados ' + decomposed.profiles.length + ' colaboradores e ' + decomposed.monthSchedules.length + ' escalas mensais.');
  return {
    migratedNow: true,
    totalEmployees: decomposed.profiles.length,
    totalMonthRows: decomposed.monthSchedules.length
  };
}

function runExplicitRelationalMigration(seedEmployees) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var res = ensureRelationalMigrationUnlocked(seedEmployees);
    // Garante que as abas visuais existam mesmo em loja recém-criada
    getOrCreateSheet('Colaboradores');
    getOrCreateSheet('Escalas_Mensais');
    return {
      success: true,
      storageVersion: '3.0',
      migratedNow: res.migratedNow,
      totalEmployees: res.totalEmployees,
      totalMonthRows: res.totalMonthRows
    };
  } finally {
    lock.releaseLock();
  }
}

function readRelationalEmployeesUnlocked() {
  ensureRelationalMigrationUnlocked();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var colSheet = ss.getSheetByName('Colaboradores');
  if (!colSheet || colSheet.getLastRow() <= 1) {
    return null;
  }

  var colValues = colSheet.getDataRange().getValues();
  var empById = {};
  var orderedIds = [];
  var colStartIdx = (colValues.length > 0 && String(colValues[0][0] || '').trim() === 'ID Colaborador') ? 1 : 0;

  for (var i = colStartIdx; i < colValues.length; i++) {
    var row = colValues[i];
    var empId = String(row[0] || '').trim();
    if (!empId || empId === '__placeholder__') continue;

    var profileObj = {};
    if (row[17]) {
      try { profileObj = JSON.parse(String(row[17])); } catch (errP) { profileObj = {}; }
    }

    profileObj.id = empId;
    if (row[1]) profileObj.matricula = String(row[1]).trim();
    if (row[2]) profileObj.name = String(row[2]);
    profileObj.status = String(row[3] || profileObj.status || 'active');
    if (row[4]) {
      profileObj.deletedAt = String(row[4]);
    } else {
      delete profileObj.deletedAt;
    }
    if (!profileObj.statusColor) profileObj.statusColor = '#ff8400';
    if (!profileObj.workPeriod) profileObj.workPeriod = String(row[9] || '10h às 19h24');
    if (profileObj.preferredDayOff === undefined) profileObj.preferredDayOff = String(row[10] || '');
    if (!profileObj.shiftName) profileObj.shiftName = 'Abertura';

    profileObj.shifts = {};
    profileObj.dailyHours = {};
    profileObj.dailyAssignedRoles = {};
    profileObj.tacticalPositions = {};

    if (!empById[empId]) {
      orderedIds.push(empId);
    }
    empById[empId] = profileObj;
  }

  var escSheet = ss.getSheetByName('Escalas_Mensais');
  if (escSheet && escSheet.getLastRow() > 0) {
    var escValues = escSheet.getDataRange().getValues();
    var escStartIdx = (escValues.length > 0 && String(escValues[0][0] || '').trim() === 'Chave (Ano-Mês::ID)') ? 1 : 0;
    for (var j = escStartIdx; j < escValues.length; j++) {
      var sRow = escValues[j];
      var monthKey = normalizeMonthKeyGas(sRow[1], sRow[0]);
      var targetEmpId = String(sRow[2] || '').trim();
      var targetEmp = empById[targetEmpId];
      if (!targetEmp || !monthKey) continue;

      try {
        var parsedShifts = sRow[5] ? JSON.parse(String(sRow[5])) : [];
        if (Array.isArray(parsedShifts)) targetEmp.shifts[monthKey] = parsedShifts;
      } catch (e1) {}

      try {
        var parsedHours = sRow[6] ? JSON.parse(String(sRow[6])) : [];
        if (Array.isArray(parsedHours) && parsedHours.length > 0) {
          targetEmp.dailyHours[monthKey] = parsedHours;
        }
      } catch (e2) {}

      if (sRow[7]) {
        try {
          var parsedMeta = JSON.parse(String(sRow[7]));
          if (parsedMeta && typeof parsedMeta === 'object') {
            if (parsedMeta.dailyAssignedRoles !== undefined) {
              targetEmp.dailyAssignedRoles[monthKey] = parsedMeta.dailyAssignedRoles;
            }
            if (parsedMeta.tacticalPositions !== undefined) {
              targetEmp.tacticalPositions[monthKey] = parsedMeta.tacticalPositions;
            }
            if (parsedMeta.decisionReasons !== undefined) {
              if (!targetEmp.decisionReasons) targetEmp.decisionReasons = {};
              targetEmp.decisionReasons[monthKey] = parsedMeta.decisionReasons;
            }
            if (parsedMeta.crossoverLockedDays !== undefined) {
              if (!targetEmp.crossoverLockedDays) targetEmp.crossoverLockedDays = {};
              targetEmp.crossoverLockedDays[monthKey] = parsedMeta.crossoverLockedDays;
            }
          }
        } catch (e3) {}
      }
    }
  }

  var result = [];
  for (var k = 0; k < orderedIds.length; k++) {
    result.push(empById[orderedIds[k]]);
  }
  return result;
}

function getRelationalEmployees() {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    return readRelationalEmployeesUnlocked();
  } finally {
    lock.releaseLock();
  }
}

function upsertRelationalEmployeesUnlocked(deltaPayload, allowShrink) {
  ensureRelationalMigrationUnlocked();
  var colSheet = getOrCreateSheet('Colaboradores');
  var escSheet = getOrCreateSheet('Escalas_Mensais');
  var now = new Date();

  var upsertProfiles = Array.isArray(deltaPayload.upsertProfiles) ? deltaPayload.upsertProfiles : [];
  var upsertMonths = Array.isArray(deltaPayload.upsertMonthSchedules) ? deltaPayload.upsertMonthSchedules : [];
  var deleteMonthKeys = Array.isArray(deltaPayload.deleteMonthRowKeys) ? deltaPayload.deleteMonthRowKeys : [];
  var purgeIds = (allowShrink && Array.isArray(deltaPayload.purgeEmployeeIds)) ? deltaPayload.purgeEmployeeIds : [];

  if (purgeIds.length > 0) {
    var beforePurge = readRelationalEmployeesUnlocked();
    if (beforePurge && beforePurge.length > 0) {
      saveVaultSnapshotLocked(JSON.stringify(beforePurge), beforePurge.length, 'pre_trash_purge');
    }
  }

  // 1) Upsert cirúrgico por emp_id na aba Colaboradores
  var colData = colSheet.getDataRange().getValues();
  var colRowByEmpId = {};
  var colUpsertStart = (colData.length > 0 && String(colData[0][0] || '').trim() === 'ID Colaborador') ? 1 : 0;
  for (var i = colUpsertStart; i < colData.length; i++) {
    var cid = String(colData[i][0] || '').trim();
    if (cid) colRowByEmpId[cid] = i + 1; // 1-indexed
  }

  var newColRows = [];
  for (var p = 0; p < upsertProfiles.length; p++) {
    var prof = upsertProfiles[p];
    if (!prof || !prof.empId || prof.empId === '__placeholder__') continue;
    var cRowValues = profileRecordToSheetRow(prof, now);
    var existingRowNum = colRowByEmpId[prof.empId];
    if (existingRowNum) {
      colSheet.getRange(existingRowNum, 1, 1, COLABORADORES_HEADERS.length).setValues([cRowValues]);
    } else {
      newColRows.push(cRowValues);
    }
  }
  if (newColRows.length > 0) {
    colSheet
      .getRange(colSheet.getLastRow() + 1, 1, newColRows.length, COLABORADORES_HEADERS.length)
      .setValues(newColRows);
  }

  // 2) Upsert cirúrgico por Chave (Ano-Mês::emp_id) na aba Escalas_Mensais
  var escData = escSheet.getDataRange().getValues();
  var escRowByKey = {};
  var escUpsertStart = (escData.length > 0 && String(escData[0][0] || '').trim() === 'Chave (Ano-Mês::ID)') ? 1 : 0;
  for (var j = escUpsertStart; j < escData.length; j++) {
    var rKey = String(escData[j][0] || '').trim();
    if (rKey) escRowByKey[rKey] = j + 1;
  }

  var newEscRows = [];
  for (var m = 0; m < upsertMonths.length; m++) {
    var sched = upsertMonths[m];
    if (!sched || !sched.empId || sched.empId === '__placeholder__' || !sched.monthKey) continue;
    var normalizedMk = normalizeMonthKeyGas(sched.monthKey, sched.rowKey);
    if (!isValidMonthKeyGas(normalizedMk)) continue;
    var sKey = normalizedMk + '::' + sched.empId;
    var sRowValues = monthRecordToSheetRow(sched, now);
    var existingEscRow = escRowByKey[sKey];
    if (existingEscRow) {
      escSheet.getRange(existingEscRow, 2).setNumberFormat('@');
      escSheet.getRange(existingEscRow, 1, 1, ESCALAS_MENSAIS_HEADERS.length).setValues([sRowValues]);
    } else {
      newEscRows.push(sRowValues);
    }
  }
  if (newEscRows.length > 0) {
    var escInsertStartRow = escSheet.getLastRow() + 1;
    escSheet.getRange(escInsertStartRow, 2, newEscRows.length, 1).setNumberFormat('@');
    escSheet
      .getRange(escInsertStartRow, 1, newEscRows.length, ESCALAS_MENSAIS_HEADERS.length)
      .setValues(newEscRows);
  }

  // 3) Remoção apenas de meses explicitamente limpos ou colaboradores explicitamente expurgados da Lixeira
  if (deleteMonthKeys.length > 0 || purgeIds.length > 0) {
    var delMonthMap = {};
    for (var dm = 0; dm < deleteMonthKeys.length; dm++) delMonthMap[String(deleteMonthKeys[dm])] = true;
    var purgeMap = {};
    for (var pg = 0; pg < purgeIds.length; pg++) purgeMap[String(purgeIds[pg])] = true;

    var latestEsc = escSheet.getDataRange().getValues();
    for (var er = latestEsc.length - 1; er >= 1; er--) {
      var ek = String(latestEsc[er][0] || '');
      var eEmp = String(latestEsc[er][2] || '');
      if (delMonthMap[ek] || purgeMap[eEmp]) {
        escSheet.deleteRow(er + 1);
      }
    }

    if (purgeIds.length > 0) {
      var latestCol = colSheet.getDataRange().getValues();
      for (var cr = latestCol.length - 1; cr >= 1; cr--) {
        var cEmp = String(latestCol[cr][0] || '');
        if (purgeMap[cEmp]) {
          colSheet.deleteRow(cr + 1);
        }
      }
    }
  }

  var assembledAfter = readRelationalEmployeesUnlocked() || [];
  if (assembledAfter.length > 0) {
    saveVaultSnapshotLocked(JSON.stringify(assembledAfter), assembledAfter.length, 'routine');
  }

  return {
    success: true,
    storageMode: 'relational_v3',
    updatedProfiles: upsertProfiles.length,
    updatedMonths: upsertMonths.length,
    purgedEmployees: purgeIds.length,
    totalEmployees: assembledAfter.length
  };
}

function upsertRelationalEmployees(deltaPayload, allowShrink) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    return upsertRelationalEmployeesUnlocked(deltaPayload, allowShrink);
  } finally {
    lock.releaseLock();
  }
}

function saveVaultSnapshotLocked(employeesStr, empCount, reason) {
  try {
    var vault = getOrCreateSheet('Vault_Snapshots');
    var vHash = computeGasHash(employeesStr);
    var rows = vault.getDataRange().getValues();
    if (rows.length > 1) {
      var lastRow = rows[rows.length - 1];
      var lastHash = String(lastRow[3] || '');
      if (lastHash === vHash) return;
      var lastCount = Number(lastRow[2] || 0);
      var lastDate = lastRow[0] instanceof Date ? lastRow[0].getTime() : 0;
      var minsSinceLast = (new Date().getTime() - lastDate) / 60000;
      // Salva sempre que mudar a quantidade de pessoas, for resgate/vacuum, ou a cada 20 min de edição
      if (lastCount === empCount && reason === 'routine' && minsSinceLast < 20) {
        return;
      }
    }
    var vaultRow = [new Date(), reason || 'auto', empCount, vHash];
    if (employeesStr.length <= CELL_CHUNK_SIZE) {
      vaultRow.push(employeesStr);
    } else {
      var vChunks = splitIntoChunksGas(employeesStr, CELL_CHUNK_SIZE);
      vaultRow.push(CHUNK_PREFIX + vChunks.length);
      for (var vc = 0; vc < vChunks.length; vc++) {
        vaultRow.push(vChunks[vc]);
      }
    }
    vault.getRange(vault.getLastRow() + 1, 1, 1, vaultRow.length).setValues([vaultRow]);
    if (vault.getLastRow() > 35) {
      vault.deleteRows(2, vault.getLastRow() - 31);
    }
  } catch (e) {
    logDebug('VAULT_WARN', e.toString());
  }
}

function setData(key, value, allowShrink) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var valueStr = typeof value === 'string' ? value : JSON.stringify(value);
    var sheet = getOrCreateSheet('Database');
    var rescuedCount = 0;

    if (key === 'riHappyEmployeesData') {
      var incomingParsed = JSON.parse(valueStr);
      if (!Array.isArray(incomingParsed)) {
        throw new Error('Formato inválido para riHappyEmployeesData (esperado Array).');
      }
      var incomingReal = stripPlaceholders(incomingParsed);
      ensureRelationalMigrationUnlocked();
      var prevRelational = readRelationalEmployeesUnlocked() || [];

      if (prevRelational.length > 0 && incomingReal.length === 0 && !allowShrink) {
        throw new Error('BLOQUEIO ANTI-PERDA: Tentativa de gravar lista vazia sobre ' + prevRelational.length + ' colaboradores foi bloqueada pela planilha.');
      }

      var purgeIdsFromLegacy = [];
      if (allowShrink && prevRelational.length > 0) {
        var keepMap = {};
        for (var ki = 0; ki < incomingReal.length; ki++) keepMap[incomingReal[ki].id] = true;
        for (var pi = 0; pi < prevRelational.length; pi++) {
          if (!keepMap[prevRelational[pi].id]) purgeIdsFromLegacy.push(prevRelational[pi].id);
        }
      }

      // Redireciona qualquer gravação legada (array completo) para o banco relacional v3 por ID!
      // Como o upsert por ID nunca apaga linhas ausentes sem purgeIds, o Anti-Drop ocorre nativamente!
      var fullDecomposed = decomposeRawEmployeesGas(incomingReal);
      var deleteMonthsFromLegacy = [];
      if (allowShrink && prevRelational.length > 0) {
        var incomingMonthKeyMap = {};
        for (var im = 0; im < fullDecomposed.monthSchedules.length; im++) {
          incomingMonthKeyMap[fullDecomposed.monthSchedules[im].rowKey] = true;
        }
        var prevDecomposed = decomposeRawEmployeesGas(prevRelational);
        for (var pm = 0; pm < prevDecomposed.monthSchedules.length; pm++) {
          var prevRowKey = prevDecomposed.monthSchedules[pm].rowKey;
          if (!incomingMonthKeyMap[prevRowKey]) {
            deleteMonthsFromLegacy.push(prevRowKey);
          }
        }
      }
      var relRes = upsertRelationalEmployeesUnlocked({
        schemaVersion: 3,
        isFullSync: true,
        upsertProfiles: fullDecomposed.profiles,
        upsertMonthSchedules: fullDecomposed.monthSchedules,
        deleteMonthRowKeys: deleteMonthsFromLegacy,
        purgeEmployeeIds: purgeIdsFromLegacy
      }, allowShrink);

      return {
        success: true,
        storageMode: 'relational_v3',
        rescuedCount: Math.max(0, relRes.totalEmployees - incomingReal.length),
        versionHash: computeGasHash(JSON.stringify(incomingReal))
      };
    }

    var now = new Date();
    var versionHash = computeGasHash(valueStr);
    var rowCells = buildDatabaseRowCellsGas(key, valueStr, now, versionHash);
    var lastRow = sheet.getLastRow();
    var maxCols = Math.max(sheet.getLastColumn(), rowCells.length);

    if (lastRow >= 2) {
      var keysCol = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
      for (var rIdx = keysCol.length - 1; rIdx >= 0; rIdx--) {
        if (String(keysCol[rIdx][0]) === String(key)) {
          var targetRow = rIdx + 2;
          if (maxCols > rowCells.length) {
            sheet.getRange(targetRow, 1, 1, maxCols).clearContent();
          }
          sheet.getRange(targetRow, 1, 1, rowCells.length).setValues([rowCells]);
          SpreadsheetApp.flush();
          return { success: true, rescuedCount: rescuedCount, versionHash: versionHash };
        }
      }
    }

    sheet.getRange(lastRow + 1, 1, 1, rowCells.length).setValues([rowCells]);
    SpreadsheetApp.flush();
    return { success: true, rescuedCount: rescuedCount, versionHash: versionHash };
  } finally {
    lock.releaseLock();
  }
}

function getKeyHistory(targetKey) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var out = [];
    var seenHashes = {};

    if (targetKey === 'riHappyEmployeesData') {
      var relCurrent = readRelationalEmployeesUnlocked();
      if (Array.isArray(relCurrent) && relCurrent.length > 0) {
        var relStr = JSON.stringify(relCurrent);
        var relHash = computeGasHash(relStr);
        seenHashes[relHash] = true;
        out.push({
          source: 'Colaboradores_v3',
          updatedAt: new Date().toISOString(),
          hash: relHash,
          employeeCount: relCurrent.length,
          employees: relCurrent
        });
      }
    }

    var dbSheet = getOrCreateSheet('Database');
    var dbRows = dbSheet.getDataRange().getValues();
    for (var i = dbRows.length - 1; i >= 1; i--) {
      if (String(dbRows[i][0]) === String(targetKey) && dbRows[i][1]) {
        var rawStr = String(readDatabaseRowValueGas(dbRows[i]) || '');
        var h = String(dbRows[i][3] || computeGasHash(rawStr));
        if (!seenHashes[h]) {
          try {
            var parsed = stripPlaceholders(JSON.parse(rawStr));
            if (Array.isArray(parsed) && parsed.length > 0) {
              seenHashes[h] = true;
              out.push({
                source: 'Database',
                updatedAt: dbRows[i][2] ? new Date(dbRows[i][2]).toISOString() : '',
                hash: h,
                employeeCount: parsed.length,
                employees: parsed
              });
            }
          } catch (err) {}
        }
      }
      if (out.length >= 25) break;
    }

    if (targetKey === 'riHappyEmployeesData') {
      var ss = SpreadsheetApp.getActiveSpreadsheet();
      var vaultSheet = ss.getSheetByName('Vault_Snapshots');
      if (vaultSheet) {
        var vRows = vaultSheet.getDataRange().getValues();
        for (var j = vRows.length - 1; j >= 1; j--) {
          var vRaw = String(readChunkedValueGas(vRows[j], 4, 5, 5) || '');
          var vh = String(vRows[j][3] || computeGasHash(vRaw));
          if (vRaw && !seenHashes[vh]) {
            try {
              var vParsed = stripPlaceholders(JSON.parse(vRaw));
              if (Array.isArray(vParsed) && vParsed.length > 0) {
                seenHashes[vh] = true;
                out.push({
                  source: 'Vault_Snapshots',
                  updatedAt: vRows[j][0] ? new Date(vRows[j][0]).toISOString() : '',
                  hash: vh,
                  employeeCount: vParsed.length,
                  employees: vParsed
                });
              }
            } catch (err2) {}
          }
          if (out.length >= 40) break;
        }
      }
    }

    return out;
  } finally {
    lock.releaseLock();
  }
}

function getOrCreateSheet(sheetName) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    if (sheetName === 'Config') {
      sheet.appendRow(['Parâmetro', 'Valor', 'Última Alteração']);
    } else if (sheetName === 'DebugLog') {
      sheet.appendRow(['Data/Hora', 'Tipo', 'Detalhes', 'Payload']);
    } else if (sheetName === 'Vault_Snapshots') {
      sheet.appendRow(['Data/Hora', 'Motivo', 'Qtd Colaboradores', 'Carimbo Hash', 'Snapshot JSON']);
    } else if (sheetName === 'Colaboradores') {
      sheet.appendRow(COLABORADORES_HEADERS);
    } else if (sheetName === 'Escalas_Mensais') {
      sheet.appendRow(ESCALAS_MENSAIS_HEADERS);
    } else {
      sheet.appendRow(['Chave', 'Valor (JSON)', 'Última Atualização', 'Carimbo Hash']);
    }
    sheet.getRange(1, 1, 1, sheet.getLastColumn()).setFontWeight('bold').setBackground('#f3f3f3');
    try { sheet.setFrozenRows(1); } catch (eFreeze) {}
    
    var defaultSheets = ['Página1', 'Sheet1'];
    defaultSheets.forEach(function(name) {
      var defaultSheet = ss.getSheetByName(name);
      if (defaultSheet && ss.getSheets().length > 1 && defaultSheet.getLastRow() === 0) {
        try { ss.deleteSheet(defaultSheet); } catch (e) { }
      }
    });
  }
  return sheet;
}

function sanitizeLog(text) {
  if (!text) return '';
  return text.toString()
    .replace(/"password"[ ]*:[ ]*"[^"]*"/gi, '"password":"***"')
    .replace(/password=[^&"]*/gi, 'password=***')
    .replace(/"newPassword"[ ]*:[ ]*"[^"]*"/gi, '"newPassword":"***"')
    .replace(/"currentAdminPassword"[ ]*:[ ]*"[^"]*"/gi, '"currentAdminPassword":"***"')
    .replace(/"authToken"[ ]*:[ ]*"[^"]*"/gi, '"authToken":"***"')
    .replace(/authToken=[^&"]*/gi, 'authToken=***');
}

function logDebug(type, details, payload) {
  try {
    var sheet = getOrCreateSheet('DebugLog');
    sheet.appendRow([new Date(), type, sanitizeLog(details), sanitizeLog(payload || '')]);
    // Mantém apenas as últimas 100 linhas de log
    if (sheet.getLastRow() > 105) {
      sheet.deleteRows(2, 10);
    }
  } catch (e) {}
}

/**
 * Remove versões antigas excedentes com LockService (evita leitura vazia concorrente),
 * preservando as últimas 25 versões da escala de colaboradores (riHappyEmployeesData),
 * garantindo snapshot prévio em Vault_Snapshots (imune ao Vacuum) e 3 versões das demais chaves.
 */
function cleanupDatabase() {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var sheet = getOrCreateSheet('Database');
    var data = sheet.getDataRange().getValues();
    if (data.length <= 2) return 0;
    
    var rowsByKey = {};
    var headers = data[0];
    var totalOriginal = data.length - 1;
    var colCount = headers.length;
    
    for (var i = 1; i < data.length; i++) {
      var key = data[i][0];
      if (key) {
        if (!rowsByKey[key]) rowsByKey[key] = [];
        rowsByKey[key].push(data[i]);
      }
    }

    if (rowsByKey['riHappyEmployeesData'] && rowsByKey['riHappyEmployeesData'].length > 0) {
      var latestEmpRow = rowsByKey['riHappyEmployeesData'][rowsByKey['riHappyEmployeesData'].length - 1];
      try {
        var latestEmpRaw = readDatabaseRowValueGas(latestEmpRow);
        var parsedLatest = stripPlaceholders(JSON.parse(String(latestEmpRaw || '[]')));
        if (parsedLatest.length > 0) {
          saveVaultSnapshotLocked(JSON.stringify(parsedLatest), parsedLatest.length, 'pre_vacuum');
        }
      } catch (e) {}
    }
    
    var preservedRows = [headers];
    var maxColCount = colCount;
    for (var k in rowsByKey) {
      if (rowsByKey.hasOwnProperty(k)) {
        var list = rowsByKey[k];
        var keepLimit = k === 'riHappyEmployeesData' ? 25 : (k === 'riHappyRollingBackups' ? 10 : 3);
        var sliceStart = Math.max(0, list.length - keepLimit);
        for (var j = sliceStart; j < list.length; j++) {
          var row = list[j];
          // Preserva todas as colunas não-vazias (incluindo chunks __CHUNKED__ em colunas E+)
          var lastNonEmpty = colCount;
          for (var cIdx = row.length - 1; cIdx >= colCount; cIdx--) {
            if (row[cIdx] !== '' && row[cIdx] !== null && row[cIdx] !== undefined) {
              lastNonEmpty = cIdx + 1;
              break;
            }
          }
          if (lastNonEmpty > maxColCount) maxColCount = lastNonEmpty;
          preservedRows.push(row.slice(0, lastNonEmpty));
        }
      }
    }

    for (var pr = 0; pr < preservedRows.length; pr++) {
      while (preservedRows[pr].length < maxColCount) preservedRows[pr].push('');
    }
    
    var removedCount = totalOriginal - (preservedRows.length - 1);
    if (removedCount > 0) {
      sheet.clearContents();
      sheet.getRange(1, 1, preservedRows.length, maxColCount).setValues(preservedRows);
      SpreadsheetApp.flush();
    }
    
    return removedCount;
  } finally {
    lock.releaseLock();
  }
}

function constantTimeEquals(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function sha256Hex(text) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  var out = [];
  for (var i = 0; i < raw.length; i++) {
    var b = (raw[i] < 0 ? raw[i] + 256 : raw[i]).toString(16);
    out.push(b.length === 1 ? '0' + b : b);
  }
  return out.join('');
}

function hashPasswordWithSalt(plain, existingSalt) {
  var salt = existingSalt || Utilities.getUuid().replace(/-/g, '').substring(0, 16);
  return 'sha256:' + salt + ':' + sha256Hex(salt + ':' + plain);
}

function verifyStoredPassword(input, stored) {
  if (typeof input !== 'string' || !input || typeof stored !== 'string' || !stored) {
    return { valid: false, needsMigration: false };
  }
  if (stored.indexOf('sha256:') === 0) {
    var parts = stored.split(':');
    if (parts.length !== 3) return { valid: false, needsMigration: false };
    var expected = hashPasswordWithSalt(input, parts[1]);
    return { valid: constantTimeEquals(expected, stored), needsMigration: false };
  }
  return { valid: constantTimeEquals(input, stored), needsMigration: true };
}

var SESSION_TOKEN_TTL_SEC = 43200; // 12 horas

function checkApiRateLimit(bucket, maxPerMinute) {
  try {
    var cache = CacheService.getScriptCache();
    var minuteSlot = Math.floor(new Date().getTime() / 60000);
    var key = 'rl_' + bucket + '_' + minuteSlot;
    var current = parseInt(cache.get(key) || '0', 10) + 1;
    if (current > maxPerMinute) {
      return false;
    }
    cache.put(key, String(current), 65);
    return true;
  } catch (e) {
    return true;
  }
}

function getOrCreateTokenSecret() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get('api_token_secret_cache');
  if (cached) return cached;
  var secret = getConfig('api_token_secret');
  if (!secret) {
    secret = Utilities.getUuid() + '_' + new Date().getTime();
    setConfig('api_token_secret', secret);
  }
  cache.put('api_token_secret_cache', secret, 21600);
  return secret;
}

function rotateTokenSecret() {
  var nextSecret = Utilities.getUuid() + '_' + Math.floor(Math.random() * 1000000000) + '_' + new Date().getTime();
  setConfig('api_token_secret', nextSecret);
  try {
    var cache = CacheService.getScriptCache();
    cache.put('api_token_secret_cache', nextSecret, 21600);
  } catch (e) {}
  return nextSecret;
}

function issueSessionToken(role) {
  var exp = Math.floor(new Date().getTime() / 1000) + SESSION_TOKEN_TTL_SEC;
  var payload = role + '.' + exp;
  var sig = sha256Hex(getOrCreateTokenSecret() + ':' + payload);
  return payload + '.' + sig;
}

function verifySessionToken(token) {
  if (typeof token !== 'string' || !token) return { valid: false };
  var parts = token.split('.');
  if (parts.length !== 3) return { valid: false };
  var role = parts[0];
  if (role !== 'admin' && role !== 'viewer') return { valid: false };
  var exp = parseInt(parts[1], 10);
  var nowSec = Math.floor(new Date().getTime() / 1000);
  if (isNaN(exp) || exp < nowSec) return { valid: false };
  var expectedSig = sha256Hex(getOrCreateTokenSecret() + ':' + role + '.' + parts[1]);
  if (!constantTimeEquals(parts[2], expectedSig)) return { valid: false };
  return { valid: true, role: role };
}

function authorizeGasRequest(e, parsedBody, requireAdmin) {
  var adminConfigured = !!getConfig('admin_password');
  if (!adminConfigured) {
    return { allowed: true, role: 'admin' };
  }
  var token = (e && e.parameter && e.parameter.authToken) || (parsedBody && parsedBody.authToken) || '';
  var check = verifySessionToken(token);
  if (!check.valid) {
    return {
      allowed: false,
      code: 'AUTH_REQUIRED',
      error: 'Sessão expirada ou não autenticada. Faça login novamente.'
    };
  }
  if (requireAdmin && check.role !== 'admin') {
    return {
      allowed: false,
      code: 'FORBIDDEN',
      error: 'Operação restrita ao perfil administrador.'
    };
  }
  return { allowed: true, role: check.role };
}

function handleLoginRequest(password) {
  var cache = CacheService.getScriptCache();
  var attemptsKey = 'login_failed_attempts';
  var lockKey = 'login_lock_until';

  if (cache.get(lockKey)) {
    return buildCorsResponse(JSON.stringify({
      success: false,
      error: 'Muitas tentativas inválidas. Aguarde 5 minutos e tente novamente.'
    }));
  }

  var adminPass = getConfig('admin_password', 'admin');
  var viewerPass = getConfig('viewer_password', '1234');

  var adminCheck = verifyStoredPassword(password, adminPass);
  if (adminCheck.valid) {
    cache.remove(attemptsKey);
    if (adminCheck.needsMigration) {
      setConfig('admin_password', hashPasswordWithSalt(password));
    }
    return buildCorsResponse(JSON.stringify({
      success: true,
      role: 'admin',
      token: issueSessionToken('admin')
    }));
  }

  var viewerCheck = verifyStoredPassword(password, viewerPass);
  if (viewerCheck.valid) {
    cache.remove(attemptsKey);
    if (viewerCheck.needsMigration) {
      setConfig('viewer_password', hashPasswordWithSalt(password));
    }
    return buildCorsResponse(JSON.stringify({
      success: true,
      role: 'viewer',
      token: issueSessionToken('viewer')
    }));
  }

  var fails = parseInt(cache.get(attemptsKey) || '0', 10) + 1;
  if (fails >= 5) {
    cache.put(lockKey, '1', 300);
    cache.remove(attemptsKey);
    return buildCorsResponse(JSON.stringify({
      success: false,
      error: 'Muitas tentativas inválidas. Aguarde 5 minutos e tente novamente.'
    }));
  }
  cache.put(attemptsKey, String(fails), 300);
  return buildCorsResponse(JSON.stringify({ success: false, error: 'Senha incorreta' }));
}
`;
