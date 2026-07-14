// ============================================================
// PrintService.gs — Google Sheets Print Template Integration
// Full report-card fill: student info, per-activity breakdowns for
// every term/section, weighted equivalents, PASS/FAIL remarks,
// score summary, and cumulative semester stages — two students per
// printed page. See CONFIG.PRINT_REPORT_CARD for the cell map.
// ============================================================

var PRINT_INPUT_BG    = '#FFF9C4'; // light yellow — raw inputs (names, scores, weights)
var PRINT_FORMULA_BG  = '#D6EAF8'; // light blue   — computed cells (totals, equivalents, remarks, summaries)

/**
 * Generates student print data for a section or grade level.
 * Returns student pairs ready to be inserted into the print template.
 *
 * @param {string}   gradeLevel
 * @param {string}   [sectionNumber] — if omitted, returns whole grade level
 * @returns {{ success, data: { pairs, studentCount, pageCount } }}
 */
function generatePrintData(gradeLevel, sectionNumber) {
  var filters = { gradeLevel: gradeLevel, status: 'ACTIVE' };
  if (sectionNumber !== undefined && sectionNumber !== '') {
    filters.sectionNumber = sectionNumber;
  }

  var students = getStudents(filters);

  // Sort by section ASC then class number ASC
  students.sort(function(a, b) {
    var sec = Number(a.SECTION_NUMBER) - Number(b.SECTION_NUMBER);
    return sec !== 0 ? sec : Number(a.CLASS_NUMBER) - Number(b.CLASS_NUMBER);
  });

  if (students.length === 0) {
    return errorResponse('No active students found for the selected criteria.', 'NO_STUDENTS');
  }

  // Calculate grades for all students in one batch
  var grades   = calculateStudentsGrades(students, 'STRICT');
  var gradesMap = {};
  grades.forEach(function(g) { gradesMap[g.studentId] = g; });

  // Get QR tokens for all students
  var allTokens = getAllRows(CONFIG.SHEETS.QR_TOKENS);
  var tokensMap = {};
  var now = new Date();
  allTokens.forEach(function(t) {
    if ((String(t.IS_ACTIVE).toUpperCase() === 'TRUE' || t.IS_ACTIVE === true)
        && !(t.EXPIRES_AT && new Date(t.EXPIRES_AT) < now)) {
      var sid = normalizeStudentId(t.STUDENT_ID);
      if (!tokensMap[sid]) tokensMap[sid] = t.TOKEN;
    }
  });

  var appUrl = ScriptApp.getService().getUrl();

  // Build enriched student records
  var enriched = students.map(function(stu) {
    var sid   = normalizeStudentId(stu.STUDENT_ID);
    var grade = gradesMap[sid] || { overallWeightedScore: null, overallStatus: null };
    var token = tokensMap[sid] || null;
    var qrUrl = token ? (appUrl + '?action=student&token=' + token) : null;

    return {
      studentId:     sid,
      thaiName:      stu.THAI_NAME,
      englishName:   stu.ENGLISH_NAME,
      gradeLevel:    stu.GRADE_LEVEL,
      sectionNumber: stu.SECTION_NUMBER,
      classNumber:   stu.CLASS_NUMBER,
      overallScore:  grade.overallWeightedScore !== null ? Math.round(grade.overallWeightedScore * 10) / 10 : null,
      overallStatus: grade.overallStatus || '—',
      qrUrl:         qrUrl,
      token:         token,
    };
  });

  // Pair students: [student1, student2] per page
  var pairs = [];
  for (var i = 0; i < enriched.length; i += 2) {
    pairs.push({
      student1: enriched[i],
      student2: enriched[i + 1] || null, // null = blank second slot (odd count)
      pageNum:  Math.floor(i / 2) + 1,
    });
  }

  return successResponse('Print data ready.', {
    pairs:        pairs,
    studentCount: enriched.length,
    pageCount:    pairs.length,
    gradeLevel:   gradeLevel,
    sectionNumber: sectionNumber || 'All',
  });
}

/**
 * Generates a full report-card print in a Google Sheet using the
 * configured template. Creates a COPY of the master template, fills
 * in student data, activity/term breakdowns, weighted formulas, and
 * PASS/FAIL remarks — and returns the URL of the generated
 * spreadsheet. The master template is never modified.
 *
 * @param {string} gradeLevel
 * @param {string} [sectionNumber]
 * @param {string} [adminId]
 * @returns {{ success, data: { spreadsheetUrl, spreadsheetId, studentCount, pageCount, warnings } }}
 */
function generatePrintReport(gradeLevel, sectionNumber, adminId) {
  var templateId   = getSetting('PRINT_TEMPLATE_SPREADSHEET_ID', '');
  var templateName = getSetting('PRINT_TEMPLATE_SHEET_NAME', 'PRINT_TEMPLATE');

  if (!templateId) {
    return errorResponse(
      'No print template configured. Please set the PRINT_TEMPLATE_SPREADSHEET_ID in Settings.',
      'TEMPLATE_NOT_CONFIGURED'
    );
  }

  var printDataResult = generatePrintData(gradeLevel, sectionNumber);
  if (!printDataResult.success) return printDataResult;

  var printData = printDataResult.data;
  var pairs     = printData.pairs;

  var templateSS;
  try {
    templateSS = SpreadsheetApp.openById(templateId);
  } catch (e) {
    return errorResponse('Cannot open print template: ' + e.message + '. Check PRINT_TEMPLATE_SPREADSHEET_ID in Settings.', 'TEMPLATE_NOT_FOUND');
  }

  var templateSheet = templateSS.getSheetByName(templateName);
  if (!templateSheet) {
    return errorResponse('Template sheet "' + templateName + '" not found in the template spreadsheet.', 'TEMPLATE_SHEET_NOT_FOUND');
  }

  // Create a new output spreadsheet (NEVER overwrite the master template)
  var label = 'Print_' + gradeLevel + (sectionNumber ? '_Sec' + sectionNumber : '') + '_' + Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyyMMdd_HHmm');
  var outputSS = SpreadsheetApp.create(label);
  var outputId = outputSS.getId();

  // Load term/activity/score data once for the whole batch.
  var reportData = _buildReportCardData();
  var appUrl = ScriptApp.getService().getUrl();
  var warnings = [];

  pairs.forEach(function(pair, idx) {
    // Copy the template sheet to the output spreadsheet
    var pageName = 'Page' + pair.pageNum;
    var copiedSheet;

    if (idx === 0) {
      // First page: rename the default Sheet1
      copiedSheet = outputSS.getSheets()[0];
      templateSheet.copyTo(outputSS);
      var firstCopy = outputSS.getSheets()[outputSS.getSheets().length - 1];
      copiedSheet.setName('_delete_me');
      firstCopy.setName(pageName);
      outputSS.deleteSheet(copiedSheet);
      copiedSheet = outputSS.getSheetByName(pageName);
    } else {
      var temp = templateSheet.copyTo(outputSS);
      temp.setName(pageName);
      copiedSheet = temp;
    }

    _fillReportCardBlock(copiedSheet, CONFIG.PRINT_REPORT_CARD.INFO.S1, CONFIG.PRINT_REPORT_CARD.SUMMARY.S1, CONFIG.PRINT_REPORT_CARD.SEMESTER.S1, 'S1', pair.student1, reportData, appUrl, warnings);
    _fillReportCardBlock(copiedSheet, CONFIG.PRINT_REPORT_CARD.INFO.S2, CONFIG.PRINT_REPORT_CARD.SUMMARY.S2, CONFIG.PRINT_REPORT_CARD.SEMESTER.S2, 'S2', pair.student2, reportData, appUrl, warnings);
  });

  writeAuditLog({
    adminId: adminId || 'ADMIN',
    action:  'PDF_GENERATED',
    source:  'WEB_APP',
    details: 'Report card print generated for ' + gradeLevel + (sectionNumber ? ' Sec ' + sectionNumber : '') + '. Students: ' + printData.studentCount + ', Pages: ' + printData.pageCount,
  });

  var outputUrl = 'https://docs.google.com/spreadsheets/d/' + outputId;

  return successResponse('Print report created successfully.', {
    spreadsheetUrl: outputUrl,
    spreadsheetId:  outputId,
    studentCount:   printData.studentCount,
    pageCount:      printData.pageCount,
    label:          label,
    warnings:       warnings,
  });
}

// ─────────────────────────────────────────────────────────────
// Report-card data loading (once per batch)
// ─────────────────────────────────────────────────────────────

/**
 * Loads terms (grouped by TERM_ORDER) and active activities (grouped
 * by TERM_ORDER, sorted by ACTIVITY_ORDER) plus a student|activity
 * score lookup map, all in one pass — shared across every page in
 * the batch.
 */
function _buildReportCardData() {
  var terms = getAllRows(CONFIG.SHEETS.GRADING_TERMS);
  var termsByOrder = {};
  var termIdToOrder = {};
  terms.forEach(function(t) {
    var order = Number(t.TERM_ORDER);
    termsByOrder[order] = t;
    termIdToOrder[String(t.TERM_ID)] = order;
  });

  var allActivities = getAllRows(CONFIG.SHEETS.ACTIVITIES).filter(function(a) {
    return String(a.IS_ACTIVE).toUpperCase() === 'TRUE' || a.IS_ACTIVE === true;
  });
  var activitiesByOrder = {};
  allActivities.forEach(function(a) {
    var order = termIdToOrder[String(a.TERM_ID)];
    if (order === undefined) return;
    if (!activitiesByOrder[order]) activitiesByOrder[order] = [];
    activitiesByOrder[order].push(a);
  });
  Object.keys(activitiesByOrder).forEach(function(order) {
    activitiesByOrder[order].sort(function(a, b) { return Number(a.ACTIVITY_ORDER) - Number(b.ACTIVITY_ORDER); });
  });

  var scoresMap = buildScoresByStudentAndActivity();

  return {
    termsByOrder:      termsByOrder,
    activitiesByOrder: activitiesByOrder,
    scoresMap:         scoresMap,
  };
}

// ─────────────────────────────────────────────────────────────
// Filling one student's block (2 blocks per page: S1, S2)
// ─────────────────────────────────────────────────────────────

function _fillReportCardBlock(sheet, infoCells, summaryCells, semesterCells, whichStudent, student, reportData, appUrl, warnings) {
  if (!student) {
    _clearReportCardBlock(sheet, infoCells, summaryCells, semesterCells);
    return;
  }

  // ── Student info ──────────────────────────────────────────
  _setCellSafe(sheet, infoCells.ID, student.studentId);
  _setCellSafe(sheet, infoCells.THAI_NAME, student.thaiName);
  _setCellSafe(sheet, infoCells.ENGLISH_NAME, student.englishName);
  _setCellSafe(sheet, infoCells.YEAR_SECTION, String(student.gradeLevel || '') + '/' + String(student.sectionNumber || ''));
  _setCellSafe(sheet, infoCells.CLASS_NUMBER, student.classNumber);
  _setBg(sheet, infoCells.ID, PRINT_INPUT_BG);
  _setBg(sheet, infoCells.THAI_NAME, PRINT_INPUT_BG);
  _setBg(sheet, infoCells.ENGLISH_NAME, PRINT_INPUT_BG);
  _setBg(sheet, infoCells.YEAR_SECTION, PRINT_INPUT_BG);
  _setBg(sheet, infoCells.CLASS_NUMBER, PRINT_INPUT_BG);

  if (student.qrUrl) {
    _setFormulaSafe(sheet, _topLeftCell(infoCells.QR), '=IMAGE("' + student.qrUrl + '",1)');
  } else {
    try { sheet.getRange(infoCells.QR).clearContent(); } catch (e) {}
  }

  // ── Score sections ────────────────────────────────────────
  var equivRefs = {}; // section key -> equiv cell A1 ref (for summary/semester formulas)
  CONFIG.PRINT_REPORT_CARD.SECTIONS.forEach(function(section) {
    var cells = section[whichStudent];
    var activities = [];
    section.termOrders.forEach(function(order) {
      (reportData.activitiesByOrder[order] || []).forEach(function(a) { activities.push(a); });
    });

    if (activities.length > section.maxRows) {
      warnings.push(student.studentId + ': "' + section.key + '" has ' + activities.length +
        ' activities but the template only fits ' + section.maxRows + ' — extra activities were left off the printout.');
      activities = activities.slice(0, section.maxRows);
    }

    // Activity name / raw score / perfect score rows
    for (var i = 0; i < section.maxRows; i++) {
      var row = section.startRow + i;
      var nameRange = cells.nameCol + row + ':' + cells.nameCol2 + row;
      var rawRef    = cells.rawCol + row;
      var perfectRef = cells.perfectCol + row;

      if (i < activities.length) {
        var act = activities[i];
        var key = normalizeStudentId(student.studentId) + '|' + String(act.ACTIVITY_ID);
        var scoreRow = reportData.scoresMap[key];
        var rawVal = scoreRow && scoreRow.RAW_SCORE !== '' && scoreRow.RAW_SCORE !== null && scoreRow.RAW_SCORE !== undefined
          ? Number(scoreRow.RAW_SCORE) : '';

        _setCellSafe(sheet, nameRange, act.ACTIVITY_NAME);
        _setCellSafe(sheet, rawRef, rawVal);
        _setCellSafe(sheet, perfectRef, Number(act.MAX_SCORE));
      } else {
        try { sheet.getRange(nameRange).clearContent(); } catch (e) {}
        try { sheet.getRange(rawRef).clearContent(); } catch (e) {}
        try { sheet.getRange(perfectRef).clearContent(); } catch (e) {}
      }
      _setBg(sheet, nameRange, PRINT_INPUT_BG);
      _setBg(sheet, rawRef, PRINT_INPUT_BG);
      _setBg(sheet, perfectRef, PRINT_INPUT_BG);
    }

    // Combined weight (sum of every term folded into this section, e.g. Midterm Collective = order 1 + 2)
    var weight = 0;
    section.termOrders.forEach(function(order) {
      var term = reportData.termsByOrder[order];
      if (term) weight += Number(term.WEIGHT_PERCENT) || 0;
    });
    _setCellSafe(sheet, cells.weightCell, weight);
    _setBg(sheet, cells.weightCell, PRINT_INPUT_BG);

    // Totals, equivalent score, PASS/FAIL remark — all as live formulas
    var nameRangeAll = cells.rawCol + section.startRow + ':' + cells.rawCol + (section.startRow + section.maxRows - 1);
    var perfectRangeAll = cells.perfectCol + section.startRow + ':' + cells.perfectCol + (section.startRow + section.maxRows - 1);
    _setFormulaSafe(sheet, cells.totalRawCell, '=SUM(' + nameRangeAll + ')');
    _setFormulaSafe(sheet, cells.totalPerfectCell, '=SUM(' + perfectRangeAll + ')');
    _setFormulaSafe(sheet, cells.equivCell,
      '=IFERROR(ROUND(' + cells.totalRawCell + '/' + cells.totalPerfectCell + '*100*' + cells.weightCell + '/100,2),"")');

    // Passing percent for this section = the (first) underlying term's PASSING_PERCENT
    var passingPercent = 50;
    var firstTerm = reportData.termsByOrder[section.termOrders[0]];
    if (firstTerm && firstTerm.PASSING_PERCENT !== undefined && firstTerm.PASSING_PERCENT !== '') {
      passingPercent = Number(firstTerm.PASSING_PERCENT);
    }
    _setFormulaSafe(sheet, cells.remarkCell,
      '=IF(' + cells.totalPerfectCell + '=0,"",IF(' + cells.totalRawCell + '/' + cells.totalPerfectCell + '*100>=' + passingPercent + ',"PASS","FAIL"))');

    _setBg(sheet, cells.totalRawCell, PRINT_FORMULA_BG);
    _setBg(sheet, cells.totalPerfectCell, PRINT_FORMULA_BG);
    _setBg(sheet, cells.equivCell, PRINT_FORMULA_BG);
    _setBg(sheet, cells.remarkCell, PRINT_FORMULA_BG);

    equivRefs[section.key] = cells.equivCell;
  });

  // ── Summary of scores ───────────────────────────────────────
  var s = CONFIG.PRINT_REPORT_CARD.SECTIONS;
  var midtermCollectiveEquiv = equivRefs['MIDTERM_COLLECTIVE'];
  var midtermExamEquiv       = equivRefs['MIDTERM_EXAM'];
  var finalCollectiveInitEquiv  = equivRefs['FINAL_COLLECTIVE_INITIAL'];
  var finalCollectiveFinalEquiv = equivRefs['FINAL_COLLECTIVE_FINAL'];
  var finalExamEquiv         = equivRefs['FINAL_EXAM'];

  _setFormulaSafe(sheet, _topLeftCell(summaryCells.midtermCollective), '=' + midtermCollectiveEquiv);
  _setFormulaSafe(sheet, _topLeftCell(summaryCells.midtermExam), '=' + midtermExamEquiv);
  _setFormulaSafe(sheet, _topLeftCell(summaryCells.finalCollective), '=' + finalCollectiveInitEquiv + '+' + finalCollectiveFinalEquiv);
  _setFormulaSafe(sheet, _topLeftCell(summaryCells.finalExam), '=' + finalExamEquiv);
  _setFormulaSafe(sheet, _topLeftCell(summaryCells.overall),
    '=' + _topLeftCell(summaryCells.midtermCollective) + '+' + _topLeftCell(summaryCells.midtermExam) + '+' +
    _topLeftCell(summaryCells.finalCollective) + '+' + _topLeftCell(summaryCells.finalExam));

  [summaryCells.midtermCollective, summaryCells.midtermExam, summaryCells.finalCollective, summaryCells.finalExam, summaryCells.overall]
    .forEach(function(range) { _setBg(sheet, range, PRINT_FORMULA_BG); });

  // ── Semester grade summary table (cumulative stages) ────────
  var pass1 = getSetting('PRINT_PASS_STAGE1', '50');
  var pass2 = getSetting('PRINT_PASS_STAGE2', '50');
  var pass3 = getSetting('PRINT_PASS_STAGE3', '50');
  var pass4 = getSetting('PRINT_PASS_STAGE4', '50');

  _setFormulaSafe(sheet, semesterCells.copyMidtermCollective, '=' + midtermCollectiveEquiv);
  _setFormulaSafe(sheet, semesterCells.copyMidtermExam, '=' + midtermExamEquiv);
  _setFormulaSafe(sheet, _topLeftCell(semesterCells.stage1Total),
    '=' + semesterCells.copyMidtermCollective + '+' + semesterCells.copyMidtermExam);
  _setFormulaSafe(sheet, semesterCells.stage1Remark,
    '=IF(' + _topLeftCell(semesterCells.stage1Total) + '>=' + pass1 + ',"PASS","FAIL")');

  _setFormulaSafe(sheet, semesterCells.copyFinalCollectiveInitial, '=' + finalCollectiveInitEquiv);
  _setFormulaSafe(sheet, _topLeftCell(semesterCells.stage2Total),
    '=' + _topLeftCell(semesterCells.stage1Total) + '+' + semesterCells.copyFinalCollectiveInitial);
  _setFormulaSafe(sheet, semesterCells.stage2Remark,
    '=IF(' + _topLeftCell(semesterCells.stage2Total) + '>=' + pass2 + ',"PASS","FAIL")');

  _setFormulaSafe(sheet, semesterCells.copyFinalCollectiveFinal, '=' + finalCollectiveFinalEquiv);
  _setFormulaSafe(sheet, _topLeftCell(semesterCells.stage3Total),
    '=' + _topLeftCell(semesterCells.stage2Total) + '+' + semesterCells.copyFinalCollectiveFinal);
  _setFormulaSafe(sheet, semesterCells.stage3Remark,
    '=IF(' + _topLeftCell(semesterCells.stage3Total) + '>=' + pass3 + ',"PASS","FAIL")');

  _setFormulaSafe(sheet, semesterCells.copyFinalExam, '=' + finalExamEquiv);
  _setFormulaSafe(sheet, _topLeftCell(semesterCells.stage4Total),
    '=' + _topLeftCell(semesterCells.stage3Total) + '+' + semesterCells.copyFinalExam);
  _setFormulaSafe(sheet, semesterCells.stage4Remark,
    '=IF(' + _topLeftCell(semesterCells.stage4Total) + '>=' + pass4 + ',"PASS","FAIL")');

  _setFormulaSafe(sheet, semesterCells.finalScore, '=' + _topLeftCell(semesterCells.stage4Total));

  [semesterCells.copyMidtermCollective, semesterCells.copyMidtermExam, semesterCells.stage1Total, semesterCells.stage1Remark,
   semesterCells.copyFinalCollectiveInitial, semesterCells.stage2Total, semesterCells.stage2Remark,
   semesterCells.copyFinalCollectiveFinal, semesterCells.stage3Total, semesterCells.stage3Remark,
   semesterCells.copyFinalExam, semesterCells.stage4Total, semesterCells.stage4Remark, semesterCells.finalScore]
    .forEach(function(range) { _setBg(sheet, range, PRINT_FORMULA_BG); });
}

function _clearReportCardBlock(sheet, infoCells, summaryCells, semesterCells) {
  Object.keys(infoCells).forEach(function(key) {
    try { sheet.getRange(infoCells[key]).clearContent(); } catch (e) {}
  });
  var isS1 = infoCells.ID === CONFIG.PRINT_REPORT_CARD.INFO.S1.ID;
  var whichStudent = isS1 ? 'S1' : 'S2';
  CONFIG.PRINT_REPORT_CARD.SECTIONS.forEach(function(section) {
    var cells = section[whichStudent];
    for (var i = 0; i < section.maxRows; i++) {
      var row = section.startRow + i;
      try { sheet.getRange(cells.nameCol + row + ':' + cells.nameCol2 + row).clearContent(); } catch (e) {}
      try { sheet.getRange(cells.rawCol + row).clearContent(); } catch (e) {}
      try { sheet.getRange(cells.perfectCol + row).clearContent(); } catch (e) {}
    }
    [cells.weightCell, cells.totalRawCell, cells.totalPerfectCell, cells.equivCell, cells.remarkCell].forEach(function(ref) {
      try { sheet.getRange(ref).clearContent(); } catch (e) {}
    });
  });
  var summary = whichStudent === 'S1' ? CONFIG.PRINT_REPORT_CARD.SUMMARY.S1 : CONFIG.PRINT_REPORT_CARD.SUMMARY.S2;
  Object.keys(summary).forEach(function(key) {
    try { sheet.getRange(summary[key]).clearContent(); } catch (e) {}
  });
  Object.keys(semesterCells).forEach(function(key) {
    try { sheet.getRange(semesterCells[key]).clearContent(); } catch (e) {}
  });
}

// ─────────────────────────────────────────────────────────────
// Small helpers
// ─────────────────────────────────────────────────────────────

function _setCellSafe(sheet, cellRef, value) {
  if (!cellRef) return;
  try { sheet.getRange(cellRef).setValue(value !== undefined && value !== null ? value : ''); } catch (e) {}
}

function _setFormulaSafe(sheet, cellRef, formula) {
  if (!cellRef) return;
  try { sheet.getRange(cellRef).setFormula(formula); } catch (e) {}
}

function _setBg(sheet, rangeA1, color) {
  if (!rangeA1) return;
  try { sheet.getRange(rangeA1).setBackground(color); } catch (e) {}
}

// Returns the top-left cell reference of an A1 range (e.g. "G56:H56" -> "G56").
// For a plain single-cell reference, returns it unchanged.
function _topLeftCell(rangeA1) {
  return String(rangeA1).split(':')[0];
}

// ─────────────────────────────────────────────────────────────
// Client-callable wrappers
// ─────────────────────────────────────────────────────────────

function clientPreviewPrintData(gradeLevel, sectionNumber) {
  return generatePrintData(gradeLevel, sectionNumber);
}

function clientGeneratePrintReport(data) {
  return generatePrintReport(data.gradeLevel, data.sectionNumber, 'ADMIN');
}

function clientGetPrintStudentData(studentId) {
  // Returns a single student's data ready for print preview
  try {
    var student = getStudentById(studentId);
    if (!student) return errorResponse('Student not found.', ERROR_CODES.STUDENT_NOT_FOUND);

    var grade = calculateStudentOverallGrade(studentId, 'STRICT');
    var token = getActiveTokenForStudent(studentId);
    var appUrl = ScriptApp.getService().getUrl();
    var qrUrl  = token ? (appUrl + '?action=student&token=' + token.TOKEN) : null;

    return successResponse('Print data ready.', {
      student:       student,
      grade:         grade,
      qrUrl:         qrUrl,
      overallScore:  grade.overallWeightedScore,
      overallStatus: grade.overallStatus,
    });
  } catch (e) {
    return errorResponse(e.message, ERROR_CODES.UNKNOWN_ERROR);
  }
}
