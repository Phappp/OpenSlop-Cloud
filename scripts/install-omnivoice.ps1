param(
    [string]$Python = "python",
    [string]$Environment = ".venv-omnivoice",
    [switch]$UseCuda
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $Environment)) {
    & $Python -m venv $Environment
}

$PythonExe = Join-Path $Environment "Scripts\python.exe"
if (-not (Test-Path -LiteralPath $PythonExe)) {
    throw "Python virtual environment was not created at $PythonExe"
}

& $PythonExe -m pip install --upgrade pip
if ($UseCuda) {
    & $PythonExe -m pip install torch==2.8.0+cu128 torchaudio==2.8.0+cu128 --extra-index-url https://download.pytorch.org/whl/cu128
} else {
    & $PythonExe -m pip install torch torchaudio
}
& $PythonExe -m pip install omnivoice soundfile

Write-Host "OmniVoice PyTorch installed in $Environment"
Write-Host "Set OPENSLOP_OMNIVOICE_PYTHON=$PythonExe in .env.local"
Write-Host "Keep OPENSLOP_OMNIVOICE_DEVICE=cpu unless torch.cuda.is_available() is true."
