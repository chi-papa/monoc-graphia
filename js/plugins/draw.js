(() => {
  'use strict';

  const MG = (window.MonocGraphia = window.MonocGraphia || { plugins: {} });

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
    let pts = [];
    let isDrawingPen = false;

    // リアルタイム消しゴム用オフスクリーンバッファ
    let isErasing = false;
    let eraserBase = null;
    let eraserMask = null;
    let eraserLayer = null;

    const getBrushSize = (c, pt) => {
      const p = (typeof pt.pressure === 'number' && pt.pressure > 0 && pt.pressure <= 1) ? pt.pressure : 0.5;
      return Math.max(1, (c.state.size || 6) * (0.5 + p));
    };

    const drawDot = (ctx, pt, sz, color) => {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, sz / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    const drawLine = (ctx, a, b, sz, color) => {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.strokeStyle = color;
      ctx.lineWidth = sz;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();
    };

    const ensureBuffer = (buf, w, h) => {
      if (!buf) buf = document.createElement('canvas');
      if (buf.width !== w || buf.height !== h) {
        buf.width = w;
        buf.height = h;
      }
      return buf;
    };

    const applyEraser = (c) => {
      if (!eraserLayer || !eraserBase || !eraserMask) return;
      const ctx = eraserLayer.ctx;
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, c.docW, c.docH);
      ctx.drawImage(eraserBase, 0, 0);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = c.state.opacity;
      ctx.drawImage(eraserMask, 0, 0);
      ctx.restore();
    };

    // 2本指ピンチに移行したとき、途中の消しゴム操作を安全に元へ戻す
    core.stage.addEventListener('pointerdown', e => {
      if (!e.isPrimary && isErasing && eraserLayer && eraserBase) {
        const ctx = eraserLayer.ctx;
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        ctx.clearRect(0, 0, core.docW, core.docH);
        ctx.drawImage(eraserBase, 0, 0);
        ctx.restore();
        isErasing = false;
        pts = [];
        core.render();
      }
    }, true);

    /* --- ペン（ブラシ） --- */
    core.registerTool({
      id: 'pen',
      label: 'ペン',
      icon: '✎',
      shortcut: 'b',
      useMiddleware: true,
      onDown(c, pt) {
        const layer = c.getActiveLayer();
        if (!layer || !layer.visible) {
          c.toast('選択中のレイヤーが非表示です');
          return;
        }
        isDrawingPen = true;
        pts = [pt];
        c.tempCtx.clearRect(0, 0, c.docW, c.docH);
        drawDot(c.tempCtx, pt, getBrushSize(c, pt), c.state.color);
        c.render();
      },
      onMove(c, pt) {
        if (!isDrawingPen) return;
        if (!pts.length) { this.onDown(c, pt); return; }
        const prev = pts[pts.length - 1];
        pts.push(pt);
        drawLine(c.tempCtx, prev, pt, getBrushSize(c, pt), c.state.color);
        c.render();
      },
      onUp(c) {
        if (!isDrawingPen) return;
        isDrawingPen = false;
        pts = [];
        c.commitStroke('source-over');
      }
    });

    /* --- 消しゴム（リアルタイム消去） --- */
    core.registerTool({
      id: 'eraser',
      label: '消しゴム',
      icon: '⌫',
      shortcut: 'e',
      useMiddleware: true,
      onDown(c, pt) {
        const layer = c.getActiveLayer();
        if (!layer || !layer.visible) {
          c.toast('選択中のレイヤーが非表示です');
          return;
        }
        isErasing = true;
        eraserLayer = layer;
        pts = [pt];

        eraserBase = ensureBuffer(eraserBase, c.docW, c.docH);
        eraserMask = ensureBuffer(eraserMask, c.docW, c.docH);

        const bctx = eraserBase.getContext('2d');
        bctx.clearRect(0, 0, c.docW, c.docH);
        bctx.drawImage(layer.canvas, 0, 0);

        const mctx = eraserMask.getContext('2d');
        mctx.clearRect(0, 0, c.docW, c.docH);
        drawDot(mctx, pt, getBrushSize(c, pt), '#000');

        applyEraser(c);
        c.render();
      },
      onMove(c, pt) {
        if (!isErasing) return;
        if (!pts.length) { this.onDown(c, pt); return; }
        const prev = pts[pts.length - 1];
        pts.push(pt);
        const mctx = eraserMask.getContext('2d');
        drawLine(mctx, prev, pt, getBrushSize(c, pt), '#000');
        applyEraser(c);
        c.render();
      },
      onUp(c) {
        if (!isErasing) return;
        isErasing = false;
        pts = [];
        eraserLayer = null;
        c.pushHistory(true);
        c.render();
      }
    });
  };
})();
