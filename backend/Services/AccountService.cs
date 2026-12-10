using System.Text.Json;
using System.Text.RegularExpressions;
using CampusQueue.Backend.DataStructures;
using CampusQueue.Backend.Models;
using Microsoft.AspNetCore.Identity;

namespace CampusQueue.Backend.Services;

/// <summary>
/// Accounts and staff assignments (SRS FR-1.1 to FR-1.10, FR-7.1).
///
/// - Accounts are stored in data/accounts.json, assignments in data/staff_assignments.json.
///   The data folder is outside the website folder, so the browser can never download them (NFR-4).
/// - Passwords are hashed with ASP.NET Core's PasswordHasher (salted PBKDF2, an adaptive hash).
/// - Three hand-written hash tables give O(1) lookup by username, registration number and account id.
/// </summary>
public class AccountService
{
    private readonly string _accountsFile;
    private readonly string _assignmentsFile;
    private readonly ILogger<AccountService> _log;
    private readonly PasswordHasher<Account> _hasher = new();
    private readonly object _fileLock = new();

    private readonly List<Account> _accounts = new();
    private readonly List<StaffAssignment> _assignments = new();

    // DSA: hash tables for fast lookup
    private readonly HashTable<Account> _byUsername = new();
    private readonly HashTable<Account> _byRegistrationNo = new();
    private readonly HashTable<Account> _byId = new();

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
    };

    public AccountService(string dataPath, ILogger<AccountService> log)
    {
        _log = log;
        Directory.CreateDirectory(dataPath);
        _accountsFile = Path.Combine(dataPath, "accounts.json");
        _assignmentsFile = Path.Combine(dataPath, "staff_assignments.json");
        Load();
        if (!_accounts.Any(a => a.Role == Roles.Staff))
        {
            SeedDemoStaff();
        }
        else if (!_accounts.Any(a => a.CanManageStaff) && _byUsername.TryGet("supervisor", out Account sup) && sup.Role == Roles.Staff)
        {
            // Data made before FR-1.11: give the existing demo supervisor the manage-staff permission.
            lock (_fileLock) { sup.CanManageStaff = true; Save(); }
            _log.LogInformation("Gave the manage-staff permission to 'supervisor'.");
        }
        _log.LogInformation("Loaded {Count} accounts. Username hash table: {Buckets} buckets, longest chain {Chain}.",
            _accounts.Count, _byUsername.BucketCount, _byUsername.LongestChain());
    }

    // ------------------------------------------------------------ loading and saving
    private void Load()
    {
        if (File.Exists(_accountsFile))
        {
            var list = JsonSerializer.Deserialize<List<Account>>(File.ReadAllText(_accountsFile), JsonOptions) ?? new();
            foreach (var account in list) AddToMemory(account);
        }
        if (File.Exists(_assignmentsFile))
        {
            _assignments.AddRange(
                JsonSerializer.Deserialize<List<StaffAssignment>>(File.ReadAllText(_assignmentsFile), JsonOptions) ?? new());
        }
    }

    private void AddToMemory(Account account)
    {
        _accounts.Add(account);
        _byUsername.Put(account.Username, account);
        _byId.Put(account.AccountId, account);
        if (!string.IsNullOrEmpty(account.RegistrationNo))
        {
            _byRegistrationNo.Put(account.RegistrationNo, account);
        }
    }

    private void Save()
    {
        // Write to a temporary file first, then swap, so a crash never leaves half a file.
        string temp = _accountsFile + ".tmp";
        File.WriteAllText(temp, JsonSerializer.Serialize(_accounts, JsonOptions));
        File.Move(temp, _accountsFile, overwrite: true);
        File.WriteAllText(_assignmentsFile, JsonSerializer.Serialize(_assignments, JsonOptions));
    }

    /// <summary>
    /// Staff accounts never come from public sign-up (FR-1.6). The developer creates the first
    /// supervisor; after that the supervisor creates staff accounts from the website (FR-1.11).
    /// On the very first run four demo staff accounts are created. Their passwords are in the README.
    /// </summary>
    private void SeedDemoStaff()
    {
        var demo = new (string Username, string Name, string Password, string[] Depts)[]
        {
            ("fee.staff", "Fee Section Staff", "Fee@Staff123", new[] { "FEE" }),
            ("admissions.staff", "Admissions Staff", "Adm@Staff123", new[] { "ADMISSIONS" }),
            ("exam.staff", "Examination Staff", "Exam@Staff123", new[] { "EXAM" }),
            ("supervisor", "Staff Supervisor", "Super@Staff123", new[] { "FEE", "ADMISSIONS", "EXAM" }),
        };
        lock (_fileLock)
        {
            foreach (var d in demo)
            {
                AddStaffInMemory(d.Username, d.Name, d.Password, d.Depts, canManageStaff: d.Username == "supervisor");
            }
            Save();
        }
        _log.LogInformation("Created the demo staff accounts in {File}.", _accountsFile);
    }

    private Account AddStaffInMemory(string username, string name, string password, string[] departments, bool canManageStaff)
    {
        int number = _accounts.Count(a => a.Role == Roles.Staff) + 1;
        string id;
        do { id = $"ST-{number++:D2}"; } while (_byId.ContainsKey(id));
        var account = new Account
        {
            AccountId = id,
            Role = Roles.Staff,
            FullName = name,
            Username = username,
            CreatedAt = DateTimeOffset.Now,
            CanManageStaff = canManageStaff,
        };
        account.PasswordHash = _hasher.HashPassword(account, password);
        AddToMemory(account);
        foreach (string dept in departments)
        {
            _assignments.Add(new StaffAssignment { StaffAccountId = account.AccountId, DepartmentCode = dept });
        }
        return account;
    }

    /// <summary>
    /// Used by "dotnet run -- add-staff ..." so the developer can add staff accounts.
    /// Only this command can create a supervisor (an account that may manage staff).
    /// </summary>
    public string AddStaff(string username, string name, string password, string[] departments, bool canManageStaff)
    {
        lock (_fileLock)
        {
            if (_byUsername.ContainsKey(username)) return "That username already exists.";
            if (departments.Length == 0 || departments.Any(d => !Departments.IsValid(d)))
                return "Departments must be FEE, ADMISSIONS and/or EXAM.";
            AddStaffInMemory(username, name, password, departments.Distinct().ToArray(), canManageStaff);
            Save();
            return "";
        }
    }

    // ------------------------------------------------------------ staff management by the supervisor (FR-1.11 to FR-1.14)

    /// <summary>Creates an ordinary staff account. It never gets the manage-staff permission.</summary>
    public (Dictionary<string, string> Errors, Account? Account) CreateStaff(CreateStaffRequest form)
    {
        var errors = new Dictionary<string, string>();
        void Check(string field, string message)
        {
            if (message.Length > 0) errors[field] = message;
        }
        Check("fullName", ValidateFullName(form.FullName));
        Check("username", ValidateUsername(form.Username));
        Check("password", ValidatePassword(form.Password, form.Username));
        string[] depts = (form.Departments ?? Array.Empty<string>())
            .Select(d => (d ?? "").Trim().ToUpperInvariant()).Distinct().ToArray();
        if (depts.Length == 0 || depts.Any(d => !Departments.IsValid(d)))
            errors["departments"] = "Choose at least one department.";

        lock (_fileLock)
        {
            string username = (form.Username ?? "").Trim();
            if (!errors.ContainsKey("username") && _byUsername.ContainsKey(username))
                errors["username"] = "That username is already taken. Try a different one.";
            if (errors.Count > 0) return (errors, null);

            string name = Regex.Replace(form.FullName!.Trim(), @"\s+", " ");
            Account account = AddStaffInMemory(username, name, form.Password!, depts, canManageStaff: false);
            Save();
            return (errors, account);
        }
    }

    /// <summary>All staff accounts, oldest first.</summary>
    public List<Account> StaffAccounts()
    {
        lock (_fileLock) return _accounts.Where(a => a.Role == Roles.Staff).ToList();
    }

    /// <summary>
    /// Finds a staff account that a supervisor is allowed to change. Supervisors themselves
    /// (including the one asking) cannot be changed from the website, so nobody can lock
    /// out the last supervisor. Returns an error message, or "".
    /// </summary>
    private string ManageableStaff(string accountId, out Account account)
    {
        if (!_byId.TryGet(accountId, out account) || account.Role != Roles.Staff) return "Staff account not found.";
        if (account.CanManageStaff) return "Supervisor accounts can only be changed by the project developer.";
        return "";
    }

    /// <summary>Deactivates or reactivates a staff account (FR-1.12). Nothing is deleted.</summary>
    public string SetActive(string accountId, bool active)
    {
        lock (_fileLock)
        {
            string problem = ManageableStaff(accountId, out Account account);
            if (problem.Length > 0) return problem;
            account.Active = active;
            Save();
            return "";
        }
    }

    /// <summary>Sets a new password for a staff account (FR-1.13).</summary>
    public string ResetPassword(string accountId, string? password)
    {
        lock (_fileLock)
        {
            string problem = ManageableStaff(accountId, out Account account);
            if (problem.Length > 0) return problem;
            string weak = ValidatePassword(password, account.Username);
            if (weak.Length > 0) return weak;
            account.PasswordHash = _hasher.HashPassword(account, password!);
            Save();
            return "";
        }
    }

    // ------------------------------------------------------------ validation (FR-1.2, FR-1.10)
    private static readonly Regex NameRule = new(@"^[A-Za-z][A-Za-z .'-]*$");
    private static readonly Regex UsernameRule = new(@"^[A-Za-z][A-Za-z0-9._]*$");
    private static readonly Regex RegistrationRule = new(@"^\d{4}-[A-Za-z]{2,5}-\d{1,4}$");
    private static readonly string[] CommonPasswords =
        { "password", "qwerty", "123456", "letmein", "welcome", "admin123", "iloveyou", "abc123", "passw0rd" };

    public static string ValidateFullName(string? v)
    {
        v = (v ?? "").Trim();
        if (v.Length == 0) return "Enter your full name.";
        if (v.Length < 3 || v.Length > 50) return "Your name must be 3 to 50 characters long.";
        if (!NameRule.IsMatch(v)) return "Use letters, spaces, dots, hyphens or apostrophes only.";
        return "";
    }

    public static string ValidateRegistrationNo(string? v)
    {
        v = (v ?? "").Trim();
        if (v.Length == 0) return "Enter your university registration number.";
        if (!RegistrationRule.IsMatch(v)) return "Use the format 2025-DS-157.";
        return "";
    }

    public static string ValidateUsername(string? v)
    {
        v = (v ?? "").Trim();
        if (v.Length == 0) return "Choose a username.";
        if (v.Length < 4 || v.Length > 20) return "Your username must be 4 to 20 characters long.";
        if (!char.IsLetter(v[0])) return "Your username must start with a letter.";
        if (!UsernameRule.IsMatch(v)) return "Use letters, numbers, dots or underscores only.";
        return "";
    }

    public static string ValidatePassword(string? pw, string? username)
    {
        pw ??= "";
        string lower = pw.ToLowerInvariant();
        string user = (username ?? "").Trim().ToLowerInvariant();
        if (pw.Length == 0) return "Create a password.";
        if (pw.Length < 8 || pw.Length > 64) return "Your password must be 8 to 64 characters long.";
        if (!pw.Any(char.IsUpper)) return "Your password needs an uppercase letter.";
        if (!pw.Any(char.IsLower)) return "Your password needs a lowercase letter.";
        if (!pw.Any(char.IsDigit)) return "Your password needs a number.";
        if (pw.All(char.IsLetterOrDigit)) return "Your password needs a special character, like ! @ # $.";
        if (pw.Any(char.IsWhiteSpace)) return "Your password cannot contain spaces.";
        if (CommonPasswords.Any(lower.Contains) || (user.Length >= 3 && lower.Contains(user)))
            return "Do not use a common password or your username.";
        return "";
    }

    // ------------------------------------------------------------ public operations
    // Reads also take the lock, because a Put() from another request may be resizing the table.
    public bool IsUsernameTaken(string username)
    {
        lock (_fileLock) return _byUsername.ContainsKey(username.Trim());
    }

    /// <summary>Registers a student. Returns a dictionary of field errors, or the new account.</summary>
    public (Dictionary<string, string> Errors, Account? Account) Register(RegisterRequest form)
    {
        var errors = new Dictionary<string, string>();
        void Check(string field, string message)
        {
            if (message.Length > 0) errors[field] = message;
        }

        Check("fullName", ValidateFullName(form.FullName));
        Check("registrationNo", ValidateRegistrationNo(form.RegistrationNo));
        Check("username", ValidateUsername(form.Username));
        Check("password", ValidatePassword(form.Password, form.Username));

        lock (_fileLock)       // the duplicate check and the insert happen together
        {
            string username = (form.Username ?? "").Trim();
            string regNo = (form.RegistrationNo ?? "").Trim().ToUpperInvariant();
            if (!errors.ContainsKey("username") && _byUsername.ContainsKey(username))
                errors["username"] = "That username is already taken. Try a different one.";
            if (!errors.ContainsKey("registrationNo") && _byRegistrationNo.ContainsKey(regNo))
                errors["registrationNo"] = "An account with this registration number already exists. Sign in instead.";
            if (errors.Count > 0) return (errors, null);

            int number = _accounts.Count(a => a.Role == Roles.Student) + 1;
            string id;
            do { id = $"S-{number++:D4}"; } while (_byId.ContainsKey(id));   // unique account id (FR-1.3)

            var account = new Account
            {
                AccountId = id,
                Role = Roles.Student,
                FullName = Regex.Replace(form.FullName!.Trim(), @"\s+", " "),
                RegistrationNo = regNo,
                Username = username,
                CreatedAt = DateTimeOffset.Now,
            };
            account.PasswordHash = _hasher.HashPassword(account, form.Password!);
            AddToMemory(account);
            Save();
            return (errors, account);
        }
    }

    /// <summary>Checks a username and password. Returns null when they do not match.</summary>
    public Account? VerifyLogin(string username, string password)
    {
        Account account;
        lock (_fileLock)
        {
            if (!_byUsername.TryGet(username.Trim(), out account)) return null;
        }
        var result = _hasher.VerifyHashedPassword(account, account.PasswordHash, password);
        return result == PasswordVerificationResult.Failed ? null : account;
    }

    public Account? FindById(string accountId)
    {
        lock (_fileLock) return _byId.TryGet(accountId, out Account a) ? a : null;
    }

    public string[] DepartmentsOf(string staffAccountId)
    {
        lock (_fileLock)
        {
            return _assignments.Where(a => a.StaffAccountId == staffAccountId)
                               .Select(a => a.DepartmentCode)
                               .Where(Departments.IsValid)
                               .Distinct()
                               .ToArray();
        }
    }
}
