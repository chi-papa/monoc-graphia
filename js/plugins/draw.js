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

    // 2) リサイズ時にサイズをキャッシュ＆過剰なDPRを最大2倍に抑えて負荷軽減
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
        -webkit-overflow-scrolling: touch;
      }
      .mg-float-bar.show { display: flex; }
      .mg-qbtn {
        padding: 6px 9px; border-radius: 6px; font-size: 12px;
        color: #EAECEF; background: #111214; border: 1px solid #2B2F36;
        flex-shrink: 0; cursor: pointer;
      }
      .mg-qbtn.active { background: rgba(77, 141, 255, 0.22); border-color: #4D8DFF; color: #fff; }
      .mg-qbtn.taper-btn { padding: 5px 7px; font-size: 11px; color: #8E95A2; }
      .mg-qbtn.taper-btn.active { color: #fff; background: rgba(77, 141, 255, 0.28); border-color: #4D8DFF; }
      .mg-qbtn.danger { color: #ff7a7a; border-color: rgba(224, 90, 90, 0.45); }
      .mg-qrange { width: 96px; accent-color: #4D8DFF; cursor: pointer; flex-shrink: 0; }
      .mg-qval { min-width: 36px; text-align: right; font-size: 11px; color: #EAECEF; font-variant-numeric: tabular-nums; flex-shrink: 0; }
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
   * 4. 高速ブラシ（入り・抜き対応）＆ 消しゴムプラグイン
   * ========================================================= */
  MG.plugins.DrawToolsPlugin = function DrawToolsPlugin(core) {
    const isTouchDevice = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
    if (isTouchDevice) core.maxHistory = 15;

    const preventStageTouch = e => {
      if (e.target && e.target.closest && e.target.closest('.mg-float-bar')) return;
      e.preventDefault();
    };
    core.stage.addEventListener('touchstart', preventStageTouch, { passive: false });
    core.stage.addEventListener('touchmove', preventStageTouch, { passive: false });
    core.stage.addEventListener('gesturestart', preventStageTouch, { passive: false });
    core.stage.addEventListener('gesturechange', preventStageTouch, { passive: false });

    const toolSizes = { pen: 14, eraser: 48 };
    let brushMode = 'gpen'; // 'pen' | 'gpen' | 'fude' | 'marker' | 'soft'
    let taperIn = true;     // 描き始めを細く
    let taperOut = true;    // 描き終わりを細く
    let currentTool = core.state.toolId;

    let pts = [];
    let smoothSpeed = 0;
    let totalDist = 0;
    let activeMode = null;     // 'pen' | 'eraser'
    let strokeStrategy = null; // 'direct' | 'temp' | 'taper' | 'partial-erase'
    let activeLayer = null;
    let baseBuf = null;
    let maskBuf = null;

    const isTaperMode = m => m === 'gpen' || m === 'fude';

    const ensureBuf = (buf, w, h) => {
      if (!buf) buf = document.createElement('canvas');
      if (buf.width !== w || buf.height !== h) {
        buf.width = w;
        buf.height = h;
      }
      return buf;
    };

    const getBaseSize = (c, isEraser) => Math.max(1, c.state.size || (isEraser ? 48 : 14));

    const getNormalStrokeSize = (c, pt, isEraser) => {
      const base = getBaseSize(c, isEraser);
      if (isEraser) return base;
      if (pt.pointerType === 'pen' && pt.pressure > 0 && pt.pressure <= 1) {
        return Math.max(1, base * (0.4 + pt.pressure * 0.9));
      }
      return base;
    };

    // 速度・筆圧から「入り・抜き」ブラシの素の太さを算出
    const calcDynamicSize = (base, pt, speed, mode) => {
      let factor = 1;
      if (pt.pointerType === 'pen' && pt.pressure > 0 && pt.pressure <= 1) {
        // Apple Pencil等の筆圧
        factor = mode === 'fude'
          ? (0.18 + Math.pow(pt.pressure, 1.1) * 1.25)
          : (0.28 + pt.pressure * 0.95);
      } else {
        // 指・マウス：ゆっくり描くと太く、速く払うと細く
        const norm = Math.min(1, speed / (mode === 'fude' ? 1.8 : 2.6));
        factor = mode === 'fude'
          ? (1.28 - norm * 0.88)
          : (1.06 - norm * 0.42);
      }
      return Math.max(0.8, base * factor);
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

    // 可変幅セグメント（太さ r0 -> r1 を滑らかな台形＋丸端で繋ぐ高速描画）
    const drawVariableSeg = (ctx, a, b, r0, r1, color) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      ctx.fillStyle = color;
      if (d < 0.01) {
        ctx.beginPath();
        ctx.arc(b.x, b.y, Math.max(0.4, r1), 0, Math.PI * 2);
        ctx.fill();
        return;
      }
      const nx = -dy / d;
      const ny = dx / d;
      ctx.beginPath();
      ctx.moveTo(a.x + nx * r0, a.y + ny * r0);
      ctx.lineTo(b.x + nx * r1, b.y + ny * r1);
      ctx.lineTo(b.x - nx * r1, b.y - ny * r1);
      ctx.lineTo(a.x - nx * r0, a.y - ny * r0);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.arc(b.x, b.y, Math.max(0.4, r1), 0, Math.PI * 2);
      ctx.fill();
    };

    // 描き終わり時にストローク全体へ綺麗な「入り・抜き」を適用して1本に清書
    const renderFullTaperStroke = (ctx, points, base, color, mode) => {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;

      if (points.length === 1) {
        const r = Math.max(0.8, (points[0].rawSize || base) * (taperIn ? 0.4 : 0.5));
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(points[0].x, points[0].y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      const len = points[points.length - 1].dist;
      const targetIn = Math.max(22, base * (mode === 'fude' ? 4.5 : 3.2));
      const targetOut = Math.max(28, base * (mode === 'fude' ? 6.0 : 4.2));
      const inDist = taperIn ? Math.min(targetIn, len * 0.45) : 0;
      const outDist = taperOut ? Math.min(targetOut, len * 0.5) : 0;

      const calcRadiusAt = p => {
        let scale = 1;
        if (inDist > 0 && p.dist < inDist) {
          const t = p.dist / inDist;
          // 滑らかに太くなるイージング（最小10%）
          scale *= 0.1 + 0.9 * (1 - Math.pow(1 - t, 1.8));
        }
        const rem = len - p.dist;
        if (outDist > 0 && rem < outDist) {
          const t = rem / outDist;
          // 先端に向かってスッと尖る抜き（最小5%）
          scale *= 0.05 + 0.95 * Math.pow(t, 1.45);
        }
        return Math.max(0.45, (p.rawSize * scale) / 2);
      };

      let prevR = calcRadiusAt(points[0]);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(points[0].x, points[0].y, prevR, 0, Math.PI * 2);
      ctx.fill();

      for (let i = 1; i < points.length; i++) {
        const curR = calcRadiusAt(points[i]);
        drawVariableSeg(ctx, points[i - 1], points[i], prevR, curR, color);
        prevR = curR;
      }

      // 抜きがONで勢いよく払ったときは、終端方向へわずかに細い払い先を添える
      if (taperOut && points.length >= 2 && len > 10) {
        const last = points[points.length - 1];
        const prev = points[Math.max(0, points.length - 3)];
        const dx = last.x - prev.x;
        const dy = last.y - prev.y;
        const d = Math.hypot(dx, dy);
        if (d > 1) {
          const tailLen = Math.min(base * (mode === 'fude' ? 1.4 : 0.9), d * 0.65);
          const tip = { x: last.x + (dx / d) * tailLen, y: last.y + (dy / d) * tailLen };
          drawVariableSeg(ctx, last, tip, prevR, 0.35, color);
        }
      }

      ctx.restore();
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
      smoothSpeed = 0;
      totalDist = 0;

      if (isEraser) {
        strokeStrategy = isOpaque ? 'direct' : 'partial-erase';
      } else if (isTaperMode(brushMode)) {
        strokeStrategy = 'taper';
      } else {
        strokeStrategy = (isOpaque && brushMode === 'pen') ? 'direct' : 'temp';
      }

      if (strokeStrategy === 'direct' || strokeStrategy === 'partial-erase') {
        baseBuf = ensureBuf(baseBuf, c.docW, c.docH);
        const bctx = baseBuf.getContext('2d');
        bctx.clearRect(0, 0, c.docW, c.docH);
        bctx.drawImage(layer.canvas, 0, 0);
      }

      if (strokeStrategy === 'taper') {
        const base = getBaseSize(c, false);
        const rawSize = calcDynamicSize(base, pt, 0, brushMode);
        const startR = Math.max(0.5, (rawSize * (taperIn ? 0.14 : 1)) / 2);
        const p0 = { x: pt.x, y: pt.y, t: performance.now(), dist: 0, rawSize, liveR: startR };
        pts = [p0];

        c.tempCtx.clearRect(0, 0, c.docW, c.docH);
        c._hasTempStroke = true;
        c._tempAlpha = c.state.opacity;
        c.tempCtx.save();
        c.tempCtx.globalCompositeOperation = 'source-over';
        c.tempCtx.globalAlpha = 1;
        c.tempCtx.fillStyle = c.state.color;
        c.tempCtx.beginPath();
        c.tempCtx.arc(p0.x, p0.y, startR, 0, Math.PI * 2);
        c.tempCtx.fill();
        c.tempCtx.restore();
      } else {
        pts = [pt];
        const sz = getNormalStrokeSize(c, pt, isEraser);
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
      }

      c.render();
    };

    const moveStroke = (c, pt, modeName) => {
      if (activeMode !== modeName) return;
      if (!pts.length) { beginStroke(c, pt, modeName); return; }

      const isEraser = modeName === 'eraser';
      const prev = pts[pts.length - 1];

      if (strokeStrategy === 'taper') {
        const now = performance.now();
        const segDist = Math.hypot(pt.x - prev.x, pt.y - prev.y);
        if (segDist < 0.8) return; // 微小な揺れを間引いて滑らかに

        const dt = Math.max(4, now - prev.t);
        const instSpeed = segDist / dt;
        smoothSpeed = smoothSpeed * 0.72 + instSpeed * 0.28;
        totalDist += segDist;

        const base = getBaseSize(c, false);
        const rawSize = calcDynamicSize(base, pt, smoothSpeed, brushMode);

        // 描画中も「入り」をリアルタイム反映
        const inTarget = Math.max(22, base * (brushMode === 'fude' ? 4.5 : 3.2));
        let liveScale = 1;
        if (taperIn && totalDist < inTarget) {
          const t = totalDist / inTarget;
          liveScale = 0.12 + 0.88 * (1 - Math.pow(1 - t, 1.8));
        }
        const liveR = Math.max(0.5, (rawSize * liveScale) / 2);

        const cur = { x: pt.x, y: pt.y, t: now, dist: totalDist, rawSize, liveR };
        pts.push(cur);

        c.tempCtx.save();
        c.tempCtx.globalCompositeOperation = 'source-over';
        c.tempCtx.globalAlpha = 1;
        drawVariableSeg(c.tempCtx, prev, cur, prev.liveR, cur.liveR, c.state.color);
        c.tempCtx.restore();
      } else {
        pts.push(pt);
        const sz = getNormalStrokeSize(c, pt, isEraser);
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
      }

      c.render();
    };

    const endStroke = (c, modeName) => {
      if (activeMode !== modeName) return;
      const strat = strokeStrategy;
      const layer = activeLayer;
      const strokePts = pts;

      activeMode = null;
      strokeStrategy = null;
      activeLayer = null;
      pts = [];

      if (strat === 'taper' && layer && layer.visible) {
        // 描き終わりに「入り・抜き」を綺麗に清書してからレイヤーへ焼き込み
        c.tempCtx.clearRect(0, 0, c.docW, c.docH);
        renderFullTaperStroke(c.tempCtx, strokePts, getBaseSize(c, false), c.state.color, brushMode);

        layer.ctx.save();
        layer.ctx.globalCompositeOperation = 'source-over';
        layer.ctx.globalAlpha = c.state.opacity;
        layer.ctx.drawImage(c.tempCanvas, 0, 0);
        layer.ctx.restore();
        c.tempCtx.clearRect(0, 0, c.docW, c.docH);
      } else if (strat === 'temp' && layer && layer.visible) {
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

    /* --- クイック操作バー（ブラシ種類・入り/抜き・太さ） --- */
    const bar = document.createElement('div');
    bar.className = 'mg-float-bar';
    bar.id = 'mg-draw-quickbar';
    bar.innerHTML = `
      <div id="mg-brush-modes" style="display:flex;gap:4px;">
        <button class="mg-qbtn active" data-bm="gpen" title="描き始め・終わりが細くなるペン">Gペン</button>
        <button class="mg-qbtn" data-bm="fude" title="強弱のある筆ペン">筆ペン</button>
        <button class="mg-qbtn" data-bm="pen" title="均一な太さの丸ペン">丸ペン</button>
        <button class="mg-qbtn" data-bm="marker" title="半透明マーカー">マーカー</button>
        <button class="mg-qbtn" data-bm="soft" title="やわらかいぼかし">ぼかし</button>
      </div>
      <div id="mg-taper-opts" style="display:flex;gap:3px;align-items:center;">
        <div class="mg-qsep"></div>
        <button class="mg-qbtn taper-btn active" id="mg-taper-in" title="描き始めを細くする">入</button>
        <button class="mg-qbtn taper-btn active" id="mg-taper-out" title="描き終わりを細くする">抜</button>
      </div>
      <div class="mg-qsep" id="mg-brush-sep"></div>
      <span style="font-size:11px;color:#8E95A2;flex-shrink:0;" id="mg-size-lbl">太さ</span>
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
    const taperBox = bar.querySelector('#mg-taper-opts');
    const btnIn = bar.querySelector('#mg-taper-in');
    const btnOut = bar.querySelector('#mg-taper-out');
    const sep = bar.querySelector('#mg-brush-sep');
    const sizeLbl = bar.querySelector('#mg-size-lbl');

    const updateModeUI = () => {
      bar.querySelectorAll('[data-bm]').forEach(b => b.classList.toggle('active', b.dataset.bm === brushMode));
      const showTaper = core.state.toolId === 'pen' && isTaperMode(brushMode);
      taperBox.style.display = showTaper ? 'flex' : 'none';
      btnIn.classList.toggle('active', taperIn);
      btnOut.classList.toggle('active', taperOut);
    };

    bar.querySelectorAll('[data-bm]').forEach(btn => {
      btn.onclick = () => {
        brushMode = btn.dataset.bm;
        updateModeUI();
      };
    });

    btnIn.onclick = () => {
      taperIn = !taperIn;
      updateModeUI();
      core.toast(`描き始めの細さ（入り）: ${taperIn ? 'ON' : 'OFF'}`);
    };
    btnOut.onclick = () => {
      taperOut = !taperOut;
      updateModeUI();
      core.toast(`描き終わりの細さ（抜き）: ${taperOut ? 'ON' : 'OFF'}`);
    };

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
      updateModeUI();
    };

    core.on('state:change', syncBar);
    core.setState({ size: toolSizes.pen });
  };
})();
