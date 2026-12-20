#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把飞书「内容营销看板」同步到工作台云数据库快照表。

用法：python scripts/sync_feishu.py
依赖：本机已登录 lark-cli（WorkBuddy 飞书连接器）；仅用 Python 标准库。

同步语义（2026-12-20 修正）：
  - 是否已发布以飞书「完成情况」勾选为准（True=已发布），不再用"有没有标题"猜；
  - feishu_publish ：所有已完成记录（带发布日期），前端按数据范围卡的时间窗筛选；
  - feishu_schedule：所有未完成记录（带计划日期），前端算"应发未发/逾期"；
  - feishu_sync_meta：同步时间与条数，页面据此显示数据来源。
时间窗不写死在同步脚本里：用户在「我的档案 → 数据范围卡」改默认时间范围后，
页面下一次拉取立即按新范围筛选，无需重新设计同步。
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import date, datetime
import urllib.error
import urllib.request

BASE_TOKEN = 'CCXYbh7P3aE1m4s53k3c4prUnDK'
TABLE_ID = 'tblzqoCcicnCGp3b'

CLOUD_ENDPOINT = 'https://workbench-ai-44461.app.workbuddy.host'
CLOUD_KEY = 'wbpk_Abo9uVxIBFApiEgC1AnH7Z_0eTg6fR7CHh6Gk0rzrhVqWHrzWi3cDkk'
REST = CLOUD_ENDPOINT + '/.cloud/database/rest'


def lark_cmd(args):
    exe = shutil.which('lark-cli.cmd') or shutil.which('lark-cli')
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
            proc = subprocess.run(lark_cmd(args), capture_output=True, text=True, encoding='utf-8', errors='replace')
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


def main():
    today = date.today()
    all_rows = fetch_all_records()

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

    now_iso = datetime.now().astimezone().isoformat(timespec='seconds')

    # 覆盖式刷新快照（页面只读；先清空再写入）
    for table in ('feishu_publish', 'feishu_schedule', 'feishu_sync_meta'):
        rest_call('DELETE', f'/{table}?id=gt.0')
    post_chunks('/feishu_publish', publish)
    post_chunks('/feishu_schedule', schedule)

    pending = sum(1 for p in publish if not p['play'] and not p['like_count'])
    sup_count = len({p['supplier'] for p in publish})
    overdue = sum(1 for s in schedule if s['plan_date'] and s['plan_date'] <= today.isoformat())
    during_today = sum(1 for s in schedule if s['plan_date'] == today.isoformat())
    meta = [{
        'source': '飞书 · 内容营销看板',
        'month': f'{today.year}-{today.month:02d}',
        'synced_at': now_iso,
        'publish_count': len(publish),
        'schedule_count': len(schedule),
        'note': f'全表快照：已完成 {len(publish)} 条（{sup_count} 家供应商，其中 {pending} 条数据待回收）；未完成 {len(schedule)} 条（已到期待发 {overdue} 条，其中今日 {during_today} 条）。页面按数据范围卡实时筛选，统计以页面为准。',
    }]
    rest_call('POST', '/feishu_sync_meta', meta)

    summary = {
        'date': today.isoformat(),
        'publish': len(publish),
        'schedule': len(schedule),
        'overdue': overdue,
        'today_due': during_today,
        'pending': pending,
    }
    print(f"同步完成（{today}）：已完成 {len(publish)} 条 / 未完成 {len(schedule)} 条（应发未发 {overdue}，其中今日 {during_today}） / 数据待回收 {pending} 条")
    print('SYNC_RESULT ' + json.dumps(summary, ensure_ascii=False))


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        print('同步失败：' + str(e), file=sys.stderr)
        sys.exit(1)
