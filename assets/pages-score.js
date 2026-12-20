/* 批次5：供应商评分草稿 —— 文件柜的唯一输出功能 */
(function () {
  const { toast, esc, fmtMoney, fmtNum } = App
  const DS = window.DataSource

  App.PAGES.score = function (main) {
    main.innerHTML = `
      <div class="page-head">
        <div>
          <h1 class="page-title">供应商评分</h1>
          <p class="page-desc">从文件柜已有的审核意见、漏更记录、投放数据汇总出草稿，你确认后存档。</p>
        </div>
        <button class="btn btn-primary" id="btnGen">生成评分草稿</button>
      </div>
      <div id="demoSlot"></div>
      <div class="card" id="statBox"></div>
      <div class="card section-gap" id="rankBox"></div>
      <div class="card section-gap" id="aiPanel" style="display:none">
        <div class="row-between">
          <div class="card-label" style="margin:0">评分草稿</div>
          <div class="inline">
            <span class="small muted" id="aiStatus"></span>
            <button class="btn btn-primary btn-sm" id="btnSave" disabled>确认存档</button>
          </div>
        </div>
        <div class="ai-box" id="aiBox" style="margin-top:14px"></div>
      </div>
    `

    const demoSlot = main.querySelector('#demoSlot')
    const statBox = main.querySelector('#statBox')
    const rankBox = main.querySelector('#rankBox')
    const panel = main.querySelector('#aiPanel')
    const box = panel.querySelector('#aiBox')
    const status = panel.querySelector('#aiStatus')
    const btnSave = panel.querySelector('#btnSave')
    const btnGen = main.querySelector('#btnGen')
    let content = ''
    let summary = null

    async function loadStats() {
      statBox.innerHTML = `<div class="empty-state">汇总存档中…</div>`
      try {
        const [archives, pub] = await Promise.all([
          Cloud.listArchives('all'),
          DS.getPublish(DS.monthRange()),
        ])
        demoSlot.innerHTML = pub.isDemo ? DS.demoBanner(pub.error) : DS.liveBanner(pub.meta, pub.range, { rows: pub.rows })

        const reviewCount = archives.filter((a) => a.archive_type === 'review').length
        const recordCount = archives.filter((a) => a.archive_type === 'record').length
        const suppliers = new Set()
        archives.forEach((a) => { if (a.supplier) suppliers.add(a.supplier) })
        pub.rows.forEach((p) => suppliers.add(p.supplier))

        const sup = DS.bySupplier(pub.rows)
        summary = { archives, pub, sup, suppliers: Array.from(suppliers) }

        statBox.innerHTML = `
          <div class="card-label">可用于评分的素材</div>
          <div class="grid grid-4" style="margin-top:6px">
            <div class="card deep"><div class="card-label">供应商</div><div class="metric sm">${suppliers.size}<span class="metric-unit">家</span></div></div>
            <div class="card deep"><div class="card-label">审核意见</div><div class="metric sm">${reviewCount}<span class="metric-unit">条</span></div></div>
            <div class="card deep"><div class="card-label">每日记录</div><div class="metric sm">${recordCount}<span class="metric-unit">条</span></div></div>
            <div class="card deep"><div class="card-label">存档总数</div><div class="metric sm">${archives.length}<span class="metric-unit">条</span></div></div>
          </div>
          <div class="card-foot">素材越全，评分越准。数据不全的供应商会标注并排除计算。</div>
        `

        const maxPlay = sup.length ? Math.max(...sup.map((s) => s.play)) : 1
        rankBox.innerHTML = `
          <div class="card-label">投放表现（按播放量）</div>
          <div style="margin-top:10px">
            ${sup.length ? sup.sort((a, b) => b.play - a.play).map((s) => `
              <div class="rank-row">
                <div class="rank-name">${esc(s.supplier)}</div>
                <div class="rank-bar-bg"><div class="rank-bar" style="width:${Math.round((s.play / maxPlay) * 100)}%"></div></div>
                <div class="rank-val">${fmtNum(s.play)}万</div>
              </div>`).join('') : `<div class="empty-state">暂无投放数据</div>`}
          </div>
          <div class="card-foot">性价比 = 费用 ÷ 播放量，数值越低越划算</div>
        `
      } catch (e) {
        statBox.innerHTML = `<div class="empty-state">汇总失败：${esc(e.message || e)}</div>`
      }
    }

    btnGen.onclick = async () => {
      if (!summary) return
      btnGen.disabled = true
      panel.style.display = 'block'
      box.textContent = ''
      box.classList.remove('empty')
      box.classList.add('streaming')
      status.textContent = 'AI 汇总中…'
      btnSave.disabled = true
      content = ''

      try {
        const { archives, pub, sup } = summary
        const reviews = archives.filter((a) => a.archive_type === 'review')
        const records = archives.filter((a) => a.archive_type === 'record')

        const system = `你是药企新媒体供应商评估助手。依据用户提供的口径卡与历史存档，对供应商做季度评分草稿。
评分维度：投放效果、性价比（费用÷播放量，越低越好）、内容质量（依据审核意见）、配合度（依据漏更记录）。
要求：1) 逐家给出分数与理由；2) 数据不全的供应商标注"数据不全"，不强行打分；3) 给出合作建议（继续/观察/淘汰）；4) 不编造存档中不存在的事实。
注意：这是草稿，最终由人工确认。`

        const user = `${App.cardContext()}

【投放数据】${pub.isDemo ? '（当前为演示数据）' : ''}
${sup.map((s) => `${s.supplier}｜发布${s.count}条｜播放${s.play.toFixed(1)}万｜点赞${s.like}｜评赞比${(s.ratio * 100).toFixed(2)}%｜费用${s.cost}元｜性价比${s.cpm.toFixed(1)}元/万播放`).join('\n')}

【审核意见存档】${reviews.length ? reviews.map((r) => `${r.supplier || '未标注供应商'}｜${r.topic}｜${r.content.slice(0, 200)}`).join('\n') : '暂无'}

【每日记录存档】${records.length ? records.map((r) => `${r.topic}｜${r.content.slice(0, 200)}`).join('\n') : '暂无'}

请输出：评分汇总表、逐家说明、合作建议。`

        await Cloud.runAI({
          system,
          user,
          onDelta: (d) => { content += d; box.textContent = content },
        })
        box.classList.remove('streaming')
        status.textContent = '草稿已生成 · 请复核后存档'
        btnSave.disabled = false
      } catch (e) {
        box.classList.remove('streaming')
        box.classList.add('empty')
        box.textContent = '生成失败：' + Cloud.describeAIError(e) + '。可重试。'
        status.textContent = '失败'
      } finally {
        btnGen.disabled = false
      }
    }

    btnSave.onclick = async () => {
      if (!content.trim()) return
      btnSave.disabled = true
      status.textContent = '存档中…'
      try {
        const row = await Cloud.saveArchive({
          type: 'score',
          topic: '供应商评分草稿',
          content,
        })
        status.textContent = '已存档'
        toast('已存入文件柜：' + row.archive_name)
      } catch (e) {
        status.textContent = '存档失败'
        toast('存档失败，内容已保留：' + (e.message || e), true)
        btnSave.disabled = false
      }
    }

    loadStats()
  }
})();
