"""
CampusQueue - sample history generator
======================================

Creates data/sample_history.csv with realistic token records for the last
few days, in exactly the same columns as the real history (SRS Table 3.9).
It is ONLY for demonstrating the analysis when there is not enough real data.

To make the cleaning step meaningful, the sample also contains some "dirty"
records on purpose:
  - tokens that are still WAITING (never called)
  - a COMPLETED row with a missing completion time
  - a row whose call time is before its issue time (negative wait)
  - a duplicated row

    python analysis/generate_sample.py            (5 days, fixed random seed)
    python analysis/generate_sample.py --days 10
"""

import argparse
import csv
import os
from datetime import datetime, timedelta

import numpy as np

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
OUTPUT = os.path.normpath(os.path.join(BASE_DIR, "..", "data", "sample_history.csv"))

COLUMNS = ["tokenUid", "displayNumber", "serviceDate", "studentAccountId", "departmentCode",
           "issuedAt", "firstCalledAt", "completedAt", "status", "counterId"]
PREFIX = {"FEE": "F", "ADMISSIONS": "A", "EXAM": "E"}
BASE_WAIT = {"FEE": 14, "ADMISSIONS": 8, "EXAM": 11}        # typical minutes of waiting
HOUR_WEIGHTS = {8: 4, 9: 9, 10: 12, 11: 10, 12: 6, 13: 8, 14: 9, 15: 6, 16: 3}


def iso(moment):
    return moment.isoformat(timespec="seconds") if moment else ""


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--days", type=int, default=5)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    rng = np.random.default_rng(args.seed)
    hours = np.array(list(HOUR_WEIGHTS.keys()))
    weights = np.array(list(HOUR_WEIGHTS.values()), dtype=float)
    weights /= weights.sum()
    tz = datetime.now().astimezone().tzinfo

    rows = []
    uid = 1
    for back in range(args.days, 0, -1):
        day = (datetime.now(tz) - timedelta(days=back)).replace(hour=0, minute=0, second=0, microsecond=0)
        for dept in PREFIX:
            count = int(rng.integers(18, 40))
            issue_times = sorted(
                day + timedelta(hours=int(h), minutes=int(rng.integers(0, 60)), seconds=int(rng.integers(0, 60)))
                for h in rng.choice(hours, size=count, p=weights)
            )
            for seq, issued in enumerate(issue_times, start=1):
                busy = HOUR_WEIGHTS[issued.hour] / 14
                wait = max(1.0, BASE_WAIT[dept] * rng.uniform(0.4, 1.7) * (0.7 + busy))
                service = rng.uniform(2, 8)
                roll = rng.random()
                called = completed = None
                if roll < 0.10:
                    status = "CANCELLED"
                else:
                    called = issued + timedelta(minutes=float(wait))
                    if roll < 0.18:
                        status = "SKIPPED"
                    else:
                        status = "COMPLETED"
                        completed = called + timedelta(minutes=float(service))
                rows.append({
                    "tokenUid": f"T-S{uid:05d}",
                    "displayNumber": f"{PREFIX[dept]}-{seq:03d}",
                    "serviceDate": issued.date().isoformat(),
                    "studentAccountId": f"S-{int(rng.integers(1, 60)):04d}",
                    "departmentCode": dept,
                    "issuedAt": iso(issued),
                    "firstCalledAt": iso(called),
                    "completedAt": iso(completed),
                    "status": status,
                    "counterId": "Counter 1" if called else "",
                })
                uid += 1

    # ---- a few dirty records on purpose, so the cleaning step has work to do ----
    last_day = datetime.now(tz) - timedelta(days=1)
    rows.append({**rows[-1], "tokenUid": f"T-S{uid:05d}", "displayNumber": "E-099", "status": "WAITING",
                 "firstCalledAt": "", "completedAt": "", "counterId": "",
                 "issuedAt": iso(last_day.replace(hour=16, minute=55))})
    uid += 1
    rows.append({**rows[0], "tokenUid": f"T-S{uid:05d}", "displayNumber": "F-098", "completedAt": "",
                 "status": "COMPLETED"})                         # completed but no completion time
    uid += 1
    broken = dict(rows[5])
    broken.update({"tokenUid": f"T-S{uid:05d}", "displayNumber": "F-097", "status": "COMPLETED",
                   "firstCalledAt": iso(datetime.fromisoformat(broken["issuedAt"]) - timedelta(minutes=5)),
                   "completedAt": broken["issuedAt"]})           # called before it was issued
    rows.append(broken)
    rows.append(dict(rows[10]))                                  # exact duplicate row

    os.makedirs(os.path.dirname(OUTPUT), exist_ok=True)
    with open(OUTPUT, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=COLUMNS)
        writer.writeheader()
        writer.writerows(rows)
    print(f"Wrote {len(rows)} sample records to {OUTPUT}")
    print("Now run:  python analysis/analyze.py --sample")


if __name__ == "__main__":
    main()
