import test from 'node:test';
import assert from 'node:assert/strict';

import {
  resolveNumericGrade,
  calculateDashboardStats,
  buildWeightedTrendSeries,
  buildForecastTable,
  formatDelta,
} from '../js/calc.js';
import {
  sanitizeExam,
  sanitizeState,
  parseImportedJson,
  exportExamsAsCsv,
  parseMyLibrettoCsv,
  mergeImportedExams,
} from '../js/storage.js';

test('resolveNumericGrade handles 18-30, custom 30L weights >= 30, and Idoneità', () => {
  assert.equal(resolveNumericGrade('18', 30), 18);
  assert.equal(resolveNumericGrade('30', 31), 30);
  assert.equal(resolveNumericGrade('30L', 30), 30);
  assert.equal(resolveNumericGrade('30L', 30.5), 30.5);
  assert.equal(resolveNumericGrade('30L', 31), 31);
  assert.equal(resolveNumericGrade('30L', 32.5), 32.5);
  assert.equal(resolveNumericGrade('30L', 33), 33);
  assert.equal(resolveNumericGrade('30L', 29.5), 30);
  assert.equal(resolveNumericGrade('30L', 'invalid'), 30);
  assert.equal(resolveNumericGrade('IDONEO', 31), null);
  assert.equal(resolveNumericGrade('17', 30), null);
});

test('calculateDashboardStats computes averages, base di laurea, and Idoneità CFU', () => {
  const exams = [
    { id: '1', name: 'Analisi I', grade: '24', cfu: 12, date: '2025-02-01', status: 'passed', excluded: false },
    { id: '2', name: 'Informatica', grade: '30L', cfu: 6, date: '2025-03-01', status: 'passed', excluded: false },
    { id: '3', name: 'Inglese B2', grade: 'IDONEO', cfu: 3, date: '2025-04-01', status: 'passed', excluded: false },
  ];

  // With 30L = 31: weighted = (24*12 + 31*6) / 18 = (288 + 186) / 18 = 474/18 = 26.3333...
  // arithmetic = (24 + 31) / 2 = 27.5
  // totalCfu = 12 + 6 + 3 = 21
  const stats = calculateDashboardStats(exams, { lodeValue: 31, targetCfu: 180 });

  assert.equal(stats.isWhatIfActive, false);
  assert.equal(stats.baseline.totalCfu, 21);
  assert.equal(stats.baseline.gradedCfu, 18);
  assert.ok(Math.abs(stats.baseline.weightedAvg - 474 / 18) < 1e-9);
  assert.equal(stats.baseline.arithmeticAvg, 27.5);
  assert.ok(Math.abs(stats.baseline.graduationBase - ((474 / 18) * 110) / 30) < 1e-9);
  assert.equal(stats.deltas.weightedAvg, null);
});

test('What-If obscuring and planned exams compute accurate deltas against baseline', () => {
  const exams = [
    { id: '1', name: 'Analisi I', grade: '20', cfu: 10, date: '2025-02-01', status: 'passed', excluded: true },
    { id: '2', name: 'Algoritmi', grade: '30', cfu: 10, date: '2025-03-01', status: 'passed', excluded: false },
    { id: '3', name: 'Reti', grade: '30', cfu: 10, date: '2026-06-01', status: 'planned', excluded: false },
  ];

  // Baseline: passed exams only (20*10 + 30*10)/20 = 25.00, CFU = 20
  // Simulated: !excluded -> Algoritmi(30, 10) + Reti(30, 10) = 30.00, CFU = 20
  const stats = calculateDashboardStats(exams, { lodeValue: 30, targetCfu: 180 });

  assert.equal(stats.isWhatIfActive, true);
  assert.equal(stats.excludedCount, 1);
  assert.equal(stats.activePlannedCount, 1);
  assert.equal(stats.baseline.weightedAvg, 25);
  assert.equal(stats.simulated.weightedAvg, 30);
  assert.equal(stats.deltas.weightedAvg, 5);
  assert.equal(formatDelta(stats.deltas.weightedAvg).text, '+5.00');
  assert.equal(formatDelta(stats.deltas.weightedAvg).tone, 'positive');
  assert.equal(formatDelta(-0.184).text, '-0.18');
  assert.equal(formatDelta(-0.184).tone, 'negative');
});

test('buildWeightedTrendSeries sorts chronologically and excludes Idoneità and obscured exams', () => {
  const exams = [
    { id: 'b', name: 'Second', grade: '30', cfu: 6, date: '2025-07-10', status: 'passed', excluded: false },
    { id: 'a', name: 'First', grade: '24', cfu: 6, date: '2025-02-10', status: 'passed', excluded: false },
    { id: 'c', name: 'Idoneita', grade: 'IDONEO', cfu: 3, date: '2025-05-01', status: 'passed', excluded: false },
    { id: 'd', name: 'Obscured', grade: '18', cfu: 12, date: '2025-03-01', status: 'passed', excluded: true },
  ];

  const series = buildWeightedTrendSeries(exams, 30);
  assert.equal(series.length, 2);
  assert.equal(series[0].id, 'a');
  assert.equal(series[0].weightedAvg, 24);
  assert.equal(series[1].id, 'b');
  assert.equal(series[1].weightedAvg, 27);
});

test('buildForecastTable simulates every grade 18..30 and 30L with accurate deltas', () => {
  const exams = [
    { id: '1', name: 'Analisi I', grade: '24', cfu: 10, date: '2025-02-01', status: 'passed', excluded: false },
    { id: '2', name: 'Fisica', grade: '28', cfu: 10, date: '2025-03-01', status: 'passed', excluded: false },
  ];
  // Current weighted avg = 26.00 over 20 CFU. Simulating a 10-CFU exam:
  // With 29 -> (26*20 + 29*10)/30 = 810/30 = 27.00 -> delta +1.00
  // With 30L (31) -> (26*20 + 31*10)/30 = 830/30 = 27.6667 -> delta +1.6667
  const table = buildForecastTable(exams, 10, { lodeValue: 31 });
  assert.equal(table.currentWeightedAvg, 26);
  assert.equal(table.rows.length, 14); // 18..30 (13) + 30L (1)

  const row29 = table.rows.find((r) => r.grade === '29');
  assert.equal(row29.weightedAvg, 27);
  assert.equal(row29.delta, 1);

  const row30L = table.rows.find((r) => r.grade === '30L');
  assert.equal(row30L.numericGrade, 31);
  assert.ok(Math.abs(row30L.weightedAvg - 830 / 30) < 1e-9);
  assert.ok(Math.abs(row30L.delta - (830 / 30 - 26)) < 1e-9);
});

test('storage validation, JSON import, and CSV export handle valid and malformed inputs', () => {
  const sampleExams = [
    { id: '1', name: 'Analisi I', grade: '26', cfu: 12, date: '2025-02-01', status: 'passed', excluded: false },
    { id: '2', name: 'Algoritmi', grade: '30L', cfu: 9, date: '2025-06-01', status: 'passed', excluded: false },
  ];
  const state = sanitizeState({ settings: { lodeValue: 32.5, targetCfu: 120 }, exams: sampleExams });
  assert.equal(state.exams.length, 2);
  assert.equal(state.settings.lodeValue, 32.5);
  assert.equal(state.settings.targetCfu, 120);

  const rejectedLode = sanitizeState({ settings: { lodeValue: 29 }, exams: [] });
  assert.equal(rejectedLode.settings.lodeValue, 30);

  const imported = parseImportedJson(JSON.stringify(state));
  assert.equal(imported.ok, true);
  assert.equal(imported.state.exams.length, 2);

  const badImport = parseImportedJson('{bad json');
  assert.equal(badImport.ok, false);

  assert.equal(sanitizeExam({ name: 'Test, "Special"', grade: '30L', cfu: 9 }).grade, '30L');

  const csv = exportExamsAsCsv(
    [{ name: 'Analisi, Parte I', grade: '30L', cfu: 12, date: '2025-02-01', status: 'passed', excluded: false }],
    31
  );
  assert.match(csv, /^Exam Name,Grade,Numeric Value,CFU,Date,Status,Excluded/);
  assert.match(csv, /"Analisi, Parte I",30L,31,12,2025-02-01,passed,false/);
});

test('parseMyLibrettoCsv parses MyLibretto CSV rows, trims fields, maps 30L/ID, converts DD/MM/YYYY, and merges safely', () => {
  const rawCsv = `\uFEFFEsame,Voto,CFU,Data
"Fondamenti di Informatica",24,9.0,"14/01/2025"
"Lingua inglese ",id,3.0,"15/09/2024"
"Ricerca Operativa",30l,6.0,"16/01/2026"
"Analisi I, Modulo A",28,12.0,"05/02/2025"
"Broken Row",17,6.0,"01/01/2025"
`;

  const parsed = parseMyLibrettoCsv(rawCsv);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.skippedCount, 1);
  assert.equal(parsed.exams.length, 4);

  const [ex1, ex2, ex3, ex4] = parsed.exams;
  assert.deepEqual(
    { name: ex1.name, grade: ex1.grade, cfu: ex1.cfu, date: ex1.date, status: ex1.status, excluded: ex1.excluded },
    { name: 'Fondamenti di Informatica', grade: '24', cfu: 9, date: '2025-01-14', status: 'passed', excluded: false }
  );
  assert.deepEqual(
    { name: ex2.name, grade: ex2.grade, cfu: ex2.cfu, date: ex2.date },
    { name: 'Lingua inglese', grade: 'IDONEO', cfu: 3, date: '2024-09-15' }
  );
  assert.deepEqual(
    { name: ex3.name, grade: ex3.grade, cfu: ex3.cfu, date: ex3.date },
    { name: 'Ricerca Operativa', grade: '30L', cfu: 6, date: '2026-01-16' }
  );
  assert.equal(ex4.name, 'Analisi I, Modulo A');

  // Verify Merge skips case-insensitive duplicates by exam name
  const existing = [
    { id: 'old_1', name: 'fondamenti di informatica', grade: '25', cfu: 9, date: '2025-01-14', status: 'passed', excluded: false },
  ];
  const { merged, addedCount, duplicateCount } = mergeImportedExams(existing, parsed.exams);
  assert.equal(addedCount, 3);
  assert.equal(duplicateCount, 1);
  assert.equal(merged.length, 4);

  const emptyErr = parseMyLibrettoCsv('Esame,Voto,CFU,Data\n');
  assert.equal(emptyErr.ok, false);
});
