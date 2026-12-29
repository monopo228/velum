# Copies the profile of the portable Velum to the installed one. The old profile stays where it is.
#   powershell -ExecutionPolicy Bypass -File tools\move_profile.ps1
param(
  [string]$From = 'E:\BrowserSSD\profiles\main',
  [string]$To = "$env:LOCALAPPDATA\Velum\User Data",
  [string]$Program = "$env:LOCALAPPDATA\Velum\Application\chrome.exe"
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath "$From\Local State")) { Write-Host "Нет профиля в $From"; exit 1 }
if (-not (Test-Path -LiteralPath $Program)) { Write-Host 'Сначала установите Velum.'; exit 1 }
$folders = @((Split-Path $Program), 'E:\BrowserSSD\vela')
$running = Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object {
  $path = $_.ExecutablePath; $path -and ($folders | Where-Object { $path.StartsWith("$_\", 'OrdinalIgnoreCase') }) }
if ($running) { Write-Host 'Закройте все окна Velum и запустите команду ещё раз.'; exit 1 }
if (Test-Path -LiteralPath $To) {
  $kept = "$To " + (Get-Date -Format 'yyyy-MM-dd HH-mm-ss')
  Rename-Item -LiteralPath $To -NewName (Split-Path $kept -Leaf)
  Write-Host "Прежний профиль установленной версии сохранён: $kept"
}
robocopy $From $To /E /R:1 /W:1 /NFL /NDL /NJH /NJS /NP /XD Cache 'Code Cache' GPUCache GrShaderCache ShaderCache DawnGraphiteCache DawnWebGPUCache Crashpad /XF lockfile 'Singleton*' | Out-Null
if ($LASTEXITCODE -ge 8) { Write-Host "Скопировалось не всё (код $LASTEXITCODE). Старый профиль цел."; exit 1 }
Write-Host 'Готово. Открывайте Velum ярлыком на рабочем столе.'
exit 0
