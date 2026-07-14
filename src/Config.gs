// ============================================================
// Config.gs — System Configuration Constants
// ============================================================

var CONFIG = {

  SHEETS: {
    STUDENTS:      'STUDENTS',
    GRADING_TERMS: 'GRADING_TERMS',
    ACTIVITIES:    'ACTIVITIES',
    SCORES:        'SCORES',
    QR_TOKENS:     'QR_TOKENS',
    ADMINS:        'ADMINS',
    AUDIT_LOG:     'AUDIT_LOG',
    SETTINGS:      'SETTINGS',
  },

  HEADERS: {
    STUDENTS: [
      'STUDENT_ID', 'THAI_NAME', 'ENGLISH_NAME', 'GRADE_LEVEL',
      'SECTION_NUMBER', 'CLASS_NUMBER', 'STATUS', 'CREATED_AT', 'UPDATED_AT'
    ],
    GRADING_TERMS: [
      'TERM_ID', 'TERM_NAME', 'TERM_ORDER', 'WEIGHT_PERCENT',
      'PASSING_PERCENT', 'IS_ACTIVE', 'CREATED_AT', 'UPDATED_AT'
    ],
    ACTIVITIES: [
      'ACTIVITY_ID', 'TERM_ID', 'ACTIVITY_NAME', 'ACTIVITY_TYPE',
      'MAX_SCORE', 'ACTIVITY_ORDER', 'IS_ACTIVE', 'CREATED_AT', 'UPDATED_AT'
    ],
    SCORES: [
      'SCORE_ID', 'STUDENT_ID', 'ACTIVITY_ID', 'RAW_SCORE',
      'RECORDED_BY', 'RECORD_SOURCE', 'CREATED_AT', 'UPDATED_AT'
    ],
    QR_TOKENS: [
      'TOKEN_ID', 'TOKEN', 'STUDENT_ID', 'IS_ACTIVE',
      'CREATED_AT', 'EXPIRES_AT', 'LAST_ACCESSED_AT'
    ],
    ADMINS: [
      'ADMIN_ID', 'ADMIN_NAME', 'PASSCODE_HASH', 'IS_ACTIVE', 'CREATED_AT', 'UPDATED_AT'
    ],
    AUDIT_LOG: [
      'LOG_ID', 'TIMESTAMP', 'ADMIN_ID', 'ACTION', 'STUDENT_ID',
      'ACTIVITY_ID', 'OLD_VALUE', 'NEW_VALUE', 'SOURCE', 'DETAILS'
    ],
    SETTINGS: [
      'SETTING_KEY', 'SETTING_VALUE', 'DESCRIPTION'
    ],
  },

  DEFAULT_SETTINGS: [
    ['SCHOOL_NAME',                   'My School',       'Name of the school'],
    ['ACADEMIC_YEAR',                 '2025',            'Current academic year'],
    ['OVERALL_PASSING_PERCENT',       '50',              'Minimum overall weighted score to pass (%)'],
    ['OFFICIAL_CALCULATION_MODE',     'STRICT',          'STRICT = missing scores are zero | PROGRESS = calculate from recorded only'],
    ['QR_SESSION_MINUTES',            '15',              'Admin QR session duration in minutes before requiring re-authentication'],
    ['PRINT_TEMPLATE_SPREADSHEET_ID', '',                'Google Spreadsheet ID of the student print template'],
    ['PRINT_TEMPLATE_SHEET_NAME',     'PRINT_TEMPLATE',  'Sheet tab name inside the print template spreadsheet'],
    ['TIMEZONE',                      'Asia/Bangkok',    'Timezone used for all timestamps (IANA tz format)'],
    ['STUDENT_TEMPLATE_VERSION',      '1.0',             'Version tag on student import templates for validation'],
    ['SCORE_TEMPLATE_VERSION',        '1.0',             'Version tag on score upload templates for validation'],
    ['PRINT_PASS_STAGE1',             '50',              'Report card passing score (%): Midterm Collective + Midterm Examination'],
    ['PRINT_PASS_STAGE2',             '50',              'Report card passing score (%): Stage 1 + Final Collective Initial'],
    ['PRINT_PASS_STAGE3',             '50',              'Report card passing score (%): Stage 2 + Final Collective Final'],
    ['PRINT_PASS_STAGE4',             '50',              'Report card passing score (%): Full semester total (all components)'],
  ],

  DEFAULT_TERMS: [
    ['TERM_001', 'MIDTERM COLLECTIVE SCORES',         1, 15, 50, true],
    ['TERM_002', 'OTHER MIDTERM ACTIVITIES',          2, 10, 50, true],
    ['TERM_003', 'MIDTERM EXAMINATION',               3, 25, 50, true],
    ['TERM_004', 'FINAL COLLECTIVE SCORE - INITIAL',  4, 15, 50, true],
    ['TERM_005', 'FINAL COLLECTIVE SCORE - FINAL',    5, 10, 50, true],
    ['TERM_006', 'FINAL EXAMINATIONS',                6, 25, 50, true],
  ],

  GRADE_LEVELS: ['M1', 'M2', 'M3', 'M4', 'M5', 'M6'],

  // Score record sources — matches Section 6 of the master prompt
  RECORD_SOURCES: {
    WEB_APP:       'WEB_APP',
    BULK_UPLOAD:   'BULK_UPLOAD',
    QR_ADMIN_ENTRY: 'QR_ADMIN_ENTRY',
    MANUAL_ADMIN:  'MANUAL_ADMIN',
  },

  QR_TOKEN: {
    EXPIRY_DAYS: 365,
    TOKEN_LENGTH: 64,
  },

  IMPORT: {
    STUDENT_TEMPLATE_VERSION: '1.0',
    SCORE_TEMPLATE_VERSION:   '1.0',
    MODES: {
      INSERT_NEW_ONLY:         'INSERT_NEW_ONLY',
      UPDATE_EXISTING_AND_NEW: 'UPDATE_EXISTING_AND_NEW',
    },
  },

  // ============================================================
  // Full report-card cell map (two students per printed page).
  // Matches the "EXCEL GRADE SHEET AUTOMATION INSTRUCTIONS" spec.
  //
  // Notes on deviations from the literal spec, resolved for internal
  // consistency (confirmed cell collisions / typos in the source doc):
  //  - Student 2's QR box uses AF4:AI12 (not AB4:AE12) — AB4:AE12
  //    overlaps Student 2's YEAR_SECTION (AC9:AD9) and CLASS_NUMBER
  //    (AC12:AD12) cells.
  //  - Student 2's CLASS_NUMBER is AC12:AD12 (not "AC2:AD12", a typo —
  //    row 2 would land inside the ID block).
  //  - Student 2's Final-Collective-Initial remark is AH23 (not AF23,
  //    which is already the Total Activity Perfect Score cell for
  //    that section) — mirrors the L/N (+2 cols) pattern used
  //    elsewhere (e.g. Final Collective Final uses AF31 for the total
  //    and AH31 for the remark).
  //  - Student 2's Summary-of-Scores rows are normalized to match
  //    Student 1's rows (56, 59, 62, 65, 67) — the source doc had
  //    Student 2 on rows 56/58/62/65/67 with an invalid AB55 range.
  // ============================================================
  PRINT_REPORT_CARD: {
    INFO: {
      S1: { ID: 'C4:E5',  THAI_NAME: 'D9:G9',  ENGLISH_NAME: 'D12:G12', YEAR_SECTION: 'I9:J9',   CLASS_NUMBER: 'I12:J12',  QR: 'L4:O12'  },
      S2: { ID: 'W4:Y5',  THAI_NAME: 'X9:AA9', ENGLISH_NAME: 'X12:AA12', YEAR_SECTION: 'AC9:AD9', CLASS_NUMBER: 'AC12:AD12', QR: 'AF4:AI12' },
    },

    // Each section lists activities from one or more grading terms
    // (matched by TERM_ORDER, robust to TERM_ID renaming).
    SECTIONS: [
      {
        key: 'MIDTERM_COLLECTIVE', termOrders: [1, 2], startRow: 18, maxRows: 13, totalsRow: 31,
        S1: { nameCol: 'C', nameCol2: 'D', rawCol: 'E', perfectCol: 'F', weightCell: 'G16',  totalRawCell: 'E31', totalPerfectCell: 'F31', equivCell: 'G31',  remarkCell: 'H31'  },
        S2: { nameCol: 'W', nameCol2: 'X', rawCol: 'Y', perfectCol: 'Z', weightCell: 'AA16', totalRawCell: 'Y31', totalPerfectCell: 'Z31', equivCell: 'AA31', remarkCell: 'AB31' },
      },
      {
        key: 'FINAL_COLLECTIVE_INITIAL', termOrders: [4], startRow: 18, maxRows: 5, totalsRow: 23,
        S1: { nameCol: 'I', nameCol2: 'J', rawCol: 'K',  perfectCol: 'L',  weightCell: 'M16',  totalRawCell: 'K23',  totalPerfectCell: 'L23',  equivCell: 'M23',  remarkCell: 'N23'  },
        S2: { nameCol: 'AC', nameCol2: 'AD', rawCol: 'AE', perfectCol: 'AF', weightCell: 'AG16', totalRawCell: 'AE23', totalPerfectCell: 'AF23', equivCell: 'AG23', remarkCell: 'AH23' },
      },
      {
        key: 'FINAL_COLLECTIVE_FINAL', termOrders: [5], startRow: 27, maxRows: 4, totalsRow: 31,
        S1: { nameCol: 'I', nameCol2: 'J', rawCol: 'K',  perfectCol: 'L',  weightCell: 'M25',  totalRawCell: 'K31',  totalPerfectCell: 'L31',  equivCell: 'M31',  remarkCell: 'N31'  },
        S2: { nameCol: 'AC', nameCol2: 'AD', rawCol: 'AE', perfectCol: 'AF', weightCell: 'AG25', totalRawCell: 'AE31', totalPerfectCell: 'AF31', equivCell: 'AG31', remarkCell: 'AH31' },
      },
      {
        key: 'MIDTERM_EXAM', termOrders: [3], startRow: 36, maxRows: 6, totalsRow: 42,
        S1: { nameCol: 'C', nameCol2: 'D', rawCol: 'E', perfectCol: 'F', weightCell: 'G34',  totalRawCell: 'E42', totalPerfectCell: 'F42', equivCell: 'G42',  remarkCell: 'H42'  },
        S2: { nameCol: 'W', nameCol2: 'X', rawCol: 'Y', perfectCol: 'Z', weightCell: 'AA34', totalRawCell: 'Y42', totalPerfectCell: 'Z42', equivCell: 'AA42', remarkCell: 'AB42' },
      },
      {
        key: 'FINAL_EXAM', termOrders: [6], startRow: 36, maxRows: 6, totalsRow: 42,
        S1: { nameCol: 'I', nameCol2: 'J', rawCol: 'K',  perfectCol: 'L',  weightCell: 'M34',  totalRawCell: 'K42',  totalPerfectCell: 'L42',  equivCell: 'M42',  remarkCell: 'N42'  },
        S2: { nameCol: 'AC', nameCol2: 'AD', rawCol: 'AE', perfectCol: 'AF', weightCell: 'AG34', totalRawCell: 'AE42', totalPerfectCell: 'AF42', equivCell: 'AG42', remarkCell: 'AH42' },
      },
    ],

    SUMMARY: {
      S1: { midtermCollective: 'G56:H56',  midtermExam: 'G59:H59',  finalCollective: 'G62:H62',  finalExam: 'G65:H65',  overall: 'G67:H67'  },
      S2: { midtermCollective: 'AA56:AB56', midtermExam: 'AA59:AB59', finalCollective: 'AA62:AB62', finalExam: 'AA65:AB65', overall: 'AA67:AB67' },
    },

    // Cumulative semester stages. Student 1 uses column S (free once
    // Student 2's blocks were moved to W..AH); Student 2 uses column AM.
    SEMESTER: {
      S1: {
        copyMidtermCollective: 'S18', copyMidtermExam: 'S20', stage1Total: 'S21:S22', stage1Remark: 'S23',
        copyFinalCollectiveInitial: 'S28', stage2Total: 'S29:S30', stage2Remark: 'S31',
        copyFinalCollectiveFinal: 'S33', stage3Total: 'S34:S35', stage3Remark: 'S36',
        copyFinalExam: 'S38', stage4Total: 'S39:S40', stage4Remark: 'S41', finalScore: 'S43',
      },
      S2: {
        copyMidtermCollective: 'AM18', copyMidtermExam: 'AM20', stage1Total: 'AM21:AM22', stage1Remark: 'AM23',
        copyFinalCollectiveInitial: 'AM28', stage2Total: 'AM29:AM30', stage2Remark: 'AM31',
        copyFinalCollectiveFinal: 'AM33', stage3Total: 'AM34:AM35', stage3Remark: 'AM36',
        copyFinalExam: 'AM38', stage4Total: 'AM39:AM40', stage4Remark: 'AM41', finalScore: 'AM43',
      },
    },
  },
};
