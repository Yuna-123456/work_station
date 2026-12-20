#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""每日定时同步管理：注册 / 查看 / 移除 Windows 计划任务。

用法：
  python scripts/daily_sync.py install          # 注册每天 21:00 自动拉取飞书数据
  python scripts/daily_sync.py install --at 21:30
  python scripts/daily_sync.py status           # 查看任务状态（JSON）
  python scripts/daily_sync.py run              # 立刻触发一次计划任务（验证用）
  python scripts/daily_sync.py uninstall        # 移除定时任务

说明：
  - 计划任务以当前 Windows 用户身份、仅在用户登录时运行（lark-cli 登录态在用户目录下）；
  - 用 pythonw.exe 运行，不弹黑框；每次执行结果追加到 logs/sync.log；
  - 依赖本机已安装 PowerShell（Windows 10/11 自带 ScheduledTasks 模块）。
"""
import argparse
import base64
import json
import os
import subprocess
import sys

TASK_NAME = 'WorkStationFeishuSync'
TASK_DESC = '投放数据中枢：每天定时从飞书拉取投放数据到云端快照'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SYNC_SCRIPT = os.path.join(ROOT, 'scripts', 'sync_feishu.py')
DEFAULT_AT = '21:00'


def _ps_quote(value):
    return str(value).replace("'", "''")


def _run_ps(script, timeout=40):
    encoded = base64.b64encode(script.encode('utf-16-le')).decode('ascii')
    proc = subprocess.run(
        ['powershell', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=timeout,
    )
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or 'PowerShell 执行失败').strip()
        raise RuntimeError(detail[-500:])
    return (proc.stdout or '').strip()


def _python_for_task():
    """优先用 pythonw.exe：计划任务运行时不弹控制台窗口。"""
    exe = sys.executable
    candidate = os.path.join(os.path.dirname(exe), 'pythonw.exe')
    return candidate if os.path.isfile(candidate) else exe


def install(at=DEFAULT_AT):
    if not os.path.isfile(SYNC_SCRIPT):
        raise RuntimeError('找不到同步脚本：' + SYNC_SCRIPT)
    exe = _python_for_task()
    argument = f'"{SYNC_SCRIPT}" --trigger auto'
    script = f"""
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
$action = New-ScheduledTaskAction -Execute '{_ps_quote(exe)}' -Argument '{_ps_quote(argument)}' -WorkingDirectory '{_ps_quote(ROOT)}'
$trigger = New-ScheduledTaskTrigger -Daily -At '{_ps_quote(at)}'
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName '{TASK_NAME}' -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description '{TASK_DESC}' -Force | Out-Null
"""
    _run_ps(script)
    return get_status()


def uninstall():
    script = f"""
$ErrorActionPreference = 'Stop'
$t = Get-ScheduledTask -TaskName '{TASK_NAME}' -ErrorAction SilentlyContinue
if ($null -ne $t) {{ Unregister-ScheduledTask -TaskName '{TASK_NAME}' -Confirm:$false }}
"""
    _run_ps(script)
    return get_status()


def run_now():
    _run_ps(f"Start-ScheduledTask -TaskName '{TASK_NAME}'")
    return get_status()


def get_status():
    script = f"""
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$t = Get-ScheduledTask -TaskName '{TASK_NAME}' -ErrorAction SilentlyContinue
if ($null -eq $t) {{ Write-Output '{{"installed":false}}'; exit 0 }}
$i = $t | Get-ScheduledTaskInfo
$at = ''
if ($t.Triggers -and $t.Triggers[0].StartBoundary) {{
  try {{ $at = ([datetime]$t.Triggers[0].StartBoundary).ToString('HH:mm') }} catch {{}}
}}
$next = ''
if ($i.NextRunTime -and $i.NextRunTime.Year -gt 2000) {{ $next = $i.NextRunTime.ToString('yyyy-MM-dd HH:mm') }}
$last = ''
if ($i.LastRunTime -and $i.LastRunTime.Year -gt 2000) {{ $last = $i.LastRunTime.ToString('yyyy-MM-dd HH:mm') }}
$act = $t.Actions | Select-Object -First 1
$obj = [ordered]@{{
  ok = $true
  installed = $true
  task = '{TASK_NAME}'
  state = [string]$t.State
  at = $at
  nextRun = $next
  lastRun = $last
  lastResult = [int]$i.LastTaskResult
  execute = if ($act) {{ [string]$act.Execute }} else {{ '' }}
}}
$obj | ConvertTo-Json -Compress
"""
    raw = _run_ps(script)
    lines = [x for x in raw.splitlines() if x.strip()]
    data = json.loads(lines[-1]) if lines else {'installed': False}
    data.setdefault('ok', True)
    return data


def main():
    parser = argparse.ArgumentParser(description='每日定时同步飞书数据（Windows 计划任务）')
    parser.add_argument('action', choices=['install', 'uninstall', 'status', 'run'], nargs='?', default='status')
    parser.add_argument('--at', default=DEFAULT_AT, help='每天执行时间，格式 HH:MM，默认 21:00')
    args = parser.parse_args()
    try:
        if args.action == 'install':
            st = install(args.at)
            nxt = st.get('nextRun') or '待系统排期'
            print(f'已注册计划任务 {TASK_NAME}：每天 {args.at} 自动同步（下次运行 {nxt}）')
        elif args.action == 'uninstall':
            st = uninstall()
            print('已移除计划任务' if not st.get('installed') else '未移除成功，请重试')
        elif args.action == 'run':
            st = run_now()
            print('已触发一次计划任务，可用 status 查看结果（日志见 logs/sync.log）')
        else:
            print(json.dumps(get_status(), ensure_ascii=False, indent=2))
    except Exception as e:  # noqa: BLE001
        print('操作失败：' + str(e), file=sys.stderr)
        sys.exit(1)


if __name__ == '__main__':
    main()
