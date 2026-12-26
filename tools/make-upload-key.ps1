# Makes the Google Play upload key for Tidebreaker on Windows and prints the four GitHub secrets
# the Android workflow needs. Same result as tools/make-upload-key.sh.
#
#   powershell -ExecutionPolicy Bypass -File tools\make-upload-key.ps1
#
# Needs keytool, which comes with any JDK (for example Temurin 21) or with Android Studio
# (C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe). The script looks in both places.
# Keep tidebreaker-upload.jks and the password somewhere safe (a password manager), never in the repo.
param([string]$Out = "tidebreaker-upload.jks")
$ErrorActionPreference = "Stop"
$Alias = "upload"

$keytool = (Get-Command keytool -ErrorAction SilentlyContinue).Source
if (-not $keytool) {
  $candidates = @(
    "$env:JAVA_HOME\bin\keytool.exe",
    "$env:ProgramFiles\Android\Android Studio\jbr\bin\keytool.exe",
    "$env:LOCALAPPDATA\Programs\Android Studio\jbr\bin\keytool.exe"
  ) + (Get-ChildItem "$env:ProgramFiles\Eclipse Adoptium\*\bin\keytool.exe", "$env:ProgramFiles\Java\*\bin\keytool.exe" -ErrorAction SilentlyContinue | ForEach-Object FullName)
  $keytool = $candidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
}
if (-not $keytool) { throw "keytool not found. Install a JDK (winget install EclipseAdoptium.Temurin.21.JDK) or Android Studio, then run this again." }
if (Test-Path $Out) { throw "$Out already exists; not overwriting it." }

$p1 = Read-Host "Choose a keystore password (6+ characters)" -AsSecureString
$p2 = Read-Host "Type it again" -AsSecureString
$plain1 = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($p1))
$plain2 = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($p2))
if ($plain1 -ne $plain2) { throw "Passwords differ." }
if ($plain1.Length -lt 6) { throw "Too short." }

# PKCS12 keystores use one password for the store and the key
& $keytool -genkeypair -keystore $Out -storetype PKCS12 -alias $Alias -keyalg RSA -keysize 4096 `
  -validity 10000 -storepass $plain1 -keypass $plain1 -dname "CN=Vyvyx, O=Vyvyx" | Out-Null
if ($LASTEXITCODE -ne 0) { throw "keytool failed." }

$b64File = "$Out.base64.txt"
[Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path $Out))) | Set-Content -NoNewline -Encoding ascii $b64File

Write-Host ""
Write-Host "Made $Out. Add these as repository secrets on GitHub"
Write-Host "(github.com/kire256/tidebreaker > Settings > Secrets and variables > Actions > New repository secret):"
Write-Host ""
Write-Host "  TIDEBREAKER_KEYSTORE_BASE64   the whole contents of $b64File (open it in Notepad, Ctrl+A, Ctrl+C)"
Write-Host "  TIDEBREAKER_KEYSTORE_PASSWORD the password you just typed"
Write-Host "  TIDEBREAKER_KEY_ALIAS         $Alias"
Write-Host "  TIDEBREAKER_KEY_PASSWORD      the same password"
Write-Host ""
Write-Host "Then delete $b64File (the .jks itself is what you back up)."
