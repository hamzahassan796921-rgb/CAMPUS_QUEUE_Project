// =====================================================================
//  CampusQueue - C# ASP.NET Core backend
//
//  Browser  --HTTP-->  this backend  --TCP-->  Python queue server
//
//  This program:
//   - serves the website (HTML, CSS, JavaScript) from ../campusqueue
//   - registers and signs in users (JSON accounts, hashed passwords, cookie sessions)
//   - checks roles, staff department assignments and token ownership
//   - forwards valid queue commands to the Python server over TCP (QueueGateway)
//   - serves the statistics made by the Python analysis script (ReportService)
//  It never keeps its own copy of the queues (SRS NFR-3).
// =====================================================================
using System.Collections.Concurrent;
using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Nodes;
using CampusQueue.Backend.Models;
using CampusQueue.Backend.Services;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.Extensions.FileProviders;

// Use the project folder as the content root, so relative paths in appsettings.json
// work no matter which folder "dotnet run" is started from.
string projectDir = FindProjectDir();
var builder = WebApplication.CreateBuilder(new WebApplicationOptions { Args = args, ContentRootPath = projectDir });

var settings = builder.Configuration.GetSection("CampusQueue");
string frontendPath = Path.GetFullPath(Path.Combine(projectDir, settings["FrontendPath"] ?? "../campusqueue"));
string dataPath = Path.GetFullPath(Path.Combine(projectDir, settings["DataPath"] ?? "../data"));

builder.Services.AddSingleton(sp => new AccountService(dataPath, sp.GetRequiredService<ILogger<AccountService>>()));
builder.Services.AddSingleton(sp => new QueueGateway(
    settings["QueueServerHost"] ?? "127.0.0.1",
    int.Parse(settings["QueueServerPort"] ?? "5050"),
    int.Parse(settings["TcpTimeoutMs"] ?? "3000"),
    sp.GetRequiredService<ILogger<QueueGateway>>()));
builder.Services.AddSingleton(new ReportService(dataPath));

// Fair-call timing rules (BR-9). Kept in appsettings.json so they can be changed without code.
var callRules = new CallRules(
    int.Parse(settings["RecallAfterSeconds"] ?? "60"),
    int.Parse(settings["SkipAfterRecallSeconds"] ?? "120"),
    int.Parse(settings["MaxRecalls"] ?? "3"));

// ---------- sessions: signed cookie + a server-side list of live session ids ----------
// Signing out removes the session id, so the old cookie stops working (FR-1.10).
// Each live session id maps to its account id, so a password reset can end that person's sessions.
var liveSessions = new ConcurrentDictionary<string, string>();
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(options =>
    {
        options.Cookie.Name = "CampusQueue.Session";
        options.Cookie.HttpOnly = true;
        options.Cookie.SameSite = SameSiteMode.Strict;
        options.ExpireTimeSpan = TimeSpan.FromDays(7);
        options.SlidingExpiration = true;
        options.Events.OnRedirectToLogin = ctx => { ctx.Response.StatusCode = 401; return Task.CompletedTask; };
        options.Events.OnRedirectToAccessDenied = ctx => { ctx.Response.StatusCode = 403; return Task.CompletedTask; };
        options.Events.OnValidatePrincipal = ctx =>
        {
            string? sid = ctx.Principal?.FindFirstValue("sid");
            string? id = ctx.Principal?.FindFirstValue(ClaimTypes.NameIdentifier);
            var accounts = ctx.HttpContext.RequestServices.GetRequiredService<AccountService>();
            // A deactivated account is signed out on its next request (FR-1.12).
            if (sid == null || id == null || !liveSessions.ContainsKey(sid) || accounts.FindById(id)?.Active != true)
                ctx.RejectPrincipal();
            return Task.CompletedTask;
        };
    });
builder.Services.AddAuthorization(options =>
{
    options.AddPolicy("Student", p => p.RequireRole(Roles.Student));
    options.AddPolicy("Staff", p => p.RequireRole(Roles.Staff));
});

var app = builder.Build();

// "dotnet run -- add-staff <username> "<Full Name>" <password> FEE,EXAM [--supervisor]"
// The developer uses this to create a supervisor (FR-1.6). The supervisor then adds staff from the website.
if (args.Length > 0 && args[0] == "add-staff")
{
    bool supervisor = args.Length == 6 && args[5] == "--supervisor";
    if (args.Length != 5 && !supervisor)
    {
        Console.WriteLine("Usage: dotnet run -- add-staff <username> \"<Full Name>\" <password> FEE,ADMISSIONS,EXAM [--supervisor]");
        return;
    }
    var accounts = app.Services.GetRequiredService<AccountService>();
    string problem = accounts.AddStaff(args[1], args[2], args[3], args[4].ToUpperInvariant().Split(',', StringSplitOptions.RemoveEmptyEntries), supervisor);
    Console.WriteLine(problem.Length == 0 ? $"{(supervisor ? "Supervisor" : "Staff")} account '{args[1]}' added." : problem);
    return;
}

// ---------- website files ----------
if (!Directory.Exists(frontendPath))
{
    throw new DirectoryNotFoundException($"Website folder not found: {frontendPath}");
}
var files = new PhysicalFileProvider(frontendPath);
app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = files });
app.UseStaticFiles(new StaticFileOptions
{
    FileProvider = files,
    OnPrepareResponse = ctx => ctx.Context.Response.Headers.CacheControl = "no-cache",
});

app.UseAuthentication();
app.UseAuthorization();

app.Logger.LogInformation("Website folder: {Path}", frontendPath);
app.Logger.LogInformation("Data folder:    {Path}", dataPath);
app.Logger.LogInformation("Queue server:   {Host}:{Port} (TCP)", settings["QueueServerHost"], settings["QueueServerPort"]);

// ---------- helpers ----------
static string AccountIdOf(ClaimsPrincipal user) => user.FindFirstValue(ClaimTypes.NameIdentifier)!;

static IResult Fail(int status, string code, string message) =>
    Results.Json(new { ok = false, code, error = message }, statusCode: status);

// Python error code -> HTTP status code
static IResult FromError(QueueReply reply) => reply.Code switch
{
    "SERVICE_UNAVAILABLE" => Fail(503, reply.Code, reply.Message),
    "TOKEN_NOT_FOUND" => Fail(404, reply.Code, reply.Message),
    "NOT_OWNER" => Fail(403, reply.Code, reply.Message),
    "INVALID_COMMAND" or "INVALID_DEPARTMENT" => Fail(400, reply.Code, reply.Message),
    "HISTORY_WRITE_FAILED" => Fail(500, reply.Code, reply.Message),
    _ => Fail(409, reply.Code, reply.Message),      // ACTIVE_TOKEN_EXISTS, INVALID_STATE, QUEUE_EMPTY, SLOT_OCCUPIED
};

static IResult Ok(JsonObject data)
{
    data["ok"] = true;
    return Results.Json(data);
}

// The timing rules and the server clock, so both pages count down from the same time
JsonObject RulesJson() => new()
{
    ["recallAfterSeconds"] = callRules.RecallAfterSeconds,
    ["skipAfterRecallSeconds"] = callRules.SkipAfterRecallSeconds,
    ["maxRecalls"] = callRules.MaxRecalls,
    ["serverTime"] = DateTimeOffset.Now.ToString("o"),
};

JsonObject UserJson(Account account, AccountService accounts) => new()
{
    ["accountId"] = account.AccountId,
    ["role"] = account.Role == Roles.Staff ? "staff" : "student",
    ["username"] = account.Username,
    ["name"] = account.FullName,
    ["registrationNo"] = account.RegistrationNo,
    ["createdAt"] = account.CreatedAt.ToString("o"),
    ["departments"] = new JsonArray(accounts.DepartmentsOf(account.AccountId).Select(d => (JsonNode)d!).ToArray()),
    ["canManageStaff"] = account.CanManageStaff,
};

// Adds the student's name and registration number to a token (staff panel). Uses the C# hash table.
void AddStudentDetails(JsonObject? token, AccountService accounts)
{
    if (token == null) return;
    string? id = (string?)token["studentAccountId"];
    Account? student = id == null ? null : accounts.FindById(id);
    token["studentName"] = student?.FullName ?? id;
    token["registrationNo"] = student?.RegistrationNo;
}

bool StaffHas(ClaimsPrincipal user, string dept, AccountService accounts) =>
    accounts.DepartmentsOf(AccountIdOf(user)).Contains(dept);

// The permission is read from the account on every request, never trusted from the browser (FR-1.11).
bool CanManageStaff(ClaimsPrincipal user, AccountService accounts) =>
    accounts.FindById(AccountIdOf(user))?.CanManageStaff == true;

// Ends every open session of one account (used after a password reset)
void EndSessionsOf(string accountId)
{
    foreach (var pair in liveSessions)
        if (pair.Value == accountId) liveSessions.TryRemove(pair.Key, out _);
}

// =====================================================================
//  Accounts (FR-1)
// =====================================================================
app.MapGet("/api/auth/me", (ClaimsPrincipal user, AccountService accounts) =>
{
    if (user.Identity?.IsAuthenticated != true) return Ok(new JsonObject { ["user"] = null });
    Account? account = accounts.FindById(AccountIdOf(user));
    return Ok(new JsonObject { ["user"] = account == null ? null : UserJson(account, accounts) });
});

app.MapGet("/api/auth/username-available", (string? username, AccountService accounts) =>
{
    string problem = AccountService.ValidateUsername(username);
    bool available = problem.Length == 0 && !accounts.IsUsernameTaken(username!);
    return Ok(new JsonObject { ["available"] = available, ["message"] = problem });
});

app.MapPost("/api/auth/register", (RegisterRequest form, AccountService accounts) =>
{
    var (errors, account) = accounts.Register(form);
    if (account == null)
    {
        var errorJson = new JsonObject();
        foreach (var e in errors) errorJson[e.Key] = e.Value;
        return Results.Json(new JsonObject { ["ok"] = false, ["errors"] = errorJson }, statusCode: 400);
    }
    app.Logger.LogInformation("Registered student {Id} ({User})", account.AccountId, account.Username);
    return Ok(new JsonObject { ["username"] = account.Username });
});

app.MapPost("/api/auth/login", async (LoginRequest form, HttpContext http, AccountService accounts) =>
{
    if (string.IsNullOrWhiteSpace(form.Username) || string.IsNullOrEmpty(form.Password))
        return Fail(400, "INVALID_INPUT", "Enter your username and password.");

    Account? account = accounts.VerifyLogin(form.Username, form.Password);
    if (account == null)
        return Fail(401, "BAD_CREDENTIALS", "Incorrect username or password. Check both and try again.");
    if (!account.Active)
        return Fail(403, "ACCOUNT_DEACTIVATED", "This account has been deactivated. Please contact your supervisor.");

    // Clear message when the wrong "I am a" option is selected
    string wanted = form.Role == "staff" ? Roles.Staff : Roles.Student;
    if (account.Role != wanted)
    {
        return Fail(401, "WRONG_ROLE", account.Role == Roles.Staff
            ? "This is a staff account. Select \"Staff member\" above and sign in again."
            : "This is a student account. Select \"Student\" above and sign in again.");
    }

    string sid = Guid.NewGuid().ToString("N");
    liveSessions[sid] = account.AccountId;
    var claims = new List<Claim>
    {
        new(ClaimTypes.NameIdentifier, account.AccountId),
        new(ClaimTypes.Name, account.Username),
        new(ClaimTypes.Role, account.Role),
        new("sid", sid),
    };
    var principal = new ClaimsPrincipal(new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme));
    await http.SignInAsync(principal, new AuthenticationProperties { IsPersistent = form.Keep });
    app.Logger.LogInformation("Signed in {Role} {User}", account.Role, account.Username);
    return Ok(new JsonObject { ["user"] = UserJson(account, accounts) });
});

app.MapPost("/api/auth/logout", async (HttpContext http) =>
{
    string? sid = http.User.FindFirstValue("sid");
    if (sid != null) liveSessions.TryRemove(sid, out _);      // the old cookie is now useless
    await http.SignOutAsync();
    return Ok(new JsonObject());
});

// =====================================================================
//  Queue status for everyone signed in (FR-3.4, FR-5)
// =====================================================================
app.MapGet("/api/queues", async (ClaimsPrincipal user, QueueGateway gateway) =>
{
    bool isStaff = user.IsInRole(Roles.Staff);
    string me = AccountIdOf(user);
    var result = new JsonObject();
    foreach (string dept in Departments.Codes)
    {
        // Students ask with their own id; staff only need the public summary.
        QueueReply reply = isStaff
            ? await gateway.SendAsync("GET_QUEUE", dept)
            : await gateway.SendAsync("GET_STATUS", dept, me);
        if (!reply.Ok) return FromError(reply);
        reply.Data!.Remove("waiting");
        reply.Data.Remove("current");
        reply.Data.Remove("myToken");
        result[dept] = reply.Data;
    }
    return Ok(new JsonObject { ["departments"] = result });
}).RequireAuthorization();

// =====================================================================
//  Student token operations (FR-3)
// =====================================================================
app.MapGet("/api/tokens/mine", async (ClaimsPrincipal user, QueueGateway gateway) =>
{
    var mine = new JsonArray();
    foreach (string dept in Departments.Codes)
    {
        QueueReply reply = await gateway.SendAsync("GET_STATUS", dept, AccountIdOf(user));
        if (!reply.Ok) return FromError(reply);
        if (reply.Data!["myToken"] is JsonObject token) mine.Add(token.DeepClone());
    }
    return Ok(new JsonObject { ["tokens"] = mine, ["rules"] = RulesJson() });
}).RequireAuthorization("Student");

app.MapPost("/api/tokens", async (TokenRequest body, ClaimsPrincipal user, QueueGateway gateway) =>
{
    if (!Departments.IsValid(body.Dept)) return Fail(400, "INVALID_DEPARTMENT", "Choose Fee Section, Admissions Office or Examination Section.");
    QueueReply reply = await gateway.SendAsync("GET_TOKEN", body.Dept!, AccountIdOf(user));
    return reply.Ok ? Ok(new JsonObject { ["token"] = reply.Data }) : FromError(reply);
}).RequireAuthorization("Student");

app.MapPost("/api/tokens/{tokenUid}/cancel", async (string tokenUid, ClaimsPrincipal user, QueueGateway gateway) =>
{
    // The student id comes from the session, so a student can only cancel their own token (FR-1.9)
    QueueReply reply = await gateway.SendAsync("CANCEL", tokenUid, AccountIdOf(user));
    return reply.Ok ? Ok(new JsonObject { ["token"] = reply.Data }) : FromError(reply);
}).RequireAuthorization("Student");

// =====================================================================
//  Staff panel (FR-4)
// =====================================================================
app.MapGet("/api/staff/{dept}/queue", async (string dept, ClaimsPrincipal user, QueueGateway gateway, AccountService accounts) =>
{
    if (!StaffHas(user, dept, accounts)) return Fail(403, "NOT_ASSIGNED", "You are not assigned to this department.");
    QueueReply reply = await gateway.SendAsync("GET_QUEUE", dept);
    if (!reply.Ok) return FromError(reply);
    AddStudentDetails(reply.Data!["current"] as JsonObject, accounts);
    foreach (JsonNode? row in reply.Data["waiting"]!.AsArray()) AddStudentDetails(row as JsonObject, accounts);
    reply.Data["rules"] = RulesJson();
    return Ok(reply.Data);
}).RequireAuthorization("Staff");

app.MapPost("/api/staff/{dept}/{action}", async (string dept, string action, ClaimsPrincipal user, QueueGateway gateway, AccountService accounts) =>
{
    if (!StaffHas(user, dept, accounts)) return Fail(403, "NOT_ASSIGNED", "You are not assigned to this department.");

    QueueReply reply;
    if (action == "call-next")
    {
        reply = await gateway.SendAsync("CALL_NEXT", dept);
    }
    else if (action is "recall" or "complete" or "skip")
    {
        // These act on the token currently being served in THIS department, so first ask which one it is.
        QueueReply status = await gateway.SendAsync("GET_QUEUE", dept);
        if (!status.Ok) return FromError(status);
        string? current = (string?)status.Data!["current"]?["tokenUid"];
        if (current == null) return Fail(409, "INVALID_STATE", "No token is being served right now.");

        // Fair-call rules (BR-9): the student must get time to reach the counter before a recall or a skip.
        string problem = callRules.Check(action, status.Data["current"]!.AsObject(), DateTimeOffset.Now);
        if (problem.Length > 0) return Fail(409, "TOO_EARLY", problem);

        reply = await gateway.SendAsync(action.ToUpperInvariant(), current);
    }
    else
    {
        return Fail(404, "UNKNOWN_ACTION", "Unknown staff action.");
    }

    if (!reply.Ok) return FromError(reply);
    AddStudentDetails(reply.Data, accounts);
    app.Logger.LogInformation("Staff {User}: {Action} in {Dept} -> {Token}", user.Identity!.Name, action, dept, (string?)reply.Data!["displayNumber"]);
    return Ok(new JsonObject { ["token"] = reply.Data });
}).RequireAuthorization("Staff");

app.MapGet("/api/staff/lookup", async (string? q, ClaimsPrincipal user, QueueGateway gateway, AccountService accounts) =>
{
    QueueReply reply = await gateway.SendAsync("FIND", (q ?? "").Trim().ToUpperInvariant());
    if (!reply.Ok) return FromError(reply);
    if (!StaffHas(user, (string)reply.Data!["departmentCode"]!, accounts))
        return Fail(403, "NOT_ASSIGNED", "That token belongs to a department you are not assigned to.");
    AddStudentDetails(reply.Data, accounts);
    return Ok(new JsonObject { ["token"] = reply.Data });
}).RequireAuthorization("Staff");

// =====================================================================
//  Staff account management (FR-1.11 to FR-1.14) - supervisor only
//  Roles stay STUDENT and STAFF; a supervisor is a staff account with the
//  manage-staff permission. Every change is written to the log.
// =====================================================================
JsonObject StaffJson(Account a, AccountService accounts) => new()
{
    ["accountId"] = a.AccountId,
    ["name"] = a.FullName,
    ["username"] = a.Username,
    ["departments"] = new JsonArray(accounts.DepartmentsOf(a.AccountId).Select(d => (JsonNode)d!).ToArray()),
    ["supervisor"] = a.CanManageStaff,
    ["active"] = a.Active,
    ["createdAt"] = a.CreatedAt.ToString("o"),
};

app.MapGet("/api/manage/staff", (ClaimsPrincipal user, AccountService accounts) =>
{
    if (!CanManageStaff(user, accounts)) return Fail(403, "NOT_SUPERVISOR", "Only a supervisor can manage staff accounts.");
    var list = new JsonArray(accounts.StaffAccounts().Select(a => (JsonNode)StaffJson(a, accounts)).ToArray());
    return Ok(new JsonObject { ["staff"] = list });
}).RequireAuthorization("Staff");

app.MapPost("/api/manage/staff", (CreateStaffRequest form, ClaimsPrincipal user, AccountService accounts) =>
{
    if (!CanManageStaff(user, accounts)) return Fail(403, "NOT_SUPERVISOR", "Only a supervisor can manage staff accounts.");
    var (errors, account) = accounts.CreateStaff(form);
    if (account == null)
    {
        var errorJson = new JsonObject();
        foreach (var e in errors) errorJson[e.Key] = e.Value;
        return Results.Json(new JsonObject { ["ok"] = false, ["errors"] = errorJson }, statusCode: 400);
    }
    app.Logger.LogInformation("Supervisor {By} created staff account {Id} ({User})", user.Identity!.Name, account.AccountId, account.Username);
    return Ok(new JsonObject { ["staff"] = StaffJson(account, accounts) });
}).RequireAuthorization("Staff");

app.MapPost("/api/manage/staff/{accountId}/{action}", (string accountId, string action, ResetPasswordRequest? body, ClaimsPrincipal user, AccountService accounts) =>
{
    if (!CanManageStaff(user, accounts)) return Fail(403, "NOT_SUPERVISOR", "Only a supervisor can manage staff accounts.");
    string problem = action switch
    {
        "deactivate" => accounts.SetActive(accountId, false),
        "activate" => accounts.SetActive(accountId, true),
        "reset-password" => accounts.ResetPassword(accountId, body?.Password),
        _ => "UNKNOWN",
    };
    if (problem == "UNKNOWN") return Fail(404, "UNKNOWN_ACTION", "Unknown action.");
    if (problem.Length > 0) return Fail(400, "INVALID_INPUT", problem);
    if (action != "activate") EndSessionsOf(accountId);       // sign the person out everywhere
    app.Logger.LogInformation("Supervisor {By}: {Action} staff account {Id}", user.Identity!.Name, action, accountId);
    return Ok(new JsonObject { ["staff"] = StaffJson(accounts.FindById(accountId)!, accounts) });
}).RequireAuthorization("Staff");

// =====================================================================
//  Statistics dashboard (FR-8.8, FR-8.9) - staff only
// =====================================================================
app.MapGet("/api/reports", (ReportService reports) => Results.Json(reports.GetReport()))
   .RequireAuthorization("Staff");

app.MapGet("/api/reports/chart/{name}", (string name, ReportService reports) =>
{
    string? path = reports.ChartPath(name);
    return path == null ? Results.NotFound() : Results.File(path, "image/png");
}).RequireAuthorization("Staff");

// =====================================================================
//  Contact form: messages are saved to data/messages.json for the team
// =====================================================================
var messageLock = new object();
app.MapPost("/api/contact", (ContactRequest form) =>
{
    string name = (form.Name ?? "").Trim(), email = (form.Email ?? "").Trim(), message = (form.Message ?? "").Trim();
    if (AccountService.ValidateFullName(name).Length > 0 || !email.Contains('@') || message.Length < 10 || message.Length > 1000)
        return Fail(400, "INVALID_INPUT", "Check your name, email address and message.");
    lock (messageLock)
    {
        string file = Path.Combine(dataPath, "messages.json");
        var list = File.Exists(file) ? JsonNode.Parse(File.ReadAllText(file))!.AsArray() : new JsonArray();
        list.Add(new JsonObject { ["name"] = name, ["email"] = email, ["message"] = message, ["sentAt"] = DateTimeOffset.Now.ToString("o") });
        File.WriteAllText(file, list.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
    }
    return Ok(new JsonObject());
});

// Unknown /api addresses return JSON, not the website
app.MapFallback("/api/{**rest}", () => Fail(404, "NOT_FOUND", "Unknown API address."));

app.Run();

static string FindProjectDir()
{
    string? dir = AppContext.BaseDirectory;
    while (dir != null && !File.Exists(Path.Combine(dir, "CampusQueue.Backend.csproj")))
    {
        dir = Path.GetDirectoryName(dir);
    }
    return dir ?? Directory.GetCurrentDirectory();
}
