# 내 PC 사무실 설치 · 건물 연결 (Windows PowerShell)
# 건물(같이 쓰는 사무실 서버)이 '내 PC 연결' 창의 코드를 넣어 내려준다 — 사람은 한 줄만 붙여 넣는다:
#   irm <건물 주소>/i/<코드> | iex
# 1) git · Node.js LTS 는 winget 으로, Claude Code 는 공식 설치기로 (있으면 건너뛴다)
# 2) 템플릿을 받는다 — 건물이 내려주는 압축본(저장소가 프라이빗이어도), 건물이 git 주소를 주면 clone (이미 받은 폴더면 그대로)
# 3) 받은 폴더 잠금(.claude/hooks/lock.json)을 뺀다 — 건물에서 대표가 승인한 사람의 PC 다
# 4) 이 PC 사무실을 켜고 건물에 붙인다 (scripts/office.mjs connect)
# 5) Claude Code 로그인이 안 돼 있으면 새 창에서 로그인 — 사무실 직원은 이 PC 의 Claude Code 로그인으로 일한다
# iex 로 도니 exit 를 쓰지 않는다 (사람의 PowerShell 창이 닫힌다) — 막히면 throw 하고 아래 catch 가 알린다
$ErrorActionPreference = 'Stop'
$Hub = '__HUB__'
$Code = '__CODE__'
$Template = '__TEMPLATE__'
$Name = '__DIR__'
$Dir = if ([IO.Path]::IsPathRooted($Name)) { $Name } else { Join-Path ([Environment]::GetFolderPath('Desktop')) $Name }

function Say($text) { Write-Host "`n> $text" -ForegroundColor Cyan }
function Have($cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }
function Reload-Path {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') + ";$env:USERPROFILE\.local\bin"
}
function Install-Winget($id, $label) {
  Say "$label 설치 (처음 한 번, 몇 분 걸려요)"
  winget install --id $id -e --silent --accept-package-agreements --accept-source-agreements | Out-Host
  Reload-Path
}

try {
  if ((-not (Have git)) -or (-not (Have node))) {
    if (-not (Have winget)) { throw 'winget 이 없어요. Microsoft Store 에서 "앱 설치 관리자" 를 설치한 뒤 다시 붙여 넣어 주세요' }
    if (-not (Have git)) { Install-Winget 'Git.Git' 'git' }
    if (-not (Have node)) { Install-Winget 'OpenJS.NodeJS.LTS' 'Node.js' }
  }
  if (-not (Have git)) { throw 'git 을 찾지 못했어요. PowerShell 을 새로 열고 다시 붙여 넣어 주세요' }
  if (-not (Have node)) { throw 'Node.js 를 찾지 못했어요. PowerShell 을 새로 열고 다시 붙여 넣어 주세요' }
  if (-not (Have claude)) {
    Say 'Claude Code 설치 (공식 설치기)'
    Invoke-RestMethod https://claude.ai/install.ps1 | Invoke-Expression
    Reload-Path
  }

  if (Test-Path (Join-Path $Dir 'scripts\office.mjs')) {
    Say "이미 받은 폴더 - $Dir"
  } elseif ($Template) { # 건물이 git 저장소 주소를 주면 (공개 저장소)
    Say "템플릿 받기 -> $Dir"
    git clone --depth 1 $Template $Dir
    if ($LASTEXITCODE -ne 0) { throw '템플릿을 받지 못했어요' }
  } else { # 아니면 건물이 내려주는 압축본 (프라이빗 저장소) — git 기록은 /start 가 새로 만든다
    Say "템플릿 받기 -> $Dir"
    $tgz = Join-Path $env:TEMP "office-template-$Code.tar.gz"
    Invoke-WebRequest "$Hub/t/$Code.tar.gz" -OutFile $tgz -UseBasicParsing
    New-Item -ItemType Directory -Force $Dir | Out-Null
    tar -xzmf $tgz -C $Dir
    $ok = $LASTEXITCODE -eq 0
    Remove-Item $tgz -Force -ErrorAction SilentlyContinue
    if (-not $ok) { throw '템플릿을 풀지 못했어요' }
  }

  # 건물 설치로 받은 폴더라는 표시 — 건물 화면의 "프로젝트 지우기" 는 이 표시가 있는 폴더만 지운다 (원래 있던 폴더를 실수로 지우지 않게)
  $mark = Join-Path $Dir '.claude\autopilot'
  New-Item -ItemType Directory -Force $mark | Out-Null
  Set-Content -LiteralPath (Join-Path $mark 'from-hub') -Value $Hub

  $lock = Join-Path $Dir '.claude\hooks\lock.json'
  if (Test-Path $lock) {
    Remove-Item $lock -Force
    Say '받은 폴더 잠금을 뺐어요 (건물에서 승인받은 PC)'
  }

  Say '내 PC 사무실을 켜고 건물에 붙이기'
  Push-Location $Dir
  try { node scripts/office.mjs connect $Code --hub $Hub } finally { Pop-Location }
  if ($LASTEXITCODE -ne 0) { throw '건물에 붙지 못했어요. 건물에서 새 코드를 받아 다시 붙여 넣어 주세요' }

  if (-not (Test-Path (Join-Path $env:USERPROFILE '.claude\.credentials.json'))) {
    Say 'Claude Code 로그인 - 새 창이 열리면 안내대로 본인 Claude 계정으로 로그인해 주세요'
    Start-Process powershell -WorkingDirectory $Dir -ArgumentList '-NoExit', '-Command', 'claude'
  }
  Write-Host "`n끝 - 건물 화면이 내 PC 사무실로 바뀌어요. 대표 책상에 /start 를 보내면 무엇을 만들지부터 시작해요" -ForegroundColor Green
  Write-Host "내 PC 사무실 폴더: $Dir" -ForegroundColor Green
} catch {
  Write-Host "`n멈췄어요 - $($_.Exception.Message)" -ForegroundColor Red
}
