(() => {
  'use strict';

  const MG = (window.MonocGraphia = window.MonocGraphia || { plugins: {} });

  MG.plugins.FileStoragePlugin = function FileStoragePlugin(core) {
    const wrap = document.createElement('div');
    wrap.className = 'file-menu-wrap';
    wrap.innerHTML = `
      <button class="btn mobile-only" id="btn-file-menu">ファイル ▾</button>
      <div class="file-menu-items" id="file-menu-items">
        <button class="btn" id="btn-new">新規</button>
        <button class="btn" id="btn-open" title="開く (Ctrl+O)">開く</button>
        <button class="btn" id="btn-save" title="上書き保存 (Ctrl+S)">上書き保存</button>
        <button class="btn" id="btn-save-as" title="新規保存 (Ctrl+Shift+S)">新規保存</button>
        <div class="sep"></div>
        <button class="btn primary" id="btn-png">PNG書出</button>
      </div>
      <input type="file" id="fallback-open" accept=".mgraph,application/json" style="display:none">
    `;
    core.mountSlot('slot-top-right', wrap);

    const menuItems = wrap.querySelector('#file-menu-items');
    const menuBtn = wrap.querySelector('#btn-file-menu');
    const closeMenu = () => menuItems.classList.remove('open');

    menuBtn.onclick = e => {
      e.stopPropagation();
      menuItems.classList.toggle('open');
    };
    document.addEventListener('click', e => {
      if (!wrap.contains(e.target)) closeMenu();
    });

    const serializeProject = () => JSON.stringify({
      app: 'MONOC GRAPHIA',
      version: 1,
      width: core.docW,
      height: core.docH,
      bgColor: core.state.bgColor,
      vectors: core.vectors,
      layers: core.layers.map(l => ({
        id: l.id,
        name: l.name,
        visible: l.visible,
        opacity: l.opacity,
        png: l.canvas.toDataURL('image/png')
      }))
    });

    const loadProjectJson = async (text, name, handle = null) => {
      const data = JSON.parse(text);
      if (!data || !Array.isArray(data.layers)) throw new Error('無効なプロジェクトファイルです');
      core.docW = data.width || 1280;
      core.docH = data.height || 800;
      core.tempCanvas.width = core.docW;
      core.tempCanvas.height = core.docH;
      core.state.bgColor = data.bgColor || '#FFFFFF';

      const restored = [];
      for (const sl of data.layers) {
        const c = core._makeCanvas(core.docW, core.docH);
        const ctx = c.getContext('2d', { willReadFrequently: true });
        if (sl.png) {
          await new Promise((res, rej) => {
            const img = new Image();
            img.onload = () => { ctx.drawImage(img, 0, 0); res(); };
            img.onerror = rej;
            img.src = sl.png;
          });
        }
        restored.push({
          id: sl.id,
          name: sl.name,
          visible: sl.visible !== false,
          opacity: sl.opacity ?? 1,
          canvas: c,
          ctx
        });
      }

      core.layers = restored;
      core.vectors = Array.isArray(data.vectors) ? data.vectors : [];
      core.state.activeLayerId = restored[0]?.id || null;
      core.state.selectedVectorId = null;
      core.state.fileName = name;
      core.state.fileHandle = handle;
      core.history = [];
      core.historyIndex = -1;
      core.pushHistory(false);
      core.setDirty(false);
      core.fitView();
      core.emit('doc:change');
      core.emit('state:change', core.state);
      core.toast(`開きました: ${name}`);
    };

    const downloadBlob = (blob, filename) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    const writeToHandle = async (handle, content) => {
      const writable = await handle.createWritable();
      await writable.write(content);
      await writable.close();
    };

    const saveAs = async () => {
      closeMenu();
      const json = serializeProject();
      if (window.showSaveFilePicker) {
        try {
          const handle = await window.showSaveFilePicker({
            suggestedName: core.state.fileName.endsWith('.mgraph') ? core.state.fileName : core.state.fileName + '.mgraph',
            types: [{ description: 'MONOC GRAPHIA Project', accept: { 'application/json': ['.mgraph'] } }]
          });
          await writeToHandle(handle, json);
          core.state.fileHandle = handle;
          core.state.fileName = handle.name;
          core.setDirty(false);
          core.toast(`新規保存しました: ${handle.name}`);
          return;
        } catch (e) {
          if (e.name === 'AbortError') return;
        }
      }
      const name = prompt('保存するファイル名を入力してください', core.state.fileName) || core.state.fileName;
      const finalName = name.endsWith('.mgraph') ? name : name + '.mgraph';
      downloadBlob(new Blob([json], { type: 'application/json' }), finalName);
      core.state.fileName = finalName;
      core.setDirty(false);
      core.toast(`ダウンロード保存しました: ${finalName}`);
    };

    const saveOverwrite = async () => {
      closeMenu();
      if (core.state.fileHandle) {
        try {
          await writeToHandle(core.state.fileHandle, serializeProject());
          core.setDirty(false);
          core.toast(`上書き保存しました: ${core.state.fileName}`);
          return;
        } catch (e) {
          if (e.name === 'AbortError') return;
        }
      }
      await saveAs();
    };

    const openFile = async () => {
      closeMenu();
      if (core.state.dirty && !confirm('未保存の変更があります。破棄して別のファイルを開きますか？')) return;
      if (window.showOpenFilePicker) {
        try {
          const [handle] = await window.showOpenFilePicker({
            types: [{ description: 'MONOC GRAPHIA Project', accept: { 'application/json': ['.mgraph'] } }]
          });
          const file = await handle.getFile();
          await loadProjectJson(await file.text(), handle.name, handle);
          return;
        } catch (e) {
          if (e.name === 'AbortError') return;
        }
      }
      wrap.querySelector('#fallback-open').click();
    };

    wrap.querySelector('#fallback-open').onchange = async e => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        await loadProjectJson(await f.text(), f.name, null);
      } catch (err) {
        core.toast('読み込みに失敗しました');
      }
      e.target.value = '';
    };

    wrap.querySelector('#btn-new').onclick = () => {
      closeMenu();
      if (core.state.dirty && !confirm('未保存の変更があります。新規キャンバスを作成しますか？')) return;
      const rec = MG.PaintKernel.getRecommendedSize();
      core.state.fileHandle = null;
      core.state.fileName = '無題.mgraph';
      core._initDocument(rec.w, rec.h, false);
      core.fitView();
      core.toast(`新規作成 (${rec.w}×${rec.h})`);
    };

    wrap.querySelector('#btn-open').onclick = openFile;
    wrap.querySelector('#btn-save').onclick = saveOverwrite;
    wrap.querySelector('#btn-save-as').onclick = saveAs;

    wrap.querySelector('#btn-png').onclick = () => {
      closeMenu();
      const flat = core.composeFlatCanvas();
      flat.toBlob(blob => {
        const base = core.state.fileName.replace(/\.mgraph$/i, '');
        downloadBlob(blob, base + '.png');
        core.toast(`PNGを書き出しました: ${base}.png`);
      }, 'image/png');
    };

    window.addEventListener('keydown', e => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 's' && e.shiftKey) { e.preventDefault(); saveAs(); }
      else if (k === 's') { e.preventDefault(); saveOverwrite(); }
      else if (k === 'o') { e.preventDefault(); openFile(); }
    });
  };
})();
