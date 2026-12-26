/* 应用外壳：导航、路由、全局状态、提示 */
const State = {
  cards: { background: '', datarange: '', metrics: '' },
  knowledge: [],
  page: 'home',
  params: {},
}

const NAV = [
  { group: '入口', items: [{ id: 'home', name: '首页' }, { id: 'overview', name: '内容营销总览' }] },
  {
    group: '干活',
    items: [
      { id: 'data', name: '数据中心' },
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

function buildHash(page, params = {}) {
  const q = new URLSearchParams()
  Object.keys(params).forEach((k) => {
    const v = params[k]
    if (v !== undefined && v !== null && v !== '') q.set(k, String(v))
  })
  const qs = q.toString()
  return '#/' + page + (qs ? '?' + qs : '')
}

/* 解析地址栏 hash：#/page?k=v */
function parseHash() {
  const raw = (location.hash || '').replace(/^#\/?/, '')
  const [page, qs = ''] = raw.split('?')
  if (!PAGES[page]) return null
  const params = {}
  new URLSearchParams(qs).forEach((v, k) => { params[k] = v })
  return { page, params }
}

/* 左侧导航是原生 <a href="#/page">，即使脚本点击监听被预览环境拦截，
   浏览器仍会改变 hash 并触发 hashchange，保证侧边栏预览里也能切换页面 */
function go(page, params = {}) {
  State.page = page
  State.params = params
  try {
    const h = buildHash(page, params)
    if (location.hash !== h) history.replaceState(null, '', h)
  } catch (e) { /* 预览沙箱中 replaceState 可能受限，不影响页面切换 */ }
  renderNav()
  renderPage()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

window.addEventListener('hashchange', () => {
  const r = parseHash()
  if (!r) return
  if (r.page === State.page && JSON.stringify(r.params) === JSON.stringify(State.params)) return
  State.page = r.page
  State.params = r.params
  renderNav()
  renderPage()
  window.scrollTo({ top: 0 })
});

function renderNav() {
  const nav = document.getElementById('nav')
  nav.innerHTML = `
    <div class="brand">
      <div class="brand-mark">投</div>
      <div>
        <div class="brand-name">投放数据中枢</div>
        <div class="brand-sub">个人 AI 工作台</div>
      </div>
    </div>
    ${NAV.map(
      (g) => `
      <div class="nav-group-label">${g.group}</div>
      ${g.items
        .map(
          (it) => `
        <a class="nav-item ${State.page === it.id ? 'active' : ''}" href="#/${it.id}" data-page="${it.id}">
          <span class="nav-dot"></span>${it.name}
        </a>`
        )
        .join('')}`
    ).join('')}
    <div class="nav-foot">V1 · 本地运行</div>
  `
  /* 脚本可用时直接走内存路由（沙箱 iframe 里原生 hash 跳转可能被拦）；
     若监听被环境拦截，<a href> 仍会触发 hashchange 兜底 */
  nav.querySelectorAll('.nav-item').forEach((a) => {
    a.addEventListener('click', (ev) => {
      ev.preventDefault()
      go(a.dataset.page)
    })
  })
}

const PAGES = {}

/* ---------- 三张卡变更后的实时同步 ----------
 * 1) 每次进入页面都先从云端重读三张卡，保证范围/口径是最新的再取数；
 * 2) 保存卡片后广播给同源的其他标签页/预览窗口，让它们立刻按新卡重新筛选。 */
let renderSeq = 0
let lastCardsSignal = 0

async function refreshCards() {
  State.cards = await Cloud.loadCards()
  return State.cards
}

let cardChannel = null
try {
  if (typeof BroadcastChannel !== 'undefined') cardChannel = new BroadcastChannel('workstation-cards')
} catch (e) { cardChannel = null }

function notifyCardsChanged() {
  try { localStorage.setItem('workstation:cards-updated', String(Date.now())) } catch (e) {}
  if (cardChannel) { try { cardChannel.postMessage('cards-updated') } catch (e) {} }
}

async function handleCardsChanged() {
  const now = Date.now()
  if (now - lastCardsSignal < 600) return
  lastCardsSignal = now
  try { await refreshCards() } catch (e) { /* 离线时沿用内存里的卡 */ }
  if (State.page !== 'cards') renderPage()
}

try {
  window.addEventListener('storage', (ev) => {
    if (ev.key === 'workstation:cards-updated') handleCardsChanged()
  })
  if (cardChannel) cardChannel.onmessage = () => handleCardsChanged()
} catch (e) { /* 沙箱预览不支持时忽略，靠进入页面时重读兜底 */ }

/* 单次请求超时保护：云端偶发卡住时也能在超时后回落，不拖死页面 */
function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('连接超时')), ms)),
  ])
}

async function renderPage() {
  const seq = ++renderSeq
  const main = document.getElementById('main')
  const fn = PAGES[State.page]
  if (!fn) {
    main.innerHTML = `<div class="empty-state">页面不存在</div>`
    return
  }
  // 异步刷新定时同步任务状态（后台完成后回填横幅，不阻塞页面）
  if (window.DataSource && typeof window.DataSource.refreshSchedule === 'function') {
    window.DataSource.refreshSchedule().catch(() => null)
  }
  // 先渲染页面骨架，不阻塞云端；三张卡后台重读后按需回填
  main.innerHTML = ''
  fn(main, State.params)
  // 在别处改了数据范围卡，这里切回来就按新范围取数（仅供 AI 上下文与「我的档案」页）
  try {
    const cards = await withTimeout(Cloud.loadCards(), 8000)
    if (seq !== renderSeq) return
    State.cards = cards
    if (State.page === 'cards') {
      main.innerHTML = ''
      fn(main, State.params)
    }
  } catch (e) { /* 读取失败沿用当前内存值 */ }
}

async function boot() {
  const initial = parseHash()
  if (initial) {
    State.page = initial.page
    State.params = initial.params
    try { history.replaceState(null, '', buildHash(initial.page, initial.params)) } catch (e) {}
  }
  renderNav()
  /* 先渲染页面骨架，云端数据后台补齐：
     侧边预览对首屏等待很敏感，云端冷启动慢时不能一直停在「正在连接」白屏 */
  renderPage()

  const needRefresh = () => ['cards', 'knowledge', 'review'].includes(State.page)
  let changed = false

  await Promise.all([
    withTimeout(Cloud.loadCards(), 8000)
      .then((cards) => { State.cards = cards; changed = true })
      .catch((e) => {
        toast('三张卡读取失败：' + (e.message || e), true)
        State.cards = { background: '', datarange: '', metrics: '' }
      }),
    withTimeout(Cloud.listKnowledge(), 8000)
      .then((rows) => { State.knowledge = rows; changed = true })
      .catch((e) => {
        toast('知识库读取失败：' + (e.message || e), true)
        State.knowledge = []
      }),
  ])

  if (changed && needRefresh()) renderPage()
}

window.App = { State, NAV, PAGES, go, buildHash, toast, esc, fmtNum, fmtMoney, fmtDate, currentMonth, cardContext, renderPage, refreshCards, notifyCardsChanged, boot }
