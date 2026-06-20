/**
 * Movement Control Module — Velox Binary Protocol
 * Ported from VeloxControl. Sends movement commands using the binary protocol
 * helpers (moveCmd, velCmd, setV0) defined in gimbalSerial.js.
 *
 * Public API (called by panelUI.js and app.js):
 *   sendToAngles, moveToPosition, runScenario, joystickCmd, sendVelocity,
 *   startSineMove, startLinearMove, playTune, turnOffMotor,
 *   validateMovementPrerequisites, updateMovementStatus
 */

let currentVelocity = DEFAULT_VELOCITY;

// ==================== Status ====================

/**
 * Update the status bar text and colour inside the Movement Control panel.
 * @param {string} message
 * @param {'error'|'moving'|'running'|'ready'} type
 */
function updateMovementStatus(message, type) {
    const el = document.getElementById('movementStatus');
    if (!el) return;
    el.textContent = message;
    const colors = { error: '#dc3545', moving: '#007bff', running: '#28a745' };
    el.style.color = colors[type] || '#6c757d';
}

// ==================== Validation ====================

/**
 * Return true only when a serial port is open and the motor toggle is on.
 * Shows an error status message and returns false otherwise.
 */
function validateMovementPrerequisites() {
    if (!serialPort) {
        updateMovementStatus('Error: No connection to device', 'error');
        return false;
    }
    const motorEl = document.getElementById('motor-toggle');
    if (!motorEl || !motorEl.checked) {
        updateMovementStatus('Error: Motors are off', 'error');
        return false;
    }
    return true;
}

// ==================== Core Movement ====================

/**
 * Read TR/EL angle inputs and send move commands to both axes.
 */
function sendToAngles() {
    if (!validateMovementPrerequisites()) return;
    const tr = parseFloat(document.getElementById('trAngle')?.value) || 0;
    const el = parseFloat(document.getElementById('elAngle')?.value) || 0;
    updateMovementStatus(`Moving to TR: ${tr}°, EL: ${el}°`, 'moving');
    sendMsg([...moveCmd(tr, 1), ...moveCmd(el, 0)]);
}

/**
 * Move to a named preset position (called by predefined-position buttons).
 * @param {string} position - Human-readable name shown in the status bar.
 * @param {number} tr       - Traverse target angle.
 * @param {number} el       - Elevation target angle.
 */
function moveToPosition(position, tr, el) {
    const trInput = document.getElementById('trAngle');
    const elInput = document.getElementById('elAngle');
    if (trInput) trInput.value = tr;
    if (elInput) elInput.value = el;
    updateMovementStatus(`Moving to ${position}`, 'moving');
    sendMsg([...moveCmd(tr, 1), ...moveCmd(el, 0)]);
}

// ==================== Scenarios ====================

/**
 * Run a named scenario.
 * @param {'scan'|'demo1'|'demo2'} scenario
 */
function runScenario(scenario) {
    if (!validateMovementPrerequisites()) return;
    switch (scenario) {
        case 'scan':
            updateMovementStatus('Running scan (drift mode)…', 'running');
            sendMsg(setV0(12));
            break;
        case 'demo1':
            updateMovementStatus('Running demo 1 (stab mode)…', 'running');
            sendMsg(setV0(15));
            break;
        case 'demo2':
            updateMovementStatus('Running demo 2…', 'running');
            sendMsg([...moveCmd(-7, 1), ...moveCmd(0, 0)]);
            break;
    }
}

/**
 * Start a sine-wave move (configuration comes from the Complex Scenarios dialog).
 * Full implementation pending — logs parameters and closes the dialog.
 */
function startSineMove() {
    const amplitude = parseFloat(document.getElementById('sineAmplitude')?.value);
    const frequency = parseFloat(document.getElementById('sineFrequency')?.value);
    const duration  = parseFloat(document.getElementById('sineDuration')?.value);
    updateMovementStatus(`Sine move ${amplitude}° @ ${frequency} Hz — not yet implemented`, 'running');
    closeComplexScenario();
    console.log(`startSineMove: ${amplitude}°, ${frequency} Hz, ${duration} s — pending implementation`);
}

/**
 * Start a repeated linear move (configuration comes from the Complex Scenarios dialog).
 * Full implementation pending — logs parameters and closes the dialog.
 */
function startLinearMove() {
    const start    = parseFloat(document.getElementById('linearStart')?.value);
    const end      = parseFloat(document.getElementById('linearEnd')?.value);
    const reps     = parseInt(document.getElementById('linearReps')?.value);
    const velocity = parseFloat(document.getElementById('linearVelocity')?.value);
    updateMovementStatus(`Linear move ${start}° → ${end}° — not yet implemented`, 'running');
    closeComplexScenario();
    console.log(`startLinearMove: ${start}° to ${end}°, ${reps} reps, ${velocity} °/s — pending`);
}

// ==================== Joystick ====================

/**
 * Increment/decrement the joystick counters and send a velocity command.
 * Each joystick step maps to 5 units of velocity (adjust the multiplier if needed).
 * @param {'UP'|'DOWN'|'LEFT'|'RIGHT'|'CENTER'} direction
 */
function joystickCmd(direction) {
    if (!validateMovementPrerequisites()) return;
    playLocalTone();
    switch (direction) {
        case 'UP':     joystickEl++; break;
        case 'DOWN':   joystickEl--; break;
        case 'RIGHT':  joystickTr++; break;
        case 'LEFT':   joystickTr--; break;
        case 'CENTER': joystickTr = 0; joystickEl = 0; break;
    }
    sendMsg([...velCmd(joystickTr * 5, 1), ...velCmd(joystickEl * 5, 0)]);
}

// ==================== Velocity ====================

/**
 * Update the current velocity setting (clamped to 0…MAX_VELOCITY).
 * Velocity is stored locally and applied per-command; it is not sent as a
 * standalone packet in the binary protocol.
 * @param {number|string} v
 */
function sendVelocity(v) {
    let vel = parseFloat(v);
    if (isNaN(vel) || vel < 0) vel = 0;
    if (vel > MAX_VELOCITY) {
        vel = MAX_VELOCITY;
        const el = document.getElementById('movementVelocity');
        if (el) el.value = MAX_VELOCITY;
        updateMovementStatus(`Velocity clamped to max ${MAX_VELOCITY} °/s`, 'error');
    }
    currentVelocity = vel;
}

// ==================== Misc ====================

/**
 * Play a melody on the device (setV0 value 8).
 */
function playTune() {
    if (!validateMovementPrerequisites()) return;
    sendMsg(setV0(8));
}

/**
 * Turn off the motor by unchecking the motor toggle.
 * Mirrors what app.js does so commutation / emergency-stop code can call it.
 */
function turnOffMotor() {
    const el = document.getElementById('motor-toggle');
    if (el?.checked) {
        el.checked = false;
        motorToggle(el);
    }
}

// ==================== Exports ====================

window.validateMovementPrerequisites = validateMovementPrerequisites;
window.sendToAngles         = sendToAngles;
window.moveToPosition       = moveToPosition;
window.runScenario          = runScenario;
window.joystickCmd          = joystickCmd;
window.sendVelocity         = sendVelocity;
window.startSineMove        = startSineMove;
window.startLinearMove      = startLinearMove;
window.playTune             = playTune;
window.turnOffMotor         = turnOffMotor;
window.updateMovementStatus = updateMovementStatus;
