"""
CampusQueue - token history analysis (Introduction to Data Science)
===================================================================

Reads the token history CSV written by the queue server, cleans it with
Pandas, calculates statistics with NumPy and draws charts with Matplotlib.
The results are shown on the website's Statistics page (SRS FR-8.1 to FR-8.9).

    python analysis/analyze.py              (real data: data/token_history.csv)
    python analysis/analyze.py --sample     (demo data: data/sample_history.csv)

Output, in data/reports/:
    summary.json                     numbers for the dashboard (no student details)
    avg_wait_by_department.png       FR-8.3
    peak_hours.png                   FR-8.4
    completed_by_department.png      FR-8.5
    waiting_time_histogram.png       FR-8.7 (optional chart)

Definitions (SRS Table 3.4 and BR-8):
    waiting time   = first call time - issue time   (valid COMPLETED tokens)
    service time   = completion time - first call time (valid COMPLETED tokens)
    tokens served  = number of COMPLETED tokens (CANCELLED and SKIPPED excluded)
    hourly demand  = every issued token counted once, by issue hour
"""

import argparse
import json
import os
from datetime import datetime

import matplotlib
matplotlib.use("Agg")                       # draw to files, no window needed
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.normpath(os.path.join(BASE_DIR, "..", "data"))
REPORT_DIR = os.path.join(DATA_DIR, "reports")

DEPARTMENTS = {"FEE": "Fee Section", "ADMISSIONS": "Admissions Office", "EXAM": "Examination Section"}
SHORT = {"FEE": "Fee", "ADMISSIONS": "Admissions", "EXAM": "Examination"}
COLOURS = {"FEE": "#D98E04", "ADMISSIONS": "#2E7D6B", "EXAM": "#B5473A"}
VALID_STATUS = {"WAITING", "CALLED", "COMPLETED", "SKIPPED", "CANCELLED"}


def heading(text):
    print("\n" + text)
    print("-" * len(text))


# ---------------------------------------------------------------- 1. load
def load(path):
    heading("1. Loading the CSV with Pandas")
    df = pd.read_csv(path, dtype=str, keep_default_na=False)
    print(f"File: {path}")
    print(f"Rows: {len(df)}   Columns: {list(df.columns)}")
    return df


# ---------------------------------------------------------------- 2. clean
def clean(df):
    heading("2. Cleaning")
    report = {"rowsRead": int(len(df))}

    before = len(df)
    df = df.drop_duplicates(subset="tokenUid", keep="last")        # one row per tokenUid (FR-7.2)
    report["duplicatesRemoved"] = int(before - len(df))
    print(f"Duplicate tokenUid rows removed: {report['duplicatesRemoved']}")

    before = len(df)
    df = df[df["departmentCode"].isin(DEPARTMENTS) & df["status"].isin(VALID_STATUS)].copy()
    report["invalidRowsRemoved"] = int(before - len(df))
    print(f"Rows with an unknown department or status removed: {report['invalidRowsRemoved']}")

    # Text -> datetime. Empty or broken values become NaT (missing), never zero (FR-7.4).
    local_tz = datetime.now().astimezone().tzinfo
    for col in ["issuedAt", "firstCalledAt", "completedAt"]:
        df[col] = pd.to_datetime(df[col].replace("", None), errors="coerce", utc=True).dt.tz_convert(local_tz)
    print("Converted issuedAt, firstCalledAt and completedAt to datetime (campus time zone).")
    print("Missing timestamps per column:")
    print(df[["issuedAt", "firstCalledAt", "completedAt"]].isna().sum().to_string())

    # Durations in minutes
    df["waitMin"] = (df["firstCalledAt"] - df["issuedAt"]).dt.total_seconds() / 60
    df["serviceMin"] = (df["completedAt"] - df["firstCalledAt"]).dt.total_seconds() / 60
    df["issueHour"] = df["issuedAt"].dt.hour

    # A completed token is valid for time averages only if all its times exist
    # and no duration is negative (BR-4, BR-8).
    completed = df["status"] == "COMPLETED"
    times_ok = df[["issuedAt", "firstCalledAt", "completedAt"]].notna().all(axis=1)
    not_negative = (df["waitMin"] >= 0) & (df["serviceMin"] >= 0)
    df["validCompleted"] = completed & times_ok & not_negative
    report["completedButInvalid"] = int((completed & ~df["validCompleted"]).sum())
    print(f"COMPLETED rows left out of time averages (missing or negative times): {report['completedButInvalid']}")
    report["rowsAfterCleaning"] = int(len(df))
    return df, report


# ---------------------------------------------------------------- 3. statistics
def summarise(df):
    heading("3. Statistics (groupby + NumPy)")
    valid = df[df["validCompleted"]]

    # Pandas groupby: mean, min and max per department
    per_dept = valid.groupby("departmentCode").agg(
        avgWaitMin=("waitMin", "mean"), minWaitMin=("waitMin", "min"), maxWaitMin=("waitMin", "max"),
        avgServiceMin=("serviceMin", "mean"), minServiceMin=("serviceMin", "min"), maxServiceMin=("serviceMin", "max"),
    )
    counts = pd.crosstab(df["departmentCode"], df["status"])       # status counts per department
    issued = df.groupby("departmentCode").size()

    departments = []
    for code, name in DEPARTMENTS.items():
        row = {"code": code, "name": name,
               "issued": int(issued.get(code, 0)),
               "completed": int(counts.at[code, "COMPLETED"]) if code in counts.index and "COMPLETED" in counts else 0,
               "skipped": int(counts.at[code, "SKIPPED"]) if code in counts.index and "SKIPPED" in counts else 0,
               "cancelled": int(counts.at[code, "CANCELLED"]) if code in counts.index and "CANCELLED" in counts else 0}
        for col in ["avgWaitMin", "minWaitMin", "maxWaitMin", "avgServiceMin", "minServiceMin", "maxServiceMin"]:
            # An empty group stays null: we never invent a zero average (BR-8)
            row[col] = round(float(per_dept.at[code, col]), 2) if code in per_dept.index else None
        departments.append(row)

    table = pd.DataFrame(departments).set_index("name")
    print(table[["issued", "completed", "skipped", "cancelled", "avgWaitMin", "avgServiceMin"]].to_string())

    # NumPy summary of all valid waiting times
    waits = valid["waitMin"].to_numpy()
    overall = {"validCompleted": int(waits.size)}
    if waits.size:
        overall.update({
            "avgWaitMin": round(float(np.mean(waits)), 2),
            "medianWaitMin": round(float(np.median(waits)), 2),
            "stdWaitMin": round(float(np.std(waits)), 2),
            "minWaitMin": round(float(np.min(waits)), 2),
            "maxWaitMin": round(float(np.max(waits)), 2),
            "p90WaitMin": round(float(np.percentile(waits, 90)), 2),
        })
        print(f"\nAll departments: mean wait {overall['avgWaitMin']} min, median {overall['medianWaitMin']}, "
              f"std {overall['stdWaitMin']}, 90th percentile {overall['p90WaitMin']}")

    # Hourly demand: every issued token once, including cancelled and skipped
    by_hour = df.dropna(subset=["issueHour"]).groupby("issueHour").size()
    hours = [{"hour": int(h), "requests": int(n)} for h, n in by_hour.items()]

    # Sorting (FR-8.6): rank departments by wait and hours by demand
    ranked = table.dropna(subset=["avgWaitMin"]).sort_values("avgWaitMin", ascending=False)
    print("\nDepartments ranked by average waiting time (sort_values):")
    for i, (name, r) in enumerate(ranked.iterrows(), start=1):
        print(f"  {i}. {name}: {r['avgWaitMin']:.1f} min")
    busiest = by_hour.sort_values(ascending=False).head(3)
    print("Busiest hours:", ", ".join(f"{int(h)}:00 ({n} tokens)" for h, n in busiest.items()))

    return departments, hours, overall, waits


# ---------------------------------------------------------------- 4. charts
def bar(ax, labels, values, colours, unit, decimals=0):
    """Bar chart that leaves empty groups blank and labels them 'no data'."""
    positions = np.arange(len(labels))
    heights = [v if v is not None else 0 for v in values]
    bars = ax.bar(positions, heights, color=colours, width=0.6)
    for b, v in zip(bars, values):
        text = "no data" if v is None else (f"{v:.{decimals}f}" if decimals else f"{int(v)}")
        ax.annotate(text, (b.get_x() + b.get_width() / 2, b.get_height()),
                    ha="center", va="bottom", fontsize=10, xytext=(0, 3), textcoords="offset points")
    ax.set_xticks(positions, labels)
    ax.set_ylabel(unit)
    ax.spines[["top", "right"]].set_visible(False)
    ax.grid(axis="y", alpha=0.3)


def draw_charts(departments, hours, waits, subtitle):
    heading("4. Charts (Matplotlib)")
    os.makedirs(REPORT_DIR, exist_ok=True)
    codes = [d["code"] for d in departments]
    labels = [SHORT[c] for c in codes]
    colours = [COLOURS[c] for c in codes]
    saved = []

    def save(fig, name):
        fig.text(0.99, 0.01, subtitle, ha="right", fontsize=8, color="#666")
        fig.tight_layout()
        fig.savefig(os.path.join(REPORT_DIR, name), dpi=110)
        plt.close(fig)
        saved.append(name)
        print(f"Saved {name}")

    fig, ax = plt.subplots(figsize=(6.4, 4))
    bar(ax, labels, [d["avgWaitMin"] for d in departments], colours, "Minutes", decimals=1)
    ax.set_title("Average waiting time by department")
    save(fig, "avg_wait_by_department.png")

    fig, ax = plt.subplots(figsize=(6.4, 4))
    bar(ax, labels, [d["completed"] for d in departments], colours, "Tokens")
    ax.set_title("Completed tokens by department")
    save(fig, "completed_by_department.png")

    fig, ax = plt.subplots(figsize=(9, 4))
    if hours:
        first, last = min(h["hour"] for h in hours), max(h["hour"] for h in hours)
        lookup = {h["hour"]: h["requests"] for h in hours}
        hour_range = list(range(first, last + 1))
        bar(ax, [f"{h}:00" for h in hour_range], [lookup.get(h, 0) for h in hour_range], "#12332B", "Tokens requested")
    else:
        ax.text(0.5, 0.5, "No token requests recorded yet", ha="center", va="center", transform=ax.transAxes)
    ax.set_title("Peak hours: tokens requested in each hour")
    save(fig, "peak_hours.png")

    fig, ax = plt.subplots(figsize=(9, 4))
    if waits.size:
        ax.hist(waits, bins=np.arange(0, max(35, waits.max() + 5), 5), color="#5B6B66", edgecolor="white")
        ax.axvline(np.mean(waits), color="#B5473A", linestyle="--", label=f"mean {np.mean(waits):.1f} min")
        ax.legend()
    else:
        ax.text(0.5, 0.5, "No completed tokens yet", ha="center", va="center", transform=ax.transAxes)
    ax.set_title("Waiting-time distribution (completed tokens)")
    ax.set_xlabel("Minutes waited")
    ax.set_ylabel("Tokens")
    ax.spines[["top", "right"]].set_visible(False)
    save(fig, "waiting_time_histogram.png")
    return saved


# ---------------------------------------------------------------- main
def main():
    parser = argparse.ArgumentParser(description="CampusQueue token history analysis")
    parser.add_argument("--sample", action="store_true", help="analyse data/sample_history.csv instead of the real history")
    parser.add_argument("--input", help="path to a history CSV file")
    args = parser.parse_args()

    path = args.input or os.path.join(DATA_DIR, "sample_history.csv" if args.sample else "token_history.csv")
    if not os.path.exists(path):
        print(f"No history file found at {path}.")
        print("Use the website to issue some tokens first, or run: python analysis/generate_sample.py")
        return

    df, cleaning = clean(load(path))
    departments, hours, overall, waits = summarise(df)
    generated = datetime.now().astimezone()
    source = "sample data" if args.sample else os.path.basename(path)
    charts = draw_charts(departments, hours, waits, f"Source: {source}. Generated {generated:%Y-%m-%d %H:%M}")

    summary = {
        "generatedAt": generated.isoformat(timespec="seconds"),
        "source": source,
        "isSample": bool(args.sample),
        "cleaning": cleaning,
        "overall": overall,
        "departments": departments,
        "hours": hours,
        "charts": charts,
    }
    with open(os.path.join(REPORT_DIR, "summary.json"), "w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2)
    heading("Done")
    print(f"Reports written to {REPORT_DIR}")
    print("Open the Statistics page on the website to see them.")


if __name__ == "__main__":
    main()
