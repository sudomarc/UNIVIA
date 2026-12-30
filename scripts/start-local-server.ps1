param(
  [string]$ConfigPath = (Join-Path $PSScriptRoot "install.json"),
  [string]$ExecutablePath = (Join-Path $PSScriptRoot "univia-local-server.exe"),
  [switch]$BootstrapDirection
)

$ErrorActionPreference = "Stop"
$config = Get-Content -Raw -Path $ConfigPath | ConvertFrom-Json
$logPath = Join-Path (Split-Path -Parent $ConfigPath) "server-runtime.log"

$env:UNIVIA_SIDECAR = "1"
$env:UNIVIA_LOCAL_DATA_DIR = Join-Path (Split-Path -Parent $ConfigPath) "data"
$env:UNIVIA_SCHOOL_ID = [string]$config.schoolId
$env:UNIVIA_SCHOOL_NAME = [string]$config.schoolName
$env:UNIVIA_LOCAL_PORT = "47821"
$env:UNIVIA_TLS_PFX_FILE = [string]$config.pfxFile
$env:UNIVIA_TLS_PFX_PASSPHRASE = [string]$config.pfxPassphrase
$env:UNIVIA_TLS_CA_FILE = [string]$config.caFile
$env:UNIVIA_SETUP_TOKEN = [string]$config.setupToken
$env:UNIVIA_CORS_ORIGINS = "https://univiaschool.vercel.app"
$env:UNIVIA_LICENSE_TOKEN = [string]$config.licenseToken
$env:UNIVIA_LICENSE_PUBLIC_KEY = "0XhpG0ALUIJcHlpfoJ7UzcalNEZsGLeOJIJyBFJLW0A"

if ($config.revocationListToken) {
  $env:UNIVIA_REVOCATION_LIST_TOKEN = [string]$config.revocationListToken
}
if ($config.cloudSyncUrl -and $config.cloudSchoolToken) {
  $env:UNIVIA_CLOUD_SYNC_URL = [string]$config.cloudSyncUrl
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
  }
}

# Foreground process: this console must remain open while the dedicated
# server serves LAN clients. No Windows service/task is installed here.
$serverExitCode = 0
try {
  & $ExecutablePath *>> $logPath
  $serverExitCode = $LASTEXITCODE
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
}
exit $serverExitCode
