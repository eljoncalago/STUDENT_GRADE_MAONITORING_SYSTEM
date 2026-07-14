// ============================================================
// AuthService.gs — Admin Passcode Authentication & Session
// Phase 10: Administrator Authentication
// ============================================================

// ─────────────────────────────────────────────────────────────
// Passcode Hashing
// ─────────────────────────────────────────────────────────────

/**
 * Hashes a plain-text passcode using SHA-256 via Apps Script.
 * Returns a hex string.
 * @param {string} passcode
 * @returns {string}
 */
function hashPasscode(passcode) {
  var raw = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(passcode),
    Utilities.Charset.UTF_8
  );
  return raw.map(function(b) {
    var hex = (b < 0 ? b + 256 : b).toString(16);
    return hex.length === 1 ? '0' + hex : hex;
  }).join('');
}

// ─────────────────────────────────────────────────────────────
// Admin Management
// ─────────────────────────────────────────────────────────────

/**
 * Returns all admins from the ADMINS sheet.
 * NEVER returns PASSCODE_HASH to the client.
 */
function getAdmins() {
  return getAllRows(CONFIG.SHEETS.ADMINS).map(function(a) {
    return {
      ADMIN_ID:   a.ADMIN_ID,
      ADMIN_NAME: a.ADMIN_NAME,
      IS_ACTIVE:  a.IS_ACTIVE,
      CREATED_AT: a.CREATED_AT,
      UPDATED_AT: a.UPDATED_AT,
      // PASSCODE_HASH intentionally omitted
    };
  });
}

/**
 * Creates a new admin with a hashed passcode.
 * @param {string} adminName
 * @param {string} plainPasscode
 * @param {string} [byAdminId]
 */
function createAdmin(adminName, plainPasscode, byAdminId) {
  adminName     = trimString(adminName);
  plainPasscode = trimString(plainPasscode);

  if (!adminName)     return errorResponse('Admin name is required.', ERROR_CODES.MISSING_REQUIRED_FIELD);
  if (!plainPasscode) return errorResponse('Passcode is required.', ERROR_CODES.MISSING_REQUIRED_FIELD);
  if (plainPasscode.length < 4) return errorResponse('Passcode must be at least 4 characters.', ERROR_CODES.MISSING_REQUIRED_FIELD);

  var adminId = generateId('ADM');
  var hash    = hashPasscode(plainPasscode);
  var ts      = getCurrentTimestamp();

  appendRow(CONFIG.SHEETS.ADMINS, [adminId, adminName, hash, true, ts, ts]);

  writeAuditLog({
    adminId: byAdminId || 'SYSTEM',
    action:  'ADMIN_CREATED',
    source:  'WEB_APP',
    details: 'Admin created: ' + adminName + ' (' + adminId + ')',
  });

  return successResponse('Admin created.', { adminId: adminId });
}

/**
 * Changes an admin's passcode after verifying the old one.
 */
function changeAdminPasscode(adminId, oldPasscode, newPasscode) {
  var rowIndex = findRowIndex(CONFIG.SHEETS.ADMINS, 'ADMIN_ID', adminId);
  if (rowIndex === -1) return errorResponse('Admin not found.', ERROR_CODES.INVALID_ADMIN_PASSCODE);

  var sheet   = requireSheet(CONFIG.SHEETS.ADMINS);
  var numCols = CONFIG.HEADERS.ADMINS.length;
  var row     = sheet.getRange(rowIndex, 1, 1, numCols).getValues()[0];

  var oldHash = hashPasscode(trimString(oldPasscode));
  if (row[2] !== oldHash) return errorResponse('Incorrect current passcode.', ERROR_CODES.INVALID_ADMIN_PASSCODE);

  if (!newPasscode || trimString(newPasscode).length < 4) {
    return errorResponse('New passcode must be at least 4 characters.', ERROR_CODES.MISSING_REQUIRED_FIELD);
  }

  row[2] = hashPasscode(trimString(newPasscode));
  row[5] = getCurrentTimestamp(); // UPDATED_AT
  sheet.getRange(rowIndex, 1, 1, numCols).setValues([row]);

  writeAuditLog({ adminId: adminId, action: 'ADMIN_PASSCODE_CHANGED', source: 'WEB_APP' });
  return successResponse('Passcode changed successfully.');
}

/**
 * Sets up the first admin if none exist yet.
 * Can only be called when the ADMINS sheet is empty.
 */
function setupFirstAdmin(adminName, plainPasscode) {
  var existing = getAllRows(CONFIG.SHEETS.ADMINS).filter(function(a) {
    return String(a.IS_ACTIVE).toUpperCase() === 'TRUE' || a.IS_ACTIVE === true;
  });
  if (existing.length > 0) {
    return errorResponse('Admin accounts already exist. Use the admin management page to add more.', 'ADMIN_ALREADY_EXISTS');
  }
  return createAdmin(adminName, plainPasscode, 'SYSTEM');
}

// ─────────────────────────────────────────────────────────────
// Passcode Verification & Session Management
// ─────────────────────────────────────────────────────────────

/**
 * Verifies a plain-text admin passcode against all active admins.
 * Returns { success, adminId, adminName } on success.
 * The hash is NEVER sent to the browser.
 *
 * @param {string} plainPasscode
 * @returns {{ success, message, data?: { adminId, adminName, sessionToken } }}
 */
function verifyAdminPasscode(plainPasscode) {
  if (!plainPasscode) return errorResponse('Passcode is required.', ERROR_CODES.INVALID_ADMIN_PASSCODE);

  var hash  = hashPasscode(trimString(plainPasscode));
  var admins = getAllRows(CONFIG.SHEETS.ADMINS);

  var matchedAdmin = null;
  for (var i = 0; i < admins.length; i++) {
    var a = admins[i];
    if ((String(a.IS_ACTIVE).toUpperCase() === 'TRUE' || a.IS_ACTIVE === true)
        && String(a.PASSCODE_HASH) === hash) {
      matchedAdmin = a;
      break;
    }
  }

  if (!matchedAdmin) {
    writeAuditLog({ action: 'ADMIN_LOGIN_FAILED', source: 'QR_ADMIN_ENTRY', details: 'Failed passcode attempt.' });
    return errorResponse('Incorrect passcode.', ERROR_CODES.INVALID_ADMIN_PASSCODE);
  }

  // Create session
  var sessionResult = createAdminSession(matchedAdmin.ADMIN_ID, matchedAdmin.ADMIN_NAME);

  writeAuditLog({
    adminId: matchedAdmin.ADMIN_ID,
    action:  'ADMIN_LOGIN_SUCCESS',
    source:  'QR_ADMIN_ENTRY',
    details: 'Admin logged in: ' + matchedAdmin.ADMIN_NAME,
  });

  return successResponse('Authentication successful.', sessionResult);
}

/**
 * Creates a temporary admin session using CacheService.
 * Session expires after QR_SESSION_MINUTES (configurable).
 *
 * @param {string} adminId
 * @param {string} adminName
 * @returns {{ sessionToken, adminId, adminName, expiresInMinutes }}
 */
function createAdminSession(adminId, adminName) {
  var sessionMinutes = Number(getSetting('QR_SESSION_MINUTES', 15));
  var sessionToken   = generateSecureToken().substring(0, 64);
  var sessionData    = JSON.stringify({
    adminId:   adminId,
    adminName: adminName,
    createdAt: new Date().toISOString(),
  });

  var cache = CacheService.getScriptCache();
  cache.put('ADMIN_SESSION_' + sessionToken, sessionData, sessionMinutes * 60);

  return {
    sessionToken:      sessionToken,
    adminId:           adminId,
    adminName:         adminName,
    expiresInMinutes:  sessionMinutes,
  };
}

/**
 * Validates an admin session token.
 * @param {string} sessionToken
 * @returns {{ valid: boolean, adminId?: string, adminName?: string }}
 */
function validateAdminSession(sessionToken) {
  if (!sessionToken) return { valid: false, error: 'Session token is required.', errorCode: ERROR_CODES.ADMIN_AUTH_REQUIRED };

  var cache = CacheService.getScriptCache();
  var raw   = cache.get('ADMIN_SESSION_' + sessionToken);

  if (!raw) {
    return { valid: false, error: 'Session has expired. Please enter your passcode again.', errorCode: ERROR_CODES.SESSION_EXPIRED };
  }

  try {
    var data = JSON.parse(raw);
    return { valid: true, adminId: data.adminId, adminName: data.adminName };
  } catch (e) {
    return { valid: false, error: 'Invalid session.', errorCode: ERROR_CODES.SESSION_EXPIRED };
  }
}

/**
 * Clears (invalidates) an admin session.
 * @param {string} sessionToken
 */
function clearAdminSession(sessionToken) {
  if (!sessionToken) return;
  var cache = CacheService.getScriptCache();
  cache.remove('ADMIN_SESSION_' + sessionToken);
}

// ─────────────────────────────────────────────────────────────
// QR Score Recording (authenticated via session)
// ─────────────────────────────────────────────────────────────

/**
 * Records a score after authenticating via QR + session.
 * The STUDENT_ID is determined from the QR token on the server.
 * The browser never controls which student is being scored.
 *
 * @param {string} qrToken
 * @param {string} sessionToken
 * @param {string} activityId
 * @param {number} rawScore
 */
function recordQRStudentScore(qrToken, sessionToken, activityId, rawScore) {
  // 1. Validate QR token
  var qrValidation = validateQRToken(qrToken);
  if (!qrValidation.valid) return errorResponse(qrValidation.error, qrValidation.errorCode);

  // 2. Validate admin session
  var sessionValidation = validateAdminSession(sessionToken);
  if (!sessionValidation.valid) return errorResponse(sessionValidation.error, sessionValidation.errorCode);

  // 3. Server-side student ID (never from browser)
  var studentId = qrValidation.studentId;

  // 4. Save score
  var result = saveStudentScore(
    studentId,
    activityId,
    rawScore,
    {
      source:     CONFIG.RECORD_SOURCES.QR_ADMIN_ENTRY,
      adminId:    sessionValidation.adminId,
      recordedBy: sessionValidation.adminId,
    }
  );

  if (!result.success) return result;

  // 5. Return updated grade
  var updatedGrade = calculateStudentOverallGrade(studentId, 'STRICT');

  return successResponse('Score recorded via QR.', {
    studentId: studentId,
    grade:     updatedGrade,
  });
}

// ─────────────────────────────────────────────────────────────
// Client-callable wrappers
// ─────────────────────────────────────────────────────────────

function clientVerifyAdminPasscode(data) {
  return verifyAdminPasscode(data.passcode);
}

function clientValidateAdminSession(sessionToken) {
  var result = validateAdminSession(sessionToken);
  if (result.valid) return successResponse('Session valid.', result);
  return errorResponse(result.error, result.errorCode);
}

function clientClearAdminSession(sessionToken) {
  clearAdminSession(sessionToken);
  return successResponse('Session cleared.');
}

function clientRecordQRStudentScore(data) {
  return recordQRStudentScore(data.qrToken, data.sessionToken, data.activityId, data.rawScore);
}

function clientGetAdmins() {
  return successResponse('Admins loaded.', getAdmins());
}

function clientCreateAdmin(data) {
  return createAdmin(data.adminName, data.passcode, 'ADMIN');
}

function clientSetupFirstAdmin(data) {
  return setupFirstAdmin(data.adminName, data.passcode);
}

function clientChangeAdminPasscode(data) {
  return changeAdminPasscode(data.adminId, data.oldPasscode, data.newPasscode);
}

function clientGetQRTermsAndActivities(data) {
  // Returns terms with their active activities for the RECORD UI
  try {
    var qrValidation = validateQRToken(data.qrToken);
    if (!qrValidation.valid) return errorResponse(qrValidation.error, qrValidation.errorCode);

    var sessionValidation = validateAdminSession(data.sessionToken);
    if (!sessionValidation.valid) return errorResponse(sessionValidation.error, sessionValidation.errorCode);

    var terms = getTerms().filter(function(t) {
      return String(t.IS_ACTIVE).toUpperCase() === 'TRUE' || t.IS_ACTIVE === true;
    });

    var studentId = qrValidation.studentId;
    var scoresMap = buildScoresByStudentAndActivity();

    var termsWithActivities = terms.map(function(term) {
      var activities = getActivitiesByTerm(term.TERM_ID).filter(function(a) {
        return String(a.IS_ACTIVE).toUpperCase() === 'TRUE' || a.IS_ACTIVE === true;
      });
      var activitiesWithScores = activities.map(function(act) {
        var key   = normalizeStudentId(studentId) + '|' + String(act.ACTIVITY_ID);
        var score = scoresMap[key];
        return Object.assign({}, act, {
          currentScore: score && score.RAW_SCORE !== '' ? score.RAW_SCORE : null,
        });
      });
      return Object.assign({}, term, { activities: activitiesWithScores });
    });

    return successResponse('Terms and activities loaded.', termsWithActivities);
  } catch (e) {
    return errorResponse(e.message, ERROR_CODES.UNKNOWN_ERROR);
  }
}
