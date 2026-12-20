/* 云服务接入：单例客户端 + 数据访问 + AI 调用 */
const PUBLIC_CONFIG = {
  endpoint: 'https://workbench-ai-44461.app.workbuddy.host',
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey: 'wbpk_Abo9uVxIBFApiEgC1AnH7Z_0eTg6fR7CHh6Gk0rzrhVqWHrzWi3cDkk',
}

let cloud = null
let aiModel = null

function getCloud() {
  if (!cloud) {
    if (!window.WorkBuddyCloud) throw new Error('云服务 SDK 未加载，请检查网络后刷新页面')
    cloud = window.WorkBuddyCloud.createWorkBuddyCloud(PUBLIC_CONFIG)
  }
  return cloud
}

function unwrap({ data, error }) {
  if (error) throw error
  return data
}

/* ---------- 三张卡 ---------- */

const CARD_DEFS = [
  { key: 'background', title: '背景卡', hint: '你是谁、在推什么产品、竞品是谁、发在哪些平台' },
  { key: 'datarange', title: '数据范围卡', hint: '数据在哪张表、哪些字段、默认看哪段时间' },
  { key: 'metrics', title: '分析口径卡', hint: '爆款怎么算、评赞比怎么算、审核看哪几个维度' },
]

async function loadCards() {
  const rows = unwrap(await getCloud().database.from('cards').select('*'))
  const map = {}
  for (const def of CARD_DEFS) {
    const row = rows.find((r) => r.card_key === def.key)
    map[def.key] = row ? row.content : ''
  }
  return map
}

async function saveCard(key, content) {
  const existing = unwrap(
    await getCloud().database.from('cards').select('id').eq('card_key', key).maybeSingle()
  )
  if (existing) {
    unwrap(
      await getCloud().database
        .from('cards')
        .update({ content, updated_at: new Date().toISOString() })
        .eq('card_key', key)
        .select()
    )
  } else {
    const def = CARD_DEFS.find((d) => d.key === key)
    unwrap(
      await getCloud().database
        .from('cards')
        .insert({ card_key: key, title: def.title, content })
        .select()
    )
  }
}

/* ---------- 文件柜 ---------- */

async function listArchives(type) {
  let q = getCloud().database.from('archives').select('*').order('created_at', { ascending: false })
  if (type && type !== 'all') q = q.eq('archive_type', type)
  return unwrap(await q)
}

async function getArchive(id) {
  return unwrap(await getCloud().database.from('archives').select('*').eq('id', id).maybeSingle())
}

/* 命名规则：日期_类型_主题；同名追加时间戳，不覆盖 */
async function saveArchive({ type, topic, supplier = '', content, meta = {} }) {
  const date = new Date().toISOString().slice(0, 10)
  const base = `${date}_${type}_${topic || '未命名'}`
  let name = base
  const clash = unwrap(
    await getCloud().database.from('archives').select('id').eq('archive_name', name).maybeSingle()
  )
  if (clash) {
    const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '')
    name = `${base}_${stamp}`
  }
  const rows = unwrap(
    await getCloud().database
      .from('archives')
      .insert({ archive_name: name, archive_type: type, topic: topic || '未命名', supplier, content, meta })
      .select()
  )
  return rows[0]
}

/* ---------- 费用台账 ---------- */

async function loadBudget(month) {
  return unwrap(
    await getCloud().database.from('budgets').select('*').eq('month', month).maybeSingle()
  )
}

async function saveBudget(month, applied, note = '') {
  const existing = await loadBudget(month)
  if (existing) {
    unwrap(
      await getCloud().database
        .from('budgets')
        .update({ applied, note, updated_at: new Date().toISOString() })
        .eq('month', month)
        .select()
    )
  } else {
    unwrap(await getCloud().database.from('budgets').insert({ month, applied, note }).select())
  }
}

/* ---------- 知识库 ---------- */

async function listKnowledge() {
  return unwrap(
    await getCloud().database.from('knowledge').select('*').order('updated_at', { ascending: false })
  )
}

async function saveKnowledge({ title, content, source = 'manual', folder = '', tags = '' }) {
  const rows = unwrap(
    await getCloud().database
      .from('knowledge')
      .insert({ title, content, source, folder, tags })
      .select()
  )
  return rows[0]
}

async function updateKnowledge(id, patch) {
  const rows = unwrap(
    await getCloud().database
      .from('knowledge')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
  )
  return rows[0]
}

async function deleteKnowledge(id) {
  const rows = unwrap(
    await getCloud().database.from('knowledge').delete().eq('id', id).select()
  )
  return rows.length > 0
}

/* 知识库上下文：控制总量，避免撑爆 AI 上下文 */
function knowledgeContext(rows, maxChars = 6000) {
  if (!rows || rows.length === 0) return ''
  const blocks = []
  let used = 0
  for (const k of rows) {
    const block = `【知识：${k.title}】\n${k.content.trim()}`
    if (used + block.length > maxChars) break
    blocks.push(block)
    used += block.length
  }
  return blocks.length ? `【知识库参考】\n${blocks.join('\n\n')}` : ''
}

/* ---------- 飞书快照（由 scripts/sync_feishu.py 定时/手动同步） ---------- */

/* 单次查询上限 1000 行：按页拉全，避免"今年 / 近90天 / 全部"被截断 */
async function listFeishuPublish(start, end, columns = '*') {
  const sb = getCloud().database
  const PAGE = 1000
  const all = []
  for (let from = 0; from < 200000; from += PAGE) {
    let q = sb.from('feishu_publish').select(columns)
    if (start) q = q.gte('publish_date', start)
    if (end) q = q.lte('publish_date', end)
    const rows = unwrap(
      await q
        .order('publish_date', { ascending: false })
        .order('id', { ascending: false })
        .range(from, from + PAGE - 1)
    )
    all.push(...rows)
    if (rows.length < PAGE) break
  }
  return all
}

/* 筛选项（供应商/平台）：只取两列，分页拿全，避免被单次 1000 行上限截断 */
async function listFeishuFacets() {
  const suppliers = []
  const platforms = []
  const sb = getCloud().database
  const PAGE = 1000
  for (let from = 0; from < 50000; from += PAGE) {
    const rows = unwrap(
      await sb.from('feishu_publish').select('supplier,platform').order('id', { ascending: true }).range(from, from + PAGE - 1)
    )
    for (const r of rows) {
      if (r.supplier) suppliers.push(r.supplier)
      if (r.platform) platforms.push(r.platform)
    }
    if (rows.length < PAGE) break
  }
  const sch = unwrap(await sb.from('feishu_schedule').select('supplier,platform'))
  for (const r of sch) {
    if (r.supplier) suppliers.push(r.supplier)
    if (r.platform) platforms.push(r.platform)
  }
  return { suppliers, platforms }
}

/* 让本地启动器（scripts/serve.py）去飞书同步；mode=incremental 只写新增/更新/移除的行。
   非本地服务启动时会抛错，由上层降级读快照 */
async function requestSync(mode) {
  const url = mode === 'incremental' ? '/api/sync/incremental' : '/api/sync'
  let res
  try {
    res = await fetch(url, { method: 'POST' })
  } catch (e) {
    throw new Error('当前页面不是由本地启动器打开的，无法实时拉取飞书')
  }
  let data = null
  try { data = await res.json() } catch (e) { /* 静态服务返回的不是 JSON */ }
  if (!res.ok || !data || !data.ok) {
    throw new Error((data && data.error) || `页面服务不支持实时拉取（HTTP ${res.status}），请用 python scripts/serve.py 启动`)
  }
  return data
}

async function listFeishuSchedule() {
  return unwrap(
    await getCloud().database.from('feishu_schedule').select('*').order('plan_date', { ascending: true })
  )
}

/* 每天自动同步的计划任务状态（本地启动器查询 Windows 任务计划）；非本地服务打开时返回 null */
async function loadScheduleInfo() {
  try {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null
    try {
      const res = await fetch('/api/schedule', ctrl ? { signal: ctrl.signal } : undefined)
      if (!res.ok) return null
      const data = await res.json()
      return data && typeof data === 'object' ? data : null
    } finally {
      if (timer) clearTimeout(timer)
    }
  } catch (e) {
    return null
  }
}

async function loadFeishuMeta() {
  const rows = unwrap(
    await getCloud().database.from('feishu_sync_meta').select('*').order('synced_at', { ascending: false }).limit(1)
  )
  return rows[0] || null
}

/* ---------- AI ---------- */

async function ensureModel() {
  if (aiModel) return aiModel
  const models = await getCloud().llm.models.list()
  const usable = models.filter((m) => m.disabled !== true && m.enabled !== false)
  if (usable.length === 0) throw new Error('当前没有可用的 AI 模型')
  aiModel = usable.find((m) => m.id === 'hy4flash-free') || usable[0]
  return aiModel
}

/* 流式调用；onDelta 逐段回调，返回完整文本 */
async function runAI({ system, user, onDelta }) {
  const model = await ensureModel()
  let answer = ''
  for await (const chunk of getCloud().llm.chat.completions.create({
    model: model.id,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    stream: true,
  })) {
    const delta = chunk.choices?.[0]?.delta?.content
    if (delta) {
      answer += delta
      if (onDelta) onDelta(delta)
    }
  }
  return answer
}

function describeAIError(e) {
  const code = e?.error?.code || ''
  if (code.startsWith('quota_')) return 'AI 调用额度不足，请稍后再试'
  if (code.startsWith('gateway_') || code.startsWith('model_')) return 'AI 服务暂时不可用，请重试'
  if (code.startsWith('auth_')) return 'AI 通道认证失败，请联系管理员'
  return 'AI 调用失败：' + (e?.error?.message || e?.message || '未知错误')
}

window.Cloud = {
  CARD_DEFS,
  loadCards,
  saveCard,
  listArchives,
  getArchive,
  saveArchive,
  loadBudget,
  saveBudget,
  listKnowledge,
  saveKnowledge,
  updateKnowledge,
  deleteKnowledge,
  knowledgeContext,
  listFeishuPublish,
  listFeishuFacets,
  listFeishuSchedule,
  loadFeishuMeta,
  loadScheduleInfo,
  requestSync,
  runAI,
  describeAIError,
}
