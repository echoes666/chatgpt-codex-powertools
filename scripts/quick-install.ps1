#requires -Version 5.1
[CmdletBinding()]
param(
    [string]$Version = 'latest',
    [string]$Repo = 'echoes666/chatgpt-codex-powertools',
    [string]$InstallRoot,
    [string]$CodexExecutable,
    [switch]$StageOnly,
    [switch]$NoAttach,
    [string]$LocalZip,
    [string]$LocalChecksums
)

& {
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'
    if ([Environment]::OSVersion.Platform -ne 'Win32NT') { throw 'Windows required.' }
    if ([bool]$LocalZip -ne [bool]$LocalChecksums) { throw 'Supply both -LocalZip and -LocalChecksums.' }
    $tagPattern = '\A[A-Za-z0-9][A-Za-z0-9._+-]{0,99}\z'
    $work = Join-Path ([IO.Path]::GetTempPath()) ('powertools-' + [guid]::NewGuid().ToString('N'))
    $payload = Join-Path $work 'payload'
    $zip = Join-Path $work 'package.zip'
    $sums = Join-Path $work 'SHA256SUMS.txt'
    $protocol = [Net.ServicePointManager]::SecurityProtocol
    [void](New-Item -ItemType Directory -Path $work)
    try {
        if ($LocalZip) {
            $source = Get-Item -LiteralPath $LocalZip
            $name = $source.Name
            [IO.File]::Copy($source.FullName, $zip)
            [IO.File]::Copy((Get-Item -LiteralPath $LocalChecksums).FullName, $sums)
        } else {
            if ($Repo -cnotmatch '\A[A-Za-z0-9][A-Za-z0-9-]*/[A-Za-z0-9_.-]+\z' -or $Repo.Contains('..') -or
                $Repo.EndsWith('/.') -or $Version -cnotmatch $tagPattern) { throw 'Invalid repository or version.' }
            if ($PSVersionTable.PSVersion.Major -eq 5) {
                [Net.ServicePointManager]::SecurityProtocol = $protocol -bor [Net.SecurityProtocolType]::Tls12
            }
            $request = @{ UserAgent = 'ChatGPT-Codex-PowerTools-Installer'; UseBasicParsing = $true; TimeoutSec = 120 }
            $selector = if ($Version -eq 'latest') { 'latest' } else { 'tags/' + [uri]::EscapeDataString($Version) }
            $release = Invoke-RestMethod "https://api.github.com/repos/$Repo/releases/$selector" @request
            $tag = [string]$release.tag_name
            if ($tag -cnotmatch $tagPattern -or ($Version -ne 'latest' -and $tag -cne $Version)) {
                throw 'Unexpected release tag.'
            }
            $name = "chatgpt-codex-powertools-$tag-win-x64.zip"
            foreach ($asset in $name, 'SHA256SUMS.txt') {
                if (@($release.assets | Where-Object { $_.name -ceq $asset }).Count -ne 1) {
                    throw "Missing or ambiguous release asset: $asset"
                }
                $destination = if ($asset -ceq $name) { $zip } else { $sums }
                $url = "https://github.com/$Repo/releases/download/$tag/$asset"
                Invoke-WebRequest -Uri $url -OutFile $destination @request
            }
        }

        $expected = @(
            foreach ($line in [IO.File]::ReadAllLines($sums)) {
                if ($line -cmatch '\A([0-9a-fA-F]{64}) [ *](.+)\z' -and $Matches[2] -ceq $name) {
                    $Matches[1]
                } elseif ($line -and $line -cnotmatch '\A[0-9a-fA-F]{64} [ *].+\z') {
                    throw 'Malformed SHA256SUMS.txt.'
                }
            }
        )
        if ($expected.Count -ne 1 -or (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $expected[0]) {
            throw 'Release SHA-256 verification failed.'
        }

        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $archive = [IO.Compression.ZipFile]::OpenRead($zip)
        try {
            $prefix = $payload + '\'
            foreach ($entry in $archive.Entries) {
                # Only regular files and directories with portable Windows names.
                $relative = $entry.FullName.Replace('\','/')
                foreach ($part in $relative.TrimEnd('/').Split('/')) {
                    if ($part -cnotmatch '\A[A-Za-z0-9_.-]+\z' -or $part.EndsWith('.') -or
                        $part -match '^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)') {
                        throw 'Unsafe ZIP path.'
                    }
                }
                $path = [IO.Path]::GetFullPath([IO.Path]::Combine($payload, $relative))
                if (!$path.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { throw 'Unsafe ZIP path.' }
                if ($relative.EndsWith('/')) { continue }
                [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($path))
                [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $path, $false)
            }
        } finally {
            $archive.Dispose()
        }

        $options = @{ BuildDirectory = $payload; StageOnly = $StageOnly; NoAttach = $NoAttach }
        if ($InstallRoot) { $options.InstallRoot = $InstallRoot }
        if ($CodexExecutable) { $options.CodexExecutable = $CodexExecutable }
        & (Join-Path $payload 'install.ps1') @options
    } finally {
        [Net.ServicePointManager]::SecurityProtocol = $protocol
        Remove-Item -LiteralPath $work -Force -Recurse
    }
}
