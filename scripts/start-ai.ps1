# On-demand local AI launcher for Palimpsest (keeps models on D: and unloads after 5m idle)
$env:OLLAMA_MODELS = 'D:\Ollama\models'
$env:OLLAMA_KEEP_ALIVE = '5m'
$env:OLLAMA_ORIGINS = 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173'

New-Item -ItemType Directory -Force -Path $env:OLLAMA_MODELS | Out-Null

if (-not (Get-Command ollama -ErrorAction SilentlyContinue)) {
  Write-Host 'Ollama is not installed yet or not in PATH. Restart your terminal after setup finishes.' -ForegroundColor Yellow
  exit 1
}

# Start server in background if port 11434 is not already listening
$listening = Get-NetTCPConnection -LocalPort 11434 -State Listen -ErrorAction SilentlyContinue
if (-not $listening) {
  Start-Process -FilePath 'ollama' -ArgumentList 'serve' -WindowStyle Hidden
  Start-Sleep -Seconds 2
}

$model = if ($args.Count -gt 0) { $args[0] } else { 'qwen2.5:3b' }
Write-Host "Checking model: $model (stored in $env:OLLAMA_MODELS)"
ollama pull $model
Write-Host "Ready! Palimpsest will auto-detect $model on 127.0.0.1:11434." -ForegroundColor Green
