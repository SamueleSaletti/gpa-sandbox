import {
  resolveNumericGrade,
  calculateDashboardStats,
  buildWeightedTrendSeries,
  buildForecastTable,
  formatDelta,
} from './js/calc.js';
import {
  loadState,
  saveState,
  requestPersistentStorage,
  generateExamId,
  sanitizeExam,
  exportStateAsJson,
  parseImportedJson,
  exportExamsAsCsv,
  parseMyLibrettoCsv,
  mergeImportedExams,
} from './js/storage.js';

const GRADE_OPTIONS = [
  '18', '19', '20', '21', '22', '23', '24', '25',
  '26', '27', '28', '29', '30', '30L', 'IDONEO',
];

const MASK = '\u2022\u2022\u2022';

// ---------------------------------------------------------------------------
// Application State
// ---------------------------------------------------------------------------
let state = { settings: { theme: 'dark', privacyMode: false, lodeValue: 30, targetCfu: 180 }, exams: [] };
let storageProtected = false;
let activeView = 'home';
let activeFilter = 'all';
let activeSort = 'date-desc';
let chartInstance = null;
let toastTimer = null;
let deferredInstallPrompt = null;
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

// Modal draft state
let formGrade = '28';
let forecastCfu = 9;
let deleteArmed = false;
let clearAllArmed = false;
let pendingCsvExams = null;

// ---------------------------------------------------------------------------
// DOM References
// ---------------------------------------------------------------------------
const el = {
  metaThemeColor: document.getElementById('meta-theme-color'),
  headerWhatIfPill: document.getElementById('header-whatif-pill'),
  viewHome: document.getElementById('view-home'),
  viewExams: document.getElementById('view-exams'),
  navTabs: document.querySelectorAll('.nav-tab'),
  navExamsBadge: document.getElementById('nav-exams-badge'),

  whatIfBanner: document.getElementById('whatif-banner'),
  whatIfBannerText: document.getElementById('whatif-banner-text'),
  btnResetWhatIf: document.getElementById('btn-reset-whatif'),
  examsMiniWeighted: document.getElementById('exams-mini-weighted'),
  examsMiniDelta: document.getElementById('exams-mini-delta'),
  btnExamsResetWhatIf: document.getElementById('btn-exams-reset-whatif'),

  btnPrivacyToggle: document.getElementById('btn-privacy-toggle'),
  btnThemeToggle: document.getElementById('btn-theme-toggle'),
  btnSettingsOpen: document.getElementById('btn-settings-open'),
  btnInstallApp: document.getElementById('btn-install-app'),
  installGuideBackdrop: document.getElementById('install-guide-backdrop'),
  btnCloseInstallGuide: document.getElementById('btn-close-install-guide'),
  btnOpenForecast: document.getElementById('btn-open-forecast'),

  metricWeightedAvg: document.getElementById('metric-weighted-avg'),
  metricWeightedBaseline: document.getElementById('metric-weighted-baseline'),
  metricArithmeticAvg: document.getElementById('metric-arithmetic-avg'),
  metricGradBase: document.getElementById('metric-grad-base'),
  deltaWeightedAvg: document.getElementById('delta-weighted-avg'),
  deltaArithmeticAvg: document.getElementById('delta-arithmetic-avg'),
  deltaGradBase: document.getElementById('delta-grad-base'),
  deltaCfu: document.getElementById('delta-cfu'),

  metricExamCountPill: document.getElementById('metric-exam-count-pill'),
  heroLodeWeight: document.getElementById('hero-lode-weight'),
  metricCfuCurrent: document.getElementById('metric-cfu-current'),
  metricCfuTarget: document.getElementById('metric-cfu-target'),
  metricCfuPct: document.getElementById('metric-cfu-pct'),
  cfuProgressTrack: document.getElementById('cfu-progress-track'),
  cfuBarBaseline: document.getElementById('cfu-bar-baseline'),
  cfuBarSimulated: document.getElementById('cfu-bar-simulated'),

  trendCanvas: document.getElementById('trend-chart'),
  chartEmptyState: document.getElementById('chart-empty-state'),
  chartPointsBadge: document.getElementById('chart-points-badge'),

  selectSort: document.getElementById('select-sort'),
  filterChips: document.querySelectorAll('.filter-chip'),
  examList: document.getElementById('exam-list'),
  emptyLibrettoState: document.getElementById('empty-libretto-state'),
  emptyFilterState: document.getElementById('empty-filter-state'),
  btnEmptyAdd: document.getElementById('btn-empty-add'),
  btnAddExam: document.getElementById('btn-add-exam'),

  examModalBackdrop: document.getElementById('exam-modal-backdrop'),
  examModalTitle: document.getElementById('exam-modal-title'),
  examForm: document.getElementById('exam-form'),
  examIdInput: document.getElementById('exam-id-input'),
  examNameInput: document.getElementById('exam-name-input'),
  examCfuInput: document.getElementById('exam-cfu-input'),
  examDateInput: document.getElementById('exam-date-input'),
  examFormError: document.getElementById('exam-form-error'),
  gradeGrid: document.getElementById('grade-grid'),
  gradeSelectedLabel: document.getElementById('grade-selected-label'),
  cfuChips: document.querySelectorAll('.cfu-chip'),
  btnDeleteExam: document.getElementById('btn-delete-exam'),
  btnDeleteExamLabel: document.getElementById('btn-delete-exam-label'),

  forecastModalBackdrop: document.getElementById('forecast-modal-backdrop'),
  forecastBaselineSubtitle: document.getElementById('forecast-baseline-subtitle'),
  forecastCfuInput: document.getElementById('forecast-cfu-input'),
  forecastCfuChips: document.querySelectorAll('.forecast-cfu-chip'),
  forecastTableBody: document.getElementById('forecast-table-body'),

  settingsModalBackdrop: document.getElementById('settings-modal-backdrop'),
  settingsLodeValue: document.getElementById('settings-lode-value'),
  lodeOptions: document.querySelectorAll('.lode-option'),
  settingsTargetCfu: document.getElementById('settings-target-cfu'),
  targetPresets: document.querySelectorAll('.target-preset'),
  btnExportJson: document.getElementById('btn-export-json'),
  inputImportJson: document.getElementById('input-import-json'),
  inputImportCsv: document.getElementById('input-import-csv'),
  btnExportCsv: document.getElementById('btn-export-csv'),
  btnClearAll: document.getElementById('btn-clear-all'),
  btnClearAllLabel: document.getElementById('btn-clear-all-label'),

  csvImportModalBackdrop: document.getElementById('csv-import-modal-backdrop'),
  csvImportSummary: document.getElementById('csv-import-summary'),
  btnCsvMerge: document.getElementById('btn-csv-merge'),
  btnCsvReplace: document.getElementById('btn-csv-replace'),

  toastPill: document.getElementById('toast-pill'),
};

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------
function showToast(message) {
  el.toastPill.textContent = message;
  el.toastPill.classList.add('is-visible');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toastPill.classList.remove('is-visible');
  }, 2600);
}

function refreshIcons() {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

function setInstallButtonVisible(visible) {
  el.btnInstallApp.classList.toggle('hidden', !visible);
  el.btnInstallApp.classList.toggle('inline-flex', visible);
}

function openInstallGuide() {
  el.installGuideBackdrop.classList.add('is-open');
  el.installGuideBackdrop.setAttribute('aria-hidden', 'false');
  refreshIcons();
}

function closeInstallGuide() {
  el.installGuideBackdrop.classList.remove('is-open');
  el.installGuideBackdrop.setAttribute('aria-hidden', 'true');
}

function initializeInstallPrompt() {
  if (isStandalone()) {
    setInstallButtonVisible(false);
    return;
  }

  const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent);
  if (isIos) setInstallButtonVisible(true);

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    if (!isStandalone()) setInstallButtonVisible(true);
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    setInstallButtonVisible(false);
    showToast('App installata con successo.');
  });

  window.matchMedia('(display-mode: standalone)').addEventListener?.('change', (event) => {
    if (event.matches || window.navigator.standalone === true) setInstallButtonVisible(false);
  });
}

function persistAndRender() {
  saveState(state).then((result) => {
    state = result.state;
    requestPersistentStorage().then((persisted) => { storageProtected = persisted; renderSettingsControls(); });
  }).catch((err) => showToast(`Storage error: ${err.message}`));
  renderApp();
}

function formatShortDate(isoDate) {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const dateObj = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(dateObj.getTime())) return isoDate;
  return dateObj.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function downloadTextFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------------------------------------------------------------------------
// Theme & Privacy Helpers
// ---------------------------------------------------------------------------
function applyTheme() {
  const isLight = state.settings.theme === 'light';
  document.documentElement.setAttribute('data-theme', isLight ? 'light' : 'dark');
  el.metaThemeColor.setAttribute('content', isLight ? '#F4F5F7' : '#0A0A0C');

  el.btnThemeToggle.innerHTML = isLight
    ? '<i data-lucide="moon" class="h-4 w-4"></i>'
    : '<i data-lucide="sun" class="h-4 w-4"></i>';
}

function applyPrivacyControls() {
  const isPrivate = state.settings.privacyMode;
  el.btnPrivacyToggle.setAttribute('aria-pressed', String(isPrivate));
  el.btnPrivacyToggle.classList.toggle('ring-2', isPrivate);
  el.btnPrivacyToggle.classList.toggle('ring-emerald-500/50', isPrivate);
  el.btnPrivacyToggle.classList.toggle('text-emerald-400', isPrivate);
  el.btnPrivacyToggle.innerHTML = isPrivate
    ? '<i data-lucide="shield" class="h-4 w-4"></i>'
    : '<i data-lucide="shield-off" class="h-4 w-4"></i>';
}

function renderNavigation() {
  const isHome = activeView === 'home';
  el.viewHome.classList.toggle('hidden', !isHome);
  el.viewExams.classList.toggle('hidden', isHome);
  el.navExamsBadge.textContent = String(state.exams.length);

  el.navTabs.forEach((tab) => {
    const isActive = tab.dataset.navView === activeView;
    tab.setAttribute('aria-current', isActive ? 'page' : 'false');
    tab.className = `nav-tab tactile flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2.5 text-xs font-bold ${
      isActive
        ? 'bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30'
        : 'text-secondary-token hover:text-primary-token'
    }`;
  });
}

function switchView(view) {
  activeView = view === 'exams' ? 'exams' : 'home';
  renderNavigation();
  if (activeView === 'home') {
    const stats = calculateDashboardStats(state.exams, state.settings);
    renderTrendChart(stats);
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
  refreshIcons();
}

// ---------------------------------------------------------------------------
// Delta Badge Renderer
// ---------------------------------------------------------------------------
function renderDeltaBadge(badgeEl, deltaValue, decimals = 2, suffix = '') {
  const formatted = formatDelta(deltaValue, decimals);
  if (!formatted) {
    badgeEl.className = 'hidden';
    badgeEl.textContent = '';
    return;
  }

  const isPrivate = state.settings.privacyMode;
  const toneClasses = {
    positive: 'bg-emerald-500/15 text-emerald-400 ring-emerald-500/30',
    negative: 'bg-rose-500/15 text-rose-400 ring-rose-500/30',
    neutral: 'bg-slate-500/15 text-secondary-token ring-slate-500/20',
  };

  const labelText = isPrivate ? MASK : `${formatted.text}${suffix}`;
  badgeEl.className = `tabular-nums inline-flex items-center rounded-lg px-1.5 py-0.5 text-[11px] font-bold ring-1 ${
    isPrivate ? toneClasses.neutral : toneClasses[formatted.tone]
  }`;
  badgeEl.textContent = labelText;
}

// ---------------------------------------------------------------------------
// Dashboard Rendering
// ---------------------------------------------------------------------------
function renderDashboard(stats) {
  const isPrivate = state.settings.privacyMode;
  const { baseline, simulated, deltas, isWhatIfActive } = stats;

  // What-If Banner & Header Pill
  el.headerWhatIfPill.classList.toggle('hidden', !isWhatIfActive);
  el.headerWhatIfPill.classList.toggle('inline-flex', isWhatIfActive);

  if (isWhatIfActive) {
    const parts = [];
    if (stats.excludedCount > 0) {
      parts.push(`${stats.excludedCount} obscured`);
    }
    if (stats.activePlannedCount > 0) {
      parts.push(`${stats.activePlannedCount} planned`);
    }
    el.whatIfBannerText.textContent = `What-If Simulation (${parts.join(' · ')}): comparing projected metrics vs. your official passed baseline.`;
    el.whatIfBanner.classList.remove('hidden');
    el.whatIfBanner.classList.add('flex');
    el.btnResetWhatIf.classList.toggle('hidden', stats.excludedCount === 0);
  } else {
    el.whatIfBanner.classList.add('hidden');
    el.whatIfBanner.classList.remove('flex');
  }

  // Primary KPIs
  const formatMetric = (val) => {
    if (isPrivate) return MASK;
    return val !== null ? val.toFixed(2) : '--';
  };

  el.metricWeightedAvg.textContent = formatMetric(simulated.weightedAvg);
  el.metricArithmeticAvg.textContent = formatMetric(simulated.arithmeticAvg);
  el.metricGradBase.textContent = formatMetric(simulated.graduationBase);
  el.examsMiniWeighted.textContent = formatMetric(simulated.weightedAvg);

  if (isWhatIfActive && baseline.weightedAvg !== null) {
    el.metricWeightedBaseline.textContent = `Official baseline: ${
      isPrivate ? MASK : baseline.weightedAvg.toFixed(2)
    }`;
    el.metricWeightedBaseline.classList.remove('hidden');
  } else {
    el.metricWeightedBaseline.classList.add('hidden');
  }

  // Delta Badges
  renderDeltaBadge(el.deltaWeightedAvg, deltas.weightedAvg, 2);
  renderDeltaBadge(el.examsMiniDelta, deltas.weightedAvg, 2);
  el.btnExamsResetWhatIf.classList.toggle('hidden', stats.excludedCount === 0);
  renderDeltaBadge(el.deltaArithmeticAvg, deltas.arithmeticAvg, 2);
  renderDeltaBadge(el.deltaGradBase, deltas.graduationBase, 2);
  renderDeltaBadge(
    el.deltaCfu,
    deltas.cfu !== null && deltas.cfu !== 0 ? deltas.cfu : null,
    0,
    ' CFU'
  );

  // Counts & 30L weight pill
  el.heroLodeWeight.textContent = String(stats.lodeValue);
  el.metricExamCountPill.textContent = `${simulated.examCount} ${
    simulated.examCount === 1 ? 'exam' : 'exams'
  }`;

  // CFU Progress Bar
  el.metricCfuCurrent.textContent = String(simulated.totalCfu);
  el.metricCfuTarget.textContent = String(stats.targetCfu);
  const pctRounded = Math.round(stats.simulatedProgressPct);
  el.metricCfuPct.textContent = `(${pctRounded}%)`;

  el.cfuProgressTrack.setAttribute('aria-valuemax', String(stats.targetCfu));
  el.cfuProgressTrack.setAttribute('aria-valuenow', String(simulated.totalCfu));

  // Baseline bar shows official passed CFU (excluding obscured? No, show official non-excluded passed CFU vs total simulated)
  const officialActiveCfu = state.exams
    .filter((e) => e.status === 'passed' && !e.excluded)
    .reduce((sum, e) => sum + (Number(e.cfu) || 0), 0);
  const officialActivePct = Math.min(100, (officialActiveCfu / stats.targetCfu) * 100);

  el.cfuBarBaseline.style.width = `${officialActivePct.toFixed(2)}%`;
  el.cfuBarSimulated.style.width = `${stats.simulatedProgressPct.toFixed(2)}%`;
}

// ---------------------------------------------------------------------------
// Chart.js Trend Chart
// ---------------------------------------------------------------------------
function renderTrendChart(stats) {
  const series = buildWeightedTrendSeries(state.exams, stats.lodeValue);
  const isPrivate = state.settings.privacyMode;
  const isLight = state.settings.theme === 'light';

  el.chartPointsBadge.textContent = `${series.length} ${series.length === 1 ? 'pt' : 'pts'}`;

  if (series.length === 0) {
    el.chartEmptyState.classList.remove('hidden');
    if (chartInstance) {
      chartInstance.destroy();
      chartInstance = null;
    }
    return;
  }

  el.chartEmptyState.classList.add('hidden');

  if (typeof window.Chart === 'undefined') {
    return;
  }

  const ctx = el.trendCanvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 0, 220);
  gradient.addColorStop(0, isLight ? 'rgba(5, 150, 105, 0.22)' : 'rgba(52, 211, 153, 0.25)');
  gradient.addColorStop(1, 'rgba(52, 211, 153, 0)');

  const lineColor = isLight ? '#059669' : '#34D399';
  const plannedColor = isLight ? '#4F46E5' : '#818CF8';
  const gridColor = isLight ? 'rgba(15, 23, 42, 0.07)' : 'rgba(255, 255, 255, 0.06)';
  const tickColor = isLight ? '#64748B' : '#71717A';

  const labels = series.map((pt, idx) => `#${idx + 1}`);
  const dataPoints = series.map((pt) => pt.weightedAvg);
  const pointColors = series.map((pt) => (pt.status === 'planned' ? plannedColor : lineColor));

  const values = series.map((pt) => pt.weightedAvg);
  const minVal = Math.max(18, Math.floor((Math.min(...values) - 0.8) * 2) / 2);
  const maxVal = Math.ceil((Math.max(...values) + 0.5) * 2) / 2;

  if (chartInstance) {
    chartInstance.destroy();
  }

  chartInstance = new window.Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Weighted Average',
          data: dataPoints,
          borderColor: lineColor,
          backgroundColor: gradient,
          borderWidth: 2.5,
          fill: true,
          tension: 0.35,
          pointRadius: series.length > 18 ? 3 : 4.5,
          pointHoverRadius: 6,
          pointBackgroundColor: pointColors,
          pointBorderColor: isLight ? '#FFFFFF' : '#141417',
          pointBorderWidth: 2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 300 },
      interaction: {
        mode: 'index',
        intersect: false,
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: isLight ? '#0F172A' : '#1C1C21',
          titleColor: '#F4F4F6',
          bodyColor: '#D4D4D8',
          borderColor: 'rgba(255,255,255,0.12)',
          borderWidth: 1,
          padding: 10,
          cornerRadius: 12,
          displayColors: false,
          callbacks: {
            title(items) {
              const idx = items[0]?.dataIndex ?? 0;
              const item = series[idx];
              return item ? item.name : '';
            },
            label(item) {
              const pt = series[item.dataIndex];
              if (!pt) return '';
              if (isPrivate) {
                return `Avg: ${MASK} · Grade: ${MASK} (${pt.cfu} CFU)`;
              }
              const tag = pt.status === 'planned' ? ' [Planned]' : '';
              return `Avg: ${pt.weightedAvg.toFixed(2)} · Grade: ${pt.grade} (${pt.cfu} CFU)${tag}`;
            },
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: {
            color: tickColor,
            font: { family: 'Plus Jakarta Sans', size: 11, weight: '600' },
          },
        },
        y: {
          min: minVal,
          max: maxVal > minVal ? maxVal : minVal + 1,
          grid: { color: gridColor },
          border: { display: false },
          ticks: {
            color: tickColor,
            font: { family: 'Plus Jakarta Sans', size: 11, weight: '600' },
            callback(value) {
              return isPrivate ? MASK : Number(value).toFixed(1);
            },
          },
        },
      },
    },
  });
}

// ---------------------------------------------------------------------------
// Exam List Rendering
// ---------------------------------------------------------------------------
function getFilteredAndSortedExams() {
  const filtered = state.exams.filter((exam) => {
    if (activeFilter === 'passed') return exam.status === 'passed';
    if (activeFilter === 'planned') return exam.status === 'planned';
    if (activeFilter === 'excluded') return Boolean(exam.excluded);
    return true;
  });

  const lode = state.settings.lodeValue;
  return [...filtered].sort((a, b) => {
    if (activeSort === 'date-asc') {
      return (a.date || '').localeCompare(b.date || '');
    }
    if (activeSort === 'grade-desc') {
      const ga = resolveNumericGrade(a.grade, lode) ?? -1;
      const gb = resolveNumericGrade(b.grade, lode) ?? -1;
      if (gb !== ga) return gb - ga;
      return (b.date || '').localeCompare(a.date || '');
    }
    if (activeSort === 'cfu-desc') {
      if (b.cfu !== a.cfu) return b.cfu - a.cfu;
      return (b.date || '').localeCompare(a.date || '');
    }
    // Default: date-desc
    return (b.date || '').localeCompare(a.date || '');
  });
}

function getGradeBadgeClasses(exam, isPrivate) {
  if (isPrivate) {
    return 'app-elevated text-secondary-token';
  }
  if (exam.grade === '30L') {
    return 'bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/30';
  }
  if (exam.grade === 'IDONEO') {
    return 'bg-sky-500/15 text-sky-400 ring-1 ring-sky-500/30';
  }
  if (exam.status === 'planned') {
    return 'bg-indigo-500/15 text-indigo-400 ring-1 ring-indigo-500/30';
  }
  const num = Number(exam.grade);
  if (num >= 28) {
    return 'bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30';
  }
  return 'app-elevated text-primary-token';
}

function renderFilterPills() {
  const counts = {
    all: state.exams.length,
    excluded: state.exams.filter((e) => e.excluded).length,
  };

  const labels = {
    all: 'All',
    excluded: 'Excluded',
  };

  el.filterChips.forEach((chip) => {
    const key = chip.dataset.filter;
    const isActive = key === activeFilter;
    chip.textContent = `${labels[key]} (${counts[key] ?? 0})`;
    chip.setAttribute('aria-selected', String(isActive));
    chip.className = `filter-chip tactile tabular-nums shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold ${
      isActive
        ? 'bg-emerald-500 text-slate-950 shadow-sm'
        : 'app-elevated text-secondary-token hover:text-primary-token'
    }`;
  });
}

function renderExamList() {
  renderFilterPills();

  const totalCount = state.exams.length;
  el.emptyLibrettoState.classList.toggle('hidden', totalCount > 0);

  if (totalCount === 0) {
    el.emptyFilterState.classList.add('hidden');
    el.examList.innerHTML = '';
    return;
  }

  const visibleExams = getFilteredAndSortedExams();
  el.emptyFilterState.classList.toggle('hidden', visibleExams.length > 0);

  const isPrivate = state.settings.privacyMode;
  el.examList.innerHTML = '';

  const fragment = document.createDocumentFragment();

  for (const exam of visibleExams) {
    const li = document.createElement('li');
    li.className = `app-card rounded-2xl p-3.5 sm:p-4 flex items-center gap-3 ${
      exam.excluded ? 'exam-card-excluded' : ''
    }`;
    li.dataset.examId = exam.id;

    // Grade Badge
    const gradeBadge = document.createElement('button');
    gradeBadge.type = 'button';
    gradeBadge.className = `exam-grade-value tactile tabular-nums flex h-12 w-14 shrink-0 flex-col items-center justify-center rounded-2xl text-sm font-extrabold ${getGradeBadgeClasses(
      exam,
      isPrivate
    )}`;
    gradeBadge.setAttribute('aria-label', `Edit ${exam.name}`);
    gradeBadge.textContent = isPrivate
      ? MASK
      : exam.grade === 'IDONEO'
      ? 'IDN'
      : exam.grade;
    gradeBadge.addEventListener('click', () => openExamModal(exam.id));

    // Middle Metadata (tapping opens edit drawer)
    const infoBtn = document.createElement('button');
    infoBtn.type = 'button';
    infoBtn.className = 'min-w-0 flex-1 text-left focus:outline-none';
    infoBtn.addEventListener('click', () => openExamModal(exam.id));

    const titleRow = document.createElement('div');
    titleRow.className = 'flex flex-wrap items-center gap-1.5';

    const titleSpan = document.createElement('span');
    titleSpan.className = 'exam-title truncate text-sm font-bold text-primary-token sm:text-[15px]';
    titleSpan.textContent = exam.name;
    titleRow.appendChild(titleSpan);

    if (exam.excluded) {
      const exPill = document.createElement('span');
      exPill.className =
        'inline-flex items-center rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-400 ring-1 ring-rose-500/30';
      exPill.textContent = 'Excluded';
      titleRow.appendChild(exPill);
    }

    if (exam.status === 'planned') {
      const planPill = document.createElement('span');
      planPill.className =
        'inline-flex items-center rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-indigo-400 ring-1 ring-indigo-500/30';
      planPill.textContent = 'Planned';
      titleRow.appendChild(planPill);
    }

    const metaRow = document.createElement('div');
    metaRow.className = 'mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-token tabular-nums';

    const cfuPill = document.createElement('span');
    cfuPill.className = 'font-semibold text-secondary-token';
    cfuPill.textContent = `${exam.cfu} CFU`;
    metaRow.appendChild(cfuPill);

    const dot = document.createElement('span');
    dot.textContent = '·';
    metaRow.appendChild(dot);

    const dateSpan = document.createElement('span');
    dateSpan.textContent = formatShortDate(exam.date);
    metaRow.appendChild(dateSpan);

    if (exam.grade === 'IDONEO' && !isPrivate) {
      const idnNote = document.createElement('span');
      idnNote.className = 'text-[11px] text-sky-400 font-medium';
      idnNote.textContent = '· Idoneità';
      metaRow.appendChild(idnNote);
    }

    infoBtn.appendChild(titleRow);
    infoBtn.appendChild(metaRow);

    // Prominent What-If Eye / Visibility Toggle Button
    const eyeBtn = document.createElement('button');
    eyeBtn.type = 'button';
    eyeBtn.className = `tactile flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
      exam.excluded
        ? 'bg-rose-500/15 text-rose-400 ring-1 ring-rose-500/30'
        : 'app-elevated text-secondary-token hover:text-primary-token'
    }`;
    eyeBtn.setAttribute(
      'aria-label',
      exam.excluded
        ? `Include ${exam.name} back in calculation`
        : `Obscure ${exam.name} from calculation`
    );
    eyeBtn.setAttribute('aria-pressed', String(Boolean(exam.excluded)));
    eyeBtn.title = exam.excluded ? 'Include exam' : 'Obscure exam (What-If)';
    eyeBtn.innerHTML = exam.excluded
      ? '<i data-lucide="eye-off" class="h-4 w-4"></i>'
      : '<i data-lucide="eye" class="h-4 w-4"></i>';
    eyeBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      toggleExamExclusion(exam.id);
    });

    li.appendChild(gradeBadge);
    li.appendChild(infoBtn);
    li.appendChild(eyeBtn);
    fragment.appendChild(li);
  }

  el.examList.appendChild(fragment);
  refreshIcons();
}

// ---------------------------------------------------------------------------
// Full Render Cycle
// ---------------------------------------------------------------------------
function renderApp() {
  applyTheme();
  applyPrivacyControls();
  renderNavigation();

  const stats = calculateDashboardStats(state.exams, state.settings);
  renderDashboard(stats);
  renderTrendChart(stats);
  renderExamList();
  renderSettingsControls();
  if (el.forecastModalBackdrop.classList.contains('is-open')) {
    renderForecastModal();
  }
  refreshIcons();
}

// ---------------------------------------------------------------------------
// Exam CRUD & What-If Actions
// ---------------------------------------------------------------------------
function toggleExamExclusion(examId) {
  state.exams = state.exams.map((exam) =>
    exam.id === examId ? { ...exam, excluded: !exam.excluded } : exam
  );
  persistAndRender();
}

function resetAllExclusions() {
  state.exams = state.exams.map((exam) =>
    exam.excluded ? { ...exam, excluded: false } : exam
  );
  persistAndRender();
  showToast('All obscured exams restored.');
}

function renderGradePicker() {
  el.gradeGrid.innerHTML = '';
  el.gradeSelectedLabel.textContent = formGrade === 'IDONEO' ? 'Idoneità' : formGrade;

  for (const option of GRADE_OPTIONS) {
    const isSelected = option === formGrade;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(isSelected));
    btn.textContent = option === 'IDONEO' ? 'Idoneo' : option;

    const spanClass = option === 'IDONEO' ? 'col-span-2 sm:col-span-2' : '';
    btn.className = `tactile tabular-nums rounded-xl py-2 text-xs font-bold ${spanClass} ${
      isSelected
        ? 'bg-emerald-500 text-slate-950 shadow-sm'
        : 'app-elevated text-secondary-token hover:text-primary-token'
    }`;

    btn.addEventListener('click', () => {
      formGrade = option;
      renderGradePicker();
    });
    el.gradeGrid.appendChild(btn);
  }
}

function openExamModal(examId = null) {
  deleteArmed = false;
  el.btnDeleteExamLabel.textContent = 'Delete';
  el.examFormError.classList.add('hidden');

  const existing = examId ? state.exams.find((e) => e.id === examId) : null;

  if (existing) {
    el.examModalTitle.textContent = 'Edit Exam';
    el.examIdInput.value = existing.id;
    el.examNameInput.value = existing.name;
    el.examCfuInput.value = String(existing.cfu);
    el.examDateInput.value = existing.date;
    formGrade = existing.grade;
    el.btnDeleteExam.classList.remove('hidden');
    el.btnDeleteExam.classList.add('inline-flex');
  } else {
    el.examModalTitle.textContent = 'Add Exam';
    el.examIdInput.value = '';
    el.examNameInput.value = '';
    el.examCfuInput.value = '9';
    el.examDateInput.value = new Date().toISOString().slice(0, 10);
    formGrade = '28';
    el.btnDeleteExam.classList.add('hidden');
    el.btnDeleteExam.classList.remove('inline-flex');
  }

  renderGradePicker();
  el.examModalBackdrop.classList.add('is-open');
  refreshIcons();
  setTimeout(() => el.examNameInput.focus(), 80);
}

function closeExamModal() {
  el.examModalBackdrop.classList.remove('is-open');
}

function handleExamSubmit(ev) {
  ev.preventDefault();
  el.examFormError.classList.add('hidden');

  const editingId = el.examIdInput.value.trim();
  const existing = editingId ? state.exams.find((e) => e.id === editingId) : null;

  const candidate = sanitizeExam({
    id: editingId || generateExamId(),
    name: el.examNameInput.value,
    grade: formGrade,
    cfu: el.examCfuInput.value,
    date: el.examDateInput.value,
    status: 'passed',
    excluded: existing ? existing.excluded : false,
  });

  if (!candidate) {
    el.examFormError.textContent =
      'Please enter a valid exam name, CFU (1–60), grade, and date.';
    el.examFormError.classList.remove('hidden');
    return;
  }

  if (existing) {
    state.exams = state.exams.map((e) => (e.id === existing.id ? candidate : e));
    showToast(`Updated "${candidate.name}"`);
  } else {
    state.exams = [candidate, ...state.exams];
    showToast(`Added "${candidate.name}"`);
  }

  closeExamModal();
  persistAndRender();
}

function handleExamDelete() {
  const editingId = el.examIdInput.value.trim();
  if (!editingId) return;

  if (!deleteArmed) {
    deleteArmed = true;
    el.btnDeleteExamLabel.textContent = 'Confirm Delete?';
    return;
  }

  const removed = state.exams.find((e) => e.id === editingId);
  state.exams = state.exams.filter((e) => e.id !== editingId);
  closeExamModal();
  persistAndRender();
  if (removed) {
    showToast(`Deleted "${removed.name}"`);
  }
}

// ---------------------------------------------------------------------------
// Forecast Simulator Screen (18..30L impact table)
// ---------------------------------------------------------------------------
function renderForecastModal() {
  const isPrivate = state.settings.privacyMode;
  const table = buildForecastTable(state.exams, forecastCfu, state.settings);

  if (document.activeElement !== el.forecastCfuInput) {
    el.forecastCfuInput.value = String(forecastCfu);
  }

  el.forecastCfuChips.forEach((chip) => {
    const chipCfu = Number(chip.dataset.forecastCfu);
    const isActive = chipCfu === Number(forecastCfu);
    chip.className = `forecast-cfu-chip tactile flex-1 rounded-xl py-2 text-xs font-semibold tabular-nums ${
      isActive
        ? 'bg-indigo-500/25 text-indigo-300 ring-1 ring-indigo-500/40'
        : 'app-elevated text-secondary-token hover:text-primary-token'
    }`;
  });

  if (table.currentWeightedAvg !== null) {
    const avgLabel = isPrivate ? MASK : table.currentWeightedAvg.toFixed(2);
    el.forecastBaselineSubtitle.textContent = `Current Media: ${avgLabel} (${table.currentGradedCfu} graded CFU)`;
  } else {
    el.forecastBaselineSubtitle.textContent = 'No graded exams yet — showing standalone score';
  }

  el.forecastTableBody.innerHTML = '';

  if (table.forecastCfu <= 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 3;
    td.className = 'px-4 py-8 text-center text-xs text-muted-token';
    td.textContent = 'Enter a CFU weight greater than 0 to simulate outcomes.';
    tr.appendChild(td);
    el.forecastTableBody.appendChild(tr);
    return;
  }

  // Show highest grades (30L down to 18) at the top
  const rowsDesc = [...table.rows].reverse();
  const fragment = document.createDocumentFragment();

  for (const row of rowsDesc) {
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-white/[0.02] transition-colors';

    // Column 1: Grade
    const tdGrade = document.createElement('td');
    tdGrade.className = 'px-3.5 py-2.5';
    const badge = document.createElement('span');
    badge.className = `tabular-nums inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-bold ${
      row.grade === '30L'
        ? 'bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/30'
        : Number(row.grade) >= 28
        ? 'bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30'
        : 'app-elevated text-primary-token'
    }`;
    badge.textContent = row.grade;
    tdGrade.appendChild(badge);
    if (row.grade === '30L' && table.lodeValue !== 30) {
      const hint = document.createElement('span');
      hint.className = 'ml-1.5 tabular-nums text-[11px] text-muted-token';
      hint.textContent = `(${table.lodeValue})`;
      tdGrade.appendChild(hint);
    }

    // Column 2: Resulting Weighted Average + Base di Laurea
    const tdMedia = document.createElement('td');
    tdMedia.className = 'px-3.5 py-2.5 tabular-nums';
    const mediaMain = document.createElement('span');
    mediaMain.className = 'font-bold text-primary-token';
    mediaMain.textContent = isPrivate
      ? MASK
      : row.weightedAvg !== null
      ? row.weightedAvg.toFixed(2)
      : '--';
    tdMedia.appendChild(mediaMain);

    if (!isPrivate && row.graduationBase !== null) {
      const baseSub = document.createElement('span');
      baseSub.className = 'ml-2 text-[11px] text-muted-token';
      baseSub.textContent = `(${row.graduationBase.toFixed(1)}/110)`;
      tdMedia.appendChild(baseSub);
    }

    // Column 3: Variation (Delta)
    const tdDelta = document.createElement('td');
    tdDelta.className = 'px-3.5 py-2.5 text-right';
    const deltaSpan = document.createElement('span');
    renderDeltaBadge(deltaSpan, row.delta, 2);
    if (deltaSpan.className === 'hidden') {
      deltaSpan.className = 'tabular-nums text-xs text-muted-token';
      deltaSpan.textContent = '--';
    }
    tdDelta.appendChild(deltaSpan);

    tr.appendChild(tdGrade);
    tr.appendChild(tdMedia);
    tr.appendChild(tdDelta);
    fragment.appendChild(tr);
  }

  el.forecastTableBody.appendChild(fragment);
}

function openForecastModal() {
  renderForecastModal();
  el.forecastModalBackdrop.classList.add('is-open');
  refreshIcons();
}

function closeForecastModal() {
  el.forecastModalBackdrop.classList.remove('is-open');
}

// ---------------------------------------------------------------------------
// Settings & Data Portability
// ---------------------------------------------------------------------------
function renderSettingsControls() {
  const status = document.getElementById('storage-status');
  if (status) status.textContent = `Archiviazione Locale: ${storageProtected ? 'Protetta (IndexedDB)' : 'Standard (IndexedDB)'}`;
  if (document.activeElement !== el.settingsLodeValue) {
    el.settingsLodeValue.value = String(state.settings.lodeValue);
  }

  el.lodeOptions.forEach((btn) => {
    const val = Number(btn.dataset.lodeOption);
    const isActive = val === Number(state.settings.lodeValue);
    btn.className = `lode-option tactile tabular-nums flex-1 rounded-xl py-2 text-xs font-semibold ${
      isActive
        ? 'bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/40'
        : 'app-elevated text-secondary-token hover:text-primary-token'
    }`;
  });

  if (document.activeElement !== el.settingsTargetCfu) {
    el.settingsTargetCfu.value = String(state.settings.targetCfu);
  }

  el.targetPresets.forEach((btn) => {
    const preset = Number(btn.dataset.targetPreset);
    const isActive = preset === Number(state.settings.targetCfu);
    btn.className = `target-preset tactile flex-1 rounded-xl py-2 text-xs font-semibold tabular-nums ${
      isActive
        ? 'bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/40'
        : 'app-elevated text-secondary-token hover:text-primary-token'
    }`;
  });
}

function openSettingsModal() {
  clearAllArmed = false;
  el.btnClearAllLabel.textContent = 'Clear All Exams';
  renderSettingsControls();
  el.settingsModalBackdrop.classList.add('is-open');
  refreshIcons();
}

function closeSettingsModal() {
  el.settingsModalBackdrop.classList.remove('is-open');
}

function handleJsonImport(ev) {
  const file = ev.target.files?.[0];
  ev.target.value = '';
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    const parsed = parseImportedJson(String(reader.result || ''), state.settings);
    if (!parsed.ok) {
      showToast(parsed.error);
      return;
    }
    state = parsed.state;
    closeSettingsModal();
    persistAndRender();
    showToast(`Imported ${state.exams.length} exams successfully.`);
  };
  reader.readAsText(file);
}

function closeCsvImportModal() {
  pendingCsvExams = null;
  el.csvImportModalBackdrop.classList.remove('is-open');
}

function openCsvImportModal(exams, skippedCount) {
  pendingCsvExams = exams;
  const skippedNote = skippedCount > 0 ? ` (${skippedCount} skipped)` : '';
  el.csvImportSummary.textContent = `Found ${exams.length} valid ${
    exams.length === 1 ? 'exam' : 'exams'
  } in CSV${skippedNote}. You currently have ${state.exams.length} saved ${
    state.exams.length === 1 ? 'exam' : 'exams'
  }. Merge or replace?`;
  el.csvImportModalBackdrop.classList.add('is-open');
  refreshIcons();
}

function handleCsvImport(ev) {
  const file = ev.target.files?.[0];
  ev.target.value = '';
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    const parsed = parseMyLibrettoCsv(String(reader.result || ''));
    if (!parsed.ok) {
      showToast(parsed.error);
      return;
    }

    if (state.exams.length === 0) {
      state.exams = parsed.exams;
      closeSettingsModal();
      persistAndRender();
      showToast(`Imported ${parsed.exams.length} exams from CSV.`);
      return;
    }

    openCsvImportModal(parsed.exams, parsed.skippedCount);
  };
  reader.readAsText(file);
}

// ---------------------------------------------------------------------------
// Event Wiring
// ---------------------------------------------------------------------------
function bindEvents() {
  // Header & Floating Bar Actions
  el.btnThemeToggle.addEventListener('click', () => {
    state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
    persistAndRender();
  });

  const togglePrivacy = () => {
    state.settings.privacyMode = !state.settings.privacyMode;
    persistAndRender();
    showToast(state.settings.privacyMode ? 'Privacy Mode enabled' : 'Privacy Mode disabled');
  };
  el.btnPrivacyToggle.addEventListener('click', togglePrivacy);

  el.navTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      switchView(tab.dataset.navView);
    });
  });

  el.btnSettingsOpen.addEventListener('click', openSettingsModal);
  el.btnInstallApp.addEventListener('click', async () => {
    if (isStandalone()) {
      setInstallButtonVisible(false);
      return;
    }
    if (/iPhone|iPad|iPod/.test(navigator.userAgent) && !deferredInstallPrompt) {
      openInstallGuide();
      return;
    }
    if (!deferredInstallPrompt) return;

    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    setInstallButtonVisible(false);
    if (choice?.outcome === 'accepted') showToast('Installazione avviata.');
  });
  el.btnCloseInstallGuide.addEventListener('click', closeInstallGuide);
  el.installGuideBackdrop.addEventListener('click', (event) => {
    if (event.target === el.installGuideBackdrop) closeInstallGuide();
  });
  el.btnOpenForecast.addEventListener('click', openForecastModal);
  el.btnAddExam.addEventListener('click', () => openExamModal());
  el.btnEmptyAdd.addEventListener('click', () => openExamModal());

  el.btnResetWhatIf.addEventListener('click', resetAllExclusions);
  el.btnExamsResetWhatIf.addEventListener('click', resetAllExclusions);

  // Filter & Sort
  el.selectSort.addEventListener('change', (ev) => {
    activeSort = ev.target.value;
    renderExamList();
    refreshIcons();
  });

  el.filterChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      activeFilter = chip.dataset.filter || 'all';
      renderExamList();
      refreshIcons();
    });
  });

  // Exam Drawer Form
  el.examForm.addEventListener('submit', handleExamSubmit);
  el.btnDeleteExam.addEventListener('click', handleExamDelete);

  el.cfuChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      el.examCfuInput.value = chip.dataset.cfuChip || '9';
    });
  });

  // Forecast Simulator Controls
  el.forecastCfuChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      forecastCfu = Number(chip.dataset.forecastCfu) || 9;
      el.forecastCfuInput.value = String(forecastCfu);
      renderForecastModal();
    });
  });

  el.forecastCfuInput.addEventListener('input', () => {
    const val = Number(el.forecastCfuInput.value);
    if (Number.isFinite(val) && val > 0 && val <= 60) {
      forecastCfu = val;
      renderForecastModal();
    } else if (el.forecastCfuInput.value === '') {
      forecastCfu = 0;
      renderForecastModal();
    }
  });

  el.forecastCfuInput.addEventListener('change', () => {
    const val = Number(el.forecastCfuInput.value);
    if (!Number.isFinite(val) || val <= 0 || val > 60) {
      forecastCfu = 9;
      el.forecastCfuInput.value = '9';
      renderForecastModal();
    }
  });

  // Settings Controls
  el.lodeOptions.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.lodeValue = Number(btn.dataset.lodeOption);
      el.settingsLodeValue.value = String(state.settings.lodeValue);
      persistAndRender();
      showToast(`30L weight set to ${state.settings.lodeValue}`);
    });
  });

  el.settingsLodeValue.addEventListener('change', () => {
    const val = Number(el.settingsLodeValue.value);
    if (Number.isFinite(val) && val >= 30) {
      state.settings.lodeValue = val;
      persistAndRender();
      showToast(`30L weight set to ${val}`);
    } else {
      el.settingsLodeValue.value = String(state.settings.lodeValue);
      showToast('30L weight must be at least 30.');
    }
  });

  el.targetPresets.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.targetCfu = Number(btn.dataset.targetPreset);
      el.settingsTargetCfu.value = String(state.settings.targetCfu);
      persistAndRender();
    });
  });

  el.settingsTargetCfu.addEventListener('change', () => {
    const val = Number(el.settingsTargetCfu.value);
    if (Number.isFinite(val) && val >= 30 && val <= 600) {
      state.settings.targetCfu = Math.round(val);
      persistAndRender();
    } else {
      el.settingsTargetCfu.value = String(state.settings.targetCfu);
    }
  });

  // Backup Export / Import
  el.btnExportJson.addEventListener('click', () => {
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      `libretto-backup-${stamp}.json`,
      exportStateAsJson(state),
      'application/json'
    );
    showToast('JSON backup downloaded.');
  });

  el.inputImportJson.addEventListener('change', handleJsonImport);
  el.inputImportCsv.addEventListener('change', handleCsvImport);

  el.btnCsvMerge.addEventListener('click', () => {
    if (!pendingCsvExams) return;
    const { merged, addedCount, duplicateCount } = mergeImportedExams(
      state.exams,
      pendingCsvExams
    );
    state.exams = merged;
    closeCsvImportModal();
    closeSettingsModal();
    persistAndRender();
    showToast(
      duplicateCount > 0
        ? `Merged ${addedCount} new exams (${duplicateCount} duplicates skipped).`
        : `Merged ${addedCount} exams from CSV.`
    );
  });

  el.btnCsvReplace.addEventListener('click', () => {
    if (!pendingCsvExams) return;
    const count = pendingCsvExams.length;
    state.exams = pendingCsvExams;
    closeCsvImportModal();
    closeSettingsModal();
    persistAndRender();
    showToast(`Replaced with ${count} exams from CSV.`);
  });

  el.btnExportCsv.addEventListener('click', () => {
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      `libretto-exams-${stamp}.csv`,
      exportExamsAsCsv(state.exams, state.settings.lodeValue),
      'text/csv;charset=utf-8'
    );
    showToast('CSV exported.');
  });

  el.btnClearAll.addEventListener('click', () => {
    if (!clearAllArmed) {
      clearAllArmed = true;
      el.btnClearAllLabel.textContent = 'Confirm Clear?';
      return;
    }
    state.exams = [];
    clearAllArmed = false;
    el.btnClearAllLabel.textContent = 'Clear All Exams';
    closeSettingsModal();
    persistAndRender();
    showToast('All exams cleared.');
  });

  // Modal Close Triggers (X buttons, backdrop clicks, Escape key)
  document.querySelectorAll('[data-close-modal="exam"]').forEach((btn) => {
    btn.addEventListener('click', closeExamModal);
  });
  document.querySelectorAll('[data-close-modal="forecast"]').forEach((btn) => {
    btn.addEventListener('click', closeForecastModal);
  });
  document.querySelectorAll('[data-close-modal="settings"]').forEach((btn) => {
    btn.addEventListener('click', closeSettingsModal);
  });
  document.querySelectorAll('[data-close-modal="csv-import"]').forEach((btn) => {
    btn.addEventListener('click', closeCsvImportModal);
  });

  el.examModalBackdrop.addEventListener('click', (ev) => {
    if (ev.target === el.examModalBackdrop) closeExamModal();
  });
  el.forecastModalBackdrop.addEventListener('click', (ev) => {
    if (ev.target === el.forecastModalBackdrop) closeForecastModal();
  });
  el.settingsModalBackdrop.addEventListener('click', (ev) => {
    if (ev.target === el.settingsModalBackdrop) closeSettingsModal();
  });
  el.csvImportModalBackdrop.addEventListener('click', (ev) => {
    if (ev.target === el.csvImportModalBackdrop) closeCsvImportModal();
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      closeExamModal();
      closeForecastModal();
      closeSettingsModal();
      closeCsvImportModal();
      closeInstallGuide();
    }
  });

  // Ensure deferred CDN scripts (Lucide & Chart.js) render once loaded
  const lucideScript = document.getElementById('lucide-cdn-script');
  if (lucideScript) {
    lucideScript.addEventListener('load', refreshIcons);
  }
  const chartScript = document.getElementById('chartjs-cdn-script');
  if (chartScript) {
    chartScript.addEventListener('load', () => {
      const stats = calculateDashboardStats(state.exams, state.settings);
      renderTrendChart(stats);
    });
  }
  document.addEventListener('DOMContentLoaded', refreshIcons);
  window.addEventListener('load', () => {
    renderApp();
  });
}

// ---------------------------------------------------------------------------
// Service Worker Registration
// ---------------------------------------------------------------------------
function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Silent fallback if SW registration is blocked in unsupported contexts
      });
    });
  }
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------
bindEvents();
initializeInstallPrompt();
loadState().then((loaded) => { state = loaded; return requestPersistentStorage(); }).then((persisted) => {
  storageProtected = persisted;
  renderApp();
}).catch((err) => { showToast(`Storage error: ${err.message}`); renderApp(); });
registerServiceWorker();
