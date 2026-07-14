// ============================================================
// ValidationService.gs — Input Validation Functions
// All validation runs server-side. Never trust browser input.
// ============================================================

function validateStudentId(rawValue) {
  var normalized = normalizeStudentId(rawValue);
  if (!normalized) {
    return { valid: false, normalized: '', error: 'Student ID is required.', errorCode: ERROR_CODES.INVALID_STUDENT_ID };
  }
  if (normalized.length < 3) {
    return { valid: false, normalized: normalized, error: 'Student ID is too short (minimum 3 characters after removing spaces).', errorCode: ERROR_CODES.INVALID_STUDENT_ID };
  }
  return { valid: true, normalized: normalized, error: '' };
}

function validateSectionNumber(value) {
  var n = safeNumber(value);
  if (isNaN(n) || !Number.isInteger(n) || n < 1) {
    return { valid: false, value: null, error: 'Section number must be a positive integer (e.g. 1, 2, 3).', errorCode: ERROR_CODES.INVALID_SECTION };
  }
  return { valid: true, value: n, error: '' };
}

function validateClassNumber(value) {
  var n = safeNumber(value);
  if (isNaN(n) || !Number.isInteger(n) || n < 1) {
    return { valid: false, value: null, error: 'Class number must be a positive integer (e.g. 1, 2, 3, ... 40).', errorCode: ERROR_CODES.INVALID_CLASS_NUMBER };
  }
  return { valid: true, value: n, error: '' };
}

function validateGradeLevel(value) {
  var v = trimString(value).toUpperCase();
  if (CONFIG.GRADE_LEVELS.indexOf(v) === -1) {
    return {
      valid: false, value: '',
      error: 'Grade level must be one of: ' + CONFIG.GRADE_LEVELS.join(', ') + '.',
      errorCode: ERROR_CODES.INVALID_GRADE_LEVEL
    };
  }
  return { valid: true, value: v, error: '' };
}

/**
 * Validates a raw score.
 * Blank/null/undefined = MISSING (valid, isMissing = true)
 * 0 = recorded zero (valid, isMissing = false)
 */
function validateScore(rawScore, maxScore) {
  if (rawScore === '' || rawScore === null || rawScore === undefined) {
    return { valid: true, value: null, isMissing: true, error: '' };
  }
  var n = safeNumber(rawScore);
  if (isNaN(n)) {
    return { valid: false, value: null, isMissing: false, error: 'Score must be a number.', errorCode: ERROR_CODES.INVALID_SCORE };
  }
  if (n < 0) {
    return { valid: false, value: null, isMissing: false, error: 'Score cannot be negative.', errorCode: ERROR_CODES.SCORE_NEGATIVE };
  }
  if (n > Number(maxScore)) {
    return {
      valid: false, value: null, isMissing: false,
      error: 'Score ' + n + ' exceeds maximum allowed score of ' + maxScore + '.',
      errorCode: ERROR_CODES.SCORE_EXCEEDS_MAX
    };
  }
  return { valid: true, value: n, isMissing: false, error: '' };
}

function validateTermWeight(value) {
  var n = safeNumber(value);
  if (isNaN(n) || n < 0 || n > 100) {
    return { valid: false, value: null, error: 'Weight must be a number between 0 and 100.', errorCode: ERROR_CODES.WEIGHT_SUM_ERROR };
  }
  return { valid: true, value: n, error: '' };
}

function validatePassingPercent(value) {
  var n = safeNumber(value);
  if (isNaN(n) || n < 0 || n > 100) {
    return { valid: false, value: null, error: 'Passing percent must be a number between 0 and 100.' };
  }
  return { valid: true, value: n, error: '' };
}

function validateStudentData(data) {
  var errors = [];
  var normalized = {};

  var idResult = validateStudentId(data.studentId || data['STUDENT_ID']);
  if (!idResult.valid) { errors.push(idResult.error); }
  else { normalized.studentId = idResult.normalized; }

  var thaiName = trimString(data.thaiName || data['THAI_NAME']);
  if (!thaiName) errors.push('Thai name is required.');
  else normalized.thaiName = thaiName;

  var englishName = trimString(data.englishName || data['ENGLISH_NAME']);
  if (!englishName) errors.push('English name is required.');
  else normalized.englishName = englishName;

  var gradeResult = validateGradeLevel(data.gradeLevel || data['GRADE_LEVEL']);
  if (!gradeResult.valid) { errors.push(gradeResult.error); }
  else { normalized.gradeLevel = gradeResult.value; }

  var sectionResult = validateSectionNumber(data.sectionNumber || data['SECTION_NUMBER']);
  if (!sectionResult.valid) { errors.push(sectionResult.error); }
  else { normalized.sectionNumber = sectionResult.value; }

  var classResult = validateClassNumber(data.classNumber || data['CLASS_NUMBER']);
  if (!classResult.valid) { errors.push(classResult.error); }
  else { normalized.classNumber = classResult.value; }

  return { valid: errors.length === 0, errors: errors, normalized: normalized };
}
