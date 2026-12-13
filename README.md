# CampusQueue

A web-based university queue management system for the Fee Section, Admissions Office
and Examination Section. It is built exactly as the SRS describes:

```
Browser (HTML/CSS/JS)  --HTTP-->  C# ASP.NET Core backend  --TCP-->  Python queue server
                                   accounts.json, sessions            deques, token dict, locks
                                                                       writes token_history.csv
                                                                              |
                                   Statistics page  <--  PNG + summary.json  <-- Python analysis
                                                                               (Pandas, NumPy, Matplotlib)
```

## Folders

| Folder | What it is | Subject |
| --- | --- | --- |
| `campusqueue/` | Website: HTML, CSS, JavaScript. Polls the backend every 3 seconds. | CN (HTTP, polling) |
| `backend/` | C# ASP.NET Core: accounts, sessions, access checks, TCP client, reports | CN, DSA |
| `backend/DataStructures/HashTable.cs` | Hand-written hash table (separate chaining) for account lookup | DSA |
| `backend/DataStructures/MergeSort.cs` | Hand-written merge sort that ranks departments and hours | DSA |
| `backend/Services/QueueGateway.cs` | TcpClient: sends one line, reads until newline | CN |
| `queue_server/queue_server.py` | TCP server: one thread per client, one lock, deque per department, token dictionary, CSV history | CN, DSA |
| `analysis/analyze.py` | Pandas cleaning and groupby, NumPy statistics, 4 Matplotlib charts | IDS |
| `analysis/generate_sample.py` | Makes demo history (with some dirty rows to clean) | IDS |
| `tools/tcp_client.py` | Type protocol commands by hand and see the replies | CN |
| `tools/concurrency_test.py` | Runs TC-14, TC-15, TC-16 and TC-19 against the queue server | CN |
| `data/` | Created at run time: `accounts.json`, `staff_assignments.json`, `token_history.csv`, `reports/`. Not served to the browser. | |

## What you need

- .NET SDK 8 or newer (`dotnet --list-sdks`)
- Python 3 with `numpy`, `pandas` and `matplotlib` (`pip install numpy pandas matplotlib`)

## Run it

Easiest: right-click `start_all.ps1` > **Run with PowerShell**. Or start the two parts yourself,
each in its own terminal, from this folder:

```powershell
python queue_server\queue_server.py
```

```powershell
cd backend; dotnet run
```

Open **http://localhost:5000**. Start the queue server first. If it is not running, the
website shows a red "Service unavailable" bar (SRS NFR-8, TC-17).

## Demo staff accounts (choose "Staff member" when signing in)

Created in `data/accounts.json` the first time the backend runs. Passwords are stored only
as PasswordHasher hashes.

| Username | Password | Departments |
| --- | --- | --- |
| fee.staff | Fee@Staff123 | Fee Section |
| admissions.staff | Adm@Staff123 | Admissions Office |
| exam.staff | Exam@Staff123 | Examination Section |
| supervisor | Super@Staff123 | All three, and can manage staff accounts |

If you sign in with a staff account while "Student" is selected, the page tells you and
switches the option for you.

To be a student and a staff member at the same time, use two different browsers (or one
normal and one private/incognito window). Tabs of the same browser share one session cookie.

## Calling a student: alerts and fair-call timers (BR-9)

When staff call or recall a token, the student is alerted on **every** student page, not
only on "My token". The alert is a large pop-up that stays until they press OK, a beep that
repeats every 20 seconds, a blinking tab title, a system notification when the tab is in the
background (if the student allowed it), and vibration on phones. Sound and vibration start
only after the student has tapped the page once, because browsers require that. A closed
browser or a locked phone gets nothing.

The backend enforces these rules, and both the staff panel and "My token" show live timers:

| Rule | Default | Setting in `backend/appsettings.json` |
| --- | --- | --- |
| Recall is allowed this long after the call (and after each recall) | 60 s | `RecallAfterSeconds` |
| Most recalls per token | 3 | `MaxRecalls` |
| Skip needs at least one recall, and this long after the latest recall | 120 s | `SkipAfterRecallSeconds` |

"Mark completed" is always allowed. For a quick demo you can shorten the timers, for
example `RecallAfterSeconds: 10` and `SkipAfterRecallSeconds: 15`, then restart the backend.

## Managing staff accounts (FR-1.11 to FR-1.14)

There are still only two roles, Student and Staff. A **supervisor** is a staff account with
the extra manage-staff permission. Signed in as `supervisor`, open **Manage staff** in the
header to:

- create a staff account and choose its departments
- deactivate or reactivate a staff account (nothing is deleted, so old records stay correct)
- set a new password for a staff account

A deactivated or reset account is signed out at once. Accounts a supervisor creates are
always ordinary staff, and supervisor accounts cannot be changed from the website, so the
permission never spreads by mistake and nobody can lock out the supervisor.

Only the developer can create a supervisor (FR-1.6), normally once at installation:

```powershell
cd backend; dotnet run -- add-staff head.office "Head Office" "Head@Office123" FEE,ADMISSIONS,EXAM --supervisor
```

Without `--supervisor` the same command adds an ordinary staff account.

## Statistics (IDS)

The analysis is a batch step run by the operator (SRS 4.2):

```powershell
python analysis\analyze.py
```

It prints every step (loading, cleaning, groupby, NumPy summary, ranking) and writes the charts
to `data/reports/`. The Statistics page shows them. With no real data yet, use the demo data:

```powershell
python analysis\generate_sample.py
```

```powershell
python analysis\analyze.py --sample
```

## Networking demo (CN)

With the queue server running, talk to it directly:

```powershell
python tools\tcp_client.py
```

```
send> GET_TOKEN|FEE|S-9001
recv< OK|{"tokenUid":"T-000001","displayNumber":"F-001",...}
send> CALL_NEXT|FEE
send> HELLO
recv< ERROR|INVALID_COMMAND|Unknown command or wrong number of fields.
```

Run the concurrency tests (20 simultaneous users, two staff pressing Call Next together,
an invalid command, an abrupt disconnect):

```powershell
python tools\concurrency_test.py
```

The queue server window logs every connection, command, reply and disconnection.

### Using it on a LAN (other phones or laptops)

1. In `backend/appsettings.json` change `"Urls"` to `"http://0.0.0.0:5000"`.
2. Allow port 5000 through Windows Firewall when Windows asks.
3. Other devices open `http://<this computer's IP>:5000` (find the IP with `ipconfig`).

To run the Python server on a second computer, set `"host": "0.0.0.0"` in
`queue_server/config.json`, put the backend computer's IP in `allowed_clients`, and set
`QueueServerHost` in `backend/appsettings.json` to the Python computer's IP.

## TCP protocol (SRS Table 3.13)

Every message is one UTF-8 line ending with `\n`, fields separated by `|`.

| Command | Reply |
| --- | --- |
| `GET_TOKEN|dept|studentId` | `OK|{token}` or `ERROR|ACTIVE_TOKEN_EXISTS|...` |
| `GET_STATUS|dept|studentId` | department status plus that student's token |
| `GET_QUEUE|dept` | waiting list and current token (staff) |
| `CALL_NEXT|dept` | `ERROR|SLOT_OCCUPIED` or `ERROR|QUEUE_EMPTY` when not allowed |
| `RECALL|tokenUid`, `COMPLETE|tokenUid`, `SKIP|tokenUid` | the updated token |
| `CANCEL|tokenUid|studentId` | `ERROR|NOT_OWNER` / `ERROR|INVALID_STATE` when not allowed |
| `FIND|F-004` | newest token with that display number (staff lookup) |
| `PING` | `OK|{"pong":true}` (connection check) |

Department codes: `FEE`, `ADMISSIONS`, `EXAM`. Error codes follow SRS Table 3.14; the
backend adds `SERVICE_UNAVAILABLE` when the queue server cannot be reached.

## Notes and limits (from the SRS)

- One counter per department, polling instead of push, JSON and CSV instead of a database.
- Restarting the queue server keeps the history and keeps token ids unique, but active
  queues are not restored (BR-7). Restarting the backend signs everyone out.
- `FIND` and `PING` are small read-only additions to the protocol table for the staff lookup
  box and for testing; they do not change the queue.

## How the project was uploaded (4 sequences)

| Sequence | What it added |
| --- | --- |
| 1 | Python queue server, test tools, sample data generator, C# backend skeleton (models, hash table, merge sort, TCP gateway, `/api/queues`) |
| 2 | Complete backend (accounts, sessions, tokens, staff actions, supervisor, reports), IDS analysis, `start_all.ps1` |
| 3 | Website shell: styles, logo, sign-in / sign-up, home, about / help / contact |
| 4 | Get a token, my token, profile, staff panel, statistics, manage staff, call alerts on every page, component styles, this documentation |

The code was written with the help of an AI assistant; each member is responsible for
understanding and explaining the files they uploaded.
