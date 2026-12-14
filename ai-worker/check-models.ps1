# Проверка: какие модели Gemini отвечают с вашим ключом.
# Запуск из папки worker:  powershell -ExecutionPolicy Bypass -File .\check-models.ps1
# Ключ вводится вручную и никуда не сохраняется. Результат (без ключа) пишется в check-models.txt.
$k = (Read-Host "Ключ Gemini").Trim()
$models = 'gemini-4-carbon', 'gemini-3.1-pro-preview', 'gemini-pro-latest', 'gemini-3.8-flash'
$out = @()
foreach ($m in $models) {
  Write-Host "Проверяю $m ..."
  $t = Get-Date
  try {
    Invoke-RestMethod -Method Post "https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=$k" `
      -ContentType 'application/json' -Body '{"contents":[{"parts":[{"text":"Say hi"}]}]}' -TimeoutSec 90 | Out-Null
    $line = "{0} — ОК за {1:N0} с" -f $m, ((Get-Date) - $t).TotalSeconds
  } catch {
    $e = "$($_.ErrorDetails.Message) $($_.Exception.Message)".Trim() -replace '\s+', ' '
    $line = "{0} — ОШИБКА за {1:N0} с: {2}" -f $m, ((Get-Date) - $t).TotalSeconds, $e.Substring(0, [Math]::Min(250, $e.Length))
  }
  Write-Host $line
  $out += $line
}
$out | Out-File -Encoding utf8 "$PSScriptRoot\check-models.txt"
Write-Host "Готово. Результат в check-models.txt"
