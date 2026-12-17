# KI-Netz: Windows-PC als Rechenknoten einrichten (z. B. JARON-DESKTOP2).
#   powershell -ExecutionPolicy Bypass -File tools\ki-netz\install-windows.ps1
# Ohne Repo (Download aus Nexus › KI-Netz › PC hinzufügen): lädt agent/ki_worker.py von der Nexus-Seite nach ~\.ki-netz.
# Legt das Token nur für dein Konto lesbar ab und startet den Worker bei jeder Anmeldung unsichtbar.
# Kein offener Port: der Worker verbindet sich nur ausgehend mit Supabase und lokal mit Ollama (127.0.0.1).
$ErrorActionPreference = 'Stop'
$repo = Join-Path $PSScriptRoot '..\..'
$home_ = Join-Path $env:USERPROFILE '.ki-netz'
New-Item -ItemType Directory -Force -Path $home_ | Out-Null
$cmd = Get-Command py -ErrorAction SilentlyContinue
if ($cmd) { $py = $cmd.Source; $pyArgs = @('-3') } else { $py = (Get-Command python -ErrorAction Stop).Source; $pyArgs = @() }

$tokFile = Join-Path $home_ 'token'
if (-not (Test-Path $tokFile)) {
  $sec = Read-Host 'Token aus Nexus > KI-Netz > PC hinzufuegen (nxw_...)' -AsSecureString
  $tok = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
  if ($tok -notmatch '^nxw_[0-9a-f]{48}$') { throw 'Token hat das falsche Format' }
  Set-Content -Path $tokFile -Value $tok -NoNewline -Encoding ascii
  Remove-Variable tok
  # Nur das eigene Konto darf lesen
  icacls $tokFile /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null
}

$worker = Join-Path $repo 'agent\ki_worker.py'
if (-not (Test-Path $worker)) {
  $worker = Join-Path $home_ 'ki_worker.py'
  Invoke-WebRequest -UseBasicParsing -Uri 'https://jrn1401.github.io/jopml-nexus/agent/ki_worker.py' -OutFile $worker
  # Gaming-Modus: Spiel läuft → keine KI-Aufgaben, Modelle werden entladen (liegt neben dem Worker).
  Invoke-WebRequest -UseBasicParsing -Uri 'https://jrn1401.github.io/jopml-nexus/agent/gaming_guard.py' -OutFile (Join-Path $home_ 'gaming_guard.py')
}
& $py @pyArgs $worker --check
$action = New-ScheduledTaskAction -Execute ($py -replace 'py.exe$', 'pyw.exe' -replace 'python.exe$', 'pythonw.exe') -Argument (($pyArgs + @('-I', "`"$worker`"")) -join ' ')
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName 'KI-Netz-Worker' -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName 'KI-Netz-Worker'
Write-Host 'Fertig: Der Worker startet bei jeder Anmeldung. Stoppen: Stop-ScheduledTask KI-Netz-Worker'
