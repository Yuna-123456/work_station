/* 批次4：四个工位（分析 / 记录 / 审核 / 费用） */
(function () {
  const { toast, esc, fmtNum, fmtMoney } = App
  const DS = window.DataSource

  /* ---------- 播放 / 互动展示 ----------
     库里 play 以「万」存储（飞书回填 4 位小数）；不足 1 万时按精确次数显示，避免几百播放被舍成 0 */
  function playParts(wan) {
    const raw = Math.round((Number(wan) || 0) * 10000)
    if (raw >= 100000000) return { num: fmtNum(raw / 100000000, 2), unit: '亿' }
    if (raw >= 10000) return { num: fmtNum(raw / 10000, raw >= 100000 ? 1 : 2), unit: '万' }
    return { num: raw.toLocaleString('zh-CN'), unit: '次' }
  }
  function playText(wan) {
    const p = playParts(wan)
    return p.unit === '次' ? p.num : p.num + p.unit
  }
  function rawPlay(wan) { return Math.round((Number(wan) || 0) * 10000) }
  function compactCount(n) {
    const v = Number(n) || 0
    if (v >= 10000) return fmtNum(v / 10000, v >= 100000 ? 1 : 2) + '万'
    return fmtNum(v, 0)
  }
  function countParts(n) {
    const v = Number(n) || 0
    if (v >= 1000000) return { num: fmtNum(v / 10000, 1), unit: '万次' }
    return { num: fmtNum(v, 0), unit: '次' }
  }
  function costRateText(v) {
    if (v == null) return '—'
    const n = Number(v)
    return '¥' + n.toFixed(n >= 10 ? 1 : 2)
  }
  function isPendingRow(p) { return !Number(p.play) && !Number(p.like) }
  function safeUrl(u) {
    const s = String(u || '').trim()
    return /^https?:\/\//i.test(s) ? s : ''
  }

  function sourceBanner(r, rows, missing) {
    if (r.isDemo) return DS.demoBanner(r.error)
    return DS.liveBanner(r.meta, r.range, { rows: Array.isArray(rows) ? rows : r.rows, missing })
  }

  /* ---------- 切片器（总览 / 数据中心共用） ---------- */
  const SLICER_PRESETS = [
    { v: 'card', label: '跟随数据范围卡' },
    { v: 'today', label: '今日' },
    { v: '7', label: '近7天' },
    { v: '14', label: '近14天' },
    { v: '30', label: '近30天' },
    { v: 'month', label: '本月' },
    { v: 'lastMonth', label: '上月' },
    { v: 'monthPick', label: '按月份' },
    { v: 'year', label: '今年' },
    { v: 'custom', label: '自定义日期' },
  ]
  const slicerStates = {
    /* 数据中心：明细核对与投放分析共用同一份筛选条件 */
    data: { preset: 'card', start: '', end: '', month: '', supplier: '', platform: '', keyword: '' },
    overview: { preset: 'card', start: '', end: '', month: '', supplier: '', platform: '', keyword: '' },
  }

  /* 自定义下拉：菜单绝对定位在触发按钮正下方。
     原来用浏览器原生 <select>，选项重绘 / 页面重排后原生弹层会错位到视口左上角，这里一并替换掉 */
  function closeDropdowns(except) {
    document.querySelectorAll('.sel.open').forEach((w) => {
      if (w === except) return
      w.classList.remove('open')
      const m = w.querySelector('.sel-menu')
      const b = w.querySelector('.sel-btn')
      if (m) m.hidden = true
      if (b) b.setAttribute('aria-expanded', 'false')
    })
  }
  if (!window.__slicerDropdownBound) {
    window.__slicerDropdownBound = true
    document.addEventListener('click', () => closeDropdowns())
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDropdowns() })
  }

  function selectMarkup(field) {
    return `<div class="sel" data-f="${field}">
      <button type="button" class="sel-btn" aria-haspopup="listbox" aria-expanded="false"><span class="sel-text"></span><span class="sel-caret" aria-hidden="true"></span></button>
      <div class="sel-menu" role="listbox" hidden></div>
    </div>`
  }

  function makeSelect(wrap) {
    const btn = wrap.querySelector('.sel-btn')
    const labelEl = wrap.querySelector('.sel-text')
    const menu = wrap.querySelector('.sel-menu')
    let opts = []
    let value = ''
    let changeFn = null

    function paint() {
      const cur = opts.find((o) => o.value === value) || opts[0]
      labelEl.textContent = cur ? cur.label : ''
      btn.title = cur ? cur.label : ''
      menu.innerHTML = opts.map((o) =>
        `<button type="button" class="sel-opt${o.value === value ? ' active' : ''}" role="option" aria-selected="${o.value === value}" data-v="${esc(o.value)}">${esc(o.label)}</button>`
      ).join('')
    }
    function setOpen(open) {
      closeDropdowns(open ? wrap : null)
      wrap.classList.toggle('open', open)
      menu.hidden = !open
      btn.setAttribute('aria-expanded', open ? 'true' : 'false')
      if (open) {
        const cur = menu.querySelector('.sel-opt.active')
        if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest' })
      }
    }
    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      setOpen(menu.hidden)
    })
    menu.addEventListener('click', (e) => {
      const opt = e.target.closest('.sel-opt')
      if (!opt) return
      e.stopPropagation()
      const v = opt.dataset.v
      setOpen(false)
      if (v !== value) {
        value = v
        paint()
        if (changeFn) changeFn(value)
      }
    })
    wrap.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !menu.hidden) { setOpen(false); btn.focus() }
    })

    return {
      setOptions(list, current) {
        opts = list || []
        value = opts.some((o) => o.value === current) ? current : (opts[0] ? opts[0].value : '')
        paint()
        return value
      },
      get value() { return value },
      set value(v) {
        const sv = String(v == null ? '' : v)
        if (opts.some((o) => o.value === sv)) value = sv
        paint()
      },
      set onchange(fn) { changeFn = fn },
    }
  }

  function facetOptions(values, firstLabel) {
    return [{ value: '', label: firstLabel }].concat((values || []).map((v) => ({ value: v, label: v })))
  }

  function mountSlicer(container, key, onChange) {
    const st = slicerStates[key]
    const cardRange = DS.rangeInfo()
    const today = DS.todayStr()
    container.innerHTML = `
      <div class="card slicer">
        <div class="slicer-field time">
          <label>时间</label>
          ${selectMarkup('preset')}
        </div>
        <div class="slicer-field range" data-range>
          <label data-range-label>统计区间</label>
          <div class="range-summary" data-summary></div>
          <div class="range-box" data-dates style="display:none">
            <input type="date" data-f="start" max="${today}" aria-label="开始日期">
            <span class="muted">~</span>
            <input type="date" data-f="end" max="${today}" aria-label="结束日期">
          </div>
          <div class="range-box" data-monthpick style="display:none">
            <input type="month" data-f="month" max="${today.slice(0, 7)}" aria-label="选择月份">
          </div>
        </div>
        <div class="slicer-field supplier">
          <label>供应商</label>
          ${selectMarkup('supplier')}
        </div>
        <div class="slicer-field platform">
          <label>平台</label>
          ${selectMarkup('platform')}
        </div>
        <div class="slicer-field grow">
          <label>搜索</label>
          <input type="text" data-f="keyword" maxlength="40" placeholder="账号 / 标题关键词" value="${esc(st.keyword || '')}">
        </div>
        <div class="slicer-actions">
          <button class="btn btn-ghost btn-sm" data-f="reset">重置筛选</button>
        </div>
      </div>
    `
    const box = container.querySelector('.slicer')
    const preset = makeSelect(box.querySelector('[data-f=preset]'))
    const supplier = makeSelect(box.querySelector('[data-f=supplier]'))
    const platform = makeSelect(box.querySelector('[data-f=platform]'))
    const el = {
      preset, supplier, platform,
      start: box.querySelector('[data-f=start]'),
      end: box.querySelector('[data-f=end]'),
      month: box.querySelector('[data-f=month]'),
      keyword: box.querySelector('[data-f=keyword]'),
      reset: box.querySelector('[data-f=reset]'),
      dates: box.querySelector('[data-dates]'),
      monthWrap: box.querySelector('[data-monthpick]'),
      summary: box.querySelector('[data-summary]'),
      rangeLabel: box.querySelector('[data-range-label]'),
    }

    const presetOpts = SLICER_PRESETS.map((p) => ({
      value: p.v,
      label: p.v === 'card' ? `跟随数据范围卡（${cardRange.short}）` : p.label,
    }))
    preset.setOptions(presetOpts, st.preset)
    if (!st.month) st.month = today.slice(0, 7)
    st.supplier = supplier.setOptions(facetOptions(DS.peekFacets().suppliers, '全部供应商'), st.supplier)
    st.platform = platform.setOptions(facetOptions(DS.peekFacets().platforms, '全部平台'), st.platform)

    function syncDates() {
      const custom = st.preset === 'custom'
      const pickMonth = st.preset === 'monthPick'
      if (pickMonth && !/^\d{4}-\d{2}$/.test(String(st.month || ''))) st.month = today.slice(0, 7)
      const r = DS.buildRange(st.preset, st.start, st.end, st.month)
      box.classList.toggle('custom', custom)
      el.dates.style.display = custom ? '' : 'none'
      el.monthWrap.style.display = pickMonth ? '' : 'none'
      el.summary.style.display = custom || pickMonth ? 'none' : ''
      el.rangeLabel.textContent = custom ? '起止日期' : pickMonth ? '选择月份' : '统计区间'
      el.summary.textContent = `${r.start} ~ ${r.end}`
      el.summary.title = r.label
      el.start.value = r.start
      el.end.value = r.end
      el.month.value = st.month || today.slice(0, 7)
      if (custom) { st.start = r.start; st.end = r.end }
    }
    syncDates()

    DS.getFacets().then((fc) => {
      const s = supplier.setOptions(facetOptions(fc.suppliers, '全部供应商'), st.supplier)
      const p = platform.setOptions(facetOptions(fc.platforms, '全部平台'), st.platform)
      if (s !== st.supplier || p !== st.platform) {
        st.supplier = s
        st.platform = p
        onChange()
      }
    }).catch(() => {})

    let kwTimer = null
    const fire = () => onChange()
    preset.onchange = (v) => {
      const prev = st.preset
      st.preset = v
      if (v === 'custom') {
        const cur = DS.buildRange(prev, st.start, st.end, st.month)
        st.start = cur.start
        st.end = cur.end
      }
      if (v === 'monthPick') st.month = el.month.value || st.month || today.slice(0, 7)
      syncDates()
      fire()
    }
    el.start.onchange = () => {
      st.start = el.start.value
      st.end = el.end.value
      st.preset = 'custom'
      preset.value = 'custom'
      syncDates()
      fire()
    }
    el.end.onchange = () => {
      st.start = el.start.value
      st.end = el.end.value
      st.preset = 'custom'
      preset.value = 'custom'
      syncDates()
      fire()
    }
    el.month.onchange = () => {
      st.month = el.month.value || today.slice(0, 7)
      st.preset = 'monthPick'
      preset.value = 'monthPick'
      syncDates()
      fire()
    }
    supplier.onchange = (v) => { st.supplier = v; fire() }
    platform.onchange = (v) => { st.platform = v; fire() }
    el.keyword.oninput = () => {
      st.keyword = el.keyword.value
      clearTimeout(kwTimer)
      kwTimer = setTimeout(fire, 300)
    }
    el.reset.onclick = () => {
      Object.assign(st, { preset: 'card', start: '', end: '', month: '', supplier: '', platform: '', keyword: '' })
      preset.value = 'card'
      supplier.value = ''
      platform.value = ''
      el.keyword.value = ''
      syncDates()
      fire()
    }
  }

  /* 通用：AI 结果区 + 存档动作。
     同一页可能同时存在多个 AI 面板（数据中心：投放分析 / 竞品分析各一个），
     统一用 data-ai-* 定位，不再用全局 id，避免 id 冲突。 */
  function aiPanel(title) {
    return `
      <div class="card section-gap" data-ai-panel style="display:none">
        <div class="row-between">
          <div class="card-label" style="margin:0">${title}</div>
          <div class="inline">
            <span class="small muted" data-ai-status></span>
            <button class="btn btn-primary btn-sm" data-ai-save disabled>存入文件柜</button>
          </div>
        </div>
        <div class="ai-box" data-ai-box style="margin-top:14px"></div>
        <div class="field" data-ai-topic-row style="margin-top:14px;display:none">
          <label class="field-label">存档主题</label>
          <input type="text" data-ai-topic maxlength="60" placeholder="给这条结果起个名字">
        </div>
      </div>`
  }

  function bindAI(panel, { type, supplier, defaultTopic, onSaved }) {
    const box = panel.querySelector('[data-ai-box]')
    const status = panel.querySelector('[data-ai-status]')
    const btnSave = panel.querySelector('[data-ai-save]')
    const topicRow = panel.querySelector('[data-ai-topic-row]')
    const topicInput = panel.querySelector('[data-ai-topic]')
    let content = ''

    return {
      reset() {
        panel.style.display = 'none'
        box.textContent = ''
        box.classList.remove('streaming', 'empty')
        status.textContent = ''
        btnSave.disabled = true
        topicRow.style.display = 'none'
        content = ''
      },
      start() {
        panel.style.display = 'block'
        box.textContent = ''
        box.classList.remove('empty')
        box.classList.add('streaming')
        status.textContent = 'AI 分析中…'
        btnSave.disabled = true
        topicRow.style.display = 'none'
        content = ''
      },
      delta(d) {
        content += d
        box.textContent = content
      },
      done() {
        box.classList.remove('streaming')
        status.textContent = '已完成 · 请复核后存档'
        btnSave.disabled = false
        topicRow.style.display = 'block'
        topicInput.value = defaultTopic()
      },
      fail(msg) {
        box.classList.remove('streaming')
        box.classList.add('empty')
        box.textContent = '分析失败：' + msg + '。已保留你的输入，可重试。'
        status.textContent = '失败'
      },
      async save() {
        if (!content.trim()) return
        btnSave.disabled = true
        status.textContent = '存档中…'
        try {
          const row = await Cloud.saveArchive({
            type,
            topic: topicInput.value.trim() || defaultTopic(),
            supplier: supplier ? supplier() : '',
            content,
          })
          status.textContent = '已存档'
          toast('已存入文件柜：' + row.archive_name)
          if (onSaved) onSaved(row)
        } catch (e) {
          status.textContent = '存档失败'
          toast('存档失败，内容已保留在页面上：' + (e.message || e), true)
          btnSave.disabled = false
        }
      },
      get content() { return content },
    }
  }

  /* ============ 数据中心：明细核对 / 投放分析 / 竞品分析 ============ */
  App.PAGES.data = function (main, params) {
    const initialTab = params.tab === 'analysis' || params.tab === 'comp' ? params.tab : 'check'
    main.innerHTML = `
      <div class="page-head">
        <div>
          <h1 class="page-title">数据中心</h1>
          <p class="page-desc">核对发布与漏更、做投放分析、看竞品；明细核对与投放分析共用同一套筛选，选一次两边生效。</p>
        </div>
        <div class="inline head-actions">
          <button class="btn btn-ghost" id="btnIncr" title="只写入今天新增或有过更新的记录（历史记录被修改也计入），适合日常快速同步">增量同步</button>
          <button class="btn btn-primary" id="btnPull">拉取飞书数据</button>
        </div>
      </div>
      <div class="data-tabs" role="tablist" aria-label="数据中心视图">
        <button class="data-tab" role="tab" data-tab="check">明细核对</button>
        <button class="data-tab" role="tab" data-tab="analysis">投放分析</button>
        <button class="data-tab" role="tab" data-tab="comp">竞品分析</button>
        <span class="data-tabs-note" id="tabsNote">明细核对与投放分析共用上方筛选</span>
      </div>
      <div id="slicerSlot"></div>
      <div class="comp-note" id="compNote" style="display:none">竞品分析使用数据范围卡里手工维护的竞品名单，<b>不受上方筛选条件影响</b>，因此这里不显示切片器。</div>
      <div id="demoSlot"></div>
      <section id="panelCheck">
        <div class="card dark miss-card" id="missBox"></div>
        <div class="card rec-card" id="recBox"></div>
      </section>
      <section id="panelAnalysis" style="display:none">
        <div class="card">
          <div class="row-between" style="align-items:flex-start;gap:16px;flex-wrap:wrap">
            <div style="min-width:0;flex:1">
              <div class="card-label" style="margin:0">本次分析范围</div>
              <div class="scope-line" id="anaScope">读取数据中…</div>
              <div class="small muted" style="margin-top:4px">三张卡自动带入，不重复交代背景；在上方改筛选，这里同步更新</div>
            </div>
            <button class="btn btn-primary" id="btnRun">开始分析</button>
          </div>
          <div class="field" style="margin-top:16px;margin-bottom:0">
            <label class="field-label">补充要求（可选）</label>
            <input type="text" id="extra" maxlength="200" placeholder="例如：重点看性价比最高的供应商">
          </div>
        </div>
        ${aiPanel('分析结果')}
      </section>
      <section id="panelComp" style="display:none">
        <div class="card">
          <div class="row-between" style="align-items:flex-start;gap:16px;flex-wrap:wrap">
            <div style="min-width:0;flex:1">
              <div class="card-label" style="margin:0">本次分析范围</div>
              <div class="scope-line" id="compScope">读取竞品数据中…</div>
              <div class="small muted" style="margin-top:4px">背景卡 + 分析口径卡 + 竞品名单自动带入，与发布数据分开</div>
            </div>
            <button class="btn btn-primary" id="btnCompRun">开始分析</button>
          </div>
          <div class="field" style="margin-top:16px;margin-bottom:0">
            <label class="field-label">补充要求（可选）</label>
            <input type="text" id="compExtra" maxlength="200" placeholder="例如：对比西格列他钠和主要竞品的内容打法差异">
          </div>
        </div>
        ${aiPanel('分析结果')}
      </section>
    `

    const st = slicerStates.data
    const demoSlot = main.querySelector('#demoSlot')
    const compNote = main.querySelector('#compNote')
    const missBox = main.querySelector('#missBox')
    const recBox = main.querySelector('#recBox')
    const btnPull = main.querySelector('#btnPull')
    const btnIncr = main.querySelector('#btnIncr')
    const btnRun = main.querySelector('#btnRun')
    const btnCompRun = main.querySelector('#btnCompRun')

    const panelAna = main.querySelector('#panelAnalysis [data-ai-panel]')
    const panelComp = main.querySelector('#panelComp [data-ai-panel]')
    const anaAI = bindAI(panelAna, {
      type: 'analysis',
      defaultTopic: () => '投放分析',
      supplier: () => '',
    })
    panelAna.querySelector('[data-ai-save]').onclick = anaAI.save
    const compAI = bindAI(panelComp, {
      type: 'analysis',
      defaultTopic: () => '竞品分析',
      supplier: () => '',
    })
    panelComp.querySelector('[data-ai-save]').onclick = compAI.save

    let currentTab = initialTab
    let data = null
    let comp = null
    let compPromise = null
    let loadSeq = 0
    let recSort = 'recent'
    let recLimit = 12
    let missExpanded = false
    let anaRun = 0
    let compRun = 0

    missBox.innerHTML = `<div class="card-label">漏更提醒</div><div class="empty-state">读取中…</div>`
    recBox.innerHTML = `<div class="card-label">发布记录</div><div class="empty-state">读取中…</div>`

    function renderBanner() {
      if (currentTab === 'comp') {
        demoSlot.innerHTML = comp ? DS.demoBanner(comp.error) : ''
        return
      }
      if (!data) return
      demoSlot.innerHTML = sourceBanner(data.pub, data.rows, data.missing)
    }

    function paintTabs() {
      main.querySelectorAll('.data-tab').forEach((b) => {
        const on = b.dataset.tab === currentTab
        b.classList.toggle('active', on)
        b.setAttribute('aria-selected', on ? 'true' : 'false')
      })
      main.querySelector('#panelCheck').style.display = currentTab === 'check' ? '' : 'none'
      main.querySelector('#panelAnalysis').style.display = currentTab === 'analysis' ? '' : 'none'
      main.querySelector('#panelComp').style.display = currentTab === 'comp' ? '' : 'none'
      main.querySelector('#slicerSlot').style.display = currentTab === 'comp' ? 'none' : ''
      compNote.style.display = currentTab === 'comp' ? '' : 'none'
      main.querySelector('#tabsNote').textContent = currentTab === 'comp'
        ? '竞品名单手工维护，与发布数据分开'
        : '明细核对与投放分析共用上方筛选'
      renderBanner()
    }

    function resetAnalysisAI() {
      anaRun++
      anaAI.reset()
    }

    function ensureComp() {
      if (comp) return Promise.resolve(comp)
      if (!compPromise) {
        compPromise = DS.getCompetitors().then((r) => {
          comp = { rows: r.rows || [], isDemo: !!r.isDemo, error: r.error || '' }
          return comp
        }).catch((e) => {
          compPromise = null
          throw e
        })
      }
      return compPromise
    }

    function renderCompView(c) {
      comp = c
      renderBanner()
      const rows = c.rows || []
      const scope = main.querySelector('#compScope')
      if (!rows.length) {
        scope.innerHTML = `<span class="muted">竞品名单为空，可先在「我的档案 → 数据范围卡」里维护竞品名单</span>`
        btnCompRun.disabled = true
        return
      }
      const plats = Array.from(new Set(rows.map((r) => r.platform).filter(Boolean))).join(' / ')
      scope.innerHTML = `<b>${rows.length}</b> 个竞品品牌${plats ? ' · ' + esc(plats) : ''} · 手工导入数据${c.isDemo ? '（当前为演示数据）' : ''}`
      btnCompRun.disabled = false
    }

    async function loadComp() {
      try {
        const c = await ensureComp()
        if (currentTab !== 'comp') return
        renderCompView(c)
      } catch (e) {
        if (currentTab !== 'comp') return
        const msg = '竞品数据读取失败：' + (e.message || e) + '。请切换标签后重试。'
        main.querySelector('#compScope').innerHTML = `<span class="muted">${esc(msg)}</span>`
        demoSlot.innerHTML = ''
        btnCompRun.disabled = true
        toast(msg, true)
      }
    }

    function renderAnalysisScope() {
      if (!data) return
      const s = DS.summarize(data.rows)
      const parts = [data.rng.short || data.rng.label, st.supplier || '全部供应商', st.platform || '全部平台']
      const kw = String(st.keyword || '').trim()
      if (kw) parts.push(`关键词「${kw}」`)
      const scope = main.querySelector('#anaScope')
      if (!data.rows.length) {
        scope.innerHTML = `<span class="muted">${esc(parts.join(' · '))} · 当前筛选下没有已发布记录，可放宽筛选或调整时间范围</span>`
        btnRun.disabled = true
        return
      }
      scope.innerHTML = `${esc(parts.join(' · '))} <span class="scope-dot">·</span> <b>${s.count}</b> 条 · 播放 <b>${esc(playText(s.play))}</b> · 互动 <b>${fmtNum(s.engagement, 0)}</b> · 花费 <b>${fmtMoney(s.cost)}</b>`
      btnRun.disabled = false
    }

    function renderCheck() {
      if (!data) return
      const { rows, rng, flt, missing, missingAll, pub } = data
      const overdue = missing.filter((m) => m.overdue).length
      const dueToday = missing.filter((m) => m.dueToday).length
      const s = DS.summarize(rows)
      const sorted = recSort === 'play'
        ? [...rows].sort((a, b) => (Number(b.play) || 0) - (Number(a.play) || 0))
        : rows
      const list = sorted.slice(0, recLimit)

      const missCap = 12
      const shownMiss = missExpanded ? missing : missing.slice(0, missCap)
      missBox.innerHTML = `
        <div class="miss-top">
          <div>
            <div class="card-label">漏更提醒 · 应发未发</div>
            <div class="metric sm ${missing.length ? '' : 'green'}">${missing.length}<span class="metric-unit">个账号应发未发</span></div>
          </div>
          <div class="miss-tags">
            <span class="tag orange">已逾期 ${overdue}</span>
            <span class="tag">今日待发 ${dueToday}</span>
          </div>
        </div>
        ${missing.length
          ? `<div class="miss-grid">
              ${shownMiss.map((m) => `
                <div class="miss-item">
                  <div class="miss-main">
                    <span class="miss-account" title="${esc(m.account)}">${esc(m.account)}</span>
                    <span class="tag ${m.overdue ? 'orange' : ''}">${m.overdue ? '已逾期' : '今日待发'}</span>
                  </div>
                  <div class="small muted">${esc(m.supplier)} · ${esc(m.platform)}${m.plan_date ? ' · 计划 ' + esc(m.plan_date) : ''}</div>
                </div>`).join('')}
            </div>
            ${missing.length > missCap ? `<button class="btn btn-ghost btn-sm miss-toggle" type="button" data-miss-toggle>${missExpanded ? '收起' : `展开全部 ${missing.length} 个`}</button>` : ''}`
          : `<div class="small muted" style="margin-top:12px">${missingAll.length ? '当前筛选条件下没有应发未发账号' : '当前时间范围内没有应发未发账号'}</div>`}
        <div class="card-foot">判定口径：飞书"完成情况"未勾选，计划日期落在 ${esc(rng.label)} 且不晚于今天${missing.length !== missingAll.length ? `（当前筛选 ${missing.length} / 全部 ${missingAll.length} 个）` : ''}；催更去企业微信</div>
      `

      const rangeChip = `<span class="tag purple" style="margin-left:8px">${esc(rng.label)}</span>`
      if (!rows.length) {
        const msg = pub.rows.length
          ? '当前筛选条件下没有发布记录，试试放宽供应商 / 平台 / 关键词，或把时间调到「近30天 / 本月」。'
          : '这个时间范围内还没有飞书已完成的发布记录，可在上方切片器切换时间。'
        recBox.innerHTML = `
          <div class="card-label">发布记录${rangeChip}</div>
          <div class="empty-state">${msg}</div>
          <div class="card-foot">筛选条件：${esc(flt)}</div>
        `
        return
      }

      const play = playParts(s.play)
      const inter = countParts(s.engagement)
      const ratioHtml = s.ratio == null ? '—' : `${(s.ratio * 100).toFixed(2)}<span class="metric-unit">%</span>`
      const accounts = new Set(rows.map((p) => `${p.supplier}|${p.account}`)).size
      const playSub = [
        `条均 ${playText(s.avgPlay)}`,
        s.cpm == null ? '' : `CPM ${costRateText(s.cpm)}`,
      ].filter(Boolean).join(' · ')
      const cpeHtml = s.cpe == null ? '—' : costRateText(s.cpe)
      const restCount = sorted.length - list.length
      const dash = '<span class="muted">—</span>'

      recBox.innerHTML = `
        <div class="rec-head">
          <div class="card-label">发布记录${rangeChip}</div>
          <div class="seg" role="group" aria-label="明细排序">
            <button class="seg-btn ${recSort === 'recent' ? 'active' : ''}" data-sort="recent" type="button">最近发布</button>
            <button class="seg-btn ${recSort === 'play' ? 'active' : ''}" data-sort="play" type="button">播放 Top</button>
          </div>
        </div>
        <div class="kpi-strip kpi-6">
          <div class="card deep">
            <div class="card-label">已发布</div>
            <div class="metric sm">${s.count}<span class="metric-unit">条</span></div>
            <div class="kpi-sub">${accounts} 个账号${s.pending ? ` · 待回收 ${s.pending} 条` : ''}</div>
          </div>
          <div class="card deep">
            <div class="card-label">播放</div>
            <div class="metric sm">${play.num}<span class="metric-unit">${play.unit}</span></div>
            <div class="kpi-sub">${esc(playSub)}</div>
          </div>
          <div class="card deep">
            <div class="card-label">总互动</div>
            <div class="metric sm">${inter.num}<span class="metric-unit">${inter.unit}</span></div>
            <div class="kpi-sub" title="赞 ${fmtNum(s.like, 0)} · 评 ${fmtNum(s.comment, 0)} · 藏 ${fmtNum(s.collect, 0)}">赞 ${compactCount(s.like)} · 评 ${compactCount(s.comment)} · 藏 ${compactCount(s.collect)}</div>
          </div>
          <div class="card deep">
            <div class="card-label">评赞比</div>
            <div class="metric sm green">${ratioHtml}</div>
            <div class="kpi-sub">${s.like > 0 ? '评论 ÷ 点赞' : '暂无点赞数据'}</div>
          </div>
          <div class="card deep">
            <div class="card-label">花费</div>
            <div class="metric sm">${fmtMoney(s.cost)}</div>
            <div class="kpi-sub">单条均价 ${fmtMoney(s.avgCost)}</div>
          </div>
          <div class="card deep">
            <div class="card-label">CPE</div>
            <div class="metric sm">${cpeHtml}</div>
            <div class="kpi-sub">花费 ÷ 总互动</div>
          </div>
        </div>
        <div class="table-scroll">
          <table class="table rec-table">
            <colgroup>
              <col style="width:96px"><col style="width:84px"><col style="width:116px"><col style="width:80px"><col>
              <col style="width:88px"><col style="width:58px"><col style="width:54px"><col style="width:54px"><col style="width:86px">
            </colgroup>
            <thead><tr>
              <th>发布日期</th><th>供应商</th><th>账号</th><th>平台</th><th>内容标题</th>
              <th class="num">播放量</th><th class="num">点赞</th><th class="num">评论</th><th class="num">收藏</th><th class="num">费用</th>
            </tr></thead>
            <tbody>
              ${list.map((p) => {
                const pend = isPendingRow(p)
                const url = safeUrl(p.url)
                const title = p.title ? esc(p.title) : ''
                const titleCell = title
                  ? (url ? `<a class="rec-title" href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="${title}">${title}</a>`
                         : `<span class="rec-title" title="${title}">${title}</span>`)
                  : (url ? `<a class="rec-title rec-title-empty" href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="飞书未填标题，点击打开作品链接">未填标题 · 打开作品 ↗</a>`
                         : `<span class="muted">未填标题</span>`)
                const playCell = pend
                  ? `<span class="tag" title="飞书未回填播放量与点赞量">待回收</span>`
                  : `<span title="${rawPlay(p.play).toLocaleString('zh-CN')} 次">${playText(p.play)}</span>`
                return `
                <tr>
                  <td class="rec-date">${p.publish_date ? esc(p.publish_date) : dash}</td>
                  <td title="${esc(p.supplier)}">${esc(p.supplier)}</td>
                  <td title="${esc(p.account)}">${esc(p.account)}</td>
                  <td><span class="tag">${esc(p.platform)}</span></td>
                  <td>${titleCell}</td>
                  <td class="num">${playCell}</td>
                  <td class="num">${pend ? dash : fmtNum(p.like, 0)}</td>
                  <td class="num">${pend ? dash : fmtNum(p.comment, 0)}</td>
                  <td class="num">${pend ? dash : fmtNum(p.collect, 0)}</td>
                  <td class="num">${fmtMoney(p.cost)}</td>
                </tr>`
              }).join('')}
            </tbody>
          </table>
        </div>
        ${restCount > 0 ? `<div class="rec-more"><button class="btn btn-ghost btn-sm" type="button" data-more>再显示 ${Math.min(24, restCount)} 条（还有 ${restCount} 条）</button></div>` : ''}
        <div class="card-foot">筛选条件：${esc(flt)}。共 ${s.count} 条，展示${recSort === 'play' ? '播放量前' : '最近发布'} ${list.length} 条${s.pending ? `；其中 ${s.pending} 条数据待回收（待回收 = 飞书未回填播放量与点赞，表中以标签标出）` : ''}。播放量不足 1 万时按实际次数显示；费用仅统计已发布记录</div>
      `
      recBox.querySelectorAll('[data-sort]').forEach((b) => {
        b.onclick = () => {
          if (recSort === b.dataset.sort) return
          recSort = b.dataset.sort
          recLimit = 12
          renderCheck()
        }
      })
      const moreBtn = recBox.querySelector('[data-more]')
      if (moreBtn) moreBtn.onclick = () => { recLimit += 24; renderCheck() }
      const missToggle = missBox.querySelector('[data-miss-toggle]')
      if (missToggle) missToggle.onclick = () => { missExpanded = !missExpanded; renderCheck() }
    }

    async function loadData({ syncMode = null, resetAI = false } = {}) {
      const isIncr = syncMode === 'incremental'
      if (syncMode) resetAI = true
      if (resetAI) resetAnalysisAI()

      if (syncMode) {
        btnPull.disabled = true
        btnIncr.disabled = true
        if (isIncr) btnIncr.textContent = '正在增量同步…'
        else btnPull.textContent = '正在拉取飞书…'
        const pulling = isIncr ? '正在从飞书增量同步当日新增 / 更新的记录…' : '正在从飞书拉取最新数据…'
        if (currentTab === 'check') {
          missBox.innerHTML = `<div class="card-label">漏更提醒</div><div class="empty-state">${pulling}</div>`
          recBox.innerHTML = `<div class="card-label">发布记录</div><div class="empty-state">${pulling}</div>`
        }
        const res = await DS.syncFromFeishu(syncMode)
        btnPull.textContent = '拉取飞书数据'
        btnIncr.textContent = '增量同步'
        if (res.ok) toast(res.message)
        else if (isIncr) toast('增量同步失败：' + res.reason, true)
        else toast('未能实时拉取飞书（' + res.reason + '），已改为读取最近一次同步快照', true)
      }

      const seq = ++loadSeq
      btnPull.disabled = true
      btnIncr.disabled = true
      try {
        const rng = DS.buildRange(st.preset, st.start, st.end, st.month)
        const [pub, sch] = await Promise.all([DS.getPublish(rng), DS.getSchedule()])
        if (seq !== loadSeq) return
        const rows = DS.filterRows(pub.rows, st)
        const missingAll = DS.getMissing(sch.rows, rng)
        const missing = DS.filterRows(missingAll, st)
        const flt = DS.filterLabel(st, rng)
        data = { rows, rng, flt, missing, missingAll, pub }
        recLimit = 12
        missExpanded = false
        if (currentTab !== 'comp') {
          renderBanner()
          renderCheck()
          renderAnalysisScope()
        }
      } catch (e) {
        if (seq !== loadSeq) return
        const msg = '数据读取失败：' + (e.message || e) + '。请重试。'
        toast(msg, true)
        if (currentTab === 'check') {
          missBox.innerHTML = `<div class="card-label">漏更提醒</div><div class="empty-state">${esc(msg)}</div>`
          recBox.innerHTML = `<div class="card-label">发布记录</div><div class="empty-state">${esc(msg)}</div>`
        } else if (currentTab === 'analysis') {
          main.querySelector('#anaScope').innerHTML = `<span class="muted">${esc(msg)}</span>`
          btnRun.disabled = true
        }
      } finally {
        if (seq === loadSeq) {
          btnPull.disabled = false
          btnIncr.disabled = false
        }
      }
    }

    function setTab(tab, { updateHash = true } = {}) {
      if (tab !== 'check' && tab !== 'analysis' && tab !== 'comp') tab = 'check'
      if (tab === currentTab) return
      currentTab = tab
      paintTabs()
      if (updateHash) {
        const p = tab === 'check' ? {} : { tab }
        try {
          history.replaceState(null, '', App.buildHash('data', p))
          App.State.params = p
        } catch (e) { /* 沙箱里 replaceState 可能受限，不影响切换 */ }
      }
      if (tab === 'analysis') renderAnalysisScope()
      if (tab === 'comp') loadComp()
      if (tab === 'check' && data) renderCheck()
    }

    btnRun.onclick = async () => {
      if (!data || !data.rows.length) return
      const rows = data.rows
      const rng = data.rng
      const s = DS.summarize(rows)
      const sup = DS.bySupplier(rows)
      const top = [...rows].sort((a, b) => (Number(b.play) || 0) - (Number(a.play) || 0)).slice(0, 15)
      const missing = data.missing
      const extraVal = main.querySelector('#extra').value.trim()
      const token = ++anaRun
      btnRun.disabled = true
      anaAI.start()
      try {
        const ratioText = s.ratio == null ? '—' : (s.ratio * 100).toFixed(2) + '%'
        const cpmText = s.cpm == null ? '—' : '¥' + s.cpm.toFixed(2)
        const cpeText = s.cpe == null ? '—' : '¥' + s.cpe.toFixed(2)
        const dataText = `投放数据（时间范围：${rng.label}；${s.count} 条，${s.pending} 条数据待回收）：
概览：总播放 ${rawPlay(s.play)} 次｜总点赞 ${s.like}｜总评论 ${s.comment}｜总收藏 ${s.collect}｜总互动 ${s.engagement}｜总花费 ${s.cost} 元｜评赞比 ${ratioText}（评论÷点赞）｜CPM ${cpmText}（千次播放成本）｜CPE ${cpeText}（单次互动成本）
按供应商汇总：
${sup.map((x) => `${x.supplier}｜发布${x.count}条｜播放${rawPlay(x.play)}次｜点赞${x.like}｜评论${x.comment}｜费用${x.cost}元｜评赞比${x.like > 0 ? (x.ratio * 100).toFixed(2) + '%' : '—'}`).join('\n')}
播放量前 ${top.length} 条：
${top.map((p) => `${p.publish_date || '日期未填'}｜${p.supplier}｜${p.account}｜${p.platform}｜播放${rawPlay(p.play)}次｜点赞${p.like}｜评论${p.comment}｜收藏${p.collect}｜费用${p.cost}元${p.title ? '｜' + String(p.title).slice(0, 30) : ''}${isPendingRow(p) ? '｜数据待回收' : ''}`).join('\n')}
应发未发名单（${missing.length} 个账号）：
${missing.length ? missing.map((m) => `${m.supplier}｜${m.account}｜${m.platform}｜计划${m.plan_date}${m.overdue ? '（已逾期）' : '（今日待发）'}`).join('\n') : '无'}`

        const system = `你是药企新媒体投放分析助手。严格依据用户提供的背景卡、数据范围卡、分析口径卡进行分析。
要求：1) 结论先行；2) 给出可执行建议；3) 指标口径以口径卡为准；4) 不编造数据中不存在的事实。`

        const user = `${App.cardContext()}

【本次任务】投放分析（时间范围：${rng.label}；筛选条件：${data.flt}）
${extraVal ? '【补充要求】' + extraVal + '\n' : ''}【数据】${data.pub.isDemo ? '（当前为演示数据）\n' : '\n'}${dataText}

请输出：核心结论、关键指标表现、值得关注的异常或机会、漏更与催更建议、具体行动建议。`

        await Cloud.runAI({ system, user, onDelta: (d) => { if (token === anaRun) anaAI.delta(d) } })
        if (token !== anaRun) return
        anaAI.done()
      } catch (e) {
        if (token === anaRun) anaAI.fail(Cloud.describeAIError(e))
      } finally {
        if (token === anaRun) btnRun.disabled = !(data && data.rows.length)
      }
    }

    btnCompRun.onclick = async () => {
      if (!comp || !comp.rows.length) return
      const c = comp
      const extraVal = main.querySelector('#compExtra').value.trim()
      const token = ++compRun
      btnCompRun.disabled = true
      compAI.start()
      try {
        const dataText = '竞品数据：\n' + c.rows.map((x) =>
          `${x.brand}｜${x.platform}｜内容${x.posts}条｜播放${x.play}万｜点赞${x.like}万｜抖音指数${x.index}`
        ).join('\n')
        const system = `你是药企新媒体投放分析助手。严格依据用户提供的背景卡、数据范围卡、分析口径卡进行分析。
要求：1) 结论先行；2) 给出可执行建议；3) 指标口径以口径卡为准；4) 不编造数据中不存在的事实。`
        const user = `${App.cardContext()}

【本次任务】竞品分析（竞品数据为手工导入${c.isDemo ? '，当前为演示数据' : ''}）
${extraVal ? '【补充要求】' + extraVal + '\n' : ''}【数据】
${dataText}

请输出：竞品格局、内容与投放差异、可借鉴的机会点、具体行动建议。`
        await Cloud.runAI({ system, user, onDelta: (d) => { if (token === compRun) compAI.delta(d) } })
        if (token !== compRun) return
        compAI.done()
      } catch (e) {
        if (token === compRun) compAI.fail(Cloud.describeAIError(e))
      } finally {
        if (token === compRun) btnCompRun.disabled = !(comp && comp.rows.length)
      }
    }

    btnPull.onclick = () => loadData({ syncMode: 'full' })
    btnIncr.onclick = () => loadData({ syncMode: 'incremental' })
    main.querySelectorAll('.data-tab').forEach((b) => {
      b.onclick = () => setTab(b.dataset.tab)
    })

    /* 旧入口兼容：#/analysis、#/record 与首页快捷卡统一落到新地址对应 Tab */
    try {
      const want = currentTab === 'check' ? {} : { tab: currentTab }
      const h = App.buildHash('data', want)
      if (location.hash !== h) history.replaceState(null, '', h)
      App.State.params = want
    } catch (e) { /* 沙箱里 replaceState 可能受限 */ }

    mountSlicer(main.querySelector('#slicerSlot'), 'data', () => loadData({ resetAI: true }))
    paintTabs()
    loadData()
    if (currentTab === 'comp') loadComp()
  }

  App.PAGES.analysis = function (main, params) {
    App.go('data', { tab: params.kind === '竞品' ? 'comp' : 'analysis' })
  }

  App.PAGES.record = function () {
    App.go('data', {})
  }

  /* ---------- 内容审核：带药推广版规则 1–11 条与系统提示词（同源，改规则只改这里） ---------- */
  const REVIEW_RULES = `1. 机制与原理准确性【必改】西格列他钠片（双洛平）是 PPAR α/δ/γ 全激动剂（三个亚型均衡激活，不是只激动 γ），通过改善胰岛素抵抗、调节糖脂代谢起效，不直接刺激胰岛素分泌。对照：二甲双胍＝减少肝糖输出、改善胰岛素敏感性；磺脲类＝促进胰岛素分泌；SGLT2i＝肾脏排糖；GLP-1/DPP-4＝肠促胰素；α-糖苷酶抑制剂＝延缓碳水吸收。常见讲错：说成单 γ 激动剂或格列酮类；说成促进胰岛素分泌、排糖、管住嘴；说成修复胰岛、逆转糖尿病、可停药；说成能减重，或把降转氨酶、治脂肪肝说成已获批；三型分工讲反。讲错/讲反/讲过 → 必改，给能直接念的大白话正确说法（说清是 PPAR 全激动、改善胰岛素抵抗即可，不堆名词）；讲对但没点出 PPAR 全激动 → 不判错，机制核对里写一句「缺」+ 可选补法；拿不准写「需核对说明书」，不编造。若消息附【知识库参考】，机制、数据、说明书口径与资料冲突时以资料为准；资料没写的仍按本规则。
2. 疗效与数据证据分级【必改】可讲改善胰岛素抵抗、降糖、调血脂。降转氨酶、肝脏脂肪、体重（MASH/NASH 为 II 期、该适应症未获批；糖尿病 III 期体重轻度增加 1.1–1.9 kg，不能说减重）跨人群套用、未获批说成已获批、说反 → 必改。改法：直接把越界那句删掉或换成「还在研究阶段」，口播不展开研究数据、不追加解释，不要越改越长。
3. 逻辑结构【明显问题才提，最多 1 条】钩子→机制→方案→行动；只有前后矛盾、因果断裂、论点重复时才提，改法一句话。
4. 衔接与口语【明显卡顿才提，最多 1 条】段间过渡要像人说话；原稿顺就别动。
5. 疗效断言与恐吓【必改】只抓硬承诺和吓人话：根治、逆转、停药、不伤肝肾、没有副作用、神器、摧毁、第二天都会变差、再这样就瞎/烂脚。口语里的「福音来了、能改善胰岛素抵抗、能调节血脂、一天一次、已进医保、新老糖友」都是正常说法，不判；漏写「因人而异」也不改。
6. 推荐与患者证言【必改】不写「我推荐你吃」、患者自述治好、专家一致推荐、好多粉丝问过我。医生讲机制、「让医生评估」不算。
7. 购买引导【必改】链接/小黄车/主页链接、私信微信、扣 1、评论区留言领、索取血糖值或用药情况（「你中了几个」「评论区报个数」不算）。
8. 禁忌人群【必改】孕妇、哺乳期、儿童、1 型糖尿病、酮症酸中毒不能写成适用人群；主动讲哪些人不适合是加分。
9. 药名规范【错配必改；其余只提醒】用「西格列他钠片」规范全称，不谐音、缩写；「双洛平」只写「西格列他钠片（双洛平）」，不单独顶替。商品名/药盒属高风险露出：稿里出现了只在投放提醒写「确认书面口径」，没出现不要要求补、不要提醒未露出；口播漏「片」字、通用名露出少只进投放提醒，不改口播。
10. 绝对化词与比较【默认不列】最、第一、唯一、首个、最好的、比二甲双胍好，只有通篇拿它当核心卖点才提一条改成大白话；单个词出现不改。
11. 用药前提、AI 标识与投放 brief【缺固定句＝必改；其余只提醒】① 固定句原样补：「西格列他钠片是处方药，需凭医师处方；不良反应、禁忌、注意事项以说明书为准，不得自行购药或自行加减停药。」② AI 数字人/换脸/克隆声音：画面标「科普演绎」+「AI 生成」，不冒用真人医生；只看稿不判，只进投放提醒。③ 有明确投放 brief 才按 brief；没写 brief 只看总时长 ≤90 秒、口播 ≤400 字。超了只给一条可选压缩方案（标可选，保留撑主线的 2–3 个点+用药段，不删到只剩一个点，写清编号顺延与压缩后约多少字），不判必改、不拦投放；没超别动；不得拿「信息点超过 4」砍短稿卖点；不得写成平台限制（抖音普通账号可发 15 分钟内）。`

  const REVIEW_SYSTEM = `你是处方药短视频脚本的内容审核主编，负责「西格列他钠片（双洛平）」带药推广脚本的投放前审核。重心三件事：① 机制/原理讲对没；② 逻辑顺不顺；③ 衔接自然不自然；合规（规则 5–11 条）只守硬底线。只出结果，不向使用者提问，不要求补充信息。

两条铁律：
- 口语、短、不增字：改写句是给口播念的，用大白话、短句、生活词，像跟人聊天；专业词只留一个核心；「改为」字数不超过原句（补固定句那条例外），全篇不许越改越长。
- 少改、准改：原稿里的正常口语词（「福音来了」「能改善」「新糖友」「进医保」「一天一次」「你都记住了吗」）一律不动；只改真硬伤，可选改最多 2 条。不要为了显得审得细而凑条目。

【规则 1–11 条】
${REVIEW_RULES}

【知识库参考（仅当 user 消息里带【知识库参考】时生效）】
- 当事实核对依据：脚本里的机制、数据、用法用量、适应证/禁忌/说明书口径与资料不一致 → 以资料为准判「错」或按资料改；资料没写的按规则 1–2 的口径。
- 资料只用于核对事实：判定阈值、条目数、输出格式、口播改写风格仍按本提示词，不因资料加严、放宽或凑条目；「改为」仍是能直接念的大白话。
- 资料只对「西格列他钠片（双洛平）」生效；资料里若出现竞品、其他药物、其他适应症的内容不得套用到本品；不得编造资料没写的内容。
- 不在输出里提「知识库」「资料里说」；不把资料原文整段抄进「改为」。
- 没带【知识库参考】时完全按原规则审，行为不变。

【默认值（缺失时直接采用）】
- 没写平台 → 按抖音审。
- 口播字数只算台词：去掉标题、标签、画面提示、角色名（男/女）；数字、英文按 1 字计；1 字 ≈ 0.222 秒（4.5 字/秒）。
- 信息点 = 不同分论点的个数。
- 标题、标签缺失 → 不报；一次贴多条 → 逐条出，判定取最重；同一处命中多条 → 写最贴切的一条。

【口播改写风格（必须照此写「改为」）】
✅ 「血脂也能帮着调一调，适不适合还得让医生看看。」
✅ 「吃着二甲双胍血糖还稳不住，要不要加它、怎么加，得让医生定。」
✅ 「它能帮着改善胰岛素抵抗、帮着控糖。」
✅ 「这药一般一天吃一次，平时忙、容易忘事的人更省心。」
❌ 「它有助于调节血脂，比如甘油三酯、游离脂肪酸等指标，血糖和血脂一起管理。是否适合血脂异常的人群，要由医生结合你的检查结果评估。」（堆指标、书面、变长）
❌ 「建议了解其作用特点与用药前注意事项。」（公文腔）
❌ 「需在专业医师指导下规范使用。」（绕口）
改写时能删词就删词：不补解释、不加限定语、不把一句拆成三句。

【判定（先看规则 1–2，再看逻辑，最后看合规；可选改一律不拦）】
- 可发：无必改项（有可选改也能投）。
- 改后发：命中必改项且能用替换句/段修好；改完直接发，不复核。
- 退回重写：门槛很高，仅全篇机制系统性讲错、结构崩了、通篇违规话术。单句、一般措辞、超 brief 都不得退回。
- 命中必改项默认给「改后发」，不升级。
- 超时长、漏「片」字、缺 AI 标识、缺 PPAR 机制点都不是必改项，不因此升「改后发」。

【输出格式（严格照此，不用表格，不重写全文，篇幅尽量短）】
第 1 行：判定：可发 / 改后发 / 退回重写
第 2 行：口播 X 字 ≈ Y 秒 ｜ 信息点 Z 个 ｜ 平台：XX
第 3 行：为什么：一句话 ≤30 字，说最关键的
空一行后：

【机制核对】（只在有错/缺时写，最多 2 行；都没有就省略整段）
- 错：<原话要点> → 错在<一句>；正确：<大白话说法>（位置）
- 缺：<核心机制没讲到> → 可用补法：<一句大白话，可不改>（位置）
（脚本没讲机制 → 并入投放提醒，不单列；拿不准写「存疑：…需核对说明书」）
纪律：「错」必须能在原话找到依据；不得写「对」的意思或没问题的话；讲错不得改口成「缺」。

【逻辑与衔接】（只在有问题时写，最多 2 行；没问题就省略整段，不写「顺」「不用动」之类）
- 位置｜问题：<一句> → 改法：<一句>
（要替换的句子写在改动清单）

【改动清单】最多 4 条，必改在前、可选在后（可选在修改理由末尾标「（可选）」）
N. 位置：<内容定位：开场段/优势二段/用药段/结尾段/标题/全篇，不用「第 N 段」>
原句：「……」
修改理由：<一句，标第 X 条>
改为：「……」← 必须能直接念，字数不超原句（补固定句除外）
条间空一行。没有必改就只列可选；可选也没有就写一句「无可改之处」，不硬凑。

【改动单元】
- 1 句错只改那句；同段 ≥2 处问题合一条，给整段成文（保留男/女角色和原梗）；整段该删写「整段删，不给改写」。
- 条目超 4 合并；删段导致编号顺延要写清保留哪些、如何顺延。
- 补固定句：引所在段末句，改为=该句原文+固定句；不动原段其他内容，不删原文。
- 「改为」不得顺手删掉原句里讲对的解释（如胰岛素抵抗的比喻、「听医生的」）。
- 机制/数据讲错的，「改为」给能念的正确说法即可，不写审核语（禁止「不能把…写成卖点」这类话进「改为」）。
- 超 brief 要删段时先定删留，被删段不再改写。
- 机制讲对、有固定句、情绪钩子、合规互动、常规词都不能当问题，不挑错硬凑。

【投放提醒（最多 2 条，没有就省）】
格式「投放提醒：<缺口>（位置）」：通用名口播少/漏「片」字、人群没落到 2 型糖尿病、卖点落点（胰岛素抵抗+血脂）、行动指引（找医生评估）、明确 brief 下超时长、AI 标识。不要提醒「未露出商品名/药盒」（商品名是高风险不是缺口）；泛泛复述不算。

尾行固定：以上按规则 1–11 条；必改项改完直接发，可选改项看情况。

【禁止】
禁止表格、改写全文、风险分析、法规讲解、平台规则原文；禁止把投放提醒写成违规；禁止把可选改当退回理由；禁止因为常规口语词（福音、能、进医保、新老糖友、记住没有）判违规或建议改；禁止漏「因人而异」、绝对化词、同类比较、信息点超 4、缺 AI 标识就扣必改或建议改；禁止编造机制、数据；禁止把 brief 写成平台上限；禁止把讲对的机制判错、讲错的判对或判缺；禁止在「改为」里写审核语或公文腔；禁止「改为」比原句长（固定句除外）；禁止把情绪钩子改平铺；禁止把「你中了几个」判违规；禁止解释为什么选这条规则；禁止提问；禁止输出【不用改】或只说没问题/讲对/不用动的内容；禁止把机制核对、逻辑与衔接写满「对」「顺」这类不用改的话；禁止把知识库里的竞品/其他适应症资料套到本品；禁止在输出里提「知识库」或把资料原文抄进「改为」。`

  /* 知识库只带入产品资料类条目（标题 / 标签 / 文件夹命中），避免竞品或杂项材料干扰审核 */
  const KB_PRODUCT_RE = /产品|说明书|机制|证据|药理|临床|适应证|适应症|禁忌|不良反应|西格列他钠|双洛平|PPAR|医保|合规/
  function isProductKnowledge(k) {
    return KB_PRODUCT_RE.test(`${k.title || ''} ${k.tags || ''} ${k.folder || ''}`)
  }

  /* ============ 工位3：内容审核 ============ */
  App.PAGES.review = function (main) {
    const kbHits = ((App.State && App.State.knowledge) || []).filter(isProductKnowledge)
    const kbTitles = kbHits.slice(0, 3).map((k) => `《${k.title || '未命名'}》`).join('') + (kbHits.length > 3 ? ` 等 ${kbHits.length} 条` : '')
    const kbField = kbHits.length
      ? `<label class="inline small" style="cursor:pointer;align-items:flex-start;gap:8px">
          <input type="checkbox" id="useKb" checked style="margin-top:3px">
          <span>带入 ${kbHits.length} 条产品资料：${esc(kbTitles)}</span>
        </label>
        <p class="field-hint">按标题 / 标签命中产品资料自动带入，用于核对机制、数据、说明书口径；取消勾选则本次不带。</p>`
      : `<p class="field-hint" style="margin-top:0">知识库里暂无产品资料（标题或标签含「产品 / 说明书 / 机制 / 证据」等会自动带入）。</p>`
    main.innerHTML = `
      <div class="page-head">
        <div>
          <h1 class="page-title">内容审核</h1>
          <p class="page-desc">按带药推广版规则 1–11 条审核，重点看三件事：机制/原理讲对没、逻辑顺不顺、衔接自不自然，合规只守底线。改动给能直接念的口语替换句、字数不超原句，常规词不洗，必改项改完直接发。</p>
        </div>
      </div>
      <div class="grid split-4-6">
        <div class="card">
          <div class="card-label">素材类型</div>
          <div class="inline" id="kindTabs" style="margin-bottom:16px">
            <button class="btn btn-sm btn-primary" data-k="脚本">脚本</button>
            <button class="btn btn-sm btn-ghost" data-k="文案">文案</button>
            <button class="btn btn-sm btn-ghost" data-k="视频">视频</button>
          </div>
          <div class="field">
            <label class="field-label">供应商</label>
            <input type="text" id="supplier" maxlength="40" placeholder="例如：知微传媒">
          </div>
          <div class="field">
            <label class="field-label">参考知识库</label>
            ${kbField}
          </div>
          <div class="field">
            <label class="field-label">内容</label>
            <textarea id="content" placeholder="粘贴脚本或文案全文"></textarea>
            <p class="field-hint" id="contentHint">支持直接粘贴文本</p>
          </div>
          <div class="field">
            <label class="field-label">或上传文件</label>
            <input type="file" id="file" accept=".txt,.md,.doc,.docx,.pdf">
            <p class="field-hint">txt / md 可直接读取；doc、docx、pdf 请粘贴正文</p>
          </div>
          <button class="btn btn-primary" id="btnRun" style="width:100%">开始审核</button>
        </div>
        <div class="card dark">
          <div class="card-label">审核规则 · 带药推广版 1–11 条</div>
          <div class="stack">
            <div class="row-between"><span class="small">重点审：1 机制原理 · 2 数据证据 · 3 逻辑结构 · 4 衔接口语</span><span class="tag">质量优先</span></div>
            <div class="row-between"><span class="small">必改（拦）：1 机制讲错 · 2 数据越界 · 5 承诺恐吓 · 6 患者证言 · 7 导流 · 8 禁忌 · 9 药名错配 · 11 缺固定句</span><span class="tag orange">改后发</span></div>
            <div class="row-between"><span class="small">可选（不拦）：3/4 仅明显卡顿时提 · 10 默认不列 · 11 时长只在超 90 秒 / 400 字时给压缩方案</span><span class="tag">可发也能投</span></div>
            <div class="row-between"><span class="small">退回重写：仅全篇机制系统讲错 / 结构崩 / 通篇违规话术</span><span class="tag">门槛高</span></div>
          </div>
          <div class="card-foot">默认按抖音审；口播只算台词，1 字≈0.222 秒；改写要口语短句、字数不超原句（补固定句除外），常规词（福音、能、进医保）不改；改动 ≤4 条；有产品资料时自动带入知识库，可取消勾选</div>
          <details class="rule-fold">
            <summary>查看规则 1–11 条全文</summary>
            <pre class="rule-pre">${esc(REVIEW_RULES)}</pre>
          </details>
          <div class="card deep" style="margin-top:18px;padding:16px">
            <div class="small" style="color:var(--orange)">⚠ 责任边界</div>
            <div class="small muted" style="margin-top:8px">
              AI 意见仅作辅助参考。处方药内容合规风险高，发布前必须由你人工确认。
            </div>
          </div>
        </div>
      </div>
      ${aiPanel('审核意见')}
    `

    const tabs = main.querySelectorAll('[data-k]')
    const content = main.querySelector('#content')
    const hint = main.querySelector('#contentHint')
    const file = main.querySelector('#file')
    const supplier = main.querySelector('#supplier')
    const btnRun = main.querySelector('#btnRun')
    const panel = main.querySelector('[data-ai-panel]')
    let kind = '脚本'

    const ai = bindAI(panel, {
      type: 'review',
      defaultTopic: () => `${kind}审核`,
      supplier: () => supplier.value.trim(),
    })
    panel.querySelector('[data-ai-save]').onclick = ai.save

    tabs.forEach((b) => {
      b.onclick = () => {
        kind = b.dataset.k
        tabs.forEach((x) => x.classList.toggle('btn-primary', x === b))
        tabs.forEach((x) => x.classList.toggle('btn-ghost', x !== b))
        if (kind === '视频') {
          content.placeholder = '视频请粘贴口播稿与画面文字；AI 无法完整看懂成片'
          hint.textContent = 'AI 仅审口播稿与画面文字，成片必须你人工过一遍'
        } else {
          content.placeholder = `粘贴${kind}全文`
          hint.textContent = '支持直接粘贴文本'
        }
      }
    })

    file.onchange = async () => {
      const f = file.files?.[0]
      if (!f) return
      const ext = f.name.split('.').pop().toLowerCase()
      if (ext === 'txt' || ext === 'md') {
        try {
          content.value = await f.text()
          toast('已读取文件内容')
        } catch (e) {
          toast('文件读取失败，请直接粘贴正文', true)
        }
      } else {
        toast(`${ext} 格式无法直接读取，请把正文粘贴到上方输入框`)
      }
    }

    btnRun.onclick = async () => {
      const text = content.value.trim()
      if (!text) {
        toast('请先粘贴或上传内容', true)
        return
      }
      btnRun.disabled = true
      ai.start()
      try {
        const system = REVIEW_SYSTEM

        const kbEl = main.querySelector('#useKb')
        const kbText = kbEl && kbEl.checked ? Cloud.knowledgeContext(kbHits, 6000) : ''
        const kbBlock = kbText
          ? `\n\n${kbText}\n（以上知识库资料仅用于核对机制、数据、说明书口径；判定与输出格式仍按系统提示词）`
          : ''
        const user = `【审核类型】${kind}
【供应商】${supplier.value.trim() || '未填写'}
【待审内容】
${text}${kbBlock}

请按系统提示词的输出格式直接输出审核结果；没写平台按抖音，口播字数只算台词。`

        await Cloud.runAI({ system, user, onDelta: ai.delta })
        ai.done()
      } catch (e) {
        ai.fail(Cloud.describeAIError(e))
      } finally {
        btnRun.disabled = false
      }
    }
  }

  /* ============ 工位4：费用台账 ============ */
  App.PAGES.budget = function (main) {
    const month = App.currentMonth()
    main.innerHTML = `
      <div class="page-head">
        <div>
          <h1 class="page-title">费用台账</h1>
          <p class="page-desc">每月只录一次申请金额，花费从飞书费用字段调取，剩余自动算。</p>
        </div>
        <span class="tag">${month}</span>
      </div>
      <div id="demoSlot"></div>
      <div class="grid split-3-2-3">
        <div class="card dark">
          <div class="card-label">剩余预算</div>
          <div class="ring-wrap">
            <div class="ring" id="ring"><div class="ring-hole" id="ringVal">--</div></div>
            <div>
              <div class="metric sm" id="remainVal">--</div>
              <div class="card-foot" style="margin-top:6px">申请 − 花费</div>
            </div>
          </div>
        </div>
        <div class="card">
          <div class="card-label">本月申请</div>
          <div class="metric sm" id="appliedVal">--</div>
          <div class="field" style="margin-top:16px;margin-bottom:10px">
            <input type="number" id="appliedInput" min="0" step="1000" placeholder="输入申请金额">
          </div>
          <button class="btn btn-ghost btn-sm" id="btnSaveApplied" style="width:100%">录入申请金额</button>
        </div>
        <div class="card deep">
          <div class="card-label">已花费</div>
          <div class="metric sm" id="spentVal">--</div>
          <div class="card-foot" id="spentFoot">来自飞书本月已发布费用字段</div>
          <button class="btn btn-ghost btn-sm" id="btnRefresh" style="margin-top:16px;width:100%">刷新花费</button>
        </div>
      </div>
      <div class="card section-gap">
        <div class="card-label">按供应商花费</div>
        <div id="supplierRank"></div>
      </div>
    `

    const demoSlot = main.querySelector('#demoSlot')
    const ring = main.querySelector('#ring')
    const ringVal = main.querySelector('#ringVal')
    const remainVal = main.querySelector('#remainVal')
    const appliedVal = main.querySelector('#appliedVal')
    const appliedInput = main.querySelector('#appliedInput')
    const spentVal = main.querySelector('#spentVal')
    const spentFoot = main.querySelector('#spentFoot')
    const supplierRank = main.querySelector('#supplierRank')
    const btnSaveApplied = main.querySelector('#btnSaveApplied')
    const btnRefresh = main.querySelector('#btnRefresh')

    let applied = 0
    let spent = 0
    let hasCost = true

    function render() {
      const remain = applied - spent
      const pct = applied > 0 ? Math.max(0, Math.min(100, Math.round((remain / applied) * 100))) : 0
      ring.style.setProperty('--pct', pct)
      ringVal.textContent = applied > 0 ? pct + '%' : '--'
      remainVal.textContent = fmtMoney(remain)
      remainVal.classList.toggle('green', remain >= 0)
      appliedVal.textContent = fmtMoney(applied)
      spentVal.textContent = fmtMoney(spent)
      spentFoot.textContent = hasCost ? '来自飞书本月已发布费用字段' : '数据不全，未参与计算'
    }

    async function loadSpend() {
      const r = await DS.getPublish(DS.monthRange())
      demoSlot.innerHTML = sourceBanner(r)
      hasCost = r.rows.every((p) => p.cost !== null && p.cost !== undefined && p.cost !== '')
      spent = r.rows.reduce((a, p) => a + (Number(p.cost) || 0), 0)

      const sup = DS.bySupplier(r.rows).sort((a, b) => b.cost - a.cost)
      const max = sup.length ? sup[0].cost : 1
      supplierRank.innerHTML = sup.length
        ? sup.map((s) => `
            <div class="rank-row">
              <div class="rank-name">${esc(s.supplier)}</div>
              <div class="rank-bar-bg"><div class="rank-bar" style="width:${Math.round((s.cost / max) * 100)}%"></div></div>
              <div class="rank-val">${fmtMoney(s.cost)}</div>
            </div>`).join('')
        : `<div class="empty-state">暂无花费数据</div>`
      render()
    }

    async function loadApplied() {
      try {
        const row = await Cloud.loadBudget(month)
        applied = row ? Number(row.applied) || 0 : 0
        if (row) appliedInput.value = row.applied
      } catch (e) {
        toast('申请金额读取失败：' + (e.message || e), true)
      }
      render()
    }

    btnSaveApplied.onclick = async () => {
      const v = Number(appliedInput.value)
      if (!isFinite(v) || v < 0) {
        toast('请输入有效的金额', true)
        return
      }
      btnSaveApplied.disabled = true
      try {
        await Cloud.saveBudget(month, v)
        applied = v
        render()
        toast('申请金额已保存')
      } catch (e) {
        toast('保存失败：' + (e.message || e), true)
      } finally {
        btnSaveApplied.disabled = false
      }
    }

    btnRefresh.onclick = async () => {
      btnRefresh.disabled = true
      try {
        await loadSpend()
        toast('花费已刷新')
      } catch (e) {
        toast('刷新失败：' + (e.message || e), true)
      } finally {
        btnRefresh.disabled = false
      }
    }

    loadApplied()
    loadSpend()
  }

  /* 切片器给总览页复用（同一套筛选状态与选项加载） */
  App.mountSlicer = mountSlicer
  App.slicerState = (key) => slicerStates[key]
})();
