# Libretto Universitario — Offline-First Italian University PWA

A modern, mobile-first **Progressive Web App (PWA)** built for the Italian university system (*Media Ponderata*, *Media Aritmetica*, *Base di Laurea*, *CFU*, *30L*, and *Idoneità*). It runs **100% offline** with **zero build tools**, **zero backend servers**, and local-only IndexedDB persistence.

---

## Key Features

- **Home Dashboard & Grade Trend**: Dedicated **Home** view displaying real-time **Media Ponderata**, **Media Aritmetica**, **Base di Laurea** (`/ 110`), an animated **CFU Progress Bar**, and a smooth interactive Chart.js spline plotting your cumulative weighted average exam by exam.
- **Next-Exam Forecast Simulator**: Tap **Forecast** on Home to enter any CFU weight and inspect a full `30L`–`18` table showing the projected new Media Ponderata, Base di Laurea, and live delta (`+0.24` / `-0.18`).
- **Dedicated Exams Screen & CRUD**: Switch to the **Exams** view from the bottom navigation bar to browse, sort, and manage your exam ledger via the slide-up Add/Edit drawer (`18`–`30`, `30L`, `Idoneo`).
- **"What-If" Exam Obscuring**: Tap the **Eye** button on any exam card to temporarily exclude it from calculations (dimmed card, strikethrough, `Excluded` badge) and compare simulated metrics against your official baseline with live **Delta Badges**.
- **Privacy Mode (`•••`)**: One-tap toggle in the top bar that masks all grades, averages, deltas, forecast values, and chart tooltips/axes so you can show your app in public.
- **OLED Dark & Light Themes**: Defaults to a high-contrast OLED dark palette (`#0A0A0C` / `#141417`) with `tabular-nums` alignment and instant Light Mode switching.
- **Data Portability**: Export/Import validated `.json` backups, export `.csv` spreadsheets, and one-tap **Importa CSV** for MyLibretto exports.

---

## Project Architecture

Every file uses pure HTML5, CSS, and modular ES6+ JavaScript (`<script type="module">`) with relative paths (`./`) so the app runs cleanly from any static host or GitHub Pages subpath:

| File | Role |
| :--- | :--- |
| `index.html` | Semantic HTML5 shell, Google Fonts (`Plus Jakarta Sans`), Tailwind CSS CDN configuration, Chart.js & Lucide CDN scripts, dashboard layout, exam ledger, and slide-up drawers. |
| `styles.css` | CSS custom properties for OLED Dark (`#0A0A0C`) and Light (`#F4F5F7`) themes, `font-variant-numeric: tabular-nums`, glassmorphism (`backdrop-blur`), bottom-sheet transitions, and micro-interactions. |
| `app.js` | Main ES6+ application controller: manages UI state, renders KPIs, exam cards, Chart.js trend graph, CRUD drawer, What-If toggles, Privacy Mode, Theme switching, and Service Worker registration. |
| `js/calc.js` | Pure, DOM-free mathematical engine: grade mapping (`30L`, `Idoneo`), baseline vs. simulated averages, Base di Laurea, CFU totals, What-If deltas, and chronological trend series. |
| `js/storage.js` | Native IndexedDB persistence, one-time `localStorage` migration, schema validation/sanitization, JSON backup export/import, MyLibretto CSV import/merge, and RFC-4180 CSV export. |
| `manifest.json` | Web App Manifest (`display: "standalone"`, `start_url: "./"`, `#0A0A0C` theme/background colors, SVG & PNG app icons). |
| `sw.js` | Service Worker (`libretto-pwa-v5`) that precaches local assets and external CDN libraries (Tailwind, Chart.js, Lucide, Google Fonts) with cache-first + stale-while-revalidate offline support. |
| `icons/` | Custom vector (`icon.svg`) and raster PNG icons (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`). |
| `tests/calc.test.mjs` | Zero-dependency unit tests using Node's built-in `node:test` runner verifying formulas, What-If deltas, and storage validation. |

---

## IndexedDB Storage and Migration

The app stores user data in the browser database **`LibrettoUniversitarioDB`**, version **1**. The `exams` object store uses each exam's `id` as its key; the `settings` store contains the single `app` record with the settings object. JSON backups retain the schema below (`schemaVersion: 1`).

At startup, if the IndexedDB stores are empty and the legacy `localStorage` key `libretto_universitario_v1` exists, the app validates and migrates its exams and settings. The legacy key is removed only after the IndexedDB save succeeds. Storage persistence is requested with `navigator.storage.persist()` when supported; Settings shows whether the browser granted protection. Browser support and grant decisions vary by platform.

```json
{
  "schemaVersion": 1,
  "updatedAt": "2026-12-13T17:48:33.000Z",
  "settings": {
    "theme": "dark",
    "privacyMode": false,
    "lodeValue": 30.5,
    "targetCfu": 180
  },
  "exams": [
    {
      "id": "ex_a1b2c3d4",
      "name": "Analisi Matematica I",
      "grade": "28",
      "cfu": 12,
      "date": "2025-02-14",
      "status": "passed",
      "excluded": false
    },
    {
      "id": "ex_e5f6g7h8",
      "name": "Algoritmi e Strutture Dati",
      "grade": "30L",
      "cfu": 9,
      "date": "2025-07-03",
      "status": "passed",
      "excluded": false
    },
    {
      "id": "ex_i9j0k1l2",
      "name": "Lingua Inglese B2",
      "grade": "IDONEO",
      "cfu": 3,
      "date": "2025-09-10",
      "status": "passed",
      "excluded": false
    },
    {
      "id": "ex_m3n4o5p6",
      "name": "Ingegneria del Software",
      "grade": "30",
      "cfu": 9,
      "date": "2027-01-20",
      "status": "planned",
      "excluded": false
    }
  ]
}
```

### Schema Field Reference

- **`settings.theme`**: `"dark"` (default OLED) or `"light"`.
- **`settings.privacyMode`**: `boolean` — masks grades, averages, deltas, and chart ticks/tooltips with `•••`.
- **`settings.lodeValue`**: `number` (`>= 30`, default `30`) — user-configurable numeric value assigned to `30L` grades.
- **`settings.targetCfu`**: `number` (`30`–`600`, default `180`) — total CFU required for graduation.
- **`exams[].grade`**: `"18"` through `"30"`, `"30L"`, or `"IDONEO"`.
- **`exams[].status`**: `"passed"` (official completed exam) or `"planned"` (forecast exam).
- **`exams[].excluded`**: `boolean` — when `true`, the exam is temporarily obscured in What-If mode.

---

## Mathematical Formulas

All formulas are implemented in [`js/calc.js`](./js/calc.js).

### 1. Grade Resolution & `30L` Weight
Each exam grade $g_i$ maps to a numeric score $v_i$:

$$
v_i = \begin{cases}
\text{null} & \text{if } g_i = \text{IDONEO} \\
w_{\text{lode}} \ge 30 & \text{if } g_i = \text{30L} \\
\text{int}(g_i) \in [18, 30] & \text{otherwise}
\end{cases}
$$

- **Idoneità (`IDONEO`)**: Excluded from the graded exam set $G$ (so it never alters averages), while its credits $\text{cfu}_i$ **are** counted toward Acquired CFU.

### 2. Weighted Average (*Media Ponderata*)
Computed over all graded exams $i \in G$:

$$
\text{Media Ponderata} = \frac{\sum_{i \in G} (v_i \cdot \text{cfu}_i)}{\sum_{i \in G} \text{cfu}_i}
$$

### 3. Arithmetic Average (*Media Aritmetica*)
Computed as the unweighted mean across the $N = |G|$ graded exams:

$$
\text{Media Aritmetica} = \frac{1}{N} \sum_{i \in G} v_i
$$

### 4. Graduation Base Score (*Base di Laurea*)
Converts the 30-point weighted average into the standard Italian 110-point graduation base:

$$
\text{Base di Laurea} = \frac{\text{Media Ponderata} \times 110}{30}
$$

### 5. "What-If" Simulation & Delta Calculation
The calculation engine evaluates two sets simultaneously:
- **Official Baseline ($\text{Base}$)**: All exams with `status === "passed"` (regardless of `excluded`), ignoring `planned` exams.
- **Simulated ($\text{Sim}$)**: All exams with `excluded === false` (including both `passed` and `planned` exams).

Whenever at least one exam is obscured (`excluded === true`) or at least one `planned` exam is active, the dashboard displays the simulated value alongside the live delta:

$$
\Delta = \text{Metric}_{\text{Sim}} - \text{Metric}_{\text{Base}}
$$

- Positive deltas ($\Delta \ge +0.005$) appear in **emerald green** (`+0.24`).
- Negative deltas ($\Delta \le -0.005$) appear in **rose red** (`-0.18`).

---

## Supported CSV Import Format (MyLibretto)

Use **Settings & Data → Importa CSV** to upload `.csv` exports from MyLibretto with one tap (including iOS Safari's Files picker). Expected header and row format:

```csv
Esame,Voto,CFU,Data
"Fondamenti di Informatica",24,9.0,"14/01/2025"
"Lingua inglese ",ID,3.0,"15/09/2024"
"Ricerca Operativa",30L,6.0,"16/01/2026"
```

- **Whitespace & Quotes**: Surrounding quotes are stripped and all fields are trimmed.
- **Grades (`Voto`)**: `18`–`30` → integer grade, `30L` (case-insensitive) → `30L`, `ID` (case-insensitive) → `Idoneità` (counted in Acquired CFU, excluded from averages).
- **Credits (`CFU`)**: Float strings (`9.0`, `12.0`) are parsed as numbers.
- **Dates (`Data`)**: Italian `DD/MM/YYYY` dates are converted to ISO `YYYY-MM-DD` for sorting and input fields.
- **Merge vs. Replace**: If exams already exist, you can choose to **Merge** (skipping exams with matching names) or **Replace** your current list.

---

## Customizing Calculation Rules

Because the math is isolated in [`js/calc.js`](./js/calc.js), you can adapt university-specific rules without touching UI code:

1. **Custom `30L` rules**: Any value $\ge 30$ (such as `30.25`, `32`, or `33`) can be entered directly in **Settings & Data**; `sanitizeLodeValue()` in `js/calc.js` enforces the `>= 30` constraint.
2. **Dropping the lowest $k$ credits/exams** (some Italian degrees allow dropping the worst $N$ CFU): Filter `gradedExams` inside `computeMetricsSet()` before summing.
3. **Final Thesis / Bonus Points**: Add thesis bonus points inside `calculateDashboardStats()` on top of `graduationBase` (e.g., `Math.min(110, graduationBase + thesisBonus)`).
4. **Updating Cached Files**: Whenever you modify any local file in production, bump `CACHE_NAME` in `sw.js` (e.g., `libretto-pwa-v1` → `libretto-pwa-v2`) so installed PWAs cleanly invalidate stale assets.

---

## Local Development, Testing & GitHub Pages Deployment

### Run Locally
Because ES modules and Service Workers require HTTP(S) rather than `file://`, start any static file server from the repository root:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080` in your browser.

### Run Automated Unit Tests
Requires Node.js 18+:

```bash
node --test tests/calc.test.mjs
```

### Deploy on GitHub Pages
1. Push this repository to GitHub (`main` branch).
2. Open **Settings → Pages** in your GitHub repository.
3. Under **Build and deployment**, choose **Deploy from a branch**, select `main` and `/ (root)`, and click **Save**.
4. Your PWA will be live over HTTPS at `https://SamueleSaletti.github.io/gpa-sandbox/` — ready to install via **Add to Home Screen** on iOS Safari or Android/Desktop Chrome.

### Install Prompt
The header's **Installa App** button appears when the browser can install the PWA. Android and desktop browsers use the native install prompt; iPhone and iPad Safari show a short guide to **Share → Add to Home Screen**. The button stays hidden when the app is already running in standalone mode and is hidden after installation; a toast confirms the browser's `appinstalled` event.
