param(
  [string]$InstallDirectory = $PSScriptRoot,
  [string]$TaskName = "UNIVIA Local Server",
  [string]$ConfigPath = "",
  [string]$ExecutablePath = "",
  [string]$UiFile = ""
)

# Service local autonome UNIVIA (#639) : tâche planifiée système au
# démarrage de Windows, sans session utilisateur, redémarrage automatique
# en cas d'échec. Le serveur lit install.json (UNIVIA_LOCAL_CONFIG_FILE).
# À lancer en administrateur local autorisé, sur le poste/serveur de
# l'établissement uniquement. Aucun SSH/WinRM, aucune découverte réseau.

$ErrorActionPreference = "Stop"
$InstallDirectory = [System.IO.Path]::GetFullPath($InstallDirectory)
$exe = if ($ExecutablePath) { [System.IO.Path]::GetFullPath($ExecutablePath) } else { Join-Path $InstallDirectory "univia-local-server.exe" }
$configPath = if ($ConfigPath) { [System.IO.Path]::GetFullPath($ConfigPath) } else { Join-Path $InstallDirectory "install.json" }
$uiFile = if ($UiFile) { [System.IO.Path]::GetFullPath($UiFile) } else { Join-Path $InstallDirectory "ui\index.html" }
foreach ($required in @($exe, $configPath, $uiFile)) {
  if (-not (Test-Path $required -PathType Leaf)) {
    throw "Paquet serveur incomplet : $required"
  }
}
$principal = [Security.Principal.WindowsPrincipal]::new(
  [Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw "L'installation du service autonome exige un administrateur local autorisé."
}

$logPath = Join-Path $InstallDirectory "server-runtime.log"
$action = New-ScheduledTaskAction -Execute $exe `
  -WorkingDirectory $InstallDirectory
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet `
  -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
  -ExecutionTimeLimit (New-TimeSpan -Seconds 0) `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -StartWhenAvailable
$taskPrincipal = New-ScheduledTaskPrincipal -UserId "SYSTEM" `
  -LogonType ServiceAccount -RunLevel Highest

# Variables du service : uniquement des chemins, aucun secret en clair
# dans la tâche (les secrets restent dans install.json protégé par ACL).
[Environment]::SetEnvironmentVariable(
  "UNIVIA_LOCAL_CONFIG_FILE", $configPath, "Machine")
[Environment]::SetEnvironmentVariable(
  "UNIVIA_LOCAL_UI_FILE", $uiFile, "Machine")
[Environment]::SetEnvironmentVariable("UNIVIA_SIDECAR", "1", "Machine")
[Environment]::SetEnvironmentVariable(
  "UNIVIA_CORS_ORIGINS", "https://univiaschool.vercel.app", "Machine")

Register-ScheduledTask -TaskName $TaskName -Action $action `
  -Trigger $trigger -Settings $settings -Principal $taskPrincipal `
  -Description "Serveur local UNIVIA de l'établissement (source de vérité locale, démarrage autonome)." `
  -Force | Out-Null

Start-ScheduledTask -TaskName $TaskName
Write-Host "Service autonome UNIVIA installé et démarré (tâche '$TaskName', compte SYSTEM, au démarrage)."
Write-Host "Journal du serveur : $logPath"
Write-Host "Vérifiez la santé : https://<nom-dns-local>:47821/.well-known/univia/health"
