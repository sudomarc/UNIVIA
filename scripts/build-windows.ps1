# UNIVIA - construction de l'installeur Windows (a lancer sur le Windows de Patrick)
# Prerequis (une seule fois) : Node.js LTS 22+, Rust (rustup), Visual Studio Build Tools
# (charge de travail "Developpement Desktop en C++"), WebView2 (deja sur Windows 10/11).
# Usage : powershell -ExecutionPolicy Bypass -File scripts\build-windows.ps1
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")

Write-Host "== 1. Verifications =="
node --version
cargo --version

Write-Host "== 2. Tests (100% verts avant de builder) =="
npm ci
npm test
if ($LASTEXITCODE -ne 0) { throw "Tests en echec : build annule." }
npm run typecheck
if ($LASTEXITCODE -ne 0) { throw "Typecheck en echec : build annule." }

Write-Host "== 3. Sidecar serveur local en executable unique (Node SEA) =="
# Le sidecar embarque desktop/local-server.ts et ses modules. esbuild bundle
# en un seul fichier CJS, puis Node SEA le transforme en .exe autonome :
# aucun Node a installer a l'ecole.
npm install --no-save esbuild postject
npx esbuild desktop/local-server.ts --bundle --platform=node --format=cjs --outfile=dist/univia-local-server.cjs
node --experimental-sea-config desktop/sea-config.json
New-Item -ItemType Directory -Force "src-tauri/binaries" | Out-Null
Copy-Item (Get-Command node).Source "src-tauri/binaries/univia-local-server-x86_64-pc-windows-msvc.exe" -Force
npx postject "src-tauri/binaries/univia-local-server-x86_64-pc-windows-msvc.exe" NODE_SEA_BLOB dist/sea-prep.blob --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2

Write-Host "== 4. Cles auto-update Tauri (une seule fois) =="
if (-not (Test-Path "$env:USERPROFILE\.tauri\univia.key")) {
  Write-Host "Generez la paire de cles updater :"
  Write-Host '  npx @tauri-apps/cli signer generate -w "$env:USERPROFILE\.tauri\univia.key"'
  Write-Host "Puis collez la cle PUBLIQUE affichee dans src-tauri\tauri.conf.json (plugins.updater.pubkey),"
  Write-Host "a la place de REMPLACER_PAR_LA_CLE_PUBLIQUE_UPDATER_TAURI. La cle privee ne quitte jamais ce poste."
  throw "Cle updater absente : generation requise avant un build distribue."
}
$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content "$env:USERPROFILE\.tauri\univia.key" -Raw

Write-Host "== 5. Build Tauri (installeurs NSIS .exe + MSI) =="
npm run tauri:build:windows
if ($LASTEXITCODE -ne 0) { throw "Build Tauri en echec." }

Write-Host "== Termine =="
Write-Host "Installeurs dans src-tauri\target\release\bundle\nsis\ et ...\msi\"
Write-Host "Sans certificat Authenticode, SmartScreen affichera un avertissement a l'installation."
