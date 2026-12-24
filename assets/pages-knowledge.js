/* 知识库板块：配置层延伸，随三张卡一起注入 AI 上下文 */
(function () {
  const { toast, esc, fmtDate } = App

  App.PAGES.knowledge = function (main) {
    main.innerHTML = `
      <div class="page-head">
        <div>
          <h1 class="page-title">知识库</h1>
          <p class="page-desc">这里的内容会随三张卡自动带入 AI。来源：乐享知识库、ima 检索结果、本机 Obsidian 笔记、手动添加；审核页会自动带入命中的产品资料。</p>
        </div>
        <span class="tag green" id="kbCount">载入中</span>
      </div>

      <div class="grid grid-3">
        <div class="card">
          <div class="icon-block purple">▤</div>
          <div class="card-label">从乐享知识库导入</div>
          <p class="small muted">先在 WorkBuddy 连接器里连接「乐享知识库」；连上后我可检索乐享里的文档（产品资料、合规口径），直接存入本知识库，来源标为乐享。</p>
          <button class="btn btn-primary" id="btnLexiang" style="margin-top:10px">复制同步指令</button>
          <p class="field-hint" id="lexiangHint">需先连接「乐享知识库」连接器；当前页面不能直接调用，由对话同步</p>
        </div>
        <div class="card">
          <div class="icon-block green">◈</div>
          <div class="card-label">从本地文件夹导入（Obsidian 笔记）</div>
          <p class="small muted">从你电脑上选文件夹，批量读取里面的 .md 笔记存入云端；这是本机文件夹，不是云端知识库。</p>
          <button class="btn btn-primary" id="btnObsidian" style="margin-top:10px">选择本地文件夹</button>
          <p class="field-hint" id="obsidianHint">只读本机 .md 文件，需要 Chrome / Edge</p>
        </div>
        <div class="card">
          <div class="icon-block orange">✎</div>
          <div class="card-label">手动添加 / ima、乐享结果</div>
          <p class="small muted">在对话里检索 ima 或乐享后，把结果粘贴到这里；也可以直接写一条知识，来源自选。</p>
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
        <div class="field">
          <label class="field-label">来源</label>
          <div class="seg" id="kSourceSeg">
            <button type="button" class="seg-btn" data-src="manual">手动添加</button>
            <button type="button" class="seg-btn" data-src="ima">ima</button>
            <button type="button" class="seg-btn" data-src="lexiang">乐享</button>
            <button type="button" class="seg-btn" data-src="obsidian">本地文件夹</button>
          </div>
        </div>
        <div class="row-between">
          <span class="small muted">保存后审核页会自动带入命中的产品资料</span>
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
    const kSourceSeg = main.querySelector('#kSourceSeg')
    const btnSave = main.querySelector('#btnSave')
    const kList = main.querySelector('#kList')
    const kSearch = main.querySelector('#kSearch')
    const kbCount = main.querySelector('#kbCount')

    let editingId = null
    let currentSource = 'manual'
    let currentFolder = ''

    const SRC = {
      manual: { name: '手动', tag: '' },
      ima: { name: 'ima', tag: 'purple' },
      lexiang: { name: '乐享', tag: 'orange' },
      obsidian: { name: '本地文件夹', tag: 'green' },
    }
    function srcInfo(v) { return SRC[v] || SRC.manual }

    function setSource(v) {
      currentSource = SRC[v] ? v : 'manual'
      kSourceSeg.querySelectorAll('.seg-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.src === currentSource)
      })
    }
    kSourceSeg.querySelectorAll('.seg-btn').forEach((b) => {
      b.onclick = () => setSource(b.dataset.src)
    })

    function resetEditor() {
      editingId = null
      currentFolder = ''
      kTitle.value = ''
      kContent.value = ''
      kTags.value = ''
      setSource('manual')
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

    /* 乐享知识库：页面不能直连连接器，复制指令到对话里同步 */
    main.querySelector('#btnLexiang').onclick = async () => {
      const tip = '把乐享知识库里和「西格列他钠」相关的产品资料、合规口径文档检索出来，存入工作台知识库，来源标为乐享。'
      try {
        await navigator.clipboard.writeText(tip)
        toast('已复制同步指令，粘贴到对话框发送即可')
      } catch (e) {
        toast('复制失败，请手动在对话里说：' + tip, true)
      }
    }

    /* 本地文件夹导入（Obsidian .md） */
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
        btn.textContent = '选择本地文件夹'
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
        kList.innerHTML = `<div class="empty-state">${q ? '没有匹配的知识' : '还没有知识。可从乐享知识库同步、导入本地 Obsidian 笔记，或手动添加一条。'}</div>`
        return
      }

      kList.innerHTML = filtered
        .map((r) => {
          const si = srcInfo(r.source)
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
          setSource(r.source)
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
