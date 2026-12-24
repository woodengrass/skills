param([switch]$Link)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$configHome = if ($env:XDG_CONFIG_HOME) { $env:XDG_CONFIG_HOME } else { Join-Path $env:USERPROFILE '.config' }
$dataHome = if ($env:XDG_DATA_HOME) { $env:XDG_DATA_HOME } else { Join-Path $env:USERPROFILE '.local\share' }
$target = if ($env:OPENCODE_CONFIG_DIR) { $env:OPENCODE_CONFIG_DIR } else { Join-Path $configHome 'opencode' }
$backup = "$target.backup-$(Get-Date -Format yyyyMMddHHmmssfff)"
$versionFile = Join-Path $target '.setup-version'
$base = Join-Path $dataHome 'opencode-setup\base'

function Say($Message) { Write-Output "`n==> $Message" }

function Move-ToBackup($Name) {
    $from = Join-Path $target $Name
    $to = Join-Path $backup $Name
    New-Item -ItemType Directory -Force (Split-Path -Parent $to) | Out-Null
    Move-Item -LiteralPath $from -Destination $to
}

if (!(Test-Path (Join-Path $repo 'skill') -PathType Container) -or
    !(Test-Path (Join-Path $PSScriptRoot 'agents') -PathType Container)) {
    throw "找不到 $repo\skill 或 $repo\opencode，請從 repo 裡執行。"
}

Say '檢查必要工具'
$missing = @('git', 'node', 'npm.cmd', 'npx.cmd' | Where-Object { !(Get-Command $_ -CommandType Application -ErrorAction SilentlyContinue) })
$bunCommand = Get-Command bun -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
$bun = if ($bunCommand) { $bunCommand.Source } else { Join-Path $env:USERPROFILE '.bun\bin\bun.exe' }
if (!(Test-Path -LiteralPath $bun -PathType Leaf)) { $missing += 'bun' }
if ($missing.Count) {
    throw "缺少：$($missing -join ' ')。請安裝 Git for Windows、Node.js LTS 或 Bun，再開新的 PowerShell。"
}

Say 'OpenCode V2'
$openCode = Get-Command opencode -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if (!$openCode) {
    & npm.cmd install -g --allow-scripts=@opencode/cli @opencode/cli
    if ($LASTEXITCODE -ne 0) { throw '安裝 OpenCode V2 失敗。' }
    $prefix = (& npm.cmd prefix -g | Select-Object -Last 1).Trim()
    if (($env:Path -split ';') -notcontains $prefix) { $env:Path = "$prefix;$env:Path" }
    $openCode = Get-Command opencode -CommandType Application -ErrorAction Stop | Select-Object -First 1
}
$openCode = $openCode.Source
$current = ((& $openCode --version) -join "`n").Trim()
if ($LASTEXITCODE -ne 0 -or $current -notmatch '(?m)^\D*(\d+)\.') { throw "無法讀取 OpenCode 版本：$current" }
if ([int]$Matches[1] -lt 2) {
    throw "這台裝的是 OpenCode V1（$current）。這套設定只支援 V2。要換成 V2，請先執行 npm.cmd uninstall -g opencode-ai；不要用 opencode uninstall，以免刪除對話和設定。"
}
Write-Output "已安裝：$current，不更動版本"

Say 'Claude Code（lead 透過它執行）'
$claude = if ($env:OPENCODE_CLAUDE_PATH) { $env:OPENCODE_CLAUDE_PATH } else { Join-Path $env:USERPROFILE '.local\bin\claude.exe' }
if (!(Test-Path -LiteralPath $claude -PathType Leaf)) {
    if ($env:OPENCODE_CLAUDE_PATH) { throw "找不到 OPENCODE_CLAUDE_PATH 指定的 Claude Code：$claude" }
    $claudeInstaller = Join-Path ([IO.Path]::GetTempPath()) "claude-install-$([guid]::NewGuid()).ps1"
    try {
        Invoke-WebRequest -UseBasicParsing -Uri 'https://claude.ai/install.ps1' -OutFile $claudeInstaller
        & (Join-Path $PSHOME 'powershell.exe') -NoProfile -ExecutionPolicy Bypass -File $claudeInstaller
        if ($LASTEXITCODE -ne 0) { throw "安裝 Claude Code 失敗（結束碼：$LASTEXITCODE）。" }
    } finally {
        if (Test-Path -LiteralPath $claudeInstaller) { Remove-Item -LiteralPath $claudeInstaller }
    }
    if (!(Test-Path -LiteralPath $claude -PathType Leaf)) { throw "安裝 Claude Code 失敗：找不到 $claude。" }
}
$claudeVersion = (& $claude --version) -join "`n"
Write-Output "已安裝：$claudeVersion"
if ($claudeVersion -match '\b(\d+\.\d+\.\d+)' -and [version]$Matches[1] -lt [version]'2.1.248') {
    Write-Warning "lead 需要 Claude Code 2.1.248 或更新版本。請自行執行 & '$claude' update；這次沒有更新 Claude Code。"
}

$plugins = @(Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'plugins') -Directory)
New-Item -ItemType Directory -Force (Join-Path $target 'plugins') | Out-Null
$changed = $false
if ($Link) {
    Say "連結 $target 到這個 repo"
    $links = [ordered]@{}
    foreach ($name in 'agents', 'roles', 'scripts', 'opencode.jsonc', 'tui.json', 'AGENTS.md') {
        $links[$name] = Join-Path $PSScriptRoot $name
    }
    foreach ($dir in $plugins) { $links["plugins\$($dir.Name)"] = $dir.FullName }
    $links['skills'] = Join-Path $repo 'skill'
    foreach ($entry in $links.GetEnumerator()) {
        $dest = Join-Path $target $entry.Key
        $old = Get-Item -LiteralPath $dest -Force -ErrorAction SilentlyContinue
        if ($old -and $old.LinkType -eq 'SymbolicLink' -and $old.Target -eq $entry.Value) {
            Write-Output "已連結：$($entry.Key)"
            continue
        }
        if ($old) { Move-ToBackup $entry.Key }
        try {
            New-Item -ItemType SymbolicLink -Path $dest -Value $entry.Value | Out-Null
        } catch {
            if ($old) { Move-Item -LiteralPath (Join-Path $backup $entry.Key) -Destination $dest }
            throw
        }
        if ($old) { Write-Output "原本的 $($entry.Key) 移到 $(Join-Path $backup $entry.Key)" }
        Write-Output "連結：$($entry.Key) -> $($entry.Value)"
        $changed = $true
    }
    $version = "link $repo"
} else {
    Say "複製設定到 $target（保留你在那裡改過的檔案）"
    $syncArgs = @('--repo', $repo, '--target', $target, '--base', $base, '--backup', $backup)
    if ((Test-Path -LiteralPath $versionFile) -and !(Test-Path -LiteralPath $base -PathType Container)) {
        $syncArgs += '--keep-unknown'
    }
    $outputEncoding = [Console]::OutputEncoding
    try {
        [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
        $events = & $bun (Join-Path $PSScriptRoot 'installer\sync.ts') @syncArgs
    } finally { [Console]::OutputEncoding = $outputEncoding }
    if ($LASTEXITCODE -ne 0) { throw '複製設定失敗。' }
    $events
    if (Test-Path -LiteralPath $backup) { Write-Output "備份資料夾：$backup" }
    $version = if (Test-Path -LiteralPath (Join-Path $repo '.git')) { & git -C $repo rev-parse --verify HEAD } else { 'unknown' }
    if ($LASTEXITCODE -ne 0) { $version = 'unknown' }
}
$versionChanged = !(Test-Path -LiteralPath $versionFile) -or [IO.File]::ReadAllText($versionFile).Trim() -ne $version
$changed = $changed -or $versionChanged
if (Get-Item -LiteralPath (Join-Path $target 'opencode.json') -Force -ErrorAction SilentlyContinue) {
    Move-ToBackup 'opencode.json'
    Write-Output "舊的 opencode.json 移到 $backup\opencode.json（OpenCode 會把它和 opencode.jsonc 合併）"
    $changed = $true
}

Say '不屬於這套設定的外掛'
$others = 0
foreach ($item in Get-ChildItem -LiteralPath (Join-Path $target 'plugins') -Force) {
    if ($plugins.Name -contains $item.Name) { continue }
    $files = if ($item.PSIsContainer) {
        Get-ChildItem -LiteralPath $item.FullName -Recurse -File | Where-Object { $_.FullName -notmatch '[\\/]node_modules[\\/]' }
    } else { $item }
    $kind = '看不出版本'
    foreach ($file in $files) {
        if (Select-String -LiteralPath $file.FullName -SimpleMatch '@opencode/plugin' -Quiet) {
            $kind = 'V2 外掛'
            break
        }
        if (Select-String -LiteralPath $file.FullName -SimpleMatch '@opencode-ai/plugin' -Quiet) { $kind = 'V1 外掛，V2 不支援' }
    }
    Write-Output "plugins/$($item.Name)：$kind"
    $others++
}
foreach ($old in (Join-Path $backup 'opencode.json'), (Join-Path $target 'package.json')) {
    if (!(Test-Path -LiteralPath $old -PathType Leaf)) { continue }
    try { $json = Get-Content -LiteralPath $old -Raw -Encoding UTF8 | ConvertFrom-Json } catch { continue }
    $listed = @(
        foreach ($key in 'plugin', 'plugins') {
            foreach ($item in $json.$key) {
                if ($item -is [string]) { "  ${key}: $item" }
                else { "  ${key}: $(ConvertTo-Json -InputObject $item -Compress)" }
            }
        }
        foreach ($dep in $json.dependencies.PSObject.Properties) { "  dependency: $($dep.Name)" }
    )
    if ($listed.Count) {
        Write-Output "$old 裡列的："
        $listed
        $others++
    }
}
if (!$others) { Write-Output '沒有' }

Say 'PATH'
$claudeBin = Split-Path -Parent $claude
if (($env:Path -split ';').TrimEnd('\') -contains $claudeBin.TrimEnd('\')) {
    Write-Output "PATH 已包含 $claudeBin"
} else {
    # Preserve expandable registry entries such as %USERPROFILE% verbatim.
    $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
    try {
        $userPath = $key.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
        $kind = if ($key.GetValueNames() -contains 'Path') { $key.GetValueKind('Path') } else { 'ExpandString' }
        if (([Environment]::ExpandEnvironmentVariables($userPath) -split ';').TrimEnd('\') -notcontains $claudeBin.TrimEnd('\')) {
            $key.SetValue('Path', "$userPath;$claudeBin".TrimStart(';'), $kind)
        }
    } finally {
        $key.Dispose()
    }
    $env:Path = "$claudeBin;$env:Path"
    Write-Output "使用者 PATH 已包含 $claudeBin（新開的終端機才會生效）"
}

Say '背景服務'
function Invoke-ServiceStart($Action) {
    # A service launched on the caller's pipes can keep them open after the installer exits.
    $process = Start-Process -FilePath $openCode -ArgumentList 'service', $Action -WindowStyle Hidden -PassThru
    # Wait for the CLI, not the background service it spawned.
    $process.WaitForExit()
    $process.ExitCode
}

$configuredClaude = ((& $openCode service get env OPENCODE_CLAUDE_PATH) -join "`n").Trim()
if ($LASTEXITCODE -ne 0) { throw '無法讀取背景服務的 OPENCODE_CLAUDE_PATH。' }
if ($configuredClaude -ne $claude) {
    & $openCode service set env OPENCODE_CLAUDE_PATH $claude
    if ($LASTEXITCODE -ne 0) { throw '無法設定背景服務的 OPENCODE_CLAUDE_PATH。' }
    $changed = $true
}
if ($changed -and (Invoke-ServiceStart restart) -ne 0) {
    if ((Invoke-ServiceStart start) -ne 0) { throw 'OpenCode 背景服務重啟及啟動都失敗。' }
}
$status = ((& $openCode service status) -join "`n").Trim()
if (!$changed -and $LASTEXITCODE -eq 0 -and $status -eq 'stopped') {
    if ((Invoke-ServiceStart start) -ne 0) { throw 'OpenCode 背景服務啟動失敗。' }
    $status = ((& $openCode service status) -join "`n").Trim()
}
if ($LASTEXITCODE -ne 0 -or !$status -or $status -eq 'stopped') {
    throw "OpenCode 背景服務未能啟動（狀態：$status）。"
}
$status

Say '外掛自我檢查'
foreach ($name in @(foreach ($dir in $plugins) { "plugins/$($dir.Name)" }) + @('scripts')) {
    $path = Join-Path $target $name
    if (!(Test-Path -LiteralPath $path -PathType Container)) {
        Write-Output "略過：$name（目錄已移除或不存在）"
        continue
    }
    Push-Location -LiteralPath $path
    try {
        # Windows PowerShell turns redirected native stderr (Bun's test summary) into error records.
        $ErrorActionPreference = 'Continue'
        & $bun test *> $null
        $passed = $LASTEXITCODE -eq 0
    } finally {
        $ErrorActionPreference = 'Stop'
        Pop-Location
    }
    if ($passed) { Write-Output "通過：$name" }
    else { Write-Output "失敗：$name（在 $path 執行 bun test 看細節）" }
}

Say 'MCP 狀態'
Push-Location -LiteralPath $env:USERPROFILE
try {
    for ($attempt = 0; $attempt -lt 10; $attempt++) {
        $listing = (& $openCode mcp list) -join "`n"
        if ($listing -and $listing -notmatch 'No MCP servers configured|(?m)\s+pending$') { break }
        if ($attempt -lt 9) { Start-Sleep -Seconds 3 }
    }
} finally { Pop-Location }
$listing

if ($versionChanged) { [IO.File]::WriteAllText($versionFile, "$version`n") }

Say '還需要你手動做的事'
Write-Output @'
1. 登入 Claude Code：              claude.exe auth login
2. 連接 OpenCode 的 Claude Agent：  opencode.cmd auth login claude-agent（未連接時，lead 會改用其他模型）
3. 登入 OpenAI（ChatGPT 訂閱）：     opencode.cmd auth login openai
4. 登入 OpenCode Go：               opencode.cmd auth login opencode-go
5. 只屬於這台電腦的 MCP（例如 JetBrains），寫成 ~/.config/opencode/plugins/ 下的本機外掛，見 opencode/README.md。
6. 想讓某個專案在 agent 收尾時自動跑 check，見 opencode/README.md 的「check-loop」。
7. 之後要更新：& ([scriptblock]::Create([Text.Encoding]::UTF8.GetString((Invoke-WebRequest -UseBasicParsing 'https://raw.githubusercontent.com/woodengrass/skills/main/opencode/update.ps1').RawContentStream.ToArray()).TrimStart([char]0xFEFF)))
'@
