# CampusQueue - start everything (Windows PowerShell)
# Opens two windows: the Python queue server and the C# backend.
# Then open http://localhost:5000 in a browser.
#
#   Right-click this file > Run with PowerShell
#   or in a terminal:  powershell -ExecutionPolicy Bypass -File .\start_all.ps1

$root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "Starting the Python queue server (TCP port 5050)..."
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$root'; python queue_server\queue_server.py"

Start-Sleep -Seconds 1

Write-Host "Starting the C# backend (http://localhost:5000)..."
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$root\backend'; dotnet run"

Write-Host ""
Write-Host "When the backend window says 'Now listening on: http://localhost:5000', open that address."
Write-Host "To make the statistics: python analysis\analyze.py   (or: python analysis\generate_sample.py then python analysis\analyze.py --sample)"
