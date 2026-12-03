$ErrorActionPreference = "Stop"

$Repo = "Seal-CJH/video-digest"
$DefaultDir = Join-Path $env:USERPROFILE "Documents\vistill"
$LegacyDir = Join-Path $env:USERPROFILE "Documents\video-digest"
$ExplicitDir = if ($env:VISTILL_DIR) {
  $env:VISTILL_DIR
} elseif ($env:VIDEO_DIGEST_DIR) {
  $env:VIDEO_DIGEST_DIR
} else {
  $null
}
$PreservedLegacyDir = $false
if ($ExplicitDir) {
  $InstallDir = $ExplicitDir
} elseif (Test-Path (Join-Path $DefaultDir "manifest.json")) {
  $InstallDir = $DefaultDir
} elseif (Test-Path (Join-Path $LegacyDir "manifest.json")) {
  $InstallDir = $LegacyDir
  $PreservedLegacyDir = $true
} else {
  $InstallDir = $DefaultDir
}
$Ref = if ($env:VISTILL_REF) {
  $env:VISTILL_REF
} else {
  $env:VIDEO_DIGEST_REF
}

if ($PreservedLegacyDir) {
  Write-Host "Found existing Video Digest install at $InstallDir; updating in place to preserve your Chrome extension ID, API keys, and local notes."
}

$TempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("vistill-install-" + [Guid]::NewGuid().ToString("N"))
$ZipPath = Join-Path $TempRoot "vistill.zip"
$ExtractDir = Join-Path $TempRoot "extracted"
$VersionLabel = "main"

try {
  New-Item -ItemType Directory -Path $ExtractDir -Force | Out-Null

  if ($Ref) {
    $VersionLabel = $Ref
    Write-Host "Downloading Vistill ($Ref)..."
    Invoke-WebRequest -Uri "https://github.com/$Repo/archive/refs/heads/$Ref.zip" -OutFile $ZipPath -UseBasicParsing
  } else {
    Write-Host "Checking latest Vistill release..."
    $Downloaded = $false
    try {
      $Response = Invoke-WebRequest -Uri "https://github.com/$Repo/releases/latest" -MaximumRedirection 5 -UseBasicParsing
      $LatestUrl = if ($Response.BaseResponse.ResponseUri) {
        $Response.BaseResponse.ResponseUri.AbsoluteUri
      } else {
        $Response.BaseResponse.RequestMessage.RequestUri.AbsoluteUri
      }
      $Tag = ($LatestUrl.TrimEnd("/") -split "/")[-1]
      if ($Tag -match '^v\d+\.\d+\.\d+(\.\d+)?$') {
        $AssetUrl = "https://github.com/$Repo/releases/download/$Tag/vistill-$Tag.zip"
        Write-Host "Downloading Vistill $Tag..."
        Invoke-WebRequest -Uri $AssetUrl -OutFile $ZipPath -UseBasicParsing
        $VersionLabel = $Tag
        $Downloaded = $true
      }
    } catch {}

    if (-not $Downloaded) {
      Write-Host "Downloading Vistill (main)..."
      Invoke-WebRequest -Uri "https://github.com/$Repo/archive/refs/heads/main.zip" -OutFile $ZipPath -UseBasicParsing
      $VersionLabel = "main"
    }
  }

  Expand-Archive -Path $ZipPath -DestinationPath $ExtractDir -Force

  $SourceDir = $null
  if (Test-Path (Join-Path $ExtractDir "manifest.json")) {
    $SourceDir = $ExtractDir
  } else {
    $Children = Get-ChildItem -Path $ExtractDir -Directory
    if ($Children.Count -eq 1 -and (Test-Path (Join-Path $Children[0].FullName "manifest.json"))) {
      $SourceDir = $Children[0].FullName
    }
  }

  if (-not $SourceDir) {
    throw "Downloaded archive does not contain manifest.json."
  }
  $ManifestRaw = Get-Content -Path (Join-Path $SourceDir "manifest.json") -Raw
  if ($ManifestRaw -notmatch '"Vistill"') {
    throw "manifest.json is not a Vistill extension package."
  }

  $IsUpdate = Test-Path (Join-Path $InstallDir "manifest.json")
  $ParentDir = Split-Path -Path $InstallDir -Parent
  New-Item -ItemType Directory -Path $ParentDir -Force | Out-Null

  $StageDir = Join-Path $ParentDir (".vistill-stage-" + [Guid]::NewGuid().ToString("N"))
  $BackupDir = Join-Path $ParentDir (".vistill-backup-" + [Guid]::NewGuid().ToString("N"))
  Copy-Item -Path $SourceDir -Destination $StageDir -Recurse -Force

  if (Test-Path $InstallDir) {
    Move-Item -Path $InstallDir -Destination $BackupDir -Force
  }
  try {
    Move-Item -Path $StageDir -Destination $InstallDir -Force
    if (Test-Path $BackupDir) {
      Remove-Item -Path $BackupDir -Recurse -Force
    }
  } catch {
    if (Test-Path $BackupDir) {
      Move-Item -Path $BackupDir -Destination $InstallDir -Force
    }
    throw
  }

  try { Set-Clipboard -Value $InstallDir } catch {}
  try { Start-Process explorer.exe -ArgumentList "/select,`"$InstallDir`"" } catch {}

  $FolderName = Split-Path -Path $InstallDir -Leaf
  Write-Host ""
  if ($IsUpdate) {
    Write-Host "Updated Vistill ($VersionLabel) in:"
    Write-Host "  $InstallDir"
    if ($PreservedLegacyDir) {
      Write-Host "  (Kept your existing folder path so Chrome keeps the same extension ID, notes, and API keys.)"
    }
    Write-Host ""
    Write-Host "Next step:"
    Write-Host "  1. Open chrome://extensions in Chrome."
    Write-Host "  2. Click Reload on the Vistill card, then refresh open video tabs."
    Write-Host "     (Your saved notes and API keys stay intact.)"
  } else {
    Write-Host "Installed Vistill ($VersionLabel) to:"
    Write-Host "  $InstallDir"
    Write-Host "  (Folder path copied to clipboard.)"
    Write-Host ""
    Write-Host "Next steps in Chrome (10 seconds):"
    Write-Host "  1. Open chrome://extensions and turn on Developer mode."
    Write-Host "  2. Drag the highlighted '$FolderName' folder onto that page"
    Write-Host "     (or click 'Load unpacked' and choose the path above)."
    Write-Host "  3. Keep this folder in place. Run this same command anytime to update."
  }
} finally {
  if (Test-Path $TempRoot) {
    Remove-Item -Path $TempRoot -Recurse -Force
  }
}
