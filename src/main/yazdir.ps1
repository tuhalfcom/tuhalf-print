# Tuhalf Print - sayfayi Photoshop olmadan dogrudan Windows yazicisina basar. (ASCII kalsin: PowerShell 5.1)
# Yerlesim build.jsx ile ayni: kapla + ortadan kirp, serit alt kenara, gerekirse saat yonunde 90 derece.
param([string]$Job, [string]$Out)
$ErrorActionPreference = 'Stop'
$res = @{ ok = $false; error = ''; step = 'hazirlik' }
function Save-Result { [IO.File]::WriteAllText($Out, ($res | ConvertTo-Json -Compress), (New-Object Text.UTF8Encoding $false)) }
try {
  Add-Type -AssemblyName System.Drawing
  Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class TpGdi { [DllImport("gdi32.dll")] public static extern int GetDeviceCaps(IntPtr h, int i); }
[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct TpForm { public int Flags; public string Name; public int W, H, L, T, R, B; }
public static class TpSpool {
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool OpenPrinterW(string n, out IntPtr h, IntPtr d);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool AddFormW(IntPtr h, int l, ref TpForm f);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool DeleteFormW(IntPtr h, string n);
  public static bool Add(string p, string n, int w, int l) { IntPtr h; if (!OpenPrinterW(p, out h, IntPtr.Zero)) return false; try { DeleteFormW(h, n); var f = new TpForm { Flags = 0, Name = n, W = w, H = l, L = 0, T = 0, R = w, B = l }; return AddFormW(h, 1, ref f); } finally { ClosePrinter(h); } }
  public static void Del(string p, string n) { IntPtr h; if (!OpenPrinterW(p, out h, IntPtr.Zero)) return; try { DeleteFormW(h, n); } finally { ClosePrinter(h); } }
}'
  $j = [IO.File]::ReadAllText($Job, [Text.Encoding]::UTF8) | ConvertFrom-Json
  $dpi = [double]$j.dpi
  function Px([double]$mm) { [int][Math]::Round($mm * $dpi / 25.4) }

  $doc = New-Object System.Drawing.Printing.PrintDocument
  $doc.PrinterSettings.PrinterName = $j.printer
  if (-not $doc.PrinterSettings.IsValid) { $res.step = 'yazici'; throw 'yazici-yok' }
  $doc.DocumentName = $j.title
  $doc.PrintController = New-Object System.Drawing.Printing.StandardPrintController
  $paper = New-Object System.Drawing.Printing.PaperSize('Tuhalf', [int][Math]::Round($j.widthMm / 0.254), [int][Math]::Round($j.lengthMm / 0.254))
  $paper.RawKind = 256
  $doc.DefaultPageSettings.PaperSize = $paper
  $doc.DefaultPageSettings.Landscape = $false
  $doc.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins(0, 0, 0, 0)
  $doc.OriginAtMargins = $false

  # Surucunun gercekte kabul ettigi kagit olcusu (kagit harcamadan)
  function Get-Page($g) {
    $h = $g.GetHdc()
    try {
      $dx = [double][TpGdi]::GetDeviceCaps($h, 88); $dy = [double][TpGdi]::GetDeviceCaps($h, 90)
      return @{ w = [TpGdi]::GetDeviceCaps($h, 110) / $dx * 25.4; h = [TpGdi]::GetDeviceCaps($h, 111) / $dy * 25.4
        x = [TpGdi]::GetDeviceCaps($h, 112) / $dx * 25.4; y = [TpGdi]::GetDeviceCaps($h, 113) / $dy * 25.4; dpi = $dx }
    } finally { $g.ReleaseHdc($h) }
  }
  function Measure-Page { $mg = $doc.PrinterSettings.CreateMeasurementGraphics($doc.DefaultPageSettings); try { Get-Page $mg } finally { $mg.Dispose() } }
  function Test-Page($p) { [Math]::Abs($p.w - $j.widthMm) -le 2 -and [Math]::Abs($p.h - $j.lengthMm) -le 2 }
  $pg = Measure-Page; $res.yol = 'ozel'
  # Surucu serbest olcuyu almadiysa: Windows'a gecici kagit formu tanit
  $form = $null
  if (-not (Test-Page $pg)) {
    $added = [TpSpool]::Add($j.printer, 'Tuhalf Rulo', [int]($j.widthMm * 1000), [int]($j.lengthMm * 1000)); $res.form = $added
    if ($added) {
      $form = 'Tuhalf Rulo'
      $ps2 = New-Object System.Drawing.Printing.PrinterSettings; $ps2.PrinterName = $j.printer
      foreach ($z in $ps2.PaperSizes) { if ($z.PaperName -eq $form) { $doc.DefaultPageSettings.PaperSize = $z; $pg = Measure-Page; $res.yol = 'form' } }
    }
  }
  $res.paperW = [Math]::Round($pg.w, 1); $res.paperH = [Math]::Round($pg.h, 1); $res.marginX = [Math]::Round($pg.x, 1); $res.marginY = [Math]::Round($pg.y, 1); $res.dpi = $pg.dpi
  if (-not (Test-Page $pg)) { $res.step = 'kagit'; throw 'kagit-olcusu' }
  if (-not $j.check) {

  $script:fail = $null
  $doc.add_PrintPage({
    param($s, $e)
    try {
      $g = $e.Graphics
      $o = Get-Page $g
      $g.PageUnit = [System.Drawing.GraphicsUnit]::Millimeter
      foreach ($it in $j.items) {
        # wMm/hMm: dik (dondurulmemis) olcu
        $tw = Px $it.wMm; $th = Px $it.hMm
        $src = [System.Drawing.Image]::FromFile($it.src, $true)
        $bmp = New-Object System.Drawing.Bitmap($tw, $th, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
        try {
          $c = [System.Drawing.Graphics]::FromImage($bmp)
          try {
            $c.Clear([System.Drawing.Color]::White)
            $c.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $c.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
            $sc = [Math]::Max($tw / $src.Width, $th / $src.Height)
            $cw = $tw / $sc; $ch = $th / $sc
            $sr = New-Object System.Drawing.RectangleF([single](($src.Width - $cw) / 2), [single](($src.Height - $ch) / 2), [single]$cw, [single]$ch)
            $at = New-Object System.Drawing.Imaging.ImageAttributes
            $at.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY)
            $c.DrawImage($src, (New-Object System.Drawing.Rectangle(0, 0, $tw, $th)), $sr.X, $sr.Y, $sr.Width, $sr.Height, [System.Drawing.GraphicsUnit]::Pixel, $at)
            $at.Dispose()
            if ($it.strip) {
              $st = [System.Drawing.Image]::FromFile($it.strip.file)
              try { $c.DrawImage($st, (New-Object System.Drawing.Rectangle((Px $it.strip.leftMm), ($th - (Px $it.strip.bottomMm) - $st.Height), $st.Width, $st.Height))) } finally { $st.Dispose() }
            }
          } finally { $c.Dispose() }
          $w = [double]$it.wMm; $h = [double]$it.hMm
          if ($it.rotated) { $bmp.RotateFlip([System.Drawing.RotateFlipType]::Rotate90FlipNone); $w = [double]$it.hMm; $h = [double]$it.wMm }
          $g.DrawImage($bmp, (New-Object System.Drawing.RectangleF([single]($it.xMm - $o.x), [single]($it.yMm - $o.y), [single]$w, [single]$h)))
        } finally { $bmp.Dispose(); $src.Dispose() }
        [GC]::Collect()
      }
      $e.HasMorePages = $false
    } catch { $script:fail = $_.Exception.Message; $e.Cancel = $true }
  })
  if ($j.toFile) { $doc.PrinterSettings.PrintToFile = $true; $doc.PrinterSettings.PrintFileName = $j.toFile }
  $res.step = 'baski'
  $doc.Print()
  if ($script:fail) { throw $script:fail }

  # Is kuyruktan cikana kadar bekle; yazici hata verirse isi geri cek ki sonradan kendi kendine basilmasin
  if (-not $j.toFile) {
    $res.step = 'kuyruk'
    $end = (Get-Date).AddMinutes([double]$j.timeoutMin); $badSince = $null; $seen = $false; $start = Get-Date
    while ($true) {
      Start-Sleep -Seconds 3
      $q = @(Get-PrintJob -PrinterName $j.printer | Where-Object { $_.DocumentName -eq $j.title -and "$($_.JobStatus)" -notmatch 'Printed|Complete|Deleted' })
      if ($q.Count -eq 0) { if ($seen -or ((Get-Date) - $start).TotalSeconds -gt 15) { break } else { continue } }
      $seen = $true
      $st = "$($q[0].JobStatus)"
      if ($st -match 'Error|PaperOut|Offline|UserIntervention|Blocked') { if (-not $badSince) { $badSince = Get-Date } } else { $badSince = $null }
      if ((Get-Date) -gt $end -or ($badSince -and ((Get-Date) - $badSince).TotalMinutes -gt 5)) {
        $res.queue = $st
        $q | Remove-PrintJob -ErrorAction SilentlyContinue
        throw 'yazici-yanit-vermedi'
      }
    }
  }
  }
  $res.ok = $true
} catch { $res.ok = $false; $res.error = "$($_.Exception.Message)" }
if ($form) { try { [TpSpool]::Del($j.printer, $form) } catch { } }
Save-Result
