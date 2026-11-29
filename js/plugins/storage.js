(() => {
  'use strict';

  const MG = (window.MonocGraphia = window.MonocGraphia || { plugins: {} });

  MG.plugins.FileStoragePlugin = function FileStoragePlugin(core) {
    const wrap = document.createElement('div');
    wrap.className = 'file-menu-wrap';
    wrap.innerHTML = `
      <button class="btn mobile-only" id="btn-file-menu">ファイル ▾</button>
      <div class="file-menu-items" id="file-menu-items">
        <button class="btn" id="btn-home">ホーム</button>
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
      const json = JSON.stringify(core.exportProjectData());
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
          core.emit('project:saved');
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
      core.emit('project:saved');
      core.toast(`ダウンロード保存しました: ${finalName}`);
    };

    const saveOverwrite = async () => {
      closeMenu();
      if (core.state.fileHandle) {
        try {
          await writeToHandle(core.state.fileHandle, JSON.stringify(core.exportProjectData()));
          core.setDirty(false);
          core.emit('project:saved');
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
          const data = JSON.parse(await file.text());
          core.state.projectId = 'P_' + Date.now();
          await core.importProjectData(data, handle.name, handle);
          core.emit('project:loaded');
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
        const data = JSON.parse(await f.text());
        core.state.projectId = 'P_' + Date.now();
        await core.importProjectData(data, f.name, null);
        core.emit('project:loaded');
      } catch {
        core.toast('読み込みに失敗しました');
      }
      e.target.value = '';
    };

    wrap.querySelector('#btn-home').onclick = () => { closeMenu(); core.emit('home:open'); };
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

    core.on('file:request-open', openFile);

    window.addEventListener('keydown', e => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 's' && e.shiftKey) { e.preventDefault(); saveAs(); }
      else if (k === 's') { e.preventDefault(); saveOverwrite(); }
      else if (k === 'o') { e.preventDefault(); openFile(); }
    });
  };
})();
