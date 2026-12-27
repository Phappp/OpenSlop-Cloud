param(
	[Parameter(Mandatory = $true)] [string] $ProjectId,
	[Parameter(Mandatory = $true)] [string] $AppBaseUrl,
	[Parameter(Mandatory = $true)] [string] $SupabaseUrl,
	[Parameter(Mandatory = $true)] [string] $SupabaseServiceKey,
	[Parameter(Mandatory = $true)] [string] $BlobBaseUrl,
	[string] $ImpersonatedEmail = "local@openslop.local",
	[string] $VoiceId = "foreign-narrator-clone"
)

$ErrorActionPreference = "Stop"

function Get-Attribute([string] $Attributes, [string] $Name, [string] $Default) {
	$pattern = '\b' + [regex]::Escape($Name) + '="([^"]*)"'
	$match = [regex]::Match($Attributes, $pattern)
	if ($match.Success) { return $match.Groups[1].Value }
	return $Default
}

function Invoke-Supabase([string] $Method, [string] $Uri, $Body = $null) {
	$headers = @{
		apikey        = $SupabaseServiceKey
		Authorization = "Bearer $SupabaseServiceKey"
		Prefer        = "return=minimal"
	}
	$params = @{
		UseBasicParsing = $true
		Method          = $Method
		Uri             = $Uri
		Headers         = $headers
		TimeoutSec      = 120
	}
	if ($null -ne $Body) {
		$params.ContentType = "application/json"
		$params.Body = ($Body | ConvertTo-Json -Depth 100 -Compress)
	}
	return Invoke-RestMethod @params
}

$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
try {
	Invoke-WebRequest -UseBasicParsing -MaximumRedirection 0 -WebSession $session `
		"$AppBaseUrl/api/dev/impersonate?email=$([uri]::EscapeDataString($ImpersonatedEmail))" `
		-ErrorAction Stop | Out-Null
} catch {
	# The dev impersonation endpoint intentionally returns a redirect.
}

$rows = Invoke-Supabase "Get" "$SupabaseUrl/rest/v1/projects?id=eq.$ProjectId&select=script,generation,store"
$row = @($rows)[0]
if ($null -eq $row) { throw "Project $ProjectId was not found" }

$speechMatches = [regex]::Matches(
	$row.script,
	'<speech\s+id="([^"]+)"([^>]*)>([\s\S]*?)</speech>',
	[System.Text.RegularExpressions.RegexOptions]::IgnoreCase
)
if ($speechMatches.Count -eq 0) { throw "No speech elements found in project $ProjectId" }

$generation = $row.generation
if ($null -eq $generation) { $generation = [pscustomobject]@{} }
$completed = 0
$skipped = 0
$failed = @()

for ($index = 0; $index -lt $speechMatches.Count; $index++) {
	$match = $speechMatches[$index]
	$speechId = $match.Groups[1].Value
	$attributes = $match.Groups[2].Value
	$text = [System.Net.WebUtility]::HtmlDecode($match.Groups[3].Value.Trim())
	$emotion = Get-Attribute $attributes "emotion" "calm"
	$speed = Get-Attribute $attributes "speed" "medium"

	$existing = $generation.PSObject.Properties[$speechId]
	if ($null -ne $existing -and $null -ne $existing.Value.result -and $existing.Value.result.audioUrl) {
		$skipped++
		Write-Output ("[{0}/{1}] already complete {2}" -f ($index + 1), $speechMatches.Count, $speechId)
		continue
	}

	try {
		$request = @{
			provider  = "omnivoice"
			model     = "OmniVoice PyTorch"
			projectId = $ProjectId
			prompt    = $text
			voiceId   = $VoiceId
			speed     = $speed
			emotion   = $emotion
		} | ConvertTo-Json -Compress

		$submitted = Invoke-RestMethod -UseBasicParsing -WebSession $session `
			-Method Post -ContentType "application/json" -Body $request `
			"$AppBaseUrl/api/codex/tts"
		$jobId = $submitted.jobId
		$poll = $null
		for ($pollAttempt = 0; $pollAttempt -lt 240; $pollAttempt++) {
			Start-Sleep -Seconds 2
			$poll = Invoke-RestMethod -UseBasicParsing -WebSession $session `
				"$AppBaseUrl/api/codex/tts/$jobId"
			if ($poll.status -eq "completed" -or $poll.status -eq "failed") { break }
		}
		if ($null -eq $poll -or $poll.status -ne "completed") {
			$errorText = if ($poll.error) { $poll.error } else { "Timed out waiting for job $jobId" }
			throw $errorText
		}

		$bundle = $poll.result
		$audioUrl = "$BlobBaseUrl/assets/tts/omnivoice/$($bundle.id)/$($bundle.result.audio)"
		$timestampsUrl = "$BlobBaseUrl/assets/tts/omnivoice/$($bundle.id)/$($bundle.result.timestamps)"
		$timestamps = Invoke-RestMethod -UseBasicParsing -TimeoutSec 60 $timestampsUrl
		$assetResult = [ordered]@{
			costUsd               = [double]($poll.costUsd ?? 0)
			audioUrl              = $audioUrl
			durationSec           = [double]$bundle.metadata.durationSec
			textTimestamps        = @($timestamps)
			originalTextTimestamps = @()
		}
		$resultInputs = @{
			reads        = @{}
			prompt       = $text
			attributes   = @{ name = "Narrator"; voiceId = $VoiceId; language = "en"; speed = $speed; emotion = $emotion }
			dependencies = @{ "Narrator's voice" = $VoiceId }
		}
		$entry = @{
			error        = $null
			pinned       = $false
			result       = $assetResult
			status       = "idle"
			startedAt    = $null
			resultInputs = $resultInputs
			connectorType = "tts"
		}
		if ($null -ne $generation.PSObject.Properties[$speechId]) {
			$generation.PSObject.Properties.Remove($speechId)
		}
		$generation | Add-Member -NotePropertyName $speechId -NotePropertyValue ([pscustomobject]$entry)
		Invoke-Supabase "Patch" "$SupabaseUrl/rest/v1/projects?id=eq.$ProjectId" @{ generation = $generation } | Out-Null
		$completed++
		Write-Output ("[{0}/{1}] completed {2} {3:N2}s" -f ($index + 1), $speechMatches.Count, $speechId, $assetResult.durationSec)
	} catch {
		$failed += [pscustomobject]@{ id = $speechId; error = $_.Exception.Message }
		Write-Output ("[{0}/{1}] FAILED {2}: {3}" -f ($index + 1), $speechMatches.Count, $speechId, $_.Exception.Message)
	}
}

Write-Output ("SUMMARY completed={0} skipped={1} failed={2} total={3}" -f $completed, $skipped, $failed.Count, $speechMatches.Count)
if ($failed.Count -gt 0) {
	$failed | ConvertTo-Json -Depth 10
	exit 1
}
