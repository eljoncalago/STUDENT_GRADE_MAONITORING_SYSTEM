// ============================================================
// QRService.gs — QR Token Generation & Validation
// Phase 9: QR Code Integration
// ============================================================

/**
 * Generates (or regenerates) a secure QR token for a student.
 * If a token already exists and is active, returns the existing token.
 * Always creates a new token row for regeneration requests.
 *
 * @param {string}  studentId
 * @param {boolean} [forceNew=false] — create new token even if one exists
 * @returns {{ success, data: { token, tokenId, expiresAt } }}
 */
function generateQRToken(studentId, forceNew) {
  var normalized = normalizeStudentId(studentId);
  if (!normalized) return errorResponse('Student ID is required.', ERROR_CODES.INVALID_STUDENT_ID);

  var student = getStudentById(normalized);
  if (!student) return errorResponse('Student not found: ' + normalized, ERROR_CODES.STUDENT_NOT_FOUND);

  // If not forced, return existing active token
  if (!forceNew) {
    var existing = getActiveTokenForStudent(normalized);
    if (existing) {
      return successResponse('Existing QR token returned.', {
        token:     existing.TOKEN,
        tokenId:   existing.TOKEN_ID,
        expiresAt: existing.EXPIRES_AT,
      });
    }
  }

  // Deactivate all existing tokens for this student before creating a new one
  deactivateStudentTokens(normalized);

  var token     = generateSecureToken();
  var tokenId   = generateId('QR');
  var ts        = getCurrentTimestamp();
  var expiresAt = formatDate(dateAddDays(CONFIG.QR_TOKEN.EXPIRY_DAYS));

  appendRow(CONFIG.SHEETS.QR_TOKENS, [
    tokenId, token, normalized, true, ts, expiresAt, ''
  ]);

  return successResponse('QR token generated.', {
    token:     token,
    tokenId:   tokenId,
    expiresAt: expiresAt,
  });
}

/**
 * Returns the active (non-expired) QR token row for a student, or null.
 * @param {string} studentId — normalized
 * @returns {Object|null}
 */
function getActiveTokenForStudent(studentId) {
  var normalized = normalizeStudentId(studentId);
  var rows = getAllRows(CONFIG.SHEETS.QR_TOKENS);
  var now  = new Date();

  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (normalizeStudentId(r.STUDENT_ID) !== normalized) continue;
    if (String(r.IS_ACTIVE).toUpperCase() !== 'TRUE' && r.IS_ACTIVE !== true) continue;
    if (r.EXPIRES_AT && new Date(r.EXPIRES_AT) < now) continue;
    return r;
  }
  return null;
}

/**
 * Returns all QR token rows for a student (active and inactive).
 */
function getStudentTokens(studentId) {
  var normalized = normalizeStudentId(studentId);
  return getAllRows(CONFIG.SHEETS.QR_TOKENS).filter(function(r) {
    return normalizeStudentId(r.STUDENT_ID) === normalized;
  });
}

/**
 * Deactivates all tokens for a student.
 * @param {string} studentId — normalized
 */
function deactivateStudentTokens(studentId) {
  var normalized = normalizeStudentId(studentId);
  var sheet = requireSheet(CONFIG.SHEETS.QR_TOKENS);
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return;

  var numCols = CONFIG.HEADERS.QR_TOKENS.length;
  var data = sheet.getRange(2, 1, lastRow - 1, numCols).getValues();

  for (var i = 0; i < data.length; i++) {
    if (normalizeStudentId(data[i][1]) === normalized // col1 = STUDENT_ID
        && (String(data[i][3]).toUpperCase() === 'TRUE' || data[i][3] === true)) { // col3 = IS_ACTIVE
      data[i][3] = false;
    }
  }
  sheet.getRange(2, 1, lastRow - 1, numCols).setValues(data);
}

/**
 * Deactivates a specific token by TOKEN_ID.
 * @param {string} tokenId
 */
function deactivateTokenById(tokenId) {
  var rowIndex = findRowIndex(CONFIG.SHEETS.QR_TOKENS, 'TOKEN_ID', tokenId);
  if (rowIndex === -1) return;

  var sheet   = requireSheet(CONFIG.SHEETS.QR_TOKENS);
  var numCols = CONFIG.HEADERS.QR_TOKENS.length;
  var row     = sheet.getRange(rowIndex, 1, 1, numCols).getValues()[0];
  row[3] = false; // IS_ACTIVE
  sheet.getRange(rowIndex, 1, 1, numCols).setValues([row]);
}

/**
 * Updates IS_ACTIVE of a specific student's token to another studentId.
 * Used when a student ID is changed.
 * @param {string} oldStudentId
 * @param {string} newStudentId
 */
function updateTokenStudentId(oldStudentId, newStudentId) {
  var oldNorm = normalizeStudentId(oldStudentId);
  var newNorm = normalizeStudentId(newStudentId);
  var sheet = requireSheet(CONFIG.SHEETS.QR_TOKENS);
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return;

  var numCols = CONFIG.HEADERS.QR_TOKENS.length;
  var data = sheet.getRange(2, 1, lastRow - 1, numCols).getValues();
  for (var i = 0; i < data.length; i++) {
    if (normalizeStudentId(data[i][2]) === oldNorm) { // col2 = STUDENT_ID
      data[i][2] = newNorm;
    }
  }
  sheet.getRange(2, 1, lastRow - 1, numCols).setValues(data);
}

/**
 * Validates a QR token string and updates LAST_ACCESSED_AT.
 * @param {string} token
 * @returns {{ valid: boolean, studentId?: string, tokenData?: Object, error?: string }}
 */
function validateQRToken(token) {
  if (!token) return { valid: false, error: 'Token is required.', errorCode: ERROR_CODES.INVALID_QR_TOKEN };

  var sheet = requireSheet(CONFIG.SHEETS.QR_TOKENS);
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return { valid: false, error: 'Invalid QR token.', errorCode: ERROR_CODES.INVALID_QR_TOKEN };

  var numCols = CONFIG.HEADERS.QR_TOKENS.length;
  var headers = CONFIG.HEADERS.QR_TOKENS;
  var data    = sheet.getRange(2, 1, lastRow - 1, numCols).getValues();
  var idxToken  = headers.indexOf('TOKEN');        // 1
  var idxStuId  = headers.indexOf('STUDENT_ID');   // 2
  var idxActive = headers.indexOf('IS_ACTIVE');    // 3
  var idxExpiry = headers.indexOf('EXPIRES_AT');   // 5
  var idxAccess = headers.indexOf('LAST_ACCESSED_AT'); // 6

  for (var i = 0; i < data.length; i++) {
    if (String(data[i][idxToken]) !== String(token)) continue;

    if (String(data[i][idxActive]).toUpperCase() !== 'TRUE' && data[i][idxActive] !== true) {
      return { valid: false, error: 'This QR code has been deactivated.', errorCode: ERROR_CODES.QR_TOKEN_INACTIVE };
    }
    if (data[i][idxExpiry] && new Date(data[i][idxExpiry]) < new Date()) {
      return { valid: false, error: 'This QR code has expired.', errorCode: ERROR_CODES.QR_TOKEN_EXPIRED };
    }

    // Update LAST_ACCESSED_AT
    data[i][idxAccess] = getCurrentTimestamp();
    sheet.getRange(i + 2, 1, 1, numCols).setValues([data[i]]);

    var tokenRow = {};
    headers.forEach(function(h, idx) { tokenRow[h] = data[i][idx]; });

    return {
      valid:     true,
      studentId: normalizeStudentId(data[i][idxStuId]),
      tokenData: tokenRow,
    };
  }

  return { valid: false, error: 'QR token not found.', errorCode: ERROR_CODES.INVALID_QR_TOKEN };
}

/**
 * Returns the full student data (with grade calculations) for a QR token.
 * Called by the StudentQRView page.
 * @param {string} token
 * @returns {{ success, data: { student, grade } }}
 */
function getQRStudentData(token) {
  var validation = validateQRToken(token);
  if (!validation.valid) return errorResponse(validation.error, validation.errorCode);

  var student = getStudentById(validation.studentId);
  if (!student) return errorResponse('Student record not found.', ERROR_CODES.STUDENT_NOT_FOUND);

  var grade = calculateStudentOverallGrade(validation.studentId, 'STRICT');

  return successResponse('Student data loaded.', {
    student: student,
    grade:   grade,
  });
}

// ─────────────────────────────────────────────────────────────
// Client-callable wrappers
// ─────────────────────────────────────────────────────────────

function clientGenerateQRToken(studentId) {
  return generateQRToken(studentId, true);
}

function clientGetQRStudentData(token) {
  return getQRStudentData(token);
}

function clientGetStudentTokens(studentId) {
  var tokens = getStudentTokens(studentId);
  return successResponse('Tokens loaded.', tokens);
}

function clientDeactivateToken(tokenId) {
  deactivateTokenById(tokenId);
  writeAuditLog({ action: 'QR_TOKEN_DEACTIVATED', source: 'WEB_APP', details: 'Token deactivated: ' + tokenId });
  return successResponse('Token deactivated.');
}
