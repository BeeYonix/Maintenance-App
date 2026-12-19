param([string]$ApiUrl = 'https://api.maintenance.avtlgrp.com/api')

$ErrorActionPreference = 'Stop'
$android = (Resolve-Path (Join-Path $PSScriptRoot '..\android')).Path
$project = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path
$sdk = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
if (-not (Test-Path $sdk)) { throw "Android SDK not found at $sdk" }
$env:ANDROID_HOME = $sdk
$env:EXPO_PUBLIC_API_URL = $ApiUrl

Push-Location $android
try {
  $appGradle = Join-Path $android 'app\build.gradle'
  $gradleText = Get-Content -LiteralPath $appGradle -Raw
  $gradleText = $gradleText.Replace("buildStagingDirectory 'D:/maintenance-apk-build/app-cxx'", "buildStagingDirectory '$((Split-Path -Qualifier $project).Replace(':', '')):/b'")
  Set-Content -LiteralPath $appGradle -Value $gradleText -NoNewline
  & .\gradlew.bat :app:generateAutolinkingNewArchitectureFiles --no-daemon --max-workers=2
  if ($LASTEXITCODE -ne 0) { throw 'Autolinking failed' }
  $cmake = Join-Path $android 'app\build\generated\autolinking\src\main\jni\Android-autolinking.cmake'
  $text = Get-Content -LiteralPath $cmake -Raw
  $pattern = 'D:/Sangam\\ Fastners\\ APP\+\\ Web/node_modules/\.p/[^/"\r\n]+/node_modules/(?<name>react-native-[^/"\r\n]+)'
  $matches = [regex]::Matches($text, $pattern) | Select-Object -ExpandProperty Value -Unique
  # Keep CMake object paths short enough for Windows ninja's 260-character limit.
  $links = Join-Path (Split-Path -Qualifier $project) 'bl'
  $shortNames = @{ 'react-native-gesture-handler' = 'g'; 'react-native-reanimated' = 'r'; 'react-native-safe-area-context' = 'a'; 'react-native-screens' = 's'; 'react-native-svg' = 'v'; 'react-native-worklets' = 'w' }
  New-Item -ItemType Directory -Path $links -Force | Out-Null
  foreach ($old in $matches) {
    $name = ($old -split '/')[-1]
    $target = ($old -replace '\\ ', ' ') -replace '/', '\'
    if (-not (Test-Path -LiteralPath $target)) { throw "Missing native package $name" }
    $link = Join-Path $links $shortNames[$name]
    if (Test-Path -LiteralPath $link) {
      if ((Get-Item -LiteralPath $link).Target -ne $target) { throw "Native link $link points to a different project" }
    } else { New-Item -ItemType Junction -Path $link -Target $target | Out-Null }
    $short = ($link -replace '\\', '/').Replace(' ', '\ ')
    $text = $text.Replace($old, $short)
  }
  Set-Content -LiteralPath $cmake -Value $text -NoNewline
  & .\gradlew.bat assembleRelease --no-daemon --max-workers=2 -x :app:generateAutolinkingNewArchitectureFiles
  if ($LASTEXITCODE -ne 0) { throw 'APK build failed' }
  Write-Output (Join-Path $android 'app\build\outputs\apk\release\app-release.apk')
} finally { Pop-Location }
