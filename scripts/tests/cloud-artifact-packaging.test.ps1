$ErrorActionPreference = "Stop"

$helperPath = Join-Path $PSScriptRoot "..\cloud-artifact-packaging.ps1"
if (-not (Test-Path -LiteralPath $helperPath -PathType Leaf)) {
  throw "Packaging helper is not present yet."
}

. $helperPath

function Write-FixtureFile {
  param(
    [Parameter(Mandatory)]
    [string]$Path,
    [Parameter(Mandatory)]
    [string]$Content
  )

  $parent = Split-Path -Parent $Path
  New-Item -ItemType Directory -Path $parent -Force | Out-Null
  [System.IO.File]::WriteAllText($Path, $Content, [System.Text.UTF8Encoding]::new($false))
}

function Assert-True {
  param(
    [Parameter(Mandatory)]
    [bool]$Condition,
    [Parameter(Mandatory)]
    [string]$Message
  )

  if (-not $Condition) {
    throw $Message
  }
}

function New-TestReparsePoint {
  param(
    [Parameter(Mandatory)]
    [string]$Path,
    [Parameter(Mandatory)]
    [string]$Target,
    [Parameter(Mandatory)]
    [ValidateSet("SymbolicLink", "Junction")]
    [string]$Type
  )

  $parent = Split-Path -Parent $Path
  New-Item -ItemType Directory -Path $parent -Force | Out-Null
  New-Item -ItemType $Type -Path $Path -Target $Target -ErrorAction Stop | Out-Null
}

function Test-LinkFixturePrivilegeError {
  param(
    [Parameter(Mandatory)]
    [string]$Message
  )

  return $Message -match "required privilege|access is denied|SeCreateSymbolicLinkPrivilege|requires elevation|symbolic link privilege"
}

function Assert-CopyRejectsReparseFixture {
  param(
    [Parameter(Mandatory)]
    [string]$Name,
    [Parameter(Mandatory)]
    [scriptblock]$CreateFixture
    ,
    [string[]]$ApprovedSourceRoots
  )

  $fixtureRoot = Join-Path $testRoot ("reparse-" + $Name)
  $fixtureSource = Join-Path $fixtureRoot "source"
  $fixtureDestination = Join-Path $fixtureRoot "destination"
  New-Item -ItemType Directory -Path $fixtureSource, $fixtureDestination -Force | Out-Null
  if ($null -eq $ApprovedSourceRoots -or $ApprovedSourceRoots.Count -eq 0) {
    $ApprovedSourceRoots = @($fixtureSource)
  }
  try {
    & $CreateFixture $fixtureSource
  } catch {
    if (Test-LinkFixturePrivilegeError -Message $_.Exception.Message) {
      $linkLimitations.Add("$Name fixture unavailable: $($_.Exception.Message)")
      return
    }
    throw
  }

  $rejected = $false
  try {
    Copy-OpenSlopTree `
      -SourceDirectory $fixtureSource `
      -DestinationDirectory $fixtureDestination `
      -ApprovedSourceRoots $ApprovedSourceRoots
  } catch {
    $rejected = $true
  }
  Assert-True $rejected "$Name fixture was not rejected."
}

$testRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("openslop-packaging-test-" + [guid]::NewGuid().ToString("N"))
$sourceRoot = Join-Path $testRoot "source with spaces"
$outputRoot = Join-Path $testRoot "output"

try {
  New-Item -ItemType Directory -Path $sourceRoot, $outputRoot -Force | Out-Null

  Write-FixtureFile (Join-Path $sourceRoot ".next\BUILD_ID") "fixture-build-id"
  Write-FixtureFile (Join-Path $sourceRoot ".next\server\index.js") "server"
  Write-FixtureFile (Join-Path $sourceRoot ".next\static\chunk.js") "static"
  Write-FixtureFile (Join-Path $sourceRoot ".next\cache\must-be-excluded.bin") "cache"
  Write-FixtureFile (Join-Path $sourceRoot ".next\dev\must-be-excluded.bin") "dev"
  New-Item -ItemType Directory -Path (Join-Path $sourceRoot ".next\empty directory") -Force | Out-Null

  Write-FixtureFile (Join-Path $sourceRoot "assets\nested folder\unicode-é.txt") "unicode and spaces"
  Write-FixtureFile (Join-Path $sourceRoot "assets\.hidden-file") "hidden"
  Set-ItemProperty -LiteralPath (Join-Path $sourceRoot "assets\.hidden-file") -Name Attributes -Value Hidden
  New-Item -ItemType Directory -Path (Join-Path $sourceRoot "public\empty") -Force | Out-Null
  Write-FixtureFile (Join-Path $sourceRoot "remotion\scene file.ts") "scene"

  Write-FixtureFile (Join-Path $sourceRoot "package.json") "{}"
  Write-FixtureFile (Join-Path $sourceRoot "package-lock.json") "{}"
  Write-FixtureFile (Join-Path $sourceRoot "next.config.ts") "export default {};"
  Write-FixtureFile (Join-Path $sourceRoot "lib\blob.ts") "export const BLOB_BASE_URL = 'https://fixture.invalid';"
  Write-FixtureFile (Join-Path $sourceRoot "proxy.ts") "export {};"
  Write-FixtureFile (Join-Path $sourceRoot "remotion.config.ts") "export {};"
  Write-FixtureFile (Join-Path $sourceRoot "scripts\local-production.mjs") "console.log('fixture');"

  $result = Invoke-OpenSlopArtifactPackaging `
    -SourceRoot $sourceRoot `
    -OutputDirectory $outputRoot `
    -SourceCommit "fixture-commit"

  Assert-True (Test-Path -LiteralPath $result.ZipPath -PathType Leaf) "ZIP was not created."
  Assert-True (Test-Path -LiteralPath $result.ManifestPath -PathType Leaf) "Manifest was not created."
  Assert-True ($result.BuildId -eq "fixture-build-id") "BUILD_ID was not preserved."

  $manifest = Get-Content -LiteralPath $result.ManifestPath -Raw | ConvertFrom-Json
  $manifestPaths = @($manifest.artifactFiles | ForEach-Object { $_.path })
  $sortedPaths = @($manifestPaths | Sort-Object)
  Assert-True (($manifestPaths -join "`n") -eq ($sortedPaths -join "`n")) "Manifest inventory is not deterministically ordered."
  Assert-True ($manifestPaths -contains "assets/nested folder/unicode-é.txt") "Unicode/spaced path is missing."
  Assert-True ($manifestPaths -contains "assets/.hidden-file") "Hidden file is missing."
  Assert-True ($manifestPaths -contains "lib/blob.ts") "Next.js config dependency is missing."
  Assert-True (-not ($manifestPaths | Where-Object { $_ -like ".next/cache/*" -or $_ -like ".next/dev/*" })) "Excluded Next.js output was packaged."

  $zip = [System.IO.Compression.ZipFile]::OpenRead($result.ZipPath)
  try {
    $zipFilePaths = @()
    foreach ($entry in @($zip.Entries)) {
      if (-not $entry.FullName.EndsWith("/")) {
        $zipFilePaths += $entry.FullName
      }
    }
    $zipFilePaths = @($zipFilePaths | Sort-Object)
    Assert-True (($manifestPaths -join "`n") -eq ($zipFilePaths -join "`n")) "ZIP and manifest inventories differ."

    foreach ($entry in @($zip.Entries)) {
      if ($entry.FullName.EndsWith("/")) {
        continue
      }
      $manifestEntry = @($manifest.artifactFiles | Where-Object { $_.path -eq $entry.FullName })[0]
      Assert-True ($null -ne $manifestEntry) "ZIP contains an unmanifested file: $($entry.FullName)"
      $stream = $entry.Open()
      try {
        $hash = Get-OpenSlopStreamSha256 -Stream $stream
      } finally {
        $stream.Dispose()
      }
      Assert-True ($hash -eq $manifestEntry.sha256) "ZIP SHA-256 mismatch: $($entry.FullName)"
    }
  } finally {
    $zip.Dispose()
  }

  $nullRejected = $false
  try {
    ConvertTo-OpenSlopInventoryRecord -ArtifactRoot $result.ArtifactRoot -Candidate $null
  } catch {
    $nullRejected = $true
  }
  Assert-True $nullRejected "Null inventory entries were not rejected."

  $invalidRejected = $false
  try {
    ConvertTo-OpenSlopInventoryRecord `
      -ArtifactRoot $result.ArtifactRoot `
      -Candidate ([pscustomobject]@{ FullName = (Join-Path $result.ArtifactRoot "missing.txt") })
  } catch {
    $invalidRejected = $true
  }
  Assert-True $invalidRejected "Invalid inventory entries were not rejected."

  $environmentFile = Join-Path $testRoot "github env.txt"
  Write-FixtureFile $environmentFile "ORIGINAL=keep$([Environment]::NewLine)"
  $hadGitHubEnv = $null -ne (Get-Item Env:GITHUB_ENV -ErrorAction SilentlyContinue)
  $previousGitHubEnv = $env:GITHUB_ENV
  try {
    $env:GITHUB_ENV = $environmentFile
    $beforeFixtureEnvironment = Get-Content -LiteralPath $environmentFile -Raw
    Invoke-OpenSlopArtifactPackaging `
      -SourceRoot $sourceRoot `
      -OutputDirectory (Join-Path $outputRoot "no-export") `
      -SourceCommit "fixture-no-export"
    $afterFixtureEnvironment = Get-Content -LiteralPath $environmentFile -Raw
    Assert-True ($afterFixtureEnvironment -eq $beforeFixtureEnvironment) "Fixture changed GITHUB_ENV without explicit opt-in."
    Assert-True ($afterFixtureEnvironment -notmatch "fixture-build-id") "Fixture metadata contaminated GITHUB_ENV."

    Invoke-OpenSlopArtifactPackaging `
      -SourceRoot $sourceRoot `
      -OutputDirectory (Join-Path $outputRoot "export") `
      -SourceCommit "fixture-export" `
      -PublishGitHubEnvironment
    $afterProductionEnvironment = Get-Content -LiteralPath $environmentFile -Raw
    Assert-True ($afterProductionEnvironment -match "OPENSLOP_BUILD_ID=fixture-build-id") "Explicit production metadata export did not write GITHUB_ENV."
  } finally {
    if ($hadGitHubEnv) {
      $env:GITHUB_ENV = $previousGitHubEnv
    } else {
      Remove-Item Env:GITHUB_ENV -ErrorAction SilentlyContinue
    }
  }

  $now = [DateTimeOffset]::Parse("2026-01-01T00:00:10Z")
  Assert-True ((Get-OpenSlopDurationSeconds -StartTimestamp "" -Now $now) -eq "unavailable") "Missing workflow timestamp was not handled safely."
  Assert-True ((Get-OpenSlopDurationSeconds -StartTimestamp "not-a-timestamp" -Now $now) -eq "unavailable") "Invalid workflow timestamp was not handled safely."
  Assert-True ((Get-OpenSlopDurationSeconds -StartTimestamp "2026-01-01T00:00:00Z" -Now $now) -eq 10) "Valid workflow timestamp duration was incorrect."

  $linkLimitations = [System.Collections.Generic.List[string]]::new()

  $allowlistRoot = Join-Path $testRoot "allowlist-boundary"
  $allowlistSource = Join-Path $allowlistRoot ".next"
  $allowlistDependency = Join-Path $allowlistRoot "node_modules\pino"
  $allowlistPrivate = Join-Path $allowlistRoot "private"
  $allowlistDestination = Join-Path $allowlistRoot "destination"
  New-Item -ItemType Directory -Path $allowlistSource, $allowlistDependency, $allowlistPrivate, $allowlistDestination -Force | Out-Null
  Write-FixtureFile (Join-Path $allowlistSource "BUILD_ID") "allowlist-build"
  Write-FixtureFile (Join-Path $allowlistSource "production-target.txt") "production"
  Write-FixtureFile (Join-Path $allowlistDependency "index.js") "dependency"
  Write-FixtureFile (Join-Path $allowlistPrivate "private.txt") "private"
  try {
    New-TestReparsePoint (Join-Path $allowlistSource "production-link.txt") (Join-Path $allowlistSource "production-target.txt") "SymbolicLink"
    New-TestReparsePoint (Join-Path $allowlistSource "dependency-link.txt") (Join-Path $allowlistDependency "index.js") "SymbolicLink"
    Copy-OpenSlopTree `
      -SourceDirectory $allowlistSource `
      -DestinationDirectory $allowlistDestination `
      -ApprovedSourceRoots @($allowlistSource, $allowlistDependency) `
      -AuthorizedSourceRoot $allowlistRoot
    Assert-True (Test-Path -LiteralPath (Join-Path $allowlistDestination "production-link.txt") -PathType Leaf) "Approved production target was not materialized."
    Assert-True (Test-Path -LiteralPath (Join-Path $allowlistDestination "dependency-link.txt") -PathType Leaf) "Approved dependency target was not materialized."

    New-TestReparsePoint (Join-Path $allowlistSource "private-link.txt") (Join-Path $allowlistPrivate "private.txt") "SymbolicLink"
    $allowlistRejected = $false
    $allowlistRejectDestination = Join-Path $allowlistRoot "reject-destination"
    try {
      Copy-OpenSlopTree `
        -SourceDirectory $allowlistSource `
        -DestinationDirectory $allowlistRejectDestination `
        -ApprovedSourceRoots @($allowlistSource, $allowlistDependency) `
        -AuthorizedSourceRoot $allowlistRoot
    } catch {
      $allowlistRejected = $true
    }
    Assert-True $allowlistRejected "Repository-internal non-allowlisted target was not rejected."
    Assert-True (-not (Test-Path -LiteralPath (Join-Path $allowlistRejectDestination "private-link.txt") -PathType Leaf)) "Non-allowlisted private target was copied into staging."
  } catch {
    if (Test-LinkFixturePrivilegeError -Message $_.Exception.Message) {
      $linkLimitations.Add("Allowlist fixture unavailable: $($_.Exception.Message)")
    } else {
      throw
    }
  }

  $approvedRootBoundaryRoot = Join-Path $testRoot "approved-root-boundary"
  $approvedRootSource = Join-Path $approvedRootBoundaryRoot "source"
  $approvedRootExternal = Join-Path $approvedRootBoundaryRoot "external-node-modules"
  $approvedRootNodeModules = Join-Path $approvedRootBoundaryRoot "node_modules"
  $approvedRootPackage = Join-Path $approvedRootNodeModules "pino"
  $approvedRootDestination = Join-Path $approvedRootBoundaryRoot "destination"
  New-Item -ItemType Directory -Path $approvedRootSource, $approvedRootExternal, $approvedRootDestination -Force | Out-Null
  Write-FixtureFile (Join-Path $approvedRootSource "file.txt") "source"
  New-Item -ItemType Directory -Path (Join-Path $approvedRootExternal "pino") -Force | Out-Null
  Write-FixtureFile (Join-Path $approvedRootExternal "pino\index.js") "external dependency"
  try {
    New-TestReparsePoint $approvedRootNodeModules $approvedRootExternal "Junction"
    $approvedRootRejected = $false
    try {
      Copy-OpenSlopTree `
        -SourceDirectory $approvedRootSource `
        -DestinationDirectory $approvedRootDestination `
        -ApprovedSourceRoots @($approvedRootSource, $approvedRootPackage)
    } catch {
      $approvedRootRejected = $true
    }
    Assert-True $approvedRootRejected "A package root reached through an external parent junction was approved."
  } catch {
    if (Test-LinkFixturePrivilegeError -Message $_.Exception.Message) {
      $linkLimitations.Add("Approved-root parent junction fixture unavailable: $($_.Exception.Message)")
    } else {
      throw
    }
  }

  $physicalRoot = Join-Path $testRoot "physical-boundary"
  $physicalSource = Join-Path $physicalRoot "source"
  $physicalExternal = Join-Path $physicalRoot "external"
  $physicalDestination = Join-Path $physicalRoot "destination"
  New-Item -ItemType Directory -Path $physicalSource, $physicalExternal, $physicalDestination -Force | Out-Null
  Write-FixtureFile (Join-Path $physicalExternal "payload.txt") "external-through-parent"
  try {
    New-TestReparsePoint (Join-Path $physicalSource "lexical-parent") $physicalExternal "Junction"
    New-TestReparsePoint (Join-Path $physicalSource "via-parent.txt") (Join-Path $physicalSource "lexical-parent\payload.txt") "SymbolicLink"
    $physicalTarget = Get-OpenSlopPhysicalPath -Path (Join-Path $physicalSource "lexical-parent\payload.txt")
    $physicalSourceRoot = Get-OpenSlopPhysicalPath -Path $physicalSource
    Assert-True (-not (Test-OpenSlopPathWithin -Root $physicalSourceRoot -Candidate $physicalTarget)) "Intermediate parent junction was treated as physically contained."
    $physicalRejected = $false
    try {
      Copy-OpenSlopTree `
        -SourceDirectory $physicalSource `
        -DestinationDirectory $physicalDestination `
        -ApprovedSourceRoots @($physicalSource)
    } catch {
      $physicalRejected = $true
    }
    Assert-True $physicalRejected "Intermediate parent junction escaping the allowlist was not rejected."
    Assert-True (-not (Test-Path -LiteralPath (Join-Path $physicalDestination "via-parent.txt") -PathType Leaf)) "External target through an intermediate junction was copied."
  } catch {
    if (Test-LinkFixturePrivilegeError -Message $_.Exception.Message) {
      $linkLimitations.Add("Intermediate junction fixture unavailable: $($_.Exception.Message)")
    } else {
      throw
    }
  }

  $internalFileRoot = Join-Path $testRoot "reparse-internal-file"
  $internalFileSource = Join-Path $internalFileRoot "source"
  $internalFileDestination = Join-Path $internalFileRoot "destination"
  New-Item -ItemType Directory -Path $internalFileSource, $internalFileDestination -Force | Out-Null
  Write-FixtureFile (Join-Path $internalFileSource "target.txt") "internal file"
  try {
    New-TestReparsePoint (Join-Path $internalFileSource "link.txt") (Join-Path $internalFileSource "target.txt") "SymbolicLink"
    Copy-OpenSlopTree -SourceDirectory $internalFileSource -DestinationDirectory $internalFileDestination -ApprovedSourceRoots @($internalFileSource)
    $copiedInternalFile = Join-Path $internalFileDestination "link.txt"
    Assert-True ((Get-Content -LiteralPath $copiedInternalFile -Raw) -eq "internal file") "Internal file symlink was not materialized."
    Assert-True (((Get-Item -LiteralPath $copiedInternalFile -Force).Attributes -band [System.IO.FileAttributes]::ReparsePoint) -eq 0) "Internal file symlink remained a reparse point."
  } catch {
    if (Test-LinkFixturePrivilegeError -Message $_.Exception.Message) {
      $linkLimitations.Add("Internal file symbolic-link fixture unavailable: $($_.Exception.Message)")
    } else {
      throw
    }
  }

  foreach ($linkType in @("SymbolicLink", "Junction")) {
    $directoryRoot = Join-Path $testRoot ("reparse-internal-directory-" + $linkType)
    $directorySource = Join-Path $directoryRoot "source"
    $directoryDestination = Join-Path $directoryRoot "destination"
    New-Item -ItemType Directory -Path $directorySource, $directoryDestination -Force | Out-Null
    $targetDirectory = Join-Path $directorySource "target-directory"
    New-Item -ItemType Directory -Path $targetDirectory -Force | Out-Null
    Write-FixtureFile (Join-Path $targetDirectory "nested.txt") "internal directory"
    try {
      New-TestReparsePoint (Join-Path $directorySource "linked-directory") $targetDirectory $linkType
      Copy-OpenSlopTree -SourceDirectory $directorySource -DestinationDirectory $directoryDestination -ApprovedSourceRoots @($directorySource)
      Assert-True ((Get-Content -LiteralPath (Join-Path $directoryDestination "linked-directory\nested.txt") -Raw) -eq "internal directory") "$linkType was not materialized."
      Assert-True (((Get-Item -LiteralPath (Join-Path $directoryDestination "linked-directory") -Force).Attributes -band [System.IO.FileAttributes]::ReparsePoint) -eq 0) "$linkType remained a reparse point."
    } catch {
      if (Test-LinkFixturePrivilegeError -Message $_.Exception.Message) {
        $linkLimitations.Add("$linkType fixture unavailable: $($_.Exception.Message)")
      } else {
        throw
      }
    }
  }

  $externalTarget = Join-Path $testRoot "external-target.txt"
  Write-FixtureFile $externalTarget "external"
  Assert-CopyRejectsReparseFixture "external-file" {
    param($fixtureSource)
    New-TestReparsePoint (Join-Path $fixtureSource "external.txt") $externalTarget "SymbolicLink"
  }

  Assert-CopyRejectsReparseFixture "dangling-file" {
    param($fixtureSource)
    New-TestReparsePoint (Join-Path $fixtureSource "dangling.txt") (Join-Path $fixtureSource "missing.txt") "SymbolicLink"
  }

  Assert-CopyRejectsReparseFixture "path-traversal" {
    param($fixtureSource)
    New-TestReparsePoint (Join-Path $fixtureSource "traversal.txt") (Join-Path (Split-Path -Parent $fixtureSource) "outside.txt") "SymbolicLink"
  }

  Assert-CopyRejectsReparseFixture "nested-external" {
    param($fixtureSource)
    $nestedTarget = Join-Path $fixtureSource "nested-target"
    New-Item -ItemType Directory -Path $nestedTarget -Force | Out-Null
    New-TestReparsePoint (Join-Path $nestedTarget "external.txt") $externalTarget "SymbolicLink"
    New-TestReparsePoint (Join-Path $fixtureSource "linked-directory") $nestedTarget "SymbolicLink"
  }

  Assert-CopyRejectsReparseFixture "cycle" {
    param($fixtureSource)
    $first = Join-Path $fixtureSource "first"
    $second = Join-Path $fixtureSource "second"
    New-Item -ItemType Directory -Path $first, $second -Force | Out-Null
    New-TestReparsePoint (Join-Path $first "next") $second "SymbolicLink"
    New-TestReparsePoint (Join-Path $second "next") $first "SymbolicLink"
  }

  $collisionRoot = Join-Path $testRoot "reparse-collision"
  $collisionSource = Join-Path $collisionRoot "source"
  $collisionDestination = Join-Path $collisionRoot "destination"
  New-Item -ItemType Directory -Path $collisionSource, $collisionDestination -Force | Out-Null
  Write-FixtureFile (Join-Path $collisionSource "collision.txt") "source"
  Write-FixtureFile (Join-Path $collisionDestination "collision.txt") "preexisting"
  $collisionRejected = $false
  try {
    Copy-OpenSlopTree -SourceDirectory $collisionSource -DestinationDirectory $collisionDestination -ApprovedSourceRoots @($collisionSource)
  } catch {
    $collisionRejected = $true
  }
  Assert-True $collisionRejected "Pre-existing destination collision was not rejected."

  foreach ($limitation in $linkLimitations) {
    Write-Output "LIMITATION: $limitation"
  }

  "PASS: synthetic packaging fixture, ZIP/manifest parity, reparse containment/cycle/collision checks, GITHUB_ENV isolation, timestamp fallback, hidden/unicode/spaced paths, empty directories, hashes, and invalid-entry rejection."
} finally {
  Remove-Item -LiteralPath $testRoot -Recurse -Force -ErrorAction SilentlyContinue
}
