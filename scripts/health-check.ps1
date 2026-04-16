$port = if ($env:PORT) { $env:PORT } else { "3000" }
$url = "http://localhost:$port"

Write-Host "Health check: $url" -ForegroundColor Cyan

try {
    $response = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 10
    if ($response.StatusCode -eq 200) {
        Write-Host "[OK] Server is running (HTTP $($response.StatusCode))" -ForegroundColor Green
        exit 0
    } else {
        Write-Host "[WARN] Server returned HTTP $($response.StatusCode)" -ForegroundColor Yellow
        exit 1
    }
} catch {
    Write-Host "[FAIL] Server is not reachable: $_" -ForegroundColor Red
    exit 1
}
