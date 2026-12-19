/* 应用外壳：导航、路由、全局状态、提示 */
const State = {
  cards: { background: '', datarange: '', metrics: '' },
  knowledge: [],
  page: 'home',
  params: {},
}

const NAV = [
  { group: '入口', items: [{ id: 'home', name: '首页' }] },
  {
    group: '干活',
    items: [
      { id: 'analysis', name: '数据分析' },
      { id: 'record', name: '数据记录' },
      { id: 'review', name: '内容审核' },
      { id: 'budget', name: '费用台账' },
    ],
  },
  {
    group: '沉淀',
    items: [
      { id: 'archive', name: '文件柜' },
      { id: 'knowledge', name: '知识库' },
      { id: 'cards', name: '我的档案' },
    ],
  },
]

function toast(msg, isError) {
  document.querySelectorAll('.toast').forEach((t) => t.remove())
  const el = document.createElement('div')
  el.className = 'toast' + (isError ? ' error' : '')
  el.textContent = msg
  document.body.appendChild(el)
  setTimeout(() => el.remove(), isError ? 4600 : 2600)
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function fmtNum(n, digits = 1) {
  const v = Number(n)
  if (!isFinite(v)) return '-'
  return v.toLocaleString('zh-CN', { maximumFractionDigits: digits })
}

function fmtMoney(n) {
  const v = Number(n)
  if (!isFinite(v)) return '-'
  return '¥' + v.toLocaleString('zh-CN', { maximumFractionDigits: 0 })
}

function fmtDate(iso) {
  if (!iso) return '-'
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function currentMonth() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/* 三张卡拼成 AI 上下文：所有工位共用，避免重复交代 */
function cardContext() {
  const c = State.cards
  const parts = []
  if (c.background.trim()) parts.push(`【背景卡】\n${c.background.trim()}`)
  if (c.datarange.trim()) parts.push(`【数据范围卡】\n${c.datarange.trim()}`)
  if (c.metrics.trim()) parts.push(`【分析口径卡】\n${c.metrics.trim()}`)
  const kb = Cloud.knowledgeContext(State.knowledge)
  if (kb) parts.push(kb)
  return parts.length ? parts.join('\n\n') : '（用户尚未填写三张卡，请按通用口径处理并在结论中提示）'
}

function go(page, params = {}) {
  State.page = page
  State.params = params
  renderNav()
  renderPage()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function renderNav() {
  const nav = document.getElementById('nav')
  nav.innerHTML = `
    <div class="brand">
      <div class="brand-mark">投</div>
      <div>
        <div class="brand-name">投放工作台</div>
        <div class="brand-sub">个人 AI 工作台</div>
      </div>
    </div>
    ${NAV.map(
      (g) => `
      <div class="nav-group-label">${g.group}</div>
      ${g.items
        .map(
          (it) => `
        <button class="nav-item ${State.page === it.id ? 'active' : ''}" data-page="${it.id}">
          <span class="nav-dot"></span>${it.name}
        </button>`
        )
        .join('')}`
    ).join('')}
    <div class="nav-foot">V1 · 本地运行</div>
  `
  nav.querySelectorAll('.nav-item').forEach((b) => {
    b.onclick = () => go(b.dataset.page)
  })
}

const PAGES = {}

function renderPage() {
  const main = document.getElementById('main')
  const fn = PAGES[State.page]
  if (!fn) {
    main.innerHTML = `<div class="empty-state">页面不存在</div>`
    return
  }
  main.innerHTML = ''
  fn(main, State.params)
}

async function boot() {
  renderNav()
  const main = document.getElementById('main')
  main.innerHTML = `<div class="empty-state">正在连接工作台数据…</div>`
  try {
    State.cards = await Cloud.loadCards()
  } catch (e) {
    toast('三张卡读取失败：' + (e.message || e), true)
    State.cards = { background: '', datarange: '', metrics: '' }
  }
  try {
    State.knowledge = await Cloud.listKnowledge()
  } catch (e) {
    toast('知识库读取失败：' + (e.message || e), true)
    State.knowledge = []
  }
  renderPage()
}

window.App = { State, NAV, PAGES, go, toast, esc, fmtNum, fmtMoney, fmtDate, currentMonth, cardContext, renderPage, boot }
