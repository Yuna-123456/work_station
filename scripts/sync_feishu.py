#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把飞书「内容营销看板」同步到工作台云数据库快照表。

用法：python scripts/sync_feishu.py
依赖：本机已登录 lark-cli（WorkBuddy 飞书连接器）；仅用 Python 标准库。
同步范围：当前自然月。
  - feishu_publish ：本月已发布内容（发布日期 <= 今天，且有效）
  - feishu_schedule：本月应发未发（未发布，且排期日 <= 今天或无排期日）
  - feishu_sync_meta：同步时间与条数，页面据此显示数据来源
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime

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
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read()
            return resp.status, raw
    except urllib.error.HTTPError as e:
        detail = e.read().decode('utf-8', 'replace')[:400]
        raise RuntimeError(f'云数据库 {method} {path} 失败（HTTP {e.code}）：{detail}')


def as_text(v):
    if v is None:
        return ''
    if isinstance(v, list):
        return '/'.join(as_text(x) for x in v if x not in (None, ''))
    if isinstance(v, dict):
        return str(v.get('text') or v.get('name') or '')
    return str(v).strip()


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


def month_of(v):
    m = re.search(r'(\d{4})\D+(\d{1,2})', as_text(v))
    if not m:
        return None
    return int(m.group(1)), int(m.group(2))


def extract_url(v):
    s = as_text(v)
    m = re.search(r'\]\((https?://[^)]+)\)', s)
    if m:
        return m.group(1)
    m = re.search(r'https?://\S+', s)
    return m.group(0) if m else s


def main():
    today = date.today()
    target = (today.year, today.month)
    all_rows = fetch_all_records()

    publish, schedule = [], []
    for r in all_rows:
        if month_of(r.get('投放月份')) != target:
            continue
        pub_date = as_date(r.get('发布日期'))
        has_content = bool(as_text(r.get('标题')) or as_text(r.get('发布链接')) or r.get('播放量（曝光量）') is not None)
        published = bool(pub_date and pub_date <= today and has_content)

        supplier = as_text(r.get('MCN'))
        account = as_text(r.get('账号昵称'))
        platform = as_text(r.get('投放平台'))
        cost = as_num(r.get('费用'))

        if published:
            publish.append({
                'source_id': as_text(r.get('record_id') or r.get('ID')),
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
                'publish_date': pub_date.isoformat(),
                'url': extract_url(r.get('发布链接')),
                'is_hot': as_text(r.get('是否为爆款')),
                'content_type': as_text(r.get('内容形式')),
                'account_type': as_text(r.get('账号类型')),
                'topic': as_text(r.get('话题词')),
            })
        elif pub_date is None or pub_date <= today:
            schedule.append({
                'supplier': supplier or '未标注',
                'account': account or '未标注',
                'platform': platform or '未标注',
                'plan_date': pub_date.isoformat() if pub_date else None,
                'cost': cost,
            })

    now_iso = datetime.now().astimezone().isoformat(timespec='seconds')

    # 覆盖式刷新快照（页面只读；先清空再写入）
    for table in ('feishu_publish', 'feishu_schedule', 'feishu_sync_meta'):
        rest_call('DELETE', f'/{table}?id=gt.0')
    if publish:
        rest_call('POST', '/feishu_publish', publish)
    if schedule:
        rest_call('POST', '/feishu_schedule', schedule)

    pending = sum(1 for p in publish if not p['play'] and not p['like_count'])
    sup_count = len({p['supplier'] for p in publish})
    meta = [{
        'source': '飞书 · 内容营销看板',
        'month': f'{today.year}-{today.month:02d}',
        'synced_at': now_iso,
        'publish_count': len(publish),
        'schedule_count': len(schedule),
        'note': f'本月已发布 {len(publish)} 条（{sup_count} 家供应商，其中 {pending} 条数据待回收）；应发未发 {len(schedule)} 个账号',
    }]
    rest_call('POST', '/feishu_sync_meta', meta)

    print(f'同步完成：{today}  {len(publish)} 条已发布 / {len(schedule)} 个应发未发 / 数据待回收 {pending} 条')


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        print('同步失败：' + str(e), file=sys.stderr)
        sys.exit(1)
