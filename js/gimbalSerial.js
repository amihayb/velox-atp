/**
 * Serial Communication Module — Velox Binary Protocol
 * Ported from VeloxControl. Replaces the legacy Elmo R1[x] text-command protocol.
 *
 * Packet format (envelope = true):
 *   [0xE4, 0xA5, 0x00, 0xD5,  len+3,  ...payload,  0xDA]
 *
 * Protocol command builders (moveCmd / velCmd / setV0 / get4Bytes) are defined
 * here so they are available to movementControl.js and app.js.
 */

// Global serial-port handles (accessible to movementControl.js via shared global scope)
let serialPort;
let writer;
let reader;

// ==================== Core Serial Functions ====================

/**
 * Prompt the user to pick a COM port and open it at 115 200 baud.
 * @returns {Promise<boolean>} true on success
 */
async function requestSerialPort() {
    try {
        serialPort = await navigator.serial.requestPort();
        await serialPort.open({ baudRate: 115200 });
        writer = serialPort.writable.getWriter();
        reader = serialPort.readable.getReader();
        console.log('Serial port opened successfully!');
        return true;
    } catch (error) {
        console.error('Error connecting to serial port:', error);
        return false;
    }
}

/**
 * Send a command to the gimbal using the Velox binary packet protocol.
 * @param {number[]} message  - Byte array payload (use moveCmd / velCmd / setV0 to build it).
 * @param {boolean}  [envelope=true] - When true, wraps payload in the Velox packet envelope.
 *                                     Pass false to write raw bytes.
 */
async function sendMsg(message, envelope = true) {
    if (!writer) {
        console.warn('sendMsg called without an open serial writer');
        return;
    }
    let data;
    if (envelope) {
        const prefix = [0xE4, 0xA5, 0x00, 0xD5];
        const suffix = 0xDA;
        data = new Uint8Array([...prefix, message.length + 3, ...message, suffix]);
    } else {
        data = new Uint8Array(message);
    }
    await writer.write(data);
}

/**
 * Read one response packet from the gimbal.
 * @returns {Promise<Uint8Array|null>}
 */
async function readMsg() {
    if (!reader) return null;
    try {
        const { value, done } = await reader.read();
        return done ? null : (value || null);
    } catch (error) {
        console.error('Error reading from serial port:', error);
        return null;
    }
}

/**
 * Close the serial port and release all stream locks.
 */
async function closeSerialPort() {
    if (writer)     { writer.releaseLock();  writer     = null; }
    if (reader)     { reader.releaseLock();  reader     = null; }
    if (serialPort) { await serialPort.close(); serialPort = null; }
    console.log('Serial port closed');
}

/**
 * Close and reopen the same port without prompting the user again.
 * @returns {Promise<boolean>}
 */
async function reconnectSerialPort() {
    if (!serialPort) return false;
    try {
        if (writer) { writer.releaseLock(); writer = null; }
        if (reader) { reader.releaseLock(); reader = null; }
        const port = serialPort;
        await port.close();
        await port.open({ baudRate: 115200 });
        serialPort = port;
        writer = serialPort.writable.getWriter();
        reader = serialPort.readable.getReader();
        console.log('Serial port reconnected');
        return true;
    } catch (error) {
        console.error('Error reconnecting:', error);
        serialPort = null;
        return false;
    }
}

/**
 * Flush stale bytes — not required with the binary protocol; kept as a no-op
 * so existing call sites in movementControl.js do not throw.
 */
async function flushSerialReader() {
    // No-op — buffer flushing is not needed with the binary packet protocol
}

// ==================== Live Data Stubs ====================
// Live telemetry polling for the Velox binary protocol is not yet implemented.
// These stubs prevent errors in app.js, which still calls showLiveData().

async function showLiveData(state) {
    console.log(`showLiveData(${state}) — live telemetry not yet implemented for Velox binary protocol`);
}

async function updateLiveData() {
    // TODO: implement live telemetry for Velox binary protocol
}

// ==================== Velox Protocol Helpers ====================

/**
 * Encode a JavaScript number as four little-endian bytes (IEEE 754 float32).
 * @param {number} number
 * @returns {number[]} 4-byte array
 */
const get4Bytes = (number) => Array.from(new Uint8Array(new Float32Array([number]).buffer));

/**
 * Build a position-move command for one axis.
 * @param {number} ang  - Target angle (degrees or encoder units per firmware).
 * @param {number} ax   - Axis selector: 1 = Traverse, 0 = Elevation.
 * @returns {number[]}
 */
function moveCmd(ang, ax) {
    return [8, 5, 2, ...get4Bytes(ang), ax];
}

/**
 * Build a velocity command for one axis.
 * @param {number} vel  - Velocity value.
 * @param {number} ax   - Axis selector: 1 = Traverse, 0 = Elevation.
 * @returns {number[]}
 */
function velCmd(vel, ax) {
    return [8, 5, 3, ...get4Bytes(vel), ax];
}

/**
 * Build a Set-V0 command (high-level mode / action).
 * Common values: 6 = homing, 8 = play tune, 10 = motor on, 11 = motor off,
 *                12 = drift mode, 14 = pano mode, 15 = stab mode.
 * @param {number} cmd
 * @returns {number[]}
 */
function setV0(cmd) {
    return [9, 6, 6, 232, 3, ...get4Bytes(cmd)];
}

// ==================== Exports ====================

window.requestSerialPort   = requestSerialPort;
window.sendMsg             = sendMsg;
window.readMsg             = readMsg;
window.closeSerialPort     = closeSerialPort;
window.reconnectSerialPort = reconnectSerialPort;
window.flushSerialReader   = flushSerialReader;
window.showLiveData        = showLiveData;
window.updateLiveData      = updateLiveData;
window.get4Bytes           = get4Bytes;
window.moveCmd             = moveCmd;
window.velCmd              = velCmd;
window.setV0               = setV0;
