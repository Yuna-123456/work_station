(function () {
/* 批次1：三张卡配置页 + 文件柜底层 */
const { toast, esc, fmtDate } = App

App.PAGES.cards = function (main) {
  main.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">我的档案</h1>
        <p class="page-desc">三张卡只需填一次，之后所有工位自动带上，不用再重复交代背景。</p>
      </div>
    </div>
    <div class="grid grid-3" id="cardGrid"></div>
    <div class="card section-gap">
      <div class="row-between">
        <div>
          <div class="card-label">上下文预览</div>
          <div class="small muted">这是 AI 每次工作时实际读到的内容</div>
        </div>
      </div>
      <div class="ai-box" id="ctxPreview" style="margin-top:14px"></div>
    </div>
  `

  const grid = main.querySelector('#cardGrid')
  const preview = main.querySelector('#ctxPreview')

  function refreshPreview() {
    preview.textContent = App.cardContext()
    preview.classList.toggle('empty', !App.cardContext().trim())
  }

  Cloud.CARD_DEFS.forEach((def) => {
    const card = document.createElement('div')
    card.className = 'card'
    card.innerHTML = `
      <div class="icon-block ${def.key === 'background' ? 'green' : def.key === 'datarange' ? 'purple' : 'orange'}">
        ${def.key === 'background' ? '◈' : def.key === 'datarange' ? '▤' : '◎'}
      </div>
      <div class="card-label">${def.title}</div>
      <textarea data-key="${def.key}" placeholder="${def.hint}"></textarea>
      <p class="field-hint">${def.hint}</p>
      <div class="row-between" style="margin-top:14px">
        <span class="small muted" data-status="${def.key}"></span>
        <button class="btn btn-primary btn-sm" data-save="${def.key}">保存</button>
      </div>
    `
    grid.appendChild(card)

    const ta = card.querySelector('textarea')
    const status = card.querySelector(`[data-status="${def.key}"]`)
    const btn = card.querySelector(`[data-save="${def.key}"]`)
    ta.value = App.State.cards[def.key] || ''

    ta.oninput = () => {
      App.State.cards[def.key] = ta.value
      refreshPreview()
    }

    btn.onclick = async () => {
      btn.disabled = true
      status.textContent = '保存中…'
      try {
        await Cloud.saveCard(def.key, ta.value)
        App.State.cards[def.key] = ta.value
        App.notifyCardsChanged()
        status.textContent = '已保存'
        toast(`${def.title}已保存，其他已打开的数据页会按新配置刷新`)
      } catch (e) {
        status.textContent = '保存失败'
        toast('保存失败，内容已保留在输入框：' + (e.message || e), true)
      } finally {
        btn.disabled = false
      }
    }
  })

  refreshPreview()
}

/* ---------- 文件柜 ---------- */
const TYPE_LABEL = {
  analysis: '分析结果',
  record: '每日记录',
  review: '审核意见',
  budget: '费用记录',
  idea: '灵感',
  score: '评分草稿',
}

App.TYPE_LABEL = TYPE_LABEL

App.PAGES.archive = function (main, params) {
  const filter = params.type || 'all'
  main.innerHTML = `
    <div class="page-head">
      <div>
        <h1 class="page-title">文件柜</h1>
        <p class="page-desc">所有结果都存这里，按类型筛选，点开看详情。评分草稿也从这里汇总。</p>
      </div>
      <button class="btn btn-ghost" id="btnScore">生成评分草稿</button>
    </div>
    <div class="inline" id="typeTabs" style="margin-bottom:20px"></div>
    <div class="card" id="listBox"></div>
    <div class="card section-gap" id="detailBox" style="display:none"></div>
  `

  const tabs = main.querySelector('#typeTabs')
  const listBox = main.querySelector('#listBox')
  const detailBox = main.querySelector('#detailBox')

  const tabDefs = [{ id: 'all', name: '全部' }].concat(
    Object.entries(TYPE_LABEL).map(([id, name]) => ({ id, name }))
  )
  tabs.innerHTML = tabDefs
    .map(
      (t) =>
        `<button class="btn btn-sm ${t.id === filter ? 'btn-primary' : 'btn-ghost'}" data-type="${t.id}">${t.name}</button>`
    )
    .join('')
  tabs.querySelectorAll('button').forEach((b) => {
    b.onclick = () => App.go('archive', { type: b.dataset.type })
  })

  async function loadList() {
    listBox.innerHTML = `<div class="empty-state">读取中…</div>`
    try {
      const rows = await Cloud.listArchives(filter)
      if (!rows.length) {
        listBox.innerHTML = `<div class="empty-state">这里还没有内容。去工位做一件事，结果会自动存进来。</div>`
        return
      }
      listBox.innerHTML = `
        <table class="table">
          <thead>
            <tr><th>名称</th><th>类型</th><th>供应商</th><th>时间</th><th></th></tr>
          </thead>
          <tbody>
            ${rows
              .map(
                (r) => `
              <tr>
                <td>${esc(r.archive_name)}</td>
                <td><span class="tag ${r.archive_type === 'score' ? 'purple' : r.archive_type === 'idea' ? 'orange' : 'green'}">${TYPE_LABEL[r.archive_type] || r.archive_type}</span></td>
                <td class="muted">${esc(r.supplier) || '-'}</td>
                <td class="muted small">${fmtDate(r.created_at)}</td>
                <td class="num"><button class="btn btn-ghost btn-sm" data-id="${r.id}">查看</button></td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      `
      listBox.querySelectorAll('[data-id]').forEach((b) => {
        b.onclick = () => showDetail(b.dataset.id)
      })
    } catch (e) {
      listBox.innerHTML = `<div class="empty-state">读取失败：${esc(e.message || e)}</div>`
    }
  }

  async function showDetail(id) {
    detailBox.style.display = 'block'
    detailBox.innerHTML = `<div class="empty-state">读取中…</div>`
    try {
      const r = await Cloud.getArchive(id)
      if (!r) {
        detailBox.innerHTML = `<div class="empty-state">这条记录已不存在</div>`
        return
      }
      detailBox.innerHTML = `
        <div class="row-between">
          <div>
            <div class="card-label">${TYPE_LABEL[r.archive_type] || r.archive_type}</div>
            <div style="font-size:17px;font-weight:700">${esc(r.archive_name)}</div>
            <div class="small muted" style="margin-top:6px">${esc(r.supplier) ? '供应商：' + esc(r.supplier) + ' · ' : ''}${fmtDate(r.created_at)}</div>
          </div>
        </div>
        <div class="ai-box" style="margin-top:16px">${esc(r.content)}</div>
      `
      detailBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    } catch (e) {
      detailBox.innerHTML = `<div class="empty-state">读取失败：${esc(e.message || e)}</div>`
    }
  }

  main.querySelector('#btnScore').onclick = () => App.go('score')

  loadList()
}

})();
