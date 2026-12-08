# CampusQueue

Web-based queue management system for the university's Fee Section, Admissions Office and
Examination Section. Students take a token online, staff call tokens from a counter panel,
and a supervisor manages staff accounts.

```
Browser (HTML/CSS/JS)  --HTTP-->  C# ASP.NET Core backend  --TCP (port 5050)-->  Python queue server
```

## Sequence 1 of 4: queue server + backend skeleton

This first upload contains the Python queue server (the heart of the system), test tools,
and the start of the C# backend that talks to it over TCP.

| File | What it does |
| --- | --- |
| `.gitignore` | Keeps `bin/`, `obj/` and `data/` out of GitHub |
| `queue_server/queue_server.py` | TCP server on port 5050. One thread per client, one lock, a `deque` per department, a token dictionary, full token life cycle, CSV history |
| `queue_server/config.json` | Port, departments, average service time |
| `tools/tcp_client.py` | Type protocol commands (e.g. `GET_QUEUE\|FEE`) by hand and see the reply |
| `tools/concurrency_test.py` | Many clients at once, to check the lock keeps token numbers correct |
| `analysis/generate_sample.py` | Makes demo token history (with some dirty rows) for the analysis in Sequence 2 |
| `backend/CampusQueue.Backend.csproj` | .NET 8 web project |
| `backend/appsettings.json` | Port 5000, data folder, queue server address, TCP timeout, fair-call rules |
| `backend/Models/Models.cs` | Account, StaffAssignment, Roles, Departments, request records, CallRules |
| `backend/DataStructures/HashTable.cs` | Hand-written hash table (separate chaining), used for account lookup |
| `backend/DataStructures/MergeSort.cs` | Hand-written merge sort, used to rank report data |
| `backend/Services/QueueGateway.cs` | `TcpClient` that sends one command line and reads the JSON reply |
| `backend/Program.cs` | **Skeleton version:** web server + two endpoints only |

### Endpoints in this version

| Address | Result |
| --- | --- |
| `GET /api/health` | `{"ok":true}` if the backend is running |
| `GET /api/queues` | Summary of all three queues, read from the Python server over TCP |

## How to test

Terminal 1:

```powershell
python queue_server\queue_server.py
```

Terminal 2:

```powershell
cd backend; dotnet run
```

Open http://localhost:5000/api/queues. Stop the Python server and refresh: you get
`SERVICE_UNAVAILABLE` (503). Try the protocol by hand:

```powershell
python tools\tcp_client.py
```

## Still to come

| Sequence | Adds |
| --- | --- |
| 2 | Accounts and sign-in, token and staff endpoints, reports, IDS analysis, `start_all.ps1` |
| 3 | Website shell: styles, logo, sign-in / sign-up, home and info pages |
| 4 | Get a token, my token, profile, staff panel, statistics, manage staff, call alerts |

Requirements: .NET SDK 8+, Python 3.

## Note

The code was written with the help of an AI assistant; each member is responsible for
understanding and explaining the files they upload.
