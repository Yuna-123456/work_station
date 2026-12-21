/* 数据接入层：
 * 1) 飞书连接器由 scripts/sync_feishu.py（或本地启动器 POST /api/sync）同步到云数据库快照表
 *    （feishu_publish 已完成 / feishu_schedule 未完成 / feishu_sync_meta 同步信息）。
 * 2) 「我的档案 → 数据范围卡」里写的时间范围会被真正解析并生效（如"默认近1天"），
 *    页面按这个范围去云数据库筛选快照；改完卡再拉取，数据范围立刻跟着变。
 * 3) 快照为空时才退回演示数据并明确标注。
 */
(function () {
  const UNSYNCED = '飞书已授权，但云端还没有同步快照；点「拉取飞书数据」或运行 python scripts/sync_feishu.py 即可拉取'

  function num(v) {
    const n = Number(v)
    return isFinite(n) ? n : 0
  }

  function pad2(n) { return String(n).padStart(2, '0') }
  function ymd(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}` }
  function todayDate() {
    const n = new Date()
    return new Date(n.getFullYear(), n.getMonth(), n.getDate())
  }
  function addDays(d, n) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate())
    x.setDate(x.getDate() + n)
    return x
  }

  function monthRange(note) {
    const today = todayDate()
    const start = new Date(today.getFullYear(), today.getMonth(), 1)
    return {
      type: 'month',
      start: ymd(start),
      end: ymd(today),
      short: '本月',
      label: `本月（${ymd(start)} ~ ${ymd(today)}）`,
      note: note || '',
    }
  }

  function daysRange(n, rawText) {
    n = Math.max(1, Math.floor(n))
    const today = todayDate()
    const start = addDays(today, -(n - 1))
    return {
      type: 'days',
      days: n,
      start: ymd(start),
      end: ymd(today),
      short: `近${n}天`,
      label: n === 1 ? `近1天（${ymd(today)} 当天）` : `近${n}天（${ymd(start)} ~ ${ymd(today)}）`,
      note: rawText ? '' : '',
    }
  }

  /* 从数据范围卡里解析默认时间范围；解析不到时按本月 */
  function parseRange(text) {
    const raw = String(text || '')
    const today = todayDate()
    const CN = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 }
    const cn = (s) => (/^\d+$/.test(s) ? Number(s) : CN[s] || null)
    let m

    if (/昨天|昨日/.test(raw)) {
      const y = addDays(today, -1)
      const d = ymd(y)
      return { type: 'days', days: 1, start: d, end: d, short: '昨天', label: `昨天（${d}）` }
    }
    if ((m = raw.match(/(?:近|最近|过去)\s*(\d+|[一二两三四五六七八九十]+)\s*(?:天|日)/))) {
      const n = cn(m[1])
      if (n) return daysRange(n, raw)
    }
    if ((m = raw.match(/(?:近|最近|过去)\s*(\d+|[一二两三四五六七八九十]+)\s*(?:周|星期)/))) {
      const n = cn(m[1])
      if (n) return daysRange(n * 7, raw)
    }
    if (/(近一周|最近一周|近1周|本周|这周|本星期)/.test(raw)) return daysRange(7, raw)
    if (/(今天|今日|当日|当天)/.test(raw)) return daysRange(1, raw)
    if ((m = raw.match(/(?:近|最近|过去)\s*(\d+|[一二两三四五六七八九十]+)\s*个?月/))) {
      const n = cn(m[1])
      if (n) return daysRange(n * 30, raw)
    }
    if (/(本月|当月|这个月|近一月|近一个月|最近一月|最近一个月|近30天)/.test(raw)) {
      return monthRange(raw ? '' : '')
    }
    return monthRange('数据范围卡里没写时间范围，先按本月')
  }

  function rangeInfo() {
    const text = (App.State && App.State.cards && App.State.cards.datarange) || ''
    return parseRange(text)
  }

  function todayStr() { return ymd(todayDate()) }

  /* 切片器的时间选择：card/today/N/month/lastMonth/year/monthPick/custom */
  function buildRange(preset, start, end, month) {
    if (!preset || preset === 'card') return rangeInfo()
    if (preset === 'today') return daysRange(1)
    if (/^\d+$/.test(String(preset))) return daysRange(Number(preset))
    if (preset === 'month') return monthRange()
    if (preset === 'lastMonth') {
      const t = todayDate()
      const first = new Date(t.getFullYear(), t.getMonth() - 1, 1)
      const last = new Date(t.getFullYear(), t.getMonth(), 0)
      return { type: 'month', start: ymd(first), end: ymd(last), short: '上月', label: `上月（${ymd(first)} ~ ${ymd(last)}）` }
    }
    if (preset === 'year') {
      const t = todayDate()
      const first = new Date(t.getFullYear(), 0, 1)
      return { type: 'year', start: ymd(first), end: ymd(t), short: '今年', label: `今年（${ymd(first)} ~ ${ymd(t)}）` }
    }
    if (preset === 'monthPick') {
      const t = todayDate()
      const def = `${t.getFullYear()}-${pad2(t.getMonth() + 1)}`
      const m = /^\d{4}-\d{2}$/.test(String(month || '')) ? String(month) : def
      const [y, mo] = m.split('-').map(Number)
      const first = new Date(y, mo - 1, 1)
      const last = new Date(y, mo, 0)
      return {
        type: 'monthPick',
        month: m,
        start: ymd(first),
        end: ymd(last),
        short: m,
        label: `${y}年${mo}月（${ymd(first)} ~ ${ymd(last)}）`,
      }
    }
    let s = start
    let e = end
    if (!s || !e) {
      e = e || ymd(todayDate())
      s = s || ymd(addDays(todayDate(), -6))
    }
    if (s > e) { const t = s; s = e; e = t }
    return { type: 'custom', start: s, end: e, short: `${s} ~ ${e}`, label: `自定义（${s} ~ ${e}）` }
  }

  /* 供应商 / 平台下拉选项（会话内缓存） */
  let facetCache = null
  let facetPromise = null
  function peekFacets() { return facetCache || { suppliers: [], platforms: [] } }
  async function getFacets() {
    if (facetCache) return facetCache
    if (!facetPromise) {
      facetPromise = (async () => {
        try {
          const raw = await Cloud.listFeishuFacets()
          const uniq = (arr) => Array.from(new Set((arr || []).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'zh-CN'))
          facetCache = { suppliers: uniq(raw.suppliers), platforms: uniq(raw.platforms) }
          return facetCache
        } catch (e) {
          facetPromise = null
          throw e
        }
      })()
    }
    return facetPromise
  }

  /* 客户端筛选：供应商 + 平台 + 关键词（账号/标题/话题） */
  function filterRows(rows, filters) {
    const f = filters || {}
    const supplier = f.supplier || ''
    const platform = f.platform || ''
    const kw = String(f.keyword || '').trim().toLowerCase()
    return (rows || []).filter((r) => {
      if (supplier && r.supplier !== supplier) return false
      if (platform && r.platform !== platform) return false
      if (kw) {
        const hay = `${r.account || ''} ${r.title || ''} ${r.topic || ''} ${r.supplier || ''}`.toLowerCase()
        if (!hay.includes(kw)) return false
      }
      return true
    })
  }

  function filterLabel(filters, range) {
    const f = filters || {}
    const parts = []
    if (range) parts.push(range.label)
    parts.push(f.supplier || '全部供应商')
    parts.push(f.platform || '全部平台')
    if (f.keyword && String(f.keyword).trim()) parts.push(`关键词「${String(f.keyword).trim()}」`)
    return parts.join(' · ')
  }

  function normalizePublish(r) {
    return {
      supplier: r.supplier || '未标注',
      account: r.account || '未标注',
      platform: r.platform || '未标注',
      title: r.title || '',
      fans: num(r.fans),
      cost: num(r.cost),
      play: num(r.play), // 单位：万
      like: num(r.like_count),
      collect: num(r.collect_count),
      comment: num(r.comment_count),
      publish_date: r.publish_date || '',
      url: r.url || '',
      is_hot: r.is_hot || '',
      content_type: r.content_type || '',
      account_type: r.account_type || '',
      topic: r.topic || '',
    }
  }

  function normalizeSchedule(r) {
    return {
      supplier: r.supplier || '未标注',
      account: r.account || '未标注',
      platform: r.platform || '未标注',
      plan_date: r.plan_date || '',
      cost: num(r.cost),
    }
  }

  async function metaOrNull() {
    try {
      return await Cloud.loadFeishuMeta()
    } catch (e) {
      return null
    }
  }

  /* 已完成记录：按数据范围卡的时间窗向云数据库查询（服务端按日期过滤） */
  async function getPublish(range) {
    const rng = range || rangeInfo()
    try {
      const [rows, meta] = await Promise.all([
        Cloud.listFeishuPublish(rng.start, rng.end),
        metaOrNull(),
      ])
      const hasSnapshot = meta && (Number(meta.publish_count) > 0 || Number(meta.schedule_count) > 0)
      if (!rows.length) {
        if (hasSnapshot) return { rows: [], isDemo: false, error: null, meta, range: rng }
        return { rows: window.DemoData.publish, isDemo: true, error: UNSYNCED, meta, range: rng }
      }
      const list = rows.map(normalizePublish).sort((a, b) => String(b.publish_date).localeCompare(String(a.publish_date)))
      return { rows: list, isDemo: false, error: null, meta, range: rng }
    } catch (e) {
      const meta = await metaOrNull()
      return { rows: window.DemoData.publish, isDemo: true, error: '读取飞书快照失败：' + (e.message || e), meta, range: rng }
    }
  }

  /* 未完成记录：一次性取回全部（数量小），由前端按"计划日期 ≤ 今天"判定应发未发 */
  async function getSchedule() {
    try {
      const [rows, meta] = await Promise.all([Cloud.listFeishuSchedule(), metaOrNull()])
      const hasSnapshot = meta && (Number(meta.publish_count) > 0 || Number(meta.schedule_count) > 0)
      if (!rows.length && !hasSnapshot) {
        return { rows: window.DemoData.schedule, isDemo: true, error: UNSYNCED, meta }
      }
      return { rows: rows.map(normalizeSchedule), isDemo: false, error: null, meta }
    } catch (e) {
      const meta = await metaOrNull()
      return { rows: window.DemoData.schedule, isDemo: true, error: '读取飞书快照失败：' + (e.message || e), meta }
    }
  }

  async function getCompetitors() {
    // 飞书里暂无竞品内容表，竞品分析先保留演示数据
    return { rows: window.DemoData.competitors, isDemo: true, error: '竞品数据暂未接入飞书表，当前展示演示数据' }
  }

  /* 应发未发：未完成（完成情况未勾选），且计划日期落在当前筛选的时间窗内。
   * 说明：飞书里已完成与未完成是同一行记录的两种状态，所以未完成表里的
   * 每一条本身就是"应发未发"，不需要再跟已发布表按账号去猜。
   * 时间窗：计划日期 >= 起点，且 <= min(终点, 今天)，未来排期不算漏更。 */
  function getMissing(schedule, range) {
    const today = ymd(todayDate())
    const monthStart = today.slice(0, 8) + '01'
    const from = (range && range.start) || monthStart
    const to = range && range.end && range.end < today ? range.end : today
    return (schedule || [])
      .filter((s) => s.plan_date && s.plan_date >= from && s.plan_date <= to)
      .map((s) => ({
        supplier: s.supplier,
        account: s.account,
        platform: s.platform,
        plan_date: s.plan_date,
        overdue: s.plan_date < today,
        dueToday: s.plan_date === today,
      }))
      .sort((a, b) => String(a.plan_date).localeCompare(String(b.plan_date)))
  }

  /* 兼容旧调用：带 range 时按新口径；不带 range 时按数据范围卡 */
  function computeMissing(schedule, publish) {
    return getMissing(schedule, rangeInfo())
  }

  async function syncFromFeishu(mode) {
    const isIncr = mode === 'incremental'
    try {
      const r = await Cloud.requestSync(mode)
      return { ok: true, message: r.message || (isIncr ? '飞书数据已增量同步' : '已从飞书同步最新数据') }
    } catch (e) {
      return { ok: false, reason: e.message || '当前运行方式不支持实时拉取' }
    }
  }

  /* 每天自动同步的计划任务状态（异步刷新后回填到横幅，不阻塞页面渲染） */
  let scheduleCache
  let scheduleFetchedAt = 0
  function scheduleLineHtml() {
    const info = scheduleCache
    if (!info || info.ok === false) return ''
    if (info.installed) {
      const at = info.at || '21:00'
      const next = info.nextRun ? ` · 下次 ${App.esc(info.nextRun)}` : ''
      return `<span class="tag green">自动同步</span> 每天 ${App.esc(at)} 由本机计划任务拉取飞书${next}`
    }
    return '自动同步未开启：在项目目录运行 python scripts/daily_sync.py install 可注册每天 21:00 拉取'
  }

  function updateScheduleNodes() {
    if (typeof document === 'undefined') return
    const html = scheduleLineHtml()
    document.querySelectorAll('[data-schedule-line]').forEach((el) => {
      el.innerHTML = html
      el.style.display = html ? '' : 'none'
    })
  }

  async function refreshSchedule(force) {
    if (!force && scheduleCache !== undefined && Date.now() - scheduleFetchedAt < 60000) return scheduleCache
    let info = null
    try {
      info = typeof Cloud.loadScheduleInfo === 'function' ? await Cloud.loadScheduleInfo() : null
    } catch (e) {
      info = null
    }
    scheduleCache = info
    scheduleFetchedAt = Date.now()
    updateScheduleNodes()
    return info
  }

  /* 当前范围统计（前端按筛选后的行实时计算，不读同步脚本写的全表数字） */
  function liveBanner(meta, range, stats) {
    const when = meta && meta.synced_at ? App.fmtDate(meta.synced_at) : '刚刚'
    const rows = (stats && Array.isArray(stats.rows)) ? stats.rows : null
    const missing = (stats && Array.isArray(stats.missing)) ? stats.missing : null

    let statLine = ''
    if (rows) {
      const s = summarize(rows)
      const suppliers = bySupplier(rows).length
      let text = `当前筛选下已完成 <b>${s.count}</b> 条（${suppliers} 家供应商，其中 ${s.pending} 条数据待回收）`
      if (missing) {
        const overdue = missing.filter((m) => m.overdue).length
        const dueToday = missing.filter((m) => m.dueToday).length
        text += `；应发未发 <b>${missing.length}</b> 个账号（已逾期 ${overdue} · 今日待发 ${dueToday}）`
      }
      statLine = `<div class="small" style="margin-top:8px">${text}</div>`
    }

    const mode = meta && meta.mode
    const changed = meta && Number(meta.changed) > 0 ? ` · 变更 ${Number(meta.changed)} 条` : ''
    const modeNote = mode === 'incremental' ? `（增量同步${changed}）` : (mode === 'full' ? '（全量同步）' : '')
    const rangeLine = range
      ? `<div class="small" style="margin-top:8px">当前统计范围：<span class="tag purple">${App.esc(range.label)}</span></div>`
      : ''
    const schHtml = scheduleLineHtml()
    const schLine = `<div class="small" data-schedule-line style="margin-top:6px${schHtml ? '' : ';display:none'}">${schHtml}</div>`
    return `
      <div class="card deep" style="padding:14px 18px;margin-bottom:20px;border-color:rgba(57,255,136,.22)">
        <div class="row-between" style="flex-wrap:wrap">
          <div class="inline">
            <span class="live-flag">飞书已接通</span>
            <span class="small muted">${App.esc((meta && meta.source) || '飞书 · 内容营销看板')} · 同步于 ${App.esc(when)}${modeNote}</span>
          </div>
          <span class="small muted">按筛选条件实时统计</span>
        </div>
        ${statLine}
        ${rangeLine}
        ${schLine}
      </div>`
  }

  /* 演示数据标识条：所有使用演示数据的页面都必须显示 */
  function demoBanner(error) {
    return `
      <div class="card deep" style="padding:14px 18px;margin-bottom:20px;border-color:rgba(255,181,98,.25)">
        <div class="row-between" style="flex-wrap:wrap">
          <div class="inline">
            <span class="demo-flag">演示数据</span>
            <span class="small muted">${App.esc(error || '飞书数据未接通')}</span>
          </div>
          <span class="small muted">在 WorkBuddy 里说「同步飞书数据」后这里会显示真实数据</span>
        </div>
      </div>`
  }

  /* 汇总指标（play 单位仍是万；互动 = 赞+藏+评；CPM = 千次播放成本；CPE = 单次互动成本） */
  function summarize(publish) {
    const sum = (k) => publish.reduce((a, p) => a + (Number(p[k]) || 0), 0)
    const play = sum('play')
    const like = sum('like')
    const collect = sum('collect')
    const comment = sum('comment')
    const cost = sum('cost')
    const engagement = like + collect + comment
    const impressions = play * 10000
    return {
      count: publish.length,
      play,
      like,
      collect,
      comment,
      engagement,
      cost,
      ratio: like > 0 ? comment / like : null,
      cpm: impressions > 0 ? (cost / impressions) * 1000 : null,
      cpe: engagement > 0 ? cost / engagement : null,
      avgPlay: publish.length ? play / publish.length : 0,
      avgCost: publish.length ? cost / publish.length : 0,
      engagementRate: impressions > 0 ? (engagement / impressions) * 100 : null,
      pending: publish.filter((p) => !Number(p.play) && !Number(p.like)).length,
    }
  }

  /* 按供应商聚合，用于排行与评分 */
  function bySupplier(publish) {
    const map = {}
    for (const p of publish) {
      const s = (map[p.supplier] = map[p.supplier] || {
        supplier: p.supplier, count: 0, play: 0, like: 0, collect: 0, comment: 0, cost: 0,
      })
      s.count += 1
      s.play += Number(p.play) || 0
      s.like += Number(p.like) || 0
      s.collect += Number(p.collect) || 0
      s.comment += Number(p.comment) || 0
      s.cost += Number(p.cost) || 0
    }
    return Object.values(map).map((s) => ({
      ...s,
      ratio: s.like > 0 ? s.comment / s.like : 0,
      cpm: s.play > 0 ? s.cost / s.play : 0,
    }))
  }

  window.DataSource = {
    getPublish, getSchedule, getCompetitors,
    rangeInfo, parseRange, monthRange, buildRange, todayStr,
    getFacets, peekFacets, filterRows, filterLabel,
    getMissing, computeMissing,
    syncFromFeishu,
    refreshSchedule,
    liveBanner, demoBanner,
    summarize, bySupplier,
  }
})();
