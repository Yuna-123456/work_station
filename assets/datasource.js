/* 批次3：数据接入层
 * 飞书读取方式在开发前验证结果：飞书连接器处于未授权状态（auth-required），
 * 无法从本地网页直连读取。按 PRD 第 8 节：显示"当前为演示数据"，不静默用空数据。
 * 接入方式一旦打通，只需替换 readFeishu 的实现，上层无需改动。
 */
(function () {
  const { toast } = App

  /* 统一返回结构：{ rows, isDemo, error } */
  async function readFeishu(kind) {
    // 预留：飞书授权打通后在此实现真实读取
    return { rows: null, isDemo: false, error: '飞书连接器未授权，暂无法直连读取' }
  }

  async function getPublish() {
    const r = await readFeishu('publish')
    if (r.rows) return { rows: r.rows, isDemo: false, error: null }
    return { rows: window.DemoData.publish, isDemo: true, error: r.error }
  }

  async function getSchedule() {
    const r = await readFeishu('schedule')
    if (r.rows) return { rows: r.rows, isDemo: false, error: null }
    return { rows: window.DemoData.schedule, isDemo: true, error: r.error }
  }

  async function getCompetitors() {
    const r = await readFeishu('competitors')
    if (r.rows) return { rows: r.rows, isDemo: false, error: null }
    return { rows: window.DemoData.competitors, isDemo: true, error: r.error }
  }

  /* 演示数据标识条：所有使用演示数据的页面都必须显示 */
  function demoBanner(error) {
    return `
      <div class="card deep" style="padding:14px 18px;margin-bottom:20px;border-color:rgba(255,181,98,.25)">
        <div class="row-between">
          <div class="inline">
            <span class="demo-flag">演示数据</span>
            <span class="small muted">${App.esc(error || '飞书数据未接通')}</span>
          </div>
          <span class="small muted">接通飞书后这里会显示真实数据</span>
        </div>
      </div>`
  }

  /* 漏更比对：应发清单 vs 实际发布 */
  function computeMissing(schedule, publish) {
    const published = new Set(publish.map((p) => `${p.supplier}|${p.account}`))
    return schedule
      .filter((s) => !published.has(`${s.supplier}|${s.account}`))
      .map((s) => ({ supplier: s.supplier, account: s.account, platform: s.platform }))
  }

  /* 汇总指标 */
  function summarize(publish) {
    const sum = (k) => publish.reduce((a, p) => a + (Number(p[k]) || 0), 0)
    const play = sum('play')
    const like = sum('like')
    const cost = sum('cost')
    return {
      count: publish.length,
      play,
      like,
      collect: sum('collect'),
      comment: sum('comment'),
      cost,
      // 评赞比：点赞 / 播放（口径卡可覆盖，此处为默认值）
      ratio: play > 0 ? like / play : 0,
      cpm: play > 0 ? cost / play : 0,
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
      ratio: s.play > 0 ? s.like / s.play : 0,
      cpm: s.play > 0 ? s.cost / s.play : 0,
    }))
  }

  window.DataSource = { getPublish, getSchedule, getCompetitors, demoBanner, computeMissing, summarize, bySupplier }
})();
