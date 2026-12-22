# Dogrudan baski denemesi: "Microsoft Print to PDF" ile gercek olculerde sayfa basar (GitHub Windows makinesinde calisir)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force out | Out-Null
Get-Printer | Format-Table Name, DriverName | Out-String | Write-Host
if (-not (Get-Printer -Name 'Microsoft Print to PDF' -ErrorAction SilentlyContinue)) {
  Enable-WindowsOptionalFeature -Online -FeatureName Printing-PrintToPDFServices-Features -NoRestart | Out-String | Write-Host
}
foreach ($d in 'Microsoft PS Class Driver','MS Publisher Color Printer','MS Publisher Imagesetter','Microsoft XPS Document Writer v4','Microsoft PCL6 Class Driver','Generic / Text Only','Microsoft enhanced Point and Print compatibility driver') {
  try { Add-PrinterDriver -Name $d; Add-Printer -Name "T $d" -DriverName $d -PortName 'FILE:' ; Write-Host "SURUCU VAR $d" } catch { Write-Host "SURUCU YOK $d $($_.Exception.Message)" }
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
foreach ($n in 'Microsoft Print to PDF','T MS Publisher Imagesetter') { foreach ($z in @(609.6,706),@(400,600),@(250,300),@(297,420)) {
  $k = $base.Clone(); $k.printer = $n; $k.check = $true; $k.items = @(); $k.widthMm = $z[0]; $k.lengthMm = $z[1]; [IO.File]::WriteAllText("$d\k.json", ($k | ConvertTo-Json -Depth 6))
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File src\main\yazdir.ps1 -Job "$d\k.json" -Out "$d\k2.json"; Write-Host "9) $n $z" (Get-Content "$d\k2.json")
} }
# Cizim: A3'e kucultulmus ayni sayfa duzeni
$m = $base + @{ toFile = "$d\sayfa.pdf"; items = @(
  @{ src = "$d\a.png"; xMm = 3; yMm = 3; wMm = 150; hMm = 210; rotated = $false; strip = $st },
  @{ src = "$d\b.png"; xMm = 3; yMm = 214; wMm = 150; hMm = 210; rotated = $true; strip = $st }) }
$m.widthMm = 297; $m.lengthMm = 420; [IO.File]::WriteAllText("$d\m.json", ($m | ConvertTo-Json -Depth 6))
powershell.exe -NoProfile -ExecutionPolicy Bypass -File src\main\yazdir.ps1 -Job "$d\m.json" -Out "$d\m2.json"; Write-Host "8) cizim" (Get-Content "$d\m2.json")
# Buyuk sayfa: serbest olcuyu kabul eden surucu, gercek boyut ve gercek cozunurluk
$job.printer = 'T Generic / Text Only'; $job.toFile = "$d\buyuk.prn"; [IO.File]::WriteAllText("$d\b.json", ($job | ConvertTo-Json -Depth 6))
$sw = [Diagnostics.Stopwatch]::StartNew(); powershell.exe -NoProfile -ExecutionPolicy Bypass -File src\main\yazdir.ps1 -Job "$d\b.json" -Out "$d\b2.json"; Write-Host "7) buyuk $($sw.Elapsed.TotalSeconds)" (Get-Content "$d\b2.json")
Start-Sleep 4
node -e "const Y=require('./src/main/yazdir');const j=JSON.parse(require('fs').readFileSync('out/m.json','utf8').replace(/^\uFEFF/,''));(async()=>{console.log('6) program', JSON.stringify(await Y.run({...j,check:true})));console.log('6) olcu', JSON.stringify(await Y.run({...j,check:true,widthMm:1117.6})));console.log('6) yok', JSON.stringify(await Y.run({...j,check:true,printer:'Olmayan Yazıcı'})));})()"
# Kuyruk: duraklatilmis yaziciya giden is zaman asiminda geri cekilir
Add-Printer -Name 'T Kuyruk' -DriverName 'Generic / Text Only' -PortName 'LPT1:'
$job.printer = 'T Kuyruk'; $job.Remove('toFile'); $job.timeoutMin = 0.5; [IO.File]::WriteAllText("$d\q.json", ($job | ConvertTo-Json -Depth 6))
(Get-CimInstance Win32_Printer -Filter "Name='T Kuyruk'") | Invoke-CimMethod -MethodName Pause | Out-Null
powershell.exe -NoProfile -ExecutionPolicy Bypass -File src\main\yazdir.ps1 -Job "$d\q.json" -Out "$d\q2.json"; Write-Host "5) kuyruk" (Get-Content "$d\q2.json") "kalan is:" @(Get-PrintJob -PrinterName 'T Kuyruk').Count
pip install pymupdf 2>&1 | Out-Null
if (Test-Path "$d\sayfa.pdf") { python -c "import fitz,base64;p=fitz.open(r'out/sayfa.pdf');print('9) boyut',[x*25.4/72 for x in p[0].rect[2:]],len(p));b=p[0].get_pixmap(dpi=30).tobytes('png');print('PNG64',base64.b64encode(b).decode())" }
Start-Sleep 5; Get-ChildItem out | Format-Table Name, Length | Out-String | Write-Host
