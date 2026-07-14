// ============================================================
// StudentService.gs — Student CRUD, Search, QR Token Management
// Phase 2: Student Management
// ============================================================

// ─────────────────────────────────────────────────────────────
// Core Student Operations
// ─────────────────────────────────────────────────────────────

/**
 * Creates a new student record.
 * Validates data, checks for duplicates, writes to STUDENTS sheet,
 * generates a QR token, and creates an audit log.
 *
 * @param {Object} data — { studentId, thaiName, englishName, gradeLevel, sectionNumber, classNumber }
 * @param {string} [adminId]
 * @returns {{ success: boolean, message: string, data?: Object }}
 */
function createStudent(data, adminId) {
  var validation = validateStudentData(data);
  if (!validation.valid) {
    return errorResponse(validation.errors.join(' '), ERROR_CODES.MISSING_REQUIRED_FIELD);
  }

  var n = validation.normalized;

  // Duplicate check
  if (studentIdExists(n.studentId)) {
    return errorResponse(
      'Student ID ' + n.studentId + ' already exists.',
      ERROR_CODES.DUPLICATE_STUDENT_ID
    );
  }

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);

    // Re-check inside lock
    if (studentIdExists(n.studentId)) {
      return errorResponse(
        'Student ID ' + n.studentId + ' already exists.',
        ERROR_CODES.DUPLICATE_STUDENT_ID
      );
    }

    var ts  = getCurrentTimestamp();
    var row = [
      n.studentId,
      n.thaiName,
      n.englishName,
      n.gradeLevel,
      n.sectionNumber,
      n.classNumber,
      'ACTIVE',
      ts,
      ts,
    ];

    appendRow(CONFIG.SHEETS.STUDENTS, row);

    // Generate QR token automatically
    var tokenResult = generateQRToken(n.studentId);

    writeAuditLog({
      adminId:   adminId || 'SYSTEM',
      action:    'STUDENT_CREATED',
      studentId: n.studentId,
      source:    'WEB_APP',
      details:   'Created student: ' + n.thaiName + ' (' + n.englishName + ')'
                 + ' Grade ' + n.gradeLevel + ' Sec ' + n.sectionNumber + ' #' + n.classNumber,
    });

    return successResponse('Student created successfully.', {
      studentId: n.studentId,
      qrToken:   tokenResult.success ? tokenResult.data.token : null,
    });

  } finally {
    lock.releaseLock();
  }
}

/**
 * Updates an existing student record.
 * studentId field is the key; the original ID cannot be changed to one
 * that belongs to another student.
 *
 * @param {string} originalStudentId — normalized student ID to find
 * @param {Object} data              — same shape as createStudent
 * @param {string} [adminId]
 */
function updateStudent(originalStudentId, data, adminId) {
  var normalizedOriginal = normalizeStudentId(originalStudentId);
  if (!normalizedOriginal) {
    return errorResponse('Original student ID is required.', ERROR_CODES.INVALID_STUDENT_ID);
  }

  var validation = validateStudentData(data);
  if (!validation.valid) {
    return errorResponse(validation.errors.join(' '), ERROR_CODES.MISSING_REQUIRED_FIELD);
  }

  var n = validation.normalized;

  // If the ID is changing, make sure the new ID doesn't belong to another student
  if (n.studentId !== normalizedOriginal && studentIdExists(n.studentId)) {
    return errorResponse(
      'Student ID ' + n.studentId + ' already exists.',
      ERROR_CODES.DUPLICATE_STUDENT_ID
    );
  }

  var rowIndex = findRowIndex(CONFIG.SHEETS.STUDENTS, 'STUDENT_ID', normalizedOriginal);
  if (rowIndex === -1) {
    return errorResponse('Student not found: ' + normalizedOriginal, ERROR_CODES.STUDENT_NOT_FOUND);
  }

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);

    var sheet = requireSheet(CONFIG.SHEETS.STUDENTS);
    var numCols = CONFIG.HEADERS.STUDENTS.length;
    var existing = sheet.getRange(rowIndex, 1, 1, numCols).getValues()[0];
    var oldValues = existing.slice();

    // Update columns: STUDENT_ID, THAI_NAME, ENGLISH_NAME, GRADE_LEVEL, SECTION_NUMBER, CLASS_NUMBER, STATUS unchanged, CREATED_AT unchanged, UPDATED_AT
    existing[0] = n.studentId;
    existing[1] = n.thaiName;
    existing[2] = n.englishName;
    existing[3] = n.gradeLevel;
    existing[4] = n.sectionNumber;
    existing[5] = n.classNumber;
    // existing[6] = STATUS unchanged
    // existing[7] = CREATED_AT unchanged
    existing[8] = getCurrentTimestamp();

    sheet.getRange(rowIndex, 1, 1, numCols).setValues([existing]);

    // If student ID changed, update QR_TOKENS too
    if (n.studentId !== normalizedOriginal) {
      updateTokenStudentId(normalizedOriginal, n.studentId);
    }

    writeAuditLog({
      adminId:   adminId || 'SYSTEM',
      action:    'STUDENT_UPDATED',
      studentId: n.studentId,
      source:    'WEB_APP',
      oldValue:  JSON.stringify({ id: oldValues[0], thai: oldValues[1], english: oldValues[2] }),
      newValue:  JSON.stringify({ id: n.studentId, thai: n.thaiName, english: n.englishName }),
      details:   'Updated student record.',
    });

    return successResponse('Student updated successfully.', { studentId: n.studentId });

  } finally {
    lock.releaseLock();
  }
}

/**
 * Deactivates a student (sets STATUS to INACTIVE).
 * @param {string} studentId
 * @param {string} [adminId]
 */
function deactivateStudent(studentId, adminId) {
  var normalized = normalizeStudentId(studentId);
  var rowIndex = findRowIndex(CONFIG.SHEETS.STUDENTS, 'STUDENT_ID', normalized);
  if (rowIndex === -1) {
    return errorResponse('Student not found: ' + normalized, ERROR_CODES.STUDENT_NOT_FOUND);
  }

  var sheet = requireSheet(CONFIG.SHEETS.STUDENTS);
  var numCols = CONFIG.HEADERS.STUDENTS.length;
  var row = sheet.getRange(rowIndex, 1, 1, numCols).getValues()[0];
  row[6] = 'INACTIVE';
  row[8] = getCurrentTimestamp();
  sheet.getRange(rowIndex, 1, 1, numCols).setValues([row]);

  writeAuditLog({
    adminId:   adminId || 'SYSTEM',
    action:    'STUDENT_DEACTIVATED',
    studentId: normalized,
    source:    'WEB_APP',
    details:   'Student deactivated.',
  });

  return successResponse('Student deactivated.');
}

/**
 * Reactivates a student.
 * @param {string} studentId
 * @param {string} [adminId]
 */
function reactivateStudent(studentId, adminId) {
  var normalized = normalizeStudentId(studentId);
  var rowIndex = findRowIndex(CONFIG.SHEETS.STUDENTS, 'STUDENT_ID', normalized);
  if (rowIndex === -1) {
    return errorResponse('Student not found: ' + normalized, ERROR_CODES.STUDENT_NOT_FOUND);
  }

  var sheet = requireSheet(CONFIG.SHEETS.STUDENTS);
  var numCols = CONFIG.HEADERS.STUDENTS.length;
  var row = sheet.getRange(rowIndex, 1, 1, numCols).getValues()[0];
  row[6] = 'ACTIVE';
  row[8] = getCurrentTimestamp();
  sheet.getRange(rowIndex, 1, 1, numCols).setValues([row]);

  writeAuditLog({
    adminId:   adminId || 'SYSTEM',
    action:    'STUDENT_REACTIVATED',
    studentId: normalized,
    source:    'WEB_APP',
    details:   'Student reactivated.',
  });

  return successResponse('Student reactivated.');
}

// ─────────────────────────────────────────────────────────────
// Student Queries
// ─────────────────────────────────────────────────────────────

/**
 * Returns all students matching the given filters.
 * @param {Object} [filters] — { gradeLevel, sectionNumber, status, search }
 * @returns {Object[]}
 */
function getStudents(filters) {
  filters = filters || {};
  var rows = getAllRows(CONFIG.SHEETS.STUDENTS);

  if (filters.gradeLevel) {
    rows = rows.filter(function(r) {
      return String(r.GRADE_LEVEL).toUpperCase() === String(filters.gradeLevel).toUpperCase();
    });
  }
  if (filters.sectionNumber !== undefined && filters.sectionNumber !== '') {
    rows = rows.filter(function(r) {
      return Number(r.SECTION_NUMBER) === Number(filters.sectionNumber);
    });
  }
  if (filters.status) {
    rows = rows.filter(function(r) {
      return String(r.STATUS).toUpperCase() === String(filters.status).toUpperCase();
    });
  }
  if (filters.search) {
    var q = normalizeStudentId(filters.search).toLowerCase();
    var ql = filters.search.trim().toLowerCase();
    rows = rows.filter(function(r) {
      return normalizeStudentId(r.STUDENT_ID).toLowerCase().indexOf(q) !== -1
          || String(r.THAI_NAME).toLowerCase().indexOf(ql) !== -1
          || String(r.ENGLISH_NAME).toLowerCase().indexOf(ql) !== -1;
    });
  }

  // Sort: SECTION_NUMBER ASC then CLASS_NUMBER ASC
  rows.sort(function(a, b) {
    var secDiff = Number(a.SECTION_NUMBER) - Number(b.SECTION_NUMBER);
    if (secDiff !== 0) return secDiff;
    return Number(a.CLASS_NUMBER) - Number(b.CLASS_NUMBER);
  });

  return rows;
}

/**
 * Returns a single student by normalized ID, or null.
 * @param {string} studentId
 * @returns {Object|null}
 */
function getStudentById(studentId) {
  var normalized = normalizeStudentId(studentId);
  return findRowByColumn(CONFIG.SHEETS.STUDENTS, 'STUDENT_ID', normalized);
}

/**
 * Returns a Map of studentId → studentObject for fast lookup.
 * @param {string} [status] — filter by STATUS
 * @returns {Object} plain key→value map
 */
function buildStudentsMap(status) {
  var rows = getAllRows(CONFIG.SHEETS.STUDENTS);
  var map = {};
  rows.forEach(function(r) {
    if (status && String(r.STATUS).toUpperCase() !== String(status).toUpperCase()) return;
    map[normalizeStudentId(r.STUDENT_ID)] = r;
  });
  return map;
}

// ─────────────────────────────────────────────────────────────
// Student Import — Preview & Confirm
// ─────────────────────────────────────────────────────────────

/**
 * Reads a Google Sheets file and previews the student import.
 * @param {string} fileId — the Google Sheets file ID
 * @param {string} [mode] — 'INSERT_NEW_ONLY' | 'UPDATE_EXISTING_AND_NEW'
 * @returns {{ success, data: { rows, summary, errors } }}
 */
function importStudentsPreview(fileId, mode) {
  mode = mode || CONFIG.IMPORT.MODES.INSERT_NEW_ONLY;

  var ss;
  try {
    ss = SpreadsheetApp.openById(fileId);
  } catch (e) {
    return errorResponse('Cannot open file. Ensure the file exists and you have access. ' + e.message, 'FILE_NOT_FOUND');
  }

  var sheet = ss.getSheets()[0]; // Use first sheet
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();

  if (lastRow < 2) {
    return errorResponse('The file appears to be empty (no data rows).', 'EMPTY_FILE');
  }

  // Validate headers
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function(h) {
    return String(h).trim().toUpperCase();
  });

  var requiredHeaders = ['STUDENT_ID', 'THAI_NAME', 'ENGLISH_NAME', 'GRADE_LEVEL', 'SECTION_NUMBER', 'CLASS_NUMBER'];
  var missingHeaders = requiredHeaders.filter(function(h) { return headers.indexOf(h) === -1; });
  if (missingHeaders.length > 0) {
    return errorResponse(
      'Missing required columns: ' + missingHeaders.join(', ') + '. Expected: ' + requiredHeaders.join(', '),
      ERROR_CODES.TEMPLATE_VERSION_MISMATCH
    );
  }

  // Map column indexes
  var colIdx = {};
  requiredHeaders.forEach(function(h) { colIdx[h] = headers.indexOf(h); });

  // Load all data rows
  var dataValues = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();

  // Load existing student IDs for duplicate check
  var existingStudents = buildStudentsMap();

  var previewRows    = [];
  var rowErrors      = [];
  var seenInFile     = {};
  var summary = { total: 0, valid: 0, invalid: 0, duplicateInFile: 0, newStudents: 0, existingStudents: 0, willInsert: 0, willUpdate: 0 };

  dataValues.forEach(function(row, idx) {
    var rowNum = idx + 2;

    // Skip completely blank rows
    var isBlank = row.every(function(cell) { return cell === '' || cell === null || cell === undefined; });
    if (isBlank) return;

    summary.total++;

    var rawId      = row[colIdx.STUDENT_ID];
    var thaiName   = trimString(row[colIdx.THAI_NAME]);
    var engName    = trimString(row[colIdx.ENGLISH_NAME]);
    var grade      = trimString(row[colIdx.GRADE_LEVEL]).toUpperCase();
    var section    = row[colIdx.SECTION_NUMBER];
    var classNum   = row[colIdx.CLASS_NUMBER];

    var errors = [];
    var normalized = normalizeStudentId(rawId);

    if (!normalized) errors.push('Student ID is required.');
    if (!thaiName)   errors.push('Thai Name is required.');
    if (!engName)    errors.push('English Name is required.');

    var gradeResult = normalized ? validateGradeLevel(grade) : { valid: false };
    if (!gradeResult.valid && normalized) errors.push('Invalid Grade Level: ' + grade);

    var secResult = validateSectionNumber(section);
    if (!secResult.valid) errors.push('Section Number must be a positive integer.');

    var classResult = validateClassNumber(classNum);
    if (!classResult.valid) errors.push('Class Number must be a positive integer.');

    // Duplicate inside file
    if (normalized && seenInFile[normalized]) {
      errors.push('Duplicate Student ID in import file: ' + normalized + ' (first seen at row ' + seenInFile[normalized] + ').');
      summary.duplicateInFile++;
    } else if (normalized) {
      seenInFile[normalized] = rowNum;
    }

    var isExisting = normalized && !!existingStudents[normalized];
    if (isExisting) summary.existingStudents++;
    else if (normalized && errors.length === 0) summary.newStudents++;

    if (errors.length > 0) {
      summary.invalid++;
      rowErrors.push({ rowNum: rowNum, studentId: normalized || rawId, errors: errors });
      previewRows.push({
        rowNum: rowNum, studentId: normalized || rawId, thaiName: thaiName, englishName: engName,
        gradeLevel: grade, sectionNumber: section, classNumber: classNum,
        status: 'ERROR', errors: errors, isExisting: isExisting,
      });
      return;
    }

    summary.valid++;

    var action = 'INSERT';
    if (isExisting) {
      action = (mode === CONFIG.IMPORT.MODES.UPDATE_EXISTING_AND_NEW) ? 'UPDATE' : 'SKIP';
    }

    if (action === 'INSERT') summary.willInsert++;
    if (action === 'UPDATE') summary.willUpdate++;

    previewRows.push({
      rowNum: rowNum, studentId: normalized, thaiName: thaiName, englishName: engName,
      gradeLevel: grade, sectionNumber: secResult.value, classNumber: classResult.value,
      status: action, isExisting: isExisting, errors: [],
    });
  });

  return successResponse('Import preview ready.', {
    rows:    previewRows,
    summary: summary,
    errors:  rowErrors,
    mode:    mode,
  });
}

/**
 * Commits a previously previewed student import.
 * @param {Array} previewRows — rows from importStudentsPreview with status INSERT|UPDATE
 * @param {string} [mode]
 * @param {string} [adminId]
 */
function confirmStudentImport(previewRows, mode, adminId) {
  mode = mode || CONFIG.IMPORT.MODES.INSERT_NEW_ONLY;

  var toInsert = previewRows.filter(function(r) { return r.status === 'INSERT'; });
  var toUpdate = previewRows.filter(function(r) { return r.status === 'UPDATE'; });

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);

    var ts = getCurrentTimestamp();

    // Batch insert new students
    if (toInsert.length > 0) {
      var newRows = toInsert.map(function(r) {
        return [r.studentId, r.thaiName, r.englishName, r.gradeLevel, r.sectionNumber, r.classNumber, 'ACTIVE', ts, ts];
      });
      batchAppendRows(CONFIG.SHEETS.STUDENTS, newRows);

      // Generate QR tokens for all new students
      toInsert.forEach(function(r) {
        try { generateQRToken(r.studentId); } catch (e) { /* non-fatal */ }
      });
    }

    // Update existing students one by one
    toUpdate.forEach(function(r) {
      var rowIndex = findRowIndex(CONFIG.SHEETS.STUDENTS, 'STUDENT_ID', r.studentId);
      if (rowIndex === -1) return;
      var sheet = requireSheet(CONFIG.SHEETS.STUDENTS);
      var numCols = CONFIG.HEADERS.STUDENTS.length;
      var existing = sheet.getRange(rowIndex, 1, 1, numCols).getValues()[0];
      existing[1] = r.thaiName;
      existing[2] = r.englishName;
      existing[3] = r.gradeLevel;
      existing[4] = r.sectionNumber;
      existing[5] = r.classNumber;
      existing[8] = ts;
      sheet.getRange(rowIndex, 1, 1, numCols).setValues([existing]);
    });

    writeAuditLog({
      adminId: adminId || 'SYSTEM',
      action:  'STUDENT_IMPORTED',
      source:  'BULK_UPLOAD',
      details: 'Imported students: ' + toInsert.length + ' inserted, ' + toUpdate.length + ' updated.',
    });

    return successResponse(
      'Import complete. ' + toInsert.length + ' students inserted, ' + toUpdate.length + ' updated.',
      { inserted: toInsert.length, updated: toUpdate.length }
    );

  } finally {
    lock.releaseLock();
  }
}

// ─────────────────────────────────────────────────────────────
// Dashboard Stats Helper
// ─────────────────────────────────────────────────────────────

/**
 * Returns dashboard statistics.
 * Grade calculations are used for pass/fail counts.
 */
function getDashboardStats() {
  var students   = getAllRows(CONFIG.SHEETS.STUDENTS);
  var active     = students.filter(function(s) { return String(s.STATUS).toUpperCase() === 'ACTIVE'; });
  var terms      = getAllRows(CONFIG.SHEETS.GRADING_TERMS);
  var activities = getAllRows(CONFIG.SHEETS.ACTIVITIES);
  var scores     = getAllRows(CONFIG.SHEETS.SCORES);

  // Unique sections and grade levels
  var sections = {};
  var gradeLevels = {};
  active.forEach(function(s) {
    var key = String(s.GRADE_LEVEL) + '-' + String(s.SECTION_NUMBER);
    sections[key] = true;
    gradeLevels[String(s.GRADE_LEVEL)] = true;
  });

  var activeTerms = terms.filter(function(t) {
    return String(t.IS_ACTIVE).toUpperCase() === 'TRUE' || t.IS_ACTIVE === true;
  });
  var activeActivities = activities.filter(function(a) {
    return String(a.IS_ACTIVE).toUpperCase() === 'TRUE' || a.IS_ACTIVE === true;
  });

  // Grade calculations for pass/fail stats (use STRICT mode)
  var allGrades = [];
  var totalMissing = 0;
  var totalWeightedSum = 0;
  var gradedCount = 0;

  // Grade-level breakdown
  var gradeBreakdownMap = {};
  active.forEach(function(s) {
    var gl = String(s.GRADE_LEVEL);
    if (!gradeBreakdownMap[gl]) {
      gradeBreakdownMap[gl] = { gradeLevel: gl, total: 0, passing: 0, failing: 0, missing: 0, weightedSum: 0, gradedCount: 0 };
    }
    gradeBreakdownMap[gl].total++;
  });

  if (active.length > 0 && activeTerms.length > 0) {
    var scoresMap     = buildScoresByStudentAndActivity(scores);
    var activitiesMap = buildActivitiesById(activeActivities);
    var termsMap      = buildTermsById(activeTerms);

    active.forEach(function(student) {
      var sid = normalizeStudentId(student.STUDENT_ID);
      var overallResult = computeOverallGrade(sid, activeTerms, activitiesMap, scoresMap, 'STRICT', termsMap);
      allGrades.push(overallResult);
      if (overallResult.missingCount > 0) totalMissing++;
      if (overallResult.overallWeightedScore !== null) {
        totalWeightedSum += overallResult.overallWeightedScore;
        gradedCount++;
      }

      // Update grade-level breakdown
      var gl = String(student.GRADE_LEVEL);
      if (gradeBreakdownMap[gl]) {
        if (overallResult.overallStatus === 'PASS') gradeBreakdownMap[gl].passing++;
        if (overallResult.overallStatus === 'FAIL') gradeBreakdownMap[gl].failing++;
        if (overallResult.missingCount > 0) gradeBreakdownMap[gl].missing++;
        if (overallResult.overallWeightedScore !== null) {
          gradeBreakdownMap[gl].weightedSum += overallResult.overallWeightedScore;
          gradeBreakdownMap[gl].gradedCount++;
        }
      }
    });
  }

  var passingCount = allGrades.filter(function(g) { return g.overallStatus === 'PASS'; }).length;
  var failingCount = allGrades.filter(function(g) { return g.overallStatus === 'FAIL'; }).length;
  var avgScore     = gradedCount > 0 ? Math.round((totalWeightedSum / gradedCount) * 10) / 10 : null;

  // Build grade breakdown array
  var gradeBreakdown = Object.keys(gradeBreakdownMap).sort().map(function(gl) {
    var g = gradeBreakdownMap[gl];
    return {
      gradeLevel: gl,
      total:      g.total,
      passing:    g.passing,
      failing:    g.failing,
      missing:    g.missing,
      avgScore:   g.gradedCount > 0 ? Math.round((g.weightedSum / g.gradedCount) * 10) / 10 : null,
    };
  });

  return {
    totalStudents:       active.length,
    totalGradeLevels:    Object.keys(gradeLevels).length,
    totalSections:       Object.keys(sections).length,
    totalActiveTerms:    activeTerms.length,
    totalActivities:     activeActivities.length,
    totalScoresRecorded: scores.length,
    totalPassing:        passingCount,
    totalFailing:        failingCount,
    studentsWithMissing: totalMissing,
    averageOverallScore: avgScore,
    gradeBreakdown:      gradeBreakdown,
  };
}

// ─────────────────────────────────────────────────────────────
// Client-callable wrappers
// ─────────────────────────────────────────────────────────────

function clientGetStudents(filters) {
  var rows = getStudents(filters || {});
  return successResponse('Students loaded.', rows);
}

function clientCreateStudent(data) {
  return createStudent(data, 'ADMIN');
}

function clientUpdateStudent(data) {
  var originalId = data.originalId || data.studentId;
  return updateStudent(originalId, data, 'ADMIN');
}

function clientDeactivateStudent(studentId) {
  return deactivateStudent(studentId, 'ADMIN');
}

function clientReactivateStudent(studentId) {
  return reactivateStudent(studentId, 'ADMIN');
}

function clientGetDashboardStats() {
  try {
    var stats = getDashboardStats();
    return successResponse('Dashboard stats loaded.', stats);
  } catch (e) {
    return errorResponse(e.message, ERROR_CODES.UNKNOWN_ERROR);
  }
}

function clientImportStudentsPreview(fileId, mode) {
  return importStudentsPreview(fileId, mode);
}

function clientConfirmStudentImport(previewRows, mode) {
  return confirmStudentImport(previewRows, mode, 'ADMIN');
}

function clientGetStudentById(studentId) {
  var student = getStudentById(studentId);
  if (!student) return errorResponse('Student not found.', ERROR_CODES.STUDENT_NOT_FOUND);
  return successResponse('Student loaded.', student);
}
