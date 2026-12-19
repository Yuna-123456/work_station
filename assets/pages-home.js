(function () {
/* 批次2：首页（时钟 / Banner / 插图位 / 灵感快输 / 8 张工位卡） */
const { toast, esc } = App

const HOME_CARDS = [
  { id: 'analysis', icon: '◈', tone: 'green', name: '数据分析', desc: '竞品分析 · 投放分析' },
  { id: 'record', icon: '▤', tone: 'purple', name: '数据记录', desc: '每日发布 · 数据汇总' },
  { id: 'record', icon: '◔', tone: 'orange', name: '漏更提醒', desc: '谁该发却没发', params: { focus: 'miss' } },
  { id: 'review', icon: '✓', tone: 'green', name: '内容审核', desc: '脚本 · 文案 · 视频' },
  { id: 'budget', icon: '¥', tone: 'orange', name: '费用台账', desc: '申请 · 花费 · 剩余' },
  { id: 'score', icon: '★', tone: 'purple', name: '供应商评分', desc: '从存档自动汇总' },
  { id: 'cards', icon: '❐', tone: 'cream', name: '我的档案', desc: '三张卡' },
  { id: 'archive', icon: '✎', tone: 'cream', name: '灵感收集', desc: '随手记，都在文件柜', params: { type: 'idea' } },
]

function greeting() {
  const h = new Date().getHours()
  if (h < 6) return '凌晨好'
  if (h < 12) return '上午好'
  if (h < 14) return '中午好'
  if (h < 18) return '下午好'
  return '晚上好'
}

App.PAGES.home = function (main) {
  main.innerHTML = `
    <div class="topbar">
      <div class="greet">${greeting()}</div>
      <div class="small muted">让重复的事自动发生</div>
    </div>

    <div class="banner banner-image">
      <div class="banner-content">
        <span class="banner-tag">个人 AI 工作台</span>
        <h2 class="banner-title">西格列他钠 · 投放数据中枢</h2>
        <p class="banner-sub">背景说一次就生效，结果做完就留存。三张卡与知识库在后台待命。</p>
      </div>
      <div class="banner-clock">
        <div class="clock" id="clock">--:--</div>
        <div class="clock-date" id="clockDate"></div>
      </div>
    </div>

    <div class="quick section-gap">
      <span class="quick-bolt">⚡</span>
      <input type="text" id="ideaInput" placeholder="想到什么随手记一笔，回车存入文件柜" maxlength="500">
      <button class="btn btn-primary btn-sm" id="ideaBtn">记下来</button>
    </div>

    <div class="grid grid-4 section-gap" id="cardGrid"></div>

    <div class="grid split-4-6 section-gap">
      <div class="card dark" id="ctxBox"></div>
      <div class="card deep" id="recentBox"></div>
    </div>
  `

  /* 时钟 */
  const clock = main.querySelector('#clock')
  const clockDate = main.querySelector('#clockDate')
  const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  function tick() {
    const d = new Date()
    clock.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
    clockDate.textContent = `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${WEEK[d.getDay()]}`
  }
  tick()
  clearInterval(window.__clockTimer)
  window.__clockTimer = setInterval(tick, 10000)

  /* 8 张卡片 */
  const grid = main.querySelector('#cardGrid')
  grid.innerHTML = HOME_CARDS.map(
    (c, i) => `
    <button class="card" data-i="${i}" style="text-align:left;cursor:pointer;font-family:inherit;color:inherit">
      <div class="icon-block ${c.tone}">${c.icon}</div>
      <div style="font-size:16px;font-weight:700;margin-bottom:4px">${c.name}</div>
      <div class="card-foot" style="margin-top:0">${c.desc}</div>
    </button>`
  ).join('')
  grid.querySelectorAll('button').forEach((b) => {
    const c = HOME_CARDS[Number(b.dataset.i)]
    b.onclick = () => App.go(c.id, c.params || {})
  })

  /* 灵感快输 → 文件柜 */
  const input = main.querySelector('#ideaInput')
  const btn = main.querySelector('#ideaBtn')
  async function saveIdea() {
    const text = input.value.trim()
    if (!text) return
    btn.disabled = true
    try {
      await Cloud.saveArchive({ type: 'idea', topic: text.slice(0, 24), content: text })
      input.value = ''
      toast('已存入文件柜 · 灵感')
      loadRecent()
    } catch (e) {
      toast('保存失败，内容已保留：' + (e.message || e), true)
    } finally {
      btn.disabled = false
    }
  }
  btn.onclick = saveIdea
  input.onkeydown = (ev) => {
    if (ev.key === 'Enter' && !ev.isComposing) saveIdea()
  }

  /* 上下文状态 */
  const ctxBox = main.querySelector('#ctxBox')
  function renderCtx() {
    const c = App.State.cards
    const filled = Cloud.CARD_DEFS.filter((d) => (c[d.key] || '').trim()).length
    ctxBox.innerHTML = `
      <div class="card-label">三张卡就绪状态</div>
      <div class="row-between">
        <div class="metric sm ${filled === 3 ? 'green' : ''}">${filled}<span class="metric-unit">/ 3 已填</span></div>
        <button class="btn btn-ghost btn-sm" id="toCards">${filled === 3 ? '查看' : '去填写'}</button>
      </div>
      <div class="stack" style="margin-top:16px">
        ${Cloud.CARD_DEFS.map((d) => {
          const has = (c[d.key] || '').trim()
          return `<div class="row-between"><span class="small muted">${d.title}</span>
            <span class="tag ${has ? 'green' : ''}">${has ? '已填' : '未填'}</span></div>`
        }).join('')}
      </div>
      <div class="card-foot">填好后，所有工位自动带上，不用重复交代</div>
    `
    ctxBox.querySelector('#toCards').onclick = () => App.go('cards')
  }
  renderCtx()

  /* 最近存档 */
  const recentBox = main.querySelector('#recentBox')
  async function loadRecent() {
    recentBox.innerHTML = `<div class="card-label">最近存档</div><div class="empty-state">读取中…</div>`
    try {
      const rows = await Cloud.listArchives('all')
      const recent = rows.slice(0, 5)
      if (!recent.length) {
        recentBox.innerHTML = `<div class="card-label">最近存档</div>
          <div class="empty-state">还没有存档。做一件事，结果会自动存进来。</div>`
        return
      }
      recentBox.innerHTML = `
        <div class="row-between">
          <div class="card-label" style="margin:0">最近存档</div>
          <button class="btn btn-ghost btn-sm" id="toArchive">全部</button>
        </div>
        <div class="stack" style="margin-top:14px">
          ${recent
            .map(
              (r) => `
            <div class="row-between" style="padding:8px 0;border-bottom:1px solid var(--line)">
              <div style="min-width:0">
                <div class="small" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.archive_name)}</div>
                <div class="small muted">${App.TYPE_LABEL[r.archive_type] || r.archive_type}</div>
              </div>
              <span class="small muted">${App.fmtDate(r.created_at).slice(5, 16)}</span>
            </div>`
            )
            .join('')}
        </div>
      `
      recentBox.querySelector('#toArchive').onclick = () => App.go('archive')
    } catch (e) {
      recentBox.innerHTML = `<div class="card-label">最近存档</div>
        <div class="empty-state">读取失败：${esc(e.message || e)}</div>`
    }
  }
  loadRecent()
}

})();
