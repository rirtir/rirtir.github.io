param([string]$listFile,[string]$outFile)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
$null=[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics,ContentType=WindowsRuntime]
$asTask=([System.WindowsRuntimeSystemExtensions].GetMethods()|?{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'})[0]
function Await($op,[Type]$t){$task=$asTask.MakeGenericMethod($t).Invoke($null,@($op));$task.Wait(-1)|Out-Null;$task.Result}
$eng=[Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
$sb=New-Object System.Text.StringBuilder
foreach($p in Get-Content -Encoding UTF8 $listFile){
  $f=Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($p)) ([Windows.Storage.StorageFile])
  $s=Await ($f.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $d=Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($s)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bmp=Await ($d.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $r=Await ($eng.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
  $lines=@()
  foreach($l in $r.Lines){$xs=$l.Words|%{$_.BoundingRect};$x=($xs|%{$_.X}|Measure -Min).Minimum;$y=($xs|%{$_.Y}|Measure -Min).Minimum;$x2=($xs|%{$_.X+$_.Width}|Measure -Max).Maximum;$y2=($xs|%{$_.Y+$_.Height}|Measure -Max).Maximum
    $lines+=@{t=(($l.Words|%{$_.Text}) -join '');b=@([int]$x,[int]$y,[int]$x2,[int]$y2)}}
  [void]$sb.AppendLine((@{f="$p";lines=$lines}|ConvertTo-Json -Compress -Depth 5))
  $s.Dispose()
}
[IO.File]::WriteAllText($outFile,$sb.ToString(),[Text.Encoding]::UTF8)
