"""
CampusQueue - concurrency and load test for the queue server
============================================================

Covers acceptance tests from the SRS:
  TC-14  two staff press Call Next together  -> only one token is called
  TC-15  invalid TCP command                  -> ERROR reply, server keeps running
  TC-16  a client disconnects mid-use         -> server and other clients unaffected
  TC-19  20 simulated concurrent users        -> 95% of replies within 2 seconds

Run it while the queue server is running:
    python tools/concurrency_test.py

It uses the EXAM department and test student ids LOADTEST-01 ... LOADTEST-20.
Note: the tokens it creates are written to the history CSV like any others.
"""

import json
import socket
import sys
import threading
import time

HOST = sys.argv[1] if len(sys.argv) > 1 else "127.0.0.1"
PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 5050
DEPT = "EXAM"
USERS = 20


def send(command):
    """Open a connection, send one line, read one line, close. Returns (reply, seconds)."""
    start = time.perf_counter()
    with socket.create_connection((HOST, PORT), timeout=5) as sock:
        sock.sendall((command + "\n").encode("utf-8"))
        buffer = b""
        while b"\n" not in buffer:
            chunk = sock.recv(4096)
            if not chunk:
                break
            buffer += chunk
    return buffer.split(b"\n", 1)[0].decode("utf-8"), time.perf_counter() - start


def clear_department():
    """Skip whatever is in the EXAM queue so the test starts clean."""
    while True:
        reply, _ = send(f"CALL_NEXT|{DEPT}")
        if reply.startswith("ERROR|QUEUE_EMPTY"):
            break
        if reply.startswith("ERROR|SLOT_OCCUPIED") or reply.startswith("OK|"):
            status, _ = send(f"GET_QUEUE|{DEPT}")
            current = json.loads(status[3:])["current"]
            if current:
                send(f"SKIP|{current['tokenUid']}")   # skipped tokens do not affect averages


def main():
    print(f"Testing queue server at {HOST}:{PORT}\n")
    clear_department()

    # ---- TC-19: 20 users request a token at the same moment ----
    times, replies = [], []
    lock = threading.Lock()
    barrier = threading.Barrier(USERS)

    def user(i):
        barrier.wait()                                   # all threads start together
        reply, seconds = send(f"GET_TOKEN|{DEPT}|LOADTEST-{i:02d}")
        with lock:
            times.append(seconds)
            replies.append(reply)

    threads = [threading.Thread(target=user, args=(i,)) for i in range(1, USERS + 1)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    ok = sum(1 for r in replies if r.startswith("OK|"))
    within = sum(1 for s in times if s <= 2.0)
    displays = [r.split('"displayNumber":"')[1].split('"')[0] for r in replies if r.startswith("OK|")]
    print(f"TC-19  {USERS} concurrent GET_TOKEN: {ok} OK, "
          f"{within}/{USERS} within 2 s, slowest {max(times) * 1000:.0f} ms")
    print(f"       unique display numbers: {len(set(displays))} of {len(displays)}"
          f"  -> {'PASS' if len(set(displays)) == len(displays) == USERS and within >= 0.95 * USERS else 'FAIL'}")

    # ---- TC-14: two staff press Call Next together ----
    results = []
    barrier2 = threading.Barrier(2)

    def staff():
        barrier2.wait()
        results.append(send(f"CALL_NEXT|{DEPT}")[0])

    pair = [threading.Thread(target=staff) for _ in range(2)]
    for t in pair:
        t.start()
    for t in pair:
        t.join()
    called = sum(1 for r in results if r.startswith("OK|"))
    occupied = sum(1 for r in results if "SLOT_OCCUPIED" in r)
    print(f"TC-14  two simultaneous CALL_NEXT: {called} called, {occupied} SLOT_OCCUPIED"
          f"  -> {'PASS' if called == 1 and occupied == 1 else 'FAIL'}")

    # ---- TC-15: invalid command ----
    reply, _ = send("HELLO|WORLD")
    alive, _ = send("PING")
    print(f"TC-15  invalid command reply: {reply}")
    print(f"       server still answers PING: {alive.startswith('OK|')}"
          f"  -> {'PASS' if reply.startswith('ERROR|INVALID_COMMAND') and alive.startswith('OK|') else 'FAIL'}")

    # ---- TC-16: a client disconnects in the middle of a message ----
    sock = socket.create_connection((HOST, PORT), timeout=5)
    sock.sendall(b"GET_QUEUE|EX")                       # half a message, no newline
    sock.close()                                        # disconnect abruptly
    time.sleep(0.2)
    alive, _ = send("PING")
    print(f"TC-16  after an abrupt disconnect, server answers PING: {alive.startswith('OK|')}"
          f"  -> {'PASS' if alive.startswith('OK|') else 'FAIL'}")

    clear_department()
    print("\nDone. The EXAM queue was cleared again.")


if __name__ == "__main__":
    main()
