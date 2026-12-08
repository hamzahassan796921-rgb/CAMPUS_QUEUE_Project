"""
CampusQueue - Python queue server
==================================

This program is the ONLY owner of the queues (SRS NFR-3). The C# backend
connects to it over TCP and sends one command per line, for example:

    GET_TOKEN|FEE|S-0001\n

and receives one line back:

    OK|{"tokenUid":"T-000001","displayNumber":"F-001",...}\n
    ERROR|SLOT_OCCUPIED|Complete or skip the current token first.\n

Computer Networking (SRS 3.12, FR-6.1 to FR-6.8)
  - TCP server socket bound to an IP address and a port (config.json)
  - only trusted client IP addresses are accepted
  - newline framing: bytes are buffered until a full line arrives
  - one thread per connected client (threading.Thread)
  - one Lock protects all shared queue data (critical section)
  - disconnected clients are detected (recv() returns b"")
  - invalid commands get an ERROR reply and the server keeps running

Data Structures and Algorithms (SRS 3.13)
  - one FIFO deque per department      -> enqueue append(), dequeue popleft()
  - dictionary (hash map) of tokens     -> O(1) lookup by tokenUid
  - dictionary of active tokens         -> O(1) "one active token per department" check
  - linear search in the deque          -> queue position, cancel a waiting token
  - linear search over all tokens       -> FIND a token by display number

History (SRS FR-7.2, Table 3.9)
  - one CSV row per tokenUid, rewritten after every state change
"""

import csv
import json
import os
import re
import socket
import threading
import time
from collections import deque
from datetime import datetime

# ------------------------------------------------------------------ settings
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(BASE_DIR, "config.json"), encoding="utf-8") as f:
    CONFIG = json.load(f)

HOST = CONFIG["host"]
PORT = int(CONFIG["port"])
ALLOWED_CLIENTS = set(CONFIG.get("allowed_clients", ["127.0.0.1"]))
HISTORY_FILE = os.path.normpath(os.path.join(BASE_DIR, CONFIG["history_file"]))
COUNTER_ID = CONFIG.get("counter_id", "Counter 1")
DEFAULT_SERVICE_MIN = float(CONFIG.get("default_service_min", 4))
MIN_SAMPLES = int(CONFIG.get("min_samples_for_average", 3))
MAX_LINE_BYTES = int(CONFIG.get("max_line_bytes", 4096))
IDLE_TIMEOUT = float(CONFIG.get("client_idle_timeout_sec", 60))

# Protocol department code -> display prefix (SRS Table 3.3)
DEPARTMENTS = {"FEE": "F", "ADMISSIONS": "A", "EXAM": "E"}

CSV_COLUMNS = [
    "tokenUid", "displayNumber", "serviceDate", "studentAccountId", "departmentCode",
    "issuedAt", "firstCalledAt", "completedAt", "status", "counterId",
]

# Identifiers may not contain "|" or newlines (SRS 3.12)
ID_PATTERN = re.compile(r"^[A-Za-z0-9_.-]{1,40}$")
DISPLAY_PATTERN = re.compile(r"^[AEF]-\d{3,4}$")


class QueueError(Exception):
    """A protocol error. Sent back as ERROR|code|message."""

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code
        self.message = message


def now_iso():
    """Current local time with its timezone offset, e.g. 2026-12-03T10:15:00+05:00"""
    return datetime.now().astimezone().isoformat(timespec="seconds")


def minutes_between(start_iso, end_iso):
    start = datetime.fromisoformat(start_iso)
    end = datetime.fromisoformat(end_iso)
    return (end - start).total_seconds() / 60.0


def log(text):
    print(datetime.now().strftime("%H:%M:%S"), text, flush=True)


# ------------------------------------------------------------------ shared state
# Everything below is shared by all client threads, so it is only touched
# while holding state_lock.
state_lock = threading.Lock()

tokens = {}                                          # hash map: tokenUid -> token dict
queues = {code: deque() for code in DEPARTMENTS}     # FIFO queue of waiting tokenUids
serving = {code: None for code in DEPARTMENTS}       # service slot: tokenUid or None
active = {}                                          # (studentId, dept) -> tokenUid (WAITING or CALLED)
latest = {}                                          # (studentId, dept) -> newest tokenUid of this run
counters = {code: {"date": "", "next": 1} for code in DEPARTMENTS}
next_uid_number = 1


# ------------------------------------------------------------------ CSV history
def load_history():
    """Read old token rows so tokenUids stay unique across restarts (BR-7)."""
    global next_uid_number
    if not os.path.exists(HISTORY_FILE):
        os.makedirs(os.path.dirname(HISTORY_FILE), exist_ok=True)
        return
    today = datetime.now().astimezone().date().isoformat()
    with open(HISTORY_FILE, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            uid = row.get("tokenUid", "")
            if not uid.startswith("T-"):
                continue
            token = {col: row.get(col, "") for col in CSV_COLUMNS}
            token["recalls"] = 0
            tokens[uid] = token
            next_uid_number = max(next_uid_number, int(uid[2:]) + 1)
            # Keep display numbers sequential for today's date (FR-2.4)
            dept = token["departmentCode"]
            if dept in counters and token["serviceDate"] == today:
                seq = int(token["displayNumber"].split("-")[1])
                counters[dept]["date"] = today
                counters[dept]["next"] = max(counters[dept]["next"], seq + 1)
    log(f"Loaded {len(tokens)} token records from {HISTORY_FILE}")


def save_history():
    """Rewrite the CSV with one row per tokenUid (FR-7.2, FR-7.5).

    The file is written to a temporary file first and then swapped in, so the
    analysis script always reads a complete snapshot.
    Called only while state_lock is held.
    """
    temp_file = HISTORY_FILE + ".tmp"
    rows = sorted(tokens.values(), key=lambda t: t["tokenUid"])
    try:
        with open(temp_file, "w", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, fieldnames=CSV_COLUMNS, extrasaction="ignore")
            writer.writeheader()
            writer.writerows(rows)
        for attempt in range(5):           # Windows: retry if a reader has the file open
            try:
                os.replace(temp_file, HISTORY_FILE)
                return
            except PermissionError:
                time.sleep(0.05)
        raise OSError("history file is locked")
    except OSError as error:
        log(f"History write failed: {error}")
        raise QueueError("HISTORY_WRITE_FAILED",
                         "The change was made but could not be saved to the history file.")


# ------------------------------------------------------------------ helpers
def check_department(dept):
    if dept not in DEPARTMENTS:
        raise QueueError("INVALID_DEPARTMENT", "Department must be FEE, ADMISSIONS or EXAM.")


def check_id(value, what):
    if not ID_PATTERN.match(value):
        raise QueueError("INVALID_COMMAND", f"The {what} is not valid.")


def find_token(uid):
    token = tokens.get(uid)                 # hash map lookup, O(1)
    if token is None:
        raise QueueError("TOKEN_NOT_FOUND", "No token exists with this id.")
    return token


def average_service_min(dept):
    """Average of the last 20 valid completed services, or the default (FR-3.3)."""
    done = [t for t in tokens.values()
            if t["departmentCode"] == dept and t["status"] == "COMPLETED"
            and t["firstCalledAt"] and t["completedAt"]]
    done.sort(key=lambda t: t["completedAt"], reverse=True)
    done = done[:20]
    if len(done) < MIN_SAMPLES:
        return DEFAULT_SERVICE_MIN
    total = sum(minutes_between(t["firstCalledAt"], t["completedAt"]) for t in done)
    return max(1.0, total / len(done))


def queue_position(token):
    """Linear search for the token in its department's deque. Returns 1-based position."""
    for index, uid in enumerate(queues[token["departmentCode"]]):
        if uid == token["tokenUid"]:
            return index + 1
    return None


def describe(token):
    """A copy of the token plus position, people ahead and estimate (FR-3.2, FR-3.3)."""
    if token is None:
        return None
    dept = token["departmentCode"]
    out = {col: token.get(col) or None for col in CSV_COLUMNS}
    out["recalls"] = token.get("recalls", 0)
    out["lastRecallAt"] = token.get("lastRecallAt")
    current = tokens.get(serving[dept]) if serving[dept] else None
    out["nowServing"] = current["displayNumber"] if current else None
    avg = average_service_min(dept)
    out["avgServiceMin"] = round(avg, 2)
    out["position"] = None
    out["ahead"] = 0
    if token["status"] == "WAITING":
        position = queue_position(token)
        out["position"] = position
        # People ahead = earlier waiting tokens + the token being served (SRS 1.9)
        out["ahead"] = (position - 1 if position else 0) + (1 if current else 0)
    out["estimateMin"] = round(out["ahead"] * avg, 1)
    return out


def department_summary(dept):
    today = datetime.now().astimezone().date().isoformat()
    todays = [t for t in tokens.values() if t["departmentCode"] == dept and t["serviceDate"] == today]
    current = tokens.get(serving[dept]) if serving[dept] else None
    avg = average_service_min(dept)
    ahead_for_new = len(queues[dept]) + (1 if current else 0)
    return {
        "dept": dept,
        "nowServing": current["displayNumber"] if current else None,
        "waitingCount": len(queues[dept]),
        "avgServiceMin": round(avg, 2),
        "newTokenAhead": ahead_for_new,
        "newTokenEstMin": round(ahead_for_new * avg, 1),
        "issuedToday": len(todays),
        "completedToday": sum(1 for t in todays if t["status"] == "COMPLETED"),
        "skippedToday": sum(1 for t in todays if t["status"] == "SKIPPED"),
        "cancelledToday": sum(1 for t in todays if t["status"] == "CANCELLED"),
    }


def close_current(token, new_status):
    """CALLED -> COMPLETED or SKIPPED, and free the service slot."""
    if token["status"] != "CALLED":
        raise QueueError("INVALID_STATE", "Only the token being served can be completed or skipped.")
    dept = token["departmentCode"]
    token["status"] = new_status
    if new_status == "COMPLETED":
        token["completedAt"] = now_iso()
    serving[dept] = None
    active.pop((token["studentAccountId"], dept), None)
    save_history()
    return describe(token)


# ------------------------------------------------------------------ commands
# Every queue-changing command checks and changes the state inside ONE
# critical section (FR-6.8), so two requests can never interleave.

def cmd_get_token(dept, student_id):
    global next_uid_number
    check_department(dept)
    check_id(student_id, "student id")
    with state_lock:
        key = (student_id, dept)
        if key in active:
            held = tokens[active[key]]
            raise QueueError("ACTIVE_TOKEN_EXISTS",
                             f"You already hold token {held['displayNumber']} in this department.")
        now = now_iso()
        today = now[:10]
        counter = counters[dept]
        if counter["date"] != today:            # display numbers restart every day
            counter["date"] = today
            counter["next"] = 1
        display = f"{DEPARTMENTS[dept]}-{counter['next']:03d}"
        counter["next"] += 1
        uid = f"T-{next_uid_number:06d}"
        next_uid_number += 1
        token = {
            "tokenUid": uid, "displayNumber": display, "serviceDate": today,
            "studentAccountId": student_id, "departmentCode": dept,
            "issuedAt": now, "firstCalledAt": "", "completedAt": "",
            "status": "WAITING", "counterId": "", "recalls": 0,
        }
        tokens[uid] = token                     # hash map insert
        queues[dept].append(uid)                # enqueue at the rear
        active[key] = uid
        latest[key] = uid
        save_history()
        return describe(token)


def cmd_get_status(dept, student_id):
    check_department(dept)
    check_id(student_id, "student id")
    with state_lock:
        summary = department_summary(dept)
        uid = latest.get((student_id, dept))
        summary["myToken"] = describe(tokens.get(uid)) if uid else None
        return summary


def cmd_get_queue(dept):
    check_department(dept)
    with state_lock:
        summary = department_summary(dept)
        summary["current"] = describe(tokens[serving[dept]]) if serving[dept] else None
        summary["waiting"] = [
            {
                "tokenUid": uid,
                "displayNumber": tokens[uid]["displayNumber"],
                "studentAccountId": tokens[uid]["studentAccountId"],
                "issuedAt": tokens[uid]["issuedAt"],
                "position": index + 1,
            }
            for index, uid in enumerate(queues[dept])
        ]
        return summary


def cmd_call_next(dept):
    check_department(dept)
    with state_lock:
        if serving[dept] is not None:
            raise QueueError("SLOT_OCCUPIED", "Complete or skip the token being served before calling the next one.")
        if not queues[dept]:
            raise QueueError("QUEUE_EMPTY", "Nobody is waiting in this queue.")
        uid = queues[dept].popleft()            # dequeue from the front (FIFO)
        token = tokens[uid]
        token["status"] = "CALLED"
        token["firstCalledAt"] = now_iso()      # written only once (BR-4)
        token["counterId"] = COUNTER_ID
        serving[dept] = uid
        save_history()
        return describe(token)


def cmd_recall(uid):
    check_id(uid, "token id")
    with state_lock:
        token = find_token(uid)
        if token["status"] != "CALLED":
            raise QueueError("INVALID_STATE", "Only the token being served can be recalled.")
        # Recall changes nothing in the history: no new row, first call time unchanged (FR-4.4, FR-7.5)
        token["recalls"] = token.get("recalls", 0) + 1
        token["lastRecallAt"] = now_iso()
        return describe(token)


def cmd_complete(uid):
    check_id(uid, "token id")
    with state_lock:
        return close_current(find_token(uid), "COMPLETED")


def cmd_skip(uid):
    check_id(uid, "token id")
    with state_lock:
        return close_current(find_token(uid), "SKIPPED")


def cmd_cancel(uid, student_id):
    check_id(uid, "token id")
    check_id(student_id, "student id")
    with state_lock:
        token = find_token(uid)
        if token["studentAccountId"] != student_id:
            raise QueueError("NOT_OWNER", "You can only cancel your own token.")
        if token["status"] != "WAITING":
            raise QueueError("INVALID_STATE", "This token has already been called, so it can no longer be cancelled.")
        dept = token["departmentCode"]
        queues[dept].remove(uid)                # search the deque and remove; order of the rest is kept
        token["status"] = "CANCELLED"
        active.pop((student_id, dept), None)
        save_history()
        return describe(token)


def cmd_find(display):
    """Search all tokens for a display number such as F-004. Newest match wins."""
    display = display.upper()
    if not DISPLAY_PATTERN.match(display):
        raise QueueError("INVALID_COMMAND", "Enter a token like F-001, A-012 or E-003.")
    with state_lock:
        best = None
        for token in tokens.values():           # linear search
            if token["displayNumber"] == display:
                if best is None or token["issuedAt"] > best["issuedAt"]:
                    best = token
        if best is None:
            raise QueueError("TOKEN_NOT_FOUND", f"No record of token {display} was found.")
        return describe(best)


def cmd_ping():
    return {"pong": True, "time": now_iso()}


# command name -> (function, number of fields after the name)
COMMANDS = {
    "GET_TOKEN": (cmd_get_token, 2),
    "GET_STATUS": (cmd_get_status, 2),
    "GET_QUEUE": (cmd_get_queue, 1),
    "CALL_NEXT": (cmd_call_next, 1),
    "RECALL": (cmd_recall, 1),
    "COMPLETE": (cmd_complete, 1),
    "SKIP": (cmd_skip, 1),
    "CANCEL": (cmd_cancel, 2),
    "FIND": (cmd_find, 1),
    "PING": (cmd_ping, 0),
}


def process_line(line):
    """Turn one request line into one response line (without the newline)."""
    parts = line.split("|")
    entry = COMMANDS.get(parts[0])
    if entry is None or len(parts) - 1 != entry[1]:
        return "ERROR|INVALID_COMMAND|Unknown command or wrong number of fields."
    function, _ = entry
    try:
        result = function(*parts[1:])
        return "OK|" + json.dumps(result, separators=(",", ":"), ensure_ascii=False)
    except QueueError as error:
        return f"ERROR|{error.code}|{error.message}"
    except Exception as error:                  # never let one bad request kill the server
        log(f"Unexpected error for '{line}': {error!r}")
        return "ERROR|INVALID_COMMAND|The server could not process this command."


# ------------------------------------------------------------------ networking
def handle_client(conn, address):
    """Runs in its own thread: one thread per connected client (FR-6.4)."""
    name = f"{address[0]}:{address[1]}"
    log(f"[+] {name} connected   (active threads: {threading.active_count() - 1})")
    conn.settimeout(IDLE_TIMEOUT)
    buffer = b""
    try:
        while True:
            chunk = conn.recv(4096)
            if not chunk:                       # empty read = the client closed the connection
                log(f"[-] {name} disconnected")
                break
            buffer += chunk
            # Framing: TCP is a byte stream, so handle every complete line in the buffer
            while b"\n" in buffer:
                raw, buffer = buffer.split(b"\n", 1)
                line = raw.decode("utf-8", errors="replace").strip("\r")
                if not line:
                    continue
                reply = process_line(line)
                log(f"    {name}  >> {line}")
                log(f"    {name}  << {reply[:120]}{'...' if len(reply) > 120 else ''}")
                conn.sendall((reply + "\n").encode("utf-8"))
            if len(buffer) > MAX_LINE_BYTES:
                conn.sendall(b"ERROR|INVALID_COMMAND|Line too long.\n")
                log(f"[!] {name} sent a line that is too long; closing")
                break
    except socket.timeout:
        log(f"[-] {name} idle for {IDLE_TIMEOUT:.0f}s; closing")
    except (ConnectionResetError, ConnectionAbortedError, BrokenPipeError) as error:
        log(f"[-] {name} connection lost ({error.__class__.__name__})")  # FR-6.6
    finally:
        conn.close()


def main():
    load_history()
    server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)    # IPv4 + TCP
    server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    server.bind((HOST, PORT))
    server.listen(20)
    server.settimeout(1.0)          # wake up every second so Ctrl+C works on Windows
    log(f"CampusQueue queue server listening on {HOST}:{PORT} (TCP)")
    log(f"Accepting connections from: {', '.join(sorted(ALLOWED_CLIENTS))}")
    log(f"History file: {HISTORY_FILE}")
    try:
        while True:
            try:
                conn, address = server.accept()
            except socket.timeout:
                continue
            if address[0] not in ALLOWED_CLIENTS:
                log(f"[x] Refused connection from {address[0]} (not in allowed_clients)")
                conn.close()
                continue
            thread = threading.Thread(target=handle_client, args=(conn, address), daemon=True)
            thread.start()
    except KeyboardInterrupt:
        log("Shutting down.")
    finally:
        server.close()


if __name__ == "__main__":
    main()
