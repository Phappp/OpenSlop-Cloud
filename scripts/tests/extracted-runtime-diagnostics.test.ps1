$ErrorActionPreference = "Stop"

$helperPath = Join-Path $PSScriptRoot "..\cloud-extracted-runtime-diagnostics.ps1"
if (-not (Test-Path -LiteralPath $helperPath -PathType Leaf)) {
  throw "Runtime diagnostics helper is not present yet."
}

. $helperPath

function Assert-True {
  param(
    [Parameter(Mandatory)]
    [bool]$Condition,
    [Parameter(Mandatory)]
    [string]$Message
  )

  if (-not $Condition) { throw $Message }
}

$testRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("openslop-runtime-diagnostics-test-" + [guid]::NewGuid().ToString("N"))
$stdoutPath = Join-Path $testRoot "child.stdout.log"
$stderrPath = Join-Path $testRoot "child.stderr.log"
$reportPath = Join-Path $testRoot "diagnostics.md"
$childPath = Join-Path $testRoot "failing-child.ps1"

try {
  New-Item -ItemType Directory -Path $testRoot -Force | Out-Null
  [System.IO.File]::WriteAllText(
    $childPath,
    "Write-Output 'child-stdout'; [Console]::Error.WriteLine('OPENSLOP_RUNTIME_SUPABASE_SECRET_KEY=synthetic-secret'); exit 17",
    [System.Text.UTF8Encoding]::new($false)
  )

  $child = Start-Process -FilePath (Get-Command pwsh.exe -ErrorAction Stop).Source `
    -ArgumentList @("-NoProfile", "-File", $childPath) `
    -RedirectStandardOutput $stdoutPath `
    -RedirectStandardError $stderrPath `
    -PassThru -WindowStyle Hidden
  $child.WaitForExit(15000) | Out-Null

  $diagnostics = Get-OpenSlopProcessDiagnostics `
    -Process $child `
    -StdoutPath $stdoutPath `
    -StderrPath $stderrPath

  Assert-True ($diagnostics.ExitCode -eq 17) "Child exit code was not captured."
  Assert-True ($diagnostics.Stdout -match "child-stdout") "Child stdout was not captured."
  Assert-True ($diagnostics.Stderr -match "<redacted>") "Child stderr was not sanitized."
  Assert-True ($diagnostics.Stderr -notmatch "synthetic-secret") "Synthetic secret leaked through sanitization."

  Write-OpenSlopRuntimeDiagnosticReport `
    -ReportPath $reportPath `
    -Reason "synthetic-child-failure" `
    -Diagnostics $diagnostics `
    -Metadata ([ordered]@{
      nodeVersion = "fixture-node"
      nextVersion = "fixture-next"
      workingDirectory = $testRoot
      buildId = "fixture-build-id"
      readiness = "FAIL"
    })

  $report = Get-Content -LiteralPath $reportPath -Raw
  Assert-True ($report -match "synthetic-child-failure") "Diagnostic report reason is missing."
  Assert-True ($report -match "Exit code: 17") "Diagnostic report exit code is missing."
  Assert-True ($report -notmatch "synthetic-secret") "Diagnostic report leaked synthetic secret."

  "PASS: extracted runtime diagnostics capture exit code/stdout/stderr and redact sensitive values."
} finally {
  if (Test-Path -LiteralPath $testRoot -PathType Container) {
    Remove-Item -LiteralPath $testRoot -Recurse -Force -ErrorAction SilentlyContinue
  }
}
