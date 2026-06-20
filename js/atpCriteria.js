/**
 * ATP Test Pass/Fail Criteria
 *
 * Central definition of all acceptance limits for every ATP test.
 * Add new test entries here as each test is implemented.
 *
 * Units are noted in comments next to each value.
 */
const ATP_CRITERIA = {

  commandPosition: {
    frictionLimit: 5,       // [A]  max mean current deviation (forward and backward, both axes)
  },

  accuracy: {},
  drift: {},
  dynamic: {},
  gyroTemp: {},
  vibrationAzimuth: {
    rmsLimit: 200,   // [µRad]  max RMS of integrated gyro — update to match ATP spec
    stdLimit: 80,   // [µRad]  max STD of integrated gyro — update to match ATP spec
  },
  vibrationElevation: {
    rmsLimit: 200,   // [µRad]  max RMS of integrated gyro — update to match ATP spec
    stdLimit: 80,   // [µRad]  max STD of integrated gyro — update to match ATP spec
  },

};

window.ATP_CRITERIA = ATP_CRITERIA;
