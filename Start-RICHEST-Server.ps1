$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$ConfigDir = Join-Path $env:LOCALAPPDATA 'RICHEST-CBT'
$ConfigPath = Join-Path $ConfigDir 'server-config.json'
$LogPath = Join-Path $ConfigDir 'server.log'
if (-not (Test-Path $ConfigPath)) { throw "RICHEST server config not found. Run Setup-RICHEST-Server.ps1 first." }
$Config = Get-Content -Raw -Path $ConfigPath | ConvertFrom-Json
if (-not $Config.adminEmail -or -not $Config.passwordHash) { throw "RICHEST server config is incomplete. Run Setup-RICHEST-Server.ps1 again." }
$Port = 47821
$Listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($Listener) {
  try {
    $ExistingHealth = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 4
    if ($ExistingHealth.ok -eq $true -and $ExistingHealth.service -eq 'RICHEST Local CBT Server') {
      Write-Output "RICHEST Local Server is already healthy on port $Port (PID $($Listener.OwningProcess))."
      exit 0
    }
  } catch {
    throw "Port $Port is occupied (PID $($Listener.OwningProcess)), but the RICHEST health check failed. Close the conflicting application or inspect it before starting RICHEST. Details: $($_.Exception.Message)"
  }
  throw "Port $Port is occupied by a service that did not identify itself as RICHEST Local CBT Server (PID $($Listener.OwningProcess)). No second server was started."
}
$Node = (Get-Command node -ErrorAction Stop).Source
$env:RICHEST_ADMIN_EMAIL = [string]$Config.adminEmail
$env:RICHEST_ADMIN_PASSWORD_HASH = [string]$Config.passwordHash
$env:RICHEST_PORT = [string]$Port
$DataDir = Join-Path $ConfigDir 'data'
if (-not (Test-Path $DataDir) -and (Test-Path (Join-Path $Root 'richest-data'))) {
  Copy-Item -Path (Join-Path $Root 'richest-data') -Destination $DataDir -Recurse
}
New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
$env:RICHEST_DATA_DIR = $DataDir
$env:RICHEST_HOST = '0.0.0.0'
$Process = Start-Process -FilePath $Node -ArgumentList 'server/index.cjs' -WorkingDirectory $Root -WindowStyle Hidden -PassThru -RedirectStandardOutput $LogPath -RedirectStandardError ($LogPath + '.err')
$Health = $null
for ($Attempt = 1; $Attempt -le 10; $Attempt++) {
  Start-Sleep -Seconds 1
  try {
    $Health = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 3
    if ($Health.ok -eq $true -and $Health.service -eq 'RICHEST Local CBT Server') { break }
  } catch { $Health = $null }
  if ($Process.HasExited) { break }
}
if ($Health -and $Health.ok -eq $true -and $Health.service -eq 'RICHEST Local CBT Server') {
  Write-Output "RICHEST Local Server is running and healthy. PID $($Process.Id)."
  Write-Output "Local address: http://localhost:$Port"
  Write-Output "LAN address: http://<THIS-PC-WIFI-IP>:$Port"
  Write-Output "Log: $LogPath"
} else {
  if (-not $Process.HasExited) { Stop-Process -Id $Process.Id -Force -ErrorAction SilentlyContinue }
  Write-Output "=== Server output ==="
  if (Test-Path $LogPath) { Get-Content -Path $LogPath -Tail 30 }
  if (Test-Path ($LogPath + '.err')) { Get-Content -Path ($LogPath + '.err') -Tail 30 }
  throw "RICHEST Local Server failed its health check after 10 seconds. Review the log output above."
}
