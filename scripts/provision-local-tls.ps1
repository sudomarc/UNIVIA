param(
  [Parameter(Mandatory = $true)]
  [string]$DataDirectory,
  [Parameter(Mandatory = $true)]
  [string]$HostName
)

$ErrorActionPreference = "Stop"

try {
  $data = [System.IO.Path]::GetFullPath($DataDirectory)
  $certDirectory = Join-Path $data "tls"
  New-Item -ItemType Directory -Force -Path $certDirectory | Out-Null

  $hostName = $HostName.Trim().ToLowerInvariant()
  $hostPattern = '^(?=.{3,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$'
  $hasAlphabeticLabel = ($hostName -split '\.' | Where-Object { $_ -notmatch '^\d+

  $rootPath = Join-Path $certDirectory "univia-local-root.cer"
  $pfxPath = Join-Path $certDirectory "univia-local-server.pfx"
  $computer = [System.Net.Dns]::GetHostName()
  $dnsNames = @($hostName, $computer, "$computer.local", "localhost") | Select-Object -Unique

  $root = New-SelfSignedCertificate -Subject "CN=UNIVIA Local Root CA" -CertStoreLocation "Cert:\CurrentUser\My" -KeyAlgorithm RSA -KeyLength 3072 -HashAlgorithm SHA256 -KeyUsage CertSign, CRLSign, DigitalSignature -KeyExportPolicy Exportable -TextExtension @("2.5.29.19={critical}{text}ca=TRUE") -NotAfter (Get-Date).AddYears(5)
  $leaf = New-SelfSignedCertificate -DnsName $dnsNames -Signer $root -CertStoreLocation "Cert:\CurrentUser\My" -KeyAlgorithm RSA -KeyLength 2048 -HashAlgorithm SHA256 -KeyUsage DigitalSignature, KeyEncipherment -KeyExportPolicy Exportable -Type SSLServerAuthentication -NotAfter (Get-Date).AddYears(1)

  $pfxPassword = ConvertTo-SecureString -String ([guid]::NewGuid().ToString("N")) -Force -AsPlainText
  $pfxBstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($pfxPassword)
  try {
    $pfxPasswordPlain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pfxBstr)
  }
  finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pfxBstr)
  }

  Export-Certificate -Cert $root -FilePath $rootPath -Force | Out-Null
  Export-PfxCertificate -Cert $leaf -FilePath $pfxPath -Password $pfxPassword -ChainOption BuildChain -Force | Out-Null
  Import-Certificate -FilePath $rootPath -CertStoreLocation "Cert:\CurrentUser\Root" | Out-Null
  Remove-Item -Path "Cert:\CurrentUser\My\$($root.Thumbprint)" -Force
  Remove-Item -Path "Cert:\CurrentUser\My\$($leaf.Thumbprint)" -Force

  $setupToken = [guid]::NewGuid().ToString("N")
  $installationId = [guid]::NewGuid().ToString("N")
  $icacls = Join-Path $env:SystemRoot "System32\icacls.exe"
  $aclResult = & $icacls $data "/inheritance:r" "/grant:r" "$($env:USERDOMAIN)\$($env:USERNAME):(OI)(CI)F" "SYSTEM:(OI)(CI)F" 2>&1
  if ($LASTEXITCODE -ne 0) { throw "data_directory_acl_failed" }

  $firewallConfigured = $false
  try {
    New-NetFirewallRule -DisplayName "UNIVIA Local Server" -Direction Inbound -Protocol TCP -LocalPort 47821 -Action Allow -Profile Private -ErrorAction Stop | Out-Null
    $firewallConfigured = $true
  }
  catch {
    # The installer reports that a manual private-profile rule is required.
  }

  [pscustomobject]@{
    host = $hostName
    computerName = $computer
    pfxFile = $pfxPath
    pfxPassphrase = $pfxPasswordPlain
    caFile = $rootPath
    setupToken = $setupToken
    installationId = $installationId
    firewallConfigured = $firewallConfigured
  } | ConvertTo-Json -Compress
}
catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
 }).Count -gt 0
  if ($hostName -notmatch $hostPattern -or -not $hasAlphabeticLabel) { throw "hostname_invalid" }

  $rootPath = Join-Path $certDirectory "univia-local-root.cer"
  $pfxPath = Join-Path $certDirectory "univia-local-server.pfx"
  $computer = [System.Net.Dns]::GetHostName()
  $dnsNames = @($hostName, $computer, "$computer.local", "localhost") | Select-Object -Unique

  $root = New-SelfSignedCertificate -Subject "CN=UNIVIA Local Root CA" -CertStoreLocation "Cert:\CurrentUser\My" -KeyAlgorithm RSA -KeyLength 3072 -HashAlgorithm SHA256 -KeyUsage CertSign, CRLSign, DigitalSignature -KeyExportPolicy Exportable -TextExtension @("2.5.29.19={critical}{text}ca=TRUE") -NotAfter (Get-Date).AddYears(5)
  $leaf = New-SelfSignedCertificate -DnsName $dnsNames -Signer $root -CertStoreLocation "Cert:\CurrentUser\My" -KeyAlgorithm RSA -KeyLength 2048 -HashAlgorithm SHA256 -KeyUsage DigitalSignature, KeyEncipherment -KeyExportPolicy Exportable -Type SSLServerAuthentication -NotAfter (Get-Date).AddYears(1)

  $pfxPassword = ConvertTo-SecureString -String ([guid]::NewGuid().ToString("N")) -Force -AsPlainText
  $pfxBstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($pfxPassword)
  try {
    $pfxPasswordPlain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pfxBstr)
  }
  finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pfxBstr)
  }

  Export-Certificate -Cert $root -FilePath $rootPath -Force | Out-Null
  Export-PfxCertificate -Cert $leaf -FilePath $pfxPath -Password $pfxPassword -ChainOption BuildChain -Force | Out-Null
  Import-Certificate -FilePath $rootPath -CertStoreLocation "Cert:\CurrentUser\Root" | Out-Null
  Remove-Item -Path "Cert:\CurrentUser\My\$($root.Thumbprint)" -Force
  Remove-Item -Path "Cert:\CurrentUser\My\$($leaf.Thumbprint)" -Force

  $setupToken = [guid]::NewGuid().ToString("N")
  $installationId = [guid]::NewGuid().ToString("N")
  $icacls = Join-Path $env:SystemRoot "System32\icacls.exe"
  $aclResult = & $icacls $data "/inheritance:r" "/grant:r" "$($env:USERDOMAIN)\$($env:USERNAME):(OI)(CI)F" "SYSTEM:(OI)(CI)F" 2>&1
  if ($LASTEXITCODE -ne 0) { throw "data_directory_acl_failed" }

  $firewallConfigured = $false
  try {
    New-NetFirewallRule -DisplayName "UNIVIA Local Server" -Direction Inbound -Protocol TCP -LocalPort 47821 -Action Allow -Profile Private -ErrorAction Stop | Out-Null
    $firewallConfigured = $true
  }
  catch {
    # The installer reports that a manual private-profile rule is required.
  }

  [pscustomobject]@{
    host = $hostName
    computerName = $computer
    pfxFile = $pfxPath
    pfxPassphrase = $pfxPasswordPlain
    caFile = $rootPath
    setupToken = $setupToken
    installationId = $installationId
    firewallConfigured = $firewallConfigured
  } | ConvertTo-Json -Compress
}
catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
