/**
 * ATP Test Results
 * CSV routing, View Telemetry state, and placeholder result viewers for 7 ATP tests.
 * New tests will be implemented one by one as charts and pass/fail logic are added.
 * Depends on: blauplot-bundle.js (window.BP), app.js (rows)
 */

// ==================== Plot Helpers (kept for future test implementations) ====================

/**
 * Return a BlauPlot theme config by reading the active CSS variables.
 * Automatically reflects whichever theme (light/dark) is currently set on <html>.
 */
function getPlotTheme() {
  const s = getComputedStyle(document.documentElement);
  return {
    bg:            s.getPropertyValue('--color-panel-bg').trim(),
    surface:       s.getPropertyValue('--color-nav-bg').trim(),
    border:        s.getPropertyValue('--color-border').trim(),
    textPrimary:   s.getPropertyValue('--color-text-primary').trim(),
    textSecondary: s.getPropertyValue('--color-text-muted').trim(),
  };
}

function subplotAxisRefs(subplotIndex) {
  return {
    xRef: subplotIndex === 1 ? 'x' : 'x' + subplotIndex,
    yRef: subplotIndex === 1 ? 'y' : 'y' + subplotIndex,
  };
}

function buildXYTrace(x, y, subplotIndex, lineOpts = {}) {
  const { xRef, yRef } = subplotAxisRefs(subplotIndex);
  const trace = {
    x, y,
    xaxis: xRef,
    yaxis: yRef,
    type: 'scatter',
    mode: lineOpts.mode || 'lines',
    name: lineOpts.name || '',
    showlegend: lineOpts.showlegend !== false,
  };
  if (lineOpts.color || lineOpts.dash || lineOpts.width) {
    trace.line = {
      color: lineOpts.color,
      dash: lineOpts.dash,
      width: lineOpts.width ?? 1.5,
    };
  }
  if (lineOpts.opacity != null) trace.opacity = lineOpts.opacity;
  return trace;
}

// ==================== Test Definitions ====================

// Central list of all 7 ATP tests.
// key:       camelCase identifier used in IDs and state objects
// label:     human-readable name shown in the UI and PDF
// csvPrefix: expected start of the CSV filename (before the date suffix)
const ATP_TEST_DEFS = [
  { key: 'commandPosition',    label: 'Command Position',    csvPrefix: 'CommandPosition' },
  { key: 'accuracy',           label: 'Accuracy',            csvPrefix: 'Accuracy' },
  { key: 'drift',              label: 'Drift',               csvPrefix: 'Drift' },
  { key: 'dynamic',            label: 'Dynamic',             csvPrefix: 'Dynamic' },
  { key: 'gyroTemp',           label: 'Gyro Temp',           csvPrefix: 'GyroTemp' },
  { key: 'vibrationAzimuth',   label: 'Vibration Azimuth',   csvPrefix: 'VibrationAzimuth' },
  { key: 'vibrationElevation', label: 'Vibration Elevation', csvPrefix: 'VibrationElevation' },
];

// ==================== View Telemetry State ====================

// Per-test saved row snapshots (populated when a CSV is loaded via the VT panel)
let vtSavedRows   = {};
// Which tests currently have a loaded CSV file
let vtLoadedTests = {};
ATP_TEST_DEFS.forEach(t => { vtSavedRows[t.key] = null; vtLoadedTests[t.key] = false; });

// ==================== CSV Routing ====================

/**
 * Route a loaded CSV file to the correct test slot by matching its filename prefix.
 * Called by fileHandling.js after parsing is complete.
 * @param {string} fileName
 */
function handleAtpCsvLoaded(fileName) {
  const base  = fileName.replace(/\.csv$/i, '');
  const match = ATP_TEST_DEFS.find(t => base.startsWith(t.csvPrefix));
  if (match) {
    vtMarkTestLoaded(match.key);
  }
}

// ==================== View Telemetry Helpers ====================

/**
 * Mark a test as loaded: save a snapshot of the current rows for later re-display,
 * then check whether the Print to PDF button should be shown.
 * @param {string} testKey - one of the keys from ATP_TEST_DEFS
 */
function vtMarkTestLoaded(testKey) {
  if (!document.getElementById('view-telemetry-panel')) return;
  vtLoadedTests[testKey] = true;
  vtSavedRows[testKey]   = JSON.parse(JSON.stringify(rows));
  checkAllTestsLoaded();
}

/** Reset VT panel state — called each time the View Telemetry panel opens fresh. */
function resetVtLoadedTests() {
  ATP_TEST_DEFS.forEach(t => { vtLoadedTests[t.key] = false; vtSavedRows[t.key] = null; });
}

/** Show the Print to PDF button as soon as at least one test file has been loaded. */
function checkAllTestsLoaded() {
  const btn = document.getElementById('btn-print-pdf');
  if (!btn) return;
  const anyLoaded = ATP_TEST_DEFS.some(t => vtLoadedTests[t.key]);
  btn.style.display = anyLoaded ? '' : 'none';
}

// ==================== Friction / Command-Position Analysis ====================

/**
 * Pass when all four mean friction deviations are within 1 A.
 */
function frictionTestPassed(tr, el) {
  const lim = ATP_CRITERIA.commandPosition.frictionLimit;
  return tr.meanDiffFwd <= lim && tr.meanDiffBwd <= lim
      && el.meanDiffFwd <= lim && el.meanDiffBwd <= lim;
}

/**
 * Render the 2×2 friction results plot and pass/fail table.
 * @param {object} tr - result of computeFrictionAnalysis for Traverse
 * @param {object} el - result of computeFrictionAnalysis for Elevation
 * @param {string} [plotId='plot']
 * @param {string} [tableId='resultsTable']
 */
function showFrictionTestResults(tr, el, plotId, tableId) {
  plotId  = plotId  || 'plot';
  tableId = tableId || 'resultsTable';

  // When rendering to the live UI (default plotId 'plot'), clear the main area.
  // When a custom plotId is supplied (e.g. off-screen PDF capture), the caller
  // has already created the target div — skip DOM manipulation entirely.
  if (plotId === 'plot') {
    const welcomeEl = document.getElementById('explenation_text');
    if (welcomeEl) welcomeEl.style.display = 'none';
    const plotArea = document.getElementById('plot-area');
    while (plotArea.firstChild) plotArea.removeChild(plotArea.firstChild);
    const plotDiv = document.createElement('div');
    plotDiv.id = 'plot';
    plotArea.appendChild(plotDiv);
  }

  const theme  = getPlotTheme();
  const layout = BP.buildLayout(2, 2, { pattern: 'independent', roworder: 'top to bottom', theme });

  // Manual subplot domains — gives explicit control over the gap between rows.
  // Row 1 (top):    y [0.63, 1.00]   Row 2 (bottom): y [0.00, 0.38]
  // Left col:       x [0.00, 0.44]   Right col:      x [0.56, 1.00]
  // Row gap = 0.63 − 0.38 = 25 % of total height.
  delete layout.grid;   // explicit domains take precedence; remove grid to avoid conflicts
  layout.xaxis.domain  = [0.0,  0.44];  layout.xaxis.anchor  = 'y';
  layout.xaxis2.domain = [0.56, 1.0];   layout.xaxis2.anchor = 'y2';
  layout.xaxis3.domain = [0.0,  0.44];  layout.xaxis3.anchor = 'y3';
  layout.xaxis4.domain = [0.56, 1.0];   layout.xaxis4.anchor = 'y4';
  layout.yaxis.domain  = [0.63, 1.0];   layout.yaxis.anchor  = 'x';
  layout.yaxis2.domain = [0.63, 1.0];   layout.yaxis2.anchor = 'x2';
  layout.yaxis3.domain = [0.0,  0.38];  layout.yaxis3.anchor = 'x3';
  layout.yaxis4.domain = [0.0,  0.38];  layout.yaxis4.anchor = 'x4';

  // Axis labels — x label only on bottom row; y label only on left column
  layout.xaxis3.title = { text: 'Angle [deg]' };
  layout.xaxis4.title = { text: 'Angle [deg]' };
  layout.yaxis.title  = { text: 'Current [A]' };
  layout.yaxis3.title = { text: '|ΔCurrent| [A]' };

  // Subplot title annotations
  const titleFont = { size: 13, color: theme.textPrimary };
  layout.annotations = [
    { text: 'Traverse – Raw & Midline',  xref: 'paper', yref: 'paper', x: 0.22, y: 1.03, showarrow: false, font: titleFont, xanchor: 'center' },
    { text: 'Elevation – Raw & Midline', xref: 'paper', yref: 'paper', x: 0.78, y: 1.03, showarrow: false, font: titleFont, xanchor: 'center' },
    { text: 'Traverse – Friction',       xref: 'paper', yref: 'paper', x: 0.22, y: 0.40, showarrow: false, font: titleFont, xanchor: 'center' },
    { text: 'Elevation – Friction',      xref: 'paper', yref: 'paper', x: 0.78, y: 0.40, showarrow: false, font: titleFont, xanchor: 'center' },
  ];

  const midlineColor = theme.textPrimary || '#000000';

  const traces = [
    // Subplot 1 — Traverse: raw scatter + binned means + midline
    buildXYTrace(tr.angleFwd, tr.currentFwd, 1, { name: 'Raw Fwd TR', color: 'rgba(255,153,153,0.4)', width: 0.5, showlegend: false, opacity: 0.4 }),
    buildXYTrace(tr.angleBwd, tr.currentBwd, 1, { name: 'Raw Bwd TR', color: 'rgba(153,204,255,0.4)', width: 0.5, showlegend: false, opacity: 0.4 }),
    buildXYTrace(tr.binCenters, tr.meanFwd,  1, { name: 'Fwd TR',     color: '#cc3333', dash: 'dash' }),
    buildXYTrace(tr.binCenters, tr.meanBwd,  1, { name: 'Bwd TR',     color: '#3380cc', dash: 'dash' }),
    buildXYTrace(tr.binCenters, tr.midline,  1, { name: 'Midline TR', color: midlineColor, width: 2 }),

    // Subplot 2 — Elevation: raw scatter + binned means + midline
    buildXYTrace(el.angleFwd, el.currentFwd, 2, { name: 'Raw Fwd EL', color: 'rgba(255,153,153,0.4)', width: 0.5, showlegend: false, opacity: 0.4 }),
    buildXYTrace(el.angleBwd, el.currentBwd, 2, { name: 'Raw Bwd EL', color: 'rgba(153,204,255,0.4)', width: 0.5, showlegend: false, opacity: 0.4 }),
    buildXYTrace(el.binCenters, el.meanFwd,  2, { name: 'Fwd EL',     color: '#cc3333', dash: 'dash' }),
    buildXYTrace(el.binCenters, el.meanBwd,  2, { name: 'Bwd EL',     color: '#3380cc', dash: 'dash' }),
    buildXYTrace(el.binCenters, el.midline,  2, { name: 'Midline EL', color: midlineColor, width: 2 }),

    // Subplot 3 — Traverse deviation |ΔCurrent|
    buildXYTrace(tr.binCenters, tr.diffFwd, 3, { name: '|ΔFwd| TR', color: '#cc3333' }),
    buildXYTrace(tr.binCenters, tr.diffBwd, 3, { name: '|ΔBwd| TR', color: '#3380cc' }),

    // Subplot 4 — Elevation deviation |ΔCurrent|
    buildXYTrace(el.binCenters, el.diffFwd, 4, { name: '|ΔFwd| EL', color: '#cc3333' }),
    buildXYTrace(el.binCenters, el.diffBwd, 4, { name: '|ΔBwd| EL', color: '#3380cc' }),

    // Mean-deviation horizontal lines as traces (bound to their subplot — avoids shape xref issues)
    buildXYTrace(
      [tr.binCenters[0], tr.binCenters[tr.binCenters.length - 1]],
      [tr.meanDiffFwd, tr.meanDiffFwd], 3,
      { name: `Fwd mean = ${tr.meanDiffFwd.toFixed(4)} A`, color: '#cc3333', dash: 'dot', width: 1.5 }
    ),
    buildXYTrace(
      [tr.binCenters[0], tr.binCenters[tr.binCenters.length - 1]],
      [tr.meanDiffBwd, tr.meanDiffBwd], 3,
      { name: `Bwd mean = ${tr.meanDiffBwd.toFixed(4)} A`, color: '#3380cc', dash: 'dot', width: 1.5 }
    ),
    buildXYTrace(
      [el.binCenters[0], el.binCenters[el.binCenters.length - 1]],
      [el.meanDiffFwd, el.meanDiffFwd], 4,
      { name: `Fwd mean = ${el.meanDiffFwd.toFixed(4)} A`, color: '#cc3333', dash: 'dot', width: 1.5 }
    ),
    buildXYTrace(
      [el.binCenters[0], el.binCenters[el.binCenters.length - 1]],
      [el.meanDiffBwd, el.meanDiffBwd], 4,
      { name: `Bwd mean = ${el.meanDiffBwd.toFixed(4)} A`, color: '#3380cc', dash: 'dot', width: 1.5 }
    ),
  ];

  BP.plot(plotId, traces, layout, { editable: false });

  if (plotId === 'plot') {
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  }

  const lim = ATP_CRITERIA.commandPosition.frictionLimit;
  BP.drawTable(tableId, [
    { parameter: 'Forward Friction [A]',  value1: tr.meanDiffFwd, value2: el.meanDiffFwd, successCriteria: lim },
    { parameter: 'Backward Friction [A]', value1: tr.meanDiffBwd, value2: el.meanDiffBwd, successCriteria: lim },
  ]);
}

/**
 * Run friction analysis on global `rows`, show optional pass/fail popup, then render results.
 * @param {boolean} [silent=false] - when true, skip the popup (used when re-displaying from VT panel)
 */
function finishFrictionTestResults(silent) {
  silent = silent === true;
  let tr, el;
  try {
    tr = computeFrictionAnalysis(rows.Tr_angle, rows.Tr_current);
    el = computeFrictionAnalysis(rows.El_angle, rows.El_current);
  } catch (e) {
    Swal.fire({ title: 'Friction Analysis Error', text: e.message, icon: 'error' });
    return;
  }

  const passed = frictionTestPassed(tr, el);

  if (!silent) {
    const lim   = ATP_CRITERIA.commandPosition.frictionLimit;
    const worst = Math.max(tr.meanDiffFwd, tr.meanDiffBwd, el.meanDiffFwd, el.meanDiffBwd);
    Swal.fire({
      title: passed ? 'Command Position — PASS' : 'Command Position — FAIL',
      text:  passed
        ? `Mean friction deviation ≤ ${lim} A on all branches.`
        : `Worst mean deviation: ${worst.toFixed(4)} A (limit ${lim} A).`,
      icon: passed ? 'success' : 'error',
    });
  }

  showFrictionTestResults(tr, el);
}

// ==================== Vibration Analysis ====================

/**
 * Pass when both RMS and STD are within their limits.
 * @param {{ rms, stdDev }} data  - result of computeVibrationAnalysis
 * @param {string} testKey        - 'vibrationAzimuth' or 'vibrationElevation'
 */
function vibrationTestPassed(data, testKey) {
  const c = ATP_CRITERIA[testKey];
  return data.rms <= c.rmsLimit && data.stdDev <= c.stdLimit;
}

/**
 * Render a single-axis vibration stabilization plot and pass/fail table.
 *
 * Mirrors the MATLAB vibrationTest.m output:
 *   - Y axis: integrated gyro in µRad  (= (GEDFTY/X − first_value) × 1e6 × π/180)
 *   - X axis: time in seconds
 *   - Subplot title shows RMS and STD values
 *
 * @param {{ time, intGyro, rms, stdDev }} data
 * @param {string} testKey   - 'vibrationAzimuth' or 'vibrationElevation'
 * @param {string} [plotId='plot']
 * @param {string} [tableId='resultsTable']
 */
function showVibrationTestResults(data, testKey, plotId, tableId) {
  plotId  = plotId  || 'plot';
  tableId = tableId || 'resultsTable';

  if (plotId === 'plot') {
    const welcomeEl = document.getElementById('explenation_text');
    if (welcomeEl) welcomeEl.style.display = 'none';
    const plotArea = document.getElementById('plot-area');
    while (plotArea.firstChild) plotArea.removeChild(plotArea.firstChild);
    const plotDiv = document.createElement('div');
    plotDiv.id = 'plot';
    plotArea.appendChild(plotDiv);
  }

  const axisLabel = testKey === 'vibrationAzimuth' ? 'Azimuth' : 'Elevation';
  const theme      = getPlotTheme();
  const plotHeight = Math.min(Math.round(window.innerHeight * 0.60), 460);
  const layout     = BP.buildLayout(1, 1, { theme, height: plotHeight });

  layout.xaxis.title = { text: 'Time [s]' };
  layout.yaxis.title = { text: 'Integrated Gyro [µRad]' };
  layout.margin      = { t: 60, r: 40, b: 60, l: 70 };
  layout.legend      = { x: 1, xanchor: 'right', y: 1, yanchor: 'top', bgcolor: 'rgba(0,0,0,0)', borderwidth: 0 };

  const titleFont = { size: 13, color: theme.textPrimary };
  layout.annotations = [{
    text: `${axisLabel} – Gyro Integration  |  RMS: ${data.rms.toFixed(2)} µRad  |  STD: ${data.stdDev.toFixed(2)} µRad`,
    xref: 'paper', yref: 'paper',
    x: 0.5, y: 1.06,
    showarrow: false,
    font: titleFont,
    xanchor: 'center',
  }];

  const traces = [
    buildXYTrace(data.time, data.intGyro, 1, { name: 'Integrated Gyro', color: '#3380cc', width: 1 }),
  ];

  BP.plot(plotId, traces, layout);

  // Trigger a Plotly resize so the layout settles without needing a manual window resize.
  if (plotId === 'plot') {
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  }

  const c = ATP_CRITERIA[testKey];
  BP.drawTableOneCol(tableId, [
    { parameter: 'RMS [µRad]', value: data.rms,     successCriteria: c.rmsLimit },
    { parameter: 'STD [µRad]', value: data.stdDev,  successCriteria: c.stdLimit },
  ]);
}

/**
 * Shared helper: restore saved rows, run vibration analysis, show results.
 * @param {string} testKey         - 'vibrationAzimuth' or 'vibrationElevation'
 * @param {string} gyroColumn      - 'GEDFTY' (AZ) or 'GEDFTX' (EL)
 * @param {boolean} [silent=false]
 */
function finishVibrationTestResults(testKey, gyroColumn, silent) {
  silent = silent === true;
  const saved = vtSavedRows[testKey];
  if (!saved) return;

  const time = saved.time || [];
  const gyro = saved[gyroColumn];
  if (!gyro || gyro.length < 2) {
    Swal.fire({ title: 'Vibration Analysis Error', text: `No ${gyroColumn} data found in CSV.`, icon: 'error' });
    return;
  }

  let data;
  try {
    data = computeVibrationAnalysis(time, gyro);
  } catch (e) {
    Swal.fire({ title: 'Vibration Analysis Error', text: e.message, icon: 'error' });
    return;
  }

  const passed = vibrationTestPassed(data, testKey);

  if (!silent) {
    const c     = ATP_CRITERIA[testKey];
    const label = testKey === 'vibrationAzimuth' ? 'Vibration Azimuth' : 'Vibration Elevation';
    Swal.fire({
      title: passed ? `${label} — PASS` : `${label} — FAIL`,
      text:  passed
        ? `RMS ${data.rms.toFixed(2)} µRad, STD ${data.stdDev.toFixed(2)} µRad — within limits.`
        : `RMS ${data.rms.toFixed(2)} µRad (lim ${c.rmsLimit}), STD ${data.stdDev.toFixed(2)} µRad (lim ${c.stdLimit}).`,
      icon: passed ? 'success' : 'error',
    });
  }

  showVibrationTestResults(data, testKey);
}

// ==================== Placeholder Result Viewer ====================

/**
 * Generic placeholder: hide the welcome screen, clear the plot area,
 * and show a "coming soon" message for the given test.
 * @param {string} testLabel - human-readable test name
 */
function showPlaceholderResults(testLabel) {
  const welcomeEl = document.getElementById('explenation_text');
  if (welcomeEl) welcomeEl.style.display = 'none';

  const plotArea = document.getElementById('plot-area');
  while (plotArea.firstChild) plotArea.removeChild(plotArea.firstChild);

  const msg = document.createElement('div');
  msg.style.cssText = 'padding: 60px 40px; font-size: 18px; color: var(--color-text-muted); text-align: center;';
  msg.innerHTML = `<strong style="color: var(--color-text-primary); font-size: 22px;">${testLabel}</strong>
    <br><br>
    CSV data loaded successfully.<br>Results visualization coming soon.`;
  plotArea.appendChild(msg);

  const tableEl = document.getElementById('resultsTable');
  if (tableEl) tableEl.innerHTML = '';
}

// ==================== Per-Test Result Viewers ====================

function vtShowCommandPositionResults() {
  if (!vtSavedRows.commandPosition) return;
  const prev = rows;
  rows = vtSavedRows.commandPosition;
  finishFrictionTestResults(true);
  rows = prev;
}

function vtShowAccuracyResults() {
  if (!vtSavedRows.accuracy) return;
  showPlaceholderResults('Accuracy');
}

function vtShowDriftResults() {
  if (!vtSavedRows.drift) return;
  showPlaceholderResults('Drift');
}

function vtShowDynamicResults() {
  if (!vtSavedRows.dynamic) return;
  showPlaceholderResults('Dynamic');
}

function vtShowGyroTempResults() {
  if (!vtSavedRows.gyroTemp) return;
  showPlaceholderResults('Gyro Temp');
}

function vtShowVibrationAzimuthResults() {
  if (!vtSavedRows.vibrationAzimuth) return;
  finishVibrationTestResults('vibrationAzimuth', 'GEDFTY', true);
}

function vtShowVibrationElevationResults() {
  if (!vtSavedRows.vibrationElevation) return;
  finishVibrationTestResults('vibrationElevation', 'GEDFTX', true);
}

// ==================== PDF Report ====================

/**
 * Render functions for each implemented test.
 * Each function receives (plotId, tableId) pointing to off-screen divs,
 * renders the Plotly chart and BP table into them, and restores global rows when done.
 * Add an entry here as each test gets a real implementation.
 */
function getPdfRenderFns() {
  return {

    commandPosition: function(pId, tId) {
      const saved = vtSavedRows.commandPosition;
      if (!saved) return;
      const prev = rows;
      rows = saved;
      try {
        const tr = computeFrictionAnalysis(rows.Tr_angle, rows.Tr_current);
        const el = computeFrictionAnalysis(rows.El_angle, rows.El_current);
        showFrictionTestResults(tr, el, pId, tId);
      } finally {
        rows = prev;
      }
    },

    vibrationAzimuth: function(pId, tId) {
      const saved = vtSavedRows.vibrationAzimuth;
      if (!saved) return;
      const gyro = saved['GEDFTY'];
      const time = saved.time || [];
      if (!gyro || gyro.length < 2) return;
      try {
        const data = computeVibrationAnalysis(time, gyro);
        showVibrationTestResults(data, 'vibrationAzimuth', pId, tId);
      } catch (e) { console.error('Vibration AZ PDF render failed:', e); }
    },

    vibrationElevation: function(pId, tId) {
      const saved = vtSavedRows.vibrationElevation;
      if (!saved) return;
      const gyro = saved['GEDFTX'];
      const time = saved.time || [];
      if (!gyro || gyro.length < 2) return;
      try {
        const data = computeVibrationAnalysis(time, gyro);
        showVibrationTestResults(data, 'vibrationElevation', pId, tId);
      } catch (e) { console.error('Vibration EL PDF render failed:', e); }
    },

    // Further tests will be added here as they are implemented.
  };
}

/**
 * Compute a pass/fail boolean for each loaded test.
 * Returns true (pass), false (fail), or null (not yet implemented).
 */
function computePassResults() {
  const out = {};
  if (vtSavedRows.commandPosition) {
    try {
      const s  = vtSavedRows.commandPosition;
      const tr = computeFrictionAnalysis(s.Tr_angle, s.Tr_current);
      const el = computeFrictionAnalysis(s.El_angle, s.El_current);
      out.commandPosition = frictionTestPassed(tr, el);
    } catch (e) { out.commandPosition = null; }
  }

  if (vtSavedRows.vibrationAzimuth) {
    try {
      const s    = vtSavedRows.vibrationAzimuth;
      const data = computeVibrationAnalysis(s.time || [], s['GEDFTY']);
      out.vibrationAzimuth = vibrationTestPassed(data, 'vibrationAzimuth');
    } catch (e) { out.vibrationAzimuth = null; }
  }

  if (vtSavedRows.vibrationElevation) {
    try {
      const s    = vtSavedRows.vibrationElevation;
      const data = computeVibrationAnalysis(s.time || [], s['GEDFTX']);
      out.vibrationElevation = vibrationTestPassed(data, 'vibrationElevation');
    } catch (e) { out.vibrationElevation = null; }
  }

  return out;
}

/**
 * Build and open a printable ATP report for all loaded tests.
 * For implemented tests: renders plots off-screen, captures as PNG, includes pass/fail table.
 * For placeholder tests: shows a "coming soon" note.
 */
async function printAtpReport() {
  const loadedTests = ATP_TEST_DEFS.filter(t => vtLoadedTests[t.key]);
  if (loadedTests.length === 0) return;

  Swal.fire({
    title: 'Building Report\u2026',
    allowOutsideClick: false,
    showConfirmButton: false,
    didOpen: () => Swal.showLoading(),
  });

  // Read metadata from the panel fields
  const unitRaw  = document.getElementById('vt-unit-no')?.value.trim()  || '';
  const operator = document.getElementById('vt-operator')?.value.trim() || '—';
  const remarks  = document.getElementById('vt-remarks')?.value.trim()  || '—';
  const dateTime = document.getElementById('vt-datetime')?.value.trim() || (() => {
    const d = new Date();
    return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
  })();

  function formatUnitNo(raw) {
    if (!raw) return '—';
    if (/^\d+$/.test(raw)) return 'SN: ' + raw.padStart(4, '0');
    return raw;
  }
  const unitNo = formatUnitNo(unitRaw);

  // Logo URLs — use the light (day) logo for the printed report regardless of current theme
  const nanomotionLogoUrl = document.querySelector('img[id="nanomotionLogo"]')?.src
    ? (() => {
        const el = document.getElementById('nanomotionLogo');
        // Always use the light logo for print
        return el.src.replace('nanomotion-logo-night.png', 'nanomotion-logo.png');
      })()
    : (document.querySelector('img[src*="nanomotion-logo"]')?.src || '');
  const blauLogoUrl = document.querySelector('img[src*="logo-title"]')?.src || '';

  // Footer date
  const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const now = new Date();
  const footerDate = `${MONTHS[now.getMonth()]} ${now.getDate()}, ${now.getFullYear()}`;

  // Compute pass/fail for implemented tests
  const passResults = computePassResults();
  const renderFns   = getPdfRenderFns();

  // Off-screen container: fixed so Plotly gets real pixel dimensions
  const tempContainer = document.createElement('div');
  tempContainer.style.cssText = 'position:fixed;left:-9999px;top:0;width:900px;overflow:hidden;background:white;';
  document.body.appendChild(tempContainer);

  const capturedResults = [];
  const prevRows = rows;

  try {
    for (let i = 0; i < loadedTests.length; i++) {
      const t        = loadedTests[i];
      const renderFn = renderFns[t.key];

      tempContainer.innerHTML = '';
      const plotDiv  = document.createElement('div');
      plotDiv.id     = `_atpPdfPlot${i}`;
      plotDiv.style.cssText = 'width:900px;height:420px;';
      const tableDiv = document.createElement('div');
      tableDiv.id    = `_atpPdfTable${i}`;
      tempContainer.appendChild(plotDiv);
      tempContainer.appendChild(tableDiv);

      let plotCapture = '<p style="color:#888;font-style:italic;text-align:center;padding:40px;">Results visualization coming soon.</p>';
      let tableHTML   = '';

      if (renderFn) {
        renderFn(plotDiv.id, tableDiv.id);

        // Give Plotly time to finish the SVG render
        await new Promise(r => setTimeout(r, 400));

        // Capture plot as PNG — force white/light theme before export
        try {
          if (window.Plotly && typeof window.Plotly.toImage === 'function') {
            const whiteUpdate = {
              paper_bgcolor: 'white',
              plot_bgcolor:  'white',
              font:          { color: '#333' },
              'legend.bgcolor':     'white',
              'legend.bordercolor': '#ccc',
              'legend.font.color':  '#333',
            };
            const existingLayout = plotDiv.layout || {};
            Object.keys(existingLayout).forEach(key => {
              if (/^[xy]axis\d*$/.test(key)) {
                whiteUpdate[`${key}.tickfont.color`]   = '#333';
                whiteUpdate[`${key}.title.font.color`] = '#333';
                whiteUpdate[`${key}.linecolor`]        = '#bbb';
                whiteUpdate[`${key}.zerolinecolor`]    = '#bbb';
                whiteUpdate[`${key}.gridcolor`]        = '#e5e5e5';
              }
            });
            if (Array.isArray(existingLayout.annotations)) {
              existingLayout.annotations.forEach((_, idx) => {
                whiteUpdate[`annotations[${idx}].font.color`] = '#333';
              });
            }
            await window.Plotly.relayout(plotDiv, whiteUpdate);
            const dataUrl = await window.Plotly.toImage(plotDiv, { format: 'png', width: 900, height: 420 });
            plotCapture = `<img src="${dataUrl}" style="width:100%;display:block;" alt="${t.label} plot">`;
          }
        } catch (e) {
          console.error('Plot capture failed for', t.label, e);
          plotCapture = '<p style="color:red;">(plot render failed)</p>';
        }

        tableHTML = tableDiv.innerHTML;
      }

      capturedResults.push({ label: t.label, plotCapture, tableHTML });
    }
  } finally {
    rows = prevRows;
    tempContainer.remove();
    Swal.close();
  }

  // Build summary table rows
  const summaryRows = loadedTests.map(t => {
    const p = passResults[t.key];
    const resultCell = p === true
      ? `<td class="pass">PASS \u2713</td>`
      : p === false
        ? `<td class="fail">FAIL \u2717</td>`
        : `<td style="color:#888;font-style:italic;">Pending</td>`;
    return `<tr><td>${t.label}</td>${resultCell}</tr>`;
  }).join('');

  // Build per-test pages
  const testRows = capturedResults.map(({ label, plotCapture, tableHTML }) => `
    <tr class="page-break"><td class="content-cell">
      <h2>${label}</h2>
      <div class="plot-wrap">${plotCapture}</div>
      ${tableHTML ? `<div class="table-wrap">${tableHTML}</div>` : ''}
    </td></tr>`).join('');

  const headerCellHTML = `
    <div class="report-header">
      <div class="header-logos">
        ${nanomotionLogoUrl ? `<img src="${nanomotionLogoUrl}" class="logo" alt="Nanomotion">` : ''}
        ${blauLogoUrl       ? `<img src="${blauLogoUrl}"       class="logo" alt="Blau Robotics">` : ''}
      </div>
      <div class="header-title">Acceptance Test Procedure Report</div>
    </div>`;

  const reportHTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>ATP Report \u2014 ${unitNo}</title>
<style>
  *, *::before, *::after { box-sizing: border-box; }
  body { font-family: Arial, sans-serif; margin: 0; padding: 0; color: #000; font-size: 13px; background: #fff; }
  .page-layout { width: 100%; border-collapse: collapse; }
  .page-layout thead td { padding-bottom: 22px; }
  .content-cell { vertical-align: top; padding-bottom: 28px; }
  tr.page-break { page-break-before: always; }
  .report-header { display: flex; flex-direction: column; align-items: center; padding: 6px 0 10px; }
  .header-logos { display: flex; justify-content: space-between; align-items: center; width: 100%; margin-bottom: 14px; }
  .logo { height: 32px; width: auto; }
  .header-title { font-size: 18px; font-weight: bold; text-align: center; color: #333; text-decoration: underline; }
  .meta-box { border: 1px solid #3276a0; border-radius: 4px; background: #f4f8fb; padding: 12px 16px; margin-bottom: 32px; display: inline-block; min-width: 340px; }
  table.meta { border-collapse: collapse; }
  table.meta td { padding: 3px 16px 3px 0; vertical-align: top; }
  table.meta td:first-child { font-weight: bold; white-space: nowrap; color: #3276a0; }
  .summary-section { margin-bottom: 36px; }
  .summary-section h2 { font-size: 15px; margin: 0 0 14px; border-bottom: 1px solid #bbb; padding-bottom: 5px; }
  table.summary-table { border-collapse: collapse; width: 320px; }
  table.summary-table th, table.summary-table td { border: 1px solid #bbb; padding: 7px 18px; text-align: center; }
  table.summary-table thead th { background: #f2f2f2; font-weight: bold; }
  .pass { color: #1a7a35; font-weight: bold; }
  .fail { color: #c0392b; font-weight: bold; }
  h2 { font-size: 14px; margin: 0 0 10px; border-bottom: 1px solid #bbb; padding-bottom: 5px; }
  .plot-wrap { width: 100%; overflow: hidden; line-height: 0; background: #fff; margin-bottom: 8px; }
  .plot-wrap img { width: 100%; display: block; }
  .table-wrap { margin-top: 14px; clear: both; }
  .table-wrap table { border-collapse: collapse; width: 100%; }
  .table-wrap th, .table-wrap td { border: 1px solid #bbb; padding: 6px 12px; text-align: center; }
  .table-wrap thead th { background: #f2f2f2; font-weight: bold; }
  @page {
    size: A4;
    margin: 14mm 12mm 20mm;
    @bottom-left   { content: "${footerDate}"; font-size: 10px; color: #666; font-family: Arial, sans-serif; }
    @bottom-center { content: "Velox ATP \u2014 ${unitNo}"; font-size: 10px; color: #666; font-family: Arial, sans-serif; }
    @bottom-right  { content: "Page " counter(page); font-size: 10px; color: #666; font-family: Arial, sans-serif; }
  }
</style>
</head>
<body>
<table class="page-layout">
  <thead><tr><td>${headerCellHTML}</td></tr></thead>
  <tbody>
    <tr><td class="content-cell">
      <div class="meta-box">
        <table class="meta">
          <tr><td>Unit Number</td><td>${unitNo}</td></tr>
          <tr><td>Operator</td><td>${operator}</td></tr>
          <tr><td>Date / Time</td><td>${dateTime}</td></tr>
          <tr><td>Remarks</td><td style="white-space:pre-wrap;">${remarks}</td></tr>
        </table>
      </div>
      <div class="summary-section">
        <h2>Test Summary</h2>
        <table class="summary-table">
          <thead><tr><th>Test</th><th>Result</th></tr></thead>
          <tbody>${summaryRows}</tbody>
        </table>
      </div>
    </td></tr>
    ${testRows}
  </tbody>
</table>
<script>
  window.addEventListener('load', function () {
    setTimeout(function () { window.print(); }, 300);
  });
<\/script>
</body>
</html>`;

  const win = window.open('', '_blank');
  if (!win) {
    Swal.fire({
      title: 'Pop-up Blocked',
      text: 'Please allow pop-ups for this site, then click Print to PDF again.',
      icon: 'warning',
    });
    return;
  }
  win.document.open();
  win.document.write(reportHTML);
  win.document.close();
}

// ==================== Exported Functions ====================

window.frictionTestPassed             = frictionTestPassed;
window.showFrictionTestResults        = showFrictionTestResults;
window.finishFrictionTestResults      = finishFrictionTestResults;
window.handleAtpCsvLoaded             = handleAtpCsvLoaded;
window.vtMarkTestLoaded               = vtMarkTestLoaded;
window.resetVtLoadedTests             = resetVtLoadedTests;
window.checkAllTestsLoaded            = checkAllTestsLoaded;
window.vtShowCommandPositionResults   = vtShowCommandPositionResults;
window.vtShowAccuracyResults          = vtShowAccuracyResults;
window.vtShowDriftResults             = vtShowDriftResults;
window.vtShowDynamicResults           = vtShowDynamicResults;
window.vtShowGyroTempResults          = vtShowGyroTempResults;
window.vtShowVibrationAzimuthResults   = vtShowVibrationAzimuthResults;
window.vtShowVibrationElevationResults = vtShowVibrationElevationResults;
window.vibrationTestPassed             = vibrationTestPassed;
window.showVibrationTestResults        = showVibrationTestResults;
window.finishVibrationTestResults      = finishVibrationTestResults;
window.printAtpReport                  = printAtpReport;
