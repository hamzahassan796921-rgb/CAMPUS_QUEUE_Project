// =====================================================================
//  CampusQueue - C# ASP.NET Core backend  (Sequence 1: skeleton)
//
//  Browser  --HTTP-->  this backend  --TCP-->  Python queue server
//
//  In this first version the backend only:
//   - starts a web server on http://localhost:5000 (appsettings.json)
//   - talks to the Python queue server over TCP through QueueGateway
//   - shows the live queue of each department at /api/queues
//  Sign-in, accounts, tokens, staff actions and reports come in Sequence 2.
// =====================================================================
using System.Text.Json.Nodes;
using CampusQueue.Backend.Models;
using CampusQueue.Backend.Services;
using Microsoft.Extensions.FileProviders;

// Use the project folder as the content root, so relative paths in appsettings.json
// work no matter which folder "dotnet run" is started from.
string projectDir = FindProjectDir();
var builder = WebApplication.CreateBuilder(new WebApplicationOptions { Args = args, ContentRootPath = projectDir });

var settings = builder.Configuration.GetSection("CampusQueue");
string frontendPath = Path.GetFullPath(Path.Combine(projectDir, settings["FrontendPath"] ?? "../campusqueue"));

builder.Services.AddSingleton(sp => new QueueGateway(
    settings["QueueServerHost"] ?? "127.0.0.1",
    int.Parse(settings["QueueServerPort"] ?? "5050"),
    int.Parse(settings["TcpTimeoutMs"] ?? "3000"),
    sp.GetRequiredService<ILogger<QueueGateway>>()));

var app = builder.Build();

// ---------- website files (the website folder is added in Sequence 3) ----------
if (Directory.Exists(frontendPath))
{
    var files = new PhysicalFileProvider(frontendPath);
    app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = files });
    app.UseStaticFiles(new StaticFileOptions { FileProvider = files });
}
else
{
    app.Logger.LogWarning("Website folder not found yet: {Path}. Only the /api addresses work.", frontendPath);
}

app.Logger.LogInformation("Queue server:   {Host}:{Port} (TCP)", settings["QueueServerHost"], settings["QueueServerPort"]);

// ---------- helpers ----------
static IResult Fail(int status, string code, string message) =>
    Results.Json(new { ok = false, code, error = message }, statusCode: status);

// =====================================================================
//  Is the backend running? (open http://localhost:5000/api/health)
// =====================================================================
app.MapGet("/api/health", () => Results.Json(new { ok = true, service = "CampusQueue backend" }));

// =====================================================================
//  Live queue of every department, read from the Python server over TCP
// =====================================================================
app.MapGet("/api/queues", async (QueueGateway gateway) =>
{
    var result = new JsonObject();
    foreach (string dept in Departments.Codes)
    {
        QueueReply reply = await gateway.SendAsync("GET_QUEUE", dept);
        if (!reply.Ok)
        {
            int status = reply.Code == "SERVICE_UNAVAILABLE" ? 503 : 400;
            return Fail(status, reply.Code, reply.Message);
        }
        reply.Data!.Remove("waiting");     // only the summary, no student ids
        reply.Data.Remove("current");
        result[dept] = reply.Data;
    }
    return Results.Json(new JsonObject { ["ok"] = true, ["departments"] = result });
});

// Unknown /api addresses return JSON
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
