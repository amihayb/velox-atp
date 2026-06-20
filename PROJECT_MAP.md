# Project Map — Velox ATP

> **For AI agents:** Read this file before making any changes. It describes the full project structure, how the code is organized, and the key conventions you must follow.

---

A **Progressive Web App (PWA)** for Velox Gimbal acceptance testing. Runs entirely in the browser — connect the device over USB/serial, control movement, load ATP test CSV files, view results with charts and pass/fail tables, and print PDF reports.  
No server is required. Open `index.html` directly (or host on GitHub Pages) — the app also works offline.  
**Important:** because the app is opened as a `file://` URL locally, ES-module `import` is blocked by CORS. All scripts are loaded as plain classic `<script>` tags.

---

## Top-level files

| File | Purpose |
|---|---|
| `index.html` | Single-page application shell — loads all scripts, defines all HTML |
| `StyleSheet.css` | All visual styling (light/dark themes, layout, buttons, panels) |
| `manifest.json` | PWA metadata — name, icons, display mode (installable as a desktop app) |
| `sw.js` | Service Worker — caches assets for offline use |
| `LICENSE` | License file |
| `README.md` | Short project description |
| `PROJECT_MAP.md` | This file |
| `showSineTest.m` | MATLAB reference script for friction analysis validation |

---

## JavaScript modules (`js/`)

Scripts are loaded in this exact order in `index.html`:

```
constants.js → mathUtils.js → uiUtils.js → atpCriteria.js → atpTests.js → panelUI.js
             → gimbalSerial.js → fileHandling.js → plotting.js
             → movementControl.js → app.js → blauplot-bundle.js
```

Each file exposes its public API by assigning to `window.*` at the bottom, so later scripts can call them.

---

### `js/constants.js`
Defines all **numbers and settings** used across the app — never changed at runtime.

Key values:
- `deg2ticks = 2¹⁸ / 360` — converts degrees to encoder ticks
- `r2d`, `d2r` — radian/degree conversion factors
- `SERIAL_BAUD_RATE = 115200`
- `DEFAULT_VELOCITY`, `MAX_VELOCITY` (deg/s)
- `PREDEFINED_POSITIONS` — home, topRight, topLeft, bottomRight, bottomLeft
- `MOVEMENT_STATUS_TYPES`, `STATUS_COLORS`
- `initialRows` — blank template for the `rows` recording object

---

### `js/mathUtils.js`
**Pure math helpers** — no DOM access, no serial.

| Function | What it does |
|---|---|
| `diff(y)` | Numerical derivative |
| `integrate(y)` | Numerical integral |
| `filter(y, ws)` | 2nd-order Butterworth low-pass filter |
| `detrend(y)` | Remove linear trend |
| `fixAngle(y)` | Unwrap angle (fix 360° wrapping jumps) |
| `std(v)` | Standard deviation |
| `fitLinear(x, y)` | Linear regression (slope + bias) |
| `mult`, `plus`, `minusArrays`, etc. | Array arithmetic shortcuts |
| `applySignalProcessing(rows)` | Copies rows, scales time/angles/currents to physical units, applies median filter |
| `createStreamingMedian5()` | Rolling 5-sample median filter (used for live angle smoothing) |
| `computeFrictionAnalysis(angles, currents)` | Bins angle/current data into 200 bins, computes forward/backward means, midline (30-pt moving average), and deviation — returns full analysis object used by Command Position results |
| `computeVibrationAnalysis(time, gyro)` | Subtracts DC offset from gyro signal, converts to µRad (`× π/180 × 1e6`), computes RMS and STD — returns `{ time, intGyro, rms, stdDev }` used by Vibration Azimuth and Elevation tests |

---

### `js/uiUtils.js`
**Small DOM utilities** — helpers used across the whole app.

| Function | What it does |
|---|---|
| `about()` | Shows the about/contact SweetAlert dialog |
| `drawTable(data)` | Renders a 4-column pass/fail table (Parameter, Traverse, Elevation, Criteria) into `#resultsTable` |
| `drawTableOneCol(data)` | Renders a 3-column single-value pass/fail table into `#resultsTable` |
| `cleanUp()` | Hides welcome text, clears `#resultsTable` |
| `playLocalTone()` | Plays the ping sound on joystick moves |
| `validateAngleInput(el)` | Validates a degree input field |
| `validateVelocityInput(el)` | Validates a velocity input field |
| `waitForPosition(tr, el)` | Polls `PositionInputTR/EL` until gimbal reaches target angles |
| `updateInputValue(id, value, factor, dp)` | Scales a raw number and sets an input field value |
| `updateErrorBits(val)` | Decodes R1[9] error bits and updates `#errorBitsDisplay` |

---

### `js/atpCriteria.js`
**Central pass/fail limits** for all ATP tests. Add entries here as each test is implemented.

Exposes `window.ATP_CRITERIA`:

```js
ATP_CRITERIA = {
  commandPosition: {
    frictionLimit: 5,   // [A]  max mean current deviation (fwd and bwd, both axes)
  },
  accuracy: {},
  drift: {},
  dynamic: {},
  gyroTemp: {},
  vibrationAzimuth: {
    rmsLimit: 300,   // [µRad]  max RMS of integrated gyro — update to match ATP spec
    stdLimit: 300,   // [µRad]  max STD of integrated gyro — update to match ATP spec
  },
  vibrationElevation: {
    rmsLimit: 300,   // [µRad]  max RMS of integrated gyro — update to match ATP spec
    stdLimit: 300,   // [µRad]  max STD of integrated gyro — update to match ATP spec
  },
};
```

**Must be loaded before `atpTests.js`.**

---

### `js/atpTests.js`
**ATP results rendering, PDF report generation, and View Telemetry state.**

#### Test registry

```js
const ATP_TEST_DEFS = [
  { key: 'commandPosition',    label: 'Command Position',    csvPrefix: 'CommandPosition' },
  { key: 'accuracy',           label: 'Accuracy',            csvPrefix: 'Accuracy' },
  { key: 'drift',              label: 'Drift',               csvPrefix: 'Drift' },
  { key: 'dynamic',            label: 'Dynamic',             csvPrefix: 'Dynamic' },
  { key: 'gyroTemp',           label: 'Gyro Temp',           csvPrefix: 'GyroTemp' },
  { key: 'vibrationAzimuth',   label: 'Vibration Azimuth',   csvPrefix: 'VibrationAzimuth' },
  { key: 'vibrationElevation', label: 'Vibration Elevation', csvPrefix: 'VibrationElevation' },
];
```

Each `csvPrefix` is matched against the loaded filename to route CSVs to the correct test slot.

#### Plot helpers (reusable by all tests)

| Function | What it does |
|---|---|
| `getPlotTheme()` | Reads CSS variables and returns a theme object for BlauPlot layouts |
| `subplotAxisRefs(idx)` | Returns `{ xRef, yRef }` for a subplot index (1-based) |
| `buildXYTrace(x, y, idx, opts)` | Builds a Plotly scatter trace bound to subplot `idx` |

#### Implemented test: Command Position

The Command Position test reuses the friction analysis algorithm. CSV format: `xaxis, TIME, FPOS, DOUT, FVEL` — rows with `xaxis=1` are Traverse, `xaxis=0` are Elevation.

| Function | What it does |
|---|---|
| `frictionTestPassed(tr, el)` | Returns true when all four mean deviations ≤ `ATP_CRITERIA.commandPosition.frictionLimit` |
| `showFrictionTestResults(tr, el, plotId?, tableId?)` | Renders 2×2 BlauPlot subplot (raw scatter, binned means, midline, deviation) and pass/fail table. When `plotId === 'plot'` (default), clears `#plot-area` first. When a custom `plotId` is supplied (PDF off-screen capture), renders directly into the provided div. |
| `finishFrictionTestResults(silent?)` | Runs `computeFrictionAnalysis` on `rows`, optionally shows pass/fail SweetAlert popup, then calls `showFrictionTestResults()` |

#### View Telemetry state

| Object / Function | What it does |
|---|---|
| `vtSavedRows` | `{ commandPosition, accuracy, … }` — deep copies of `rows` at the time each CSV was loaded |
| `vtLoadedTests` | `{ commandPosition: bool, … }` — tracks which tests have a file loaded |
| `handleAtpCsvLoaded(fileName)` | Routes a loaded CSV to the matching test key via `ATP_TEST_DEFS` prefix matching; calls `vtMarkTestLoaded()` |
| `vtMarkTestLoaded(key)` | Saves `rows` snapshot, marks test loaded, calls `checkAllTestsLoaded()` |
| `resetVtLoadedTests()` | Clears all state — called each time the ATP Results panel opens |
| `checkAllTestsLoaded()` | Shows the Print to PDF button when at least one test is loaded |

#### Per-test result viewers

| Function | What it does |
|---|---|
| `vtShowCommandPositionResults()` | Restores snapshot → calls `finishFrictionTestResults(true)` → renders 2×2 plot + table |
| `vtShowAccuracyResults()` | Placeholder — shows "coming soon" message |
| `vtShowDriftResults()` | Placeholder |
| `vtShowDynamicResults()` | Placeholder |
| `vtShowGyroTempResults()` | Placeholder |
| `vtShowVibrationAzimuthResults()` | Restores snapshot, runs `computeVibrationAnalysis` on `GEDFTY`, renders single plot + table |
| `vtShowVibrationElevationResults()` | Restores snapshot, runs `computeVibrationAnalysis` on `GEDFTX`, renders single plot + table |

#### PDF report

| Function | What it does |
|---|---|
| `getPdfRenderFns()` | Returns a `{ testKey: renderFn(plotId, tableId) }` map for implemented tests. Add an entry here when a new test gets its real visualization. Currently implemented: `commandPosition`, `vibrationAzimuth`, `vibrationElevation`. |
| `computePassResults()` | Returns `{ testKey: true/false/null }` for all loaded tests — `null` means not yet implemented |
| `printAtpReport()` | Full off-screen render + `Plotly.toImage()` PNG capture → builds report HTML → opens print dialog. Shows "Building Report…" spinner while running. Forces white theme on all plots before capture. For placeholder tests shows "coming soon" text instead of a plot. |

**PDF page structure:**
1. Cover page — metadata box (Unit Number, Operator, Date/Time, Remarks) + Test Summary table (PASS/FAIL per test, or "Pending")
2. One page per loaded test — plot image + pass/fail table

**Depends on:** `atpCriteria.js` (`ATP_CRITERIA`), `mathUtils.js` (`computeFrictionAnalysis`, `computeVibrationAnalysis`), `blauplot-bundle.js` (`window.BP`), `app.js` (`rows`).

---

### `js/panelUI.js`
**Side-panel open/close functions** — builds and destroys the two navigation panels and adjusts content-area margins.

| Function | What it does |
|---|---|
| `MovementControl()` | Opens the Movement Control side panel |
| `closeMovementControl()` | Closes it and restores layout margins |
| `openComplexScenario(type)` | Opens sine/linear scenario configuration dialog |
| `closeComplexScenario()` | Closes the dialog |
| `ViewTelemetry()` | Opens the **ATP Results** side panel (`#view-telemetry-panel`) with metadata fields and 7 test sections (each with Choose File + Show Results) |
| `closeViewTelemetry()` | Closes the ATP Results panel and restores layout margins. Also toggles closed if already open (second click). |

**ATP Results panel metadata fields** (pre-filled / editable by user):
- `#vt-unit-no` — Unit Number (text)
- `#vt-operator` — Operator name
- `#vt-datetime` — Date/Time (pre-filled on open)
- `#vt-remarks` — Remarks (textarea)

Read by `printAtpReport()` to populate the PDF cover page.

**Per-test UI elements** (generated dynamically for each of the 7 tests):
- `#vt-file-{key}` — hidden file input (`.csv` for most tests; `.msig` for `vibrationAzimuth` and `vibrationElevation`)
- `#vt-filename-{key}` — filename label (shows loaded file name)
- `#vt-show-{key}` — Show Results button (enabled after CSV loaded, calls `vtShow{Test}Results()`)
- `#btn-print-pdf` — Print to PDF button (hidden until at least one test is loaded)

**Layout margin management:** Every panel open/close function adjusts `marginLeft` on three elements together: `#explenation_text`, `#plot-area`, and `#resultsTable`.
- Panel open → `720px` (350px main sidebar + 350px panel + 20px gap)
- Panel close → `370px` (350px main sidebar + 20px gap)

---

### `js/gimbalSerial.js`
**All serial communication** with the hardware via the Web Serial API.

> **Note:** This module still uses the original Lynx/Elmo serial protocol (`R1[x]` registers). It will be replaced when the Velox communication project is integrated.

| Function | What it does |
|---|---|
| `requestSerialPort()` | Opens the COM port (prompts user to pick it) |
| `closeSerialPort()` | Closes connection and releases locks |
| `reconnectSerialPort()` | Closes and reopens the same port |
| `sendMsg(msg)` | Sends a command string to the device |
| `readMsg(msg)` | Sends a command and reads back the response |
| `flushSerialReader()` | Clears stale bytes from the receive buffer |
| `showLiveData(state)` | Starts/stops a 20 ms polling loop |
| `updateLiveData()` | Reads one telemetry snapshot, updates UI inputs, appends to `rows` if recording |

---

### `js/fileHandling.js`
**CSV import and export.**

| Function | What it does |
|---|---|
| `parseMsig(text)` | Parses a Nanomotion `.msig` JSON telemetry file. Reads `Configuration.Period`, signal names from `Signals[]`, and data rows from `Data[]`. Time is 1-indexed (`period × (i+1)`) to match MATLAB. Returns `{ time, GEDFTY }` or `{ time, GEDFTX }`. |
| `readFile(file, onComplete?)` | Parses a file into the global `rows` object. If the file has a `.msig` extension, delegates to `parseMsig()` and routes to the correct vibration test key. For CSV files: detects and skips motor-config preamble lines; if CSV has `xaxis/FPOS/DOUT` columns, calls `mapFrictionCsvToRows()`; otherwise normalizes column names via `normalizeRowsKeys()`. If `onComplete` callback is provided, calls it instead of auto-routing. |
| `mapFrictionCsvToRows(xaxis, FPOS, DOUT)` | Splits rows by `xaxis` flag (1=Traverse, 0=Elevation) into `Tr_angle/Tr_current` and `El_angle/El_current` arrays |
| `normalizeRowsKeys()` | Maps exported column names (e.g. `Tr_Angle_deg`) to internal keys (e.g. `Tr_angle`) |
| `saveDataToCSV(prefix?)` | Downloads current `rows` as a `.csv` with a timestamp. Default prefix: `'velox'` |
| `exportToCsv(filename, rows)` | Generic CSV exporter |
| `applySignalProcessingToRows()` | Delegates to `applySignalProcessing` from `mathUtils.js` |
| `formatTimestamp()` | Returns `yymmdd_HHMMSS` string for filenames |

**CSV input format for Command Position / Friction tests:**

| Column | Meaning |
|---|---|
| `xaxis` | Active axis: `1` = Traverse, `0` = Elevation |
| `TIME` | Timestamp (ms) |
| `FPOS` | Angle [deg] |
| `DOUT` | Motor current [A] |
| `FVEL` | Velocity [deg/s] |

Files may have 1–2 preamble header rows before the real column header — `readFile` detects this by scanning the first 10 lines for a row containing `"xaxis"`.

**MSIG input format for Vibration tests:**

`.msig` files are JSON. Structure:
```json
{
  "Configuration": { "Period": 0.001 },
  "Signals": ["GEDFTY"],
  "Data": ["-0.005994019", "-0.006109026", "..."]
}
```

| Field | Meaning |
|---|---|
| `Configuration.Period` | Sample interval [s] — used to build the `time` array |
| `Signals` | Array of signal names — `["GEDFTY"]` for Azimuth, `["GEDFTX"]` for Elevation |
| `Data` | One string per sample; space-separated values if multiple signals |

After parsing: `rows.time` and `rows.GEDFTY` (or `rows.GEDFTX`) are populated.  
The `GEDFTY`/`GEDFTX` values are in degrees; `computeVibrationAnalysis` converts them to µRad.

---

### `js/plotting.js`
**Plotly.js chart helpers** (legacy multi-cell layout style, kept for compatibility).

> **Note:** `plotting.js` assigns `window.calculateRegression` but the function body is commented out — avoid calling `calculateRegression()`.

---

### `js/movementControl.js`
**Gimbal movement commands** sent over serial.

> **Note:** Movement commands use the legacy Elmo serial protocol and will be replaced when the Velox communication project is integrated.

| Function | What it does |
|---|---|
| `sendToAngles()` | Moves both axes to angles typed in the UI |
| `moveToPosition(name, tr, el)` | Moves to a named preset position |
| `runScenario(scenario)` | Runs `'scan'`, `'demo1'`, or `'demo2'` |
| `joystickCmd(direction)` | Increments/decrements traverse or elevation by 1° |
| `sendVelocity(v)` | Sends velocity to both axes; clamps to `MAX_VELOCITY` |
| `setZeroAngles(axis)` | Sets current position as the zero angle for an axis |
| `commutation(axis)` | Automated motor commutation with progress indicator |
| `playTune()` | Sends `R1[1]=8` — plays a melody on the device |
| `updateMovementStatus(msg, type)` | Updates the status bar text and color |
| `validateMovementPrerequisites()` | Checks serial is connected and motor is on |

---

### `js/app.js`
**Application entry point** — wires everything together.

Key responsibilities:
- Theme toggle (light/dark), persisted in `localStorage` as `'gimbal-theme'`
- `updateVeloxImage(theme)` — switches welcome screen image between `velox-day.png` and `velox-night.png`
- `updateNanomotionLogo(theme)` — switches top-nav logo between `nanomotion-logo.png` (light) and `nanomotion-logo-night.png` (dark)
- Emergency stop (`stopSignClick`) — sends stop command 5 times then turns motor off
- `connectToggle()` — connects/disconnects serial and starts/stops live data
- `motorToggle()` — async; shows a SweetAlert safety warning before enabling the motor
- `recordData()` — manual start/stop of data recording
- `AnalyzeRecord()` — opens a file picker to load a previously saved CSV
- Drag-and-drop zone for CSV files
- Active button highlighting

**Global data store (`rows` object):**
```js
rows = {
  time,           // ms since recording start
  Tr_angle,       // traverse angle (deg)
  Tr_velocity,    // traverse velocity (deg/s)
  Tr_current,     // traverse current (A)
  El_angle,       // elevation angle (deg)
  El_velocity,    // elevation velocity (deg/s)
  El_current,     // elevation current (A)
  Tr_cmd_angle,   // traverse commanded angle (deg)
  El_cmd_angle,   // elevation commanded angle (deg)
  Tr_pos_err,     // traverse position error (deg)
  El_pos_err,     // elevation position error (deg)
  status          // status word
}
```
Filled by `updateLiveData()` during recording; also populated by `readFile()` when a CSV is loaded. Read by `saveDataToCSV()` and all plotting/analysis functions.

---

### `js/blauplot-bundle.js`
**BlauPlot bundled as a plain script** — safe for `file://` origin (no ES module imports).

Exposes `window.BP` with:

| Property | What it does |
|---|---|
| `BP.buildLine(signal, rows, subplotIdx, xKey, opts)` | Builds a Plotly trace for one signal |
| `BP.buildLayout(rows, cols, opts)` | Builds a Plotly layout for an N×M subplot grid |
| `BP.plot(containerId, traces, layout, config?)` | Calls `Plotly.newPlot` |
| `BP.yline(containerId, value, opts)` | Adds a horizontal limit/threshold line |
| `BP.drawTable(containerId, data)` | Renders a 4-column pass/fail table (Parameter, Traverse, Elevation, Criteria) |
| `BP.drawTableOneCol(containerId, data)` | Renders a 3-column single-value pass/fail table |
| `BP.clearTable(containerId)` | Empties a table container |
| `BP.stats(arr)` | Returns `{ mean, std, min, max, n }` |

**Why a bundle:** `BlauPlot/*.js` uses ES module syntax (`export`), which Chrome blocks on `file://` URLs. `blauplot-bundle.js` is a manually maintained IIFE copy. If `BlauPlot/*.js` source is updated, update `blauplot-bundle.js` to match.

---

## BlauPlot library (`BlauPlot/`)

Original ES-module source — not loaded directly by `index.html`. These files are the source of truth for `blauplot-bundle.js`.

| File | Purpose |
|---|---|
| `index.js` | Barrel re-export |
| `plot.js` | `buildLine`, `buildLayout`, `plot`, `yline`, `xline` |
| `table.js` | `drawTable`, `drawTableOneCol`, `clearTable` |
| `math.js` | Pure math: `diff`, `integrate`, `filter`, `stats`, `smoothAngle`, etc. |
| `parser.js` | `parseFile` (async), `parseText` — CSV parsing |

---

## HTML structure (`index.html`)

```
<body>
  #topnav          — Nanomotion logo, file open, record, Glimpse link, theme toggle, about
  #sidenav         — connection toggle, motor toggle, live telemetry, nav buttons
                       (nav buttons: Movement Control | ATP Results)
  #drop-zone       — main content area
    #explenation_text  — welcome screen (Velox image + description; hidden after test results load)
    #resultsTable      — pass/fail table container (drawn by BP.drawTable)
    #plot-area         — chart container
      #plot            — Plotly renders here
  .movement-panel  — (dynamically appended to body when a panel opens)
```

**Margin layout:**

| State | `#explenation_text` | `#resultsTable` | `#plot-area` |
|---|---|---|---|
| Default (CSS) | `margin-left: 370px` | `margin-left: 370px` | `margin-left: 370px` |
| Panel open (JS) | `720px` | `720px` | `720px` |
| Panel closed (JS) | `370px` | `370px` | `370px` |

---

## Images (`images/`)

| File | Used | Purpose |
|---|---|---|
| `nanomotion-logo.png` | ✓ | Top-nav logo — light theme (`id="nanomotionLogo"`) |
| `nanomotion-logo-night.png` | ✓ | Top-nav logo — dark theme |
| `velox-day.png` | ✓ | Welcome screen image — light theme (`id="veloxImage"`) |
| `velox-night.png` | ✓ | Welcome screen image — dark theme |
| `logo-title.svg` | ✓ | Blau Robotics logo (top-nav right side) |
| `StopSign.svg` | ✓ | Emergency stop overlay (shown when connected) |
| `glimpse-bw-icon.svg` | ✓ | Glimpse link icon in top nav |
| `logo-192x192.png` | ✓ | PWA icon |
| `logo-512x512.png` | ✓ | PWA icon |
| `logo-180x180.png` | ✓ | PWA apple-touch-icon |
| `logo-title-1200x630.png` | ✓ | Open Graph social-media preview image |
| `lynx-day.png`, `lynx-night.png` | ✗ | Old Lynx images — no longer referenced, can be deleted |
| `RafLogo.svg`, `RafaelLogo.ico`, `Rafael_Advanced_Defense_Systems_Logo.png` | ✗ | Old Rafael branding — no longer referenced, can be deleted |
| `logo-title.png` | ✗ | Duplicate of `logo-title.svg` — not referenced, can be deleted |

---

## Other folders

| Folder | Contents |
|---|---|
| `ExampleResults/` | Sample CSV files for testing result visualization (e.g. `com pos.csv`) |
| `vendor/` | Third-party libraries: Plotly.js, SweetAlert2, regression.min.js, Font Awesome CSS |
| `fonts/` | Font Awesome webfont files |
| `assets/` | `minimal-ping.mp3` (joystick click sound) |

---

## Adding a new test — checklist

When implementing one of the 6 remaining placeholder tests:

1. **`js/atpCriteria.js`** — add pass/fail limits to the test's key (e.g. `accuracy: { maxError: 0.5 }`)
2. **`js/atpTests.js`** — replace `vtShow{Test}Results()` placeholder with real `showFrictionTestResults`-style function that accepts `(plotId?, tableId?)` and only clears `#plot-area` when `plotId === 'plot'`
3. **`js/atpTests.js` — `getPdfRenderFns()`** — add an entry `{ testKey: function(pId, tId) { … } }` so the PDF renderer picks it up automatically
4. **`js/atpTests.js` — `computePassResults()`** — add pass/fail computation for the new test key

---

## Data flow summary

```
Hardware (device) ──USB──► Web Serial API
                                │
                         gimbalSerial.js
                         (sendMsg / readMsg)
                                │
              ┌─────────────────┼──────────────────┐
              │                 │                  │
          app.js          movementControl.js    updateLiveData()
       (recording,         (move commands)          │
        connect/motor)                         rows{} object
              │                                     │
         fileHandling.js               ┌────────────┤
         (save/load CSV) ◄─────────────┤            │
                                  atpTests.js   blauplot-bundle.js
                              (analysis, charts, (BP: plots,
                               PDF report)       limit lines,
                                                 pass/fail table)
                                       │
                               atpCriteria.js
                               (pass/fail limits)
```

---

## Known issues / caveats

| Issue | Location | Impact |
|---|---|---|
| `calculateRegression` assigned to `window` but body is commented out | `js/plotting.js` | `ReferenceError` if called — avoid |
| `showTorqueTest()` referenced in `fileHandling.js` fallback | `js/fileHandling.js` line ~163 | Guarded by `typeof` check — no crash; CSVs with unrecognised names are silently ignored |
| `turnOffMotor` defined in both `app.js` and `movementControl.js` | both | Last-loaded wins (`movementControl.js`) — no functional issue |
| `BlauPlot/*.js` and `js/blauplot-bundle.js` can drift out of sync | `blauplot-bundle.js` | Update bundle manually when BlauPlot source changes |
| `gimbalSerial.js` and `movementControl.js` use the old serial protocol | both | Movement panel UI works visually but won't communicate with Velox hardware until replaced |
