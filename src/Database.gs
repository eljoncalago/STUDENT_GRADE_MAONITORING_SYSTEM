// ============================================================
// Database.gs — Core Database Helper Functions (OPTIMIZED)
// Handles all Google Sheets read/write operations using
// batch getValues() / setValues() for performance.
//
// PERFORMANCE OPTIMIZATIONS:
//   1. Spreadsheet object cached globally (_ssCache)
//   2. getAllRows() results cached per-request (_rowsCache)
//   3. Settings cached globally (_settingsCache)
//   4. findRowByColumn() uses cached data (no re-reads)
//   5. _seedSettings() batch-checks instead of per-setting lookups
//   6. studentIdExists() uses single-column findRowIndex()
//   7. All write operations invalidate the relevant cache
// ============================================================

// ── Global Caches ──────────────────────────────────────────────
// These persist for the lifetime of a single execution (one
// google.script.run call). Google Apps Script creates a fresh
// execution context for each call, so there is no risk of stale
// data across requests.
var _ssCache        = null;   // Spreadsheet object
var _rowsCache      = {};     // sheetName → array of row objects
var _settingsCache  = null;   // { SETTING_KEY: SETTING_VALUE }

/**
 * Returns the Spreadsheet used as this app's database.
 */
function getSpreadsheet() {
  // Return cached spreadsheet if available
  if (_ssCache) return _ssCache;

  var props = PropertiesService.getScriptProperties();
  var ssId  = props.getProperty('SPREADSHEET_ID');
  var ss    = null;

  if (ssId) {
    try {
      ss = SpreadsheetApp.openById(ssId);
    } catch (e) {
      ss = null;
    }
  }

  if (!ss) {
    ss = SpreadsheetApp.create('Student Grading System Database');
    props.setProperty('SPREADSHEET_ID', ss.getId());
    _bootstrapNewSpreadsheet(ss);
    Logger.log('Created new database spreadsheet: ' + ss.getUrl());
  }

  _ssCache = ss;
  return ss;
}

/**
 * Forces a brand-new database spreadsheet to be created.
 */
function resetDatabaseSpreadsheet() {
  PropertiesService.getScriptProperties().deleteProperty('SPREADSHEET_ID');
  _ssCache = null;
  _rowsCache = {};
  _settingsCache = null;
  var url = getDatabaseSpreadsheetUrl();
  Logger.log('New database created: ' + url);
  return url;
}

/**
 * Returns the URL of the current database spreadsheet.
 */
function getDatabaseSpreadsheetUrl() {
  var url = getSpreadsheet().getUrl();
  Logger.log(url);
  return url;
}

/**
 * One-time setup for a freshly created database spreadsheet.
 */
function _bootstrapNewSpreadsheet(ss) {
  Object.keys(CONFIG.SHEETS).forEach(function(key) {
    var sheetName = CONFIG.SHEETS[key];
    var headers   = CONFIG.HEADERS[key];
    if (!headers) return;
    var sheet = ss.insertSheet(sheetName);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  });

  var defaultSheet = ss.getSheetByName('Sheet1');
  if (defaultSheet && ss.getSheets().length > 1) {
    ss.deleteSheet(defaultSheet);
  }

  _seedSettings();
  _seedGradingTerms();
}

function getSheet(sheetName) {
  return getSpreadsheet().getSheetByName(sheetName) || null;
}

function requireSheet(sheetName) {
  var sheet = getSheet(sheetName);
  if (!sheet) throw new Error('Sheet not found: ' + sheetName);
  return sheet;
}

// ── Cache Management ───────────────────────────────────────────

/**
 * Clears the row cache for a specific sheet, or all sheets if
 * no argument is given. Call this after any write operation.
 */
function clearRowsCache(sheetName) {
  if (sheetName) {
    delete _rowsCache[sheetName];
  } else {
    _rowsCache = {};
  }
}

/**
 * Clears all caches (spreadsheet, rows, settings).
 */
function clearAllCaches() {
  _ssCache = null;
  _rowsCache = {};
  _settingsCache = null;
}

// ── Core Read Functions ────────────────────────────────────────

/**
 * Returns all data rows from a sheet as an array of objects.
 * Results are cached per-sheet for the duration of the request.
 */
function getAllRows(sheetName) {
  // Return cached result if available
  if (_rowsCache[sheetName]) return _rowsCache[sheetName];

  var sheet   = requireSheet(sheetName);
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    _rowsCache[sheetName] = [];
    return _rowsCache[sheetName];
  }
  var lastCol = sheet.getLastColumn();
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var values  = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  var result  = rowsToObjects(headers, values);

  _rowsCache[sheetName] = result;
  return result;
}

function getSheetData(sheetName) {
  var sheet   = requireSheet(sheetName);
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  var lastCol = sheet.getLastColumn();
  return sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
}

function getHeaders(sheetName) {
  var sheet = requireSheet(sheetName);
  if (sheet.getLastColumn() === 0) return [];
  return sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
}

function rowsToObjects(headers, rows) {
  return rows.map(function(row) {
    var obj = {};
    headers.forEach(function(header, i) {
      obj[header] = row[i] !== undefined ? row[i] : '';
    });
    return obj;
  });
}

// ── Write Functions (with cache invalidation) ──────────────────

function appendRow(sheetName, rowArray) {
  var sheet = requireSheet(sheetName);
  sheet.appendRow(rowArray);
  clearRowsCache(sheetName);
}

function batchAppendRows(sheetName, rowsArray) {
  if (!rowsArray || rowsArray.length === 0) return;
  var sheet    = requireSheet(sheetName);
  var startRow = sheet.getLastRow() + 1;
  var numCols  = rowsArray[0].length;
  sheet.getRange(startRow, 1, rowsArray.length, numCols).setValues(rowsArray);
  clearRowsCache(sheetName);
}

function updateRowByIndex(sheetName, rowIndex, rowArray) {
  var sheet   = requireSheet(sheetName);
  var numCols = rowArray.length;
  sheet.getRange(rowIndex, 1, 1, numCols).setValues([rowArray]);
  clearRowsCache(sheetName);
}

// ── Lookup Functions (optimized) ───────────────────────────────

/**
 * Finds the first row object where column === value.
 * Uses the cached getAllRows() result — no additional sheet reads.
 */
function findRowByColumn(sheetName, columnName, value) {
  var rows = getAllRows(sheetName);  // cached — instant after first call
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][columnName]) === String(value)) return rows[i];
  }
  return null;
}

/**
 * Finds the 1-based row index (header = row 1) where column === value.
 * Reads only the target column for efficiency.
 * Returns -1 if not found.
 */
function findRowIndex(sheetName, columnName, value) {
  var sheet   = requireSheet(sheetName);
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;
  var lastCol = sheet.getLastColumn();
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var colIdx  = headers.indexOf(columnName);
  if (colIdx === -1) return -1;
  var data = sheet.getRange(2, colIdx + 1, lastRow - 1, 1).getValues();
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][0]) === String(value)) return i + 2;
  }
  return -1;
}

/**
 * Returns true if a given normalized student ID already exists.
 * Uses findRowIndex() for a single-column read instead of loading
 * all student rows.
 */
function studentIdExists(normalizedStudentId) {
  return findRowIndex(CONFIG.SHEETS.STUDENTS, 'STUDENT_ID', normalizedStudentId) !== -1;
}

// ============================================================
// System Initialization
// ============================================================

function initializeSystem() {
  var ss = getSpreadsheet();

  Object.keys(CONFIG.SHEETS).forEach(function(key) {
    var sheetName = CONFIG.SHEETS[key];
    var headers   = CONFIG.HEADERS[key];
    if (!headers) return;

    var sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
    }

    if (sheet.getLastColumn() === 0 || sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    } else {
      var existing = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
      if (existing[0] === '') {
        sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      }
    }
  });

  _seedSettings();
  _seedGradingTerms();

  return successResponse('System initialized successfully.');
}

/**
 * Seeds default settings — batch-checks all existing settings
 * in a single read instead of calling findRowByColumn() per setting.
 */
function _seedSettings() {
  var existing    = getAllSettings();  // single read, cached
  var toAdd       = [];

  CONFIG.DEFAULT_SETTINGS.forEach(function(setting) {
    if (!existing[setting[0]]) {
      toAdd.push(setting);
    }
  });

  if (toAdd.length > 0) {
    batchAppendRows(CONFIG.SHEETS.SETTINGS, toAdd);
  }
}

function _seedGradingTerms() {
  var existing = getAllRows(CONFIG.SHEETS.GRADING_TERMS);
  if (existing.length > 0) return;
  var ts = getCurrentTimestamp();
  var rows = CONFIG.DEFAULT_TERMS.map(function(term) {
    return [term[0], term[1], term[2], term[3], term[4], term[5], ts, ts];
  });
  batchAppendRows(CONFIG.SHEETS.GRADING_TERMS, rows);
}

// ============================================================
// Settings Helpers (cached)
// ============================================================

/**
 * Returns a single setting value.
 * Uses the global settings cache — no sheet read after the first call.
 */
function getSetting(key, defaultValue) {
  if (!_settingsCache) {
    _settingsCache = getAllSettings();
  }
  if (_settingsCache[key] !== undefined && _settingsCache[key] !== '') {
    return String(_settingsCache[key]);
  }
  return (defaultValue !== undefined ? defaultValue : '');
}

function setSetting(key, value, description) {
  var rowIndex = findRowIndex(CONFIG.SHEETS.SETTINGS, 'SETTING_KEY', key);
  if (rowIndex !== -1) {
    var sheet   = requireSheet(CONFIG.SHEETS.SETTINGS);
    var numCols = CONFIG.HEADERS.SETTINGS.length;
    var existing = sheet.getRange(rowIndex, 1, 1, numCols).getValues()[0];
    existing[1] = value;
    if (description !== undefined) existing[2] = description;
    sheet.getRange(rowIndex, 1, 1, numCols).setValues([existing]);
  } else {
    appendRow(CONFIG.SHEETS.SETTINGS, [key, value, description || '']);
  }
  // Invalidate caches
  _settingsCache = null;
  clearRowsCache(CONFIG.SHEETS.SETTINGS);
}

/**
 * Returns all settings as a key→value object.
 * Uses the cached getAllRows() result.
 */
function getAllSettings() {
  var rows     = getAllRows(CONFIG.SHEETS.SETTINGS);
  var settings = {};
  rows.forEach(function(row) {
    settings[row['SETTING_KEY']] = row['SETTING_VALUE'];
  });
  return settings;
}