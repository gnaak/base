# 내 PC 사무실 설치 · 건물 연결 (Windows PowerShell)
# 건물(같이 쓰는 사무실 서버)이 '내 PC 연결' 창의 코드를 넣어 내려준다 — 사람은 한 줄만 붙여 넣는다:
#   irm <건물 주소>/i/<코드> | iex
# 1) git · Node.js LTS 는 winget 으로, Claude Code 는 공식 설치기로 (있으면 건너뛴다)
# 2) 템플릿을 받는다 — 건물이 내려주는 압축본(저장소가 프라이빗이어도), 건물이 git 주소를 주면 clone (이미 받은 폴더면 그대로)
#    GitHub 레포가 주어지면(팀원이 공유 레포를 받을 때) 템플릿 대신 그 레포를 clone 하고, 레포에 없는 .claude(개미 · 스킬 · 훅 — git 밖)만 건물 템플릿에서 입힌다
# 3) 받은 폴더 잠금(.claude/hooks/lock.json)을 뺀다 — 건물에서 여왕개미가 승인한 사람의 PC 다
# 4) 이 PC 사무실을 켜고 건물에 붙인다 (scripts/office.mjs connect)
# 5) Claude Code 로그인이 안 돼 있으면 새 창에서 로그인 — 사무실 직원은 이 PC 의 Claude Code 로그인으로 일한다
# iex 로 도니 exit 를 쓰지 않는다 (사람의 PowerShell 창이 닫힌다) — 막히면 throw 하고 아래 catch 가 알린다
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue' # PowerShell 5.1 의 내려받기 진행 막대는 받기를 몇 배 느리게 한다 — 대신 단계 글로 알린다
$Hub = '__HUB__'
$Code = '__CODE__'
$Template = '__TEMPLATE__'
$Name = '__DIR__'
$Repo = '__REPO__' # GitHub 레포 (주인/이름) — 비면 새 프로젝트(템플릿)
if ($Repo -eq ('__' + 'REPO__')) { $Repo = '' } # 레포 자리를 채우지 않는 옛 건물이 내려줘도 새 프로젝트로
$Dir = if ([IO.Path]::IsPathRooted($Name)) { $Name } else { Join-Path ([Environment]::GetFolderPath('Desktop')) $Name }
$Where = if ([IO.Path]::IsPathRooted($Name)) { $Name } else { "바탕화면\$Name" } # 건물 화면에 보일 자리 (짧게)

# 단계는 하늘색 "> ", 그 단계의 짧은 소식은 회색 — scripts/office.mjs 가 이어 찍는 단계와 같은 모양이다
function Say($text) { Write-Host "`n> $text" -ForegroundColor Cyan }
function Aside($text) { Write-Host "  $text" -ForegroundColor DarkGray }
function Have($cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }
function Reload-Path {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') + ";$env:USERPROFILE\.local\bin"
}
function Install-Winget($id, $label) {
  Aside "$label 들여놓는 중 (처음 한 번, 몇 분 걸려요)"
  Report 'tools' 'doing' "$label 들여놓는 중 (처음 한 번, 몇 분 걸려요)"
  winget install --id $id -e --silent --accept-package-agreements --accept-source-agreements | Out-Host
  Reload-Path
}
# 건물 화면의 '내 PC 연결' 창에도 같은 단계를 보낸다 (tools · claude · template — 나머지는 office.mjs). 못 보내도 설치는 그대로
$Current = '' # 지금 단계 — 막히면 catch 가 이 단계를 실패로 알린다
function Report($step, $state, $note = '') {
  if ($state -eq 'doing') { $script:Current = $step }
  try {
    $json = @{ step = $step; state = $state; note = $note } | ConvertTo-Json -Compress
    Invoke-RestMethod -Method Post -Uri "$Hub/i/$Code/progress" -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($json)) -TimeoutSec 5 | Out-Null
  } catch { }
}

try {
  Write-Host "`n  내 PC 사무실 입주를 시작해요" -ForegroundColor Yellow
  Write-Host '  공구함 챙기기 > Claude Code 모셔 오기 > 사무실 도면 펼치기 > 짐 풀기 > 건물과 잇기' -ForegroundColor DarkGray
  Write-Host '  처음 PC 는 5~10분쯤 걸려요. 끝났다는 초록 글씨가 나올 때까지 이 창을 닫지 말아 주세요' -ForegroundColor DarkGray
  Write-Host "  진행은 건물 화면의 '내 PC 연결' 창에서도 볼 수 있어요" -ForegroundColor DarkGray

  Say '공구함 챙기는 중 (git · Node.js)'
  Report 'tools' 'doing'
  if ((-not (Have git)) -or (-not (Have node))) {
    if (-not (Have winget)) { throw 'winget 이 없어요. Microsoft Store 에서 "앱 설치 관리자" 를 설치한 뒤 다시 붙여 넣어 주세요' }
    if (-not (Have git)) { Install-Winget 'Git.Git' 'git' }
    if (-not (Have node)) { Install-Winget 'OpenJS.NodeJS.LTS' 'Node.js' }
  }
  if (-not (Have git)) { throw 'git 을 찾지 못했어요. PowerShell 을 새로 열고 다시 붙여 넣어 주세요' }
  if (-not (Have node)) { throw 'Node.js 를 찾지 못했어요. PowerShell 을 새로 열고 다시 붙여 넣어 주세요' }
  Aside '공구함 준비 끝'
  Report 'tools' 'done'

  Say 'Claude Code 모셔 오는 중'
  Report 'claude' 'doing'
  if (Have claude) {
    Aside '이미 와 계세요'
    Report 'claude' 'done' '이미 와 계세요'
  } else {
    Invoke-RestMethod https://claude.ai/install.ps1 | Invoke-Expression
    Reload-Path
    Report 'claude' 'done'
  }

  if ($Repo) { # GitHub 레포 받기 — 레포엔 .claude 가 없어(git 밖) 건물 템플릿에서 .claude 만 입힌다. 레포의 파일은 건드리지 않는다
    Say "GitHub 에서 받는 중 ($Repo) -> $Dir"
    Report 'template' 'doing' "$Repo -> $Where"
    if (Test-Path (Join-Path $Dir '.git')) {
      Aside '이미 받은 폴더예요 - 그대로 써요'
    } else {
      if ((Test-Path $Dir) -and (Get-ChildItem -Force $Dir | Select-Object -First 1)) { throw "$Where 폴더가 이미 있어요. 건물에서 폴더 이름을 바꿔 새 줄을 받아 주세요" }
      Aside '처음이면 GitHub 로그인 창이 떠요 - 그 레포에 들어갈 수 있는 계정으로 로그인해 주세요'
      git clone "https://github.com/$Repo.git" $Dir | Out-Host
      if ($LASTEXITCODE -ne 0) { throw "레포를 받지 못했어요 ($Repo) - 주소 · 권한 · GitHub 로그인을 확인해 주세요" }
    }
    Aside '사무실(.claude) 입히는 중'
    $tgz = Join-Path $env:TEMP "office-template-$Code.tar.gz"
    Invoke-WebRequest "$Hub/t/$Code.tar.gz" -OutFile $tgz -UseBasicParsing
    tar -xzmf $tgz -C $Dir .claude
    $ok = $LASTEXITCODE -eq 0
    if ($ok -and -not (Test-Path (Join-Path $Dir 'tools\office\server.mjs'))) { # 사무실이 git 밖인 레포(새 프로젝트) · 사무실로 만든 적 없는 레포 — 사무실 · 안내 페이지도
      tar -xzmf $tgz -C $Dir tools/office scripts/office.mjs scripts/dev.mjs docs/guides
      $ok = $LASTEXITCODE -eq 0
    }
    Remove-Item $tgz -Force -ErrorAction SilentlyContinue
    if (-not $ok) { throw '사무실(.claude)을 입히지 못했어요' }
    # 받아온 프로젝트 표시 — /start 가 git 기록을 끊지 않고 이 PC 준비(도구 · DB)만 한다
    New-Item -ItemType Directory -Force (Join-Path $Dir '.claude\autopilot') | Out-Null
    Set-Content -LiteralPath (Join-Path $Dir '.claude\autopilot\imported') -Value ('{"repo":"' + $Repo + '"}')
  } else {
  Say "사무실 도면 펼치는 중 -> $Dir"
  Report 'template' 'doing' $Where
  $have = Test-Path (Join-Path $Dir 'scripts\office.mjs')
  # 건물 설치로 받았는데 짐(사무실 패키지)을 끝까지 못 푼 폴더 — 창을 닫았거나 끊겼다. 사무실이 한 번도 켜진 적 없으니
  # 도면을 새로 받아 덮는다 (고쳐진 설치 도구가 같이 온다 · 템플릿에 없는 파일은 그대로)
  $broken = $have -and -not $Template -and (Test-Path (Join-Path $Dir '.claude\autopilot\from-hub')) -and -not (Test-Path (Join-Path $Dir 'tools\office\node_modules\.package-lock.json'))
  if ($have -and -not $broken) {
    Aside '이미 받은 폴더예요 - 그대로 써요'
    # 건물 확인 잠금(.claude/hooks/lock.mjs)은 새 것으로 — 여왕개미가 내보낸 PC 를 막는 장치가 예전 폴더에도 들어가게.
    # 건물에서 받은 폴더면 사무실 새 단장까지 (새 직원 · 사무실 그림 · 새 단장 단추 — 만든 앱 코드는 그대로)
    if (-not $Template) {
      $tgz = Join-Path $env:TEMP "office-template-$Code.tar.gz"
      try {
        Invoke-WebRequest "$Hub/t/$Code.tar.gz" -OutFile $tgz -UseBasicParsing
        tar -xzmf $tgz -C $Dir .claude/hooks/lock.mjs 2>$null
        if (Test-Path (Join-Path $Dir '.claude\autopilot\from-hub')) {
          Aside '새 직원 · 사무실 받아 오는 중 (사무실 새 단장)'
          tar -xzmf $tgz -C $Dir scripts/office.mjs 2>$null
          Push-Location $Dir
          try { node scripts/office.mjs refresh --file $tgz --no-restart | Out-Host } finally { Pop-Location }
        }
      } catch { } finally { Remove-Item $tgz -Force -ErrorAction SilentlyContinue }
    }
  } elseif ($Template) { # 건물이 git 저장소 주소를 주면 (공개 저장소)
    git clone --depth 1 $Template $Dir
    if ($LASTEXITCODE -ne 0) { throw '사무실 도면(템플릿)을 받지 못했어요' }
  } else { # 아니면 건물이 내려주는 압축본 (프라이빗 저장소) — git 기록은 /start 가 새로 만든다
    if ($broken) { Aside '지난번에 다 못 푼 폴더예요 - 도면을 새로 받아 덮어요' }
    Aside '건물에서 도면 받는 중'
    $tgz = Join-Path $env:TEMP "office-template-$Code.tar.gz"
    Invoke-WebRequest "$Hub/t/$Code.tar.gz" -OutFile $tgz -UseBasicParsing
    Aside '도면 펼치는 중'
    New-Item -ItemType Directory -Force $Dir | Out-Null
    tar -xzmf $tgz -C $Dir
    $ok = $LASTEXITCODE -eq 0
    Remove-Item $tgz -Force -ErrorAction SilentlyContinue
    if (-not $ok) { throw '사무실 도면(템플릿)을 풀지 못했어요' }
  }
  }

  # 건물 설치로 받은 폴더라는 표시 — 건물 화면의 "프로젝트 지우기" 는 이 표시가 있는 폴더만 지운다 (원래 있던 폴더를 실수로 지우지 않게)
  $mark = Join-Path $Dir '.claude\autopilot'
  New-Item -ItemType Directory -Force $mark | Out-Null
  Set-Content -LiteralPath (Join-Path $mark 'from-hub') -Value $Hub

  $lock = Join-Path $Dir '.claude\hooks\lock.json'
  if (Test-Path $lock) {
    Remove-Item $lock -Force
    Aside '출입문 잠금을 풀었어요 (여왕개미님이 승인한 PC)'
  }
  Report 'template' 'done' $Where

  # 출입증 받기 > 짐 풀기 > 사무실 불 켜기 > 건물과 잇기 는 office.mjs 가 같은 모양으로 이어 찍고 건물에도 알린다
  $Current = ''
  Push-Location $Dir
  try { node scripts/office.mjs connect $Code --hub $Hub } finally { Pop-Location }
  if ($LASTEXITCODE -ne 0) { throw '건물에 붙지 못했어요. 위 글을 여왕개미님께 보여 주고, 건물에서 새 코드를 받아 다시 붙여 넣어 주세요' }

  if (-not (Test-Path (Join-Path $env:USERPROFILE '.claude\.credentials.json'))) {
    Say 'Claude Code 로그인 - 새 창이 열리면 안내대로 본인 Claude 계정으로 로그인해 주세요 (사무실 직원들이 이 계정으로 일해요)'
    Start-Process powershell -WorkingDirectory $Dir -ArgumentList '-NoExit', '-Command', 'claude'
  }
  if ($Repo) { Write-Host "`n입주 완료! 받아온 프로젝트($Repo)예요. 대표 책상에 /start 를 보내면 이 PC 준비(도구 · DB)만 하고, 기획 · 코드는 그대로 이어서 써요" -ForegroundColor Green }
  else { Write-Host "`n입주 완료! 건물 화면이 내 PC 사무실로 바뀌어요. 대표 책상에 /start 를 보내면 무엇을 만들지부터 시작해요" -ForegroundColor Green }
  Write-Host "내 PC 사무실 폴더: $Dir" -ForegroundColor Green
} catch {
  Write-Host "`n멈췄어요 - $($_.Exception.Message)" -ForegroundColor Red
  if ($Current) { Report $Current 'failed' $_.Exception.Message } # connect 단계의 실패는 office.mjs 가 이미 알렸다
}
