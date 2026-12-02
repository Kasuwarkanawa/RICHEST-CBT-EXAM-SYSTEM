$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$HashScript = Join-Path $Root 'server\create-admin-hash.cjs'
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js is not installed or is not available in PATH. Install Node.js 20 or later, then reopen PowerShell.' }
if (-not (Test-Path $HashScript)) { throw "Password hash script not found: $HashScript" }
$Email = Read-Host 'Admin email'
if ([string]::IsNullOrWhiteSpace($Email)) { $Email = 'wizardmaster979@gmail.com' }
$SecurePassword = Read-Host 'Create a NEW private admin password (12+ characters)' -AsSecureString
$BSTR = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecurePassword)
try { $PlainPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($BSTR) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($BSTR) }
if ($PlainPassword.Length -lt 12) { throw 'Password must contain at least 12 characters. Run setup again.' }
try {
  $Hash = $PlainPassword | & node $HashScript --stdin
  if ($LASTEXITCODE -ne 0 -or -not ($Hash -match '^scrypt:[0-9a-f]+:[0-9a-f]+$')) { throw 'Could not generate the password hash.' }
} finally { $PlainPassword = $null; $SecurePassword = $null }
$ConfigDir = Join-Path $env:LOCALAPPDATA 'RICHEST-CBT'
New-Item -ItemType Directory -Force -Path $ConfigDir | Out-Null
$Config = [ordered]@{ adminEmail = $Email.Trim().ToLowerInvariant(); passwordHash = $Hash.Trim(); configuredAt = (Get-Date).ToUniversalTime().ToString('o') }
$ConfigPath = Join-Path $ConfigDir 'server-config.json'
$Config | ConvertTo-Json | Set-Content -Path $ConfigPath -Encoding UTF8

# Allow school computers on trusted Domain/Private Wi-Fi to reach the LAN server.
try {
  $Identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $Principal = New-Object Security.Principal.WindowsPrincipal($Identity)
  if ($Principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    $FirewallRule = Get-NetFirewallRule -DisplayName 'RICHEST CBT Local Server TCP 47821' -ErrorAction SilentlyContinue
    if ($FirewallRule) {
      Set-NetFirewallRule -DisplayName 'RICHEST CBT Local Server TCP 47821' -Enabled True -Profile Domain,Private
    } else {
      New-NetFirewallRule -DisplayName 'RICHEST CBT Local Server TCP 47821' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 47821 -Profile Domain,Private | Out-Null
    }
    Write-Output 'Windows Firewall: TCP 47821 allowed on Domain/Private networks.'
  } else {
    Write-Warning 'Run Setup-RICHEST-Server.ps1 as Administrator to add the Windows Firewall LAN rule. Local access can work, but other school computers may be blocked until this rule is added.'
  }
} catch {
  Write-Warning "Could not configure the Windows Firewall rule automatically: $($_.Exception.Message)"
}
$StartScript = Join-Path $Root 'Start-RICHEST-Server.ps1'
$TaskArgs = '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $StartScript + '"'
$Action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $TaskArgs
$Trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName 'RICHEST Local CBT Server' -Action $Action -Trigger $Trigger -Settings $Settings -Description 'Starts the RICHEST CBT Local Server when the designated school server account signs in.' -Force | Out-Null
Write-Output 'RICHEST server configuration saved outside the GitHub repository.'
Write-Output 'Automatic server startup has been scheduled at Windows sign-in.'
$ExistingListener = Get-NetTCPConnection -LocalPort 47821 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($ExistingListener) {
  $ExistingProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $($ExistingListener.OwningProcess)" -ErrorAction SilentlyContinue
  if ($ExistingProcess -and $ExistingProcess.CommandLine -and ($ExistingProcess.CommandLine.Contains('server/index.cjs') -or $ExistingProcess.CommandLine.Contains('server\index.cjs'))) {
    Stop-Process -Id $ExistingListener.OwningProcess -Force
    Start-Sleep -Seconds 2
  } else {
    throw "Port 47821 is occupied by another application (PID $($ExistingListener.OwningProcess)). Close it, then run setup again."
  }
}
Write-Output 'Starting the Local Server now...'
& $StartScript
