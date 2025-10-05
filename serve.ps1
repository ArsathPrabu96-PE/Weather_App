# PowerShell helper to run a local server for the weather app
param(
  [int]$Port = 8080
)

# Prefer Node if available
if (Get-Command node -ErrorAction SilentlyContinue) {
  Write-Output "Starting Node static server on http://localhost:$Port"
  node server.js $Port
} else {
  # Fallback to Python 3 if present
  if (Get-Command python -ErrorAction SilentlyContinue) {
    Write-Output "Node not found. Using Python http.server on http://localhost:$Port"
    python -m http.server $Port
  } else {
    Write-Error "Neither node nor python found in PATH. Install one or run your own static server."
  }
}
