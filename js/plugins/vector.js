(() => {
  'use strict';

  const MG = (window.MonocGraphia = window.MonocGraphia || { plugins: {} });

  MG.plugins.VectorShapePlugin = function VectorShapePlugin(core) {
    let start = null;
    let draft = null;

    core.registerTool({
      id: 'shape', label: 'シェイプ', icon: '◇', shortcut: 'u',
      onDown(c, pt) {
        start = pt;
        draft = {
          type: c.state.shapeType,
          x: pt.x, y: pt.y, w: 1, h: 1, rot: 0,
          fill: c.state.fillColor,
          stroke: c.state.strokeColor,
          strokeWidth: c.state.strokeWidth,
          radius: 0,
          opacity: c.state.opacity,
          visible: true
        };
        c.previewFn = ctx => { if (draft) c.drawVectorShape(ctx, draft); };
        c.render();
      },
      onMove(c, pt) {
        if (!start || !draft) return;
        let dx = pt.x - start.x;
        let dy = pt.y - start.y;
        if (draft.type === 'line') {
          const len = Math.hypot(dx, dy);
          let ang = Math.atan2(dy, dx);
          if (pt.shift) ang = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
          draft.x = start.x + (Math.cos(ang) * len) / 2;
          draft.y = start.y + (Math.sin(ang) * len) / 2;
          draft.w = Math.max(4, len);
          draft.h = Math.max(8, draft.strokeWidth * 2);
          draft.rot = ang;
        } else {
          if (pt.shift) {
            const m = Math.max(Math.abs(dx), Math.abs(dy));
            dx = Math.sign(dx || 1) * m;
            dy = Math.sign(dy || 1) * m;
          }
          draft.x = start.x + dx / 2;
          draft.y = start.y + dy / 2;
          draft.w = Math.max(4, Math.abs(dx));
          draft.h = Math.max(4, Math.abs(dy));
        }
        c.render();
      },
      onUp(c) {
        c.previewFn = null;
        if (draft && (draft.w > 4 || draft.h > 4)) {
          c.addVector(draft, true);
          c.selectTool('select');
        }
        start = null;
        draft = null;
        c.render();
      }
    });

    /* --- シェイプ種類クイック切替バー（◇ツール選択時） --- */
    const shapeBar = document.createElement('div');
    shapeBar.className = 'mg-float-bar';
    shapeBar.id = 'mg-shape-quickbar';
    shapeBar.innerHTML = `
      <button class="mg-qbtn active" data-st="rect">□ 四角</button>
      <button class="mg-qbtn" data-st="tri">△ 三角</button>
      <button class="mg-qbtn" data-st="circle">〇 円</button>
      <button class="mg-qbtn" data-st="line">／ 線</button>
      <button class="mg-qbtn" data-st="star">☆ 星</button>
    `;
    ['pointerdown', 'pointermove', 'pointerup', 'click', 'touchstart'].forEach(ev => {
      shapeBar.addEventListener(ev, e => e.stopPropagation());
    });
    core.stage.appendChild(shapeBar);

    shapeBar.querySelectorAll('[data-st]').forEach(btn => {
      btn.onclick = () => core.setState({ shapeType: btn.dataset.st });
    });

    const syncShapeBar = () => {
      const show = core.state.toolId === 'shape';
      shapeBar.classList.toggle('show', show);
      shapeBar.querySelectorAll('[data-st]').forEach(b => {
        b.classList.toggle('active', b.dataset.st === core.state.shapeType);
      });
    };
    core.on('state:change', syncShapeBar);
    syncShapeBar();
  };

  MG.plugins.SelectPlugin = function SelectPlugin(core) {
    let mode = null;
    let orig = null;
    let startPt = null;
    let handle = null;
    let changed = false;

    const toLocal = (v, x, y) => {
      const dx = x - v.x;
      const dy = y - v.y;
      const cos = Math.cos(-(v.rot || 0));
      const sin = Math.sin(-(v.rot || 0));
      return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
    };

    const toWorld = (v, lx, ly) => {
      const cos = Math.cos(v.rot || 0);
      const sin = Math.sin(v.rot || 0);
      return { x: v.x + lx * cos - ly * sin, y: v.y + lx * sin + ly * cos };
    };

    const getHandles = v => {
      const hw = v.w / 2;
      const hh = v.h / 2;
      const pts = [
        { id: 'nw', lx: -hw, ly: -hh }, { id: 'n', lx: 0, ly: -hh }, { id: 'ne', lx: hw, ly: -hh },
        { id: 'e',  lx: hw,  ly: 0   }, { id: 'se', lx: hw, ly: hh }, { id: 's', lx: 0, ly: hh },
        { id: 'sw', lx: -hw, ly: hh  }, { id: 'w', lx: -hw, ly: 0  }
      ];
      pts.push({ id: 'rot', lx: 0, ly: -(hh + 28 / core.view.scale) });
      return pts.map(h => {
        const w = toWorld(v, h.lx, h.ly);
        const s = core.docToScreen(w.x, w.y);
        return Object.assign(h, { wx: w.x, wy: w.y, sx: s.x, sy: s.y });
      });
    };

    const hitTestVector = (x, y, isTouch) => {
      for (let i = core.vectors.length - 1; i >= 0; i--) {
        const v = core.vectors[i];
        if (!v.visible) continue;
        const l = toLocal(v, x, y);
        const pad = (isTouch ? 18 : Math.max(6, (v.strokeWidth || 0) / 2)) / core.view.scale;
        if (Math.abs(l.x) <= v.w / 2 + pad && Math.abs(l.y) <= v.h / 2 + pad) return v;
      }
      return null;
    };

    const deleteSelected = () => {
      const v = core.getSelectedVector();
      if (!v) return;
      core.vectors = core.vectors.filter(o => o.id !== v.id);
      core.setState({ selectedVectorId: null });
      core.pushHistory(true);
      core.emit('doc:change');
      core.toast('シェイプを削除しました');
    };

    const duplicateSelected = () => {
      const v = core.getSelectedVector();
      if (!v) return;
      const copy = Object.assign({}, v, { x: v.x + 24, y: v.y + 24 });
      delete copy.id;
      core.addVector(copy, true);
    };

    core.registerTool({
      id: 'select', label: '選択 / 変形', icon: '↖', shortcut: 'v',
      onDown(c, pt) {
        changed = false;
        const isTouch = pt.pointerType === 'touch';
        const hitRadius = isTouch ? 20 : 10;
        const sel = c.getSelectedVector();
        if (sel) {
          const hitH = getHandles(sel).find(h => Math.hypot(h.sx - pt.sx, h.sy - pt.sy) <= hitRadius);
          if (hitH) {
            mode = hitH.id === 'rot' ? 'rotate' : 'resize';
            handle = hitH.id;
            orig = Object.assign({}, sel);
            startPt = pt;
            return;
          }
        }
        const hit = hitTestVector(pt.x, pt.y, isTouch);
        if (hit) {
          c.setState({ selectedVectorId: hit.id });
          mode = 'move';
          orig = Object.assign({}, hit);
          startPt = pt;
        } else {
          c.setState({ selectedVectorId: null });
          mode = null;
        }
      },
      onMove(c, pt) {
        const v = c.getSelectedVector();
        if (!v || !mode || !orig) return;
        changed = true;
        if (mode === 'move') {
          v.x = orig.x + (pt.x - startPt.x);
          v.y = orig.y + (pt.y - startPt.y);
        } else if (mode === 'rotate') {
          let ang = Math.atan2(pt.y - v.y, pt.x - v.x) + Math.PI / 2;
          if (pt.shift) ang = Math.round(ang / (Math.PI / 12)) * (Math.PI / 12);
          v.rot = ang;
        } else if (mode === 'resize') {
          const l = toLocal(orig, pt.x, pt.y);
          let left = -orig.w / 2, right = orig.w / 2, top = -orig.h / 2, bottom = orig.h / 2;
          if (handle.includes('w')) left = Math.min(right - 8, l.x);
          if (handle.includes('e')) right = Math.max(left + 8, l.x);
          if (handle.includes('n')) top = Math.min(bottom - 8, l.y);
          if (handle.includes('s')) bottom = Math.max(top + 8, l.y);
          const centerW = toWorld(orig, (left + right) / 2, (top + bottom) / 2);
          v.x = centerW.x;
          v.y = centerW.y;
          v.w = right - left;
          v.h = bottom - top;
        }
        c.emit('state:change', c.state);
        c.render();
      },
      onUp(c) {
        if (changed) c.pushHistory(true);
        mode = null; orig = null; handle = null; changed = false;
      }
    });

    /* --- シェイプ選択時のスマホ向けクイック操作バー（削除・複製・前後・焼込） --- */
    const selBar = document.createElement('div');
    selBar.className = 'mg-float-bar';
    selBar.id = 'mg-select-quickbar';
    selBar.innerHTML = `
      <button class="mg-qbtn" id="mg-q-dup">複製</button>
      <button class="mg-qbtn" id="mg-q-front">前面</button>
      <button class="mg-qbtn" id="mg-q-back">背面</button>
      <button class="mg-qbtn" id="mg-q-raster" title="手描きレイヤーに結合して消しゴムで消せるようにする">焼込</button>
      <div class="mg-qsep"></div>
      <button class="mg-qbtn danger" id="mg-q-del">🗑 削除</button>
    `;
    ['pointerdown', 'pointermove', 'pointerup', 'click', 'touchstart'].forEach(ev => {
      selBar.addEventListener(ev, e => e.stopPropagation());
    });
    core.stage.appendChild(selBar);

    selBar.querySelector('#mg-q-dup').onclick = duplicateSelected;
    selBar.querySelector('#mg-q-front').onclick = () => {
      const v = core.getSelectedVector(); if (!v) return;
      core.vectors = core.vectors.filter(o => o.id !== v.id);
      core.vectors.push(v);
      core.pushHistory(true); core.emit('doc:change'); core.render();
    };
    selBar.querySelector('#mg-q-back').onclick = () => {
      const v = core.getSelectedVector(); if (!v) return;
      core.vectors = core.vectors.filter(o => o.id !== v.id);
      core.vectors.unshift(v);
      core.pushHistory(true); core.emit('doc:change'); core.render();
    };
    selBar.querySelector('#mg-q-raster').onclick = () => {
      const v = core.getSelectedVector(); if (v) core.rasterizeVector(v.id);
    };
    selBar.querySelector('#mg-q-del').onclick = deleteSelected;

    const syncSelBar = () => {
      const v = core.getSelectedVector();
      const show = !!v && core.state.toolId === 'select';
      selBar.classList.toggle('show', show);
    };
    core.on('state:change', syncSelBar);
    core.on('doc:change', syncSelBar);
    syncSelBar();

    core.on('render:overlay', ctx => {
      const v = core.getSelectedVector();
      if (!v || !v.visible) return;
      const hs = getHandles(v);
      const corners = ['nw', 'ne', 'se', 'sw'].map(id => hs.find(h => h.id === id));
      const topMid = hs.find(h => h.id === 'n');
      const rotH = hs.find(h => h.id === 'rot');
      const isMobile = window.innerWidth <= 820;
      const sz = isMobile ? 6 : 4;

      ctx.save();
      ctx.strokeStyle = '#4D8DFF';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(corners[0].sx, corners[0].sy);
      corners.slice(1).forEach(p => ctx.lineTo(p.sx, p.sy));
      ctx.closePath();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(topMid.sx, topMid.sy);
      ctx.lineTo(rotH.sx, rotH.sy);
      ctx.stroke();

      for (const h of hs) {
        ctx.beginPath();
        ctx.fillStyle = '#181A1E';
        ctx.strokeStyle = '#4D8DFF';
        ctx.lineWidth = 1.6;
        if (h.id === 'rot') ctx.arc(h.sx, h.sy, sz + 1, 0, Math.PI * 2);
        else ctx.rect(h.sx - sz, h.sy - sz, sz * 2, sz * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    });

    core.on('keydown', e => {
      const v = core.getSelectedVector();
      if (!v) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteSelected();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicateSelected();
      } else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        if (e.key === 'ArrowUp') v.y -= step;
        if (e.key === 'ArrowDown') v.y += step;
        if (e.key === 'ArrowLeft') v.x -= step;
        if (e.key === 'ArrowRight') v.x += step;
        core.pushHistory(true);
        core.render();
      }
    });
  };

  MG.plugins.UtilityToolsPlugin = function UtilityToolsPlugin(core) {
    const hexToRgba = (hex, a = 255) => {
      const n = parseInt(hex.slice(1), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
    };

    core.registerTool({
      id: 'fill', label: '塗りつぶし', icon: '▤', shortcut: 'g',
      onDown(c, pt) {
        const layer = c.getActiveLayer();
        if (!layer || !layer.visible) return;
        const sx = Math.floor(pt.x), sy = Math.floor(pt.y);
        if (sx < 0 || sy < 0 || sx >= c.docW || sy >= c.docH) return;
        const img = layer.ctx.getImageData(0, 0, c.docW, c.docH);
        const d = img.data, w = c.docW, h = c.docH;
        const sp = (sy * w + sx) * 4;
        const sr = d[sp], sg = d[sp + 1], sb = d[sp + 2], sa = d[sp + 3];
        const [fr, fg, fb, fa] = hexToRgba(c.state.color, Math.round(c.state.opacity * 255));
        if (sr === fr && sg === fg && sb === fb && sa === fa) return;

        const match = i => Math.abs(d[i] - sr) <= 24 && Math.abs(d[i + 1] - sg) <= 24 && Math.abs(d[i + 2] - sb) <= 24 && Math.abs(d[i + 3] - sa) <= 24;
        const visited = new Uint8Array(w * h);
        const stack = [sx, sy];
        while (stack.length) {
          const y = stack.pop(), x = stack.pop();
          const idx = y * w + x;
          if (x < 0 || x >= w || y < 0 || y >= h || visited[idx]) continue;
          const p = idx * 4;
          if (!match(p)) continue;
          visited[idx] = 1;
          d[p] = fr; d[p + 1] = fg; d[p + 2] = fb; d[p + 3] = fa;
          stack.push(x + 1, y, x - 1, y, x, y + 1, x, y - 1);
        }
        layer.ctx.putImageData(img, 0, 0);
        c.pushHistory(true);
        c.render();
      }
    });

    core.registerTool({
      id: 'eyedropper', label: 'スポイト (Alt+Click)', icon: '💧', shortcut: 'i',
      onDown(c, pt) {
        const x = Math.floor(pt.x), y = Math.floor(pt.y);
        if (x < 0 || y < 0 || x >= c.docW || y >= c.docH) return;
        const flat = c.composeFlatCanvas();
        const px = flat.getContext('2d').getImageData(x, y, 1, 1).data;
        const hex = '#' + [px[0], px[1], px[2]].map(v => v.toString(16).padStart(2, '0')).join('');
        c.setState({ color: hex, fillColor: hex });
        c.toast(`色を取得: ${hex.toUpperCase()}`);
      }
    });

    core.registerTool({ id: 'hand', label: '手のひら (Space)', icon: '✋', shortcut: 'h' });
  };
})();
