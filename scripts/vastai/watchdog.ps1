param(
    [Parameter(Mandatory = $true)]
    [string]$InstanceId,

    [double]$BudgetUsd = 0.50,
    [int]$MaxMinutes = 110,
    [int]$PollSeconds = 30,
    [string]$LogPath = ""
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($LogPath)) {
    $LogPath = Join-Path (Get-Location) ("tmp/vastai/watchdog-{0}.jsonl" -f $InstanceId)
}

$logDirectory = Split-Path -Parent $LogPath
New-Item -ItemType Directory -Force -Path $logDirectory | Out-Null

$startedAt = Get-Date
$deadline = $startedAt.AddMinutes($MaxMinutes)

function Write-WatchdogEvent([hashtable]$Event) {
    $Event.timestamp = (Get-Date).ToUniversalTime().ToString("o")
    ($Event | ConvertTo-Json -Compress) | Add-Content -LiteralPath $LogPath -Encoding UTF8
}

Write-WatchdogEvent @{
    event = "watchdog_started"
    instance_id = $InstanceId
    budget_usd = $BudgetUsd
    max_minutes = $MaxMinutes
    poll_seconds = $PollSeconds
}

while ($true) {
    try {
        $raw = & vastai show instance $InstanceId --raw 2>$null
        if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace(($raw -join ""))) {
            throw "vastai show instance failed"
        }

        $instance = ($raw -join "`n") | ConvertFrom-Json
        if ($instance -is [array]) {
            $instance = $instance | Select-Object -First 1
        }

        $rate = [double]$instance.dph_total
        $elapsedHours = ((Get-Date) - $startedAt).TotalHours
        $estimatedCost = $rate * $elapsedHours
        $status = [string]$instance.actual_status
        if ([string]::IsNullOrWhiteSpace($status)) {
            $status = [string]$instance.status
        }

        Write-WatchdogEvent @{
            event = "instance_sample"
            instance_id = $InstanceId
            status = $status
            dph_total = $rate
            elapsed_hours = $elapsedHours
            estimated_cost_usd = $estimatedCost
        }

        if ($status -match "^(stopped|destroyed|exited|error)$") {
            Write-WatchdogEvent @{ event = "watchdog_finished"; reason = "instance_$status" }
            exit 0
        }

        $reason = $null
        if ((Get-Date) -ge $deadline) {
            $reason = "max_minutes_reached"
        } elseif ($estimatedCost -ge $BudgetUsd) {
            $reason = "budget_reached"
        }

        if ($null -ne $reason) {
            Write-WatchdogEvent @{ event = "stop_requested"; reason = $reason; estimated_cost_usd = $estimatedCost }
            & vastai stop instance $InstanceId --raw | Out-Null
            if ($LASTEXITCODE -ne 0) {
                Write-WatchdogEvent @{ event = "stop_failed"; reason = $reason; exit_code = $LASTEXITCODE }
                exit 1
            }
            Write-WatchdogEvent @{ event = "watchdog_finished"; reason = $reason }
            exit 0
        }
    } catch {
        Write-WatchdogEvent @{ event = "watchdog_error"; message = $_.Exception.Message }
    }

    Start-Sleep -Seconds $PollSeconds
}
