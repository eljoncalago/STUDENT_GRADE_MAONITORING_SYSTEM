// ============================================================
// ReportService.gs — Section, Grade Level, and Search Reports
// Phase 7: Reports
// ============================================================

/**
 * Generates a full grade report for all students in a section.
 * Sorted by CLASS_NUMBER ascending.
 *
 * @param {string} gradeLevel
 * @param {number|string} sectionNumber
 * @param {Object} [filters] — { statusFilter: 'ALL'|'PASS'|'FAIL'|'MISSING' }
 * @returns {{ success, data: { rows, meta } }}
 */
function generateSectionReport(gradeLevel, sectionNumber, filters) {
  filters = filters || {};
  var statusFilter = (filters.statusFilter || 'ALL').toUpperCase();

  var students = getStudents({
    gradeLevel:    gradeLevel,
    sectionNumber: sectionNumber,
    status:        'ACTIVE',
  });

  if (students.length === 0) {
    return successResponse('No students found for the selected section.', { rows: [], meta: {} });
  }

  var grades = calculateStudentsGrades(students, 'STRICT');

  // Merge student info into grade result
  var results = _mergeStudentGrades(students, grades);

  // Apply status filter
  results = _applyStatusFilter(results, statusFilter);

  // Sort by CLASS_NUMBER ascending
  results.sort(function(a, b) { return Number(a.CLASS_NUMBER) - Number(b.CLASS_NUMBER); });

  var meta = {
    gradeLevel:    gradeLevel,
    sectionNumber: sectionNumber,
    statusFilter:  statusFilter,
    totalStudents: results.length,
    passing:       results.filter(function(r) { return r.overallStatus === 'PASS'; }).length,
    failing:       results.filter(function(r) { return r.overallStatus === 'FAIL'; }).length,
    missing:       results.filter(function(r) { return r.missingCount > 0; }).length,
  };

  writeAuditLog({
    adminId: 'ADMIN',
    action:  'REPORT_GENERATED',
    source:  'WEB_APP',
    details: 'Section report: ' + gradeLevel + ' Section ' + sectionNumber + ' (' + statusFilter + ')',
  });

  return successResponse('Section report generated.', { rows: results, meta: meta });
}

/**
 * Generates a grade report for all students in a grade level.
 * Sorted by SECTION_NUMBER ASC then CLASS_NUMBER ASC.
 *
 * @param {string} gradeLevel
 * @param {Object} [filters]
 */
function generateGradeLevelReport(gradeLevel, filters) {
  filters = filters || {};
  var statusFilter = (filters.statusFilter || 'ALL').toUpperCase();

  var students = getStudents({ gradeLevel: gradeLevel, status: 'ACTIVE' });

  if (students.length === 0) {
    return successResponse('No students found for the selected grade level.', { rows: [], meta: {} });
  }

  var grades  = calculateStudentsGrades(students, 'STRICT');
  var results = _mergeStudentGrades(students, grades);
  results     = _applyStatusFilter(results, statusFilter);

  // Sort: section ASC, class ASC
  results.sort(function(a, b) {
    var sec = Number(a.SECTION_NUMBER) - Number(b.SECTION_NUMBER);
    return sec !== 0 ? sec : Number(a.CLASS_NUMBER) - Number(b.CLASS_NUMBER);
  });

  var meta = {
    gradeLevel:    gradeLevel,
    statusFilter:  statusFilter,
    totalStudents: results.length,
    passing:       results.filter(function(r) { return r.overallStatus === 'PASS'; }).length,
    failing:       results.filter(function(r) { return r.overallStatus === 'FAIL'; }).length,
    missing:       results.filter(function(r) { return r.missingCount > 0; }).length,
  };

  writeAuditLog({
    adminId: 'ADMIN',
    action:  'REPORT_GENERATED',
    source:  'WEB_APP',
    details: 'Grade level report: ' + gradeLevel + ' (' + statusFilter + ')',
  });

  return successResponse('Grade level report generated.', { rows: results, meta: meta });
}

/**
 * Searches for students by ID or name and returns their grades.
 * @param {string} query
 */
function searchStudentReport(query) {
  if (!query || trimString(query).length < 2) {
    return errorResponse('Search query must be at least 2 characters.', ERROR_CODES.INVALID_STUDENT_ID);
  }

  var students = getStudents({ search: query, status: 'ACTIVE' });
  if (students.length === 0) {
    return successResponse('No students found.', { rows: [], meta: { totalStudents: 0 } });
  }

  var grades  = calculateStudentsGrades(students, 'STRICT');
  var results = _mergeStudentGrades(students, grades);

  return successResponse('Search results.', {
    rows: results,
    meta: { totalStudents: results.length, query: query },
  });
}

/**
 * Returns all passing/failing/missing students with filters.
 */
function getPassFailReport(filters) {
  filters = filters || {};
  var gradeLevel  = filters.gradeLevel  || null;
  var outcome     = (filters.outcome || 'FAIL').toUpperCase();
  var termId      = filters.termId      || null;

  var studentFilters = { status: 'ACTIVE' };
  if (gradeLevel) studentFilters.gradeLevel = gradeLevel;

  var students = getStudents(studentFilters);
  if (students.length === 0) {
    return successResponse('No students found.', { rows: [], meta: { totalStudents: 0 } });
  }

  var grades  = calculateStudentsGrades(students, 'STRICT');
  var results = _mergeStudentGrades(students, grades);

  // Filter by outcome
  if (outcome === 'PASS') {
    if (termId) {
      results = results.filter(function(r) {
        var termResult = r.terms && r.terms.find(function(t) { return t.termId === termId; });
        return termResult && termResult.passFailStatus === 'PASS';
      });
    } else {
      results = results.filter(function(r) { return r.overallStatus === 'PASS'; });
    }
  } else if (outcome === 'FAIL') {
    if (termId) {
      results = results.filter(function(r) {
        var termResult = r.terms && r.terms.find(function(t) { return t.termId === termId; });
        return termResult && termResult.passFailStatus === 'FAIL';
      });
    } else {
      results = results.filter(function(r) { return r.overallStatus === 'FAIL'; });
    }
  } else if (outcome === 'MISSING') {
    results = results.filter(function(r) { return r.missingCount > 0; });
  }

  // Sort: section ASC, class ASC
  results.sort(function(a, b) {
    var sec = Number(a.SECTION_NUMBER) - Number(b.SECTION_NUMBER);
    return sec !== 0 ? sec : Number(a.CLASS_NUMBER) - Number(b.CLASS_NUMBER);
  });

  var meta = {
    gradeLevel:    gradeLevel || 'All',
    outcome:       outcome,
    termId:        termId,
    totalStudents: results.length,
  };

  writeAuditLog({
    adminId: 'ADMIN',
    action:  'REPORT_GENERATED',
    source:  'WEB_APP',
    details: 'Pass/fail report: ' + outcome + (termId ? ' term ' + termId : '') + (gradeLevel ? ' ' + gradeLevel : ''),
  });

  return successResponse('Pass/fail report generated.', { rows: results, meta: meta });
}

// ─────────────────────────────────────────────────────────────
// Private helpers
// ─────────────────────────────────────────────────────────────

function _mergeStudentGrades(students, grades) {
  var studentsMap = {};
  students.forEach(function(s) { studentsMap[normalizeStudentId(s.STUDENT_ID)] = s; });

  return grades.map(function(g) {
    var stu = studentsMap[g.studentId] || {};
    return Object.assign({}, g, {
      STUDENT_ID:     stu.STUDENT_ID     || g.studentId,
      THAI_NAME:      stu.THAI_NAME      || '',
      ENGLISH_NAME:   stu.ENGLISH_NAME   || '',
      GRADE_LEVEL:    stu.GRADE_LEVEL    || '',
      SECTION_NUMBER: stu.SECTION_NUMBER || '',
      CLASS_NUMBER:   stu.CLASS_NUMBER   || '',
      STATUS:         stu.STATUS         || '',
    });
  });
}

function _applyStatusFilter(results, statusFilter) {
  if (!statusFilter || statusFilter === 'ALL') return results;
  if (statusFilter === 'PASS')    return results.filter(function(r) { return r.overallStatus === 'PASS'; });
  if (statusFilter === 'FAIL')    return results.filter(function(r) { return r.overallStatus === 'FAIL'; });
  if (statusFilter === 'MISSING') return results.filter(function(r) { return r.missingCount > 0; });
  return results;
}

// ─────────────────────────────────────────────────────────────
// Client-callable wrappers
// ─────────────────────────────────────────────────────────────

function clientGenerateSectionReport(data) {
  return generateSectionReport(data.gradeLevel, data.sectionNumber, { statusFilter: data.statusFilter });
}

function clientGenerateGradeLevelReport(data) {
  return generateGradeLevelReport(data.gradeLevel, { statusFilter: data.statusFilter });
}

function clientSearchStudentReport(data) {
  return searchStudentReport(data.query);
}

function clientGetPassFailReport(data) {
  return getPassFailReport(data);
}
