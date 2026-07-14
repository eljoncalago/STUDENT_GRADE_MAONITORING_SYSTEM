// ============================================================
// ActivityService.gs — Activities CRUD
// Phase 3: Activities & Examination Types
// ============================================================

/**
 * Returns all activities under a specific term (or all if termId omitted).
 * @param {string} [termId]
 * @returns {Object[]}
 */
function getActivitiesByTerm(termId) {
  var rows = getAllRows(CONFIG.SHEETS.ACTIVITIES);
  if (termId) {
    rows = rows.filter(function(a) { return String(a.TERM_ID) === String(termId); });
  }
  rows.sort(function(a, b) { return Number(a.ACTIVITY_ORDER) - Number(b.ACTIVITY_ORDER); });
  return rows;
}

/**
 * Returns all active activities.
 * @returns {Object[]}
 */
function getAllActiveActivities() {
  return getAllRows(CONFIG.SHEETS.ACTIVITIES).filter(function(a) {
    return String(a.IS_ACTIVE).toUpperCase() === 'TRUE' || a.IS_ACTIVE === true;
  });
}

/**
 * Returns an activity by its ACTIVITY_ID, or null.
 * @param {string} activityId
 * @returns {Object|null}
 */
function getActivityById(activityId) {
  return findRowByColumn(CONFIG.SHEETS.ACTIVITIES, 'ACTIVITY_ID', activityId);
}

/**
 * Builds an activityId → activityObject map.
 * @param {Object[]} [rows]
 * @returns {Object}
 */
function buildActivitiesById(rows) {
  rows = rows || getAllRows(CONFIG.SHEETS.ACTIVITIES);
  var map = {};
  rows.forEach(function(a) { map[String(a.ACTIVITY_ID)] = a; });
  return map;
}

/**
 * Creates a new activity under a grading term.
 * @param {Object} data — { termId, activityName, activityType, maxScore, activityOrder, isActive }
 * @param {string} [adminId]
 */
function createActivity(data, adminId) {
  var errors = [];

  var termId = trimString(data.termId);
  if (!termId) errors.push('Term ID is required.');
  else if (!getTermById(termId)) errors.push('Term not found: ' + termId);

  var actName = trimString(data.activityName);
  if (!actName) errors.push('Activity name is required.');

  var actType = trimString(data.activityType).toUpperCase();
  var validTypes = ['COLLECTIVE', 'OTHER_ACTIVITY', 'EXAM'];
  if (validTypes.indexOf(actType) === -1) errors.push('Activity type must be one of: ' + validTypes.join(', '));

  var maxScore = safeNumber(data.maxScore);
  if (isNaN(maxScore) || maxScore <= 0) errors.push('Max score must be a positive number.');

  var actOrder = safeNumber(data.activityOrder);
  if (isNaN(actOrder) || actOrder < 1) errors.push('Activity order must be a positive integer.');

  if (errors.length > 0) return errorResponse(errors.join(' '), ERROR_CODES.MISSING_REQUIRED_FIELD);

  var isActive = (data.isActive === true || String(data.isActive) === 'true') ? true : false;
  var ts = getCurrentTimestamp();
  var activityId = generateId('ACT');

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    appendRow(CONFIG.SHEETS.ACTIVITIES, [
      activityId, termId, actName, actType, maxScore, actOrder, isActive, ts, ts
    ]);
  } finally {
    lock.releaseLock();
  }

  writeAuditLog({
    adminId:    adminId || 'ADMIN',
    action:     'ACTIVITY_CREATED',
    activityId: activityId,
    source:     'WEB_APP',
    details:    'Created activity: ' + actName + ' under term ' + termId + ' (max: ' + maxScore + ')',
  });

  return successResponse('Activity created.', { activityId: activityId });
}

/**
 * Updates an existing activity.
 * @param {string} activityId
 * @param {Object} data
 * @param {string} [adminId]
 */
function updateActivity(activityId, data, adminId) {
  if (!activityId) return errorResponse('Activity ID is required.', ERROR_CODES.ACTIVITY_NOT_FOUND);

  var rowIndex = findRowIndex(CONFIG.SHEETS.ACTIVITIES, 'ACTIVITY_ID', activityId);
  if (rowIndex === -1) return errorResponse('Activity not found: ' + activityId, ERROR_CODES.ACTIVITY_NOT_FOUND);

  var errors = [];

  var termId = trimString(data.termId);
  if (!termId) errors.push('Term ID is required.');

  var actName = trimString(data.activityName);
  if (!actName) errors.push('Activity name is required.');

  var actType = trimString(data.activityType).toUpperCase();
  var validTypes = ['COLLECTIVE', 'OTHER_ACTIVITY', 'EXAM'];
  if (validTypes.indexOf(actType) === -1) errors.push('Activity type must be one of: ' + validTypes.join(', '));

  var maxScore = safeNumber(data.maxScore);
  if (isNaN(maxScore) || maxScore <= 0) errors.push('Max score must be a positive number.');

  var actOrder = safeNumber(data.activityOrder);
  if (isNaN(actOrder) || actOrder < 1) errors.push('Activity order must be a positive integer.');

  if (errors.length > 0) return errorResponse(errors.join(' '), ERROR_CODES.MISSING_REQUIRED_FIELD);

  var isActive = (data.isActive === true || String(data.isActive) === 'true') ? true : false;

  var sheet = requireSheet(CONFIG.SHEETS.ACTIVITIES);
  var numCols = CONFIG.HEADERS.ACTIVITIES.length;
  var existing = sheet.getRange(rowIndex, 1, 1, numCols).getValues()[0];
  var oldData  = existing.slice();

  existing[1] = termId;
  existing[2] = actName;
  existing[3] = actType;
  existing[4] = maxScore;
  existing[5] = actOrder;
  existing[6] = isActive;
  existing[8] = getCurrentTimestamp();

  sheet.getRange(rowIndex, 1, 1, numCols).setValues([existing]);

  writeAuditLog({
    adminId:    adminId || 'ADMIN',
    action:     'ACTIVITY_UPDATED',
    activityId: activityId,
    source:     'WEB_APP',
    oldValue:   JSON.stringify({ name: oldData[2], max: oldData[4] }),
    newValue:   JSON.stringify({ name: actName, max: maxScore }),
    details:    'Updated activity: ' + activityId,
  });

  return successResponse('Activity updated.');
}

// ─────────────────────────────────────────────────────────────
// Client-callable wrappers
// ─────────────────────────────────────────────────────────────

function clientGetActivities(termId) {
  var rows = getActivitiesByTerm(termId || null);
  return successResponse('Activities loaded.', rows);
}

function clientCreateActivity(data) {
  return createActivity(data, 'ADMIN');
}

function clientUpdateActivity(data) {
  return updateActivity(data.activityId, data, 'ADMIN');
}
