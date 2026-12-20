/* 轻量 SVG 图表（无外部依赖）：组合趋势图 + 环形占比图
 * 只负责把传入的序列画成 HTML 字符串，不做取数；颜色沿用工作台深色主题。 */
(function () {
  const PALETTE = ['#39FF88', '#A78BFA', '#FFB562', '#38BDF8', '#F472B6', '#FACC15', '#2DD4BF', '#FB7185', '#A3E635', '#94A3B8']

  function esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  function num(n, digits = 0) {
    const v = Number(n)
    if (!isFinite(v)) return '0'
    return v.toLocaleString('zh-CN', { maximumFractionDigits: digits })
  }

  function moneyText(v) {
    const n = Number(v) || 0
    if (n >= 1000000) return '¥' + num(n / 10000, 1) + ' 万'
    return '¥' + num(n, 0)
  }

  function valText(v, fmt) {
    const n = Number(v) || 0
    if (fmt === 'money') return moneyText(n)
    if (fmt === 'wan') return num(n, n >= 100 ? 1 : 2) + ' 万'
    if (fmt === 'count') return n >= 10000 ? num(n / 10000, 1) + ' 万次' : num(n, 0) + ' 次'
    return num(n, 0) + ' 条'
  }

  function axisText(v, fmt) {
    const n = Number(v) || 0
    if (n === 0) return '0'
    // 条数 / 次数不显示小数（轴刻度由整型步长生成，这里再做一层兜底）
    if (fmt === 'int' || fmt === 'count') return n >= 10000 ? num(n / 10000, 1) + '万' : num(n, 0)
    if (fmt === 'money') return n >= 10000 ? num(n / 10000, 1) + '万' : num(n, n < 100 && !Number.isInteger(n) ? 1 : 0)
    if (fmt === 'wan') return num(n, n >= 100 ? 0 : 1)
    return num(n, n < 100 && !Number.isInteger(n) ? 1 : 0)
  }

  function niceMax(v) {
    if (!isFinite(v) || v <= 0) return 1
    const exp = Math.floor(Math.log10(v))
    const base = Math.pow(10, exp)
    const f = v / base
    const step = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10
    return step * base
  }

  /* 条数/次数类指标的轴上限：向上取到 4 的整数倍，保证 4 等分后的刻度全是整数 */
  function niceIntMax(v) {
    const raw = Number(v) || 0
    if (raw <= 0) return 4
    return Math.max(1, Math.ceil(raw / 4)) * 4
  }

  /* 组合图：柱（主指标）+ 折线（对照指标），支持左右双轴；
     同单位时不画右轴。series: [{name, values, type:'bar'|'line', color, axis:'left'|'right', fmt, unit}] */
  function combo(cfg) {
    const labels = cfg.labels || []
    const tips = cfg.tips || labels
    const series = (cfg.series || []).filter((s) => Array.isArray(s.values) && s.values.length)
    if (!labels.length || !series.length) return `<div class="empty-state">当前筛选下暂无趋势数据</div>`

    const W = 760
    const H = cfg.height || 280
    const n = labels.length
    const hasRight = series.some((s) => s.axis === 'right')
    const padL = 54
    const padR = hasRight ? 56 : 18
    const padT = 16
    const padB = 34
    const plotW = W - padL - padR
    const plotH = H - padT - padB
    const band = plotW / n

    const leftS = series.filter((s) => s.axis !== 'right')
    const rightS = series.filter((s) => s.axis === 'right')
    const maxOf = (list) => Math.max(0, ...list.flatMap((s) => s.values.map((v) => Number(v) || 0)))
    const isCountFmt = (fmt) => fmt === 'int' || fmt === 'count'
    const leftFmt = (leftS[0] || series[0]).fmt || 'int'
    const rightFmt = hasRight ? (rightS[0].fmt || 'int') : leftFmt
    const leftMax = isCountFmt(leftFmt) ? niceIntMax(maxOf(leftS)) : niceMax(maxOf(leftS))
    const rightMax = hasRight
      ? (isCountFmt(rightFmt) ? niceIntMax(maxOf(rightS)) : niceMax(maxOf(rightS)))
      : leftMax

    let grid = ''
    for (let i = 0; i <= 4; i++) {
      const y = padT + plotH * (1 - i / 4)
      grid += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" class="ch-grid"/>`
      grid += `<text x="${padL - 9}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="ch-axis">${esc(axisText((leftMax * i) / 4, leftFmt))}</text>`
      if (hasRight) {
        grid += `<text x="${W - padR + 9}" y="${(y + 4).toFixed(1)}" text-anchor="start" class="ch-axis">${esc(axisText((rightMax * i) / 4, rightFmt))}</text>`
      }
    }

    let bars = ''
    let lines = ''
    let dots = ''
    const barSeries = series.filter((s) => (s.type || 'bar') === 'bar')
    const barW = Math.min(30, Math.max(3, (band * 0.52) / Math.max(1, barSeries.length)))
    barSeries.forEach((s, bi) => {
      const max = s.axis === 'right' ? rightMax : leftMax
      s.values.forEach((raw, i) => {
        const v = Math.max(0, Number(raw) || 0)
        const h = max > 0 ? (v / max) * plotH : 0
        if (h <= 0) return
        const group = barSeries.length
        const cx = padL + band * (i + 0.5)
        const x = cx + (bi - (group - 1) / 2) * barW - barW / 2
        const y = padT + plotH - h
        bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(barW - (group > 1 ? 1 : 0)).toFixed(1)}" height="${Math.max(1, h).toFixed(1)}" rx="3" fill="${s.color}" opacity="0.9"><title>${esc(tips[i] || labels[i])}｜${esc(s.name)}：${esc(valText(v, s.fmt))}</title></rect>`
      })
    })

    series.filter((s) => s.type === 'line').forEach((s) => {
      const max = s.axis === 'right' ? rightMax : leftMax
      const pts = s.values.map((raw, i) => {
        const v = Math.max(0, Number(raw) || 0)
        return [padL + band * (i + 0.5), padT + plotH - (max > 0 ? (v / max) * plotH : 0)]
      })
      if (pts.length > 1) {
        lines += `<polyline points="${pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')}" fill="none" stroke="${s.color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`
      }
      s.values.forEach((raw, i) => {
        const v = Math.max(0, Number(raw) || 0)
        const p = pts[i]
        const showDot = n <= 36 || v > 0
        if (!showDot) return
        dots += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.2" fill="#16382B" stroke="${s.color}" stroke-width="2"><title>${esc(tips[i] || labels[i])}｜${esc(s.name)}：${esc(valText(v, s.fmt))}</title></circle>`
      })
    })

    let xLabels = ''
    const step = Math.max(1, Math.ceil(n / 10))
    labels.forEach((lb, i) => {
      const nearLast = n - 1 - i < step * 0.6
      if (!(i === 0 || i === n - 1 || (i % step === 0 && !nearLast))) return
      const x = padL + band * (i + 0.5)
      xLabels += `<text x="${x.toFixed(1)}" y="${H - 10}" text-anchor="middle" class="ch-axis">${esc(lb)}</text>`
    })

    const legend = `<div class="chart-legend">${series
      .map((s) => `<span class="chart-legend-item"><i style="background:${s.color}"></i>${esc(s.name)}${s.unit ? `<em>${esc(s.unit)}</em>` : ''}</span>`)
      .join('')}</div>`

    return `${legend}<div class="chart-wrap"><svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="${esc(cfg.title || '趋势图')}">${grid}${bars}${lines}${dots}${xLabels}</svg></div>`
  }

  /* 环形图：items [{label, value, display, color?}]；centerValue/centerLabel 圆心文案
     value 为 0 的项保留在右侧图例里（例如该平台本月只有待回收记录、费用暂为 0），只是不画弧段 */
  function donut(cfg) {
    const rawItems = (cfg.items || []).filter((x) => Number(x.value) >= 0)
    const total = rawItems.reduce((a, x) => a + (Number(x.value) || 0), 0)
    if (!total) return `<div class="empty-state">当前筛选下暂无数据</div>`

    const items = rawItems.map((x, i) => ({ ...x, color: x.color || PALETTE[i % PALETTE.length] }))
    const size = 188
    const cx = size / 2
    const cy = size / 2
    const r = 64
    const sw = 24
    const C = 2 * Math.PI * r
    let off = 0
    let segs = ''
    items.forEach((it) => {
      const val = Number(it.value) || 0
      if (val <= 0) return
      const frac = val / total
      const len = frac * C
      const gap = items.filter((x) => Number(x.value) > 0).length > 1 ? Math.min(3, len * 0.2) : 0
      const dash = Math.max(0.5, len - gap)
      segs += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${it.color}" stroke-width="${sw}" stroke-dasharray="${dash.toFixed(2)} ${(C - dash).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 ${cx} ${cy})"><title>${esc(it.label)}：${esc(it.display || valText(val, cfg.fmt || 'int'))}（${(frac * 100).toFixed(1)}%）</title></circle>`
      off += len
    })

    const svg = `<svg viewBox="0 0 ${size} ${size}" class="donut-svg" role="img" aria-label="${esc(cfg.title || '占比图')}">
      ${segs}
      <text x="${cx}" y="${cy - 1}" text-anchor="middle" class="donut-total">${esc(cfg.centerValue || '')}</text>
      <text x="${cx}" y="${cy + 18}" text-anchor="middle" class="donut-sub">${esc(cfg.centerLabel || '')}</text>
    </svg>`

    const legend = `<div class="donut-legend">${items
      .map((it) => {
        const val = Number(it.value) || 0
        const pct = ((val / total) * 100).toFixed(1)
        return `<div class="donut-legend-row">
          <span class="donut-dot" style="background:${it.color}"></span>
          <span class="donut-name" title="${esc(it.label)}">${esc(it.label)}</span>
          <span class="donut-val">${esc(it.display || valText(val, cfg.fmt || 'int'))}</span>
          <span class="donut-pct">${pct}%</span>
        </div>`
      })
      .join('')}</div>`

    return `<div class="donut-layout"><div class="donut-fig">${svg}</div>${legend}</div>`
  }

  window.Charts = { combo, donut, palette: PALETTE, moneyText, valText }
})();
