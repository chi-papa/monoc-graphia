(() => {
  'use strict';

  const MG = (window.MonocGraphia = window.MonocGraphia || { plugins: {} });

  MG.plugins.TopControlsPlugin = function TopControlsPlugin(core) {
    const wrap = document.createElement('div');
    wrap.className = 'top-group';
    wrap.innerHTML = `
      <button class="btn" id="btn-undo" title="元に戻す (Ctrl+Z)">↶<span class="desktop-only"> 戻す</span></button>
      <button class="btn" id="btn-redo" title="やり直す (Ctrl+Y)">↷<span class="desktop-only"> 進む</span></button>
      <div class="sep"></div>
      <button class="btn" id="btn-fit" title="画面に合わせる (Ctrl+0)">⊞<span class="desktop-only"> 全体表示</span></button>
    `;
    core.mountSlot('slot-top-center', wrap);

    const u = wrap.querySelector('#btn-undo');
    const r = wrap.querySelector('#btn-redo');
    u.onclick = () => core.undo();
    r.onclick = () => core.redo();
    wrap.querySelector('#btn-fit').onclick = () => core.fitView();

    const sync = () => {
      u.disabled = core.historyIndex <= 0;
      r.disabled = core.historyIndex >= core.history.length - 1;
    };
    core.on('history:change', sync);
    sync();
  };

  MG.plugins.RightPanelPlugin = function RightPanelPlugin(core) {
    const panel = document.getElementById('panel');
    const backdrop = document.getElementById('panel-backdrop');
    const SWATCHES = [
      '#111111', '#4A4F59', '#9AA1AE', '#FFFFFF', '#E05A5A', '#F09A3E', '#E5C64B', '#4BB574',
      '#39A7B8', '#4D8DFF', '#7B61FF', '#D966B8', '#8C5E3C', '#2B3A4A', '#1F2937'
    ];

    // Mobile drawer toggle button in topbar
    const toggleBtn = document.createElement('button');
    toggleBtn.className = 'btn primary mobile-only';
    toggleBtn.id = 'btn-panel-toggle';
    toggleBtn.textContent = '設定';
    core.mountSlot('slot-top-right', toggleBtn);

    const setPanelOpen = open => {
      panel.classList.toggle('open', open);
      backdrop.classList.toggle('open', open);
    };
    toggleBtn.onclick = () => setPanelOpen(!panel.classList.contains('open'));
    backdrop.onclick = () => setPanelOpen(false);

    panel.innerHTML = `
      <div class="panel-mobile-bar">
        <span>設定・レイヤー</span>
        <button class="btn" id="btn-panel-close">✕ 閉じる</button>
      </div>

      <div class="sec" id="sec-brush">
        <div class="sec-head"><span>ブラシ / カラー</span></div>
        <div class="row-between">
          <span class="label">描画色</span>
          <div class="row"><input type="color" id="in-color" value="#111111"><span class="val" id="txt-color">#111111</span></div>
        </div>
        <div class="swatches" id="brush-swatches"></div>
        <div class="row"><span class="label">サイズ</span><input type="range" id="in-size" min="1" max="100" value="6"><span class="val" id="val-size">6px</span></div>
        <div class="row"><span class="label">不透明度</span><input type="range" id="in-op" min="5" max="100" value="100"><span class="val" id="val-op">100%</span></div>
        <div class="row"><span class="label">手ぶれ補正</span><input type="range" id="in-stab" min="0" max="85" value="35"><span class="val" id="val-stab">35%</span></div>
      </div>

      <div class="sec" id="sec-shape">
        <div class="sec-head"><span id="shape-head-title">シェイプ設定</span></div>
        <div class="seg" id="shape-types">
          <button data-t="rect" class="active" title="矩形">□</button>
          <button data-t="tri" title="三角形">△</button>
          <button data-t="circle" title="円">〇</button>
          <button data-t="line" title="直線">／</button>
          <button data-t="star" title="星">☆</button>
        </div>
        <div class="row-between">
          <span class="label">塗り</span>
          <div class="row">
            <input type="color" id="in-fill" value="#4D8DFF">
            <button class="mini-btn" id="btn-fill-none" title="塗りなし">なし</button>
          </div>
        </div>
        <div class="row-between">
          <span class="label">枠線</span>
          <div class="row">
            <input type="color" id="in-stroke" value="#111111">
            <button class="mini-btn" id="btn-stroke-none" title="枠線なし">なし</button>
          </div>
        </div>
        <div class="row"><span class="label">線幅</span><input type="range" id="in-sw" min="0" max="30" value="3"><span class="val" id="val-sw">3px</span></div>
        <div class="row" id="row-radius"><span class="label">角丸</span><input type="range" id="in-rad" min="0" max="80" value="0"><span class="val" id="val-rad">0px</span></div>
        <div class="row" id="row-rot" style="display:none"><span class="label">回転</span><input type="range" id="in-rot" min="-180" max="180" value="0"><span class="val" id="val-rot">0°</span></div>
        <div id="vec-actions" style="display:none; flex-direction:column; gap:6px; margin-top:4px;">
          <div class="grid-2">
            <button class="btn btn-block" id="btn-front">最前面</button>
            <button class="btn btn-block" id="btn-back">最背面</button>
          </div>
          <div class="grid-2">
            <button class="btn btn-block" id="btn-raster">ラスタライズ</button>
            <button class="btn btn-block btn-danger" id="btn-vdel">削除</button>
          </div>
        </div>
      </div>

      <div class="sec">
        <div class="sec-head"><span>キャンバスサイズ</span><span id="canvas-dim"></span></div>
        <div class="size-presets" id="size-presets">
          <button data-w="1080" data-h="1440">縦 3:4<br>1080×1440</button>
          <button data-w="1080" data-h="1080">正方形 1:1<br>1080×1080</button>
          <button data-w="1280" data-h="800">横 16:10<br>1280×800</button>
        </div>
      </div>

      <div class="sec">
        <div class="sec-head"><span>ベクターオブジェクト</span><span id="vec-count">0</span></div>
        <div class="list" id="vec-list"></div>
      </div>

      <div class="sec">
        <div class="sec-head"><span>ラスターレイヤー</span><button class="mini-btn" id="btn-add-layer">＋ 追加</button></div>
        <div class="list" id="layer-list"></div>
      </div>
    `;

    const $ = id => document.getElementById(id);
    $('btn-panel-close').onclick = () => setPanelOpen(false);

    const swBox = $('brush-swatches');
    SWATCHES.forEach(hex => {
      const b = document.createElement('button');
      b.className = 'swatch';
      b.style.background = hex;
      b.onclick = () => core.setState({ color: hex });
      swBox.appendChild(b);
    });

    $('in-color').oninput = e => core.setState({ color: e.target.value });
    $('in-size').oninput = e => core.setState({ size: +e.target.value });
    $('in-op').oninput = e => {
      const op = +e.target.value / 100;
      const v = core.getSelectedVector();
      if (v) { v.opacity = op; core.render(); }
      core.setState({ opacity: op });
    };
    $('in-op').onchange = () => { if (core.getSelectedVector()) core.pushHistory(true); };
    $('in-stab').oninput = e => core.setState({ stabilizer: +e.target.value / 100 });

    document.querySelectorAll('#shape-types button').forEach(b => {
      b.onclick = () => {
        core.setState({ shapeType: b.dataset.t });
        if (core.state.toolId !== 'shape') core.selectTool('shape');
      };
    });

    document.querySelectorAll('#size-presets button').forEach(b => {
      b.onclick = () => {
        core.changeCanvasSize(+b.dataset.w, +b.dataset.h);
        if (window.innerWidth <= 820) setPanelOpen(false);
      };
    });

    const updateSelectedOrDefault = (prop, val, commit = false) => {
      const v = core.getSelectedVector();
      if (v) {
        v[prop] = val;
        if (commit) core.pushHistory(true);
        core.render();
        syncUI();
      } else {
        const map = { fill: 'fillColor', stroke: 'strokeColor', strokeWidth: 'strokeWidth' };
        if (map[prop]) core.setState({ [map[prop]]: val });
      }
    };

    $('in-fill').oninput = e => updateSelectedOrDefault('fill', e.target.value);
    $('in-fill').onchange = () => { if (core.getSelectedVector()) core.pushHistory(true); };
    $('btn-fill-none').onclick = () => updateSelectedOrDefault('fill', 'none', true);

    $('in-stroke').oninput = e => updateSelectedOrDefault('stroke', e.target.value);
    $('in-stroke').onchange = () => { if (core.getSelectedVector()) core.pushHistory(true); };
    $('btn-stroke-none').onclick = () => updateSelectedOrDefault('stroke', 'none', true);

    $('in-sw').oninput = e => updateSelectedOrDefault('strokeWidth', +e.target.value);
    $('in-sw').onchange = () => { if (core.getSelectedVector()) core.pushHistory(true); };

    $('in-rad').oninput = e => { const v = core.getSelectedVector(); if (v) { v.radius = +e.target.value; core.render(); syncUI(); } };
    $('in-rad').onchange = () => { if (core.getSelectedVector()) core.pushHistory(true); };

    $('in-rot').oninput = e => { const v = core.getSelectedVector(); if (v) { v.rot = (+e.target.value * Math.PI) / 180; core.render(); syncUI(); } };
    $('in-rot').onchange = () => { if (core.getSelectedVector()) core.pushHistory(true); };

    $('btn-front').onclick = () => {
      const v = core.getSelectedVector(); if (!v) return;
      core.vectors = core.vectors.filter(o => o.id !== v.id);
      core.vectors.push(v);
      core.pushHistory(true); core.emit('doc:change'); core.render();
    };
    $('btn-back').onclick = () => {
      const v = core.getSelectedVector(); if (!v) return;
      core.vectors = core.vectors.filter(o => o.id !== v.id);
      core.vectors.unshift(v);
      core.pushHistory(true); core.emit('doc:change'); core.render();
    };
    $('btn-raster').onclick = () => { const v = core.getSelectedVector(); if (v) core.rasterizeVector(v.id); };
    $('btn-vdel').onclick = () => {
      const v = core.getSelectedVector(); if (!v) return;
      core.vectors = core.vectors.filter(o => o.id !== v.id);
      core.setState({ selectedVectorId: null }); core.pushHistory(true); core.emit('doc:change');
    };
    $('btn-add-layer').onclick = () => core.addLayer();

    const typeNames = { rect: '矩形', tri: '三角形', circle: '円', line: '直線', star: '星' };

    const syncUI = () => {
      const st = core.state;
      $('in-color').value = st.color;
      $('txt-color').textContent = st.color.toUpperCase();
      $('in-size').value = st.size;
      $('val-size').textContent = st.size + 'px';
      $('in-stab').value = Math.round(st.stabilizer * 100);
      $('val-stab').textContent = Math.round(st.stabilizer * 100) + '%';

      $('canvas-dim').textContent = `${core.docW}×${core.docH}`;
      document.querySelectorAll('#size-presets button').forEach(b => {
        b.classList.toggle('active', +b.dataset.w === core.docW && +b.dataset.h === core.docH);
      });

      document.querySelectorAll('#shape-types button').forEach(b => b.classList.toggle('active', b.dataset.t === st.shapeType));

      const v = core.getSelectedVector();
      $('shape-head-title').textContent = v ? `選択中：${typeNames[v.type] || 'シェイプ'}` : 'シェイプ設定（新規）';
      $('vec-actions').style.display = v ? 'flex' : 'none';
      $('row-rot').style.display = v ? 'flex' : 'none';
      $('row-radius').style.display = v && v.type === 'rect' ? 'flex' : 'none';

      const fill = v ? v.fill : st.fillColor;
      const stroke = v ? v.stroke : st.strokeColor;
      const sw = v ? v.strokeWidth : st.strokeWidth;
      const op = v ? v.opacity : st.opacity;
      if (fill && fill !== 'none') $('in-fill').value = fill;
      if (stroke && stroke !== 'none') $('in-stroke').value = stroke;
      $('in-sw').value = sw;
      $('val-sw').textContent = sw + 'px';
      $('in-op').value = Math.round(op * 100);
      $('val-op').textContent = Math.round(op * 100) + '%';

      if (v) {
        $('in-rad').value = v.radius || 0;
        $('val-rad').textContent = (v.radius || 0) + 'px';
        const deg = Math.round(((v.rot || 0) * 180) / Math.PI);
        $('in-rot').value = (((deg + 180) % 360) + 360) % 360 - 180;
        $('val-rot').textContent = deg + '°';
      }
    };

    const syncLists = () => {
      $('vec-count').textContent = core.vectors.length;
      const vlist = $('vec-list');
      vlist.innerHTML = '';
      [...core.vectors].reverse().forEach((v, i) => {
        const el = document.createElement('div');
        el.className = 'item' + (v.id === core.state.selectedVectorId ? ' active' : '');
        el.innerHTML = `<button class="mini-btn">${v.visible ? '👁' : '–'}</button><span class="item-name">${typeNames[v.type]} #${core.vectors.length - i}</span>`;
        el.querySelector('button').onclick = e => {
          e.stopPropagation();
          v.visible = !v.visible;
          core.pushHistory(true); core.emit('doc:change'); core.render();
        };
        el.onclick = () => { core.setState({ selectedVectorId: v.id }); core.selectTool('select'); };
        vlist.appendChild(el);
      });

      const llist = $('layer-list');
      llist.innerHTML = '';
      [...core.layers].reverse().forEach(l => {
        const el = document.createElement('div');
        el.className = 'item' + (l.id === core.state.activeLayerId ? ' active' : '');
        el.innerHTML = `<button class="mini-btn vis">${l.visible ? '👁' : '–'}</button><span class="item-name">${l.name}</span><button class="mini-btn del" title="削除">✕</button>`;
        el.querySelector('.vis').onclick = e => {
          e.stopPropagation();
          l.visible = !l.visible;
          core.pushHistory(true); core.emit('doc:change'); core.render();
        };
        el.querySelector('.del').onclick = e => { e.stopPropagation(); core.deleteLayer(l.id); };
        el.onclick = () => core.setState({ activeLayerId: l.id });
        llist.appendChild(el);
      });
    };

    core.on('state:change', () => { syncUI(); syncLists(); });
    core.on('doc:change', () => { syncUI(); syncLists(); });
    syncUI();
    syncLists();
  };
})();
