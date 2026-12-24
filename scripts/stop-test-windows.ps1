# Closes only windows the checks opened: the development Electron with a profile in test-folders. Never the installed CrewSync.
Get-CimInstance Win32_Process -Filter "Name='electron.exe'" | Where-Object { $_.CommandLine -match 'crewsync[\\/]test-folders[\\/]' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
