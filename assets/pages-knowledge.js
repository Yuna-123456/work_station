/* 知识库板块：配置层延伸，随三张卡一起注入 AI 上下文 */
(function () {
  const { toast, esc, fmtDate } = App

  App.PAGES.knowledge = function (main) {
    main.innerHTML = `
      <div class="page-head">
        <div>
          <h1 class="page-title">知识库</h1>
          <p class="page-desc">这里的内容会随三张卡自动带入 AI，不用每次重新贴背景资料。</p>
        </div>
        <span class="tag green" id="kbCount">载入中</span>
      </div>

      <div class="grid grid-2">
        <div class="card">
          <div class="icon-block green">◈</div>
          <div class="card-label">从 Obsidian 导入</div>
          <p class="small muted">授权本地笔记文件夹，批量读取 .md 文件存入云端。一次授权，之后可重复导入。</p>
          <button class="btn btn-primary" id="btnObsidian" style="margin-top:10px">选择文件夹导入</button>
          <p class="field-hint" id="obsidianHint">需要 Chrome / Edge 浏览器</p>
        </div>
        <div class="card">
          <div class="icon-block purple">✎</div>
          <div class="card-label">手动添加 / ima 结果</div>
          <p class="small muted">在 WorkBuddy 对话里检索 ima 后，把结果粘贴到这里；也可以直接写一条知识。</p>
          <button class="btn btn-ghost" id="btnManual" style="margin-top:10px">新建一条知识</button>
        </div>
      </div>

      <div class="card section-gap" id="editor" style="display:none">
        <div class="row-between">
          <div class="card-label" style="margin:0" id="editorTitle">新建知识</div>
          <button class="btn btn-ghost btn-sm" id="btnCancel">取消</button>
        </div>
        <div class="field" style="margin-top:16px">
          <label class="field-label">标题</label>
          <input type="text" id="kTitle" maxlength="80" placeholder="例如：西格列他钠产品要点">
        </div>
        <div class="field">
          <label class="field-label">内容</label>
          <textarea id="kContent" style="min-height:200px" placeholder="粘贴知识内容；支持从 ima 检索结果直接复制"></textarea>
        </div>
        <div class="field">
          <label class="field-label">标签（可选）</label>
          <input type="text" id="kTags" maxlength="100" placeholder="例如：产品,合规,竞品">
        </div>
        <div class="row-between">
          <span class="small muted">来源：<span id="kSourceLabel">手动添加</span></span>
          <button class="btn btn-primary" id="btnSave">保存到知识库</button>
        </div>
      </div>

      <div class="card section-gap">
        <div class="row-between">
          <div class="card-label" style="margin:0">知识列表</div>
          <input type="text" id="kSearch" style="max-width:260px" placeholder="搜索标题或内容">
        </div>
        <div id="kList" style="margin-top:16px"></div>
      </div>
    `

    const editor = main.querySelector('#editor')
    const editorTitle = main.querySelector('#editorTitle')
    const kTitle = main.querySelector('#kTitle')
    const kContent = main.querySelector('#kContent')
    const kTags = main.querySelector('#kTags')
    const kSourceLabel = main.querySelector('#kSourceLabel')
    const btnSave = main.querySelector('#btnSave')
    const kList = main.querySelector('#kList')
    const kSearch = main.querySelector('#kSearch')
    const kbCount = main.querySelector('#kbCount')

    let editingId = null
    let currentSource = 'manual'
    let currentFolder = ''

    function resetEditor() {
      editingId = null
      currentSource = 'manual'
      currentFolder = ''
      kTitle.value = ''
      kContent.value = ''
      kTags.value = ''
      kSourceLabel.textContent = '手动添加'
      editorTitle.textContent = '新建知识'
      editor.style.display = 'none'
    }

    main.querySelector('#btnManual').onclick = () => {
      resetEditor()
      editor.style.display = 'block'
      kTitle.focus()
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
        const tags = kTags.value.trim()
        if (editingId) {
          await Cloud.updateKnowledge(editingId, { title, content, tags })
          toast('已更新')
        } else {
          await Cloud.saveKnowledge({ title, content, source: currentSource, folder: currentFolder, tags })
          toast('已存入知识库')
        }
        App.State.knowledge = await Cloud.listKnowledge()
        resetEditor()
        renderList()
      } catch (e) {
        toast('保存失败：' + (e.message || e), true)
      } finally {
        btnSave.disabled = false
      }
    }

    /* Obsidian 文件夹导入 */
    main.querySelector('#btnObsidian').onclick = async () => {
      if (!window.showDirectoryPicker) {
        toast('当前浏览器不支持文件夹选择，请用 Chrome / Edge，或改用手动添加', true)
        main.querySelector('#obsidianHint').textContent = '当前浏览器不支持，请改用手动添加'
        return
      }
      let handle
      try {
        handle = await window.showDirectoryPicker()
      } catch (e) {
        if (e.name !== 'AbortError') toast('无法打开文件夹：' + (e.message || e), true)
        return
      }

      const btn = main.querySelector('#btnObsidian')
      btn.disabled = true
      btn.textContent = '读取中…'
      const files = []

      async function walk(dirHandle, prefix) {
        for await (const entry of dirHandle.values()) {
          if (entry.kind === 'directory') {
            await walk(entry, prefix + entry.name + '/')
          } else if (entry.kind === 'file' && entry.name.toLowerCase().endsWith('.md')) {
            try {
              const file = await entry.getFile()
              if (file.size > 500 * 1024) continue
              const text = await file.text()
              if (!text.trim()) continue
              files.push({
                title: entry.name.replace(/\.md$/i, ''),
                content: text,
                folder: prefix,
              })
            } catch (e) {
              // 单个文件失败不影响整体
            }
          }
        }
      }

      try {
        await walk(handle, '')
        if (!files.length) {
          toast('这个文件夹里没有可读的 .md 文件', true)
          return
        }
        let ok = 0
        for (const f of files) {
          try {
            await Cloud.saveKnowledge({
              title: f.title,
              content: f.content,
              source: 'obsidian',
              folder: f.folder,
            })
            ok++
          } catch (e) {
            // 单条失败继续
          }
        }
        App.State.knowledge = await Cloud.listKnowledge()
        renderList()
        toast(`从 Obsidian 导入 ${ok} 条，跳过 ${files.length - ok} 条`)
      } catch (e) {
        toast('导入失败：' + (e.message || e), true)
      } finally {
        btn.disabled = false
        btn.textContent = '选择文件夹导入'
      }
    }

    function renderList() {
      const rows = App.State.knowledge
      kbCount.textContent = rows.length + ' 条知识'
      const q = kSearch.value.trim().toLowerCase()
      const filtered = q
        ? rows.filter((r) => r.title.toLowerCase().includes(q) || r.content.toLowerCase().includes(q))
        : rows

      if (!filtered.length) {
        kList.innerHTML = `<div class="empty-state">${q ? '没有匹配的知识' : '还没有知识。导入 Obsidian 笔记，或手动添加一条。'}</div>`
        return
      }

      kList.innerHTML = filtered
        .map((r) => {
          const src = r.source === 'obsidian' ? 'Obsidian' : r.source === 'ima' ? 'ima' : '手动'
          return `
            <div class="card deep" style="margin-bottom:12px;padding:16px 18px">
              <div class="row-between">
                <div style="min-width:0;flex:1">
                  <div style="font-size:15px;font-weight:700">${esc(r.title)}</div>
                  <div class="small muted" style="margin-top:4px">
                    <span class="tag ${r.source === 'obsidian' ? 'green' : r.source === 'ima' ? 'purple' : ''}">${src}</span>
                    ${r.folder ? ` · ${esc(r.folder)}` : ''}
                    ${r.tags ? ` · ${esc(r.tags)}` : ''}
                    · ${fmtDate(r.updated_at)}
                  </div>
                </div>
                <div class="inline">
                  <button class="btn btn-ghost btn-sm" data-edit="${r.id}">编辑</button>
                  <button class="btn btn-ghost btn-sm" data-del="${r.id}">删除</button>
                </div>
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
          currentSource = r.source
          currentFolder = r.folder
          kTitle.value = r.title
          kContent.value = r.content
          kTags.value = r.tags || ''
          kSourceLabel.textContent = r.source === 'obsidian' ? 'Obsidian' : r.source === 'ima' ? 'ima' : '手动添加'
          editorTitle.textContent = '编辑知识'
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
