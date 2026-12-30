# UNIVIA - construction de l'installeur Windows (a lancer sur Windows)
# Prerequis : Node.js LTS 22+, Rust (rustup), Visual Studio Build Tools,
# WebView2 (installe par le bootstrapper Tauri si absent).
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

Write-Host "== 3. Serveur local autonome (Node SEA) =="
npm install --no-save --package-lock=false esbuild@0.28.2 postject@1.0.0-alpha.6
npx --no-install esbuild desktop/local-server.ts --bundle --platform=node --format=cjs --outfile=dist/univia-local-server.cjs
node --experimental-sea-config desktop/sea-config.json
New-Item -ItemType Directory -Force "src-tauri/binaries" | Out-Null
Copy-Item (Get-Command node).Source "src-tauri/binaries/univia-local-server-x86_64-pc-windows-msvc.exe" -Force
npx --no-install postject "src-tauri/binaries/univia-local-server-x86_64-pc-windows-msvc.exe" NODE_SEA_BLOB dist/sea-prep.blob --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2
New-Item -ItemType Directory -Force "dist/univia-dedicated-server" | Out-Null
Copy-Item "src-tauri/binaries/univia-local-server-x86_64-pc-windows-msvc.exe" "dist/univia-dedicated-server/univia-local-server.exe"
Copy-Item "scripts/provision-local-tls.ps1","scripts/start-local-server.ps1","scripts/setup-dedicated-server.ps1","scripts/install-univia-service.ps1","scripts/uninstall-univia-service.ps1","desktop/local-install.example.json","docs/DEDICATED-SERVER-MANUAL.md" "dist/univia-dedicated-server/"
Copy-Item "desktop/ui" "dist/univia-dedicated-server/ui" -Recurse -Force
Compress-Archive -Path "dist/univia-dedicated-server/*" -DestinationPath "dist/univia-dedicated-server-windows-x64.zip" -Force


Write-Host "== 4. Cles auto-update Tauri (une seule fois) =="
if (-not (Test-Path "$env:USERPROFILE\.tauri\univia.key")) {
  Write-Host "Generez la paire de cles updater :"
  Write-Host '  npx @tauri-apps/cli signer generate -w "$env:USERPROFILE\.tauri\univia.key"'
  Write-Host "Puis configurez la cle publique dans src-tauri\tauri.conf.json (plugins.updater.pubkey)."
  Write-Host "La cle privee ne quitte jamais ce poste et ne doit jamais etre commitee."
  throw "Cle updater absente : generation requise avant un build distribue."
}
$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content "$env:USERPROFILE\.tauri\univia.key" -Raw

Write-Host "== 5. Build Tauri (installeurs NSIS .exe + MSI) =="
npm run tauri:build:windows
if ($LASTEXITCODE -ne 0) { throw "Build Tauri en echec." }

Write-Host "== Termine =="
Write-Host "Installeurs dans src-tauri\target\release\bundle\nsis\ et ...\msi\"
Write-Host "Le premier demarrage ouvre le setup UNIVIA heberge. Internet est requis pour charger ce setup."
Write-Host "Sans certificat Authenticode, SmartScreen affichera un avertissement a l'installation."
