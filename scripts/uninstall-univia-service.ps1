param(
  [string]$TaskName = "UNIVIA Local Server"
)

# Retire le démarrage autonome UNIVIA (#639). Ne supprime ni la base
# locale, ni install.json, ni les sauvegardes : les données de
# l'établissement restent intactes. Administrateur local requis.

$ErrorActionPreference = "Stop"
$principal = [Security.Principal.WindowsPrincipal]::new(
  [Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw "Le retrait du service autonome exige un administrateur local autorisé."
}
Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
Write-Host "Démarrage autonome UNIVIA retiré. Base locale et sauvegardes conservées."
