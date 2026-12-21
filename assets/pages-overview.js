/* 内容营销总览：8 项 KPI + 趋势图 + 结构占比 + CPM/CPE 效率排行
 * 数据来自飞书快照（已发布 + 待发排期）；切片器与数据中心复用同一套组件，
 * 切换时间 / 供应商 / 平台 / 关键词后全部图表即时重算。 */
(function () {
  const { esc, fmtNum, fmtMoney } = App
  const DS = window.DataSource
  const CH = window.Charts

  const TREND_CONF = {
    count: {
      tab: '发布总数',
      bars: { key: 'count', name: '发布条数', color: '#39FF88', fmt: 'int', unit: '条' },
      line: { key: 'play', name: '播放量', color: '#A78BFA', fmt: 'wan', unit: '万', axis: 'right' },
    },
    play: {
      tab: '总播放量',
      bars: { key: 'play', name: '播放量', color: '#39FF88', fmt: 'wan', unit: '万' },
      line: { key: 'engagement', name: '互动量', color: '#FFB562', fmt: 'count', unit: '次', axis: 'right' },
    },
    engagement: {
      tab: '总互动量',
      bars: { key: 'engagement', name: '互动量', color: '#39FF88', fmt: 'count', unit: '次' },
      line: { key: 'play', name: '播放量', color: '#A78BFA', fmt: 'wan', unit: '万', axis: 'right' },
    },
    cost: {
      tab: '总费用',
      bars: { key: 'cost', name: '总费用', color: '#39FF88', fmt: 'money', unit: '元' },
      line: { key: 'planCost', name: '投放金额', color: '#38BDF8', fmt: 'money', unit: '元' },
    },
    planCount: {
      tab: '投放数量',
      bars: { key: 'planCount', name: '投放数量', color: '#39FF88', fmt: 'int', unit: '条' },
      line: { key: 'count', name: '已发布', color: '#FFB562', fmt: 'int', unit: '条' },
    },
    planCost: {
      tab: '投放金额',
      bars: { key: 'planCost', name: '投放金额', color: '#39FF88', fmt: 'money', unit: '元' },
      line: { key: 'cost', name: '已发布费用', color: '#38BDF8', fmt: 'money', unit: '元' },
    },
  }

  /* 标签页偏好会话内保留 */
  const pref = { metric: 'count', donutDim: 'platform', donutMetric: 'play', rankDim: 'supplier', rankMetric: 'cpm' }
  let view = null
  let ui = null

  function moneySmart(n) {
    const v = Number(n) || 0
    if (v >= 1000000) return '¥' + fmtNum(v / 10000, 1) + '万'
    return fmtMoney(v)
  }

  function parseYmd(s) {
    const [y, m, d] = String(s).split('-').map(Number)
    return new Date(y, (m || 1) - 1, d || 1)
  }
  function p2(n) { return String(n).padStart(2, '0') }

  /* 时间桶：区间 ≤ 45 天按日，否则按月 */
  function makeBuckets(rng) {
    const s = parseYmd(rng.start)
    const e = parseYmd(rng.end)
    const days = Math.max(1, Math.round((e - s) / 86400000) + 1)
    const list = []
    if (days <= 45) {
      for (let i = 0; i < days; i++) {
        const d = new Date(s.getFullYear(), s.getMonth(), s.getDate() + i)
        const key = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
        list.push({ key, label: key.slice(5), full: key })
      }
      return { grain: 'day', list }
    }
    const sameYear = s.getFullYear() === e.getFullYear()
    const cur = new Date(s.getFullYear(), s.getMonth(), 1)
    while (cur <= e) {
      const y = cur.getFullYear()
      const m = cur.getMonth() + 1
      const key = `${y}-${p2(m)}`
      list.push({ key, label: sameYear ? `${m}月` : `${String(y).slice(2)}-${p2(m)}`, full: `${y}年${m}月` })
      cur.setMonth(cur.getMonth() + 1)
    }
    return { grain: 'month', list }
  }

  function buildTrend(rows, schRows, rng) {
    const plan = makeBuckets(rng)
    const idx = {}
    plan.list.forEach((b, i) => { idx[b.key] = i })
    const buckets = plan.list.map(() => ({ count: 0, play: 0, engagement: 0, cost: 0, schCount: 0, schCost: 0 }))
    const keyOf = (d) => (plan.grain === 'day' ? String(d) : String(d).slice(0, 7))

    rows.forEach((r) => {
      if (!r.publish_date) return
      const i = idx[keyOf(r.publish_date)]
      if (i === undefined) return
      const b = buckets[i]
      b.count += 1
      b.play += Number(r.play) || 0
      b.cost += Number(r.cost) || 0
      b.engagement += (Number(r.like) || 0) + (Number(r.collect) || 0) + (Number(r.comment) || 0)
    })
    schRows.forEach((s) => {
      if (!s.plan_date) return
      const i = idx[keyOf(s.plan_date)]
      if (i === undefined) return
      buckets[i].schCount += 1
      buckets[i].schCost += Number(s.cost) || 0
    })
    buckets.forEach((b) => {
      b.planCount = b.count + b.schCount
      b.planCost = b.cost + b.schCost
    })
    return { grain: plan.grain, labels: plan.list.map((b) => b.label), tips: plan.list.map((b) => b.full), buckets }
  }

  function computeKpi(rows, schRows) {
    let play = 0, like = 0, collect = 0, comment = 0, cost = 0
    rows.forEach((r) => {
      play += Number(r.play) || 0
      like += Number(r.like) || 0
      collect += Number(r.collect) || 0
      comment += Number(r.comment) || 0
      cost += Number(r.cost) || 0
    })
    const engagement = like + collect + comment
    const impressions = play * 10000
    const schCost = schRows.reduce((a, s) => a + (Number(s.cost) || 0), 0)
    return {
      count: rows.length,
      play,
      like,
      collect,
      comment,
      engagement,
      cost,
      avgPlay: rows.length ? play / rows.length : 0,
      avgCost: rows.length ? cost / rows.length : 0,
      pending: rows.filter((r) => !Number(r.play) && !Number(r.like)).length,
      cpm: impressions > 0 ? (cost / impressions) * 1000 : null,
      cpe: engagement > 0 ? cost / engagement : null,
      engagementRate: impressions > 0 ? (engagement / impressions) * 100 : null,
      planCount: rows.length + schRows.length,
      planCost: cost + schCost,
      scheduleCount: schRows.length,
      scheduleCost: schCost,
    }
  }

  function playHtml(wan) {
    if (wan >= 10000) return `${fmtNum(wan / 10000, 2)}<span class="metric-unit">亿次</span>`
    return `${fmtNum(wan, 1)}<span class="metric-unit">万</span>`
  }
  function countHtml(n, unit = '次') {
    if (n >= 10000) return `${fmtNum(n / 10000, 1)}<span class="metric-unit">万${unit}</span>`
    return `${fmtNum(n, 0)}<span class="metric-unit">${unit}</span>`
  }

  function setSeg(el, items, active, onPick) {
    if (!el) return
    el.style.display = ''
    el.innerHTML = items
      .map(([v, label]) => `<button type="button" class="seg-btn${v === active ? ' active' : ''}" data-v="${esc(v)}">${esc(label)}</button>`)
      .join('')
    el.querySelectorAll('.seg-btn').forEach((b) => {
      b.onclick = () => onPick(b.dataset.v)
    })
  }

  function renderKpi() {
    if (!ui || !view) return
    const k = view.kpi
    const cards = [
      {
        key: 'count', label: '发布总数', valueHtml: countHtml(k.count, '条'),
        foot: k.pending ? `其中 ${fmtNum(k.pending, 0)} 条数据待回收` : '已发布内容，播放与互动已回收',
      },
      {
        key: 'play', label: '总播放量', valueHtml: playHtml(k.play),
        foot: k.count ? `篇均 ${fmtNum(k.avgPlay, 2)} 万播放` : '暂无已发布内容',
      },
      {
        key: 'engagement', label: '总互动量', valueHtml: countHtml(k.engagement, '次'),
        foot: k.engagementRate != null ? `互动率 ${k.engagementRate.toFixed(2)}%（互动 ÷ 播放）` : '点赞 + 评论 + 收藏',
      },
      {
        key: 'cost', label: '总费用', valueHtml: esc(moneySmart(k.cost)),
        foot: k.count ? `篇均 ${fmtMoney(k.avgCost)}` : '暂无已发布费用',
      },
      {
        key: 'planCount', label: '投放数量', valueHtml: countHtml(k.planCount, '条'),
        foot: `已发布 ${fmtNum(k.count, 0)} · 待发排期 ${fmtNum(k.scheduleCount, 0)}`,
      },
      {
        key: 'planCost', label: '投放金额', valueHtml: esc(moneySmart(k.planCost)),
        foot: `已发布 ${moneySmart(k.cost)} · 待发预算 ${moneySmart(k.scheduleCost)}`,
      },
      {
        key: 'cpm', label: 'CPM · 千次播放成本',
        valueHtml: k.cpm == null ? '—' : '¥' + k.cpm.toFixed(k.cpm >= 100 ? 1 : 2),
        foot: '总费用 ÷ 总播放量 × 1000',
      },
      {
        key: 'cpe', label: 'CPE · 单次互动成本',
        valueHtml: k.cpe == null ? '—' : '¥' + k.cpe.toFixed(k.cpe >= 10 ? 1 : 2),
        foot: '总费用 ÷ 总互动量',
      },
    ]
    ui.kpiBox.innerHTML = cards
      .map((c) => {
        const active = c.key !== 'cpm' && c.key !== 'cpe' && pref.metric === c.key
        return `<button type="button" class="card deep ov-kpi${active ? ' active' : ''}" data-kpi="${c.key}" title="${c.key === 'cpm' || c.key === 'cpe' ? '点击跳到效率排行并切换指标' : '点击切换趋势图指标'}">
          <div class="ov-kpi-label">${esc(c.label)}</div>
          <div class="metric sm">${c.valueHtml}</div>
          <div class="ov-kpi-foot">${esc(c.foot)}</div>
        </button>`
      })
      .join('')

    ui.kpiBox.querySelectorAll('.ov-kpi').forEach((b) => {
      b.onclick = () => {
        const key = b.dataset.kpi
        if (key === 'cpm' || key === 'cpe') {
          pref.rankMetric = key
          renderRank()
          if (ui.rankCard.scrollIntoView) ui.rankCard.scrollIntoView({ behavior: 'smooth', block: 'center' })
        } else if (TREND_CONF[key]) {
          pref.metric = key
          renderTrend()
          renderKpi()
        }
      }
    })
  }

  function renderTrend() {
    if (!ui || !view || view.empty) return
    const conf = TREND_CONF[pref.metric] || TREND_CONF.count
    const b = view.trend.buckets
    const series = [
      { ...conf.bars, type: 'bar', values: b.map((x) => x[conf.bars.key]) },
    ]
    if (conf.line) series.push({ ...conf.line, type: 'line', values: b.map((x) => x[conf.line.key]) })

    setSeg(ui.trendTabs, Object.keys(TREND_CONF).map((k) => [k, TREND_CONF[k].tab]), pref.metric, (v) => {
      pref.metric = v
      renderTrend()
      renderKpi()
    })
    ui.trendTitle.textContent = conf.tab + '趋势'
    ui.trendSub.textContent = `${view.trend.grain === 'day' ? '按日聚合' : '按月聚合'} · 柱：${conf.bars.name} · 折线：${conf.line ? conf.line.name : '—'}`
    ui.trendChart.innerHTML = CH.combo({
      title: `${conf.tab}趋势`,
      labels: view.trend.labels,
      tips: view.trend.tips,
      series,
    })
  }

  function renderDonut() {
    if (!ui || !view || view.empty) return
    const rows = view.rows
    const dimKey = pref.donutDim
    const metric = pref.donutMetric
    const map = {}
    rows.forEach((r) => {
      const label = r[dimKey] || '未标注'
      const m = (map[label] = map[label] || { label, value: 0, count: 0 })
      m.count += 1
      if (metric === 'play') m.value += Number(r.play) || 0
      else if (metric === 'cost') m.value += Number(r.cost) || 0
      else if (metric === 'engagement') m.value += (Number(r.like) || 0) + (Number(r.collect) || 0) + (Number(r.comment) || 0)
      else m.value += 1
    })
    let items = Object.values(map).sort((a, b) => (b.value - a.value) || (b.count - a.count))
    // 平台是有限枚举（抖音/视频号/小红书/快手等），全部列出，不合并成「其他」；
    // 供应商数量多，超过 6 类时尾部合并为「其他」
    const TOP = 5
    if (dimKey !== 'platform' && items.length > TOP + 1) {
      const head = items.slice(0, TOP)
      const rest = items.slice(TOP)
      const restVal = rest.reduce((a, x) => a + x.value, 0)
      head.push({ label: `其他（${rest.length} 个）`, value: restVal, count: rest.reduce((a, x) => a + x.count, 0) })
      items = head
    }
    const fmt = metric === 'count' ? 'int' : metric === 'play' ? 'wan' : metric === 'cost' ? 'money' : 'count'
    const total = items.reduce((a, x) => a + x.value, 0)
    items.forEach((it) => { it.display = CH.valText(it.value, fmt) })
    const metricLabel = { count: '发布条数', play: '播放量', cost: '费用', engagement: '互动量' }[metric]
    const centerLabel = { count: '总发布条数', play: '总播放量', cost: '总费用', engagement: '总互动量' }[metric]
    const dimLabel = dimKey === 'platform' ? '平台' : '供应商'

    setSeg(ui.donutDim, [['platform', '按平台'], ['supplier', '按供应商']], dimKey, (v) => { pref.donutDim = v; renderDonut() })
    setSeg(ui.donutMetric, [['count', '发布'], ['play', '播放'], ['engagement', '互动'], ['cost', '费用']], metric, (v) => { pref.donutMetric = v; renderDonut() })
    ui.donutTitle.textContent = `${dimLabel} · ${metricLabel}占比`
    ui.donutBox.innerHTML = CH.donut({
      title: `${dimLabel}${metricLabel}占比`,
      items,
      fmt,
      centerValue: CH.valText(total, fmt),
      centerLabel,
    })
  }

  function renderRank() {
    if (!ui || !view || view.empty) return
    const rows = view.rows
    const dim = pref.rankDim
    const metric = pref.rankMetric
    const dimLabel = { supplier: '供应商', platform: '平台', account: '账号' }[dim]
    const map = {}
    rows.forEach((r) => {
      const supplier = r.supplier || '未标注'
      const platform = r.platform || '未标注'
      const account = r.account || '未标注'
      const key = dim === 'account' ? `${account}｜${platform}` : dim === 'platform' ? platform : supplier
      const m = (map[key] = map[key] || {
        key,
        label: dim === 'account' ? account : key,
        sub: dim === 'account' ? `${supplier} · ${platform}` : '',
        count: 0, play: 0, engagement: 0, cost: 0,
      })
      m.count += 1
      m.play += Number(r.play) || 0
      m.cost += Number(r.cost) || 0
      m.engagement += (Number(r.like) || 0) + (Number(r.collect) || 0) + (Number(r.comment) || 0)
    })

    let list = Object.values(map).map((x) => {
      const impressions = x.play * 10000
      return {
        ...x,
        cpm: x.cost > 0 && impressions > 0 ? (x.cost / impressions) * 1000 : null,
        cpe: x.cost > 0 && x.engagement > 0 ? x.cost / x.engagement : null,
      }
    })
    const qualified = metric === 'cpm'
      ? list.filter((x) => x.cpm != null && x.play >= 1)
      : list.filter((x) => x.cpe != null && x.engagement >= 100)
    qualified.sort((a, b) => a[metric] - b[metric])
    const top = qualified.slice(0, 8)

    setSeg(ui.rankDim, [['supplier', '供应商'], ['platform', '平台'], ['account', '账号']], dim, (v) => { pref.rankDim = v; renderRank() })
    setSeg(ui.rankMetric, [['cpm', '按 CPM'], ['cpe', '按 CPE']], metric, (v) => { pref.rankMetric = v; renderRank() })
    ui.rankTitle.textContent = `${dimLabel} · ${metric.toUpperCase()} 从低到高`
    const formula = metric === 'cpm'
      ? 'CPM = 总费用 ÷ 总播放量 × 1000（按发布日期归集到所选时间范围）'
      : 'CPE = 总费用 ÷ 总互动量（点赞 + 收藏 + 评论，按发布日期归集）'
    ui.rankFoot.textContent = metric === 'cpm'
      ? `${formula} · 仅统计费用 > 0 且播放 ≥ 1 万的${dimLabel}，共 ${qualified.length} 个达标；条越短越省（取前 ${top.length}）`
      : `${formula} · 仅统计费用 > 0 且互动 ≥ 100 的${dimLabel}，共 ${qualified.length} 个达标；条越短越省（取前 ${top.length}）`

    if (!top.length) {
      ui.rankBox.innerHTML = `<div class="empty-state">当前筛选下暂无可计算 ${metric.toUpperCase()} 的${dimLabel}（需费用 > 0 且${metric === 'cpm' ? '播放 ≥ 1 万' : '互动 ≥ 100'}）</div>`
      return
    }

    const max = top[top.length - 1][metric] || 1
    ui.rankBox.innerHTML = `<div class="ov-rank-list">${top
      .map((x, i) => {
        const w = Math.max(6, Math.round((x[metric] / max) * 100))
        const valText = metric === 'cpm'
          ? '¥' + x.cpm.toFixed(x.cpm >= 100 ? 1 : 2)
          : '¥' + x.cpe.toFixed(x.cpe >= 10 ? 1 : 2)
        const sub = x.sub || `${x.count} 条 · ${fmtNum(x.play, 1)} 万播放`
        const tip = `${x.label}${x.sub ? '（' + x.sub + '）' : ''}｜发布 ${x.count} 条｜播放 ${fmtNum(x.play, 1)} 万｜互动 ${fmtNum(x.engagement, 0)} 次｜费用 ${fmtMoney(x.cost)}｜CPM ${x.cpm == null ? '-' : '¥' + x.cpm.toFixed(2)}｜CPE ${x.cpe == null ? '-' : '¥' + x.cpe.toFixed(2)}`
        return `<div class="ov-rank-row" title="${esc(tip)}">
          <span class="ov-rank-no${i < 3 ? ' top' : ''}">${i + 1}</span>
          <span class="ov-rank-name"><b>${esc(x.label)}</b><em>${esc(sub)}</em></span>
          <span class="ov-rank-bar"><i style="width:${w}%"></i></span>
          <span class="ov-rank-val">${valText}</span>
        </div>`
      })
      .join('')}</div>`
  }

  function setLoading(on) {
    if (!ui) return
    ;[ui.kpiBox, ui.trendCard, ui.donutCard, ui.rankCard].forEach((el) => el.classList.toggle('is-loading', on))
  }

  function renderEmpty(pub, rng) {
    const msg = pub && pub.rows && pub.rows.length
      ? '当前筛选条件下没有记录，试试放宽供应商 / 平台 / 关键词，或切换时间范围。'
      : `所选时间范围（${rng.label}）内还没有已发布或待发排期记录，试试切换时间范围，或去「数据中心」拉取飞书数据。`
    ui.kpiBox.innerHTML = `<div class="card deep" style="grid-column:1/-1"><div class="empty-state">${esc(msg)}</div></div>`
    ui.trendChart.innerHTML = `<div class="empty-state">暂无可绘制的趋势数据</div>`
    ui.donutBox.innerHTML = `<div class="empty-state">暂无结构数据</div>`
    ui.rankBox.innerHTML = `<div class="empty-state">暂无效率排行数据</div>`
    ;[ui.trendTabs, ui.donutDim, ui.donutMetric, ui.rankDim, ui.rankMetric].forEach((el) => {
      if (!el) return
      el.innerHTML = ''
      el.style.display = 'none'
    })
    ui.trendTitle.textContent = '—'
    ui.trendSub.textContent = rng.label
    ui.donutTitle.textContent = '—'
    ui.rankTitle.textContent = '—'
    ui.rankFoot.textContent = ''
  }

  App.PAGES.overview = function (main) {
    const st = App.slicerState('overview')
    main.innerHTML = `
      <div class="page-head">
        <div>
          <h1 class="page-title">内容营销总览</h1>
          <p class="page-desc">飞书已发布与待发排期一屏看全：KPI、趋势、结构占比与 CPM / CPE 效率排行。切片器切换时间、供应商、平台后全部图表即时重算。</p>
        </div>
        <div class="inline head-actions">
          <a class="btn btn-ghost btn-sm" href="#/data" style="text-decoration:none">数据中心</a>
          <a class="btn btn-ghost btn-sm" href="#/data?tab=analysis" style="text-decoration:none">投放分析</a>
        </div>
      </div>
      <div id="slicerSlot"></div>
      <div id="demoSlot"></div>
      <div class="ov-kpis" id="kpiBox"></div>
      <div class="card section-gap" id="trendCard">
        <div class="row-between ov-card-head">
          <div>
            <div class="card-label" style="margin:0">趋势分析 · <span id="trendTitle">发布总数趋势</span></div>
            <div class="small muted" id="trendSub"></div>
          </div>
          <div class="seg" id="trendTabs"></div>
        </div>
        <div id="trendChart" class="ov-chart-body"></div>
      </div>
      <div class="grid split-4-6 section-gap">
        <div class="card" id="donutCard">
          <div class="card-label">结构占比 · <span id="donutTitle"></span></div>
          <div class="ov-controls">
            <div class="seg" id="donutDim"></div>
            <div class="seg" id="donutMetric"></div>
          </div>
          <div id="donutBox" class="ov-chart-body"></div>
          <div class="card-foot">按当前筛选范围内已发布内容归集；平台维度列出全部平台（费用 / 播放为 0 的为待回收项），供应商维度超过 6 类时尾部合并为「其他」</div>
        </div>
        <div class="card" id="rankCard">
          <div class="card-label">投放效率排行 · <span id="rankTitle"></span></div>
          <div class="ov-controls">
            <div class="seg" id="rankDim"></div>
            <div class="seg" id="rankMetric"></div>
          </div>
          <div id="rankBox" class="ov-chart-body"></div>
          <div class="card-foot" id="rankFoot"></div>
        </div>
      </div>
    `

    ui = {
      seq: 0,
      kpiBox: main.querySelector('#kpiBox'),
      trendCard: main.querySelector('#trendCard'),
      trendTabs: main.querySelector('#trendTabs'),
      trendTitle: main.querySelector('#trendTitle'),
      trendSub: main.querySelector('#trendSub'),
      trendChart: main.querySelector('#trendChart'),
      donutCard: main.querySelector('#donutCard'),
      donutDim: main.querySelector('#donutDim'),
      donutMetric: main.querySelector('#donutMetric'),
      donutTitle: main.querySelector('#donutTitle'),
      donutBox: main.querySelector('#donutBox'),
      rankCard: main.querySelector('#rankCard'),
      rankDim: main.querySelector('#rankDim'),
      rankMetric: main.querySelector('#rankMetric'),
      rankTitle: main.querySelector('#rankTitle'),
      rankBox: main.querySelector('#rankBox'),
      rankFoot: main.querySelector('#rankFoot'),
    }
    const demoSlot = main.querySelector('#demoSlot')
    const session = ui
    ui.kpiBox.innerHTML = `<div class="card deep" style="grid-column:1/-1"><div class="empty-state">正在读取飞书数据…</div></div>`
    ui.trendChart.innerHTML = `<div class="empty-state">读取中…</div>`
    ui.donutBox.innerHTML = `<div class="empty-state">读取中…</div>`
    ui.rankBox.innerHTML = `<div class="empty-state">读取中…</div>`

    async function load() {
      if (!ui || ui !== session) return
      const seq = ++session.seq
      setLoading(true)
      try {
        const rng = DS.buildRange(st.preset, st.start, st.end, st.month)
        const [pub, sch] = await Promise.all([DS.getPublish(rng), DS.getSchedule()])
        if (ui !== session || seq !== session.seq) return
        const rows = DS.filterRows(pub.rows, st)
        const schRows = DS.filterRows(sch.rows, st).filter((s) => s.plan_date && s.plan_date >= rng.start && s.plan_date <= rng.end)
        demoSlot.innerHTML = pub.isDemo ? DS.demoBanner(pub.error) : DS.liveBanner(pub.meta, rng, { rows })
        if (!rows.length && !schRows.length) {
          view = { empty: true, rows: [], schRows: [], rng }
          renderEmpty(pub, rng)
          return
        }
        view = {
          empty: false,
          rows,
          schRows,
          rng,
          flt: DS.filterLabel(st, rng),
          trend: buildTrend(rows, schRows, rng),
          kpi: computeKpi(rows, schRows),
        }
        renderKpi()
        renderTrend()
        renderDonut()
        renderRank()
      } catch (e) {
        if (ui !== session || seq !== session.seq) return
        toast('总览数据读取失败：' + (e.message || e), true)
        ui.kpiBox.innerHTML = `<div class="card deep" style="grid-column:1/-1"><div class="empty-state">读取失败，未使用空数据。请刷新或切换筛选重试。</div></div>`
        ui.trendChart.innerHTML = `<div class="empty-state">读取失败</div>`
        ui.donutBox.innerHTML = `<div class="empty-state">读取失败</div>`
        ui.rankBox.innerHTML = `<div class="empty-state">读取失败</div>`
      } finally {
        if (ui === session && seq === session.seq) setLoading(false)
      }
    }

    App.mountSlicer(main.querySelector('#slicerSlot'), 'overview', () => load())
    load()
  }
})();
