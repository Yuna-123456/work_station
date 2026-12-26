#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""知识库 LLM Wiki：机械校验 + 同步云端 knowledge 表（页面展示用）。

用法：
  python scripts/sync_knowledge.py            # 校验后同步（只管理 source='wiki' 的行）
  python scripts/sync_knowledge.py --check    # 只校验，不写云端
  python scripts/sync_knowledge.py --dry-run  # 校验并打印将写入的页面，不写云端

源文件在 knowledge/wiki/**/*.md；云端 knowledge 表只是只读展示层，
不动 source 为 manual / library / ima / lexiang 等其他来源的行。
仅用 Python 标准库。
"""
import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KB = ROOT / 'knowledge'
WIKI = KB / 'wiki'
RAW = KB / 'raw'

CLOUD_ENDPOINT = 'https://ad-data-hub.app.workbuddy.host'
CLOUD_KEY = 'wbpk_9vdt6hAdnxNABzyBGBbGXj_A6g0z9RyK6mt1qX0oCscMU0KYhaNq8if'
REST = CLOUD_ENDPOINT + '/.cloud/database/rest'

FOLDERS = {'产品事实': 'product', '竞品': 'competitor', '案例': 'case', '方法': 'method', '规律': 'pattern'}
STATUSES = {'draft', 'reviewed', 'locked', 'deprecated'}
REQUIRED = ('title', 'type', 'status', 'updated', 'summary', 'tags', 'sources')
WIKILINK_RE = re.compile(r'\[\[([^\]|]+)(?:\|([^\]]+))?\]\]')


def rest_call(method, path, body=None, prefer='return=minimal'):
    headers = {'x-wb-webapp-access-key': CLOUD_KEY, 'Content-Type': 'application/json'}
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


def unquote(v):
    v = v.strip()
    if len(v) >= 2 and v[0] == v[-1] and v[0] in ('"', "'"):
        return v[1:-1]
    return v


def split_page(text):
    if not text.startswith('---'):
        raise ValueError('缺少 frontmatter（文件需以 --- 开头）')
    m = re.match(r'^---\r?\n(.*?)\r?\n---\r?\n?', text, re.S)
    if not m:
        raise ValueError('frontmatter 未闭合')
    return m.group(1), text[m.end():]


def parse_meta(block):
    meta, key = {}, None
    for line in block.splitlines():
        if not line.strip():
            continue
        if re.match(r'^\s*-\s+', line) and key:
            if not isinstance(meta.get(key), list):
                meta[key] = []
            meta[key].append(unquote(re.sub(r'^\s*-\s+', '', line)))
            continue
        if ':' in line and not line.startswith((' ', '\t')):
            k, v = line.split(':', 1)
            key, v = k.strip(), v.strip()
            if v == '':
                meta[key] = []
            elif v.startswith('[') and v.endswith(']'):
                meta[key] = [unquote(x) for x in v[1:-1].split(',') if x.strip()]
            else:
                meta[key] = unquote(v)
    return meta


def to_plain(body):
    """Markdown → 云端展示用纯文本：保留小节标题与要点，去掉语法符号。"""
    out = []
    for raw in body.splitlines():
        line = raw.rstrip()
        hm = re.match(r'^(#{1,6})\s+(.*)$', line)
        if hm:
            out.append(f'【{hm.group(2).strip()}】')
            continue
        if re.match(r'^\s*(-{3,}|\*{3,})\s*$', line):
            out.append('')
            continue
        line = re.sub(r'^>\s?', '', line)
        line = re.sub(r'^(\s*)[-*]\s+', lambda m: ('  ' if len(m.group(1)) >= 2 else '') + '· ', line)
        line = line.replace('**', '').replace('`', '')
        line = WIKILINK_RE.sub(lambda m: (m.group(2) or m.group(1)).strip(), line)
        out.append(line)
    text = '\n'.join(out)
    return re.sub(r'\n{3,}', '\n\n', text).strip()


def load_pages():
    pages, errors = [], []
    for path in sorted(WIKI.rglob('*.md')):
        rel = path.relative_to(KB).as_posix()
        folder = path.parent.name
        try:
            meta, body = split_page(path.read_text(encoding='utf-8'))
            meta = parse_meta(meta)
        except Exception as e:
            errors.append(f'{rel}: {e}')
            continue
        pages.append({'path': path, 'rel': rel, 'folder': folder, 'stem': path.stem, 'meta': meta, 'body': body})
    return pages, errors


def validate(pages, load_errors):
    errors, warnings = list(load_errors), []
    stems, titles = {}, {}
    for p in pages:
        rel, meta = p['rel'], p['meta']
        for k in REQUIRED:
            if not meta.get(k):
                errors.append(f'{rel}: frontmatter 缺 {k}')
        if p['folder'] not in FOLDERS:
            errors.append(f'{rel}: 所在目录「{p["folder"]}」不在约定分类中')
        elif meta.get('type') and meta['type'] != FOLDERS[p['folder']]:
            errors.append(f'{rel}: type={meta["type"]} 与目录「{p["folder"]}」不匹配（应为 {FOLDERS[p["folder"]]}）')
        if meta.get('status') and meta['status'] not in STATUSES:
            errors.append(f'{rel}: status={meta["status"]} 不合法')
        if meta.get('updated') and not re.match(r'^\d{4}-\d{2}-\d{2}$', str(meta['updated'])):
            errors.append(f'{rel}: updated 需为 YYYY-MM-DD')
        if meta.get('summary') and len(str(meta['summary'])) > 60:
            warnings.append(f'{rel}: summary 超过 60 字，index 会变长')
        if p['stem'] in stems:
            errors.append(f'{rel}: 文件名与 {stems[p["stem"]]} 重名')
        stems[p['stem']] = rel
        t = str(meta.get('title', ''))
        if t in titles:
            errors.append(f'{rel}: title 与 {titles[t]} 重复')
        titles[t] = rel
        for s in meta.get('sources') or []:
            if s.startswith('raw/') and not (KB / s).exists():
                errors.append(f'{rel}: sources 指向的 raw 不存在：{s}')

    def resolve(target):
        t = target.strip().split('#')[0].split('|')[0].strip()
        if not t:
            return True
        if t.startswith('raw/'):
            return (KB / (t if t.endswith('.md') else t + '.md')).exists()
        if t.startswith('wiki/'):
            cand = KB / (t if t.endswith('.md') else t + '.md')
            if cand.exists():
                return True
            t = Path(t).stem
        return t in stems or t in titles or f'{t}.md' in stems

    page_stems = set(stems)
    for p in pages:
        rel = p['rel']
        for r in p['meta'].get('related') or []:
            if not resolve(r):
                errors.append(f'{rel}: related 指向不存在的页「{r}」')
        body_no_code = re.sub(r'`[^`]*`', '', p['body'])
        for m in WIKILINK_RE.finditer(body_no_code):
            if not resolve(m.group(1)):
                errors.append(f'{rel}: 正文链接 [[{m.group(1)}]] 找不到目标')
        for m in re.finditer(r'\[\[([^\]|]+)', p['meta'].get('summary', '') if isinstance(p['meta'].get('summary'), str) else ''):
            if not resolve(m.group(1)):
                errors.append(f'{rel}: summary 里链接找不到目标')

    index_path = KB / 'index.md'
    if not index_path.exists():
        errors.append('缺少 knowledge/index.md')
    else:
        idx = index_path.read_text(encoding='utf-8')
        for p in pages:
            if f"wiki/{p['folder']}/{p['stem']}" not in idx:
                errors.append(f'{p["rel"]}: 未出现在 index.md 导航中')
        for m in WIKILINK_RE.finditer(idx):
            if not resolve(m.group(1)):
                errors.append(f'index.md: 链接 [[{m.group(1)}]] 找不到目标')

    log_path = KB / 'log.md'
    if not log_path.exists():
        errors.append('缺少 knowledge/log.md')
    return errors, warnings


def build_rows(pages):
    rows = []
    for p in pages:
        meta = p['meta']
        tags = meta.get('tags')
        tags_s = ', '.join(tags) if isinstance(tags, list) else str(tags or '')
        rows.append({
            'title': str(meta.get('title') or p['stem']),
            'content': to_plain(p['body']),
            'source': 'wiki',
            'folder': p['folder'],
            'tags': tags_s,
        })
    return rows


def sync_cloud(rows, dry_run=False):
    _, body = rest_call('GET', '/knowledge?select=*&source=eq.wiki&order=id.asc&limit=1000', prefer=None)
    existing = json.loads(body.decode('utf-8') or '[]')
    by_title = {r['title']: r for r in existing}
    now = datetime.now().astimezone().isoformat(timespec='seconds')
    added, updated, order = [], [], []
    for row in rows:
        if dry_run:
            order.append((('UPDATE' if row['title'] in by_title else 'INSERT'), row['title'], len(row['content'])))
            continue
        old = by_title.get(row['title'])
        if old:
            rest_call('PATCH', f'/knowledge?id=eq.{old["id"]}', {**row, 'updated_at': now})
            updated.append(row['title'])
        else:
            rest_call('POST', '/knowledge', [{**row, 'updated_at': now}])
            added.append(row['title'])
    if dry_run:
        return order, [], []
    wanted = {r['title'] for r in rows}
    removed = []
    for old in existing:
        if old['title'] not in wanted:
            rest_call('DELETE', f'/knowledge?id=eq.{old["id"]}')
            removed.append(old['title'])
    return added, updated, removed


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--check', action='store_true')
    ap.add_argument('--dry-run', action='store_true')
    args = ap.parse_args()

    pages, load_errors = load_pages()
    errors, warnings = validate(pages, load_errors)
    for w in warnings:
        print('WARN', w)
    for e in errors:
        print('ERROR', e)
    if errors:
        print(f'校验失败：{len(errors)} 个问题，未写入云端。')
        return 1
    print(f'校验通过：{len(pages)} 页')
    if args.check:
        return 0

    rows = build_rows(pages)
    if args.dry_run:
        order, _, _ = sync_cloud(rows, dry_run=True)
        for action, title, n in order:
            print(f'DRY {action:6s} {title}（{n} 字）')
        return 0

    added, updated, removed = sync_cloud(rows)
    print(f'已同步云端 knowledge：新增 {len(added)}、更新 {len(updated)}、移除 {len(removed)}、共 {len(rows)} 页')
    for t in removed:
        print('REMOVE', t)
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as e:
        print('同步失败：' + str(e))
        sys.exit(1)
