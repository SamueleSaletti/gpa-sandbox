/**
 * Local-only persistence layer (localStorage), schema sanitization,
 * JSON backup import/export, CSV export, and realistic sample data.
 */

import { resolveNumericGrade, sanitizeLodeValue } from './calc.js';

export const STORAGE_KEY = 'libretto_universitario_v1';
export const SCHEMA_VERSION = 1;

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
 * Loads application state from localStorage safely.
 * @returns {object}
 */
export function loadState() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return sanitizeState({ settings: DEFAULT_SETTINGS, exams: [] });
    }
    return sanitizeState(JSON.parse(raw));
  } catch {
    return sanitizeState({ settings: DEFAULT_SETTINGS, exams: [] });
  }
}

/**
 * Saves application state to localStorage.
 * @param {object} state
 * @returns {{ ok: boolean, error?: string }}
 */
export function saveState(state) {
  try {
    const payload = sanitizeState({
      ...state,
      updatedAt: new Date().toISOString(),
    });
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return { ok: true, state: payload };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to save to localStorage',
    };
  }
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

/**
 * Realistic sample dataset for Italian Computer Engineering (Ingegneria Informatica).
 * Includes 30L, Idoneità, and 1 Planned forecast exam.
 *
 * @returns {Array<object>}
 */
export function getDemoExams() {
  return [
    {
      id: 'demo_1',
      name: 'Analisi Matematica I',
      grade: '26',
      cfu: 12,
      date: '2025-02-12',
      status: 'passed',
      excluded: false,
    },
    {
      id: 'demo_2',
      name: 'Fondamenti di Informatica',
      grade: '30',
      cfu: 9,
      date: '2025-02-24',
      status: 'passed',
      excluded: false,
    },
    {
      id: 'demo_3',
      name: 'Algebra Lineare e Geometria',
      grade: '27',
      cfu: 6,
      date: '2025-06-18',
      status: 'passed',
      excluded: false,
    },
    {
      id: 'demo_4',
      name: 'Lingua Inglese B2',
      grade: 'IDONEO',
      cfu: 3,
      date: '2025-07-02',
      status: 'passed',
      excluded: false,
    },
    {
      id: 'demo_5',
      name: 'Algoritmi e Strutture Dati',
      grade: '30L',
      cfu: 12,
      date: '2025-09-15',
      status: 'passed',
      excluded: false,
    },
    {
      id: 'demo_6',
      name: 'Basi di Dati',
      grade: '29',
      cfu: 9,
      date: '2026-01-28',
      status: 'passed',
      excluded: false,
    },
    {
      id: 'demo_7',
      name: 'Sistemi Operativi',
      grade: '28',
      cfu: 9,
      date: '2026-06-22',
      status: 'passed',
      excluded: false,
    },
    {
      id: 'demo_8',
      name: 'Ingegneria del Software',
      grade: '30',
      cfu: 9,
      date: '2027-01-20',
      status: 'planned',
      excluded: false,
    },
  ];
}
