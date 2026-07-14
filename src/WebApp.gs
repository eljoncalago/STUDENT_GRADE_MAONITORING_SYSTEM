// ============================================================
// WebApp.gs — Google Apps Script Web Application Entry Point
// ============================================================

/**
 * Main entry point. Routes to admin pages, QR pages, or JSON APIs.
 */
function doGet(e) {
  var params = e && e.parameter ? e.parameter : {};

  // QR / Mobile student page
  if (params.action === 'student' && params.token) {
    return serveQRStudentPage(params.token);
  }

  // JSON API (GET-based)
  if (params.api) {
    return handleApiRequest(params);
  }

  // Main admin app
  var page = params.page || 'dashboard';
  return serveAdminPage(page);
}

function doPost(e) {
  try {
    var body   = JSON.parse(e.postData.contents);
    var action = body.action;
    if (!action) {
      return jsonOutput(errorResponse('Missing action parameter.', 'MISSING_ACTION'));
    }
    // Real HTTP POST callers need a ContentService.TextOutput body.
    return jsonOutput(dispatchAction(action, body));
  } catch (err) {
    return jsonOutput(errorResponse('Server error: ' + err.message, ERROR_CODES.UNKNOWN_ERROR));
  }
}

// ============================================================
// Page Serving
// ============================================================

function serveAdminPage(page) {
  if (!PAGE_FILE_MAP[page]) page = 'dashboard';

  var template       = HtmlService.createTemplateFromFile('Index');
  template.activePage  = page;
  template.schoolName  = getSetting('SCHOOL_NAME', 'Student Grading System');
  template.academicYear = getSetting('ACADEMIC_YEAR', '2025');

  return template.evaluate()
    .setTitle(getSetting('SCHOOL_NAME', 'Student Grading System') + ' — Admin')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function serveQRStudentPage(token) {
  var tokenData = findRowByColumn(CONFIG.SHEETS.QR_TOKENS, 'TOKEN', token);
  if (!tokenData) {
    return serveErrorPage('Invalid QR code. This QR code does not exist.');
  }
  if (String(tokenData.IS_ACTIVE).toUpperCase() !== 'TRUE' && tokenData.IS_ACTIVE !== true) {
    return serveErrorPage('This QR code has been deactivated.');
  }
  if (tokenData.EXPIRES_AT && new Date(tokenData.EXPIRES_AT) < new Date()) {
    return serveErrorPage('This QR code has expired. Please request a new one.');
  }

  var template       = HtmlService.createTemplateFromFile('StudentQRView');
  template.qrToken   = token;
  template.studentId = normalizeStudentId(tokenData.STUDENT_ID);

  return template.evaluate()
    .setTitle('Student Record')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function serveErrorPage(message) {
  var html = '<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<style>body{font-family:sans-serif;display:flex;justify-content:center;align-items:center;min-height:100vh;margin:0;background:#f8f9fa;}'
    + '.card{background:#fff;border-radius:16px;padding:40px;max-width:360px;text-align:center;box-shadow:0 4px 24px rgba(0,0,0,.12);}'
    + '.icon{font-size:48px;margin-bottom:16px;} h2{color:#1e293b;margin:0 0 12px;} p{color:#64748b;line-height:1.5;}</style>'
    + '</head><body><div class="card"><div class="icon">⚠️</div>'
    + '<h2>Access Error</h2><p>' + message + '</p></div></body></html>';
  return HtmlService.createHtmlOutput(html)
    .setTitle('Error')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function include(filename) {
  return HtmlService.createTemplateFromFile(filename).evaluate().getContent();
}

// ============================================================
// Action Dispatch — ALL server functions callable from HTML
// ============================================================
//
// IMPORTANT: `dispatchAction` returns a PLAIN JavaScript object.
// It must be called directly via `google.script.run.dispatchAction(...)`
// from client-side code (see Scripts.html's `serverCall`).
//
// `google.script.run` can only marshal plain objects/primitives back
// to the browser. It CANNOT return service objects such as
// ContentService.TextOutput or HtmlOutput. The previous version of
// this file only exposed `routePostAction`, which wrapped every
// result in `jsonOutput(...)` (a TextOutput) — that made every
// single google.script.run call in the app fail, including the
// dashboard's `getDashboardStats` / `validateTermWeights` / `getAdmins`
// calls. `routePostAction` (below) still exists and still returns a
// TextOutput, but it is now reserved for real HTTP doPost() requests.

/**
 * Maps a nav "page" key to the HTML file that renders its content.
 * Shared by the initial server-rendered load (serveAdminPage) and
 * the client-side SPA navigation (getPageHtml).
 */
var PAGE_FILE_MAP = {
  dashboard:  'Dashboard',
  students:   'Students',
  terms:      'Activities',
  activities: 'Activities',
  scores:     'Scores',
  import:     'ImportExport',
  reports:    'Reports',
  print:      'PrintReports',
  settings:   'Settings',
  audit:      'AuditLog'
};

/**
 * Returns the rendered HTML fragment for a given page, for client-side
 * navigation (see Scripts.html's `navigate()`).
 *
 * IMPORTANT: this app runs inside a sandboxed iframe on a different
 * origin than the outer script.google.com page, so client-side JS can
 * never reliably navigate to "the app's own URL" (google.script.host.origin
 * returns script.google.com's bare origin, not this deployment's /exec
 * URL — trying to navigate there just kicks the user out to Google's
 * generic script.google.com page). Instead of a full page navigation,
 * we fetch the target page's HTML from the server and swap it into the
 * current page in place. No cross-origin frame access is ever needed.
 */
function getPageHtml(page) {
  var file = PAGE_FILE_MAP[page];
  if (!file) { page = 'dashboard'; file = PAGE_FILE_MAP.dashboard; }
  var html = HtmlService.createTemplateFromFile(file).evaluate().getContent();
  return successResponse('Page loaded.', { page: page, html: html });
}

function dispatchAction(action, body) {
  var handlers = {
    // ── System ──────────────────────────────────────────────
    'initSystem':           function() { return initializeSystem(); },
    'getSettings':          function() { return clientGetSettings(); },
    'setSetting':           function() { return clientSetSetting(body.key, body.value); },
    'getPageHtml':          function() { return getPageHtml(body.page); },

    // ── Dashboard ───────────────────────────────────────────
    'getDashboardStats':    function() { return clientGetDashboardStats(); },

    // ── Students ────────────────────────────────────────────
    'getStudents':          function() { return clientGetStudents(body.filters); },
    'getStudentById':       function() { return clientGetStudentById(body.studentId); },
    'createStudent':        function() { return clientCreateStudent(body); },
    'updateStudent':        function() { return clientUpdateStudent(body); },
    'deactivateStudent':    function() { return clientDeactivateStudent(body.studentId); },
    'reactivateStudent':    function() { return clientReactivateStudent(body.studentId); },

    // ── Student Import ──────────────────────────────────────
    'importStudentsPreview':  function() { return clientImportStudentsPreview(body.fileId, body.mode); },
    'confirmStudentImport':   function() { return clientConfirmStudentImport(body.previewRows, body.mode); },
    'generateStudentTemplate': function() { return clientGenerateStudentTemplate(); },

    // ── Grading Terms ───────────────────────────────────────
    'getTerms':             function() { return clientGetTerms(); },
    'createTerm':           function() { return clientCreateTerm(body); },
    'updateTerm':           function() { return clientUpdateTerm(body); },
    'validateTermWeights':  function() { return clientValidateTermWeights(); },

    // ── Activities ──────────────────────────────────────────
    'getActivities':        function() { return clientGetActivities(body.termId); },
    'createActivity':       function() { return clientCreateActivity(body); },
    'updateActivity':       function() { return clientUpdateActivity(body); },

    // ── Scores ──────────────────────────────────────────────
    'getAllScores':          function() { return clientGetAllScores(body.filters); },
    'getScore':             function() { return clientGetScore(body.studentId, body.activityId); },
    'saveScore':            function() { return clientSaveScore(body); },
    'bulkScorePreview':     function() { return clientBulkScorePreview(body.fileId); },
    'confirmBulkScoreImport': function() { return clientConfirmBulkScoreImport(body.activityId, body.previewRows); },
    'generateScoreTemplate':  function() { return clientGenerateScoreTemplate(body); },

    // ── Grade Calculations ──────────────────────────────────
    'getStudentGrade':      function() { return clientGetStudentGrade(body.studentId, body.mode); },
    'getStudentGrades':     function() { return clientGetStudentGrades(body.filters); },

    // ── Reports ─────────────────────────────────────────────
    'generateSectionReport':    function() { return clientGenerateSectionReport(body); },
    'generateGradeLevelReport': function() { return clientGenerateGradeLevelReport(body); },
    'searchStudentReport':      function() { return clientSearchStudentReport(body); },
    'getPassFailReport':         function() { return clientGetPassFailReport(body); },

    // ── Print ───────────────────────────────────────────────
    'previewPrintData':     function() { return clientPreviewPrintData(body.gradeLevel, body.sectionNumber); },
    'generatePrintReport':  function() { return clientGeneratePrintReport(body); },
    'getPrintStudentData':  function() { return clientGetPrintStudentData(body.studentId); },

    // ── QR Tokens ───────────────────────────────────────────
    'generateQRToken':      function() { return clientGenerateQRToken(body.studentId); },
    'getQRStudentData':     function() { return clientGetQRStudentData(body.token); },
    'getStudentTokens':     function() { return clientGetStudentTokens(body.studentId); },
    'deactivateToken':      function() { return clientDeactivateToken(body.tokenId); },

    // ── Authentication ──────────────────────────────────────
    'verifyAdminPasscode':  function() { return clientVerifyAdminPasscode(body); },
    'validateAdminSession': function() { return clientValidateAdminSession(body.sessionToken); },
    'clearAdminSession':    function() { return clientClearAdminSession(body.sessionToken); },
    'recordQRStudentScore': function() { return clientRecordQRStudentScore(body); },
    'getQRTermsAndActivities': function() { return clientGetQRTermsAndActivities(body); },
    'getAdmins':            function() { return clientGetAdmins(); },
    'createAdmin':          function() { return clientCreateAdmin(body); },
    'setupFirstAdmin':      function() { return clientSetupFirstAdmin(body); },
    'changeAdminPasscode':  function() { return clientChangeAdminPasscode(body); },

    // ── Audit ───────────────────────────────────────────────
    'getAuditLog':          function() { return clientGetAuditLog(body.limit); },
  };

  var handler = handlers[action];
  if (!handler) {
    return errorResponse('Unknown action: ' + action, 'UNKNOWN_ACTION');
  }
  try {
    return handler();
  } catch (e) {
    return errorResponse(e.message, ERROR_CODES.UNKNOWN_ERROR);
  }
}

/**
 * Kept for real HTTP doPost() requests only (e.g. external API
 * consumers posting JSON directly to the deployed web app URL).
 * Do NOT call this from google.script.run on the client — it
 * returns a ContentService.TextOutput, which cannot be serialized
 * back across the google.script.run boundary. Use
 * `google.script.run.dispatchAction(action, body)` instead.
 */
function routePostAction(action, body) {
  return jsonOutput(dispatchAction(action, body));
}

// ============================================================
// GET API Router
// ============================================================

function handleApiRequest(params) {
  try {
    switch (params.api) {
      case 'settings':    return jsonOutput(clientGetSettings());
      case 'terms':       return jsonOutput(clientGetTerms());
      case 'activities':  return jsonOutput(clientGetActivities(params.termId));
      case 'students':    return jsonOutput(clientGetStudents({ gradeLevel: params.gradeLevel, sectionNumber: params.sectionNumber, search: params.search }));
      case 'dashboard':   return jsonOutput(clientGetDashboardStats());
      case 'audit':       return jsonOutput(clientGetAuditLog(params.limit ? Number(params.limit) : 50));
      case 'qrData':      return jsonOutput(clientGetQRStudentData(params.token));
      default:            return jsonOutput(errorResponse('Unknown API endpoint: ' + params.api, 'UNKNOWN_API'));
    }
  } catch (e) {
    return jsonOutput(errorResponse(e.message, ERROR_CODES.UNKNOWN_ERROR));
  }
}

// ============================================================
// Settings Client Functions
// ============================================================

function clientGetSettings() {
  var settings = getAllSettings();
  return successResponse('Settings loaded.', settings);
}

function clientSetSetting(key, value) {
  if (!key) return errorResponse('Setting key is required.', ERROR_CODES.MISSING_REQUIRED_FIELD);
  setSetting(key, value);
  return successResponse('Setting saved.');
}
