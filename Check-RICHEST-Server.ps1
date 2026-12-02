$ErrorActionPreference = 'Continue'
$Port = 47821
Write-Output '=== RICHEST Local CBT Server diagnostic ==='
$Listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($Listener) {
  Write-Output "TCP listener: RUNNING (PID $($Listener.OwningProcess))"
  try {
    $Health = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 5
    if ($Health.ok) {
      Write-Output 'HTTP health: OK'
      Write-Output "Service: $($Health.service)"
      Write-Output "Mode: $($Health.mode)"
      Write-Output "School: $($Health.school)"
    } else { Write-Warning 'HTTP health endpoint responded but did not report ok=true.' }
  } catch { Write-Warning "HTTP health: FAILED — $($_.Exception.Message)" }
} else {
  Write-Warning "TCP listener: NOT RUNNING on port $Port"
  Write-Output 'Try: powershell -NoProfile -ExecutionPolicy Bypass -File .\Start-RICHEST-Server.ps1'
}
$ConfigDir = Join-Path $env:LOCALAPPDATA 'RICHEST-CBT'
foreach ($Log in @((Join-Path $ConfigDir 'server.log'),(Join-Path $ConfigDir 'server.log.err'))) {
  if (Test-Path $Log) {
    Write-Output ""
    Write-Output "=== Recent log: $Log ==="
    Get-Content -Path $Log -Tail 20
  }
}
try {
  $Task = Get-ScheduledTask -TaskName 'RICHEST Local CBT Server' -ErrorAction Stop
  Write-Output ""
  Write-Output "Scheduled task: $($Task.State)"
  $Info = Get-ScheduledTaskInfo -TaskName 'RICHEST Local CBT Server'
  Write-Output "Last task result: $($Info.LastTaskResult)"
  Write-Output "Last run: $($Info.LastRunTime)"
} catch { Write-Warning 'Scheduled startup task not found. Run Setup-RICHEST-Server.ps1 once.' }
