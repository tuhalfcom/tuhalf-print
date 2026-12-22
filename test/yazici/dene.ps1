# Dogrudan baski denemesi: "Microsoft Print to PDF" ile gercek olculerde sayfa basar (GitHub Windows makinesinde calisir)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force out | Out-Null
Get-Printer | Format-Table Name, DriverName | Out-String | Write-Host
if (-not (Get-Printer -Name 'Microsoft Print to PDF' -ErrorAction SilentlyContinue)) {
  Enable-WindowsOptionalFeature -Online -FeatureName Printing-PrintToPDFServices-Features -NoRestart | Out-String | Write-Host
}
Add-Type -AssemblyName System.Drawing
function Img($p, $w, $h, $col) {
  $b = New-Object System.Drawing.Bitmap $w, $h; $g = [System.Drawing.Graphics]::FromImage($b)
  $g.Clear([System.Drawing.Color]::FromName($col))
  $g.FillRectangle([System.Drawing.Brushes]::White, 0, 0, [int]($w / 4), [int]($h / 8))     # sol ust kose isareti
  $g.DrawRectangle((New-Object System.Drawing.Pen([System.Drawing.Color]::Black, 40)), 20, 20, $w - 40, $h - 40)
  $g.Dispose(); $b.Save($p, [System.Drawing.Imaging.ImageFormat]::Png); $b.Dispose()
}
$d = (Resolve-Path out).Path
Img "$d\a.png" 5906 8268 'Red'; Img "$d\b.png" 3543 4961 'Blue'; Img "$d\s.png" 1200 38 'Lime'
$st = @{ file = "$d\s.png"; leftMm = 8; bottomMm = 1 }
$base = @{ printer = 'Microsoft Print to PDF'; dpi = 300; title = 'Sayfa-01-deneme'; widthMm = 1117.6; lengthMm = 706; timeoutMin = 2 }
$job = $base + @{ toFile = "$d\sayfa.pdf"; items = @(
  @{ src = "$d\a.png"; xMm = 3; yMm = 3; wMm = 500; hMm = 700; rotated = $false; strip = $st },
  @{ src = "$d\b.png"; xMm = 504; yMm = 3; wMm = 300; hMm = 420; rotated = $true; strip = $st }) }
$i = 0
foreach ($k in @(($base + @{ check = $true; items = @() }), $job, ($base.Clone() | % { $_.printer = 'Yok Boyle Yazici'; $_.check = $true; $_ }))) {
  $i++; [IO.File]::WriteAllText("$d\job$i.json", ($k | ConvertTo-Json -Depth 6))
  $sw = [Diagnostics.Stopwatch]::StartNew()
  powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File src\main\yazdir.ps1 -Job "$d\job$i.json" -Out "$d\sonuc$i.json"
  Write-Host "$i) $($sw.Elapsed.TotalSeconds) sn" (Get-Content "$d\sonuc$i.json")
}
Start-Sleep 5; Get-ChildItem out | Format-Table Name, Length | Out-String | Write-Host
