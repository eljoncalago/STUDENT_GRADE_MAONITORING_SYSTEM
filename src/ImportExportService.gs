// ============================================================
// ImportExportService.gs — Student Import Template & Score Sheet Export
// Phase 2 (student templates) + Phase 4 (score templates)
// ============================================================

// ─────────────────────────────────────────────────────────────
// Student Import Template Generator
// ─────────────────────────────────────────────────────────────

/**
 * Creates a blank Google Sheets student import template and returns its URL.
 * The template has proper headers and an INSTRUCTIONS sheet.
 * @param {string} [adminId]
 * @returns {{ success, data: { url, fileId } }}
 */
function generateStudentImportTemplate(adminId) {
  var label  = 'Student_Import_Template_' + Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyyMMdd_HHmm');
  var ss     = SpreadsheetApp.create(label);
  var fileId = ss.getId();

  // ── Main data sheet ───────────────────────────────────────
  var dataSheet = ss.getActiveSheet();
  dataSheet.setName('STUDENTS');

  var headers = ['STUDENT_ID', 'THAI_NAME', 'ENGLISH_NAME', 'GRADE_LEVEL', 'SECTION_NUMBER', 'CLASS_NUMBER'];
  dataSheet.getRange(1, 1, 1, headers.length).setValues([headers]);

  // Format header row
  var headerRange = dataSheet.getRange(1, 1, 1, headers.length);
  headerRange.setFontWeight('bold');
  headerRange.setBackground('#4a4a9c');
  headerRange.setFontColor('#ffffff');

  // Freeze header row
  dataSheet.setFrozenRows(1);

  // Set column widths
  dataSheet.setColumnWidth(1, 140); // STUDENT_ID
  dataSheet.setColumnWidth(2, 200); // THAI_NAME
  dataSheet.setColumnWidth(3, 200); // ENGLISH_NAME
  dataSheet.setColumnWidth(4, 110); // GRADE_LEVEL
  dataSheet.setColumnWidth(5, 130); // SECTION_NUMBER
  dataSheet.setColumnWidth(6, 120); // CLASS_NUMBER

  // Add GRADE_LEVEL dropdown validation for rows 2-1001
  var gradeRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['M1', 'M2', 'M3', 'M4', 'M5', 'M6'])
    .setAllowInvalid(false)
    .build();
  dataSheet.getRange(2, 4, 1000, 1).setDataValidation(gradeRule);

  // ── Instructions sheet ───────────────────────────────────
  var instSheet = ss.insertSheet('INSTRUCTIONS');
  var instData  = [
    ['Student Import Instructions', ''],
    ['', ''],
    ['Column',           'Description & Rules'],
    ['STUDENT_ID',       'Required. Unique student identifier. Spaces are automatically removed. e.g. "12345678"'],
    ['THAI_NAME',        'Required. Student\'s full Thai name.'],
    ['ENGLISH_NAME',     'Required. Student\'s full English name.'],
    ['GRADE_LEVEL',      'Required. Must be one of: M1, M2, M3, M4, M5, M6'],
    ['SECTION_NUMBER',   'Required. Must be a positive integer (e.g. 1, 2, 3)'],
    ['CLASS_NUMBER',     'Required. Must be a positive integer (e.g. 1, 2, ... 40)'],
    ['', ''],
    ['Important Rules:', ''],
    ['1.',  'Do NOT modify or rename the column headers in row 1.'],
    ['2.',  'Spaces in STUDENT_ID are automatically removed when imported.'],
    ['3.',  'STUDENT_ID must be unique across all students.'],
    ['4.',  'Completely blank rows are ignored automatically.'],
    ['5.',  'SECTION_NUMBER and CLASS_NUMBER must be numeric whole numbers.'],
    ['6.',  'Share this file with the system account before uploading.'],
  ];

  instSheet.getRange(1, 1, instData.length, 2).setValues(instData);
  instSheet.getRange(1, 1, 1, 2).setFontWeight('bold').setFontSize(14);
  instSheet.getRange(3, 1, 1, 2).setFontWeight('bold').setBackground('#e8eaf6');
  instSheet.setColumnWidth(1, 160);
  instSheet.setColumnWidth(2, 500);

  writeAuditLog({
    adminId: adminId || 'ADMIN',
    action:  'STUDENT_TEMPLATE_GENERATED',
    source:  'WEB_APP',
    details: 'Student import template created: ' + label,
  });

  return successResponse('Student import template created.', {
    url:    'https://docs.google.com/spreadsheets/d/' + fileId,
    fileId: fileId,
    label:  label,
  });
}

// ─────────────────────────────────────────────────────────────
// Activity Score Template Generator
// ─────────────────────────────────────────────────────────────

/**
 * Generates a score entry Google Sheet for a specific activity + section.
 * Includes a protected METADATA sheet so the upload system can identify it.
 *
 * @param {string} activityId
 * @param {string} gradeLevel
 * @param {number|string} sectionNumber
 * @param {string} [adminId]
 * @returns {{ success, data: { url, fileId } }}
 */
function generateActivityScoreTemplate(activityId, gradeLevel, sectionNumber, adminId) {
  // Validate activity
  var activity = getActivityById(activityId);
  if (!activity) return errorResponse('Activity not found: ' + activityId, ERROR_CODES.ACTIVITY_NOT_FOUND);
  if (String(activity.IS_ACTIVE).toUpperCase() !== 'TRUE' && activity.IS_ACTIVE !== true) {
    return errorResponse('Activity is inactive.', ERROR_CODES.ACTIVITY_INACTIVE);
  }

  // Validate section
  var secResult = validateSectionNumber(sectionNumber);
  if (!secResult.valid) return errorResponse(secResult.error, ERROR_CODES.INVALID_SECTION);

  // Validate grade level
  var gradeResult = validateGradeLevel(gradeLevel);
  if (!gradeResult.valid) return errorResponse(gradeResult.error, ERROR_CODES.INVALID_GRADE_LEVEL);

  // Get students for this section
  var students = getStudents({
    gradeLevel:    gradeResult.value,
    sectionNumber: secResult.value,
    status:        'ACTIVE',
  });

  // Sort by CLASS_NUMBER numerically
  students.sort(function(a, b) { return Number(a.CLASS_NUMBER) - Number(b.CLASS_NUMBER); });

  // Get term name
  var term = getTermById(activity.TERM_ID);
  var termName = term ? String(term.TERM_NAME) : String(activity.TERM_ID);

  var label = 'Score_' + gradeResult.value + '_Sec' + secResult.value + '_' + String(activity.ACTIVITY_NAME).replace(/[^a-zA-Z0-9]/g, '_').substring(0, 30)
            + '_' + Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyyMMdd_HHmm');

  var ss     = SpreadsheetApp.create(label);
  var fileId = ss.getId();

  // ── Scores data sheet ────────────────────────────────────
  var dataSheet = ss.getActiveSheet();
  dataSheet.setName('SCORES');

  var headers = ['STUDENT_ID', 'THAI_NAME', 'ENGLISH_NAME', 'GRADE_LEVEL', 'SECTION_NUMBER', 'CLASS_NUMBER', 'RAW_SCORE'];
  dataSheet.getRange(1, 1, 1, headers.length).setValues([headers]);

  // Header formatting
  var headerRange = dataSheet.getRange(1, 1, 1, headers.length);
  headerRange.setFontWeight('bold');
  headerRange.setBackground('#1a237e');
  headerRange.setFontColor('#ffffff');
  dataSheet.setFrozenRows(1);

  // Info row 0 — Activity info
  dataSheet.insertRowBefore(1);
  var infoValues = [
    'Activity: ' + activity.ACTIVITY_NAME,
    'Term: ' + termName,
    'Grade: ' + gradeResult.value,
    'Section: ' + secResult.value,
    'Max Score: ' + activity.MAX_SCORE,
    'Total Students: ' + students.length,
    '',
  ];
  dataSheet.getRange(1, 1, 1, infoValues.length).setValues([infoValues]);
  dataSheet.getRange(1, 1, 1, infoValues.length).setBackground('#e8eaf6').setFontWeight('bold');

  // Re-get header range (now row 2)
  var headerRange2 = dataSheet.getRange(2, 1, 1, headers.length);
  headerRange2.setFontWeight('bold');
  headerRange2.setBackground('#1a237e');
  headerRange2.setFontColor('#ffffff');
  dataSheet.setFrozenRows(2);

  // Fill student rows (starting at row 3)
  if (students.length > 0) {
    var studentRows = students.map(function(s) {
      return [
        normalizeStudentId(s.STUDENT_ID),
        s.THAI_NAME,
        s.ENGLISH_NAME,
        s.GRADE_LEVEL,
        s.SECTION_NUMBER,
        s.CLASS_NUMBER,
        '', // RAW_SCORE — to be filled by administrator
      ];
    });
    dataSheet.getRange(3, 1, studentRows.length, headers.length).setValues(studentRows);

    // Mark ID/name columns as DO NOT EDIT (light gray)
    var identCols = dataSheet.getRange(3, 1, students.length, 6);
    identCols.setBackground('#f5f5f5');
    identCols.setFontColor('#757575');
    identCols.setNote('DO NOT EDIT — System identifiers');

    // RAW_SCORE column: white, editable, with score validation
    var scoreRange = dataSheet.getRange(3, 7, students.length, 1);
    scoreRange.setBackground('#fffde7'); // yellow highlight
    var maxScore   = Number(activity.MAX_SCORE);
    var scoreRule  = SpreadsheetApp.newDataValidation()
      .requireNumberBetween(0, maxScore)
      .setHelpText('Enter a score between 0 and ' + maxScore + '. Leave blank if score is missing.')
      .setAllowInvalid(true) // allow blank
      .build();
    scoreRange.setDataValidation(scoreRule);
  }

  // Column widths
  dataSheet.setColumnWidth(1, 140);
  dataSheet.setColumnWidth(2, 200);
  dataSheet.setColumnWidth(3, 200);
  dataSheet.setColumnWidth(4, 90);
  dataSheet.setColumnWidth(5, 100);
  dataSheet.setColumnWidth(6, 100);
  dataSheet.setColumnWidth(7, 120);

  // ── METADATA sheet (used by upload system) ─────────────
  var metaSheet = ss.insertSheet('METADATA');
  var templateVersion = getSetting('SCORE_TEMPLATE_VERSION', '1.0');
  var ts = getCurrentTimestamp();

  var metaValues = [
    ['TEMPLATE_TYPE',    'ACTIVITY_SCORE_UPLOAD'],
    ['ACTIVITY_ID',      activityId],
    ['ACTIVITY_NAME',    activity.ACTIVITY_NAME],
    ['TERM_ID',          activity.TERM_ID],
    ['TERM_NAME',        termName],
    ['GRADE_LEVEL',      gradeResult.value],
    ['SECTION_NUMBER',   secResult.value],
    ['MAX_SCORE',        activity.MAX_SCORE],
    ['GENERATED_AT',     ts],
    ['TEMPLATE_VERSION', templateVersion],
  ];
  metaSheet.getRange(1, 1, metaValues.length, 2).setValues(metaValues);
  metaSheet.getRange(1, 1, metaValues.length, 1).setFontWeight('bold');

  // Protect METADATA sheet from editing
  try {
    var metaProt = metaSheet.protect().setDescription('Do not edit metadata');
    metaProt.setWarningOnly(true);
  } catch(e) { /* permissions may vary */ }

  writeAuditLog({
    adminId:    adminId || 'ADMIN',
    action:     'SCORE_TEMPLATE_GENERATED',
    activityId: activityId,
    source:     'WEB_APP',
    details:    'Score template generated: ' + label + ' (' + students.length + ' students)',
  });

  return successResponse('Score template created.', {
    url:      'https://docs.google.com/spreadsheets/d/' + fileId,
    fileId:   fileId,
    label:    label,
    students: students.length,
  });
}

// ─────────────────────────────────────────────────────────────
// Client-callable wrappers
// ─────────────────────────────────────────────────────────────

function clientGenerateStudentTemplate() {
  return generateStudentImportTemplate('ADMIN');
}

function clientGenerateScoreTemplate(data) {
  return generateActivityScoreTemplate(data.activityId, data.gradeLevel, data.sectionNumber, 'ADMIN');
}
