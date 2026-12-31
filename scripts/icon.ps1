param([Parameter(Mandatory)][string]$OutputDirectory,[Parameter(Mandatory)][string]$Intermediate)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$dir=Join-Path $OutputDirectory 'assets'
[IO.Directory]::CreateDirectory($dir)|Out-Null
$mem=[IO.MemoryStream]::new()
$writer=[IO.BinaryWriter]::new($mem)
$sizes=@(16,24,32,48,64,128,256)
$writer.Write([uint16]0);$writer.Write([uint16]1);$writer.Write([uint16]$sizes.Count)
$offset=6+16*$sizes.Count
$images=[Collections.Generic.List[byte[]]]::new()
foreach($s in $sizes){
 $bmp=[Drawing.Bitmap]::new($s,$s,[Drawing.Imaging.PixelFormat]::Format32bppArgb)
 $g=[Drawing.Graphics]::FromImage($bmp)
 $g.SmoothingMode=[Drawing.Drawing2D.SmoothingMode]::AntiAlias
 $g.ScaleTransform(($s/256.0),($s/256.0))
 $round=[Drawing.Drawing2D.GraphicsPath]::new()
 $round.AddArc(4,4,120,120,180,90); $round.AddArc(132,4,120,120,270,90);$round.AddArc(132,132,120,120,0,90);$round.AddArc(4,132,120,120,90,90); $round.CloseFigure()
 $brush=[Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#52DFB3'))
 $g.FillPath($brush,$round)
 $pen=[Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#102831'),23)
 $pen.StartCap=[Drawing.Drawing2D.LineCap]::Round;$pen.EndCap=[Drawing.Drawing2D.LineCap]::Round;$pen.LineJoin=[Drawing.Drawing2D.LineJoin]::Round
 $g.DrawLines($pen,[Drawing.Point[]]@([Drawing.Point]::new(51,165),[Drawing.Point]::new(101,111),[Drawing.Point]::new(143,146),[Drawing.Point]::new(203,72)))
 $g.DrawLines($pen,[Drawing.Point[]]@([Drawing.Point]::new(159,72),[Drawing.Point]::new(203,72),[Drawing.Point]::new(203,116)))
 $buf=[IO.MemoryStream]::new()
 $bmp.Save($buf,[Drawing.Imaging.ImageFormat]::Png)
 if($s -eq 256){[IO.File]::WriteAllBytes((Join-Path $dir 'logo.png'),$buf.ToArray())}
 $bytes=$buf.ToArray();$images.Add($bytes)
 $writer.Write([byte]($s%256));$writer.Write([byte]($s%256));$writer.Write([uint16]0);$writer.Write([uint16]1);$writer.Write([uint16]32);$writer.Write([int]$bytes.Length);$writer.Write([int]$offset);$offset+=$bytes.Length
 $buf.Dispose();$pen.Dispose();$brush.Dispose();$round.Dispose();$g.Dispose();$bmp.Dispose()
}
foreach($bytes in $images){$writer.Write($bytes)}
$writer.Flush()
[IO.File]::WriteAllBytes((Join-Path $Intermediate 'meter.ico'),$mem.ToArray()); $writer.Dispose();$mem.Dispose()
