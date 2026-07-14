// ============================================================
// TermService.gs — Grading Term CRUD & Weight Validation
// Phase 3: Grading Terms
// ============================================================

/**
 * Returns all grading terms, ordered by TERM_ORDER ascending.
 * @returns {Object[]}
 */
function getTerms() {
  var rows = getAllRows(CONFIG.SHEETS.GRADING_TERMS);
  rows.sort(function(a, b) { return Number(a.TERM_ORDER) - Number(b.TERM_ORDER); });
  return rows;
}

/**
 * Returns a term by its TERM_ID, or null.
 * @param {string} termId
 * @returns {Object|null}
 */
function getTermById(termId) {
  return findRowByColumn(CONFIG.SHEETS.GRADING_TERMS, 'TERM_ID', termId);
}

/**
 * Builds a termId → termObject map.
 * @param {Object[]} [rows] — pre-loaded rows (optional)
 * @returns {Object}
 */
function buildTermsById(rows) {
  rows = rows || getAllRows(CONFIG.SHEETS.GRADING_TERMS);
  var map = {};
  rows.forEach(function(t) { map[String(t.TERM_ID)] = t; });
  return map;
}

/**
 * Creates a new grading term.
 * @param {Object} data — { termName, termOrder, weightPercent, passingPercent, isActive }
 * @param {string} [adminId]
 */
function createTerm(data, adminId) {
  var errors = [];
  var termName = trimString(data.termName);
  if (!termName) errors.push('Term name is required.');

  var termOrder = safeNumber(data.termOrder);
  if (isNaN(termOrder) || termOrder < 1) errors.push('Term order must be a positive integer.');

  var weightResult = validateTermWeight(data.weightPercent);
  if (!weightResult.valid) errors.push(weightResult.error);

  var passingResult = validatePassingPercent(data.passingPercent);
  if (!passingResult.valid) errors.push(passingResult.error);

  if (errors.length > 0) return errorResponse(errors.join(' '), ERROR_CODES.MISSING_REQUIRED_FIELD);

  var ts = getCurrentTimestamp();
  var termId = generateId('TERM');
  var isActive = (data.isActive === true || String(data.isActive) === 'true') ? true : false;

  appendRow(CONFIG.SHEETS.GRADING_TERMS, [
    termId, termName, termOrder, weightResult.value, passingResult.value, isActive, ts, ts
  ]);

  writeAuditLog({
    adminId: adminId || 'ADMIN',
    action:  'TERM_CREATED',
    source:  'WEB_APP',
    details: 'Created term: ' + termName + ' (weight: ' + weightResult.value + '%, order: ' + termOrder + ')',
  });

  return successResponse('Grading term created.', { termId: termId });
}

/**
 * Updates an existing grading term.
 * @param {string} termId
 * @param {Object} data
 * @param {string} [adminId]
 */
function updateTerm(termId, data, adminId) {
  if (!termId) return errorResponse('Term ID is required.', ERROR_CODES.TERM_NOT_FOUND);

  var rowIndex = findRowIndex(CONFIG.SHEETS.GRADING_TERMS, 'TERM_ID', termId);
  if (rowIndex === -1) return errorResponse('Term not found: ' + termId, ERROR_CODES.TERM_NOT_FOUND);

  var errors = [];
  var termName = trimString(data.termName);
  if (!termName) errors.push('Term name is required.');

  var termOrder = safeNumber(data.termOrder);
  if (isNaN(termOrder) || termOrder < 1) errors.push('Term order must be a positive integer.');

  var weightResult = validateTermWeight(data.weightPercent);
  if (!weightResult.valid) errors.push(weightResult.error);

  var passingResult = validatePassingPercent(data.passingPercent);
  if (!passingResult.valid) errors.push(passingResult.error);

  if (errors.length > 0) return errorResponse(errors.join(' '), ERROR_CODES.MISSING_REQUIRED_FIELD);

  var isActive = (data.isActive === true || String(data.isActive) === 'true') ? true : false;

  var sheet = requireSheet(CONFIG.SHEETS.GRADING_TERMS);
  var numCols = CONFIG.HEADERS.GRADING_TERMS.length;
  var existing = sheet.getRange(rowIndex, 1, 1, numCols).getValues()[0];
  var oldData = existing.slice();

  existing[1] = termName;
  existing[2] = termOrder;
  existing[3] = weightResult.value;
  existing[4] = passingResult.value;
  existing[5] = isActive;
  existing[7] = getCurrentTimestamp();

  sheet.getRange(rowIndex, 1, 1, numCols).setValues([existing]);

  writeAuditLog({
    adminId:  adminId || 'ADMIN',
    action:   'TERM_UPDATED',
    source:   'WEB_APP',
    oldValue: JSON.stringify({ name: oldData[1], weight: oldData[3], passing: oldData[4] }),
    newValue: JSON.stringify({ name: termName, weight: weightResult.value, passing: passingResult.value }),
    details:  'Updated term: ' + termId,
  });

  return successResponse('Grading term updated.');
}

/**
 * Validates that the sum of all ACTIVE term weights equals 100%.
 * Returns { valid, total, terms }.
 */
function validateTotalTermWeight() {
  var terms = getTerms().filter(function(t) {
    return String(t.IS_ACTIVE).toUpperCase() === 'TRUE' || t.IS_ACTIVE === true;
  });
  var total = terms.reduce(function(sum, t) { return sum + Number(t.WEIGHT_PERCENT); }, 0);
  total = Math.round(total * 100) / 100; // avoid floating-point drift
  return {
    valid: Math.abs(total - 100) < 0.001,
    total: total,
    terms: terms,
  };
}

// ─────────────────────────────────────────────────────────────
// Client-callable wrappers
// ─────────────────────────────────────────────────────────────

function clientGetTerms() {
  return successResponse('Terms loaded.', getTerms());
}

function clientCreateTerm(data) {
  return createTerm(data, 'ADMIN');
}

function clientUpdateTerm(data) {
  return updateTerm(data.termId, data, 'ADMIN');
}

function clientValidateTermWeights() {
  var result = validateTotalTermWeight();
  return successResponse('Weight validation complete.', result);
}
