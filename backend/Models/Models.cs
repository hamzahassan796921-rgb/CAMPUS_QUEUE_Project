namespace CampusQueue.Backend.Models;

/// <summary>One account record in data/accounts.json (SRS Table 3.7).</summary>
public class Account
{
    public string AccountId { get; set; } = "";
    public string Role { get; set; } = Roles.Student;         // STUDENT or STAFF
    public string FullName { get; set; } = "";
    public string? RegistrationNo { get; set; }               // students only
    public string Username { get; set; } = "";
    public string PasswordHash { get; set; } = "";            // salted adaptive hash, never the password
    public DateTimeOffset CreatedAt { get; set; }
    public bool CanManageStaff { get; set; }                  // staff supervisor permission (FR-1.11)
    public bool Active { get; set; } = true;                  // deactivated accounts cannot sign in (FR-1.12)
}

/// <summary>One row of data/staff_assignments.json (SRS Table 3.8).</summary>
public class StaffAssignment
{
    public string StaffAccountId { get; set; } = "";
    public string DepartmentCode { get; set; } = "";
}

public static class Roles
{
    public const string Student = "STUDENT";
    public const string Staff = "STAFF";
}

/// <summary>The three departments and their protocol codes (SRS Table 3.3).</summary>
public static class Departments
{
    public static readonly string[] Codes = { "FEE", "ADMISSIONS", "EXAM" };

    public static readonly Dictionary<string, string> Names = new()
    {
        ["FEE"] = "Fee Section",
        ["ADMISSIONS"] = "Admissions Office",
        ["EXAM"] = "Examination Section",
    };

    public static bool IsValid(string? code) => code != null && Names.ContainsKey(code);
}

// ---------- request bodies sent by the browser ----------
public record RegisterRequest(string? FullName, string? RegistrationNo, string? Username, string? Password);
public record LoginRequest(string? Username, string? Password, string? Role, bool Keep);
public record TokenRequest(string? Dept);
public record ContactRequest(string? Name, string? Email, string? Message);
public record CreateStaffRequest(string? FullName, string? Username, string? Password, string[]? Departments);
public record ResetPasswordRequest(string? Password);

/// <summary>
/// Fair-call timing rules (SRS BR-9):
///  - a recall is allowed RecallAfterSeconds after the call or the previous recall, at most MaxRecalls times;
///  - a skip needs at least one recall and SkipAfterRecallSeconds after the latest recall.
/// Mark completed is always allowed.
/// </summary>
public record CallRules(int RecallAfterSeconds, int SkipAfterRecallSeconds, int MaxRecalls)
{
    /// <summary>Returns "" when the action is allowed now, otherwise a message for the staff member.</summary>
    public string Check(string action, System.Text.Json.Nodes.JsonObject token, DateTimeOffset now)
    {
        int recalls = (int?)token["recalls"] ?? 0;
        DateTimeOffset? called = Parse((string?)token["firstCalledAt"]);
        DateTimeOffset? lastRecall = Parse((string?)token["lastRecallAt"]);
        if (called == null) return "";

        if (action == "recall")
        {
            if (recalls >= MaxRecalls) return $"This token has already been recalled {MaxRecalls} times. Skip it or mark it completed.";
            DateTimeOffset allowedAt = (recalls == 0 ? called.Value : lastRecall ?? called.Value).AddSeconds(RecallAfterSeconds);
            if (now < allowedAt) return $"Give the student time to arrive. You can recall in {Wait(allowedAt - now)}.";
        }
        else if (action == "skip")
        {
            if (recalls == 0) return "Recall the token at least once before skipping it.";
            DateTimeOffset allowedAt = (lastRecall ?? called.Value).AddSeconds(SkipAfterRecallSeconds);
            if (now < allowedAt) return $"The student still has time to arrive. You can skip in {Wait(allowedAt - now)}.";
        }
        return "";
    }

    private static DateTimeOffset? Parse(string? s) => DateTimeOffset.TryParse(s, out var d) ? d : null;

    private static string Wait(TimeSpan t)
    {
        int s = (int)Math.Ceiling(t.TotalSeconds);
        return $"{s / 60}:{s % 60:D2}";
    }
}
