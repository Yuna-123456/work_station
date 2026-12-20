/* 批次4：四个工位（分析 / 记录 / 审核 / 费用） */
(function () {
  const { toast, esc, fmtNum, fmtMoney } = App
  const DS = window.DataSource

  function sourceBanner(r, rows, missing) {
    if (r.isDemo) return DS.demoBanner(r.error)
    return DS.liveBanner(r.meta, r.range, { rows: Array.isArray(rows) ? rows : r.rows, missing })
  }

  /* ---------- 切片器（总览 / 数据分析 / 数据记录共用） ---------- */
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
    analysis: { preset: 'card', start: '', end: '', month: '', supplier: '', platform: '', keyword: '' },
    record: { preset: 'card', start: '', end: '', month: '', supplier: '', platform: '', keyword: '' },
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

  /* 通用：AI 结果区 + 存档动作 */
  function aiPanel(title) {
    return `
      <div class="card section-gap" id="aiPanel" style="display:none">
        <div class="row-between">
          <div class="card-label" style="margin:0">${title}</div>
          <div class="inline">
            <span class="small muted" id="aiStatus"></span>
            <button class="btn btn-primary btn-sm" id="btnSave" disabled>存入文件柜</button>
          </div>
        </div>
        <div class="ai-box" id="aiBox" style="margin-top:14px"></div>
        <div class="field" style="margin-top:14px;display:none" id="topicRow">
          <label class="field-label">存档主题</label>
          <input type="text" id="topicInput" maxlength="60" placeholder="给这条结果起个名字">
        </div>
      </div>`
  }

  function bindAI(panel, { type, supplier, defaultTopic, onSaved }) {
    const box = panel.querySelector('#aiBox')
    const status = panel.querySelector('#aiStatus')
    const btnSave = panel.querySelector('#btnSave')
    const topicRow = panel.querySelector('#topicRow')
    const topicInput = panel.querySelector('#topicInput')
    let content = ''

    return {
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

  /* ============ 工位1：数据分析 ============ */
  App.PAGES.analysis = function (main, params) {
    const kind = params.kind || '投放'
    main.innerHTML = `
      <div class="page-head">
        <div>
          <h1 class="page-title">数据分析</h1>
          <p class="page-desc">三张卡自动带入，不用再交代背景。用切片器随时看不同时间、供应商、平台的数据，不必改档案里的数据范围卡。</p>
        </div>
        <div class="inline">
          <button class="btn btn-sm ${kind === '投放' ? 'btn-primary' : 'btn-ghost'}" data-kind="投放">投放分析</button>
          <button class="btn btn-sm ${kind === '竞品' ? 'btn-primary' : 'btn-ghost'}" data-kind="竞品">竞品分析</button>
        </div>
      </div>
      ${kind === '投放' ? '<div id="slicerSlot"></div>' : ''}
      <div id="demoSlot"></div>
      <div class="card" id="dataBox"></div>
      <div class="card section-gap">
        <div class="row-between">
          <div>
            <div class="card-label" style="margin:0">本次分析范围</div>
            <div class="small muted">三张卡 + 上方切片条件自动带入，无需重填</div>
          </div>
          <button class="btn btn-primary" id="btnRun">开始分析</button>
        </div>
        <div class="field" style="margin-top:16px;margin-bottom:0">
          <label class="field-label">补充要求（可选）</label>
          <input type="text" id="extra" maxlength="200" placeholder="例如：重点看性价比最高的供应商">
        </div>
      </div>
      ${aiPanel('分析结果')}
    `

    main.querySelectorAll('[data-kind]').forEach((b) => {
      b.onclick = () => App.go('analysis', { kind: b.dataset.kind })
    })

    const demoSlot = main.querySelector('#demoSlot')
    const dataBox = main.querySelector('#dataBox')
    const btnRun = main.querySelector('#btnRun')
    const extra = main.querySelector('#extra')
    const panel = main.querySelector('#aiPanel')
    let current = { rows: [], rng: null, flt: '', isDemo: false }
    let loadSeq = 0

    const ai = bindAI(panel, {
      type: 'analysis',
      defaultTopic: () => `${kind}分析`,
      supplier: () => '',
    })
    panel.querySelector('#btnSave').onclick = ai.save

    async function loadData() {
      const seq = ++loadSeq
      dataBox.innerHTML = `<div class="empty-state">读取数据中…</div>`
      panel.style.display = 'none'
      panel.querySelector('#aiBox').textContent = ''
      panel.querySelector('#aiStatus').textContent = ''
      panel.querySelector('#btnSave').disabled = true
      if (kind === '投放') {
        const st = slicerStates.analysis
        const rng = DS.buildRange(st.preset, st.start, st.end, st.month)
        const r = await DS.getPublish(rng)
        if (seq !== loadSeq) return
        const rows = DS.filterRows(r.rows, st)
        const flt = DS.filterLabel(st, r.range)
        current = { rows, rng: r.range, flt, isDemo: r.isDemo }
        demoSlot.innerHTML = sourceBanner(r, rows)
        const s = DS.summarize(rows)
        if (!rows.length) {
          const msg = r.rows.length
            ? '当前筛选条件下没有记录，试试放宽供应商 / 平台 / 关键词，或把时间调到「近30天 / 本月」。'
            : '这个时间范围内还没有已发布的投放记录。可在上方切片器切换时间，或去「我的档案 → 数据范围卡」改默认范围。'
          dataBox.innerHTML = `
            <div class="card-label">本次数据概览 · <span class="tag purple">${esc(flt)}</span></div>
            <div class="empty-state">${msg}</div>
            <div class="card-foot">时间范围：${esc(r.range.label)}</div>
          `
          btnRun.disabled = true
          return
        }
        btnRun.disabled = false
        const topRows = [...rows].sort((a, b) => b.play - a.play).slice(0, 12)
        dataBox.innerHTML = `
          <div class="card-label">本次数据概览 · <span class="tag purple">${esc(flt)}</span></div>
          <div class="grid grid-4" style="margin-top:6px">
            <div class="card deep"><div class="card-label">发布条数</div><div class="metric sm">${s.count}<span class="metric-unit">条</span></div></div>
            <div class="card deep"><div class="card-label">总播放</div><div class="metric sm">${fmtNum(s.play)}<span class="metric-unit">万</span></div></div>
            <div class="card deep"><div class="card-label">评赞比</div><div class="metric sm green">${(s.ratio * 100).toFixed(2)}<span class="metric-unit">%</span></div></div>
            <div class="card deep"><div class="card-label">总花费</div><div class="metric sm">${fmtMoney(s.cost)}</div></div>
          </div>
          <table class="table" style="margin-top:20px">
            <thead><tr><th>供应商</th><th>账号</th><th>平台</th><th class="num">播放(万)</th><th class="num">点赞</th><th class="num">费用</th></tr></thead>
            <tbody>
              ${topRows.map((p) => `
                <tr>
                  <td>${esc(p.supplier)}</td>
                  <td>${esc(p.account)}</td>
                  <td><span class="tag">${esc(p.platform)}</span></td>
                  <td class="num">${fmtNum(p.play)}</td>
                  <td class="num">${fmtNum(p.like, 0)}</td>
                  <td class="num">${fmtMoney(p.cost)}</td>
                </tr>`).join('')}
            </tbody>
          </table>
          <div class="card-foot">筛选条件：${esc(flt)}。共 ${s.count} 条，展示播放量前 ${topRows.length} 条${s.pending ? `；其中 ${s.pending} 条数据待回收` : ''}。评赞比 = 评论量 ÷ 点赞量</div>
        `
      } else {
        const r = await DS.getCompetitors()
        if (seq !== loadSeq) return
        current = { rows: r.rows, rng: null, flt: '竞品分析', isDemo: r.isDemo }
        demoSlot.innerHTML = DS.demoBanner(r.error)
        dataBox.innerHTML = `
          <div class="card-label">竞品数据概览</div>
          <table class="table" style="margin-top:10px">
            <thead><tr><th>品牌</th><th>平台</th><th class="num">内容数</th><th class="num">播放(万)</th><th class="num">点赞(万)</th><th class="num">抖音指数</th></tr></thead>
            <tbody>
              ${r.rows.map((c) => `
                <tr>
                  <td>${esc(c.brand)}</td>
                  <td><span class="tag">${esc(c.platform)}</span></td>
                  <td class="num">${c.posts}</td>
                  <td class="num">${fmtNum(c.play)}</td>
                  <td class="num">${fmtNum(c.like)}</td>
                  <td class="num">${c.index}</td>
                </tr>`).join('')}
            </tbody>
          </table>
          <div class="card-foot">竞品名单可在数据范围卡里维护；第一版为手工/导入数据</div>
        `
      }
    }

    btnRun.onclick = async () => {
      const rows = current.rows
      if (!rows.length) return
      btnRun.disabled = true
      ai.start()
      try {
        let dataText
        if (kind === '投放') {
          const rng = current.rng
          const s = DS.summarize(rows)
          const sup = DS.bySupplier(rows)
          const top = [...rows].sort((a, b) => b.play - a.play).slice(0, 15)
          dataText = `投放数据（时间范围：${rng.label}；${s.count} 条，${s.pending} 条数据待回收）：
概览：总播放 ${s.play.toFixed(1)} 万｜总点赞 ${s.like}｜总评论 ${s.comment}｜总花费 ${s.cost} 元｜评赞比 ${(s.ratio * 100).toFixed(2)}%
按供应商汇总：
${sup.map((x) => `${x.supplier}｜发布${x.count}条｜播放${x.play.toFixed(1)}万｜点赞${x.like}｜评论${x.comment}｜费用${x.cost}元｜评赞比${(x.ratio * 100).toFixed(2)}%`).join('\n')}
播放量前 ${top.length} 条：
${top.map((p) => `${p.supplier}｜${p.account}｜${p.platform}｜播放${p.play}万｜点赞${p.like}｜收藏${p.collect}｜评论${p.comment}｜费用${p.cost}元${p.title ? '｜' + String(p.title).slice(0, 30) : ''}`).join('\n')}`
        } else {
          dataText = '竞品数据：\n' + (await DS.getCompetitors()).rows.map((c) =>
            `${c.brand}｜${c.platform}｜内容${c.posts}条｜播放${c.play}万｜点赞${c.like}万｜抖音指数${c.index}`
          ).join('\n')
        }

        const system = `你是药企新媒体投放分析助手。严格依据用户提供的背景卡、数据范围卡、分析口径卡进行分析。
要求：1) 结论先行；2) 给出可执行建议；3) 指标口径以口径卡为准；4) 不编造数据中不存在的事实。`

        const user = `${App.cardContext()}

【本次任务】${kind}分析${kind === '投放' ? `（时间范围：${current.rng.label}；筛选条件：${current.flt}）` : ''}
${extra.value.trim() ? '【补充要求】' + extra.value.trim() + '\n' : ''}
【数据】${current.isDemo ? '（当前为演示数据）\n' : '\n'}${dataText}

请输出：核心结论、关键指标表现、值得关注的异常或机会、具体行动建议。`

        await Cloud.runAI({ system, user, onDelta: ai.delta })
        ai.done()
      } catch (e) {
        ai.fail(Cloud.describeAIError(e))
      } finally {
        btnRun.disabled = false
      }
    }

    if (kind === '投放') {
      mountSlicer(main.querySelector('#slicerSlot'), 'analysis', () => loadData())
    }
    loadData()
  }

  /* ============ 工位2：数据记录 + 漏更 ============ */
  App.PAGES.record = function (main, params) {
    main.innerHTML = `
      <div class="page-head">
        <div>
          <h1 class="page-title">数据记录</h1>
          <p class="page-desc">用切片器筛选时间、供应商、平台，查看飞书已完成记录与应发未发名单。催更动作在企业微信完成。</p>
        </div>
        <div class="inline head-actions">
          <button class="btn btn-ghost" id="btnIncr" title="只写入今天新增或有过更新的记录（历史记录被修改也计入），适合日常快速同步">增量同步</button>
          <button class="btn btn-primary" id="btnPull">拉取飞书数据</button>
        </div>
      </div>
      <div id="slicerSlot"></div>
      <div id="demoSlot"></div>
      <div class="grid split-4-6">
        <div class="card dark" id="missBox"></div>
        <div class="card" id="recBox"></div>
      </div>
      ${aiPanel('记录整理结果')}
    `

    const demoSlot = main.querySelector('#demoSlot')
    const missBox = main.querySelector('#missBox')
    const recBox = main.querySelector('#recBox')
    const btnPull = main.querySelector('#btnPull')
    const btnIncr = main.querySelector('#btnIncr')
    const panel = main.querySelector('#aiPanel')
    let view = { rows: [], missing: [], rng: null, flt: '', missingAll: 0, pub: null, isDemo: false }
    let loadSeq = 0

    const ai = bindAI(panel, {
      type: 'record',
      defaultTopic: () => '每日记录',
      supplier: () => '',
    })
    panel.querySelector('#btnSave').onclick = ai.save

    missBox.innerHTML = `<div class="card-label">漏更提醒</div>
      <div class="empty-state">读取中…</div>`
    recBox.innerHTML = `<div class="card-label">发布记录</div>
      <div class="empty-state">读取中…</div>`

    async function load({ live = false, analyze = false, mode = 'full' } = {}) {
      const isIncr = mode === 'incremental'
      if (live) {
        btnPull.disabled = true
        btnIncr.disabled = true
        if (isIncr) btnIncr.textContent = '正在增量同步…'
        else btnPull.textContent = '正在拉取飞书…'
        const pulling = isIncr ? '正在从飞书增量同步当日新增 / 更新的记录…' : '正在从飞书拉取最新数据…'
        missBox.innerHTML = `<div class="card-label">漏更提醒</div><div class="empty-state">${pulling}</div>`
        recBox.innerHTML = `<div class="card-label">发布记录</div><div class="empty-state">${pulling}</div>`
        const res = await DS.syncFromFeishu(mode)
        btnPull.textContent = '拉取飞书数据'
        btnIncr.textContent = '增量同步'
        if (res.ok) toast(res.message)
        else if (isIncr) toast('增量同步失败：' + res.reason, true)
        else toast('未能实时拉取飞书（' + res.reason + '），已改为读取最近一次同步快照', true)
      }

      const seq = ++loadSeq
      btnPull.disabled = true
      btnIncr.disabled = true
      if (!analyze) {
        panel.style.display = 'none'
        panel.querySelector('#aiBox').textContent = ''
        panel.querySelector('#aiStatus').textContent = ''
        panel.querySelector('#btnSave').disabled = true
      }
      try {
        const st = slicerStates.record
        const rng = DS.buildRange(st.preset, st.start, st.end, st.month)
        const [pub, sch] = await Promise.all([DS.getPublish(rng), DS.getSchedule()])
        if (seq !== loadSeq) return
        const rows = DS.filterRows(pub.rows, st)
        const missingAll = DS.getMissing(sch.rows, rng)
        const missing = DS.filterRows(missingAll, st)
        const flt = DS.filterLabel(st, rng)
        view = { rows, missing, rng, flt, missingAll: missingAll.length, pub, isDemo: pub.isDemo }

        demoSlot.innerHTML = sourceBanner(pub, rows, missing)

        const overdue = missing.filter((m) => m.overdue).length
        const dueToday = missing.filter((m) => m.dueToday).length
        const s = DS.summarize(rows)
        const recent = rows.slice(0, 12)

        missBox.innerHTML = `
          <div class="card-label">漏更提醒 · 应发未发</div>
          <div class="row-between">
            <div class="metric sm ${missing.length ? '' : 'green'}">${missing.length}<span class="metric-unit">个账号应发未发</span></div>
            <span class="small muted">已逾期 ${overdue} · 今日待发 ${dueToday}</span>
          </div>
          <div class="stack" style="margin-top:16px">
            ${missing.length ? missing.map((m) => `
              <div class="row-between" style="padding:10px 0;border-bottom:1px solid var(--line)">
                <div>
                  <div class="small">${esc(m.account)}</div>
                  <div class="small muted">${esc(m.supplier)} · ${esc(m.platform)}${m.plan_date ? ' · 计划 ' + esc(m.plan_date) : ''}</div>
                </div>
                <span class="tag orange">${m.overdue ? '已逾期' : '今日待发'}</span>
              </div>`).join('') : `<div class="small muted">${missingAll.length ? '当前筛选条件下没有应发未发账号' : '当前时间范围内没有应发未发账号'}</div>`}
          </div>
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
        } else {
          recBox.innerHTML = `
            <div class="card-label">发布记录${rangeChip}</div>
            <div class="grid grid-3" style="margin-top:6px">
              <div class="card deep"><div class="card-label">已发布</div><div class="metric sm">${s.count}<span class="metric-unit">条</span></div></div>
              <div class="card deep"><div class="card-label">播放</div><div class="metric sm">${fmtNum(s.play)}<span class="metric-unit">万</span></div></div>
              <div class="card deep"><div class="card-label">花费</div><div class="metric sm">${fmtMoney(s.cost)}</div></div>
            </div>
            <table class="table" style="margin-top:18px">
              <thead><tr><th>供应商</th><th>账号</th><th>平台</th><th class="num">播放(万)</th><th class="num">点赞</th></tr></thead>
              <tbody>
                ${recent.map((p) => `
                  <tr>
                    <td>${esc(p.supplier)}</td>
                    <td>${esc(p.account)}</td>
                    <td><span class="tag">${esc(p.platform)}</span></td>
                    <td class="num">${fmtNum(p.play)}</td>
                    <td class="num">${fmtNum(p.like, 0)}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
            <div class="card-foot">筛选条件：${esc(flt)}。共 ${s.count} 条，展示最近 ${recent.length} 条${s.pending ? `；其中 ${s.pending} 条数据待回收` : ''}</div>
          `
        }

        if (analyze) {
          if (!rows.length) {
            const pbox = panel.querySelector('#aiBox')
            panel.style.display = 'block'
            pbox.classList.remove('streaming')
            pbox.classList.add('empty')
            pbox.textContent = pub.rows.length
              ? `当前筛选条件（${flt}）下没有已发布记录，暂无可整理的数据。`
              : `时间范围 ${rng.label} 内还没有已发布的记录，暂无可整理的数据。先看左侧漏更提醒；等这个时间段有发布数据后再整理。`
            panel.querySelector('#aiStatus').textContent = '暂无可分析数据'
            panel.querySelector('#btnSave').disabled = true
          } else {
            ai.start()
            const system = `你是药企新媒体投放记录助手。依据背景卡与口径卡，把指定筛选条件下的投放数据整理成简洁的记录摘要。
要求：结论先行、数据准确、不编造；所有"概览/汇总"只针对给定的筛选条件。`
            const sup = DS.bySupplier(rows)
            const user = `${App.cardContext()}

【时间范围】${rng.label}（来自${st.preset === 'card' ? '数据范围卡' : '切片器'}）
【筛选条件】${flt}
【已发布数据】${pub.isDemo ? '（当前为演示数据）' : ''}
共 ${s.count} 条（${s.pending} 条数据待回收）｜总播放 ${s.play.toFixed(1)} 万｜总点赞 ${s.like}｜总评论 ${s.comment}｜总花费 ${s.cost} 元｜评赞比 ${(s.ratio * 100).toFixed(2)}%
按供应商：
${sup.map((x) => `${x.supplier}｜${x.count}条｜播放${x.play.toFixed(1)}万｜点赞${x.like}｜费用${x.cost}元`).join('\n')}

【应发未发名单】${missing.length ? missing.map((m) => `${m.supplier}｜${m.account}｜${m.platform}｜计划${m.plan_date}${m.overdue ? '（已逾期）' : '（今日）'}`).join('\n') : '无'}

请输出：当前筛选范围的投放概览、表现突出的内容、漏更情况与催更建议。`

            await Cloud.runAI({ system, user, onDelta: ai.delta })
            ai.done()
          }
        }
      } catch (e) {
        if (seq !== loadSeq) return
        toast('数据读取失败：' + (e.message || e), true)
        missBox.innerHTML = `<div class="card-label">漏更提醒</div>
          <div class="empty-state">数据读取失败，未使用空数据。请重试。</div>`
        recBox.innerHTML = `<div class="card-label">发布记录</div>
          <div class="empty-state">数据读取失败，未使用空数据。请重试。</div>`
        ai.fail(Cloud.describeAIError(e))
      } finally {
        if (seq === loadSeq) {
          btnPull.disabled = false
          btnIncr.disabled = false
        }
      }
    }

    btnPull.onclick = () => load({ live: true, analyze: true, mode: 'full' })
    btnIncr.onclick = () => load({ live: true, analyze: false, mode: 'incremental' })
    mountSlicer(main.querySelector('#slicerSlot'), 'record', () => load({ live: false, analyze: false }))
    load({ live: false, analyze: params.focus === 'miss' })
  }

  /* ============ 工位3：内容审核 ============ */
  App.PAGES.review = function (main) {
    main.innerHTML = `
      <div class="page-head">
        <div>
          <h1 class="page-title">内容审核</h1>
          <p class="page-desc">脚本与文案 AI 逐条出意见；视频仅审口播稿与画面文字，最终把关在你。</p>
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
          <div class="card-label">审核维度</div>
          <div class="stack">
            <div class="row-between"><span class="small">合规红线</span><span class="tag green">必查</span></div>
            <div class="row-between"><span class="small">内容准确性</span><span class="tag green">必查</span></div>
            <div class="row-between"><span class="small">表达质量</span><span class="tag">建议</span></div>
            <div class="row-between"><span class="small">平台适配</span><span class="tag">建议</span></div>
          </div>
          <div class="card-foot">维度来自口径卡；口径卡补充后这里同步生效</div>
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
    const panel = main.querySelector('#aiPanel')
    let kind = '脚本'

    const ai = bindAI(panel, {
      type: 'review',
      defaultTopic: () => `${kind}审核`,
      supplier: () => supplier.value.trim(),
    })
    panel.querySelector('#btnSave').onclick = ai.save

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
        const system = `你是药企新媒体内容审核助手。依据用户提供的口径卡审核${kind}，输出结构化修改意见。
审核维度：合规红线（处方药推广相关）、内容准确性、表达质量、平台适配。
要求：1) 逐条指出问题所在原文；2) 给出具体改法；3) 按严重程度排序；4) 不编造原文没有的内容。
注意：你的意见仅作辅助参考，最终由人工确认。`

        const user = `${App.cardContext()}

【审核类型】${kind}
【供应商】${supplier.value.trim() || '未填写'}
【待审内容】
${text}

请输出：总体判断、必须修改项、建议修改项、可直接使用的修改后版本（如适用）。`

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
