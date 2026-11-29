(() => {
  'use strict';

  const MG = (window.MonocGraphia = window.MonocGraphia || { plugins: {} });

  /* =========================================================
   * 1. iPad / WebKit 高速化パッチ（core.js を編集せずに自動適用）
   * ========================================================= */
  if (MG.PaintKernel && !MG.PaintKernel.prototype._mgPerfPatched) {
    const P = MG.PaintKernel.prototype;
    P._mgPerfPatched = true;

    // 1) GPUハードウェア加速を維持（WebKitでCPU描画に落ちる willReadFrequently を無効化）
    const origMakeCanvas = P._makeCanvas;
    P._makeCanvas = function (w, h) {
      const c = origMakeCanvas.call(this, w, h);
      const origGetCtx = c.getContext.bind(c);
      c.getContext = (type, opts) => {
        if (type === '2d' && opts && opts.willReadFrequently) {
          const clean = Object.assign({}, opts);
          delete clean.willReadFrequently;
          return origGetCtx(type, clean);
        }
        return origGetCtx(type, opts);
      };
      return c;
    };

    // 2) リサイズ時にサイズをキャッシュ＆過剰なDPR(3倍など)を最大2倍に抑えて負荷軽減
    P._resizeViewport = function () {
      const r = this.stage.getBoundingClientRect();
      this._stageW = r.width;
      this._stageH = r.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.viewport.width = Math.max(1, Math.floor(r.width * dpr));
      this.viewport.height = Math.max(1, Math.floor(r.height * dpr));
      this.vctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this._flushRender();
    };

    // 3) 描画中の座標DOM書き換えを間引いてSafariのレイアウト再計算を防止
    P._updateStatus = function (dx, dy) {
      const now = performance.now();
      const scaleText = Math.round(this.view.scale * 100) + '%';
      if (this._lastZoomText !== scaleText) {
        const z = document.getElementById('zoom-label');
        if (z) z.textContent = scaleText;
        this._lastZoomText = scaleText;
      }
      if (dx !== undefined && !this.pointer.down && now - (this._lastCoordTime || 0) > 80) {
        const c = document.getElementById('coord-label');
        if (c) c.textContent = `${Math.round(dx)}, ${Math.round(dy)}`;
        this._lastCoordTime = now;
      }
    };

    // 4) render() を requestAnimationFrame で1フレーム1回に集約
    P.render = function () {
      if (this._rafId) return;
      this._rafId = requestAnimationFrame(() => {
        this._rafId = 0;
        this._flushRender();
      });
    };

    // 5) 激重な shadowBlur を廃止した高速レンダー本体
    P._flushRender = function () {
      const ctx = this.vctx;
      const w = this._stageW || this.stage.clientWidth;
      const h = this._stageH || this.stage.clientHeight;
      if (!w || !h) return;

      ctx.clearRect(0, 0, w, h);

      ctx.save();
      ctx.translate(this.view.x, this.view.y);
      ctx.scale(this.view.scale, this.view.scale);

      // アートボード背景（shadowBlurの代わりに軽量な1px枠線で境界を表現）
      ctx.fillStyle = this.state.bgColor;
      ctx.fillRect(0, 0, this.docW, this.docH);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1 / this.view.scale;
      ctx.strokeRect(0, 0, this.docW, this.docH);

      ctx.beginPath();
      ctx.rect(0, 0, this.docW, this.docH);
      ctx.clip();

      const hasTemp = !!this._hasTempStroke;
      const tempAlpha = this._tempAlpha != null ? this._tempAlpha : this.state.opacity;

      for (const l of this.layers) {
        if (!l.visible) continue;
        if (l.opacity < 1) {
          ctx.save();
          ctx.globalAlpha = l.opacity;
          ctx.drawImage(l.canvas, 0, 0);
          ctx.restore();
        } else {
          ctx.drawImage(l.canvas, 0, 0);
        }
        if (hasTemp && l.id === this.state.activeLayerId) {
          ctx.save();
          ctx.globalAlpha = tempAlpha;
          ctx.drawImage(this.tempCanvas, 0, 0);
          ctx.restore();
        }
      }

      for (const v of this.vectors) this.drawVectorShape(ctx, v);
      if (this.previewFn) this.previewFn(ctx);

      ctx.restore();
      this.emit('render:overlay', ctx);
    };
  }

  /* =========================================================
   * 2. クイックバー & iPad/タッチ最適化スタイル自動注入
   * ========================================================= */
  if (!document.getElementById('mg-quickbar-style')) {
    const st = document.createElement('style');
    st.id = 'mg-quickbar-style';
    st.textContent = `
      #status-pill { top: 10px !important; bottom: auto !important; }
      #stage, #viewport {
        touch-action: none;
        -webkit-touch-callout: none;
        -webkit-user-select: none;
      }
      button, .btn, .tool-btn, .mg-qbtn, .item, .swatch, .home-preset-card, .home-recent-card {
        touch-action: manipulation;
        -webkit-touch-callout: none;
      }
      .mg-float-bar {
        position: absolute; left: 50%; bottom: 12px; transform: translateX(-50%);
        z-index: 22; display: none; align-items: center; gap: 6px;
        max-width: calc(100% - 16px); padding: 6px 10px;
        background: rgba(24, 26, 30, 0.96); border: 1px solid #2B2F36;
        border-radius: 10px; box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
        overflow-x: auto; white-space: nowrap;
      }
      .mg-float-bar.show { display: flex; }
      .mg-qbtn {
        padding: 6px 10px; border-radius: 6px; font-size: 12px;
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

  /* =========================================================
   * 3. 手ぶれ補正プラグイン
   * ========================================================= */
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

  /* =========================================================
   * 4. 高速直接描画ブラシ・消しゴムプラグイン
   * ========================================================= */
  MG.plugins.DrawToolsPlugin = function DrawToolsPlugin(core) {
    // タッチ端末（iPad含む）はメモリ節約のため履歴上限を15件に最適化
    const isTouchDevice = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
    if (isTouchDevice) core.maxHistory = 15;

    // iPad Safari特有のジェスチャー割り込み（長押し選択・ページ拡大・スクロール）をキャンバス上のみ防止
    const preventStageTouch = e => {
      if (e.target && e.target.closest && e.target.closest('.mg-float-bar')) return;
      e.preventDefault();
    };
    core.stage.addEventListener('touchstart', preventStageTouch, { passive: false });
    core.stage.addEventListener('touchmove', preventStageTouch, { passive: false });
    core.stage.addEventListener('gesturestart', preventStageTouch, { passive: false });
    core.stage.addEventListener('gesturechange', preventStageTouch, { passive: false });

    const toolSizes = { pen: 14, eraser: 48 };
    let brushMode = 'pen'; // 'pen' | 'marker' | 'soft'
    let currentTool = core.state.toolId;

    let pts = [];
    let activeMode = null;     // 'pen' | 'eraser'
    let strokeStrategy = null; // 'direct' | 'temp' | 'partial-erase'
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
      if (isEraser) return base;
      if (pt.pointerType === 'pen' && pt.pressure > 0 && pt.pressure <= 1) {
        return Math.max(1, base * (0.4 + pt.pressure * 0.9));
      }
      return base;
    };

    // shadowBlurを使わない高速ソフト（ぼかし）スタンプ
    const hexToRgb = hex => {
      const n = parseInt((hex || '#111111').replace('#', ''), 16);
      return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
    };

    const drawSoftDot = (ctx, x, y, sz, color) => {
      const r = Math.max(2, sz * 0.85);
      const rgb = hexToRgb(color);
      const g = ctx.createRadialGradient(x, y, r * 0.15, x, y, r);
      g.addColorStop(0, `rgba(${rgb}, 0.55)`);
      g.addColorStop(0.55, `rgba(${rgb}, 0.22)`);
      g.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    };

    const drawSoftSeg = (ctx, a, b, sz, color) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const step = Math.max(2, sz * 0.28);
      const count = Math.max(1, Math.ceil(dist / step));
      for (let i = 1; i <= count; i++) {
        const t = i / count;
        drawSoftDot(ctx, a.x + dx * t, a.y + dy * t, sz, color);
      }
    };

    const drawDot = (ctx, pt, sz, color, mode, composite = 'source-over') => {
      ctx.save();
      ctx.globalCompositeOperation = composite;
      ctx.globalAlpha = 1;
      if (mode === 'soft') {
        drawSoftDot(ctx, pt.x, pt.y, sz, color);
      } else {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, sz / 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    const drawSeg = (ctx, a, b, sz, color, mode, composite = 'source-over') => {
      ctx.save();
      ctx.globalCompositeOperation = composite;
      ctx.globalAlpha = 1;
      if (mode === 'soft') {
        drawSoftSeg(ctx, a, b, sz, color);
      } else {
        ctx.strokeStyle = color;
        ctx.lineWidth = sz;
        ctx.lineCap = mode === 'marker' ? 'square' : 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();
    };

    // 半透明消しゴム用：変化した局所矩形だけ合成（全画面コピーを回避）
    const compositePartialErase = (c, a, b, sz) => {
      if (!activeLayer || !baseBuf || !maskBuf) return;
      const pad = Math.ceil(sz / 2) + 4;
      const x1 = Math.max(0, Math.floor(Math.min(a.x, b.x) - pad));
      const y1 = Math.max(0, Math.floor(Math.min(a.y, b.y) - pad));
      const x2 = Math.min(c.docW, Math.ceil(Math.max(a.x, b.x) + pad));
      const y2 = Math.min(c.docH, Math.ceil(Math.max(a.y, b.y) + pad));
      const rw = x2 - x1;
      const rh = y2 - y1;
      if (rw <= 0 || rh <= 0) return;

      const ctx = activeLayer.ctx;
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.clearRect(x1, y1, rw, rh);
      ctx.drawImage(baseBuf, x1, y1, rw, rh, x1, y1, rw, rh);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = c.state.opacity;
      ctx.drawImage(maskBuf, x1, y1, rw, rh, x1, y1, rw, rh);
      ctx.restore();
    };

    const beginStroke = (c, pt, modeName) => {
      const layer = c.getActiveLayer();
      if (!layer || !layer.visible) {
        c.toast('選択中のレイヤーが非表示です');
        return;
      }

      const isEraser = modeName === 'eraser';
      const isOpaque = c.state.opacity >= 0.99;
      activeMode = modeName;
      activeLayer = layer;
      pts = [pt];

      // 描画戦略の選択（全画面毎フレームコピーを完全排除）
      if (isEraser) {
        strokeStrategy = isOpaque ? 'direct' : 'partial-erase';
      } else {
        strokeStrategy = (isOpaque && brushMode === 'pen') ? 'direct' : 'temp';
      }

      // 2本指ピンチ時の巻き戻し用に描き始めの1回だけ退避（GPU間コピーで超高速）
      if (strokeStrategy === 'direct' || strokeStrategy === 'partial-erase') {
        baseBuf = ensureBuf(baseBuf, c.docW, c.docH);
        const bctx = baseBuf.getContext('2d');
        bctx.clearRect(0, 0, c.docW, c.docH);
        bctx.drawImage(layer.canvas, 0, 0);
      }

      const sz = getStrokeSize(c, pt, isEraser);

      if (strokeStrategy === 'direct') {
        c._hasTempStroke = false;
        drawDot(
          layer.ctx, pt, sz,
          isEraser ? '#000' : c.state.color,
          'pen',
          isEraser ? 'destination-out' : 'source-over'
        );
      } else if (strokeStrategy === 'temp') {
        c.tempCtx.clearRect(0, 0, c.docW, c.docH);
        c._hasTempStroke = true;
        c._tempAlpha = brushMode === 'marker' ? Math.min(c.state.opacity, 0.5) : c.state.opacity;
        drawDot(c.tempCtx, pt, sz, c.state.color, brushMode, 'source-over');
      } else if (strokeStrategy === 'partial-erase') {
        c._hasTempStroke = false;
        maskBuf = ensureBuf(maskBuf, c.docW, c.docH);
        const mctx = maskBuf.getContext('2d');
        mctx.clearRect(0, 0, c.docW, c.docH);
        drawDot(mctx, pt, sz, '#000', 'pen', 'source-over');
        compositePartialErase(c, pt, pt, sz);
      }

      c.render();
    };

    const moveStroke = (c, pt, modeName) => {
      if (activeMode !== modeName) return;
      if (!pts.length) { beginStroke(c, pt, modeName); return; }

      const isEraser = modeName === 'eraser';
      const prev = pts[pts.length - 1];
      pts.push(pt);
      const sz = getStrokeSize(c, pt, isEraser);

      if (strokeStrategy === 'direct') {
        drawSeg(
          activeLayer.ctx, prev, pt, sz,
          isEraser ? '#000' : c.state.color,
          'pen',
          isEraser ? 'destination-out' : 'source-over'
        );
      } else if (strokeStrategy === 'temp') {
        drawSeg(c.tempCtx, prev, pt, sz, c.state.color, brushMode, 'source-over');
      } else if (strokeStrategy === 'partial-erase') {
        const mctx = maskBuf.getContext('2d');
        drawSeg(mctx, prev, pt, sz, '#000', 'pen', 'source-over');
        compositePartialErase(c, prev, pt, sz);
      }

      c.render();
    };

    const endStroke = (c, modeName) => {
      if (activeMode !== modeName) return;
      const strat = strokeStrategy;
      const layer = activeLayer;

      activeMode = null;
      strokeStrategy = null;
      activeLayer = null;
      pts = [];

      if (strat === 'temp' && layer && layer.visible) {
        layer.ctx.save();
        layer.ctx.globalCompositeOperation = 'source-over';
        layer.ctx.globalAlpha = c._tempAlpha != null ? c._tempAlpha : c.state.opacity;
        layer.ctx.drawImage(c.tempCanvas, 0, 0);
        layer.ctx.restore();
        c.tempCtx.clearRect(0, 0, c.docW, c.docH);
      }

      c._hasTempStroke = false;
      c._tempAlpha = null;
      c.pushHistory(true);
      c.render();
    };

    // 2本指ピンチ開始時は描きかけを即キャンセル
    core.stage.addEventListener('pointerdown', e => {
      if (!e.isPrimary && activeMode) {
        if ((strokeStrategy === 'direct' || strokeStrategy === 'partial-erase') && activeLayer && baseBuf) {
          const ctx = activeLayer.ctx;
          ctx.save();
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = 1;
          ctx.clearRect(0, 0, core.docW, core.docH);
          ctx.drawImage(baseBuf, 0, 0);
          ctx.restore();
        }
        core.tempCtx.clearRect(0, 0, core.docW, core.docH);
        core._hasTempStroke = false;
        core._tempAlpha = null;
        activeMode = null;
        strokeStrategy = null;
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
