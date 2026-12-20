#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把飞书「内容营销看板」同步到工作台云数据库快照表。

用法：
  python scripts/sync_feishu.py                       # 全量同步（默认）
  python scripts/sync_feishu.py --mode incremental    # 增量同步（只写当天新增/有变动的记录）
  python scripts/sync_feishu.py --trigger auto        # 定时任务调用（写入日志时标记 auto）
依赖：本机已登录 lark-cli（WorkBuddy 飞书连接器）；仅用 Python 标准库。

定时同步：由 Windows 计划任务每天 21:00 调用本脚本（见 scripts/daily_sync.py），
固定走全量；日志追加到 logs/sync.log；脚本内用文件锁防止与手动「拉取飞书数据」同时写表。

增量同步（--mode incremental，仅手动按钮触发）：
  - 飞书连接器无法按"最后修改时间"筛全表，所以仍需读一遍飞书全表（约 2000 行）；
  - 把飞书每条记录与云端快照按 record_id（source_id）逐条比对：新增的行插入、
    内容有变化的行更新（包括历史记录后来补了播放量/改了标题/完成状态变化）、
    云端多出的行移除；未变化的行不动；
  - 因此"以前的数据有更新"也会被计入当天这次增量变更里；写入量从全量约 2000 行
    降到实际变化的几行，且没有全量清空再写回的空窗。
  - 定时任务保持全量同步，不走增量。

同步语义（2026-12-20 修正）：
  - 是否已发布以飞书「完成情况」勾选为准（True=已发布），不再用"有没有标题"猜；
  - feishu_publish ：所有已完成记录（带发布日期），前端按数据范围卡的时间窗筛选；
  - feishu_schedule：所有未完成记录（带计划日期），前端算"应发未发/逾期"；
  - feishu_sync_meta：同步时间与条数，页面据此显示数据来源。
时间窗不写死在同步脚本里：用户在「我的档案 → 数据范围卡」改默认时间范围后，
页面下一次拉取立即按新范围筛选，无需重新设计同步。
"""
import argparse
import contextlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import date, datetime
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOG_DIR = os.path.join(ROOT, 'logs')
LOG_FILE = os.path.join(LOG_DIR, 'sync.log')
LOCK_FILE = os.path.join(LOG_DIR, 'sync.lock')

BASE_TOKEN = 'CCXYbh7P3aE1m4s53k3c4prUnDK'
TABLE_ID = 'tblzqoCcicnCGp3b'

CLOUD_ENDPOINT = 'https://workbench-ai-44461.app.workbuddy.host'
CLOUD_KEY = 'wbpk_Abo9uVxIBFApiEgC1AnH7Z_0eTg6fR7CHh6Gk0rzrhVqWHrzWi3cDkk'
REST = CLOUD_ENDPOINT + '/.cloud/database/rest'

# 字段比对规格：num 按 4 位小数比较，date 只比 YYYY-MM-DD，其余按去空字符串比较
PUBLISH_SPEC = {
    'supplier': 'text', 'account': 'text', 'platform': 'text', 'title': 'text',
    'fans': 'num', 'cost': 'num', 'play': 'num',
    'like_count': 'num', 'collect_count': 'num', 'comment_count': 'num',
    'publish_date': 'date', 'url': 'text', 'is_hot': 'text',
    'content_type': 'text', 'account_type': 'text', 'topic': 'text',
}
SCHEDULE_SPEC = {
    'supplier': 'text', 'account': 'text', 'platform': 'text',
    'plan_date': 'date', 'cost': 'num',
}
ROW_TABLES = {
    'publish': ('feishu_publish', PUBLISH_SPEC),
    'schedule': ('feishu_schedule', SCHEDULE_SPEC),
}


def lark_env():
    """计划任务运行时没有 WorkBuddy 注入的 PATH，这里补上 lark-cli 与 node 所在目录。"""
    env = os.environ.copy()
    home = os.path.expanduser('~')
    extra = []
    pkgs = os.path.join(home, '.workbuddy', 'binaries', 'node', 'cli-connector-packages')
    if os.path.isdir(pkgs):
        extra.append(pkgs)
    versions = os.path.join(home, '.workbuddy', 'binaries', 'node', 'versions')
    if os.path.isdir(versions):
        found = []
        for name in os.listdir(versions):
            node_exe = os.path.join(versions, name, 'node.exe')
            if os.path.isfile(node_exe):
                found.append((name, os.path.dirname(node_exe)))
        if found:
            found.sort(key=lambda x: [int(p) if p.isdigit() else 0 for p in re.split(r'[.-]', x[0])], reverse=True)
            extra.append(found[0][1])
    if extra:
        env['PATH'] = os.pathsep.join(extra + [env.get('PATH', '')])
    return env


def lark_cmd(args):
    home = os.path.expanduser('~')
    candidates = [
        shutil.which('lark-cli.cmd'),
        shutil.which('lark-cli'),
        os.path.join(home, '.workbuddy', 'binaries', 'node', 'cli-connector-packages', 'lark-cli.cmd'),
    ]
    exe = next((c for c in candidates if c and os.path.exists(c)), None)
    if not exe:
        raise RuntimeError('未找到 lark-cli，请确认 WorkBuddy 飞书连接器可用')
    if os.name == 'nt' and exe.lower().endswith('.cmd'):
        return ['cmd', '/c', exe] + args
    return [exe] + args


def fetch_all_records():
    rows = []
    offset = 0
    tmpdir = tempfile.mkdtemp(prefix='feishu_sync_')
    try:
        while True:
            out = os.path.join(tmpdir, f'records_{offset}.ndjson')
            args = [
                'base', '+record-list', '--base-token', BASE_TOKEN, '--table-id', TABLE_ID,
                '--limit', '2000', '--offset', str(offset), '--format', 'ndjson',
                '--output', out, '--overwrite', '--as', 'user',
            ]
            proc = subprocess.run(lark_cmd(args), capture_output=True, text=True, encoding='utf-8', errors='replace', env=lark_env())
            if proc.returncode != 0 or not os.path.exists(out):
                raise RuntimeError('读取飞书失败：' + (proc.stderr or proc.stdout or '')[-400:])
            page = []
            with open(out, 'r', encoding='utf-8') as f:
                for line in f:
                    line = line.strip()
                    if line:
                        page.append(json.loads(line))
            rows.extend(page)
            if len(page) < 2000:
                break
            offset += len(page)
        return rows
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)


def rest_call(method, path, body=None, prefer='return=minimal'):
    headers = {
        'x-wb-webapp-access-key': CLOUD_KEY,
        'Content-Type': 'application/json',
    }
    if prefer:
        headers['Prefer'] = prefer
    data = json.dumps(body, ensure_ascii=False).encode('utf-8') if body is not None else None
    req = urllib.request.Request(REST + path, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as e:
        detail = e.read().decode('utf-8', 'replace')[:400]
        raise RuntimeError(f'云数据库 {method} {path} 失败（HTTP {e.code}）：{detail}')


def post_chunks(path, rows, size=200):
    for i in range(0, len(rows), size):
        rest_call('POST', path, rows[i:i + size])


def as_text(v):
    if v is None:
        return ''
    if isinstance(v, list):
        return '/'.join(as_text(x) for x in v if x not in (None, ''))
    if isinstance(v, dict):
        return str(v.get('text') or v.get('name') or '')
    return str(v).strip()


def as_bool(v):
    if isinstance(v, bool):
        return v
    if v is None:
        return False
    return str(v).strip().lower() in ('true', '1', 'yes', 'y', '是', '✓', '已完成')


def as_num(v):
    if v is None or v == '':
        return 0.0
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).replace(',', '').strip()
    try:
        return float(s)
    except ValueError:
        return 0.0


def as_date(v):
    if not v:
        return None
    m = re.match(r'(\d{4})[-/](\d{1,2})[-/](\d{1,2})', str(v))
    if not m:
        return None
    return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))


def extract_url(v):
    s = as_text(v)
    m = re.search(r'\]\((https?://[^)]+)\)', s)
    if m:
        return m.group(1)
    m = re.search(r'https?://\S+', s)
    return m.group(0) if m else s


def out(msg):
    """pythonw 下 sys.stdout 为 None，避免写控制台失败影响同步。"""
    try:
        print(msg, flush=True)
    except Exception:  # noqa: BLE001
        pass


def err(msg):
    try:
        print(msg, file=sys.stderr, flush=True)
    except Exception:  # noqa: BLE001
        pass


def write_log(trigger, mode, ok, message):
    os.makedirs(LOG_DIR, exist_ok=True)
    try:
        if os.path.exists(LOG_FILE) and os.path.getsize(LOG_FILE) > 2 * 1024 * 1024:
            os.replace(LOG_FILE, LOG_FILE + '.1')
    except OSError:
        pass
    ts = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    try:
        with open(LOG_FILE, 'a', encoding='utf-8') as f:
            f.write(f'[{ts}] [{trigger}/{mode}] {"成功" if ok else "失败"}：{message}\n')
    except OSError:
        pass


@contextlib.contextmanager
def sync_lock(wait_seconds=0):
    """跨进程互斥（手动拉取 vs 计划任务）。进程退出时系统自动释放文件锁，不会残留死锁。"""
    os.makedirs(LOG_DIR, exist_ok=True)
    f = open(LOCK_FILE, 'a+b')
    got = False
    deadline = time.time() + max(0, wait_seconds)
    while True:
        try:
            if os.name == 'nt':
                import msvcrt
                f.seek(0)
                msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(f.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            got = True
            break
        except OSError:
            if time.time() >= deadline:
                break
            time.sleep(2)
    if not got:
        f.close()
        raise RuntimeError('已有同步任务正在进行，本次跳过')
    try:
        yield
    finally:
        try:
            if os.name == 'nt':
                import msvcrt
                f.seek(0)
                msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                import fcntl
                fcntl.flock(f.fileno(), fcntl.LOCK_UN)
        except OSError:
            pass
        f.close()


def build_rows(all_rows):
    """把飞书原始记录拆成「已完成（发布）/ 未完成（排期）」两组入库行。"""
    publish, schedule = [], []
    for r in all_rows:
        done = as_bool(r.get('完成情况'))
        plan_date = as_date(r.get('发布日期'))

        supplier = as_text(r.get('MCN'))
        account = as_text(r.get('账号昵称'))
        platform = as_text(r.get('投放平台'))
        cost = as_num(r.get('费用'))
        source_id = as_text(r.get('record_id') or r.get('ID'))

        if done:
            publish.append({
                'source_id': source_id,
                'supplier': supplier or '未标注',
                'account': account or '未标注',
                'platform': platform or '未标注',
                'title': as_text(r.get('标题')),
                'fans': as_num(r.get('粉丝数（W）')),
                'cost': cost,
                'play': round(as_num(r.get('播放量（曝光量）')) / 10000.0, 4),  # 原始值 → 万
                'like_count': as_num(r.get('点赞量')),
                'collect_count': as_num(r.get('收藏量')),
                'comment_count': as_num(r.get('评论量')),
                'publish_date': plan_date.isoformat() if plan_date else None,
                'url': extract_url(r.get('发布链接')),
                'is_hot': as_text(r.get('是否为爆款')),
                'content_type': as_text(r.get('内容形式')),
                'account_type': as_text(r.get('账号类型')),
                'topic': as_text(r.get('话题词')),
            })
        else:
            schedule.append({
                'source_id': source_id,
                'supplier': supplier or '未标注',
                'account': account or '未标注',
                'platform': platform or '未标注',
                'plan_date': plan_date.isoformat() if plan_date else None,
                'cost': cost,
            })
    return publish, schedule


def fetch_cloud_rows(table):
    """分页读回云端整张快照表（PostgREST 单次上限 1000 行）。"""
    rows, offset = [], 0
    while True:
        _, body = rest_call('GET', f'/{table}?select=*&order=id.asc&limit=1000&offset={offset}', prefer=None)
        page = json.loads(body.decode('utf-8') or '[]')
        rows.extend(page)
        if len(page) < 1000:
            break
        offset += len(page)
    return rows


def norm_value(kind, v):
    if kind == 'num':
        try:
            return round(float(v or 0), 4)
        except (TypeError, ValueError):
            return 0.0
    s = '' if v is None else str(v)
    return s[:10] if kind == 'date' else s


def row_signature(row, spec):
    return json.dumps(
        {k: norm_value(kind, row.get(k)) for k, kind in spec.items()},
        sort_keys=True, ensure_ascii=False,
    )


def diff_table(desired_rows, current_rows, spec):
    """按 source_id 比对：返回 (待新增行, [(云端id, 新行)], 待移除的云端行)。"""
    desired = {}
    for r in desired_rows:
        sid = str(r.get('source_id') or '')
        if not sid:
            raise RuntimeError('飞书记录缺少 record_id，无法做增量比对，请改用全量拉取')
        if sid in desired:
            raise RuntimeError(f'飞书存在重复 record_id（{sid}），无法做增量比对，请改用全量拉取')
        desired[sid] = r
    current = {}
    for r in current_rows:
        sid = str(r.get('source_id') or '')
        if sid:
            current[sid] = r
    insert = [desired[k] for k in desired if k not in current]
    remove = [current[k] for k in current if k not in desired]
    update = []
    for k, drow in desired.items():
        crow = current.get(k)
        if crow is not None and row_signature(crow, spec) != row_signature(drow, spec):
            update.append((crow['id'], drow))
    return insert, update, remove


def save_meta(now_iso, publish, schedule, today, mode, changed, detail=''):
    pending = sum(1 for p in publish if not p['play'] and not p['like_count'])
    sup_count = len({p['supplier'] for p in publish})
    overdue = sum(1 for s in schedule if s['plan_date'] and s['plan_date'] <= today.isoformat())
    during_today = sum(1 for s in schedule if s['plan_date'] == today.isoformat())
    if mode == 'incremental':
        prefix = f'增量同步：本次变更 {changed} 条' + (f'（{detail}）' if detail else '') + '。'
    else:
        prefix = '全表快照：'
    meta = [{
        'source': '飞书 · 内容营销看板',
        'month': f'{today.year}-{today.month:02d}',
        'synced_at': now_iso,
        'publish_count': len(publish),
        'schedule_count': len(schedule),
        'note': f'{prefix}已完成 {len(publish)} 条（{sup_count} 家供应商，其中 {pending} 条数据待回收）；未完成 {len(schedule)} 条（已到期待发 {overdue} 条，其中今日 {during_today} 条）。页面按数据范围卡实时筛选，统计以页面为准。',
        'mode': mode,
        'changed': changed,
    }]
    rest_call('POST', '/feishu_sync_meta', meta)
    return {'pending': pending, 'overdue': overdue, 'today_due': during_today}


def run_full(today=None):
    today = today or date.today()
    all_rows = fetch_all_records()
    publish, schedule = build_rows(all_rows)
    now_iso = datetime.now().astimezone().isoformat(timespec='seconds')

    # 覆盖式刷新快照（页面只读；先清空再写入）
    for table in ('feishu_publish', 'feishu_schedule', 'feishu_sync_meta'):
        rest_call('DELETE', f'/{table}?id=gt.0')
    post_chunks('/feishu_publish', publish)
    post_chunks('/feishu_schedule', schedule)
    stats = save_meta(now_iso, publish, schedule, today, 'full', None)

    summary = {
        'date': today.isoformat(),
        'mode': 'full',
        'publish': len(publish),
        'schedule': len(schedule),
        **stats,
    }
    msg = f"已完成 {len(publish)} 条 / 未完成 {len(schedule)} 条（应发未发 {stats['overdue']}，其中今日 {stats['today_due']}） / 数据待回收 {stats['pending']} 条"
    out(f"同步完成（{today}）：{msg}")
    out('SYNC_RESULT ' + json.dumps(summary, ensure_ascii=False))
    return summary


def run_incremental(today=None):
    """增量同步：读飞书全表与云端快照比对，只写有新增/变化/移除的行。"""
    today = today or date.today()
    all_rows = fetch_all_records()
    publish, schedule = build_rows(all_rows)
    now_iso = datetime.now().astimezone().isoformat(timespec='seconds')

    plans = {}
    for kind in ('publish', 'schedule'):
        table, spec = ROW_TABLES[kind]
        plans[kind] = diff_table(publish if kind == 'publish' else schedule, fetch_cloud_rows(table), spec)

    # 先删（含完成状态流转 / 飞书已删除的多余行），再改，再增
    for kind in ('publish', 'schedule'):
        table = ROW_TABLES[kind][0]
        for row in plans[kind][2]:
            rest_call('DELETE', f'/{table}?id=eq.{int(row["id"])}')
    for kind in ('publish', 'schedule'):
        table, spec = ROW_TABLES[kind]
        for rid, drow in plans[kind][1]:
            body = {k: drow.get(k) for k in spec}
            body['source_id'] = drow['source_id']
            body['synced_at'] = now_iso
            rest_call('PATCH', f'/{table}?id=eq.{int(rid)}', body)
    for kind in ('publish', 'schedule'):
        table = ROW_TABLES[kind][0]
        post_chunks(f'/{table}', plans[kind][0])

    inserted = sum(len(plans[k][0]) for k in plans)
    updated = sum(len(plans[k][1]) for k in plans)
    removed = sum(len(plans[k][2]) for k in plans)
    changed = inserted + updated + removed
    total = len(publish) + len(schedule)
    unchanged = max(0, total - inserted - updated)
    detail = f'新增 {inserted} / 更新 {updated} / 移除 {removed}' if changed else ''
    stats = save_meta(now_iso, publish, schedule, today, 'incremental', changed, detail)

    if changed:
        msg = f'新增 {inserted} 条 / 更新 {updated} 条 / 移除 {removed} 条（扫描飞书 {total} 条，未变化 {unchanged} 条）'
    else:
        msg = f'无变化（扫描飞书 {total} 条，云端快照已是最新）'
    out(f'增量同步完成（{today}）：{msg}')
    summary = {
        'date': today.isoformat(),
        'mode': 'incremental',
        'publish': len(publish),
        'schedule': len(schedule),
        'inserted': inserted,
        'updated': updated,
        'removed': removed,
        'changed': changed,
        **stats,
    }
    out('SYNC_RESULT ' + json.dumps(summary, ensure_ascii=False))
    return summary


def run_sync(mode='full'):
    return run_incremental() if mode == 'incremental' else run_full()


def main(trigger='manual', mode='full'):
    label = {'full': '全量同步', 'incremental': '增量同步'}.get(mode, '同步')
    try:
        with sync_lock(wait_seconds=180 if trigger == 'auto' else 8):
            summary = run_sync(mode)
        if mode == 'incremental':
            msg = (f"新增 {summary['inserted']} 条 / 更新 {summary['updated']} 条 / 移除 {summary['removed']} 条"
                   if summary['changed'] else '无变化')
        else:
            msg = f"已完成 {summary['publish']} 条 / 未完成 {summary['schedule']} 条 / 数据待回收 {summary['pending']} 条"
        write_log(trigger, mode, True, msg)
    except Exception as e:  # noqa: BLE001
        write_log(trigger, mode, False, str(e))
        err(f'{label}失败：' + str(e))
        sys.exit(1)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='同步飞书投放数据到云数据库快照')
    parser.add_argument('--trigger', choices=['manual', 'auto'], default='manual', help='触发来源（写入日志用）')
    parser.add_argument('--mode', choices=['full', 'incremental'], default='full', help='full=全量覆盖；incremental=只写新增/变更/移除的行')
    args = parser.parse_args()
    main(args.trigger, args.mode)
