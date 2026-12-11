/* ==========================================================
   config.js  -  display settings for the CampusQueue front end
   (app name, polling interval, department names and team).
   No accounts or passwords are kept in the browser: accounts
   live on the C# backend in data/accounts.json, with passwords
   stored as salted PBKDF2 hashes (ASP.NET Core PasswordHasher).
   Staff accounts are created by the supervisor, never by
   public sign-up.
   ========================================================== */
(function () {
  const CQ = (window.CQ = window.CQ || {});

  CQ.config = {
    appName: 'CampusQueue',

    // How often pages ask for fresh queue data (proposal 10.5: simple polling)
    pollMs: 3000,

    // Estimated waiting time is worked out by the Python server
    // (people ahead x average service time, see queue_server/config.json)
    counterName: 'Counter 1',  // first version: one service stream per department

    // The three departments supported in version 1 (proposal, Table 1)
    departments: {
      FEE: {
        code: 'FEE', prefix: 'F', tone: 'fee',
        name: 'Fee Section',
        blurb: 'Fee vouchers, dues, receipts and payment questions.'
      },
      ADMISSIONS: {
        code: 'ADMISSIONS', prefix: 'A', tone: 'adm',
        name: 'Admissions Office',
        blurb: 'Admission forms, document checks and enrolment questions.'
      },
      EXAM: {
        code: 'EXAM', prefix: 'E', tone: 'exam',
        name: 'Examination Section',
        blurb: 'Exam schedules, result queries and transcript requests.'
      }
    },

    team: {
      members: [
        'Ezza Kazim (2025DS150)',
        'Khadija Azhar (2025DS146)',
        'Natalia Sharoon (2025DS168)',
        'Hamza Hassan (2025DS157)'
      ],
      supervisors: ['Mr. Sultan', 'Mr. Haris', 'Ms. Gurneeq']
    }
  };
})();
