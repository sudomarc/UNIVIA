param(
  [string]$ConfigPath = (Join-Path $PSScriptRoot "install.json"),
  [string]$ExecutablePath = (Join-Path $PSScriptRoot "univia-local-server.exe")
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

if ($config.cloudSyncUrl -and $config.cloudSchoolToken) {
  $env:UNIVIA_CLOUD_SYNC_URL = [string]$config.cloudSyncUrl
  $env:UNIVIA_CLOUD_SCHOOL_TOKEN = [string]$config.cloudSchoolToken
}

# Run in the foreground so Windows Task Scheduler monitors the server process.
& $ExecutablePath *>> $logPath
exit $LASTEXITCODE
