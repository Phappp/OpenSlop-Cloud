param(
  [switch]$Run,
  [switch]$PublishGitHubEnvironment,
  [string]$SourceRoot = (Get-Location).Path,
  [string]$OutputDirectory = $(if ($env:RUNNER_TEMP) { $env:RUNNER_TEMP } else { [System.IO.Path]::GetTempPath() }),
  [string]$SourceCommit = "local",
  [string]$G39BaselineCommit = "956e5de54503fc1a45d8414058d180b19f3b540d",
  [string]$G39RuntimePatchSha256 = "D6888AA581C802F79DF04A8681B9A0DFCBB70A323649096C126E7A802551908B",
  [long]$MaxPayloadBytes = 400MB
)

Set-StrictMode -Version Latest

function Resolve-OpenSlopDirectory {
  param(
    [Parameter(Mandatory)]
    [string]$Path,
    [Parameter(Mandatory)]
    [string]$Description
  )

  if (-not (Test-Path -LiteralPath $Path -PathType Container)) {
    throw "$Description does not exist or is not a directory: $Path"
  }
  return [System.IO.Path]::GetFullPath((Get-Item -LiteralPath $Path -ErrorAction Stop).FullName)
}

function Get-OpenSlopRelativePath {
  param(
    [Parameter(Mandatory)]
    [string]$Root,
    [Parameter(Mandatory)]
    [string]$FullPath
  )

  $rootFull = [System.IO.Path]::GetFullPath($Root).TrimEnd([System.IO.Path]::DirectorySeparatorChar, [System.IO.Path]::AltDirectorySeparatorChar)
  $candidateFull = [System.IO.Path]::GetFullPath($FullPath)
  $relative = [System.IO.Path]::GetRelativePath($rootFull, $candidateFull)
  if ([string]::IsNullOrWhiteSpace($relative) -or $relative -eq "." -or [System.IO.Path]::IsPathRooted($relative)) {
    throw "Invalid relative path for '$FullPath'."
  }

  $normalized = $relative.Replace([System.IO.Path]::DirectorySeparatorChar.ToString(), "/").Replace([System.IO.Path]::AltDirectorySeparatorChar.ToString(), "/")
  if ([string]::IsNullOrWhiteSpace($normalized) -or $normalized -eq "." -or $normalized -eq ".." -or $normalized.StartsWith("../", [System.StringComparison]::Ordinal)) {
    throw "Path escapes artifact root: $FullPath"
  }
  return $normalized
}

function Test-OpenSlopPathWithin {
  param(
    [Parameter(Mandatory)]
    [string]$Root,
    [Parameter(Mandatory)]
    [string]$Candidate
  )

  $rootFull = [System.IO.Path]::GetFullPath($Root).TrimEnd([System.IO.Path]::DirectorySeparatorChar, [System.IO.Path]::AltDirectorySeparatorChar)
  $candidateFull = [System.IO.Path]::GetFullPath($Candidate)
  return $candidateFull.Equals($rootFull, [System.StringComparison]::OrdinalIgnoreCase) -or $candidateFull.StartsWith("$rootFull$([System.IO.Path]::DirectorySeparatorChar)", [System.StringComparison]::OrdinalIgnoreCase)
}

function Initialize-OpenSlopPhysicalPathApi {
  if ($null -eq ("OpenSlopPackagingNative" -as [type])) {
    Add-Type -TypeDefinition @"
using System;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

public static class OpenSlopPackagingNative
{
    private const uint FileReadAttributes = 0x00000080;
    private const uint FileShareRead = 0x00000001;
    private const uint FileShareWrite = 0x00000002;
    private const uint FileShareDelete = 0x00000004;
    private const uint OpenExisting = 3;
    private const uint FileFlagBackupSemantics = 0x02000000;

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern SafeFileHandle CreateFileW(
        string fileName,
        uint desiredAccess,
        uint shareMode,
        IntPtr securityAttributes,
        uint creationDisposition,
        uint flagsAndAttributes,
        IntPtr templateFile);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern uint GetFinalPathNameByHandleW(
        SafeFileHandle file,
        StringBuilder filePath,
        int filePathLength,
        uint flags);

    private static string NormalizeFinalPath(string result)
    {
        if (result.StartsWith(@"\\?\UNC\", StringComparison.OrdinalIgnoreCase))
        {
            return @"\\" + result.Substring(8);
        }
        if (result.StartsWith(@"\\?\", StringComparison.OrdinalIgnoreCase))
        {
            return result.Substring(4);
        }
        return result;
    }

    public static string GetFinalPathForHandle(SafeFileHandle handle)
    {
        if (handle == null || handle.IsInvalid)
        {
            throw new IOException("The filesystem handle is invalid.");
        }
        int capacity = 512;
        while (capacity <= 1024 * 1024)
        {
            StringBuilder buffer = new StringBuilder(capacity);
            uint length = GetFinalPathNameByHandleW(handle, buffer, buffer.Capacity, 0);
            if (length == 0)
            {
                throw new Win32Exception(Marshal.GetLastWin32Error(), "GetFinalPathNameByHandleW failed.");
            }
            if (length < buffer.Capacity)
            {
                return NormalizeFinalPath(buffer.ToString());
            }
            capacity *= 2;
        }
        throw new IOException("The physical path exceeds the supported Windows path length.");
    }

    public static string GetFinalPath(string path)
    {
        using (SafeFileHandle handle = CreateFileW(
            path,
            FileReadAttributes,
            FileShareRead | FileShareWrite | FileShareDelete,
            IntPtr.Zero,
            OpenExisting,
            FileFlagBackupSemantics,
            IntPtr.Zero))
        {
            if (handle.IsInvalid)
            {
                throw new Win32Exception(Marshal.GetLastWin32Error(), "CreateFileW failed while resolving the physical path.");
            }
            return GetFinalPathForHandle(handle);
        }
    }
}
"@
  }
}

function Get-OpenSlopPhysicalPath {
  param(
    [Parameter(Mandatory)]
    [string]$Path
  )

  $item = Get-Item -LiteralPath $Path -Force -ErrorAction Stop
  Initialize-OpenSlopPhysicalPathApi
  return [OpenSlopPackagingNative]::GetFinalPath([System.IO.Path]::GetFullPath($item.FullName))
}

function Get-OpenSlopProductionDependencyRoots {
  param(
    [Parameter(Mandatory)]
    [string]$SourceRoot
  )

  $lockPath = Join-Path $SourceRoot "package-lock.json"
  if (-not (Test-Path -LiteralPath $lockPath -PathType Leaf)) {
    throw "Cannot establish production dependency roots without package-lock.json."
  }
  $lock = Get-Content -LiteralPath $lockPath -Raw -ErrorAction Stop | ConvertFrom-Json -AsHashtable
  if (-not $lock.ContainsKey("packages") -or $null -eq $lock["packages"]) {
    return @()
  }

  $roots = [System.Collections.Generic.List[string]]::new()
  foreach ($record in $lock["packages"].GetEnumerator()) {
    $relativePath = [string]$record.Key
    if (-not $relativePath.StartsWith("node_modules/", [System.StringComparison]::Ordinal)) {
      continue
    }
    $metadata = $record.Value
    if ($metadata -is [System.Collections.IDictionary] -and $metadata.Contains("dev") -and $metadata["dev"] -eq $true) {
      continue
    }
    if ($metadata -is [System.Collections.IDictionary] -and $metadata.Contains("link") -and $metadata["link"] -eq $true) {
      continue
    }
    $fullPath = Join-Path $SourceRoot ($relativePath.Replace("/", [System.IO.Path]::DirectorySeparatorChar))
    if (Test-Path -LiteralPath $fullPath -PathType Container) {
      $roots.Add([System.IO.Path]::GetFullPath($fullPath))
    }
  }
  return @($roots.ToArray())
}

function Resolve-OpenSlopApprovedRoots {
  param(
    [Parameter(Mandatory)]
    [string[]]$ApprovedSourceRoots,
    [Parameter(Mandatory)]
    [string]$AuthorizedCheckoutRoot
  )

  $authorizedItem = Get-Item -LiteralPath $AuthorizedCheckoutRoot -Force -ErrorAction Stop
  if (-not ($authorizedItem -is [System.IO.DirectoryInfo])) {
    throw "Authorized checkout root is not a directory: $AuthorizedCheckoutRoot"
  }
  if (($authorizedItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
    throw "Authorized checkout root cannot itself be a reparse point: $AuthorizedCheckoutRoot"
  }
  $authorizedPhysicalPath = Get-OpenSlopPhysicalPath -Path $authorizedItem.FullName

  $records = [System.Collections.Generic.List[object]]::new()
  foreach ($root in $ApprovedSourceRoots) {
    if ([string]::IsNullOrWhiteSpace($root) -or -not (Test-Path -LiteralPath $root -PathType Container)) {
      throw "Approved source root does not exist or is not a directory: $root"
    }
    $item = Get-Item -LiteralPath $root -Force -ErrorAction Stop
    if (-not ($item -is [System.IO.DirectoryInfo])) {
      throw "Approved source root is not a directory: $root"
    }
    if (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
      throw "Approved source root cannot itself be a reparse point: $root"
    }
    $fullPath = [System.IO.Path]::GetFullPath($item.FullName)
    $physicalPath = Get-OpenSlopPhysicalPath -Path $fullPath
    if (-not (Test-OpenSlopPathWithin -Root $authorizedPhysicalPath -Candidate $physicalPath)) {
      throw "Approved source root resolves outside the authorized checkout: $fullPath -> $physicalPath"
    }
    if (-not ($records | Where-Object { $_.PhysicalPath.Equals($physicalPath, [System.StringComparison]::OrdinalIgnoreCase) })) {
      $records.Add([pscustomobject]@{
          LexicalPath = $fullPath
          PhysicalPath = $physicalPath
        })
    }
  }
  if ($records.Count -eq 0) {
    throw "At least one approved source root is required."
  }
  return @($records.ToArray())
}

function Test-OpenSlopExcludedPath {
  param(
    [Parameter(Mandatory)]
    [string]$RelativePath,
    [Parameter(Mandatory)]
    [AllowEmptyCollection()]
    [string[]]$ExcludedRelativePaths
  )

  foreach ($excluded in $ExcludedRelativePaths) {
    if ($RelativePath -eq $excluded -or $RelativePath.StartsWith("$excluded/", [System.StringComparison]::OrdinalIgnoreCase)) {
      return $true
    }
  }
  return $false
}

function Resolve-OpenSlopReparseTarget {
  param(
    [Parameter(Mandatory)]
    [System.IO.FileSystemInfo]$Entry,
    [Parameter(Mandatory)]
    [object[]]$ApprovedRoots
  )

  $targetItem = $null
  try {
    $resolveMethod = $Entry.GetType().GetMethod("ResolveLinkTarget", [Type[]]@([bool]))
    if ($null -ne $resolveMethod) {
      $targetItem = $Entry.ResolveLinkTarget($false)
    }
  } catch {
    throw "Unable to resolve reparse point '$($Entry.FullName)': $($_.Exception.Message)"
  }

  if ($null -eq $targetItem) {
    $targetProperty = $Entry.PSObject.Properties["Target"]
    $rawTargets = @()
    if ($null -ne $targetProperty -and $null -ne $targetProperty.Value) {
      $rawTargets = @($targetProperty.Value)
    }
    if ($rawTargets.Count -ne 1 -or [string]::IsNullOrWhiteSpace([string]$rawTargets[0])) {
      throw "Reparse point '$($Entry.FullName)' has no single resolvable target."
    }
    $rawTarget = [string]$rawTargets[0]
    $targetPath = $rawTarget
    if (-not [System.IO.Path]::IsPathRooted($targetPath)) {
      $targetPath = Join-Path $Entry.DirectoryName $targetPath
    }
    try {
      $targetItem = Get-Item -LiteralPath $targetPath -Force -ErrorAction Stop
    } catch {
      throw "Reparse point '$($Entry.FullName)' has a missing or inaccessible target: $targetPath"
    }
  }

  if ($null -eq $targetItem) {
    throw "Reparse point '$($Entry.FullName)' is dangling."
  }

  try {
    $physicalPath = Get-OpenSlopPhysicalPath -Path $targetItem.FullName
  } catch {
    throw "Unable to resolve the final physical target for '$($Entry.FullName)': $($_.Exception.Message)"
  }

  $allowed = $false
  foreach ($root in $ApprovedRoots) {
    if (Test-OpenSlopPathWithin -Root $root.PhysicalPath -Candidate $physicalPath) {
      $allowed = $true
      break
    }
  }
  if (-not $allowed) {
    throw "Reparse target is outside the approved physical source roots: $($Entry.FullName) -> $physicalPath"
  }

  $linkType = "unknown"
  $linkTypeProperty = $Entry.PSObject.Properties["LinkType"]
  if ($null -ne $linkTypeProperty -and -not [string]::IsNullOrWhiteSpace([string]$linkTypeProperty.Value)) {
    $linkType = [string]$linkTypeProperty.Value
  }
  return [pscustomobject]@{
    Item          = $targetItem
    LinkType      = $linkType
    TargetPath    = [string]$targetItem.FullName
    TargetExists  = $true
    PhysicalPath  = $physicalPath
    IsReparse     = (($targetItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0)
  }
}

function Copy-OpenSlopTree {
  param(
    [Parameter(Mandatory)]
    [string]$SourceDirectory,
    [Parameter(Mandatory)]
    [string]$DestinationDirectory,
    [Parameter(Mandatory)]
    [string[]]$ApprovedSourceRoots,
    [string]$AuthorizedSourceRoot = $SourceDirectory,
    [string[]]$ExcludedRelativePaths
  )

  $sourceRoot = Resolve-OpenSlopDirectory -Path $SourceDirectory -Description "Source directory"
  $approvedRoots = Resolve-OpenSlopApprovedRoots -ApprovedSourceRoots $ApprovedSourceRoots -AuthorizedCheckoutRoot $AuthorizedSourceRoot
  foreach ($approvedRoot in $approvedRoots) {
    Write-Host "Approved physical source root: $($approvedRoot.PhysicalPath)"
  }
  $sourcePhysicalPath = Get-OpenSlopPhysicalPath -Path $sourceRoot
  if (-not ($approvedRoots | Where-Object { Test-OpenSlopPathWithin -Root $_.PhysicalPath -Candidate $sourcePhysicalPath })) {
    throw "Source directory is outside the approved physical source roots: $sourceRoot"
  }
  if ($null -eq $ExcludedRelativePaths) {
    $ExcludedRelativePaths = @()
  }
  $destinationRoot = [System.IO.Path]::GetFullPath($DestinationDirectory)
  New-Item -ItemType Directory -Path $destinationRoot -Force | Out-Null

  $destinationKinds = [System.Collections.Generic.Dictionary[string, string]]::new([System.StringComparer]::OrdinalIgnoreCase)
  $activeReparsePaths = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
  $materializationStats = [pscustomobject]@{
    Files = [int64]0
    Bytes = [int64]0
  }
  $copyEntry = $null
  $copyDirectory = $null
  $ensureDirectory = {
    param(
      [Parameter(Mandatory)]
      [string]$Path
    )

    $fullPath = [System.IO.Path]::GetFullPath($Path)
    if ($fullPath.Equals($destinationRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
      return
    }
    $relativePath = Get-OpenSlopRelativePath -Root $destinationRoot -FullPath $fullPath
    if ($destinationKinds.ContainsKey($relativePath)) {
      if ($destinationKinds[$relativePath] -ne "directory") {
        throw "Duplicate destination collision: $relativePath"
      }
      return
    }
    if (Test-Path -LiteralPath $fullPath) {
      $existing = Get-Item -LiteralPath $fullPath -Force -ErrorAction Stop
      throw "Destination collision at '$relativePath'; existing staging entry is not owned by this copy operation."
    }
    New-Item -ItemType Directory -Path $fullPath -ErrorAction Stop | Out-Null
    $destinationKinds.Add($relativePath, "directory")
  }

  $copyFile = {
    param(
      [Parameter(Mandatory)]
      [System.IO.FileSystemInfo]$SourceFile,
      [Parameter(Mandatory)]
      [string]$DestinationPath,
      [string]$MaterializationKey = ""
    )

    if (($SourceFile -is [System.IO.DirectoryInfo]) -or ($SourceFile.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
      throw "Copy source is not a regular file: $($SourceFile.FullName)"
    }
    $destinationFull = [System.IO.Path]::GetFullPath($DestinationPath)
    $relativePath = Get-OpenSlopRelativePath -Root $destinationRoot -FullPath $destinationFull
    if ($destinationKinds.ContainsKey($relativePath) -or (Test-Path -LiteralPath $destinationFull)) {
      throw "Duplicate destination collision: $relativePath"
    }
    Initialize-OpenSlopPhysicalPathApi
    $sourceOptions = [System.IO.FileStreamOptions]::new()
    $sourceOptions.Mode = [System.IO.FileMode]::Open
    $sourceOptions.Access = [System.IO.FileAccess]::Read
    $sourceOptions.Share = [System.IO.FileShare]([int][System.IO.FileShare]::ReadWrite -bor [int][System.IO.FileShare]::Delete)
    $sourceOptions.BufferSize = 65536
    $sourceOptions.Options = [System.IO.FileOptions]::SequentialScan
    $sourceStream = $null
    try {
      $sourceStream = [System.IO.File]::Open($SourceFile.FullName, $sourceOptions)
      try {
        $physicalSourcePath = [OpenSlopPackagingNative]::GetFinalPathForHandle($sourceStream.SafeFileHandle)
      } catch {
        throw "Unable to revalidate source file '$($SourceFile.FullName)': $($_.Exception.Message)"
      }
      if (-not ($approvedRoots | Where-Object { Test-OpenSlopPathWithin -Root $_.PhysicalPath -Candidate $physicalSourcePath })) {
        throw "Source file is outside the approved physical source roots: $($SourceFile.FullName) -> $physicalSourcePath"
      }
      & $ensureDirectory (Split-Path -Parent $destinationFull)
      $destinationOptions = [System.IO.FileStreamOptions]::new()
      $destinationOptions.Mode = [System.IO.FileMode]::CreateNew
      $destinationOptions.Access = [System.IO.FileAccess]::Write
      $destinationOptions.Share = [System.IO.FileShare]::None
      $destinationOptions.BufferSize = 65536
      $destinationOptions.Options = [System.IO.FileOptions]::SequentialScan
      $destinationStream = [System.IO.File]::Open($destinationFull, $destinationOptions)
      try {
        $sourceStream.CopyTo($destinationStream)
      } finally {
        $destinationStream.Dispose()
      }
    } finally {
      if ($null -ne $sourceStream) {
        $sourceStream.Dispose()
      }
    }
    $copied = Get-Item -LiteralPath $destinationFull -Force -ErrorAction Stop
    if (($copied.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
      throw "Copy produced an unexpected reparse point: $destinationFull"
    }
    if (-not [string]::IsNullOrWhiteSpace($MaterializationKey)) {
      $materializationStats.Files = [int64]$materializationStats.Files + 1
      $materializationStats.Bytes = [int64]$materializationStats.Bytes + [int64]$copied.Length
    }
    $destinationKinds.Add($relativePath, "file")
  }

  $copyDirectory = {
    param(
      [Parameter(Mandatory)]
      [string]$SourcePath,
      [Parameter(Mandatory)]
      [string]$DestinationPath,
      [string]$MaterializationKey = ""
    )

    $entries = @(Get-ChildItem -LiteralPath $SourcePath -Force -ErrorAction Stop)
    foreach ($entry in $entries) {
      if ($null -eq $entry) {
        throw "Encountered a null entry while copying '$SourcePath'."
      }
      $entryName = [string]$entry.Name
      if ([string]::IsNullOrWhiteSpace($entryName)) {
        throw "Encountered an entry without a name while copying '$SourcePath'."
      }
      & $copyEntry $entry (Join-Path $DestinationPath $entryName) $MaterializationKey
    }
  }

  $copyEntry = {
    param(
      [Parameter(Mandatory)]
      [System.IO.FileSystemInfo]$Entry,
      [Parameter(Mandatory)]
      [string]$DestinationPath,
      [string]$MaterializationKey = ""
    )

    if ($null -eq $Entry) {
      throw "Encountered a null entry while copying."
    }
    $fullPath = [string]$Entry.FullName
    if ([string]::IsNullOrWhiteSpace($fullPath)) {
      throw "Encountered an entry without a full path while copying."
    }
    $destinationFull = [System.IO.Path]::GetFullPath($DestinationPath)
    $relativePath = Get-OpenSlopRelativePath -Root $destinationRoot -FullPath $destinationFull
    if (Test-OpenSlopExcludedPath -RelativePath $relativePath -ExcludedRelativePaths $ExcludedRelativePaths) {
      if ($Entry -is [System.IO.DirectoryInfo]) {
        Write-Host "Excluded directory: $relativePath"
      }
      return
    }

    $isReparse = ($Entry.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0
    if ($isReparse) {
      $sourcePath = [System.IO.Path]::GetFullPath($fullPath)
      if (-not $activeReparsePaths.Add($sourcePath)) {
        throw "Cyclic reparse point detected at '$sourcePath'."
      }
      try {
        $target = Resolve-OpenSlopReparseTarget -Entry $Entry -ApprovedRoots $approvedRoots
        $relativeSourcePath = Get-OpenSlopRelativePath -Root $sourceRoot -FullPath $sourcePath
        $activeMaterializationKey = if ([string]::IsNullOrWhiteSpace($MaterializationKey)) { $sourcePath } else { $MaterializationKey }
        $beforeFiles = $materializationStats.Files
        $beforeBytes = $materializationStats.Bytes
        Write-Host "Reparse source relative: $relativeSourcePath"
        Write-Host "Reparse type: $($target.LinkType)"
        Write-Host "Reparse target exists: $($target.TargetExists)"
        Write-Host "Reparse target lexical: $($target.TargetPath)"
        Write-Host "Reparse target physical: $($target.PhysicalPath)"
        Write-Host "Reparse target approved: true"
        if ($target.IsReparse) {
          & $copyEntry ([System.IO.FileSystemInfo]$target.Item) $destinationFull $activeMaterializationKey
        } elseif ($target.Item -is [System.IO.DirectoryInfo]) {
          & $ensureDirectory $destinationFull
          & $copyDirectory $target.PhysicalPath $destinationFull $activeMaterializationKey
        } else {
          & $copyFile ([System.IO.FileInfo]$target.Item) $destinationFull $activeMaterializationKey
        }
        Write-Host "Reparse materialized files: $($materializationStats.Files - $beforeFiles)"
        Write-Host "Reparse materialized bytes: $($materializationStats.Bytes - $beforeBytes)"
      } finally {
        [void]$activeReparsePaths.Remove($sourcePath)
      }
      return
    }

    if ($Entry -is [System.IO.DirectoryInfo]) {
      $physicalDirectoryPath = Get-OpenSlopPhysicalPath -Path $fullPath
      if (-not ($approvedRoots | Where-Object { Test-OpenSlopPathWithin -Root $_.PhysicalPath -Candidate $physicalDirectoryPath })) {
        throw "Source directory is outside the approved physical source roots: $fullPath -> $physicalDirectoryPath"
      }
      & $ensureDirectory $destinationFull
      & $copyDirectory $physicalDirectoryPath $destinationFull $MaterializationKey
    } elseif ($Entry -is [System.IO.FileInfo]) {
      & $copyFile ([System.IO.FileSystemInfo]$Entry) $destinationFull $MaterializationKey
    } else {
      throw "Inventory entry is not a regular file: $fullPath"
    }
  }

  & $copyDirectory $sourceRoot $destinationRoot
}

function Copy-OpenSlopRequiredFile {
  param(
    [Parameter(Mandatory)]
    [string]$SourceRoot,
    [Parameter(Mandatory)]
    [string]$RelativePath,
    [Parameter(Mandatory)]
    [string]$ArtifactRoot
  )

  $sourcePath = Join-Path $SourceRoot ($RelativePath.Replace("/", [System.IO.Path]::DirectorySeparatorChar))
  if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf)) {
    throw "Missing required artifact file: $RelativePath"
  }
  $sourceItem = Get-Item -LiteralPath $sourcePath -ErrorAction Stop
  if (($sourceItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
    throw "Reparse points are not allowed in a production artifact: $RelativePath"
  }
  $destinationPath = Join-Path $ArtifactRoot ($RelativePath.Replace("/", [System.IO.Path]::DirectorySeparatorChar))
  New-Item -ItemType Directory -Path (Split-Path -Parent $destinationPath) -Force | Out-Null
  Copy-Item -LiteralPath $sourceItem.FullName -Destination $destinationPath -Force -ErrorAction Stop
}

function Assert-OpenSlopArtifactRoot {
  param(
    [Parameter(Mandatory)]
    [string]$ArtifactRoot
  )

  $root = Resolve-OpenSlopDirectory -Path $ArtifactRoot -Description "Artifact root"
  foreach ($requiredPath in @(".next/BUILD_ID", ".next/server", ".next/static")) {
    $fullPath = Join-Path $root ($requiredPath.Replace("/", [System.IO.Path]::DirectorySeparatorChar))
    if (-not (Test-Path -LiteralPath $fullPath)) {
      throw "Missing production output in artifact root: $requiredPath"
    }
  }
  $buildId = (Get-Content -LiteralPath (Join-Path $root ".next\BUILD_ID") -Raw -ErrorAction Stop).Trim()
  if ([string]::IsNullOrWhiteSpace($buildId)) {
    throw "Production .next/BUILD_ID is empty."
  }
  return $buildId
}

function ConvertTo-OpenSlopInventoryRecord {
  param(
    [Parameter(Mandatory)]
    [string]$ArtifactRoot,
    [AllowNull()]
    [object]$Candidate
  )

  if ($null -eq $Candidate) {
    throw "Null inventory entry is not allowed."
  }
  if (-not ($Candidate -is [System.IO.FileInfo])) {
    throw "Inventory entry is not a regular FileInfo object."
  }
  $fullPath = [string]$Candidate.FullName
  if ([string]::IsNullOrWhiteSpace($fullPath) -or -not (Test-Path -LiteralPath $fullPath -PathType Leaf)) {
    throw "Inventory entry is not an existing file: $fullPath"
  }
  if (($Candidate.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
    throw "Reparse points are not allowed in the inventory: $fullPath"
  }

  $relativePath = Get-OpenSlopRelativePath -Root $ArtifactRoot -FullPath $fullPath
  $hash = (Get-FileHash -LiteralPath $fullPath -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()
  return [pscustomobject]@{
    FullPath     = $fullPath
    RelativePath = $relativePath
    Bytes        = [int64]$Candidate.Length
    Sha256       = $hash
  }
}

function Get-OpenSlopInventory {
  param(
    [Parameter(Mandatory)]
    [string]$ArtifactRoot
  )

  $root = Resolve-OpenSlopDirectory -Path $ArtifactRoot -Description "Artifact root"
  $pending = [System.Collections.Generic.Queue[string]]::new()
  $pending.Enqueue($root)
  $records = [System.Collections.Generic.List[object]]::new()
  $relativePaths = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)

  while ($pending.Count -gt 0) {
    $current = $pending.Dequeue()
    $entries = @(Get-ChildItem -LiteralPath $current -Force -ErrorAction Stop)
    foreach ($entry in $entries) {
      if ($null -eq $entry) {
        throw "Null inventory entry encountered in '$current'."
      }
      $fullPath = [string]$entry.FullName
      if ([string]::IsNullOrWhiteSpace($fullPath)) {
        throw "Inventory entry has no full path in '$current'."
      }
      if (($entry.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
        throw "Reparse points are not allowed in the inventory: $fullPath"
      }

      if ($entry.PSIsContainer) {
        $pending.Enqueue($fullPath)
        continue
      }

      $record = ConvertTo-OpenSlopInventoryRecord -ArtifactRoot $root -Candidate $entry
      if (-not $relativePaths.Add($record.RelativePath)) {
        throw "Duplicate inventory path: $($record.RelativePath)"
      }
      $records.Add($record)
    }
  }

  $records.Sort([System.Comparison[object]]{
      param($left, $right)
      return [System.StringComparer]::Ordinal.Compare([string]$left.RelativePath, [string]$right.RelativePath)
    })
  return @($records.ToArray())
}

function Get-OpenSlopStreamSha256 {
  param(
    [Parameter(Mandatory)]
    [System.IO.Stream]$Stream
  )

  if ($null -eq $Stream -or -not $Stream.CanRead) {
    throw "ZIP entry stream is not readable."
  }
  $sha256 = [System.Security.Cryptography.SHA256]::Create()
  try {
    return [Convert]::ToHexString($sha256.ComputeHash($Stream)).ToLowerInvariant()
  } finally {
    $sha256.Dispose()
  }
}

function Normalize-OpenSlopZipPath {
  param(
    [Parameter(Mandatory)]
    [string]$Path
  )

  if ([string]::IsNullOrWhiteSpace($Path)) {
    throw "ZIP entry has an empty path."
  }
  $normalized = $Path.Replace("\", "/")
  if ($normalized.StartsWith("/", [System.StringComparison]::Ordinal) -or [System.IO.Path]::IsPathRooted($normalized)) {
    throw "ZIP entry path is rooted: $Path"
  }
  foreach ($component in $normalized.Split("/")) {
    if ([string]::IsNullOrWhiteSpace($component) -or $component -eq "." -or $component -eq "..") {
      throw "ZIP entry path is invalid: $Path"
    }
  }
  return $normalized
}

function Get-OpenSlopZipFileEntries {
  param(
    [Parameter(Mandatory)]
    [System.IO.Compression.ZipArchive]$Zip
  )

  $entries = [System.Collections.Generic.List[object]]::new()
  $paths = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
  foreach ($entry in @($Zip.Entries)) {
    if ($null -eq $entry) {
      throw "ZIP enumeration returned a null entry."
    }
    $fullName = [string]$entry.FullName
    if ([string]::IsNullOrWhiteSpace($fullName)) {
      throw "ZIP enumeration returned an entry without a name."
    }
    if ($fullName.EndsWith("/", [System.StringComparison]::Ordinal)) {
      continue
    }
    $path = Normalize-OpenSlopZipPath -Path $fullName
    if (-not $paths.Add($path)) {
      throw "ZIP contains duplicate file entries: $path"
    }
    $entries.Add([pscustomobject]@{
        Path  = $path
        Bytes = [int64]$entry.Length
        Entry = $entry
      })
  }
  $entries.Sort([System.Comparison[object]]{
      param($left, $right)
      return [System.StringComparer]::Ordinal.Compare([string]$left.Path, [string]$right.Path)
    })
  return @($entries.ToArray())
}

function Write-OpenSlopGitHubEnvironment {
  param(
    [Parameter(Mandatory)]
    [hashtable]$Values
  )

  if ([string]::IsNullOrWhiteSpace($env:GITHUB_ENV)) {
    return
  }
  $lines = [System.Collections.Generic.List[string]]::new()
  foreach ($key in $Values.Keys) {
    $lines.Add("$key=$($Values[$key])")
  }
  Add-Content -LiteralPath $env:GITHUB_ENV -Value $lines.ToArray() -Encoding utf8 -ErrorAction Stop
}

function Get-OpenSlopDurationSeconds {
  param(
    [AllowEmptyString()]
    [string]$StartTimestamp,
    [Parameter(Mandatory)]
    [DateTimeOffset]$Now
  )

  if ([string]::IsNullOrWhiteSpace($StartTimestamp)) {
    return "unavailable"
  }
  $start = [DateTimeOffset]::MinValue
  $parsed = [DateTimeOffset]::TryParse(
    $StartTimestamp,
    [Globalization.CultureInfo]::InvariantCulture,
    [Globalization.DateTimeStyles]::AssumeUniversal,
    [ref]$start
  )
  if (-not $parsed) {
    return "unavailable"
  }
  $seconds = [math]::Round(($Now.ToUniversalTime() - $start.ToUniversalTime()).TotalSeconds)
  if ($seconds -lt 0) {
    return 0
  }
  return [int64]$seconds
}

function Invoke-OpenSlopArtifactPackaging {
  param(
    [Parameter(Mandatory)]
    [string]$SourceRoot,
    [Parameter(Mandatory)]
    [string]$OutputDirectory,
    [Parameter(Mandatory)]
    [string]$SourceCommit,
    [string]$G39BaselineCommit = "956e5de54503fc1a45d8414058d180b19f3b540d",
    [string]$G39RuntimePatchSha256 = "D6888AA581C802F79DF04A8681B9A0DFCBB70A323649096C126E7A802551908B",
    [long]$MaxPayloadBytes = 400MB,
    [switch]$PublishGitHubEnvironment
  )

  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $source = Resolve-OpenSlopDirectory -Path $SourceRoot -Description "Source root"
  if (-not (Test-Path -LiteralPath $OutputDirectory -PathType Container)) {
    New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
  }
  $output = Resolve-OpenSlopDirectory -Path $OutputDirectory -Description "Output directory"
  $artifactRoot = Join-Path $output "openslop-production-artifact"
  $zipPath = Join-Path $output "openslop-windows-production.zip"
  $manifestPath = Join-Path $output "openslop-windows-production-manifest.json"
  Remove-Item -LiteralPath $artifactRoot -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $zipPath, $manifestPath -Force -ErrorAction SilentlyContinue
  New-Item -ItemType Directory -Path $artifactRoot -Force | Out-Null
  $artifactRoot = Resolve-OpenSlopDirectory -Path $artifactRoot -Description "Artifact root"

  $dependencyRoots = @()
  if (Test-Path -LiteralPath (Join-Path $source "node_modules") -PathType Container) {
    $dependencyRoots = @(Get-OpenSlopProductionDependencyRoots -SourceRoot $source)
  }
  Write-Host "Production dependency roots derived from package-lock.json: $($dependencyRoots.Count)"
  foreach ($dependencyRoot in $dependencyRoots) {
    Write-Host "Lockfile-approved dependency root: $dependencyRoot"
  }
  $nextApprovedRoots = @((Join-Path $source ".next")) + $dependencyRoots
  Copy-OpenSlopTree `
    -SourceDirectory (Join-Path $source ".next") `
    -DestinationDirectory (Join-Path $artifactRoot ".next") `
    -ApprovedSourceRoots $nextApprovedRoots `
    -AuthorizedSourceRoot $source `
    -ExcludedRelativePaths @("cache", "dev")

  foreach ($directory in @("public", "assets", "remotion")) {
    $sourceDirectory = Join-Path $source $directory
    if (Test-Path -LiteralPath $sourceDirectory -PathType Container) {
      Copy-OpenSlopTree -SourceDirectory $sourceDirectory -DestinationDirectory (Join-Path $artifactRoot $directory) -ApprovedSourceRoots @($sourceDirectory) -AuthorizedSourceRoot $source
    }
  }

  foreach ($file in @("package.json", "package-lock.json", "next.config.ts", "lib/blob.ts", "proxy.ts", "remotion.config.ts", "scripts/local-production.mjs")) {
    Copy-OpenSlopRequiredFile -SourceRoot $source -RelativePath $file -ArtifactRoot $artifactRoot
  }

  $buildId = Assert-OpenSlopArtifactRoot -ArtifactRoot $artifactRoot
  $artifactRootFull = [System.IO.Path]::GetFullPath($artifactRoot).TrimEnd([System.IO.Path]::DirectorySeparatorChar, [System.IO.Path]::AltDirectorySeparatorChar)
  $manifestFull = [System.IO.Path]::GetFullPath($manifestPath)
  if ($manifestFull.StartsWith("$artifactRootFull$([System.IO.Path]::DirectorySeparatorChar)", [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "Manifest path must remain outside the artifact root."
  }

  [System.IO.Compression.ZipFile]::CreateFromDirectory(
    $artifactRoot,
    $zipPath,
    [System.IO.Compression.CompressionLevel]::Optimal,
    $false
  )
  if (-not (Test-Path -LiteralPath $zipPath -PathType Leaf)) {
    throw "ZIP was not created: $zipPath"
  }

  $inventory = Get-OpenSlopInventory -ArtifactRoot $artifactRoot
  if ($inventory.Count -eq 0) {
    throw "Artifact inventory is empty."
  }
  $zip = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
  try {
    $zipEntries = Get-OpenSlopZipFileEntries -Zip $zip
    $zipByPath = [System.Collections.Generic.Dictionary[string, object]]::new([System.StringComparer]::OrdinalIgnoreCase)
    foreach ($zipEntry in $zipEntries) {
      $zipByPath.Add($zipEntry.Path, $zipEntry)
    }
    $inventoryByPath = [System.Collections.Generic.Dictionary[string, object]]::new([System.StringComparer]::OrdinalIgnoreCase)
    foreach ($item in $inventory) {
      $inventoryByPath.Add($item.RelativePath, $item)
      if (-not $zipByPath.ContainsKey($item.RelativePath)) {
        throw "ZIP omitted $($item.RelativePath)."
      }
      $zipEntry = $zipByPath[$item.RelativePath]
      if ($zipEntry.Bytes -ne $item.Bytes) {
        throw "ZIP length mismatch for $($item.RelativePath)."
      }
      $stream = $zipEntry.Entry.Open()
      try {
        $zipHash = Get-OpenSlopStreamSha256 -Stream $stream
      } finally {
        $stream.Dispose()
      }
      if ($zipHash -ne $item.Sha256) {
        throw "ZIP SHA-256 mismatch for $($item.RelativePath)."
      }
    }
    foreach ($zipEntry in $zipEntries) {
      if (-not $inventoryByPath.ContainsKey($zipEntry.Path)) {
        throw "ZIP contains an unmanifested file: $($zipEntry.Path)"
      }
    }
  } finally {
    $zip.Dispose()
  }

  $zipHash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()
  $manifestFiles = [System.Collections.Generic.List[object]]::new()
  foreach ($item in $inventory) {
    $manifestFiles.Add([ordered]@{
        path   = $item.RelativePath
        bytes  = $item.Bytes
        sha256 = $item.Sha256
      })
  }
  $manifest = [ordered]@{
    schema                    = "openslop-windows-production-artifact-v1"
    sourceCommit              = $SourceCommit
    g39BaselineCommit         = $G39BaselineCommit
    g39RuntimePatchSha256     = $G39RuntimePatchSha256
    buildId                   = $buildId
    runtimeConfiguration      = @("OPENSLOP_RUNTIME_LOCAL_MODE", "OPENSLOP_RUNTIME_SUPABASE_URL", "OPENSLOP_RUNTIME_SUPABASE_ANON_KEY", "OPENSLOP_RUNTIME_SUPABASE_SECRET_KEY", "OPENSLOP_RUNTIME_LOCAL_BUCKET", "OPENSLOP_RUNTIME_BLOB_URL")
    buildTimePublicConfiguration = @()
    packageLockSha256         = (Get-FileHash -LiteralPath (Join-Path $source "package-lock.json") -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()
    artifactZipSha256         = $zipHash
    artifactZipBytes          = (Get-Item -LiteralPath $zipPath -ErrorAction Stop).Length
    artifactFiles             = @($manifestFiles.ToArray())
    excluded                  = @("node_modules", ".next/cache", ".next/dev", ".remotion", "database", "backups", "media", "credentials", ".env", ".env.local")
    generatedAtUtc            = [DateTime]::UtcNow.ToString("o")
  }
  $manifestJson = $manifest | ConvertTo-Json -Depth 12
  [System.IO.File]::WriteAllText($manifestPath, $manifestJson + [Environment]::NewLine, [System.Text.UTF8Encoding]::new($false))
  $manifestBytes = (Get-Item -LiteralPath $manifestPath -ErrorAction Stop).Length
  $payloadBytes = (Get-Item -LiteralPath $zipPath -ErrorAction Stop).Length + $manifestBytes + 1MB
  if ($payloadBytes -gt $MaxPayloadBytes) {
    throw "Artifact payload exceeds the $MaxPayloadBytes byte safety cap."
  }
  $manifestHash = (Get-FileHash -LiteralPath $manifestPath -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()

  Write-Host "Artifact ZIP bytes: $((Get-Item -LiteralPath $zipPath).Length)"
  Write-Host "Artifact ZIP SHA-256: $zipHash"
  Write-Host "Artifact manifest bytes: $manifestBytes"
  Write-Host "Artifact manifest SHA-256: $manifestHash"
  Write-Host "Artifact payload cap bytes: $payloadBytes"
  Write-Host "Artifact inventory files: $($inventory.Count)"

  if ($PublishGitHubEnvironment) {
    Write-OpenSlopGitHubEnvironment -Values @{
      OPENSLOP_BUILD_ID                    = $buildId
      OPENSLOP_ARTIFACT_ZIP_BYTES          = (Get-Item -LiteralPath $zipPath).Length
      OPENSLOP_ARTIFACT_ZIP_SHA256         = $zipHash
      OPENSLOP_ARTIFACT_MANIFEST_BYTES     = $manifestBytes
      OPENSLOP_ARTIFACT_MANIFEST_SHA256    = $manifestHash
      OPENSLOP_ARTIFACT_PAYLOAD_BYTES      = $payloadBytes
      OPENSLOP_ARTIFACT_PACKAGE_RESULT     = "PASS"
    }
  }

  return [pscustomobject]@{
    ArtifactRoot = $artifactRoot
    ZipPath      = $zipPath
    ManifestPath = $manifestPath
    BuildId      = $buildId
    ZipBytes     = [int64](Get-Item -LiteralPath $zipPath).Length
    ZipSha256    = $zipHash
    ManifestBytes = [int64]$manifestBytes
    ManifestSha256 = $manifestHash
    PayloadBytes = [int64]$payloadBytes
    FileCount    = $inventory.Count
  }
}

if ($Run) {
  Invoke-OpenSlopArtifactPackaging `
    -SourceRoot $SourceRoot `
    -OutputDirectory $OutputDirectory `
    -SourceCommit $SourceCommit `
    -G39BaselineCommit $G39BaselineCommit `
    -G39RuntimePatchSha256 $G39RuntimePatchSha256 `
    -MaxPayloadBytes $MaxPayloadBytes `
    -PublishGitHubEnvironment:$PublishGitHubEnvironment | Out-Null
}
