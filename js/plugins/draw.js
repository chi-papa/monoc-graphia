(() => {
  'use strict';

  const MG = (window.MonocGraphia = window.MonocGraphia || { plugins: {} });

  // クイックバー用スタイルを自動注入（style.css編集不要）
  if (!document.getElementById('mg-quickbar-style')) {
    const st = document.createElement('style');
    st.id = 'mg-quickbar-style';
    st.textContent = `
      #status-pill { top: 10px !important; bottom: auto !important; }
      .mg-float-bar {
        position: absolute; left: 50%; bottom: 12px; transform: translateX(-50%);
        z-index: 22; display: none; align-items: center; gap: 6px;
        max-width: calc(100% - 16px); padding: 6px 10px;
        background: rgba(24, 26, 30, 0.94); border: 1px solid #2B2F36;
        border-radius: 10px; box-shadow: 0 6px 20px rgba(0, 0, 0, 0.5);
        backdrop-filter: blur(6px); overflow-x: auto; white-space: nowrap;
      }
      .mg-float-bar.show { display: flex; }
      .mg-qbtn {
        padding: 5px 9px; border-radius: 6px; font-size: 12px;
        color: #EAECEF; background: #111214; border: 1px solid #2B2F36;
        flex-shrink: 0; cursor: pointer;
      }
      .mg-qbtn.active { background: rgba(77, 141, 255, 0.22); border-color: #4D8DFF; color: #fff; }
      .mg-qbtn.danger { color: #ff7a7a; border-color: rgba(224, 90, 90, 0.45); }
      .mg-qrange { width: 108px; accent-color: #4D8DFF; cursor: pointer; }
      .mg-qval { min-width: 38px; text-align: right; font-size: 11px; color: #EAECEF; font-variant-numeric: tabular-nums; }
      .mg-qsep { width: 1px; height: 18px; background: #2B2F36; flex-shrink: 0; }
    `;
    document.head.appendChild(st);
  }

  MG.plugins.StabilizerPlugin = function StabilizerPlugin(core) {
    let last = null;
    core.stage.addEventListener('pointerdown', () => { last = null; }, true);

    core.useInput((pt, state) => {
      if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return pt;
      const s = state.stabilizer || 0;
      if (!last || s <= 0) {
        last = { x: pt.x, y: pt.y };
        return pt;
      }
      const k = 1 - Math.min(0.85, s);
      const nx = last.x + (pt.x - last.x) * k;
      const ny = last.y + (pt.y - last.y) * k;
      last = { x: nx, y: ny };
      return Object.assign({}, pt, { x: nx, y: ny });
    });
  };

  MG.plugins.DrawToolsPlugin = function DrawToolsPlugin(core) {
    // ツールごとに使いやすい初期サイズを別管理（1080pxキャンバス基準）
    const toolSizes = { pen: 14, eraser: 48 };
    let brushMode = 'pen'; // 'pen' | 'marker' | 'soft'
    let currentTool = core.state.toolId;

    let pts = [];
    let activeMode = null; // 'pen' | 'eraser'
    let activeLayer = null;
    let baseBuf = null;
    let maskBuf = null;

    const ensureBuf = (buf, w, h) => {
      if (!buf) buf = document.createElement('canvas');
      if (buf.width !== w || buf.height !== h) {
        buf.width = w;
        buf.height = h;
      }
      return buf;
    };

    const getStrokeSize = (c, pt, isEraser) => {
      const base = Math.max(1, c.state.size || (isEraser ? 48 : 14));
      if (isEraser) return base; // 消しゴムは筆圧で細くせず指定太さでしっかり消す
      if (pt.pointerType === 'pen' && pt.pressure > 0 && pt.pressure <= 1) {
        return Math.max(1, base * (0.4 + pt.pressure * 0.9));
      }
      return base;
    };

    const drawStrokeDot = (ctx, pt, sz, color, mode) => {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.fillStyle = color;
      if (mode === 'soft') {
        ctx.shadowColor = color;
        ctx.shadowBlur = Math.max(4, sz * 0.55);
      }
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, sz / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    const drawStrokeSeg = (ctx, a, b, sz, color, mode) => {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.strokeStyle = color;
      ctx.lineWidth = sz;
      ctx.lineCap = mode === 'marker' ? 'square' : 'round';
      ctx.lineJoin = 'round';
      if (mode === 'soft') {
        ctx.shadowColor = color;
        ctx.shadowBlur = Math.max(4, sz * 0.55);
      }
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();
    };

    const compositeToLayer = (c, isEraser) => {
      if (!activeLayer || !baseBuf || !maskBuf) return;
      const ctx = activeLayer.ctx;
      const alpha = isEraser
        ? c.state.opacity
        : (brushMode === 'marker' ? Math.min(c.state.opacity, 0.5) : c.state.opacity);

      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, c.docW, c.docH);
      ctx.drawImage(baseBuf, 0, 0);
      ctx.globalCompositeOperation = isEraser ? 'destination-out' : 'source-over';
      ctx.globalAlpha = alpha;
      ctx.drawImage(maskBuf, 0, 0);
      ctx.restore();
    };

    const beginStroke = (c, pt, modeName) => {
      const layer = c.getActiveLayer();
      if (!layer || !layer.visible) {
        c.toast('選択中のレイヤーが非表示です');
        return;
      }
      const isEraser = modeName === 'eraser';
      activeMode = modeName;
      activeLayer = layer;
      pts = [pt];

      baseBuf = ensureBuf(baseBuf, c.docW, c.docH);
      maskBuf = ensureBuf(maskBuf, c.docW, c.docH);

      const bctx = baseBuf.getContext('2d');
      bctx.clearRect(0, 0, c.docW, c.docH);
      bctx.drawImage(layer.canvas, 0, 0);

      const mctx = maskBuf.getContext('2d');
      mctx.clearRect(0, 0, c.docW, c.docH);
      const sz = getStrokeSize(c, pt, isEraser);
      drawStrokeDot(mctx, pt, sz, isEraser ? '#000' : c.state.color, isEraser ? 'pen' : brushMode);

      compositeToLayer(c, isEraser);
      c.render();
    };

    const moveStroke = (c, pt, modeName) => {
      if (activeMode !== modeName) return;
      if (!pts.length) { beginStroke(c, pt, modeName); return; }
      const isEraser = modeName === 'eraser';
      const prev = pts[pts.length - 1];
      pts.push(pt);

      const mctx = maskBuf.getContext('2d');
      const sz = getStrokeSize(c, pt, isEraser);
      drawStrokeSeg(mctx, prev, pt, sz, isEraser ? '#000' : c.state.color, isEraser ? 'pen' : brushMode);

      compositeToLayer(c, isEraser);
      c.render();
    };

    const endStroke = (c, modeName) => {
      if (activeMode !== modeName) return;
      activeMode = null;
      activeLayer = null;
      pts = [];
      c.pushHistory(true);
      c.render();
    };

    // 2本指ピンチ開始時は描きかけを安全にキャンセル
    core.stage.addEventListener('pointerdown', e => {
      if (!e.isPrimary && activeMode && activeLayer && baseBuf) {
        const ctx = activeLayer.ctx;
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        ctx.clearRect(0, 0, core.docW, core.docH);
        ctx.drawImage(baseBuf, 0, 0);
        ctx.restore();
        activeMode = null;
        activeLayer = null;
        pts = [];
        core.render();
      }
    }, true);

    /* --- ツール登録 --- */
    core.registerTool({
      id: 'pen',
      label: 'ブラシ / ペン',
      icon: '✎',
      shortcut: 'b',
      useMiddleware: true,
      onDown(c, pt) { beginStroke(c, pt, 'pen'); },
      onMove(c, pt) { moveStroke(c, pt, 'pen'); },
      onUp(c) { endStroke(c, 'pen'); }
    });

    core.registerTool({
      id: 'eraser',
      label: '消しゴム',
      icon: '⌫',
      shortcut: 'e',
      useMiddleware: true,
      onDown(c, pt) { beginStroke(c, pt, 'eraser'); },
      onMove(c, pt) { moveStroke(c, pt, 'eraser'); },
      onUp(c) { endStroke(c, 'eraser'); }
    });

    /* --- クイック操作バー（太さ & ブラシ種類） --- */
    const bar = document.createElement('div');
    bar.className = 'mg-float-bar';
    bar.id = 'mg-draw-quickbar';
    bar.innerHTML = `
      <div id="mg-brush-modes" style="display:flex;gap:4px;">
        <button class="mg-qbtn active" data-bm="pen">ペン</button>
        <button class="mg-qbtn" data-bm="marker">マーカー</button>
        <button class="mg-qbtn" data-bm="soft">ぼかし</button>
      </div>
      <div class="mg-qsep" id="mg-brush-sep"></div>
      <span style="font-size:11px;color:#8E95A2;" id="mg-size-lbl">太さ</span>
      <input type="range" class="mg-qrange" id="mg-qsize" min="1" max="160" value="14">
      <span class="mg-qval" id="mg-qsize-val">14px</span>
    `;
    ['pointerdown', 'pointermove', 'pointerup', 'click', 'touchstart'].forEach(ev => {
      bar.addEventListener(ev, e => e.stopPropagation());
    });
    core.stage.appendChild(bar);

    const qSize = bar.querySelector('#mg-qsize');
    const qVal = bar.querySelector('#mg-qsize-val');
    const modesBox = bar.querySelector('#mg-brush-modes');
    const sep = bar.querySelector('#mg-brush-sep');
    const sizeLbl = bar.querySelector('#mg-size-lbl');

    bar.querySelectorAll('[data-bm]').forEach(btn => {
      btn.onclick = () => {
        brushMode = btn.dataset.bm;
        bar.querySelectorAll('[data-bm]').forEach(b => b.classList.toggle('active', b.dataset.bm === brushMode));
      };
    });

    qSize.oninput = e => {
      const val = +e.target.value;
      if (core.state.toolId === 'pen' || core.state.toolId === 'eraser') {
        toolSizes[core.state.toolId] = val;
      }
      core.setState({ size: val });
    };

    const syncBar = () => {
      const tid = core.state.toolId;
      if (tid !== currentTool) {
        currentTool = tid;
        if (tid === 'pen' || tid === 'eraser') {
          const saved = toolSizes[tid];
          if (core.state.size !== saved) {
            core.setState({ size: saved });
            return;
          }
        }
      } else if (tid === 'pen' || tid === 'eraser') {
        toolSizes[tid] = core.state.size;
      }

      const show = tid === 'pen' || tid === 'eraser';
      bar.classList.toggle('show', show);
      if (!show) return;

      const isPen = tid === 'pen';
      modesBox.style.display = isPen ? 'flex' : 'none';
      sep.style.display = isPen ? 'block' : 'none';
      sizeLbl.textContent = isPen ? '太さ' : '消しゴム';
      qSize.max = isPen ? 100 : 160;
      qSize.value = core.state.size;
      qVal.textContent = core.state.size + 'px';
    };

    core.on('state:change', syncBar);
    core.setState({ size: toolSizes.pen });
  };
})();
