// ============================================================
// Utils.gs — Utility & Helper Functions
// ============================================================

// ── Student ID Normalization ─────────────────────────────────

function normalizeStudentId(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\s+/g, '').trim();
}

// ── Unique ID Generation ──────────────────────────────────────

function generateId(prefix) {
  var ts   = new Date().getTime().toString(36).toUpperCase();
  var rand = Math.floor(Math.random() * 1e9).toString(36).toUpperCase();
  var id   = ts + rand;
  return prefix ? prefix + '_' + id : id;
}

function generateSecureToken() {
  var uuid1 = Utilities.getUuid().replace(/-/g, '');
  var uuid2 = Utilities.getUuid().replace(/-/g, '');
  var uuid3 = Utilities.getUuid().replace(/-/g, '');
  return (uuid1 + uuid2 + uuid3).toUpperCase();
}

// ── Timestamps ──────────────────────────────────────────────

function getCurrentTimestamp() {
  var tz;
  try { tz = getSetting('TIMEZONE', 'Asia/Bangkok'); }
  catch (e) { tz = 'Asia/Bangkok'; }
  return Utilities.formatDate(new Date(), tz, "yyyy-MM-dd'T'HH:mm:ss");
}

function formatDate(date, format) {
  var tz  = getSetting('TIMEZONE', 'Asia/Bangkok');
  var fmt = format || 'yyyy-MM-dd HH:mm:ss';
  return Utilities.formatDate(date, tz, fmt);
}

function dateAddMinutes(minutes) {
  return new Date(new Date().getTime() + minutes * 60 * 1000);
}

function dateAddDays(days) {
  return new Date(new Date().getTime() + days * 24 * 60 * 60 * 1000);
}

// ── String Utilities ────────────────────────────────────────

function trimString(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function safeNumber(value) {
  if (value === '' || value === null || value === undefined) return NaN;
  return Number(value);
}

function isValidNumber(value) {
  var n = safeNumber(value);
  return !isNaN(n) && isFinite(n);
}

// ── Numeric sort helper ─────────────────────────────────────

function sortNumeric(arr, key) {
  return arr.slice().sort(function(a, b) { return Number(a[key]) - Number(b[key]); });
}

// ── Standard Responses ──────────────────────────────────────

function successResponse(message, data) {
  return { success: true, message: message || 'OK', data: data !== undefined ? data : null };
}

function errorResponse(message, errorCode, details) {
  return {
    success: false,
    message: message || 'An error occurred.',
    errorCode: errorCode || 'UNKNOWN_ERROR',
    details: details !== undefined ? details : null,
  };
}

function jsonOutput(responseObj) {
  return ContentService
    .createTextOutput(JSON.stringify(responseObj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ── Error Codes ─────────────────────────────────────────────

var ERROR_CODES = {
  INVALID_STUDENT_ID:       'INVALID_STUDENT_ID',
  STUDENT_NOT_FOUND:        'STUDENT_NOT_FOUND',
  DUPLICATE_STUDENT_ID:     'DUPLICATE_STUDENT_ID',
  INVALID_SECTION:          'INVALID_SECTION',
  INVALID_CLASS_NUMBER:     'INVALID_CLASS_NUMBER',
  INVALID_GRADE_LEVEL:      'INVALID_GRADE_LEVEL',
  TERM_NOT_FOUND:           'TERM_NOT_FOUND',
  ACTIVITY_NOT_FOUND:       'ACTIVITY_NOT_FOUND',
  ACTIVITY_INACTIVE:        'ACTIVITY_INACTIVE',
  INVALID_SCORE:            'INVALID_SCORE',
  SCORE_EXCEEDS_MAX:        'SCORE_EXCEEDS_MAX',
  SCORE_NEGATIVE:           'SCORE_NEGATIVE',
  INVALID_QR_TOKEN:         'INVALID_QR_TOKEN',
  QR_TOKEN_EXPIRED:         'QR_TOKEN_EXPIRED',
  QR_TOKEN_INACTIVE:        'QR_TOKEN_INACTIVE',
  ADMIN_AUTH_REQUIRED:      'ADMIN_AUTH_REQUIRED',
  INVALID_ADMIN_PASSCODE:   'INVALID_ADMIN_PASSCODE',
  SESSION_EXPIRED:          'SESSION_EXPIRED',
  IMPORT_VALIDATION_FAILED: 'IMPORT_VALIDATION_FAILED',
  TEMPLATE_VERSION_MISMATCH:'TEMPLATE_VERSION_MISMATCH',
  MISSING_REQUIRED_FIELD:   'MISSING_REQUIRED_FIELD',
  WEIGHT_SUM_ERROR:         'WEIGHT_SUM_ERROR',
  SHEET_NOT_FOUND:          'SHEET_NOT_FOUND',
  LOCK_TIMEOUT:             'LOCK_TIMEOUT',
  UNKNOWN_ERROR:            'UNKNOWN_ERROR',
};
