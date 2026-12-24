param([switch]$Force)

$ErrorActionPreference = 'Stop'
$repoUrl = if ($env:SKILLS_REPO_URL) { $env:SKILLS_REPO_URL } else { 'https://github.com/woodengrass/skills.git' }
$configHome = if ($env:XDG_CONFIG_HOME) { $env:XDG_CONFIG_HOME } else { Join-Path $env:USERPROFILE '.config' }
$target = if ($env:OPENCODE_CONFIG_DIR) { $env:OPENCODE_CONFIG_DIR } else { Join-Path $configHome 'opencode' }
$versionFile = Join-Path $target '.setup-version'
function Read-SetupVersion($Missing) {
    if (!(Test-Path -LiteralPath $versionFile)) { return $Missing }
    $version = [IO.File]::ReadAllText($versionFile).Trim()
    if (!$version) { return 'unknown' }
    $version
}

$before = Read-SetupVersion 'none'
if ($before.StartsWith('link ')) {
    Write-Output "這台用 -Link 連到 $($before.Substring(5))，更新請在那裡 git pull。"
    return
}

$remote = & git ls-remote $repoUrl refs/heads/main
if ($LASTEXITCODE -ne 0 -or $remote -notmatch '^([0-9a-f]+)\s') { throw "讀不到 $repoUrl 的 main。" }
$latest = $Matches[1]
if ($before -eq $latest -and !$Force) {
    Write-Output "已是最新：$latest"
    return
}

$tmp = Join-Path ([IO.Path]::GetTempPath()) "opencode-setup-$([guid]::NewGuid())"
New-Item -ItemType Directory $tmp | Out-Null
try {
    $clone = Join-Path $tmp 'skills'
    & git clone -q --depth 1 --branch main $repoUrl $clone
    if ($LASTEXITCODE -ne 0) { throw "無法 clone $repoUrl。" }
    & (Join-Path $PSHOME 'powershell.exe') -NoProfile -ExecutionPolicy Bypass -File (Join-Path $clone 'opencode\install.ps1')
    if ($LASTEXITCODE -ne 0) { throw "安裝失敗，未完成更新（結束碼：$LASTEXITCODE）。" }
} finally {
    Remove-Item -LiteralPath $tmp -Recurse -Force
}

$after = Read-SetupVersion 'unknown'
Write-Output "`n==> 更新完成：$before -> $after"
if ($before -notin @('none', 'unknown') -and $before -ne $after) {
    Write-Output "這次的變更：https://github.com/woodengrass/skills/compare/$before...$after"
}
