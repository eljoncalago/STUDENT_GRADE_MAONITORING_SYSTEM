// ============================================================
// GradeCalculationService.gs — Grade Calculation Engine (OPTIMIZED)
// Phase 5: Term grades, overall grades, pass/fail, missing scores
//
// PERFORMANCE OPTIMIZATIONS:
//   1. calculateStudentTermGrade() accepts termsMap — no per-call
//      getTermById() sheet lookups
//   2. computeOverallGrade() accepts termsMap and passes it through
//   3. calculateStudentsGrades() builds all maps once and reuses
//   4. getSetting() calls are cached via Database.gs settings cache
// ============================================================

// ──────────────────────────────────────────────────────────────
// Calculation Modes
// ──────────────────────────────────────────────────────────────
// STRICT  : missing scores count as zero (official final calculation)
// PROGRESS: calculate from recorded activities only (current progress)

/**
 * Calculates a student's grade for a single grading term.
 *
 * @param {string}   studentId
 * @param {string}   termId
 * @param {string}   [mode='STRICT']  — 'STRICT' | 'PROGRESS'
 * @param {Object}   [scoresMap]      — pre-built scoresByStudentAndActivity map
 * @param {Object}   [activitiesMap]  — pre-built activitiesById map
 * @param {Object}   [termsMap]       — pre-built termsById map (avoids getTermById lookup)
 */
function calculateStudentTermGrade(studentId, termId, mode, scoresMap, activitiesMap, termsMap) {
  mode = mode || 'STRICT';
  var normalizedId = normalizeStudentId(studentId);

  // Use termsMap if provided (avoids a findRowByColumn/getAllRows call)
  var term = termsMap ? termsMap[String(termId)] : getTermById(termId);
  if (!term) return null;

  var termWeight   = Number(term.WEIGHT_PERCENT);
  var passingPct   = Number(term.PASSING_PERCENT);
  var termIsActive = String(term.IS_ACTIVE).toUpperCase() === 'TRUE' || term.IS_ACTIVE === true;

  // Get active activities under this term
  var allActivities;
  if (activitiesMap) {
    allActivities = Object.values ? Object.values(activitiesMap) : Object.keys(activitiesMap).map(function(k){ return activitiesMap[k]; });
    allActivities = allActivities.filter(function(a) {
      return String(a.TERM_ID) === String(termId)
          && (String(a.IS_ACTIVE).toUpperCase() === 'TRUE' || a.IS_ACTIVE === true);
    });
  } else {
    allActivities = getActivitiesByTerm(termId).filter(function(a) {
      return String(a.IS_ACTIVE).toUpperCase() === 'TRUE' || a.IS_ACTIVE === true;
    });
  }

  allActivities.sort(function(a, b) { return Number(a.ACTIVITY_ORDER) - Number(b.ACTIVITY_ORDER); });

  var totalMaxScore   = 0;
  var studentRawScore = 0;
  var progressMax     = 0;
  var progressRaw     = 0;
  var missingCount    = 0;
  var recordedCount   = 0;
  var activityDetails = [];

  allActivities.forEach(function(act) {
    var actMax = Number(act.MAX_SCORE);
    totalMaxScore += actMax;

    var key   = normalizedId + '|' + String(act.ACTIVITY_ID);
    var score = scoresMap ? scoresMap[key] : getStudentScore(normalizedId, act.ACTIVITY_ID);
    var rawVal = score && (score.RAW_SCORE !== '' && score.RAW_SCORE !== null && score.RAW_SCORE !== undefined)
                 ? Number(score.RAW_SCORE) : null;

    if (rawVal !== null) {
      recordedCount++;
      studentRawScore += rawVal;
      progressMax     += actMax;
      progressRaw     += rawVal;
    } else {
      missingCount++;
    }

    activityDetails.push({
      activityId:   act.ACTIVITY_ID,
      activityName: act.ACTIVITY_NAME,
      activityType: act.ACTIVITY_TYPE,
      maxScore:     actMax,
      rawScore:     rawVal,
      isMissing:    rawVal === null,
    });
  });

  var totalActivities   = allActivities.length;
  var completionPercent = totalActivities > 0 ? Math.round((recordedCount / totalActivities) * 1000) / 10 : 0;

  // STRICT calculation
  var rawPercentage    = totalMaxScore > 0 ? (studentRawScore / totalMaxScore) * 100 : 0;
  var weightedScore    = rawPercentage * (termWeight / 100);
  var passFailStatus   = rawPercentage >= passingPct ? 'PASS' : 'FAIL';
  if (totalActivities === 0) passFailStatus = null;

  // PROGRESS calculation (only from recorded activities)
  var progressRawPct     = progressMax > 0 ? (progressRaw / progressMax) * 100 : null;
  var progressWeightedSc = progressRawPct !== null ? progressRawPct * (termWeight / 100) : null;

  return {
    termId:                String(termId),
    termName:              term.TERM_NAME,
    weight:                termWeight,
    passingPercent:        passingPct,
    totalMaxScore:         totalMaxScore,
    studentRawScore:       Math.round(studentRawScore * 100) / 100,
    rawPercentage:         Math.round(rawPercentage * 100) / 100,
    weightedScore:         Math.round(weightedScore * 100) / 100,
    passFailStatus:        passFailStatus,
    missingCount:          missingCount,
    recordedCount:         recordedCount,
    totalActivities:       totalActivities,
    completionPercent:     completionPercent,
    progressRawPercentage: progressRawPct !== null ? Math.round(progressRawPct * 100) / 100 : null,
    progressWeightedScore: progressWeightedSc !== null ? Math.round(progressWeightedSc * 100) / 100 : null,
    activities:            activityDetails,
  };
}

/**
 * Calculates a student's overall grade across all active terms.
 *
 * @param {string}  studentId
 * @param {string}  [mode='STRICT']
 * @param {Object[]} [activeTerms]   — pre-loaded active terms (optional)
 * @param {Object}  [activitiesMap]  — pre-built map (optional)
 * @param {Object}  [scoresMap]      — pre-built map (optional)
 * @param {Object}  [termsMap]       — pre-built termsById map (optional)
 */
function computeOverallGrade(studentId, activeTerms, activitiesMap, scoresMap, mode, termsMap) {
  mode = mode || getSetting('OFFICIAL_CALCULATION_MODE', 'STRICT');
  var normalizedId = normalizeStudentId(studentId);
  if (!activeTerms) {
    activeTerms = getAllRows(CONFIG.SHEETS.GRADING_TERMS).filter(function(t) {
      return String(t.IS_ACTIVE).toUpperCase() === 'TRUE' || t.IS_ACTIVE === true;
    });
  }
  if (!activitiesMap) activitiesMap = buildActivitiesById();
  if (!scoresMap)     scoresMap     = buildScoresByStudentAndActivity();
  if (!termsMap)      termsMap      = buildTermsById();

  var termResults       = [];
  var totalWeighted     = 0;
  var totalProgressWt   = 0;
  var passedTermCount   = 0;
  var failedTermCount   = 0;
  var missingTotal      = 0;
  var recordedTotal     = 0;
  var activityTotal     = 0;

  activeTerms.forEach(function(term) {
    var result = calculateStudentTermGrade(normalizedId, term.TERM_ID, mode, scoresMap, activitiesMap, termsMap);
    if (!result) return;
    termResults.push(result);
    totalWeighted   += result.weightedScore;
    if (result.progressWeightedScore !== null) totalProgressWt += result.progressWeightedScore;
    if (result.passFailStatus === 'PASS')  passedTermCount++;
    if (result.passFailStatus === 'FAIL')  failedTermCount++;
    missingTotal    += result.missingCount;
    recordedTotal   += result.recordedCount;
    activityTotal   += result.totalActivities;
  });

  var overallPassingPct = Number(getSetting('OVERALL_PASSING_PERCENT', 50));
  var overallWeighted   = Math.round(totalWeighted * 100) / 100;
  var overallStatus     = activityTotal === 0 ? null : (overallWeighted >= overallPassingPct ? 'PASS' : 'FAIL');
  var completionPct     = activityTotal > 0 ? Math.round((recordedTotal / activityTotal) * 1000) / 10 : 0;

  return {
    studentId:              normalizedId,
    terms:                  termResults,
    overallWeightedScore:   overallWeighted,
    overallStatus:          overallStatus,
    passedTermCount:        passedTermCount,
    failedTermCount:        failedTermCount,
    missingCount:           missingTotal,
    completedActivityCount: recordedTotal,
    missingActivityCount:   missingTotal,
    totalActivityCount:     activityTotal,
    completionPercent:      completionPct,
    progressOverallScore:   Math.round(totalProgressWt * 100) / 100,
  };
}

/**
 * Calculates grades for multiple students at once (batch, single data load).
 * All maps are built once and reused for every student.
 * @param {Object[]} students        — array of student objects
 * @param {string}   [mode='STRICT']
 * @returns {Object[]} array of overall grade objects
 */
function calculateStudentsGrades(students, mode) {
  mode = mode || getSetting('OFFICIAL_CALCULATION_MODE', 'STRICT');

  var activeTerms    = getAllRows(CONFIG.SHEETS.GRADING_TERMS).filter(function(t) {
    return String(t.IS_ACTIVE).toUpperCase() === 'TRUE' || t.IS_ACTIVE === true;
  });
  var activitiesMap  = buildActivitiesById();
  var scoresMap      = buildScoresByStudentAndActivity();
  var termsMap       = buildTermsById(activeTerms);

  return students.map(function(s) {
    return computeOverallGrade(normalizeStudentId(s.STUDENT_ID), activeTerms, activitiesMap, scoresMap, mode, termsMap);
  });
}

/**
 * Calculates overall grade for a single student by ID.
 * @param {string} studentId
 * @param {string} [mode]
 */
function calculateStudentOverallGrade(studentId, mode) {
  return computeOverallGrade(normalizeStudentId(studentId), null, null, null, mode, null);
}

// ──────────────────────────────────────────────────────────────
// Client-callable
// ──────────────────────────────────────────────────────────────

function clientGetStudentGrade(studentId) {
  try {
    var result = calculateStudentOverallGrade(studentId);
    return successResponse('Grade calculated.', result);
  } catch (e) {
    return errorResponse(e.message, ERROR_CODES.UNKNOWN_ERROR);
  }
}

function clientGetStudentGrades(filters) {
  filters = filters || {};
  try {
    var students = getStudents(Object.assign({ status: 'ACTIVE' }, filters));
    var mode     = getSetting('OFFICIAL_CALCULATION_MODE', 'STRICT');
    var grades   = calculateStudentsGrades(students, mode);

    var studentsMap = {};
    students.forEach(function(s) { studentsMap[normalizeStudentId(s.STUDENT_ID)] = s; });

    var results = grades.map(function(g) {
      var stu = studentsMap[g.studentId] || {};
      return Object.assign({}, g, {
        THAI_NAME:      stu.THAI_NAME      || '',
        ENGLISH_NAME:   stu.ENGLISH_NAME   || '',
        GRADE_LEVEL:    stu.GRADE_LEVEL    || '',
        SECTION_NUMBER: stu.SECTION_NUMBER || '',
        CLASS_NUMBER:   stu.CLASS_NUMBER   || '',
        STATUS:         stu.STATUS         || '',
      });
    });

    if (filters.outcome === 'PASS') {
      results = results.filter(function(r) { return r.overallStatus === 'PASS'; });
    } else if (filters.outcome === 'FAIL') {
      results = results.filter(function(r) { return r.overallStatus === 'FAIL'; });
    } else if (filters.outcome === 'MISSING') {
      results = results.filter(function(r) { return r.missingCount > 0; });
    }

    return successResponse('Grades calculated.', results);
  } catch (e) {
    return errorResponse(e.message, ERROR_CODES.UNKNOWN_ERROR);
  }
}