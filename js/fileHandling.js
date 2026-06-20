/**
 * File Handling Module
 * This module handles CSV file operations and data processing
 * for the gimbal control application.
 */

// ==================== File Reading Functions ====================

// ==================== MSIG Parser ====================

/**
 * Parse a Nanomotion Martefon .msig telemetry file (JSON format).
 *
 * File structure (mirrors MATLAB loadMsig / json2table):
 *   {
 *     "Configuration": { "Period": 0.001, ... },
 *     "Signals": ["GEDFTY"],           ← array of signal name strings
 *     "Data": ["-0.006", "-0.005", …]  ← one string per sample
 *   }
 *
 * For multi-signal files, each Data string is space-separated values.
 * Time is 1-indexed to match MATLAB: time[i] = Period × (i + 1).
 *
 * @param {string} text  - raw file content (UTF-8 text)
 * @returns {Object}     - { time: [], GEDFTY: [] }  or  { time: [], GEDFTX: [] }
 */
function parseMsig(text) {
  const J = JSON.parse(text);
  const period = J.Configuration.Period;

  // Signals may be a JSON array OR a comma-separated string (older format)
  const signals = Array.isArray(J.Signals)
    ? J.Signals.map(s => s.trim())
    : String(J.Signals).split(',').map(s => s.trim().replace(/[[\]]/g, ''));

  const n = J.Data.length;
  const result = { time: [] };
  signals.forEach(s => { result[s] = []; });

  for (let i = 0; i < n; i++) {
    result.time.push(period * (i + 1));                          // 1-indexed, matches MATLAB
    const vals = String(J.Data[i]).trim().split(/\s+/).map(Number);
    signals.forEach((s, si) => { result[s].push(vals[si] ?? NaN); });
  }

  return result;
}

// ==================== CSV Column Normalizer ====================

/**
 * Map exported CSV column names to internal rows keys.
 */
function normalizeRowsKeys() {
  const map = {
    'Time_s': 'time',
    'Time_ms': 'time',
    'Tr_Angle_deg': 'Tr_angle',
    'Tr_Velocity_deg/s': 'Tr_velocity',
    'Tr_Current_A': 'Tr_current',
    'El_Angle_deg': 'El_angle',
    'El_Velocity_deg/s': 'El_velocity',
    'El_Current_A': 'El_current',
    'Tr_PosErr_deg': 'Tr_pos_err',
    'El_PosErr_deg': 'El_pos_err',
    'Status': 'status',
  };
  for (const [from, to] of Object.entries(map)) {
    if (rows[from] && rows[from].length > 0) {
      rows[to] = rows[from];
      delete rows[from];
    }
  }
}

/**
 * Split a parsed friction/command-position CSV (columns: xaxis, FPOS, DOUT)
 * into per-axis angle and current arrays.
 *   xaxis === 1  →  Traverse
 *   xaxis === 0  →  Elevation
 * @param {number[]} xaxisArr
 * @param {number[]} FPOSArr
 * @param {number[]} DOUTArr
 * @returns {{ Tr_angle, Tr_current, El_angle, El_current }}
 */
function mapFrictionCsvToRows(xaxisArr, FPOSArr, DOUTArr) {
  const Tr_angle = [], Tr_current = [];
  const El_angle = [], El_current = [];

  for (let i = 0; i < xaxisArr.length; i++) {
    const ax  = Number(xaxisArr[i]);
    const pos = Number(FPOSArr[i]);
    const cur = Number(DOUTArr[i]);
    if (isNaN(ax) || isNaN(pos) || isNaN(cur)) continue;

    if (ax === 1) {
      Tr_angle.push(pos);
      Tr_current.push(cur);
    } else if (ax === 0) {
      El_angle.push(pos);
      El_current.push(cur);
    }
  }

  return { Tr_angle, Tr_current, El_angle, El_current };
}

/**
 * Read and parse a CSV file.
 * Handles two formats:
 *   • Standard: first non-blank line is the column header.
 *   • Preamble: lines before the real header (e.g. motor config params) are skipped
 *     automatically — the first line whose fields include "xaxis" is used as the header.
 * After parsing, if the CSV contains xaxis / FPOS / DOUT columns the rows are mapped
 * to Tr_angle / Tr_current / El_angle / El_current via mapFrictionCsvToRows().
 *
 * @param {File}     file       - The file to read
 * @param {Function} [onComplete] - Optional callback invoked after parsing finishes.
 *                                  When supplied, the normal ATP-filename routing is skipped.
 */
function readFile(file, onComplete) {
  const reader = new FileReader();
  reader.onload = function(event) {
    const text = event.target.result;

    // ── .msig branch (JSON telemetry, not CSV) ───────────────────────────────
    const isMsig = (file.name || '').toLowerCase().endsWith('.msig');
    if (isMsig) {
      let parsed;
      try {
        parsed = parseMsig(text);
      } catch (e) {
        Swal.fire({ title: 'MSIG Parse Error', text: e.message, icon: 'error' });
        return;
      }
      rows = parsed;

      if (typeof onComplete === 'function') {
        onComplete();
        return;
      }

      // Fallback auto-routing for drag-and-drop / toolbar open
      if (typeof vtMarkTestLoaded === 'function') {
        if (rows.GEDFTY !== undefined) vtMarkTestLoaded('vibrationAzimuth');
        else if (rows.GEDFTX !== undefined) vtMarkTestLoaded('vibrationElevation');
      }
      return;
    }

    // ── CSV branch ────────────────────────────────────────────────────────────
    const lines = text.split(/\r?\n/).filter(l => l.trim().length > 0);
    if (lines.length < 2) return;

    // Find the real header line.
    // First, scan for a line that contains the column name 'xaxis' — this handles CSVs
    // that have motor-config preamble rows before the real data header (e.g. com pos.csv).
    // If no such line is found, use line 0 (standard CSV format).
    let headerIdx = 0;
    for (let i = 0; i < Math.min(lines.length - 1, 10); i++) {
      const fields = lines[i].split(',').map(f => f.trim().toLowerCase());
      if (fields.includes('xaxis')) {
        headerIdx = i;
        break;
      }
    }

    const header = lines[headerIdx].split(',').map(h => h.trim());

    // Initialize rows object with empty arrays
    rows = {};
    header.forEach(h => { rows[h] = []; });

    // Parse data rows
    for (let i = headerIdx + 1; i < lines.length; i++) {
      const values = lines[i].split(',');
      if (values.length === header.length) {
        values.forEach((val, j) => {
          rows[header[j]].push(Number(val));
        });
      }
    }

    // If this is a friction/command-position CSV, map xaxis/FPOS/DOUT → axis arrays
    if (rows['xaxis'] && rows['FPOS'] && rows['DOUT']) {
      const mapped = mapFrictionCsvToRows(rows['xaxis'], rows['FPOS'], rows['DOUT']);
      rows.Tr_angle   = mapped.Tr_angle;
      rows.Tr_current = mapped.Tr_current;
      rows.El_angle   = mapped.El_angle;
      rows.El_current = mapped.El_current;
      if (rows['TIME']) rows.time = rows['TIME'];

    } else {
      normalizeRowsKeys();

      // Legacy column renames for backwards compatibility
      if (rows['Angle_deg'])  { rows['Tr_angle']   = rows['Angle_deg'];  delete rows['Angle_deg']; }
      if (rows['Current_A'])  { rows['Tr_current']  = rows['Current_A']; delete rows['Current_A']; }
      if (rows['Torque_mNm']) { rows['Tr_current']  = rows['Torque_mNm']; delete rows['Torque_mNm']; }

      // Ensure expected keys are present
      if (!rows['time'])        rows['time']        = [];
      if (!rows['Tr_angle'])    rows['Tr_angle']    = [];
      if (!rows['Tr_velocity']) rows['Tr_velocity'] = [];
      if (!rows['Tr_current'])  rows['Tr_current']  = [];
      if (!rows['El_angle'])    rows['El_angle']    = [];
      if (!rows['El_velocity']) rows['El_velocity'] = [];
      if (!rows['El_current'])  rows['El_current']  = [];
      if (!rows['Tr_pos_err'])  rows['Tr_pos_err']  = [];
      if (!rows['El_pos_err'])  rows['El_pos_err']  = [];
      if (!rows['status'])      rows['status']      = [];
    }

    // If a callback was provided (e.g. from the VT panel), use it for routing
    if (typeof onComplete === 'function') {
      onComplete();
      return;
    }

    // Default routing by filename
    const name = file.name || '';
    if (typeof handleAtpCsvLoaded === 'function') {
      handleAtpCsvLoaded(name);
    } else if (typeof showTorqueTest === 'function') {
      applySignalProcessingToRows();
      showTorqueTest();
    }
  };
  reader.readAsText(file);
}

// ==================== Data Processing Functions ====================

/**
 * Process data for analysis
 */
function processData() {
  rows["time"] = mult(removeFirst(rows["time"]),0.001);
  rows["padestalAimCmdTr"] = rows["outAimingAlgDebugOutfSpare5"];
  rows["padestalAimCmdEl"] = plus(rows["outAimingAlgDebugOutfSpare6"], 15 * d2r);
  // rows["padestalAimCmdEl"] = rows["outAimingAlgDebugOutfSpare6"];

  rows["padestalAimErrTr"] = minusArrays(rows["outAimingAlgDebugOutfSpare5"], rows["inWS_SensorsstResolversfPsi"]);
  rows["padestalAimErrEl"] = plus(minusArrays(rows["outAimingAlgDebugOutfSpare6"], rows["inWS_SensorsstResolversfTheta"]), 15 * d2r);
  // rows["padestalAimErrEl"] = minusArrays(rows["outAimingAlgDebugOutfSpare6"], rows["inWS_SensorsstResolversfTheta"]);

  rows["totalAimErrTr"] = minusArrays(rows["padestalAimErrTr"], rows["inLEUfMissile_RelAngle_Tr_M"]);
  // rows["totalAimErrEl"] = plus(minusArrays(rows["padestalAimErrEl"], rows["inLEUfMissile_RelAngle_El_M"]), +15 * d2r);
  rows["totalAimErrEl"] = minusArrays(rows["padestalAimErrEl"], rows["inLEUfMissile_RelAngle_El_M"]);

  rows["CpCmd_Tr"] = mult(derivative(rows["inWS_SensorsstResolversfPsi"]), 0.5);
  // rows["CpCmd_El"] = plus(mult(derivative(rows["inWS_SensorsstResolversfTheta"]), 0.5), -15 * d2r);
  rows["CpCmd_El"] = mult(derivative(rows["inWS_SensorsstResolversfTheta"]), 0.5);
}

// ==================== CSV Export Functions ====================

/**
 * Export data to CSV with default filename
 */
function export2csv() {
  exportToCsv('download.csv', rows);
}

/**
 * Export data to CSV file
 * @param {string} filename - The filename for the CSV file
 * @param {Object} rows - The data object to export
 */
function exportToCsv(filename, rows) {

  var processRow = function (row) {
    var finalVal = '';
    for (var j = 0; j < row.length; j++) {
      var result = processVal(row[j])
      if (j > 0)
        finalVal += ',';
      finalVal += result;
    }
    return finalVal + '\n';
  };

  var csvFile = '';
  // for (var i = 0; i < rows.length; i++) {
  //     csvFile += processRow(rows[i]););
  // }
  let fields = Object.keys(rows);

  csvFile += processRow(Object.keys(rows));
  //Object.keys(rows).forEach(field => csvFile += processRow(rows[field]));
  for (var j = 0; j < rows[fields[0]].length; j++) {
    csvFile += column2row(rows, j);
  }


  var blob = new Blob([csvFile], { type: 'text/csv;charset=utf-8;' });
  if (navigator.msSaveBlob) { // IE 10+
    navigator.msSaveBlob(blob, filename);
  } else {
    var link = document.createElement("a");
    if (link.download !== undefined) { // feature detection
      // Browsers that support HTML5 download attribute
      var url = URL.createObjectURL(blob);
      link.setAttribute("href", url);
      link.setAttribute("download", filename);
      link.style.visibility = 'hidden';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  }

  function column2row(row, j) {
    let finalVal = '';
    Object.keys(rows).forEach(field => finalVal += processVal(row[field][j]) + ',');
    finalVal = finalVal.slice(0, -1);
    return finalVal + '\n';
  }

  function processVal(val) {
    var innerValue = val === null ? '' : val.toString();
    if (val instanceof Date) {
      innerValue = val.toLocaleString();
    };
    var result = innerValue.replace(/"/g, '""');
    if (result.search(/("|,|\n)/g) >= 0)
      result = '"' + result + '"';
    return result;
  }
}

/**
 * Format current date/time as yymmdd_HHMMSS
 * @returns {string} Formatted timestamp string
 */
function formatTimestamp() {
  const d = new Date();
  const yy = String(d.getFullYear()).slice(-2);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const HH = String(d.getHours()).padStart(2, '0');
  const MM = String(d.getMinutes()).padStart(2, '0');
  const SS = String(d.getSeconds()).padStart(2, '0');
  return `${yy}${mm}${dd}_${HH}${MM}${SS}`;
}

/**
 * Apply signal processing in place to the global rows object.
 * Scales time → seconds, angles/velocities × 0.1, currents × 0.001,
 * then applies a window-3 median filter to all data channels.
 * Call this once after recording stops, before saving or plotting.
 */
function applySignalProcessingToRows() {
  const p = applySignalProcessing(rows);
  Object.keys(p).forEach(k => { rows[k] = p[k]; });
}

// ==================== Exported Functions ====================

// Make functions available globally
window.parseMsig              = parseMsig;
window.normalizeRowsKeys      = normalizeRowsKeys;
window.mapFrictionCsvToRows   = mapFrictionCsvToRows;
window.readFile               = readFile;
window.processData            = processData;
window.export2csv             = export2csv;
window.exportToCsv            = exportToCsv;
window.formatTimestamp        = formatTimestamp;
window.applySignalProcessingToRows = applySignalProcessingToRows;