param(
  [string]$ConfigPath = (Join-Path $PSScriptRoot "install.json"),
  [string]$ExecutablePath = (Join-Path $PSScriptRoot "univia-local-server.exe"),
  [switch]$BootstrapDirection
)

$ErrorActionPreference = "Stop"
$ConfigPath = [System.IO.Path]::GetFullPath($ConfigPath)
$ExecutablePath = [System.IO.Path]::GetFullPath($ExecutablePath)
$config = Get-Content -Raw -Path $ConfigPath | ConvertFrom-Json
$logDirectory = Split-Path -Parent $ConfigPath
$logPath = Join-Path $logDirectory "server-runtime.log"
$errorLogPath = Join-Path $logDirectory "server-runtime.error.log"

$env:UNIVIA_SIDECAR = "1"
$env:UNIVIA_LOCAL_DATA_DIR = Join-Path $logDirectory "data"
$env:UNIVIA_LOCAL_UI_FILE = Join-Path $PSScriptRoot "ui\index.html"
$env:UNIVIA_SCHOOL_ID = [string]$config.schoolId
$env:UNIVIA_SCHOOL_NAME = [string]$config.schoolName
$env:UNIVIA_INSTALLATION_ID = [string]$config.installationId
$env:UNIVIA_LOCAL_PORT = "47821"
$env:UNIVIA_TLS_PFX_FILE = [string]$config.pfxFile
$env:UNIVIA_TLS_PFX_PASSPHRASE = [string]$config.pfxPassphrase
$env:UNIVIA_TLS_CA_FILE = [string]$config.caFile
$env:UNIVIA_SETUP_TOKEN = [string]$config.setupToken
$env:UNIVIA_CORS_ORIGINS = "https://univiaschool.vercel.app"
$env:UNIVIA_LICENSE_TOKEN = [string]$config.licenseToken

$env:UNIVIA_REVOCATION_LIST_URL = if ($config.revocationListUrl) { [string]$config.revocationListUrl } else { "https://univiaschool.vercel.app/api/license/revocation" }
if ($config.revocationListToken) {
  $env:UNIVIA_REVOCATION_LIST_TOKEN = [string]$config.revocationListToken
}
if ($config.cloudSchoolToken) {
  $env:UNIVIA_CLOUD_SYNC_URL = if ($config.cloudSyncUrl) { [string]$config.cloudSyncUrl } else { "https://univiaschool.vercel.app/api/cloud-sync/ingest" }
  $env:UNIVIA_CLOUD_SCHOOL_TOKEN = [string]$config.cloudSchoolToken
}

if ($BootstrapDirection) {
  $env:UNIVIA_ADMIN_USERNAME = (Read-Host "Identifiant du premier compte Direction").Trim()
  $securePassword = Read-Host "Mot de passe Direction (10 caractères minimum)" -AsSecureString
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
  try {
    $env:UNIVIA_ADMIN_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  }
  finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    $securePassword.Dispose()
    $securePassword = $null
  }
}

# Start the server as a child of this console, then clear secrets from the
# PowerShell parent immediately. The child already received its own environment.
$serverExitCode = 0
try {
  $process = Start-Process -FilePath $ExecutablePath -WorkingDirectory $PSScriptRoot -NoNewWindow -PassThru -RedirectStandardOutput $logPath -RedirectStandardError $errorLogPath

  foreach ($name in @(
    "UNIVIA_ADMIN_USERNAME",
    "UNIVIA_ADMIN_PASSWORD",
    "UNIVIA_LICENSE_TOKEN",
    "UNIVIA_REVOCATION_LIST_TOKEN",
    "UNIVIA_TLS_PFX_PASSPHRASE",
    "UNIVIA_SETUP_TOKEN",
    "UNIVIA_CLOUD_SCHOOL_TOKEN"
  )) {
    Remove-Item "Env:\$name" -ErrorAction SilentlyContinue
  }

  $config = $null
  Write-Host "Serveur UNIVIA en cours d'exécution. Journal : $logPath"
  Write-Host "Erreurs : $errorLogPath"
  Write-Host "Gardez cette console ouverte. Ctrl+C arrête le serveur."
  $process.WaitForExit()
  $serverExitCode = $process.ExitCode
}
finally {
  foreach ($name in @(
    "UNIVIA_ADMIN_USERNAME",
    "UNIVIA_ADMIN_PASSWORD",
    "UNIVIA_LICENSE_TOKEN",
    "UNIVIA_REVOCATION_LIST_TOKEN",
    "UNIVIA_TLS_PFX_PASSPHRASE",
    "UNIVIA_SETUP_TOKEN",
    "UNIVIA_CLOUD_SCHOOL_TOKEN"
  )) {
    Remove-Item "Env:\$name" -ErrorAction SilentlyContinue
  }
  if ($securePassword) {
    $securePassword.Dispose()
  }
  $config = $null
}
exit $serverExitCode
