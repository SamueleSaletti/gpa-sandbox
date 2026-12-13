/**
 * Pure calculation engine for the Italian University System (Libretto Universitario).
 * Zero DOM dependencies so it can be unit-tested directly in Node.js and imported in browser ES modules.
 */

/**
 * Validates and normalizes a custom 30L (Cum Laude) weight.
 * Accepts any finite numeric value >= 30; falls back to 30 otherwise.
 *
 * @param {number|string} lodeValue
 * @returns {number}
 */
export function sanitizeLodeValue(lodeValue) {
  const parsed = Number(lodeValue);
  return Number.isFinite(parsed) && parsed >= 30 ? parsed : 30;
}

/**
 * Resolves a stored grade string into its numeric value for average computations.
 * Returns null for "IDONEO" (Idoneità / Pass without grade) or invalid grades.
 *
 * @param {string|number} grade
 * @param {number} [lodeValue=30]
 * @returns {number|null}
 */
export function resolveNumericGrade(grade, lodeValue = 30) {
  if (grade === null || grade === undefined) return null;
  const normalized = String(grade).trim().toUpperCase();

  if (normalized === 'IDONEO' || normalized === 'IDONEITA' || normalized === 'PASS') {
    return null;
  }

  if (normalized === '30L') {
    return sanitizeLodeValue(lodeValue);
  }

  const numeric = Number(normalized);
  if (Number.isInteger(numeric) && numeric >= 18 && numeric <= 30) {
    return numeric;
  }

  return null;
}

/**
 * Computes weighted average, arithmetic average, graduation base (out of 110),
 * and CFU counts for a given array of exams.
 *
 * @param {Array<object>} exams
 * @param {number} [lodeValue=30]
 * @returns {object}
 */
export function computeMetricsSet(exams, lodeValue = 30) {
  let totalCfu = 0;
  let gradedCfu = 0;
  let weightedSum = 0;
  let arithmeticSum = 0;
  let gradedCount = 0;
  let idoneoCount = 0;

  for (const exam of exams) {
    const cfu = Number(exam.cfu);
    if (!Number.isFinite(cfu) || cfu <= 0) continue;

    totalCfu += cfu;

    const numericGrade = resolveNumericGrade(exam.grade, lodeValue);
    if (numericGrade === null) {
      idoneoCount += 1;
      continue;
    }

    gradedCount += 1;
    gradedCfu += cfu;
    weightedSum += numericGrade * cfu;
    arithmeticSum += numericGrade;
  }

  const weightedAvg = gradedCfu > 0 ? weightedSum / gradedCfu : null;
  const arithmeticAvg = gradedCount > 0 ? arithmeticSum / gradedCount : null;
  const graduationBase = weightedAvg !== null ? (weightedAvg * 110) / 30 : null;

  return {
    totalCfu,
    gradedCfu,
    examCount: exams.length,
    gradedCount,
    idoneoCount,
    weightedAvg,
    arithmeticAvg,
    graduationBase,
  };
}

/**
 * Computes baseline (real passed exams), simulated ("What-If" active exams),
 * deltas, and CFU progress metrics for the Executive Dashboard.
 *
 * @param {Array<object>} exams
 * @param {object} [settings]
 * @returns {object}
 */
export function calculateDashboardStats(exams = [], settings = {}) {
  const lodeValue = sanitizeLodeValue(settings.lodeValue);
  const targetCfu = Math.max(1, Number(settings.targetCfu) || 180);

  // Baseline always represents official passed exams, unaffected by temporary What-If obscuring
  const baselineExams = exams.filter((e) => e.status === 'passed');
  // Simulated includes every exam not currently obscured (both passed and planned)
  const simulatedExams = exams.filter((e) => !e.excluded);

  const baseline = computeMetricsSet(baselineExams, lodeValue);
  const simulated = computeMetricsSet(simulatedExams, lodeValue);

  const excludedCount = exams.filter((e) => Boolean(e.excluded)).length;
  const activePlannedCount = exams.filter((e) => e.status === 'planned' && !e.excluded).length;
  const totalPlannedCount = exams.filter((e) => e.status === 'planned').length;
  const isWhatIfActive = excludedCount > 0 || activePlannedCount > 0;

  const diffOrNull = (simVal, baseVal) =>
    simVal !== null && baseVal !== null ? simVal - baseVal : null;

  const deltas = isWhatIfActive
    ? {
        weightedAvg: diffOrNull(simulated.weightedAvg, baseline.weightedAvg),
        arithmeticAvg: diffOrNull(simulated.arithmeticAvg, baseline.arithmeticAvg),
        graduationBase: diffOrNull(simulated.graduationBase, baseline.graduationBase),
        cfu: simulated.totalCfu - baseline.totalCfu,
      }
    : {
        weightedAvg: null,
        arithmeticAvg: null,
        graduationBase: null,
        cfu: null,
      };

  const baselineProgressPct = Math.min(100, (baseline.totalCfu / targetCfu) * 100);
  const simulatedProgressPct = Math.min(100, (simulated.totalCfu / targetCfu) * 100);

  return {
    lodeValue,
    targetCfu,
    baseline,
    simulated,
    deltas,
    isWhatIfActive,
    excludedCount,
    activePlannedCount,
    totalPlannedCount,
    baselineProgressPct,
    simulatedProgressPct,
  };
}

/**
 * Builds the chronological exam-by-exam weighted average trend for Chart.js.
 * Ignores excluded exams and ungraded Idoneità entries.
 *
 * @param {Array<object>} exams
 * @param {number} [lodeValue=30]
 * @returns {Array<object>}
 */
export function buildWeightedTrendSeries(exams = [], lodeValue = 30) {
  const indexed = exams
    .map((exam, index) => ({ exam, index }))
    .filter(({ exam }) => !exam.excluded && resolveNumericGrade(exam.grade, lodeValue) !== null);

  indexed.sort((a, b) => {
    const dateA = a.exam.date || '9999-12-31';
    const dateB = b.exam.date || '9999-12-31';
    if (dateA !== dateB) return dateA.localeCompare(dateB);
    return a.index - b.index;
  });

  let cumulativeWeightedSum = 0;
  let cumulativeCfu = 0;

  return indexed.map(({ exam }) => {
    const numericGrade = resolveNumericGrade(exam.grade, lodeValue);
    const cfu = Number(exam.cfu);
    cumulativeWeightedSum += numericGrade * cfu;
    cumulativeCfu += cfu;

    return {
      id: exam.id,
      name: exam.name,
      grade: exam.grade,
      numericGrade,
      cfu,
      date: exam.date,
      status: exam.status,
      weightedAvg: Number((cumulativeWeightedSum / cumulativeCfu).toFixed(4)),
    };
  });
}

/**
 * Formats a numeric delta with sign and semantic tone.
 *
 * @param {number|null} delta
 * @param {number} [decimals=2]
 * @returns {{ text: string, tone: 'positive'|'negative'|'neutral' }|null}
 */
export function formatDelta(delta, decimals = 2) {
  if (delta === null || !Number.isFinite(delta)) return null;
  const threshold = 0.5 * Math.pow(10, -decimals);

  if (delta >= threshold) {
    return { text: `+${delta.toFixed(decimals)}`, tone: 'positive' };
  }
  if (delta <= -threshold) {
    return { text: delta.toFixed(decimals), tone: 'negative' };
  }
  return { text: `${(0).toFixed(decimals)}`, tone: 'neutral' };
}

export const FORECAST_GRADES = Object.freeze([
  '18', '19', '20', '21', '22', '23', '24', '25',
  '26', '27', '28', '29', '30', '30L',
]);

/**
 * Computes the projected weighted average, graduation base, and delta against
 * the current active weighted average for every possible grade (18..30, 30L)
 * of a hypothetical upcoming exam with `forecastCfu` credits.
 *
 * @param {Array<object>} exams
 * @param {number} forecastCfu
 * @param {object} [settings]
 * @returns {object}
 */
export function buildForecastTable(exams = [], forecastCfu = 6, settings = {}) {
  const lodeValue = sanitizeLodeValue(settings.lodeValue);
  const cfu = Number(forecastCfu);
  const validCfu = Number.isFinite(cfu) && cfu > 0 ? cfu : 0;

  const activeExams = exams.filter((e) => !e.excluded);
  const current = computeMetricsSet(activeExams, lodeValue);
  const currentSum =
    current.weightedAvg !== null ? current.weightedAvg * current.gradedCfu : 0;

  const rows = FORECAST_GRADES.map((grade) => {
    const numericGrade = resolveNumericGrade(grade, lodeValue);
    if (validCfu <= 0) {
      return {
        grade,
        numericGrade,
        weightedAvg: current.weightedAvg,
        graduationBase: current.graduationBase,
        delta: null,
      };
    }

    const totalCfu = current.gradedCfu + validCfu;
    const projectedWeightedAvg = (currentSum + numericGrade * validCfu) / totalCfu;
    const projectedGradBase = (projectedWeightedAvg * 110) / 30;
    const delta =
      current.weightedAvg !== null ? projectedWeightedAvg - current.weightedAvg : null;

    return {
      grade,
      numericGrade,
      weightedAvg: projectedWeightedAvg,
      graduationBase: projectedGradBase,
      delta,
    };
  });

  return {
    lodeValue,
    forecastCfu: validCfu,
    currentWeightedAvg: current.weightedAvg,
    currentGradedCfu: current.gradedCfu,
    rows,
  };
}
