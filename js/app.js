// Constants and math functions will be available globally after their respective scripts are loaded

// ==================== Theme Toggle ====================

function updateIcon(theme) {
  const icon = document.getElementById('theme-icon');
  if (!icon) return;
  icon.className = theme === 'light' ? 'fa fa-sun-o' : 'fa fa-moon-o';
}

function updateVeloxImage(theme) {
  const img = document.getElementById('veloxImage');
  if (!img) return;
  img.src = theme === 'dark' ? 'images/velox-night.png' : 'images/velox-day.png';
}

function updateNanomotionLogo(theme) {
  const img = document.getElementById('nanomotionLogo');
  if (!img) return;
  img.src = theme === 'dark' ? 'images/nanomotion-logo-night.png' : 'images/nanomotion-logo.png';
}

function toggleTheme() {
  const html = document.documentElement;
  const isDark = html.getAttribute('data-theme') === 'dark';
  if (isDark) {
    html.removeAttribute('data-theme');
    localStorage.setItem('gimbal-theme', 'light');
    updateIcon('light');
    updateVeloxImage('light');
    updateNanomotionLogo('light');
  } else {
    html.setAttribute('data-theme', 'dark');
    localStorage.setItem('gimbal-theme', 'dark');
    updateIcon('dark');
    updateVeloxImage('dark');
    updateNanomotionLogo('dark');
  }
}

document.addEventListener('DOMContentLoaded', function () {
  const savedTheme = localStorage.getItem('gimbal-theme') || 'dark';
  updateIcon(savedTheme);
  updateVeloxImage(savedTheme);
  updateNanomotionLogo(savedTheme);
});

window.toggleTheme = toggleTheme;

// Serial port variables are now managed by serial.js module

let intervalShowLiveData = null;
let intervalMove;

let angle = 0;
const angleMedian = createStreamingMedian5();

// Add at the top with other global variables
// let angleData = [];
// let currentData = [];
// let timeData = [];
let startTime;
let shouldRecordData = false;
let prevAngle = null;
let firstValidRead = false;
let angleChangeFailCount = 0;


let joystickTr = 0;
let joystickEl = 0;
let changeDir = false;

// Replace angleData, currentData, timeData arrays with rows object
let rows = {
  time: [],
  Tr_angle: [],
  Tr_velocity: [],
  Tr_current: [],
  El_angle: [],
  El_velocity: [],
  El_current: [],
  Tr_cmd_angle: [],
  El_cmd_angle: [],
  Tr_pos_err: [],
  El_pos_err: [],
  status: [],
};


// ==================== UI-Specific Serial Functions ====================

/**
 * Emergency stop - send stop commands when stop sign is clicked
 */
async function stopSignClick() {
  if (!serialPort) return;
  for (let i = 0; i < 5; i++) {
    sendMsg(setV0(11)); // Motor off (binary protocol)
    if (i < 4) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }
  turnOffMotor();
}

/**
 * Update the connection stop sign overlay (shown when connected)
 */
function updateConnectionIndicator() {
  const stopSign = document.getElementById('emergency-stop');
  const toggle = document.getElementById('connection-toggle');
  if (stopSign && toggle) {
    stopSign.classList.toggle('connected', toggle.checked);
  }
}

/**
 * Toggle serial port connection (UI-specific)
 * @param {HTMLElement} button - The toggle button element
 */
async function connectToggle(button) {
  if (button.checked) {
    const isConnected = await requestSerialPort();
    if (!isConnected) {
      //document.getElementById('connection-toggle').checked = false;
      button.checked = false; // Uncheck the toggle button if connection fails
      updateConnectionIndicator();
      return
    }
    // await readMsg('eo=0;');
    // const moState = await readMsg('mo');
    // if (moState.includes('1')) {
    //   document.getElementById('motor-toggle').checked = true;
    // }

    showLiveData(true);
  } else {
    await showLiveData(false);
    await sendMsg(setV0(11)); // Motor off before closing
    closeSerialPort();
  }
  updateConnectionIndicator();
}

/**
 * Toggle motor on/off (UI-specific)
 * @param {HTMLElement} button - The motor toggle button element
 */
async function motorToggle(button) {
  if (!serialPort) {
    button.checked = false;
    Swal.fire({
      title: 'No Connection',
      text: 'Please connect to the device first',
      icon: 'error'
    });
    return;
  }

  if (button.checked) {
    const result = await Swal.fire({
      title: 'Caution!',
      text: 'Gimbal may move unexpectedly. Stay clear of moving parts. Do not place fingers or objects inside the mechanism.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Turn On',
      cancelButtonText: 'Cancel',
      confirmButtonColor: '#d33'
    });
    if (!result.isConfirmed) {
      button.checked = false;
      return;
    }
    sendMsg(setV0(10)); // Motor on (binary protocol)
  } else {
    sendMsg(setV0(11)); // Motor off (binary protocol)
    // Stop any ongoing movement interval
    if (intervalMove) {
      clearInterval(intervalMove);
      intervalMove = null;
    }
  }
}

/**
 * Turn off the motor using the motor toggle
 */
function turnOffMotor() {
  const motorToggleElement = document.getElementById('motor-toggle');
  if (motorToggleElement) {
    if (motorToggleElement.checked) {
      motorToggleElement.checked = false;
      motorToggle(motorToggleElement);
    }
  } else {
    console.error('Motor toggle element not found');
  }
}


async function ensureMotorOn() {
  const motorToggleButton = document.getElementById('motor-toggle');
  if (!motorToggleButton.checked) {
    motorToggleButton.checked = true;
    motorToggle(motorToggleButton);
    await new Promise(resolve => setTimeout(resolve, 50)); // Add 50 msec delay
  }
}


/////////// Read and process files ///////////
const fileSelector = document.getElementById('file-selector');
fileSelector.addEventListener('change', (event) => {
  const fileList = event.target.files;
  for (const file of fileList) {
    readFile(file);
    // alert('So far it is just a demo.\nChoose tests on the left to see what is what.\n\nAmihay Blau');
  }
});

function handleDrop(event) {
  event.preventDefault();
  document.getElementById('drop-zone').classList.remove('pale');
  var file = event.dataTransfer.files[0];
  readFile(file);
  //document.getElementById('drop_zone').style.display = 'none';
}

function handleDragOver(event) {
  event.preventDefault();
  //event.target.style.backgroundColor = "#59F2F7";
  document.getElementById('drop-zone').classList.add('pale');
}

function handleDragLeave(event) {
  event.preventDefault();
  //event.target.style.backgroundColor = "#59F2F7";
  document.getElementById('drop-zone').classList.remove('pale');
}

/////////// End of Read and process files ///////////



// Set pressed button color to active
let previousLink = null;

document.querySelectorAll('.button').forEach(link => {
  link.addEventListener('click', function (event) {
    event.preventDefault(); // Prevent the default link behavior

    // Reset the previous link's color
    if (previousLink) {
      previousLink.classList.remove('active');
    }

    // Set the current link's color
    this.classList.add('active');

    // Update the previous link
    previousLink = this;
  });
});
// End of Set pressed button color to active




function AnalyzeRecord(){
  // Trigger file selector when Analyze Record is clicked
  const fileSelector = document.getElementById('file-selector');
  fileSelector.click();

  // Add one-time event listener for file selection
  fileSelector.addEventListener('change', function handleFileSelect(event) {
    const file = event.target.files[0];
    if (file) {
      readFile(file);
    }
    // Remove the event listener after it's used
    fileSelector.removeEventListener('change', handleFileSelect);
    // Reset the file input
    fileSelector.value = '';
  }, { once: true });
}

function recordData() {
  // Toggle recording state
  shouldRecordData = !shouldRecordData;
  
  if (shouldRecordData) {
    // Turn ON recording
    console.log('Recording started');
    
    // Reset the rows array
    rows = {
      time: [],
      Tr_angle: [],
      Tr_velocity: [],
      Tr_current: [],
      El_angle: [],
      El_velocity: [],
      El_current: [],
      Tr_cmd_angle: [],
      El_cmd_angle: [],
      Tr_pos_err: [],
      El_pos_err: [],
      status: [],
    };
    
    // Set start time to now
    startTime = Date.now();
    
    // Change record data circle to red
    const recordButton = document.getElementById('recordButton');
    if (recordButton) {
      recordButton.style.color = '#dc3545'; // Bootstrap red
    }
    
  } else {
    // Turn OFF recording
    console.log('Recording stopped');
    
    // Change record data circle back to default color
    const recordButton = document.getElementById('recordButton');
    if (recordButton) {
      recordButton.style.color = ''; // Reset to default
    }
    
    applySignalProcessingToRows();
  }
}


