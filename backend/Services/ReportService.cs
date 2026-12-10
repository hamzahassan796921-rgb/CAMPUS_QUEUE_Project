using System.Text.Json.Nodes;
using CampusQueue.Backend.DataStructures;

namespace CampusQueue.Backend.Services;

/// <summary>
/// Serves the reports made by the Python analysis script (analysis/analyze.py).
///
/// The script writes data/reports/summary.json and four Matplotlib PNG charts.
/// This class reads the summary and uses the hand-written MergeSort to rank
/// departments by average waiting time and hours by demand (SRS FR-8.6).
/// Only aggregate numbers are sent to the browser, never student records (FR-8.9).
/// </summary>
public class ReportService
{
    public static readonly string[] ChartFiles =
    {
        "avg_wait_by_department.png",
        "completed_by_department.png",
        "peak_hours.png",
        "waiting_time_histogram.png",
    };

    private readonly string _reportsPath;

    public ReportService(string dataPath)
    {
        _reportsPath = Path.Combine(dataPath, "reports");
    }

    public string? ChartPath(string name)
    {
        if (!ChartFiles.Contains(name)) return null;               // whitelist: no other files can be read
        string path = Path.Combine(_reportsPath, name);
        return File.Exists(path) ? path : null;
    }

    public JsonObject GetReport()
    {
        string summaryFile = Path.Combine(_reportsPath, "summary.json");
        if (!File.Exists(summaryFile))
        {
            return new JsonObject { ["ok"] = true, ["available"] = false };
        }

        var summary = JsonNode.Parse(File.ReadAllText(summaryFile))!.AsObject();

        // ---- rank departments by average waiting time, longest first ----
        var departments = new List<JsonObject>();
        foreach (JsonNode? node in summary["departments"]!.AsArray())
        {
            if (node is JsonObject d && d["avgWaitMin"] is not null) departments.Add(d);
        }
        List<JsonObject> byWait = MergeSort.Sort(departments,
            (a, b) => ((double)b["avgWaitMin"]!).CompareTo((double)a["avgWaitMin"]!));

        // ---- rank hours by number of requests, busiest first ----
        var hours = new List<JsonObject>();
        foreach (JsonNode? node in summary["hours"]!.AsArray())
        {
            if (node is JsonObject h) hours.Add(h);
        }
        List<JsonObject> byDemand = MergeSort.Sort(hours,
            (a, b) => ((int)b["requests"]!).CompareTo((int)a["requests"]!));

        var rankDepts = new JsonArray();
        foreach (var d in byWait)
            rankDepts.Add(new JsonObject { ["code"] = (string?)d["code"], ["name"] = (string?)d["name"], ["avgWaitMin"] = (double)d["avgWaitMin"]! });
        var rankHours = new JsonArray();
        foreach (var h in byDemand.Take(5))
            rankHours.Add(new JsonObject { ["hour"] = (int)h["hour"]!, ["requests"] = (int)h["requests"]! });

        var charts = new JsonArray();
        foreach (string chart in ChartFiles)
        {
            if (File.Exists(Path.Combine(_reportsPath, chart)))
            {
                // the file time is added so the browser reloads a chart after a new report run
                long version = File.GetLastWriteTimeUtc(Path.Combine(_reportsPath, chart)).Ticks;
                charts.Add(new JsonObject { ["name"] = chart, ["url"] = $"/api/reports/chart/{chart}?v={version}" });
            }
        }

        summary["ok"] = true;
        summary["available"] = true;
        summary["rankByWait"] = rankDepts;
        summary["rankByDemand"] = rankHours;
        summary["sortedWith"] = "Merge sort (C#, backend/DataStructures/MergeSort.cs)";
        summary["chartLinks"] = charts;
        return summary;
    }
}
