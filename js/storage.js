/**
 * Local-only persistence layer (IndexedDB), schema sanitization,
 * JSON backup import/export, and CSV export.
 */

import { resolveNumericGrade, sanitizeLodeValue } from './calc.js';

export const STORAGE_KEY = 'libretto_universitario_v1';
export const SCHEMA_VERSION = 1;
export const DB_NAME = 'LibrettoUniversitarioDB';
let writeQueue = Promise.resolve();
let dbPromise;

function openDatabase() {
  if (!('indexedDB' in window)) return Promise.reject(new Error('IndexedDB is unavailable'));
  if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('exams')) db.createObjectStore('exams', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

export async function requestPersistentStorage() {
  try {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch { return false; }
}

export const DEFAULT_SETTINGS = Object.freeze({
  theme: 'dark',
  privacyMode: false,
  lodeValue: 30,
  targetCfu: 180,
});

/**
 * Generates a unique exam ID.
 * @returns {string}
 */
export function generateExamId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ex_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `ex_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Validates and normalizes a single exam entry.
 * Returns null if required fields (name, grade, cfu) are invalid.
 *
 * @param {object} raw
 * @returns {object|null}
 */
export function sanitizeExam(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const name = String(raw.name ?? '').trim();
  if (!name) return null;

  const rawGrade = String(raw.grade ?? '').trim().toUpperCase();
  let grade = null;
  if (rawGrade === '30L') {
    grade = '30L';
  } else if (rawGrade === 'IDONEO' || rawGrade === 'IDONEITA' || rawGrade === 'PASS') {
    grade = 'IDONEO';
  } else {
    const num = Number(rawGrade);
    if (Number.isInteger(num) && num >= 18 && num <= 30) {
      grade = String(num);
    }
  }
  if (!grade) return null;

  const cfu = Number(raw.cfu);
  if (!Number.isFinite(cfu) || cfu <= 0 || cfu > 60) return null;

  const rawDate = String(raw.date ?? '').trim();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
    ? rawDate
    : new Date().toISOString().slice(0, 10);

  const status = raw.status === 'planned' ? 'planned' : 'passed';
  const excluded = Boolean(raw.excluded);
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : generateExamId();

  return {
    id,
    name: name.slice(0, 120),
    grade,
    cfu: Math.round(cfu * 10) / 10,
    date,
    status,
    excluded,
  };
}

/**
 * Sanitizes a full application state object against the v1 schema.
 *
 * @param {object} raw
 * @returns {object}
 */
export function sanitizeState(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const rawSettings = input.settings && typeof input.settings === 'object' ? input.settings : {};

  const theme = rawSettings.theme === 'light' ? 'light' : 'dark';
  const privacyMode = Boolean(rawSettings.privacyMode);
  const lodeValue = sanitizeLodeValue(rawSettings.lodeValue);
  const parsedTargetCfu = Number(rawSettings.targetCfu);
  const targetCfu =
    Number.isFinite(parsedTargetCfu) && parsedTargetCfu >= 30 && parsedTargetCfu <= 600
      ? Math.round(parsedTargetCfu)
      : 180;

  const exams = Array.isArray(input.exams)
    ? input.exams.map(sanitizeExam).filter(Boolean)
    : [];

  return {
    schemaVersion: SCHEMA_VERSION,
    updatedAt:
      typeof input.updatedAt === 'string' && input.updatedAt
        ? input.updatedAt
        : new Date().toISOString(),
    settings: {
      theme,
      privacyMode,
      lodeValue,
      targetCfu,
    },
    exams,
  };
}

/**
 * Loads application state from IndexedDB, migrating the legacy localStorage key when needed.
 * @returns {object}
 */
export async function loadState() {
  const db = await openDatabase();
  const tx = db.transaction(['exams', 'settings'], 'readonly');
  const [exams, settings] = await Promise.all([
    new Promise((resolve, reject) => { const r = tx.objectStore('exams').getAll(); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); }),
    new Promise((resolve, reject) => { const r = tx.objectStore('settings').get('app'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); }),
  ]);
  let state = sanitizeState({ exams, settings: settings?.value });
  if (!exams.length && !settings) {
    try {
      const legacy = window.localStorage.getItem(STORAGE_KEY);
      if (legacy) {
        const migrated = sanitizeState(JSON.parse(legacy));
        await saveState(migrated);
        window.localStorage.removeItem(STORAGE_KEY);
        state = migrated;
      }
    } catch { /* Keep legacy data intact if migration cannot be completed. */ }
  }
  return state;
}

/**
 * Saves application state to IndexedDB.
 * @param {object} state
 * @returns {{ ok: boolean, error?: string }}
 */
export function saveState(state) {
    const payload = sanitizeState({
      ...state,
      updatedAt: new Date().toISOString(),
    });
    const task = writeQueue.then(async () => {
      const db = await openDatabase();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(['exams', 'settings'], 'readwrite');
        const examStore = tx.objectStore('exams');
        examStore.clear();
        payload.exams.forEach((exam) => examStore.put(exam));
        tx.objectStore('settings').put({ id: 'app', value: payload.settings });
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      requestPersistentStorage();
      return { ok: true, state: payload };
    });
    writeQueue = task.catch(() => {});
    return task;
}

/**
 * Serializes state to a formatted JSON backup string.
 * @param {object} state
 * @returns {string}
 */
export function exportStateAsJson(state) {
  const clean = sanitizeState(state);
  return JSON.stringify(clean, null, 2);
}

/**
 * Parses and validates an imported JSON backup string.
 * Accepts either a full schema object `{ settings, exams }` or a bare array of exams.
 *
 * @param {string} jsonText
 * @param {object} [fallbackSettings]
 * @returns {{ ok: true, state: object } | { ok: false, error: string }}
 */
export function parseImportedJson(jsonText, fallbackSettings = DEFAULT_SETTINGS) {
  try {
    const parsed = JSON.parse(jsonText);
    if (Array.isArray(parsed)) {
      const exams = parsed.map(sanitizeExam).filter(Boolean);
      if (parsed.length > 0 && exams.length === 0) {
        return { ok: false, error: 'No valid exam records found in JSON array.' };
      }
      return {
        ok: true,
        state: sanitizeState({ settings: fallbackSettings, exams }),
      };
    }

    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.exams)) {
      return {
        ok: false,
        error: 'Invalid backup format. Expected a JSON object with an "exams" array.',
      };
    }

    const sanitized = sanitizeState(parsed);
    if (parsed.exams.length > 0 && sanitized.exams.length === 0) {
      return { ok: false, error: 'All exam entries in the backup failed validation.' };
    }

    return { ok: true, state: sanitized };
  } catch {
    return { ok: false, error: 'Malformed JSON file. Please select a valid Libretto backup.' };
  }
}

function escapeCsvField(value) {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generates an RFC-4180 CSV export of all exams.
 *
 * @param {Array<object>} exams
 * @param {number} [lodeValue=30]
 * @returns {string}
 */
export function exportExamsAsCsv(exams, lodeValue = 30) {
  const header = ['Exam Name', 'Grade', 'Numeric Value', 'CFU', 'Date', 'Status', 'Excluded'];
  const rows = exams.map((exam) => {
    const numeric = resolveNumericGrade(exam.grade, lodeValue);
    return [
      exam.name,
      exam.grade,
      numeric !== null ? numeric : '',
      exam.cfu,
      exam.date,
      exam.status,
      exam.excluded ? 'true' : 'false',
    ]
      .map(escapeCsvField)
      .join(',');
  });

  return [header.join(','), ...rows].join('\r\n');
}

function parseCsvLine(line) {
  const fields = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }

  fields.push(current.trim());
  return fields;
}

function parseItalianDateToIso(rawDate) {
  const trimmed = String(rawDate ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }

  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (!match) return null;

  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const check = new Date(year, month - 1, day);
  if (
    check.getFullYear() !== year ||
    check.getMonth() !== month - 1 ||
    check.getDate() !== day
  ) {
    return null;
  }

  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Parses a MyLibretto-formatted CSV export:
 *   Esame,Voto,CFU,Data
 *   "Fondamenti di Informatica",24,9.0,"14/01/2025"
 *   "Lingua inglese ",ID,3.0,"15/09/2024"
 *   "Ricerca Operativa",30L,6.0,"16/01/2026"
 *
 * @param {string} csvText
 * @returns {{ ok: true, exams: Array<object>, skippedCount: number } | { ok: false, error: string }}
 */
export function parseMyLibrettoCsv(csvText) {
  const cleaned = String(csvText ?? '').replace(/^\uFEFF/, '');
  const lines = cleaned.split(/\r?\n/);

  const exams = [];
  let skippedCount = 0;
  let checkedHeader = false;

  for (const rawLine of lines) {
    if (!rawLine.trim()) continue;
    const fields = parseCsvLine(rawLine);

    if (!checkedHeader) {
      checkedHeader = true;
      const col0 = (fields[0] || '').toLowerCase();
      const col1 = (fields[1] || '').toLowerCase();
      if (col0 === 'esame' && col1 === 'voto') {
        continue;
      }
    }

    if (fields.length < 4) {
      skippedCount += 1;
      continue;
    }

    const name = fields[0].trim();
    const rawGrade = fields[1].trim().toUpperCase();
    const rawCfu = fields[2].trim().replace(',', '.');
    const rawDate = fields[3].trim();

    let mappedGrade = null;
    if (rawGrade === '30L') {
      mappedGrade = '30L';
    } else if (rawGrade === 'ID' || rawGrade === 'IDONEO' || rawGrade === 'IDONEITA') {
      mappedGrade = 'IDONEO';
    } else if (/^\d+$/.test(rawGrade)) {
      const n = Number(rawGrade);
      if (Number.isInteger(n) && n >= 18 && n <= 30) {
        mappedGrade = String(n);
      }
    }

    const isoDate = parseItalianDateToIso(rawDate);
    const parsedCfu = Number(rawCfu);

    const exam =
      mappedGrade && isoDate && Number.isFinite(parsedCfu)
        ? sanitizeExam({
            id: generateExamId(),
            name,
            grade: mappedGrade,
            cfu: parsedCfu,
            date: isoDate,
            status: 'passed',
            excluded: false,
          })
        : null;

    if (exam) {
      exams.push(exam);
    } else {
      skippedCount += 1;
    }
  }

  if (exams.length === 0) {
    return {
      ok: false,
      error: 'No valid MyLibretto exam rows found. Expected columns: Esame,Voto,CFU,Data.',
    };
  }

  return { ok: true, exams, skippedCount };
}

/**
 * Merges imported exams into existing exams, skipping any whose trimmed
 * exam name (case-insensitive) already exists.
 *
 * @param {Array<object>} existingExams
 * @param {Array<object>} importedExams
 * @returns {{ merged: Array<object>, addedCount: number, duplicateCount: number }}
 */
export function mergeImportedExams(existingExams = [], importedExams = []) {
  const seenNames = new Set(
    existingExams.map((e) => String(e.name ?? '').trim().toLowerCase())
  );

  const added = [];
  let duplicateCount = 0;

  for (const exam of importedExams) {
    const key = String(exam.name ?? '').trim().toLowerCase();
    if (!key || seenNames.has(key)) {
      duplicateCount += 1;
      continue;
    }
    seenNames.add(key);
    added.push(exam);
  }

  return {
    merged: [...existingExams, ...added],
    addedCount: added.length,
    duplicateCount,
  };
}
