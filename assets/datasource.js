/* 数据接入层：飞书连接器已授权，由 scripts/sync_feishu.py 把「内容营销看板」
 * 同步到云数据库快照表（feishu_publish / feishu_schedule / feishu_sync_meta）。
 * 页面只读快照；快照为空时才退回演示数据并明确标注。
 */
(function () {
  const UNSYNCED = '飞书已授权，但云端还没有同步快照；在 WorkBuddy 里说「同步飞书数据」即可拉取'

  function num(v) {
    const n = Number(v)
    return isFinite(n) ? n : 0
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

  /* 统一返回结构：{ rows, error }；rows 为 null 表示当前不可用 */
  async function readFeishu(kind) {
    try {
      if (kind === 'publish') {
        const rows = await Cloud.listFeishuPublish()
        if (!rows.length) return { rows: null, error: UNSYNCED }
        return { rows: rows.map(normalizePublish), error: null }
      }
      if (kind === 'schedule') {
        const rows = await Cloud.listFeishuSchedule()
        if (!rows.length) {
          const pub = await Cloud.listFeishuPublish()
          if (!pub.length) return { rows: null, error: UNSYNCED }
          return { rows: [], error: null }
        }
        return { rows: rows.map(normalizeSchedule), error: null }
      }
      if (kind === 'competitors') {
        // 飞书里暂无竞品内容表，竞品分析先保留演示数据
        return { rows: null, error: '竞品数据暂未接入飞书表，当前展示演示数据' }
      }
      return { rows: null, error: '未知数据类型' }
    } catch (e) {
      return { rows: null, error: '读取飞书快照失败：' + (e.message || e) }
    }
  }

  async function metaOrNull() {
    try {
      return await Cloud.loadFeishuMeta()
    } catch (e) {
      return null
    }
  }

  async function getPublish() {
    const [r, meta] = await Promise.all([readFeishu('publish'), metaOrNull()])
    if (r.rows) return { rows: r.rows, isDemo: false, error: null, meta }
    return { rows: window.DemoData.publish, isDemo: true, error: r.error, meta }
  }

  async function getSchedule() {
    const [r, meta] = await Promise.all([readFeishu('schedule'), metaOrNull()])
    if (r.rows) return { rows: r.rows, isDemo: false, error: null, meta }
    return { rows: window.DemoData.schedule, isDemo: true, error: r.error, meta }
  }

  async function getCompetitors() {
    const r = await readFeishu('competitors')
    if (r.rows) return { rows: r.rows, isDemo: false, error: null }
    return { rows: window.DemoData.competitors, isDemo: true, error: r.error }
  }

  function liveBanner(meta) {
    const when = meta && meta.synced_at ? App.fmtDate(meta.synced_at) : '刚刚'
    const note = meta && meta.note ? meta.note : ''
    return `
      <div class="card deep" style="padding:14px 18px;margin-bottom:20px;border-color:rgba(57,255,136,.22)">
        <div class="row-between" style="flex-wrap:wrap">
          <div class="inline">
            <span class="live-flag">飞书已接通</span>
            <span class="small muted">${App.esc((meta && meta.source) || '飞书 · 内容营销看板')} · 同步于 ${App.esc(when)}</span>
          </div>
          <span class="small muted">${App.esc(note || '当前为最近一次同步的数据')}</span>
        </div>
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

  /* 漏更比对：应发清单 vs 实际发布 */
  function computeMissing(schedule, publish) {
    const published = new Set(publish.map((p) => `${p.supplier}|${p.account}`))
    return schedule
      .filter((s) => !published.has(`${s.supplier}|${s.account}`))
      .map((s) => ({ supplier: s.supplier, account: s.account, platform: s.platform, plan_date: s.plan_date || '' }))
  }

  /* 汇总指标（播放单位为万；评赞比 = 评论量 ÷ 点赞量） */
  function summarize(publish) {
    const sum = (k) => publish.reduce((a, p) => a + (Number(p[k]) || 0), 0)
    const play = sum('play')
    const like = sum('like')
    const comment = sum('comment')
    const cost = sum('cost')
    return {
      count: publish.length,
      play,
      like,
      collect: sum('collect'),
      comment,
      cost,
      ratio: like > 0 ? comment / like : 0,
      cpm: play > 0 ? cost / play : 0,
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
    liveBanner, demoBanner,
    computeMissing, summarize, bySupplier,
  }
})();
