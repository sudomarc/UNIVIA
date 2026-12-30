param()

$ErrorActionPreference = "Stop"

function Read-SecureText([string]$Prompt) {
  $secure = Read-Host $Prompt -AsSecureString
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try {
    return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  }
  finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    $secure.Dispose()
  }
}

$root = [System.IO.Path]::GetFullPath($PSScriptRoot)
$exe = Join-Path $root "univia-local-server.exe"
$tlsScript = Join-Path $root "provision-local-tls.ps1"
$launcher = Join-Path $root "start-local-server.ps1"
$uiFile = Join-Path $root "ui\index.html"
$configPath = Join-Path $root "install.json"

foreach ($required in @($exe, $tlsScript, $launcher, $uiFile)) {
  if (-not (Test-Path $required -PathType Leaf)) {
    throw "Paquet serveur incomplet : $required"
  }
}
if (Test-Path $configPath) {
  throw "Une configuration UNIVIA existe déjà. Ne l'écrasez pas ; utilisez la procédure de récupération."
}
if (Test-Path (Join-Path $root "data\univia.sqlite")) {
  throw "Une base SQLite existe déjà dans ce dossier. Ne la rattachez pas automatiquement ; utilisez une procédure de migration sauvegardée."
}

$portProbe = [System.Net.Sockets.TcpClient]::new()
try {
  try {
    $portProbe.Connect("127.0.0.1", 47821)
    throw "local_port_already_in_use"
  }
  catch [System.Net.Sockets.SocketException] {
    # A refused loopback connection means the port is currently free.
  }
}
finally {
  $portProbe.Dispose()
}

Write-Host "Configuration du serveur local UNIVIA."
Write-Host "À la fin, vous pourrez installer le démarrage autonome (service système) ou lancer le serveur au premier plan."
$schoolId = (Read-Host "Identifiant école figurant sur la licence").Trim()
$schoolName = (Read-Host "Nom officiel de l'établissement").Trim()
$hostName = (Read-Host "Nom DNS interne complet (ex. univia.etablissement.local)").Trim().ToLowerInvariant()
$licenseToken = Read-SecureText "Jeton de licence Ed25519 UNIVIA"
$cloudSyncToken = Read-SecureText "Jeton de synchronisation Cloud par école (facultatif, Entrée pour passer)"

if ($schoolId -notmatch '^[A-Za-z0-9._:-]{2,128}$') {
  throw "Identifiant école invalide."
}
if ($schoolName.Length -lt 2 -or $schoolName.Length -gt 200) {
  throw "Nom d'établissement invalide."
}
$hostPattern = '^(?=.{3,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$'
$hasAlphabeticLabel = ($hostName -split '\.' | Where-Object { $_ -notmatch '^\d+$' }).Count -gt 0
if ($hostName -notmatch $hostPattern -or -not $hasAlphabeticLabel) {
  throw "Nom DNS interne invalide."
}
if ($licenseToken.Length -gt 4096 -or $licenseToken -notmatch '^UNIVIA1\.') {
  throw "Le jeton de licence n'a pas le format UNIVIA1 attendu."
}

# #646: fetch the signed revocation list from the official source before
# verifying the licence. Offline without a provided list = explicit stop,
# never an empty list. The token is public and signed; no secret is fetched.
$revocationListUrl = "https://univiaschool.vercel.app/api/license/revocation"
try {
  $revocationResponse = Invoke-RestMethod -Uri $revocationListUrl -TimeoutSec 15
  $revocationListToken = [string]$revocationResponse.token
} catch {
  throw "Liste de révocation signée inaccessible ($revocationListUrl). Vérifiez la connexion puis réessayez ; aucune installation n'a été créée."
}
if (-not $revocationListToken -or $revocationListToken -notmatch '^UNIVIA-REV1\.') {
  throw "Liste de révocation signée invalide. Aucune installation n'a été créée."
}

# Verify the signed licence before creating certificates, applying ACLs or
# changing the Windows firewall. The executable exits without touching SQLite.
$env:UNIVIA_VERIFY_LICENSE_ONLY = "1"
$env:UNIVIA_SCHOOL_ID = $schoolId
$env:UNIVIA_LICENSE_TOKEN = $licenseToken
$env:UNIVIA_REVOCATION_LIST_TOKEN = $revocationListToken
try {
  & $exe
  $licenseExitCode = $LASTEXITCODE
}
finally {
  Remove-Item Env:\UNIVIA_VERIFY_LICENSE_ONLY -ErrorAction SilentlyContinue
  Remove-Item Env:\UNIVIA_SCHOOL_ID -ErrorAction SilentlyContinue
  Remove-Item Env:\UNIVIA_LICENSE_TOKEN -ErrorAction SilentlyContinue
  Remove-Item Env:\UNIVIA_REVOCATION_LIST_TOKEN -ErrorAction SilentlyContinue
}
if ($licenseExitCode -ne 0) {
  throw "La signature de licence ou l'identifiant école n'est pas valide. Aucun certificat ni règle réseau n'a été créé."
}

$tlsJson = & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $tlsScript -DataDirectory $root -HostName $hostName
if ($LASTEXITCODE -ne 0) {
  throw "La préparation TLS a échoué. Consultez le message précédent."
}
$tls = $tlsJson | ConvertFrom-Json
if (
  -not $tls.host -or
  -not $tls.setupToken -or
  -not $tls.installationId -or
  -not $tls.pfxFile -or
  -not $tls.pfxPassphrase -or
  -not $tls.caFile
) {
  throw "La préparation TLS n'a pas renvoyé toutes les valeurs nécessaires."
}

$config = [ordered]@{
  schoolId = $schoolId
  schoolName = $schoolName
  licenseToken = $licenseToken
  revocationListToken = $revocationListToken
  revocationListUrl = $revocationListUrl
  setupToken = [string]$tls.setupToken
  installationId = [string]$tls.installationId
  host = [string]$tls.host
  pfxFile = [string]$tls.pfxFile
  pfxPassphrase = [string]$tls.pfxPassphrase
  caFile = [string]$tls.caFile
  cloudSyncUrl = "https://univiaschool.vercel.app/api/cloud-sync/ingest"
  cloudSchoolToken = $cloudSyncToken
}
$config | ConvertTo-Json -Depth 4 | Set-Content -Path $configPath -Encoding UTF8

$serverHost = [string]$tls.host
$pairingCode = [string]$tls.setupToken
$caFile = [string]$tls.caFile
$firewallConfigured = [bool]$tls.firewallConfigured
$config = $null
$tls = $null
$licenseToken = $null

Write-Host ""
Write-Host "Configuration créée dans $configPath."
Write-Host "Adresse LAN : https://${serverHost}:47821"
Write-Host "Code d'appairage : $pairingCode"
Write-Host "Certificat racine public : $caFile"
Write-Host "Empreinte SHA-256 du certificat racine :"
certutil.exe -hashfile $caFile SHA256
Write-Host ""
Write-Host "L'administrateur doit distribuer le fichier .cer hors bande, puis vérifier son empreinte sur chaque poste client."
Write-Host "Le PFX, sa passphrase et install.json contiennent des secrets : ne les copiez jamais vers les postes clients."
if (-not $firewallConfigured) { Write-Warning "La règle TCP 47821 n'a pas été créée. Autorisez ce port uniquement sur le profil réseau Privé de Windows." }
$pairingCode = $null
$autonomous = (Read-Host "Installer le démarrage autonome Windows (service système, administrateur requis) ? o/N").Trim().ToLowerInvariant()
if ($autonomous -eq "o" -or $autonomous -eq "oui") {
  # Bootstrap Direction unique : premier démarrage contrôlé avec le mot de
  # passe transmis une seule fois au processus, puis service autonome.
  $adminUsername = (Read-Host "Identifiant du premier compte Direction").Trim()
  $adminPassword = Read-SecureText "Mot de passe Direction (10 caractères minimum)"
  $env:UNIVIA_SIDECAR = "1"
  $env:UNIVIA_LOCAL_CONFIG_FILE = $configPath
  $env:UNIVIA_LOCAL_UI_FILE = $uiFile
  $env:UNIVIA_CORS_ORIGINS = "https://univiaschool.vercel.app"
  $env:UNIVIA_ADMIN_USERNAME = $adminUsername
  $env:UNIVIA_ADMIN_PASSWORD = $adminPassword
  try {
    $bootstrap = Start-Process -FilePath $exe -WorkingDirectory $root -NoNewWindow -PassThru
    $deadline = (Get-Date).AddSeconds(30)
    $listening = $false
    while ((Get-Date) -lt $deadline -and -not $listening) {
      Start-Sleep -Milliseconds 500
      $probe = [System.Net.Sockets.TcpClient]::new()
      try { $probe.Connect("127.0.0.1", 47821); $listening = $true }
      catch [System.Net.Sockets.SocketException] { }
      finally { $probe.Dispose() }
    }
    if (-not $listening) { throw "Le premier démarrage du serveur local a échoué ; service non installé." }
    Stop-Process -Id $bootstrap.Id -Force
    $bootstrap.WaitForExit()
  }
  finally {
    foreach ($name in @("UNIVIA_ADMIN_USERNAME", "UNIVIA_ADMIN_PASSWORD")) {
      Remove-Item "Env:\$name" -ErrorAction SilentlyContinue
    }
    $adminPassword = $null
  }
  & (Join-Path $root "install-univia-service.ps1") -InstallDirectory $root
  exit $LASTEXITCODE
}
Write-Host "Le serveur va démarrer au premier plan. Cette console doit rester ouverte."

& $launcher -ConfigPath $configPath -ExecutablePath $exe -BootstrapDirection
exit $LASTEXITCODE
