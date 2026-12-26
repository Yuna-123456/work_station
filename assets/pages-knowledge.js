/* 知识库板块：LLM Wiki 页面列表（按目录分类导航）+ 搜索；wiki 页只读（文件维护），其他来源可编辑 */
(function () {
  const { toast, esc, fmtDate } = App
  const FOLDER_ORDER = ['产品事实', '方法', '案例', '竞品', '规律']

  App.PAGES.knowledge = function (main) {
    main.innerHTML = `
      <div class="page-head">
        <h1 class="page-title">知识库</h1>
        <span class="tag green" id="kbCount">载入中</span>
      </div>

      <div class="card">
        <div class="row-between">
          <div class="card-label" style="margin:0">知识列表</div>
          <input type="text" id="kSearch" style="max-width:260px" placeholder="搜索">
        </div>
        <div class="seg" id="kFolders" style="margin-top:14px;display:none"></div>
        <div id="kList" style="margin-top:16px"></div>
      </div>

      <div class="card section-gap" id="editor" style="display:none">
        <div class="row-between">
          <div class="card-label" style="margin:0">编辑知识</div>
          <button class="btn btn-ghost btn-sm" id="btnCancel">取消</button>
        </div>
        <div class="field" style="margin-top:16px">
          <label class="field-label">标题</label>
          <input type="text" id="kTitle" maxlength="80">
        </div>
        <div class="field">
          <label class="field-label">内容</label>
          <textarea id="kContent" style="min-height:200px"></textarea>
        </div>
        <div class="field">
          <label class="field-label">标签</label>
          <input type="text" id="kTags" maxlength="100" placeholder="产品, 合规, 竞品">
        </div>
        <div class="row-between">
          <span></span>
          <button class="btn btn-primary" id="btnSave">保存</button>
        </div>
      </div>
    `

    const editor = main.querySelector('#editor')
    const kTitle = main.querySelector('#kTitle')
    const kContent = main.querySelector('#kContent')
    const kTags = main.querySelector('#kTags')
    const btnSave = main.querySelector('#btnSave')
    const kList = main.querySelector('#kList')
    const kSearch = main.querySelector('#kSearch')
    const kFolders = main.querySelector('#kFolders')
    const kbCount = main.querySelector('#kbCount')

    let editingId = null
    let activeFolder = '全部'

    const SRC = {
      wiki: { name: '知识页', tag: 'green' },
      manual: { name: '手动', tag: '' },
      ima: { name: 'ima', tag: 'purple' },
      lexiang: { name: '乐享', tag: 'orange' },
      library: { name: '资料库', tag: 'green' },
      obsidian: { name: '本地', tag: 'green' },
    }
    function srcInfo(v) { return SRC[v] || SRC.manual }

    function resetEditor() {
      editingId = null
      kTitle.value = ''
      kContent.value = ''
      kTags.value = ''
      editor.style.display = 'none'
    }

    main.querySelector('#btnCancel').onclick = resetEditor

    btnSave.onclick = async () => {
      const title = kTitle.value.trim()
      const content = kContent.value.trim()
      if (!title || !content) {
        toast('标题和内容都要填', true)
        return
      }
      btnSave.disabled = true
      try {
        await Cloud.updateKnowledge(editingId, { title, content, tags: kTags.value.trim() })
        App.State.knowledge = await Cloud.listKnowledge()
        resetEditor()
        renderList()
        toast('已保存')
      } catch (e) {
        toast('保存失败：' + (e.message || e), true)
      } finally {
        btnSave.disabled = false
      }
    }

    function folderOf(r) { return r.folder || '未分类' }

    function folderList(rows) {
      const set = new Set(rows.map(folderOf))
      const ordered = FOLDER_ORDER.filter((f) => set.has(f))
      set.forEach((f) => { if (!FOLDER_ORDER.includes(f)) ordered.push(f) })
      return ordered
    }

    function renderFolders(rows) {
      const folders = folderList(rows)
      if (folders.length <= 1) {
        kFolders.style.display = 'none'
        kFolders.innerHTML = ''
        activeFolder = '全部'
        return
      }
      if (activeFolder !== '全部' && !folders.includes(activeFolder)) activeFolder = '全部'
      kFolders.style.display = ''
      kFolders.innerHTML = ['全部', ...folders].map((f) =>
        `<button type="button" class="seg-btn ${activeFolder === f ? 'active' : ''}" data-folder="${esc(f)}">${esc(f)}</button>`
      ).join('')
      kFolders.querySelectorAll('[data-folder]').forEach((b) => {
        b.onclick = () => { activeFolder = b.dataset.folder; renderList() }
      })
    }

    function renderList() {
      const rows = App.State.knowledge || []
      kbCount.textContent = rows.length + ' 页'
      renderFolders(rows)
      const q = kSearch.value.trim().toLowerCase()
      const filtered = rows.filter((r) => {
        if (activeFolder !== '全部' && folderOf(r) !== activeFolder) return false
        if (!q) return true
        return [r.title, r.content, r.tags].some((v) => (v || '').toLowerCase().includes(q))
      })

      if (!filtered.length) {
        kList.innerHTML = `<div class="empty-state">${q ? '没有匹配的知识' : activeFolder !== '全部' ? '这个分类还没有内容' : '暂无知识 · 在对话里让 WorkBuddy 同步 / 入库即可'}</div>`
        return
      }

      kList.innerHTML = filtered
        .map((r) => {
          const si = srcInfo(r.source)
          const isWiki = r.source === 'wiki'
          const actions = isWiki
            ? `<span class="small muted" style="white-space:nowrap">文件维护</span>`
            : `<div class="inline">
                  <button class="btn btn-ghost btn-sm" data-edit="${r.id}">编辑</button>
                  <button class="btn btn-ghost btn-sm" data-del="${r.id}">删除</button>
                </div>`
          return `
            <div class="card deep" style="margin-bottom:12px;padding:16px 18px">
              <div class="row-between">
                <div style="min-width:0;flex:1">
                  <div style="font-size:15px;font-weight:700">${esc(r.title)}</div>
                  <div class="small muted" style="margin-top:4px">
                    <span class="tag ${si.tag}">${si.name}</span>
                    ${r.folder ? ` · ${esc(r.folder)}` : ''}
                    ${r.tags ? ` · ${esc(r.tags)}` : ''}
                    · ${fmtDate(r.updated_at)}
                  </div>
                </div>
                ${actions}
              </div>
              <div class="small muted" style="margin-top:10px;white-space:pre-wrap;max-height:84px;overflow:hidden">${esc(r.content.slice(0, 260))}${r.content.length > 260 ? '…' : ''}</div>
            </div>`
        })
        .join('')

      kList.querySelectorAll('[data-edit]').forEach((b) => {
        b.onclick = () => {
          const r = rows.find((x) => x.id === Number(b.dataset.edit))
          if (!r) return
          editingId = r.id
          kTitle.value = r.title
          kContent.value = r.content
          kTags.value = r.tags || ''
          editor.style.display = 'block'
          editor.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
        }
      })

      kList.querySelectorAll('[data-del]').forEach((b) => {
        b.onclick = async () => {
          const r = rows.find((x) => x.id === Number(b.dataset.del))
          if (!r) return
          if (!confirm(`确认删除「${r.title}」？此操作不可撤销。`)) return
          try {
            await Cloud.deleteKnowledge(r.id)
            App.State.knowledge = await Cloud.listKnowledge()
            renderList()
            toast('已删除')
          } catch (e) {
            toast('删除失败：' + (e.message || e), true)
          }
        }
      })
    }

    kSearch.oninput = renderList
    renderList()
  }
})();
