// ============================================================
// AuditService.gs — Audit Logging Service
// Phase 11: Audit trail for all score writes and admin actions
// ============================================================

/**
 * Writes an audit log entry to the AUDIT_LOG sheet.
 * Safe to call from any other service. Fails silently on error
 * so it never disrupts the main operation flow.
 *
 * @param {Object} logData
 * @param {string} [logData.adminId]    — who performed the action
 * @param {string} [logData.action]     — e.g. 'SCORE_UPDATED', 'STUDENT_CREATED'
 * @param {string} [logData.studentId]  — affected student (optional)
 * @param {string} [logData.activityId] — affected activity (optional)
 * @param {string} [logData.oldValue]   — previous value (optional)
 * @param {string} [logData.newValue]   — new value (optional)
 * @param {string} [logData.source]     — record source (WEB_APP, QR_ADMIN_ENTRY, etc.)
 * @param {string} [logData.details]    — free-form text for additional context
 */
function writeAuditLog(logData) {
  try {
    var logId   = generateId('LOG');
    var ts      = getCurrentTimestamp();
    var row = [
      logId,
      ts,
      logData.adminId    || '',
      logData.action     || '',
      logData.studentId  || '',
      logData.activityId || '',
      logData.oldValue   || '',
      logData.newValue   || '',
      logData.source     || '',
      logData.details    || '',
    ];
    appendRow(CONFIG.SHEETS.AUDIT_LOG, row);
  } catch (e) {
    // Never throw — audit logging must not break the parent operation
    console.error('AuditService.writeAuditLog error: ' + e.message);
  }
}

/**
 * Returns recent audit log entries.
 * @param {number} [limit=100] — maximum number of rows to return (most recent first)
 * @returns {Object[]}
 */
function getAuditLog(limit) {
  limit = limit || 100;
  var rows = getAllRows(CONFIG.SHEETS.AUDIT_LOG);
  // Most-recent first
  rows.sort(function(a, b) {
    return String(b.TIMESTAMP).localeCompare(String(a.TIMESTAMP));
  });
  return rows.slice(0, limit);
}

/**
 * Searches audit log entries by studentId, action, or adminId.
 * @param {Object} filters — { studentId, action, adminId, source, dateFrom, dateTo }
 * @param {number} [limit=100]
 * @returns {Object[]}
 */
function searchAuditLog(filters, limit) {
  filters = filters || {};
  limit   = limit   || 100;

  var rows = getAllRows(CONFIG.SHEETS.AUDIT_LOG);

  if (filters.studentId) {
    var n = normalizeStudentId(filters.studentId);
    rows = rows.filter(function(r) { return normalizeStudentId(r.STUDENT_ID) === n; });
  }
  if (filters.action) {
    rows = rows.filter(function(r) { return String(r.ACTION).toUpperCase() === String(filters.action).toUpperCase(); });
  }
  if (filters.adminId) {
    rows = rows.filter(function(r) { return String(r.ADMIN_ID).toUpperCase() === String(filters.adminId).toUpperCase(); });
  }
  if (filters.source) {
    rows = rows.filter(function(r) { return String(r.SOURCE).toUpperCase() === String(filters.source).toUpperCase(); });
  }
  if (filters.dateFrom) {
    rows = rows.filter(function(r) { return String(r.TIMESTAMP) >= String(filters.dateFrom); });
  }
  if (filters.dateTo) {
    rows = rows.filter(function(r) { return String(r.TIMESTAMP) <= String(filters.dateTo); });
  }

  rows.sort(function(a, b) { return String(b.TIMESTAMP).localeCompare(String(a.TIMESTAMP)); });
  return rows.slice(0, limit);
}

// ─────────────────────────────────────────────────────────────
// Client-callable wrappers
// ─────────────────────────────────────────────────────────────

function clientGetAuditLog(limit) {
  return successResponse('Audit log loaded.', getAuditLog(limit));
}

function clientSearchAuditLog(filters, limit) {
  return successResponse('Audit log search results.', searchAuditLog(filters, limit));
}
