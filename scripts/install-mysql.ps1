# MySQL 8.4 를 윈도우 서비스로 설치한다 — /start 가 이 PC 에 MySQL 이 없을 때 부른다 (Docker 대신).
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/install-mysql.ps1
#
# - 운영(RDS) · CI 와 같은 MySQL 8 — winget 의 Oracle.MySQL 을 받고, 데이터 폴더를 만들어 서비스(MySQL84)로 띄운다
# - 관리자 권한이 필요해서 스스로 한 번 올려 다시 돈다 (확인 창 "예" 한 번). 재부팅해도 서비스가 알아서 켜진다
# - root 비밀번호 · 포트는 backend/.env 의 local_mysql_password · mysql_port (없으면 .env.example). 화면 · 로그에 찍지 않는다
# - 이미 MySQL · MariaDB 서비스가 있거나, 포트가 쓰이고 있거나, 디스크가 모자라면 아무것도 설치하지 않는다
#
# 마지막 줄이 결과다: OK · EXISTS · PORT_BUSY · NO_SPACE · FAILED (/start 가 이걸 보고 다음을 정한다)

param([switch]$Elevated, [string]$ResultFile)

[Console]::OutputEncoding = [Text.Encoding]::UTF8

# 네이티브 명령(mysqld · mysql)이 stderr 에 쓰는 안내를 PowerShell 5.1 이 오류로 잡지 않게 — 멈춰야 할 곳은 -ErrorAction Stop
$ErrorActionPreference = 'Continue'
$Root = Split-Path -Parent $PSScriptRoot
$ServiceName = 'MySQL84'
$MinFreeGB = 2

function Read-EnvValue([string]$Key, [string]$Default) {
  foreach ($name in 'backend\.env', 'backend\.env.example') {
    $file = Join-Path $Root $name
    if (-not (Test-Path $file)) { continue }
    foreach ($line in Get-Content -LiteralPath $file -Encoding UTF8) {
      if ($line -match "^\s*$Key\s*=(.*)$") { return $Matches[1].Trim().Trim('"').Trim("'") }
    }
  }
  return $Default
}

function Finish([string]$Code, [string]$Message) {
  $line = "$Code $Message"
  if ($ResultFile) { Set-Content -LiteralPath $ResultFile -Value $line -Encoding UTF8 }
  Write-Output $line
  exit 0
}

$Port = [int](Read-EnvValue 'mysql_port' '3306')

# ── 설치하지 않는 경우 ─────────────────────────────────────
$existing = Get-Service -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^(MySQL|MariaDB)' }
if ($existing) {
  Finish 'EXISTS' ("이미 있다 - " + (($existing | ForEach-Object { "$($_.Name)($($_.Status))" }) -join ', '))
}
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
  Finish 'PORT_BUSY' "포트 $Port 를 다른 프로그램이 쓰고 있다"
}
$freeGB = (Get-PSDrive -Name ($env:SystemDrive.TrimEnd(':'))).Free / 1GB
if ($freeGB -lt $MinFreeGB) {
  Finish 'NO_SPACE' ("시스템 드라이브 여유 {0:N1}GB - {1}GB 넘게 필요" -f $freeGB, $MinFreeGB)
}

# ── 관리자 권한으로 한 번 올려 다시 돈다 ─────────────────────
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  if ($Elevated) { Finish 'FAILED' '관리자 권한을 얻지 못했다' }
  $result = Join-Path $env:TEMP ("install-mysql-{0}.txt" -f [guid]::NewGuid())
  try {
    $p = Start-Process powershell.exe -Verb RunAs -Wait -PassThru -WindowStyle Hidden -WorkingDirectory $env:USERPROFILE `
      -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", '-Elevated', '-ResultFile', "`"$result`""
  } catch {
    Finish 'FAILED' '확인 창에서 "예" 를 누르지 않았다'
  }
  if (Test-Path $result) {
    $line = Get-Content -LiteralPath $result -Encoding UTF8 -Raw
    Remove-Item -LiteralPath $result -ErrorAction SilentlyContinue
    Write-Output $line.Trim()
  } else {
    Write-Output "FAILED 관리자 창이 결과 없이 끝났다 (종료 코드 $($p.ExitCode))"
  }
  exit 0
}

# ── 여기부터 관리자 ────────────────────────────────────────
try {
  $mysqld = Get-ChildItem "$env:ProgramFiles\MySQL\MySQL Server 8.4\bin\mysqld.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $mysqld) {
    & winget install --id Oracle.MySQL -e --silent --accept-package-agreements --accept-source-agreements | Out-Null
    $mysqld = Get-ChildItem "$env:ProgramFiles\MySQL\MySQL Server 8.4\bin\mysqld.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
  }
  if (-not $mysqld) { Finish 'FAILED' 'winget 으로 MySQL 8.4 를 받지 못했다' }

  # 설치 프로그램이 서비스를 만들었으면 그걸 쓴다 (비밀번호는 아래에서 맞춘다)
  $svc = Get-Service -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^MySQL' } | Select-Object -First 1
  $bin = $mysqld.DirectoryName
  if (-not $svc) {
    $home84 = Join-Path $env:ProgramData 'MySQL\MySQL Server 8.4'
    $data = Join-Path $home84 'Data'
    $ini = Join-Path $home84 'my.ini'
    New-Item -ItemType Directory -Force -Path $home84 | Out-Null
    $baseDir = (Split-Path -Parent $bin) -replace '\\', '/'
    $dataDir = $data -replace '\\', '/'
    # 기본 문자셋 utf8mb4 (MySQL 8 기본) · 이 PC 에서만 (127.0.0.1)
    Set-Content -LiteralPath $ini -Encoding ASCII -Value @(
      '[mysqld]', "basedir=$baseDir", "datadir=$dataDir", "port=$Port", 'bind-address=127.0.0.1'
    )
    if (-not (Test-Path $data)) {
      & "$bin\mysqld.exe" "--defaults-file=$ini" --initialize-insecure --console 2>&1 | Out-Null
      if (-not (Test-Path (Join-Path $data 'mysql.ibd'))) { Finish 'FAILED' '데이터 폴더를 만들지 못했다 (mysqld --initialize)' }
    }
    & "$bin\mysqld.exe" --install $ServiceName "--defaults-file=$ini" 2>&1 | Out-Null
    $svc = Get-Service -Name $ServiceName -ErrorAction Stop
  }
  if ($svc.Status -ne 'Running') { Start-Service -Name $svc.Name -ErrorAction Stop }
  Set-Service -Name $svc.Name -StartupType Automatic -ErrorAction Stop

  # root 비밀번호를 .env 값으로 (처음 만든 데이터 폴더는 비밀번호가 없다)
  $password = Read-EnvValue 'local_mysql_password' ''
  if ($password) {
    $sql = "ALTER USER 'root'@'localhost' IDENTIFIED BY '{0}';" -f ($password -replace "'", "''")
    $deadline = (Get-Date).AddSeconds(30)
    do {
      & "$bin\mysql.exe" -u root --skip-password -h 127.0.0.1 -P $Port -e $sql 2>$null
      if ($LASTEXITCODE -eq 0) { break }
      Start-Sleep -Seconds 2
    } while ((Get-Date) -lt $deadline)
    if ($LASTEXITCODE -ne 0) { Finish 'FAILED' "서비스 $($svc.Name) 는 떴지만 root 비밀번호를 정하지 못했다 (이미 비밀번호가 있는 MySQL 일 수 있다)" }
  }
  Finish 'OK' "MySQL 8.4 - 서비스 $($svc.Name) - 포트 $Port"
} catch {
  Finish 'FAILED' $_.Exception.Message
}
