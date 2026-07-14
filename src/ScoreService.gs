// ============================================================
// ScoreService.gs — Score Entry, Retrieval & Bulk Operations
// Phase 4: Student Scores
// ============================================================

// ─────────────────────────────────────────────────────────────
// Score Queries
// ─────────────────────────────────────────────────────────────

/**
 * Returns the current score record for a student + activity, or null.
 * @param {string} studentId
 * @param {string} activityId
 * @returns {Object|null}
 */
function getStudentScore(studentId, activityId) {
  var normalized = normalizeStudentId(studentId);
  var rows = getAllRows(CONFIG.SHEETS.SCORES);
  for (var i = 0; i < rows.length; i++) {
    if (normalizeStudentId(rows[i].STUDENT_ID) === normalized
        && String(rows[i].ACTIVITY_ID) === String(activityId)) {
      return rows[i];
    }
  }
  return null;
}

/**
 * Returns all score records, optionally filtered.
 * @param {Object} [filters] — { studentId, activityId, gradeLevel, sectionNumber }
 * @returns {Object[]}
 */
function getAllScores(filters) {
  filters = filters || {};
  var scores = getAllRows(CONFIG.SHEETS.SCORES);

  if (filters.studentId) {
    var n = normalizeStudentId(filters.studentId);
    scores = scores.filter(function(s) { return normalizeStudentId(s.STUDENT_ID) === n; });
  }
  if (filters.activityId) {
    scores = scores.filter(function(s) { return String(s.ACTIVITY_ID) === String(filters.activityId); });
  }
  // Grade/section filters require student lookups
  if (filters.gradeLevel || filters.sectionNumber) {
    var students = buildStudentsMap('ACTIVE');
    scores = scores.filter(function(s) {
      var stu = students[normalizeStudentId(s.STUDENT_ID)];
      if (!stu) return false;
      if (filters.gradeLevel && String(stu.GRADE_LEVEL).toUpperCase() !== String(filters.gradeLevel).toUpperCase()) return false;
      if (filters.sectionNumber && Number(stu.SECTION_NUMBER) !== Number(filters.sectionNumber)) return false;
      return true;
    });
  }
  return scores;
}

/**
 * Builds a map: "STUDENT_ID|ACTIVITY_ID" → scoreObject for fast lookup.
 * @param {Object[]} [rows] — pre-loaded score rows (optional)
 * @returns {Object}
 */
function buildScoresByStudentAndActivity(rows) {
  rows = rows || getAllRows(CONFIG.SHEETS.SCORES);
  var map = {};
  rows.forEach(function(s) {
    var key = normalizeStudentId(s.STUDENT_ID) + '|' + String(s.ACTIVITY_ID);
    map[key] = s;
  });
  return map;
}

/**
 * Builds a map: studentId → Array of scoreObjects.
 * @param {Object[]} [rows]
 * @returns {Object}
 */
function buildScoresByStudentId(rows) {
  rows = rows || getAllRows(CONFIG.SHEETS.SCORES);
  var map = {};
  rows.forEach(function(s) {
    var sid = normalizeStudentId(s.STUDENT_ID);
    if (!map[sid]) map[sid] = [];
    map[sid].push(s);
  });
  return map;
}

// ─────────────────────────────────────────────────────────────
// Core Score Write Operations
// ─────────────────────────────────────────────────────────────

/**
 * Saves (inserts or updates) a score for a student + activity.
 * This is the central scoring function used by all record sources.
 *
 * @param {string} studentId
 * @param {string} activityId
 * @param {number|string} rawScore   — numeric score; '' or null = remove (set to missing)
 * @param {Object} context           — { source, adminId, recordedBy }
 * @returns {{ success, message, data }}
 */
function saveStudentScore(studentId, activityId, rawScore, context) {
  context = context || {};
  var source     = context.source     || CONFIG.RECORD_SOURCES.WEB_APP;
  var adminId    = context.adminId    || 'ADMIN';
  var recordedBy = context.recordedBy || adminId;

  // Validate inputs
  var normalizedId = normalizeStudentId(studentId);
  if (!normalizedId) return errorResponse('Student ID is required.', ERROR_CODES.INVALID_STUDENT_ID);

  var student = getStudentById(normalizedId);
  if (!student) return errorResponse('Student not found: ' + normalizedId, ERROR_CODES.STUDENT_NOT_FOUND);
  if (String(student.STATUS).toUpperCase() !== 'ACTIVE') {
    return errorResponse('Student is not active: ' + normalizedId, ERROR_CODES.STUDENT_NOT_FOUND);
  }

  if (!activityId) return errorResponse('Activity ID is required.', ERROR_CODES.ACTIVITY_NOT_FOUND);
  var activity = getActivityById(activityId);
  if (!activity) return errorResponse('Activity not found: ' + activityId, ERROR_CODES.ACTIVITY_NOT_FOUND);
  if (String(activity.IS_ACTIVE).toUpperCase() !== 'TRUE' && activity.IS_ACTIVE !== true) {
    return errorResponse('Activity is inactive: ' + activity.ACTIVITY_NAME, ERROR_CODES.ACTIVITY_INACTIVE);
  }

  // Validate score
  var scoreResult = validateScore(rawScore, activity.MAX_SCORE);
  if (!scoreResult.valid) return errorResponse(scoreResult.error, scoreResult.errorCode);

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);

    var ts = getCurrentTimestamp();
    var existingIndex = findScoreRowIndex(normalizedId, activityId);

    if (existingIndex === -1) {
      // INSERT new score
      var scoreId = generateId('SCR');
      appendRow(CONFIG.SHEETS.SCORES, [
        scoreId, normalizedId, activityId,
        scoreResult.isMissing ? '' : scoreResult.value,
        recordedBy, source, ts, ts
      ]);

      writeAuditLog({
        adminId:    adminId,
        action:     'SCORE_CREATED',
        studentId:  normalizedId,
        activityId: activityId,
        oldValue:   'MISSING',
        newValue:   scoreResult.isMissing ? 'MISSING' : String(scoreResult.value),
        source:     source,
        details:    'Score recorded for activity: ' + activity.ACTIVITY_NAME
                    + ' (' + (scoreResult.isMissing ? 'MISSING' : scoreResult.value + '/' + activity.MAX_SCORE) + ')',
      });

      return successResponse('Score recorded.', { scoreId: scoreId, action: 'inserted' });

    } else {
      // UPDATE existing score
      var sheet = requireSheet(CONFIG.SHEETS.SCORES);
      var numCols = CONFIG.HEADERS.SCORES.length;
      var existing = sheet.getRange(existingIndex, 1, 1, numCols).getValues()[0];
      var oldScore = existing[3];

      existing[3] = scoreResult.isMissing ? '' : scoreResult.value;
      existing[4] = recordedBy;
      existing[5] = source;
      existing[7] = ts;

      sheet.getRange(existingIndex, 1, 1, numCols).setValues([existing]);

      writeAuditLog({
        adminId:    adminId,
        action:     'SCORE_UPDATED',
        studentId:  normalizedId,
        activityId: activityId,
        oldValue:   (oldScore === '' || oldScore === null) ? 'MISSING' : String(oldScore),
        newValue:   scoreResult.isMissing ? 'MISSING' : String(scoreResult.value),
        source:     source,
        details:    'Score updated for activity: ' + activity.ACTIVITY_NAME
                    + ' (' + (scoreResult.isMissing ? 'MISSING' : scoreResult.value + '/' + activity.MAX_SCORE) + ')',
      });

      return successResponse('Score updated.', { action: 'updated' });
    }

  } finally {
    lock.releaseLock();
  }
}

/**
 * Finds the 1-based row index of a score record (header=row1).
 * Returns -1 if not found.
 */
function findScoreRowIndex(studentId, activityId) {
  var normalized = normalizeStudentId(studentId);
  var sheet = requireSheet(CONFIG.SHEETS.SCORES);
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;

  var numCols = CONFIG.HEADERS.SCORES.length;
  var data = sheet.getRange(2, 1, lastRow - 1, numCols).getValues();

  // STUDENT_ID=col0, ACTIVITY_ID=col2
  for (var i = 0; i < data.length; i++) {
    if (normalizeStudentId(data[i][0]) === normalized && String(data[i][2]) === String(activityId)) {
      return i + 2; // 1-based row index
    }
  }
  return -1;
}

// ─────────────────────────────────────────────────────────────
// Bulk Score Import
// ─────────────────────────────────────────────────────────────

/**
 * Previews a bulk score upload from a Google Sheets file.
 * @param {string} fileId
 * @returns {{ success, data: { preview, summary, errors } }}
 */
function bulkScoreImportPreview(fileId) {
  var ss;
  try {
    ss = SpreadsheetApp.openById(fileId);
  } catch (e) {
    return errorResponse('Cannot open file. Ensure you have access. ' + e.message, 'FILE_NOT_FOUND');
  }

  // --- Read metadata from the METADATA sheet ---
  var metaSheet = ss.getSheetByName('METADATA');
  if (!metaSheet) {
    return errorResponse('METADATA sheet not found. Use the "Generate Score Sheet" feature to create a valid upload template.', ERROR_CODES.TEMPLATE_VERSION_MISMATCH);
  }

  var metaData = metaSheet.getDataRange().getValues();
  var metaMap = {};
  metaData.forEach(function(row) { metaMap[String(row[0]).trim()] = String(row[1]).trim(); });

  if (metaMap.TEMPLATE_TYPE !== 'ACTIVITY_SCORE_UPLOAD') {
    return errorResponse('Invalid template type. Expected ACTIVITY_SCORE_UPLOAD.', ERROR_CODES.TEMPLATE_VERSION_MISMATCH);
  }

  var expectedVersion = getSetting('SCORE_TEMPLATE_VERSION', '1.0');
  if (metaMap.TEMPLATE_VERSION !== expectedVersion) {
    return errorResponse(
      'Template version mismatch. Expected ' + expectedVersion + ' but got ' + metaMap.TEMPLATE_VERSION + '. Please regenerate the score sheet.',
      ERROR_CODES.TEMPLATE_VERSION_MISMATCH
    );
  }

  var activityId = metaMap.ACTIVITY_ID;
  if (!activityId) return errorResponse('ACTIVITY_ID missing from template metadata.', ERROR_CODES.ACTIVITY_NOT_FOUND);

  var activity = getActivityById(activityId);
  if (!activity) return errorResponse('Activity not found: ' + activityId, ERROR_CODES.ACTIVITY_NOT_FOUND);
  if (String(activity.IS_ACTIVE).toUpperCase() !== 'TRUE' && activity.IS_ACTIVE !== true) {
    return errorResponse('Activity ' + activity.ACTIVITY_NAME + ' is inactive.', ERROR_CODES.ACTIVITY_INACTIVE);
  }

  var maxScore = Number(activity.MAX_SCORE);

  // --- Read data rows ---
  var dataSheet = ss.getSheets()[0];
  var lastRow   = dataSheet.getLastRow();
  var lastCol   = dataSheet.getLastColumn();

  if (lastRow < 2) return errorResponse('No data rows found in the template.', 'EMPTY_FILE');

  var headers = dataSheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function(h) {
    return String(h).trim().toUpperCase();
  });

  var idxStudentId = headers.indexOf('STUDENT_ID');
  var idxRawScore  = headers.indexOf('RAW_SCORE');

  if (idxStudentId === -1 || idxRawScore === -1) {
    return errorResponse('Template is missing STUDENT_ID or RAW_SCORE columns.', ERROR_CODES.TEMPLATE_VERSION_MISMATCH);
  }

  var dataValues = dataSheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  var studentsMap = buildStudentsMap('ACTIVE');
  var scoresMap   = buildScoresByStudentAndActivity();

  var preview = [];
  var errors  = [];
  var summary = {
    activityName:   activity.ACTIVITY_NAME,
    maxScore:       maxScore,
    totalStudents:  0,
    scoresToInsert: 0,
    scoresToUpdate: 0,
    blankIgnored:   0,
    invalidScores:  0,
    unknownStudents: 0,
  };

  dataValues.forEach(function(row, idx) {
    var rowNum    = idx + 2;
    var rawId     = row[idxStudentId];
    var rawScore  = row[idxRawScore];
    var normalized = normalizeStudentId(rawId);

    if (!normalized) return; // skip blank rows

    summary.totalStudents++;

    // Unknown student
    if (!studentsMap[normalized]) {
      summary.unknownStudents++;
      errors.push({ rowNum: rowNum, studentId: normalized, error: 'Student does not exist in the system.' });
      preview.push({ rowNum: rowNum, studentId: normalized, rawScore: rawScore, status: 'UNKNOWN', error: 'Student does not exist.' });
      return;
    }

    // Blank score → ignore
    if (rawScore === '' || rawScore === null || rawScore === undefined) {
      summary.blankIgnored++;
      preview.push({ rowNum: rowNum, studentId: normalized, rawScore: null, status: 'BLANK', error: '' });
      return;
    }

    // Validate score
    var scoreResult = validateScore(rawScore, maxScore);
    if (!scoreResult.valid) {
      summary.invalidScores++;
      errors.push({ rowNum: rowNum, studentId: normalized, error: scoreResult.error });
      preview.push({ rowNum: rowNum, studentId: normalized, rawScore: rawScore, status: 'INVALID', error: scoreResult.error });
      return;
    }

    var existingKey = normalized + '|' + activityId;
    var isUpdate    = !!scoresMap[existingKey];
    var action      = isUpdate ? 'UPDATE' : 'INSERT';

    if (isUpdate) summary.scoresToUpdate++;
    else          summary.scoresToInsert++;

    preview.push({
      rowNum: rowNum, studentId: normalized, rawScore: scoreResult.value,
      status: action, error: '', currentScore: isUpdate ? scoresMap[existingKey].RAW_SCORE : null,
    });
  });

  return successResponse('Bulk score preview ready.', {
    activityId: activityId,
    preview:    preview,
    summary:    summary,
    errors:     errors,
  });
}

/**
 * Commits a previously previewed bulk score import.
 * @param {string} activityId
 * @param {Array} previewRows — rows with status INSERT or UPDATE
 * @param {string} [adminId]
 */
function confirmBulkScoreImport(activityId, previewRows, adminId) {
  var activity = getActivityById(activityId);
  if (!activity) return errorResponse('Activity not found.', ERROR_CODES.ACTIVITY_NOT_FOUND);

  var toProcess = previewRows.filter(function(r) { return r.status === 'INSERT' || r.status === 'UPDATE'; });

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);

    var inserted = 0;
    var updated  = 0;
    var ts = getCurrentTimestamp();

    // Load existing scores once
    var sheet    = requireSheet(CONFIG.SHEETS.SCORES);
    var numCols  = CONFIG.HEADERS.SCORES.length;
    var lastRow  = sheet.getLastRow();
    var existingData = lastRow >= 2 ? sheet.getRange(2, 1, lastRow - 1, numCols).getValues() : [];

    // Build index of existing score rows by "studentId|activityId"
    var rowIndexMap = {};
    existingData.forEach(function(row, idx) {
      var key = normalizeStudentId(row[0]) + '|' + String(row[2]);
      rowIndexMap[key] = idx + 2; // 1-based
    });

    var newRows = [];
    var updateOps = [];

    toProcess.forEach(function(r) {
      var normalized = normalizeStudentId(r.studentId);
      var key = normalized + '|' + activityId;

      if (rowIndexMap[key]) {
        // Update existing
        updateOps.push({ rowIndex: rowIndexMap[key], studentId: normalized, rawScore: r.rawScore });
      } else {
        // Insert new
        newRows.push([generateId('SCR'), normalized, activityId, r.rawScore, adminId || 'ADMIN', CONFIG.RECORD_SOURCES.BULK_UPLOAD, ts, ts]);
        inserted++;
      }
    });

    // Batch insert new scores
    if (newRows.length > 0) {
      batchAppendRows(CONFIG.SHEETS.SCORES, newRows);
    }

    // Update existing scores
    updateOps.forEach(function(op) {
      var existing = sheet.getRange(op.rowIndex, 1, 1, numCols).getValues()[0];
      existing[3] = op.rawScore;
      existing[4] = adminId || 'ADMIN';
      existing[5] = CONFIG.RECORD_SOURCES.BULK_UPLOAD;
      existing[7] = ts;
      sheet.getRange(op.rowIndex, 1, 1, numCols).setValues([existing]);
      updated++;
    });

    writeAuditLog({
      adminId:    adminId || 'ADMIN',
      action:     'SCORE_BULK_IMPORTED',
      activityId: activityId,
      source:     CONFIG.RECORD_SOURCES.BULK_UPLOAD,
      details:    'Bulk import for activity ' + activity.ACTIVITY_NAME + ': ' + inserted + ' inserted, ' + updated + ' updated.',
    });

    return successResponse(
      'Bulk score import complete. ' + inserted + ' inserted, ' + updated + ' updated.',
      { inserted: inserted, updated: updated }
    );

  } finally {
    lock.releaseLock();
  }
}

// ─────────────────────────────────────────────────────────────
// Client-callable wrappers
// ─────────────────────────────────────────────────────────────

function clientGetAllScores(filters) {
  var scores = getAllScores(filters || {});
  // Enrich scores with student name and activity name for display
  var studentsMap  = buildStudentsMap();
  var activitiesMap = buildActivitiesById();

  var enriched = scores.map(function(s) {
    var sid  = normalizeStudentId(s.STUDENT_ID);
    var stu  = studentsMap[sid] || {};
    var act  = activitiesMap[String(s.ACTIVITY_ID)] || {};
    return Object.assign({}, s, {
      THAI_NAME:     stu.THAI_NAME     || '',
      ENGLISH_NAME:  stu.ENGLISH_NAME  || '',
      GRADE_LEVEL:   stu.GRADE_LEVEL   || '',
      SECTION_NUMBER: stu.SECTION_NUMBER || '',
      CLASS_NUMBER:  stu.CLASS_NUMBER  || '',
      ACTIVITY_NAME: act.ACTIVITY_NAME || '',
      MAX_SCORE:     act.MAX_SCORE     || '',
    });
  });

  // Sort by grade level, section, class number
  enriched.sort(function(a, b) {
    var gl = String(a.GRADE_LEVEL).localeCompare(String(b.GRADE_LEVEL));
    if (gl !== 0) return gl;
    var sec = Number(a.SECTION_NUMBER) - Number(b.SECTION_NUMBER);
    if (sec !== 0) return sec;
    return Number(a.CLASS_NUMBER) - Number(b.CLASS_NUMBER);
  });

  return successResponse('Scores loaded.', enriched);
}

function clientGetScore(studentId, activityId) {
  var score = getStudentScore(studentId, activityId);
  return successResponse('Score loaded.', score);
}

function clientSaveScore(data) {
  return saveStudentScore(
    data.studentId,
    data.activityId,
    data.rawScore,
    { source: data.source || 'WEB_APP', adminId: 'ADMIN', recordedBy: 'ADMIN' }
  );
}

function clientBulkScorePreview(fileId) {
  return bulkScoreImportPreview(fileId);
}

function clientConfirmBulkScoreImport(activityId, previewRows) {
  return confirmBulkScoreImport(activityId, previewRows, 'ADMIN');
}
