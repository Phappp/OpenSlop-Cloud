Set-StrictMode -Version Latest

function ConvertTo-OpenSlopSanitizedDiagnosticText {
  param(
    [AllowNull()]
    [string]$Text
  )

  if ($null -eq $Text) { return "" }

  $sanitized = $Text
  $sanitized = [regex]::Replace(
    $sanitized,
    '(?im)(?<name>(?:OPENSLOP_RUNTIME_|NEXT_PUBLIC_|SUPABASE_)[A-Z0-9_]+)\s*=\s*[^\r\n]*',
    '${name}=<redacted>'
  )
  $sanitized = [regex]::Replace($sanitized, '(?i)Bearer\s+\S+', 'Bearer <redacted>')
  $sanitized = [regex]::Replace($sanitized, '(?i)-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----', '<private-key-redacted>')
  $sanitized = [regex]::Replace($sanitized, '(?i)\b(?:sk|ghp|github_pat)_[A-Za-z0-9_\-]{12,}\b', '<token-redacted>')
  $sanitized = [regex]::Replace($sanitized, '(?i)\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\b', '<jwt-redacted>')
  $sanitized = [regex]::Replace($sanitized, '(?i)smoke-secret(?:-[A-Za-z0-9_\-]+)?', '<synthetic-secret-redacted>')
  return $sanitized
}

function Get-OpenSlopProcessDiagnostics {
  param(
    [Parameter(Mandatory)]
    [System.Diagnostics.Process]$Process,
    [Parameter(Mandatory)]
    [string]$StdoutPath,
    [Parameter(Mandatory)]
    [string]$StderrPath
  )

  $Process.Refresh()
  if (-not $Process.HasExited) {
    $Process.WaitForExit(10000) | Out-Null
  }
  $Process.Refresh()

  $stdout = if (Test-Path -LiteralPath $StdoutPath -PathType Leaf) {
    Get-Content -LiteralPath $StdoutPath -Raw -ErrorAction SilentlyContinue
  } else {
    ""
  }
  $stderr = if (Test-Path -LiteralPath $StderrPath -PathType Leaf) {
    Get-Content -LiteralPath $StderrPath -Raw -ErrorAction SilentlyContinue
  } else {
    ""
  }

  $exitCode = $null
  if ($Process.HasExited) {
    $exitCode = $Process.ExitCode
  }

  return [pscustomobject]@{
    ExitCode = $exitCode
    HasExited = [bool]$Process.HasExited
    Stdout = ConvertTo-OpenSlopSanitizedDiagnosticText -Text ([string]$stdout)
    Stderr = ConvertTo-OpenSlopSanitizedDiagnosticText -Text ([string]$stderr)
  }
}

function Write-OpenSlopRuntimeDiagnosticReport {
  param(
    [Parameter(Mandatory)]
    [string]$ReportPath,
    [Parameter(Mandatory)]
    [string]$Reason,
    [Parameter(Mandatory)]
    [psobject]$Diagnostics,
    [Parameter(Mandatory)]
    [System.Collections.IDictionary]$Metadata
  )

  $lines = [System.Collections.Generic.List[string]]::new()
  $lines.Add("# OpenSlop Extracted Runtime Diagnostics")
  $lines.Add("")
  $lines.Add("- Reason: $Reason")
  $lines.Add("- Exit code: $($Diagnostics.ExitCode)")
  $lines.Add("- Process exited: $($Diagnostics.HasExited)")
  foreach ($entry in ($Metadata.GetEnumerator() | Sort-Object Key)) {
    $value = ConvertTo-OpenSlopSanitizedDiagnosticText -Text ([string]$entry.Value)
    $lines.Add("- $($entry.Key): $value")
  }
  $lines.Add("")
  $lines.Add("## stdout")
  $lines.Add('```text')
  $stdoutText = (ConvertTo-OpenSlopSanitizedDiagnosticText -Text ([string]$Diagnostics.Stdout)).TrimEnd()
  $lines.Add($stdoutText)
  $lines.Add('```')
  $lines.Add("")
  $lines.Add("## stderr")
  $lines.Add('```text')
  $stderrText = (ConvertTo-OpenSlopSanitizedDiagnosticText -Text ([string]$Diagnostics.Stderr)).TrimEnd()
  $lines.Add($stderrText)
  $lines.Add('```')

  $parent = Split-Path -Parent $ReportPath
  if (-not (Test-Path -LiteralPath $parent -PathType Container)) {
    New-Item -ItemType Directory -Path $parent -Force | Out-Null
  }
  [System.IO.File]::WriteAllText(
    $ReportPath,
    (($lines -join [Environment]::NewLine) + [Environment]::NewLine),
    [System.Text.UTF8Encoding]::new($false)
  )
  return $ReportPath
}
