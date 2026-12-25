# Run from the host. The two internal modes run only in the disposable guest.
[CmdletBinding()]
param(
  [string]$Commit,
  [switch]$Published,
  [switch]$UnicodeHome,
  [switch]$OccupiedPort,
  [switch]$RequireDefender,
  [switch]$RequireArm64,
  [switch]$Guest,
  [switch]$Worker
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$limit = 900
$inputDir = 'C:\CleanInstallInput'
$outputDir = 'C:\CleanInstallOutput'

function Seconds($watch) { [Math]::Round($watch.Elapsed.TotalSeconds, 3) }

if (-not $Guest -and -not $Worker) {
  if ($Commit -notmatch '^[0-9a-fA-F]{40}$') {
    throw 'Pass -Commit with the full public GitHub commit SHA to test.'
  }
  $repo = Split-Path -Parent $PSScriptRoot
  $sandbox = Join-Path $env:SystemRoot 'System32\WindowsSandbox.exe'
  if (-not (Test-Path -LiteralPath $sandbox)) {
    throw 'Windows Sandbox is unavailable. Enable it on a supported Windows 11 host first.'
  }
  $run = Join-Path ([IO.Path]::GetTempPath()) ('arpe-sandbox-' + [Guid]::NewGuid().ToString('N'))
  $inputDir = Join-Path $run 'input'
  $outputDir = Join-Path $run 'output'
  $null = New-Item -ItemType Directory -Path $inputDir,$outputDir -Force
  Copy-Item -LiteralPath $PSCommandPath -Destination (Join-Path $inputDir 'clean-install.ps1')
  Copy-Item -LiteralPath (Join-Path $repo 'install.ps1') -Destination $inputDir
  @{
    commit = $Commit.ToLowerInvariant()
    published = [bool]$Published
    unicodeHome = [bool]$UnicodeHome
    occupiedPort = [bool]$OccupiedPort
    requireDefender = [bool]$RequireDefender
    requireArm64 = [bool]$RequireArm64
  } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $inputDir 'request.json') -Encoding UTF8
  # Only the scripts/request and a new output folder are shared. No checkout,
  # user profile, host PATH, node_modules, or package cache is mounted.
  [xml]$config = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'clean-install.wsb')
  $config.Configuration.MappedFolders.MappedFolder[0].HostFolder = $inputDir
  $config.Configuration.MappedFolders.MappedFolder[1].HostFolder = $outputDir
  $wsb = Join-Path $run 'clean-install.wsb'
  $config.Save($wsb)
  Write-Output "Evidence: $outputDir"
  $phaseLog = Join-Path $outputDir 'phases.log'
  $resultFile = Join-Path $outputDir 'result.json'
  $seen = 0
  function Show-Phases {
    if (Test-Path -LiteralPath $phaseLog) {
      try { $lines = @(Get-Content -LiteralPath $phaseLog -ErrorAction Stop) } catch { return }
      for ($i = $script:seen; $i -lt $lines.Count; $i++) { Write-Output $lines[$i] }
      $script:seen = $lines.Count
    }
  }
  # This outer clock also counts guest boot/logon. It does not count preparation
  # of the test harness, or enabling the Windows Sandbox feature.
  $outer = [Diagnostics.Stopwatch]::StartNew()
  try {
    $client = Start-Process -FilePath $sandbox -ArgumentList ('"' + $wsb + '"') -PassThru
  } catch {
    Write-Output "TOTAL FAIL host=$(Seconds $outer)s (Sandbox launch failed: $($_.Exception.Message))"
    exit 1
  }
  while ($outer.Elapsed.TotalSeconds -lt $limit) {
    Show-Phases
    if (Test-Path -LiteralPath $resultFile) {
      $result = Get-Content -Raw -LiteralPath $resultFile | ConvertFrom-Json
      Show-Phases
      $elapsed = Seconds $outer
      if ($result.status -eq 'PASS' -and $result.commit -eq $Commit -and
          $result.elapsedSeconds -le $limit -and $outer.Elapsed.TotalSeconds -le $limit) {
        Write-Output "TOTAL PASS host=${elapsed}s guest=$($result.elapsedSeconds)s"
        Write-Output 'Close the Sandbox window to discard the guest.'
        exit 0
      }
      Write-Output "TOTAL FAIL host=${elapsed}s guest=$($result.elapsedSeconds)s"
      Write-Output 'Close the Sandbox window to discard the guest.'
      exit 1
    }
    Start-Sleep -Milliseconds 200
  }
  Show-Phases
  $activeFile = Join-Path $outputDir 'active-phase.txt'
  if (Test-Path -LiteralPath $activeFile) {
    try {
      $active = Get-Content -LiteralPath $activeFile -ErrorAction Stop
      $phaseSeconds = [Math]::Round(([DateTime]::UtcNow - (Get-Item -LiteralPath $activeFile).LastWriteTimeUtc).TotalSeconds, 3)
      Write-Output "PHASE $active FAIL approximately ${phaseSeconds}s (host deadline; interrupted)"
    } catch {}
  }
  Write-Output "TOTAL FAIL host=$(Seconds $outer)s (15-minute deadline; missing or late result)"
  # Stop only the client we launched, if it is still running. Some versions
  # hand off to a separate app; the operator must close any surviving window.
  if (-not $client.HasExited) { Stop-Process -Id $client.Id -Force -ErrorAction SilentlyContinue }
  Write-Output 'Close any remaining Sandbox window. A late guest PASS does not count.'
  exit 1
}

if ($Guest -and $Worker) { throw 'Invalid internal mode' }
if (-not (Test-Path -LiteralPath (Join-Path $inputDir 'request.json')) -or
    -not (Test-Path -LiteralPath $outputDir -PathType Container)) {
  throw 'Internal mode requires the Sandbox mapped folders.'
}
$request = Get-Content -Raw -LiteralPath (Join-Path $inputDir 'request.json') | ConvertFrom-Json
$phaseLog = Join-Path $outputDir 'phases.log'
$activeFile = Join-Path $outputDir 'active-phase.txt'
$ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'

function Log([string]$line) {
  Add-Content -LiteralPath $phaseLog -Value $line -Encoding UTF8
  Write-Output $line
}

if ($Guest) {
  # Separate supervisor: the worker may block in a native command or HTTP call.
  $watch = [Diagnostics.Stopwatch]::StartNew()
  $status = 'FAIL'
  $child = $null
  try {
    $child = Start-Process -FilePath $ps -ArgumentList '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File C:\CleanInstallInput\clean-install.ps1 -Worker' `
      -RedirectStandardOutput (Join-Path $outputDir 'worker.stdout.log') `
      -RedirectStandardError (Join-Path $outputDir 'worker.stderr.log') -PassThru
    $remaining = [Math]::Max(0, [Math]::Floor(($limit - $watch.Elapsed.TotalSeconds) * 1000))
    if (-not $child.WaitForExit([int]$remaining)) {
      # taskkill is built into Windows. Kill the worker and its child tree.
      & (Join-Path $env:SystemRoot 'System32\taskkill.exe') /PID $child.Id /T /F 2>&1 | Out-Null
      if (Test-Path -LiteralPath $activeFile) {
        $active = Get-Content -LiteralPath $activeFile -ErrorAction SilentlyContinue
        $phaseSeconds = [Math]::Round(([DateTime]::UtcNow - (Get-Item -LiteralPath $activeFile).LastWriteTimeUtc).TotalSeconds, 3)
        Log "PHASE $active FAIL approximately ${phaseSeconds}s (total deadline; interrupted)"
      }
      Log 'WATCHDOG FAIL: guest exceeded 900 seconds'
    } elseif ($child.ExitCode -eq 0 -and $watch.Elapsed.TotalSeconds -le $limit) {
      $status = 'PASS'
    } else {
      Log "WORKER FAIL: exit=$($child.ExitCode)"
    }
  } catch {
    Log ('SUPERVISOR FAIL: ' + ($_.Exception.Message -replace '[\r\n]+',' '))
  } finally {
    $elapsed = Seconds $watch
    if ($watch.Elapsed.TotalSeconds -gt $limit) { $status = 'FAIL' }
    # Publish the verdict last, atomically within the output mapping.
    $tempResult = Join-Path $outputDir 'result.tmp'
    @{ status = $status; elapsedSeconds = $elapsed; commit = $request.commit;
       published = $request.published; unicodeHome = $request.unicodeHome;
       occupiedPort = $request.occupiedPort } |
      ConvertTo-Json | Set-Content -LiteralPath $tempResult -Encoding UTF8
    Move-Item -LiteralPath $tempResult -Destination (Join-Path $outputDir 'result.json') -Force
    if ($status -eq 'PASS') { exit 0 } else { exit 1 }
  }
}

$watch = [Diagnostics.Stopwatch]::StartNew()
function Phase([string]$name, [scriptblock]$action) {
  $phaseWatch = [Diagnostics.Stopwatch]::StartNew()
  Set-Content -LiteralPath $activeFile -Value $name -Encoding ASCII
  $status = 'FAIL'
  $detail = ''
  try {
    if ($watch.Elapsed.TotalSeconds -ge $limit) { throw 'Total deadline reached' }
    & $action
    if ($watch.Elapsed.TotalSeconds -gt $limit) { throw 'Total deadline exceeded' }
    $status = 'PASS'
  } catch {
    $detail = ' - ' + ($_.Exception.Message -replace '[\r\n]+',' ')
    throw
  } finally {
    Log "PHASE $name $status $(Seconds $phaseWatch)s total=$(Seconds $watch)s$detail"
    Remove-Item -LiteralPath $activeFile -Force -ErrorAction SilentlyContinue
  }
}
function Install-Run([string[]]$flags) {
  & $ps -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $installer @flags
  if ($LASTEXITCODE -ne 0) { throw "Installer exit $LASTEXITCODE" }
}
function Web([string]$uri) {
  Invoke-WebRequest -UseBasicParsing -Uri $uri -TimeoutSec 10
}
function Rest([string]$uri) {
  Invoke-RestMethod -UseBasicParsing -Uri $uri -TimeoutSec 10
}
function Free-Port {
  $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
  try { $listener.Start(); return $listener.LocalEndpoint.Port } finally { $listener.Stop() }
}
function Is-Listening([int]$port) {
  $socket = New-Object Net.Sockets.TcpClient
  try {
    $pending = $socket.BeginConnect([Net.IPAddress]::Loopback,$port,$null,$null)
    if (-not $pending.AsyncWaitHandle.WaitOne(1000)) { return $false }
    try { $socket.EndConnect($pending); return $true } catch { return $false }
  } finally { $socket.Close() }
}
function Assert-PortClosed([int]$port) {
  $until = [DateTime]::UtcNow.AddSeconds(10)
  while (Is-Listening $port) {
    if ([DateTime]::UtcNow -ge $until) { throw "Port $port still listening" }
    Start-Sleep -Milliseconds 250
  }
}
function User-PathHasBin {
  return (([Environment]::GetEnvironmentVariable('Path','User') -split ';') -contains $bin)
}
function Assert-Project([string]$name) {
  $goals = Join-Path $homeDir "rays\$name\GOALS.md"
  if (-not (Test-Path -LiteralPath $goals -PathType Leaf)) { throw "Missing GOALS.md for $name" }
  if ((Web "$base/board/p/$name").StatusCode -ne 200) { throw "Project page failed: $name" }
  $project = Rest "$base/api/board/project/$name"
  if ($project.results[0].cards.Count -ne 3 -or -not $project.results[0].cards[0].must) {
    throw "Cards missing: $name"
  }
}

$conflict = $null
$exitCode = 1
try {
  Phase 'preflight' {
    if ($PSVersionTable.PSEdition -ne 'Desktop' -or
        $PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1) {
      throw 'This test must run under Windows PowerShell 5.1'
    }
    $os = Get-CimInstance Win32_OperatingSystem
    if ([int]$os.BuildNumber -lt 22000 -or $os.ProductType -ne 1) { throw 'Windows 11 client required' }
    if ($env:HOME -and $env:HOME -ne $env:USERPROFILE) { throw 'Unexpected inherited HOME' }
    foreach ($tool in @('bun','bun.exe','git','git.exe','node','node.exe','pwsh','pwsh.exe','arpe','arpe.cmd','apetown','apetown.cmd')) {
      if (Get-Command $tool -ErrorAction SilentlyContinue) { throw "Guest already has $tool" }
    }
    foreach ($path in @('.bun','.arpe','rays')) {
      if (Test-Path -LiteralPath (Join-Path $env:USERPROFILE $path)) { throw "Guest already has $path" }
    }
    foreach ($variable in @('RAY_RUNTIME','RAYS_ROOT','RAY_BOARD_PORT','RAY_TEST_NO_USER_PATH','RAY_NO_BROWSER')) {
      if ([Environment]::GetEnvironmentVariable($variable,'Process')) { throw "Unexpected inherited $variable" }
    }
    $arch = $env:PROCESSOR_ARCHITECTURE
    if ($arch -notin @('AMD64','ARM64') -or -not [Environment]::Is64BitProcess) { throw "Unexpected guest architecture: $arch" }
    if ($request.requireArm64 -and $arch -ne 'ARM64') { throw 'Native ARM64 guest required' }
    $mode = if ($request.published) { 'published' } else { 'candidate installer overlay' }
    Log "INFO commit=$($request.commit) mode=$mode Windows=$($os.BuildNumber) arch=$arch PS=$($PSVersionTable.PSVersion)"
    Log "INFO profile=$env:USERPROFILE executionPolicy=$(Get-ExecutionPolicy) machinePolicy=$(Get-ExecutionPolicy -Scope MachinePolicy) userPolicy=$(Get-ExecutionPolicy -Scope UserPolicy)"
    $defender = $null
    try { $defender = Get-MpComputerStatus -ErrorAction Stop } catch {}
    $active = [bool]($defender -and $defender.AntivirusEnabled -and $defender.RealTimeProtectionEnabled)
    Log "INFO defenderRealTimeActive=$active"
    if ($request.requireDefender -and -not $active) { throw 'Defender real-time protection not confirmed' }
    $script:homeDir = $env:USERPROFILE
    # This exercises paths, not the real Windows account name.
    if ($request.unicodeHome) {
      $script:homeDir = Join-Path $env:USERPROFILE ('Clean Test ' + [char]0x00E9 + [char]0x674E)
      $null = New-Item -ItemType Directory -Path $homeDir
      $env:HOME = $homeDir
    }
    $script:originalUserPath = [Environment]::GetEnvironmentVariable('Path','User')
    $script:bin = Join-Path $homeDir '.arpe\bin'
    $script:managed = Join-Path $homeDir '.arpe'
    $script:boardDir = Join-Path $managed 'board'
    $script:port = 5195
    $script:installFlags = @()
    if ($request.occupiedPort) {
      $script:conflict = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,5195)
      $conflict.Server.ExclusiveAddressUse = $true
      $conflict.Start()
      $script:port = Free-Port
      $script:installFlags = @('-Port',[string]$port)
    } elseif (Is-Listening 5195) { throw 'Default port unexpectedly occupied; run the explicit conflict scenario' }
    $script:base = "http://localhost:$port"
    $env:RAY_NO_BROWSER = '1'
    Log "INFO home=$homeDir boardPort=$port occupiedDefault=$($request.occupiedPort)"
  }

  Phase 'acquire-source' {
    $script:work = Join-Path $env:TEMP ('Apetown source ' + [char]0x00E9 + [char]0x674E + '-' + [Guid]::NewGuid().ToString('N'))
    $null = New-Item -ItemType Directory -Path $work
    $archive = Join-Path $work 'source.zip'
    $extract = Join-Path $work 'extracted'
    $uri = "https://github.com/gberlian/apetown/archive/$($request.commit).zip"
    Invoke-WebRequest -UseBasicParsing -Uri $uri -OutFile $archive -TimeoutSec 180
    Log "INFO source=$uri sha256=$((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash)"
    Expand-Archive -LiteralPath $archive -DestinationPath $extract
    $roots = @(Get-ChildItem -LiteralPath $extract -Directory)
    if ($roots.Count -ne 1) { throw 'Unexpected source archive layout' }
    $script:repo = $roots[0].FullName
    $script:installer = Join-Path $repo 'install.ps1'
    foreach ($file in @($installer,(Join-Path $repo 'board\src\install.ts'),(Join-Path $repo 'tools\rpm-check.ts'))) {
      if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Source archive missing $file" }
    }
    if (-not $request.published) {
      Copy-Item -LiteralPath (Join-Path $inputDir 'install.ps1') -Destination $installer -Force
    }
    foreach ($dir in @('.git','node_modules','board\node_modules')) {
      if (Test-Path -LiteralPath (Join-Path $repo $dir)) { throw "Archive includes $dir; not a cold source install" }
    }
    Log "INFO installerSha256=$((Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash)"
  }

  Phase 'install' {
    Push-Location $repo
    try { Install-Run $installFlags } finally { Pop-Location }
    if (-not (User-PathHasBin)) { throw 'User PATH entry missing' }
    foreach ($entry in @($originalUserPath -split ';' | Where-Object { $_ })) {
      if (([Environment]::GetEnvironmentVariable('Path','User') -split ';') -notcontains $entry) {
        throw "Unrelated user PATH entry lost: $entry"
      }
    }
    $runtime = Join-Path $managed 'bun\bin\bun.exe'
    if (-not (Test-Path -LiteralPath $runtime -PathType Leaf)) { throw 'Managed Bun was not downloaded' }
    $script:settings = Get-Content -Raw -LiteralPath (Join-Path $managed 'settings.json') | ConvertFrom-Json
    if ([IO.Path]::GetFullPath([string]$settings.runtime) -ine [IO.Path]::GetFullPath($runtime)) { throw "Unexpected runtime: $($settings.runtime)" }
    $version = & $runtime --version
    if ($LASTEXITCODE -ne 0) { throw 'Downloaded Bun does not run' }
    Log "INFO bun=$version"
    # Rebuild PATH from persistent registry values, as a new terminal would.
    $env:Path = ([Environment]::GetEnvironmentVariable('Path','Machine') + ';' +
                 [Environment]::GetEnvironmentVariable('Path','User'))
    $script:arpe = (Get-Command arpe.cmd -CommandType Application -ErrorAction Stop).Source
    if ($arpe -ine (Join-Path $bin 'arpe.cmd')) { throw "Unexpected CLI: $arpe" }
    if ($request.occupiedPort -and -not (Is-Listening 5195)) { throw 'Occupied default port was lost' }
  }

  Phase 'first-project' {
    $listed = @(& $arpe list | Where-Object { $_ })
    if ($LASTEXITCODE -ne 0 -or $listed.Count -ne 0) { throw 'Expected an empty project list' }
    & $arpe new demo 'A small demo of the RPM board'
    if ($LASTEXITCODE -ne 0) { throw 'arpe new demo failed' }
    Assert-Project 'demo'
    Log "FIRST_PROJECT elapsed=$(Seconds $watch)s (guest worker clock)"
  }

  Phase 'harness' {
    $jsxPkg = Join-Path $boardDir 'node_modules\jsx-ai\package.json'
    if (-not (Test-Path -LiteralPath $jsxPkg)) { throw 'jsx-ai not installed next to board' }
    $jsxVersion = (Get-Content -Raw -LiteralPath $jsxPkg | ConvertFrom-Json).version
    if ($jsxVersion -notmatch '^0\.23\.') { throw "Unexpected jsx-ai version $jsxVersion" }
    $rtargs = @($settings.runtimeArgs)
    Push-Location $boardDir
    try {
      $loaded = & $settings.runtime @rtargs -e "const m=await import('./src/harness/runner.tsx'); console.log(typeof m.runTurn)"
      if ($LASTEXITCODE -ne 0 -or ($loaded | Select-Object -Last 1) -ne 'function') { throw 'Harness did not load with jsx-ai' }
    } finally { Pop-Location }
    Log "INFO jsx-ai=$jsxVersion"
  }

  Phase 'second-project-rpm' {
    & $arpe new demo2 'A small demo'
    if ($LASTEXITCODE -ne 0) { throw 'arpe new demo2 failed' }
    $rtargs = @($settings.runtimeArgs)
    foreach ($name in @('demo','demo2')) {
      & $settings.runtime @rtargs (Join-Path $repo 'tools\rpm-check.ts') (Join-Path $homeDir "rays\$name")
      if ($LASTEXITCODE -ne 0) { throw "RPM check failed: $name" }
    }
  }

  $numericLoopback = (127, 0, 0, 1) -join '.'
  Phase 'board' {
    $page = Web "$base/board"
    if ($page.StatusCode -ne 200 -or $page.Content -notmatch '/board/p/demo"' -or
        $page.Content -notmatch '/board/p/demo2"') { throw 'Board listing missing' }
    if ((Web "http://$($numericLoopback):$port/board").StatusCode -ne 200) { throw 'Numeric loopback failed' }
    $data = Rest "$base/api/board/projects"
    if ((($data.projects.ray | Sort-Object) -join ',') -ne 'demo,demo2') { throw 'Unexpected projects' }
    foreach ($name in @('demo','demo2')) { Assert-Project $name }
  }

  Phase 'scheduled-check' {
    $deadline = [DateTime]::UtcNow.AddSeconds(150)
    do {
      $check = Rest "$base/api/board/project/demo/card?result=1&step=0&view=check"
      if ($check.last.state -eq 'pass') { break }
      Start-Sleep -Seconds 5
    } while ([DateTime]::UtcNow -lt $deadline)
    if ($check.last.state -ne 'pass') { throw 'Demo check did not pass' }
  }

  Phase 'sharing' {
    $script:sharePort = Free-Port
    & $arpe share start $sharePort
    if ($LASTEXITCODE -ne 0) { throw 'Sharing start failed' }
    $shareBase = "http://$($numericLoopback):$sharePort"
    if ((Web "$base/board/sharing").StatusCode -ne 200) { throw 'Sharing page failed' }
    # Windows PowerShell 5.1 throws on 404. Only that HTTP status is accepted.
    $statusCode = 0
    try { $statusCode = [int](Web "$shareBase/api/board").StatusCode }
    catch {
      if (-not $_.Exception.Response) { throw }
      $statusCode = [int]$_.Exception.Response.StatusCode
    }
    if ($statusCode -ne 404) { throw "Owner API returned $statusCode instead of 404" }
    $invite = (& $arpe share demo Guest viewer 1 | Select-Object -Last 1)
    if ($LASTEXITCODE -ne 0 -or $invite -notmatch '/join#demo/([A-Za-z0-9_-]{43})$') { throw 'Invite failed' }
    $inviteToken = $Matches[1]
    $shared = Invoke-RestMethod -UseBasicParsing -Uri "$shareBase/c/demo/api" -TimeoutSec 10 -Headers @{ Authorization = "Bearer $inviteToken" }
    if ($shared.ray -ne 'demo' -or $shared.role -ne 'viewer') { throw 'Invite scope failed' }
  }

  Phase 'uninstall' {
    Install-Run @('-Uninstall','-Purge')
    Assert-PortClosed $port
    Assert-PortClosed $sharePort
    if (Test-Path -LiteralPath $managed) { throw 'Managed directory remains' }
    if (Test-Path -LiteralPath (Join-Path $homeDir 'rays')) { throw 'Project root remains after purge' }
    if (Test-Path -LiteralPath $arpe) { throw 'arpe wrapper remains' }
    if (User-PathHasBin) { throw 'User PATH entry remains' }
    if ($request.occupiedPort -and -not (Is-Listening 5195)) { throw 'Uninstall disturbed the occupied default port' }
  }
  Phase 'repeat-uninstall' {
    # Simulate a stale PATH entry after the managed directory has been removed.
    $saved = [Environment]::GetEnvironmentVariable('Path','User')
    [Environment]::SetEnvironmentVariable('Path',("$bin;$saved"),'User')
    Install-Run @('-Uninstall')
    if (User-PathHasBin) { throw 'Stale user PATH entry remains after repeat uninstall' }
    foreach ($entry in @($originalUserPath -split ';' | Where-Object { $_ })) {
      if (([Environment]::GetEnvironmentVariable('Path','User') -split ';') -notcontains $entry) {
        throw "Unrelated user PATH entry lost: $entry"
      }
    }
  }
  Phase 'cleanup' {
    if ($conflict) { $conflict.Stop() }
    Remove-Item -LiteralPath $work -Recurse -Force
    if ($request.unicodeHome) {
      if (@(Get-ChildItem -LiteralPath $homeDir -Force).Count -ne 0) { throw 'Test HOME not empty after purge' }
      Remove-Item -LiteralPath $homeDir -Force
    }
  }
  $exitCode = 0
} catch {
  Write-Output ('ERROR: ' + $_.Exception.Message)
} finally {
  if ($conflict) { $conflict.Stop() }
  # On failure do not run a second unbounded installer. The guest is disposable.
}
exit $exitCode
