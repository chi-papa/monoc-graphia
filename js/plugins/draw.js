(() => {
  'use strict';

  const MG = (window.MonocGraphia = window.MonocGraphia || { plugins: {} });

  MG.plugins.StabilizerPlugin = function StabilizerPlugin(core) {
    let last = null;
    core.stage.addEventListener('pointerdown', () => { last = null; }, true);

    core.useInput((pt, state) => {
      const s = state.stabilizer || 0;
      if (!last || s <= 0) {
        last = { x: pt.x, y: pt.y };
        return pt;
      }
      const k = 1 - Math.min(0.88, s);
      const nx = last.x + (pt.x - last.x) * k;
      const ny = last.y + (pt.y - last.y) * k;
      last = { x: nx, y: ny };
      return Object.assign({}, pt, { x: nx, y: ny });
    });
  };

  MG.plugins.DrawToolsPlugin = function DrawToolsPlugin(core) {
    let pts = [];

    const drawSegment = (ctx, a, b, size, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    };

    const makeBrush = (id, label, icon, shortcut, composite, isEraser = false) => ({
      id, label, icon, shortcut, useMiddleware: true,
      onDown(c, pt) {
        pts = [pt];
        const ctx = c.tempCtx;
        ctx.clearRect(0, 0, c.docW, c.docH);
        const sz = Math.max(1, c.state.size * (0.5 + pt.pressure));
        ctx.fillStyle = isEraser ? '#000' : c.state.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, sz / 2, 0, Math.PI * 2);
        ctx.fill();
        c.render();
      },
      onMove(c, pt) {
        const prev = pts[pts.length - 1];
        pts.push(pt);
        const sz = Math.max(1, c.state.size * (0.5 + pt.pressure));
        drawSegment(c.tempCtx, prev, pt, sz, isEraser ? '#000' : c.state.color);
        c.render();
      },
      onUp(c) {
        pts = [];
        c.commitStroke(composite);
      }
    });

    core.registerTool(makeBrush('pen', 'ペン', '✎', 'b', 'source-over', false));
    core.registerTool(makeBrush('eraser', '消しゴム', '⌫', 'e', 'destination-out', true));
  };
})();
