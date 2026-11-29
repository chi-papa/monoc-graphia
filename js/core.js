(() => {
  'use strict';

  const MG = (window.MonocGraphia = window.MonocGraphia || { plugins: {} });

  class PaintKernel {
    constructor(width = 1280, height = 800) {
      this.docW = width;
      this.docH = height;
      this.viewport = document.getElementById('viewport');
      this.vctx = this.viewport.getContext('2d');
      this.stage = document.getElementById('stage');

      this.tempCanvas = this._makeCanvas(width, height);
      this.tempCtx = this.tempCanvas.getContext('2d');

      this.layers = [];
      this.vectors = [];
      this.tools = new Map();
      this.inputMiddlewares = [];
      this.listeners = new Map();

      this.history = [];
      this.historyIndex = -1;
      this.maxHistory = 25;

      this.view = { x: 0, y: 0, scale: 1 };
      this.pointer = { down: false, x: 0, y: 0, space: false, alt: false, shift: false };
      this.previewFn = null;

      this.state = {
        toolId: 'pen',
        color: '#111111',
        fillColor: '#4D8DFF',
        strokeColor: '#111111',
        strokeWidth: 3,
        size: 6,
        opacity: 1,
        stabilizer: 0.35,
        shapeType: 'rect',
        activeLayerId: null,
        selectedVectorId: null,
        dirty: false,
        fileName: '無題.mgraph',
        fileHandle: null,
        bgColor: '#FFFFFF'
      };

      this._initDocument(width, height, false);
      this._bindTitleEditor();
      this._bindCoreEvents();
      this._resizeViewport();
      this.fitView();
    }

    static getRecommendedSize() {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (vw <= 820) {
        return vh >= vw ? { w: 1080, h: 1440 } : { w: 1200, h: 900 };
      }
      return { w: 1280, h: 800 };
    }

    _makeCanvas(w, h) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    }

    /* --- Plugin API --- */
    use(plugin) {
      if (typeof plugin === 'function') plugin(this);
    }

    registerTool(tool) {
      this.tools.set(tool.id, tool);
      const btn = document.createElement('button');
      btn.className = 'tool-btn';
      btn.dataset.tool = tool.id;
      btn.title = `${tool.label}${tool.shortcut ? ` (${tool.shortcut.toUpperCase()})` : ''}`;
      btn.innerHTML = tool.icon;
      btn.onclick = () => this.selectTool(tool.id);
      document.getElementById('toolbar').appendChild(btn);
      this.emit('tools:change');
    }

    useInput(fn) {
      this.inputMiddlewares.push(fn);
    }

    mountSlot(slotId, el) {
      document.getElementById(slotId).appendChild(el);
    }

    on(event, fn) {
      if (!this.listeners.has(event)) this.listeners.set(event, []);
      this.listeners.get(event).push(fn);
    }

    emit(event, data) {
      (this.listeners.get(event) || []).forEach(fn => fn(data));
    }

    setState(patch, silent = false) {
      Object.assign(this.state, patch);
      if (!silent) this.emit('state:change', this.state);
      this.render();
    }

    selectTool(id) {
      if (!this.tools.has(id)) return;
      this.state.toolId = id;
      document.querySelectorAll('.tool-btn').forEach(b => b.classList.toggle('active', b.dataset.tool === id));
      this.emit('state:change', this.state);
      this.render();
    }

    toast(msg) {
      const el = document.getElementById('toast');
      el.textContent = msg;
      el.classList.add('show');
      clearTimeout(this._toastTimer);
      this._toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
    }

    /* --- Inline Title Editor --- */
    setTitle(rawName) {
      const trimmed = (rawName || '').trim().replace(/[\\/:*?"<>|]/g, '_');
      const base = trimmed ? trimmed.replace(/\.mgraph$/i, '') : '無題';
      const nextFileName = base + '.mgraph';
      if (this.state.fileName !== nextFileName) {
        this.state.fileName = nextFileName;
        this.state.fileHandle = null; // 名前を変えたので次回保存は新しいファイル名で保存
      }
      this.setDirty(this.state.dirty);
    }

    _bindTitleEditor() {
      const box = document.getElementById('file-status');
      if (!box) return;

      const openEditor = () => {
        if (box.querySelector('input')) return;
        const currentBase = this.state.fileName.replace(/\.mgraph$/i, '');
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'file-title-input';
        input.value = currentBase;
        input.placeholder = '作品タイトル';

        box.style.display = 'none';
        box.parentNode.insertBefore(input, box.nextSibling);
        input.focus();
        input.select();

        let done = false;
        const finish = commit => {
          if (done) return;
          done = true;
          if (commit) {
            this.setTitle(input.value);
            this.toast(`タイトルを変更: ${this.state.fileName}`);
          }
          input.remove();
          box.style.display = '';
        };

        input.addEventListener('keydown', e => {
          if (e.key === 'Enter') { e.preventDefault(); finish(true); }
          else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
        });
        input.addEventListener('blur', () => finish(true));
      };

      box.addEventListener('click', openEditor);
      box.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openEditor(); }
      });
    }

    /* --- Document & Layers --- */
    _initDocument(w, h, markDirty = false) {
      this.docW = w;
      this.docH = h;
      this.tempCanvas.width = w;
      this.tempCanvas.height = h;
      this.layers = [];
      this.vectors = [];
      this.state.selectedVectorId = null;
      this.addLayer('レイヤー 1', false);
      this.history = [];
      this.historyIndex = -1;
      this.pushHistory(false);
      this.setDirty(markDirty);
      this.emit('doc:change');
      this.render();
    }

    changeCanvasSize(w, h) {
      if (this.docW === w && this.docH === h) return;
      const dx = Math.round((w - this.docW) / 2);
      const dy = Math.round((h - this.docH) / 2);
      this.docW = w;
      this.docH = h;
      this.tempCanvas.width = w;
      this.tempCanvas.height = h;

      this.layers = this.layers.map(l => {
        const c = this._makeCanvas(w, h);
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(l.canvas, dx, dy);
        return Object.assign({}, l, { canvas: c, ctx });
      });
      this.vectors.forEach(v => {
        v.x += dx;
        v.y += dy;
      });

      this.history = [];
      this.historyIndex = -1;
      this.pushHistory(true);
      this.fitView();
      this.emit('doc:change');
      this.emit('state:change', this.state);
      this.toast(`キャンバスサイズ: ${w} × ${h}`);
    }

    addLayer(name, record = true) {
      const id = 'L_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      const canvas = this._makeCanvas(this.docW, this.docH);
      const layer = {
        id,
        name: name || `レイヤー ${this.layers.length + 1}`,
        visible: true,
        opacity: 1,
        canvas,
        ctx: canvas.getContext('2d', { willReadFrequently: true })
      };
      this.layers.push(layer);
      this.state.activeLayerId = id;
      if (record) this.pushHistory(true);
      this.emit('doc:change');
      this.render();
      return layer;
    }

    getActiveLayer() {
      return this.layers.find(l => l.id === this.state.activeLayerId) || this.layers[0];
    }

    deleteLayer(id) {
      if (this.layers.length <= 1) return this.toast('最後のレイヤーは削除できません');
      const idx = this.layers.findIndex(l => l.id === id);
      if (idx < 0) return;
      this.layers.splice(idx, 1);
      if (this.state.activeLayerId === id) {
        this.state.activeLayerId = this.layers[Math.max(0, idx - 1)].id;
      }
      this.pushHistory(true);
      this.emit('doc:change');
      this.render();
    }

    commitStroke(composite = 'source-over') {
      const layer = this.getActiveLayer();
      if (!layer || !layer.visible) {
        this.tempCtx.clearRect(0, 0, this.docW, this.docH);
        return;
      }
      layer.ctx.save();
      layer.ctx.globalAlpha = this.state.opacity;
      layer.ctx.globalCompositeOperation = composite;
      layer.ctx.drawImage(this.tempCanvas, 0, 0);
      layer.ctx.restore();
      this.tempCtx.clearRect(0, 0, this.docW, this.docH);
      this.pushHistory(true);
      this.render();
    }

    /* --- Vector Objects --- */
    addVector(obj, select = true) {
      const v = Object.assign({
        id: 'V_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        type: 'rect',
        x: this.docW / 2,
        y: this.docH / 2,
        w: 160,
        h: 120,
        rot: 0,
        fill: this.state.fillColor,
        stroke: this.state.strokeColor,
        strokeWidth: this.state.strokeWidth,
        radius: 0,
        opacity: 1,
        visible: true
      }, obj);
      this.vectors.push(v);
      if (select) this.state.selectedVectorId = v.id;
      this.pushHistory(true);
      this.emit('doc:change');
      this.emit('state:change', this.state);
      this.render();
      return v;
    }

    getSelectedVector() {
      return this.vectors.find(v => v.id === this.state.selectedVectorId) || null;
    }

    drawVectorShape(ctx, v) {
      if (!v.visible) return;
      ctx.save();
      ctx.globalAlpha = v.opacity;
      ctx.translate(v.x, v.y);
      ctx.rotate(v.rot || 0);
      const hw = v.w / 2;
      const hh = v.h / 2;

      ctx.beginPath();
      if (v.type === 'rect') {
        const r = Math.min(v.radius || 0, Math.abs(hw), Math.abs(hh));
        if (r > 0 && ctx.roundRect) ctx.roundRect(-hw, -hh, v.w, v.h, r);
        else ctx.rect(-hw, -hh, v.w, v.h);
      } else if (v.type === 'circle') {
        ctx.ellipse(0, 0, Math.max(1, Math.abs(hw)), Math.max(1, Math.abs(hh)), 0, 0, Math.PI * 2);
      } else if (v.type === 'tri') {
        ctx.moveTo(0, -hh);
        ctx.lineTo(hw, hh);
        ctx.lineTo(-hw, hh);
        ctx.closePath();
      } else if (v.type === 'line') {
        ctx.moveTo(-hw, 0);
        ctx.lineTo(hw, 0);
      } else if (v.type === 'star') {
        const spikes = 5;
        for (let i = 0; i < spikes * 2; i++) {
          const rad = (i * Math.PI) / spikes - Math.PI / 2;
          const rx = i % 2 === 0 ? hw : hw * 0.44;
          const ry = i % 2 === 0 ? hh : hh * 0.44;
          const px = Math.cos(rad) * rx;
          const py = Math.sin(rad) * ry;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      }

      if (v.type !== 'line' && v.fill && v.fill !== 'none') {
        ctx.fillStyle = v.fill;
        ctx.fill();
      }
      if (v.stroke && v.stroke !== 'none' && v.strokeWidth > 0) {
        ctx.strokeStyle = v.stroke;
        ctx.lineWidth = v.strokeWidth;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
      }
      ctx.restore();
    }

    rasterizeVector(id) {
      const idx = this.vectors.findIndex(v => v.id === id);
      if (idx < 0) return;
      const v = this.vectors[idx];
      const layer = this.getActiveLayer();
      if (!layer) return;
      this.drawVectorShape(layer.ctx, v);
      this.vectors.splice(idx, 1);
      if (this.state.selectedVectorId === id) this.state.selectedVectorId = null;
      this.pushHistory(true);
      this.emit('doc:change');
      this.emit('state:change', this.state);
      this.render();
      this.toast('アクティブレイヤーにラスタライズしました');
    }

    /* --- History --- */
    pushHistory(markDirty = true) {
      const snap = {
        activeLayerId: this.state.activeLayerId,
        selectedVectorId: this.state.selectedVectorId,
        vectors: JSON.parse(JSON.stringify(this.vectors)),
        layers: this.layers.map(l => ({
          id: l.id, name: l.name, visible: l.visible, opacity: l.opacity,
          data: l.ctx.getImageData(0, 0, this.docW, this.docH)
        }))
      };
      this.history = this.history.slice(0, this.historyIndex + 1);
      this.history.push(snap);
      if (this.history.length > this.maxHistory) this.history.shift();
      this.historyIndex = this.history.length - 1;
      if (markDirty) this.setDirty(true);
      this.emit('history:change');
    }

    restoreHistory(index) {
      if (index < 0 || index >= this.history.length) return;
      const snap = this.history[index];
      this.historyIndex = index;
      this.layers = snap.layers.map(sl => {
        const c = this._makeCanvas(this.docW, this.docH);
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.putImageData(sl.data, 0, 0);
        return { id: sl.id, name: sl.name, visible: sl.visible, opacity: sl.opacity, canvas: c, ctx };
      });
      this.vectors = JSON.parse(JSON.stringify(snap.vectors));
      this.state.activeLayerId = snap.activeLayerId;
      this.state.selectedVectorId = snap.selectedVectorId;
      this.setDirty(true);
      this.emit('doc:change');
      this.emit('state:change', this.state);
      this.emit('history:change');
      this.render();
    }

    undo() { if (this.historyIndex > 0) this.restoreHistory(this.historyIndex - 1); }
    redo() { if (this.historyIndex < this.history.length - 1) this.restoreHistory(this.historyIndex + 1); }

    setDirty(flag) {
      this.state.dirty = flag;
      document.getElementById('dirty-dot').classList.toggle('show', flag);
      document.getElementById('file-name').textContent = this.state.fileName;
      const base = this.state.fileName.replace(/\.mgraph$/i, '');
      document.title = `${flag ? '● ' : ''}${base} - MONOC GRAPHIA`;
    }

    /* --- Viewport --- */
    _resizeViewport() {
      const r = this.stage.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      this.viewport.width = Math.max(1, Math.floor(r.width * dpr));
      this.viewport.height = Math.max(1, Math.floor(r.height * dpr));
      this.vctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.render();
    }

    fitView() {
      const r = this.stage.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      const pad = window.innerWidth <= 820 ? 12 : 44;
      const scale = Math.min((r.width - pad * 2) / this.docW, (r.height - pad * 2) / this.docH, 1.5);
      this.view.scale = Math.max(0.1, scale);
      this.view.x = (r.width - this.docW * this.view.scale) / 2;
      this.view.y = (r.height - this.docH * this.view.scale) / 2;
      this._updateStatus();
      this.render();
    }

    screenToDoc(sx, sy) {
      return {
        x: (sx - this.view.x) / this.view.scale,
        y: (sy - this.view.y) / this.view.scale
      };
    }

    docToScreen(dx, dy) {
      return {
        x: dx * this.view.scale + this.view.x,
        y: dy * this.view.scale + this.view.y
      };
    }

    _updateStatus(dx, dy) {
      document.getElementById('zoom-label').textContent = Math.round(this.view.scale * 100) + '%';
      if (dx !== undefined) {
        document.getElementById('coord-label').textContent = `${Math.round(dx)}, ${Math.round(dy)}`;
      }
    }

    /* --- Render --- */
    render() {
      const ctx = this.vctx;
      const r = this.stage.getBoundingClientRect();
      ctx.clearRect(0, 0, r.width, r.height);

      ctx.save();
      ctx.translate(this.view.x, this.view.y);
      ctx.scale(this.view.scale, this.view.scale);

      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 24 / this.view.scale;
      ctx.fillStyle = this.state.bgColor;
      ctx.fillRect(0, 0, this.docW, this.docH);
      ctx.shadowBlur = 0;

      ctx.beginPath();
      ctx.rect(0, 0, this.docW, this.docH);
      ctx.clip();

      for (const l of this.layers) {
        if (!l.visible) continue;
        ctx.save();
        ctx.globalAlpha = l.opacity;
        ctx.drawImage(l.canvas, 0, 0);
        ctx.restore();
        if (l.id === this.state.activeLayerId) {
          ctx.save();
          ctx.globalAlpha = this.state.opacity;
          ctx.drawImage(this.tempCanvas, 0, 0);
          ctx.restore();
        }
      }

      for (const v of this.vectors) this.drawVectorShape(ctx, v);
      if (this.previewFn) this.previewFn(ctx);

      ctx.restore();
      this.emit('render:overlay', ctx);
    }

    composeFlatCanvas() {
      const out = this._makeCanvas(this.docW, this.docH);
      const ctx = out.getContext('2d');
      ctx.fillStyle = this.state.bgColor;
      ctx.fillRect(0, 0, this.docW, this.docH);
      for (const l of this.layers) {
        if (!l.visible) continue;
        ctx.save();
        ctx.globalAlpha = l.opacity;
        ctx.drawImage(l.canvas, 0, 0);
        ctx.restore();
      }
      for (const v of this.vectors) this.drawVectorShape(ctx, v);
      return out;
    }

    /* --- Events (Desktop + Mobile Pinch Zoom & Pan) --- */
    _bindCoreEvents() {
      new ResizeObserver(() => this._resizeViewport()).observe(this.stage);

      let panning = false;
      let panStart = null;
      const activePointers = new Map();
      let pinch = null;
      let gestureLock = false;

      const getPt = (e, raw = false) => {
        const rect = this.stage.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const d = this.screenToDoc(sx, sy);
        let pt = {
          x: d.x, y: d.y, sx, sy,
          pointerType: e.pointerType || 'mouse',
          pressure: e.pressure > 0 ? e.pressure : 0.5,
          shift: e.shiftKey, alt: e.altKey, ctrl: e.ctrlKey || e.metaKey, button: e.button
        };
        if (!raw) for (const mw of this.inputMiddlewares) pt = mw(pt, this.state);
        return pt;
      };

      const startPinch = () => {
        const pts = Array.from(activePointers.values());
        if (pts.length < 2) return;
        const [a, b] = pts;
        const dist = Math.hypot(b.sx - a.sx, b.sy - a.sy) || 1;
        const midX = (a.sx + b.sx) / 2;
        const midY = (a.sy + b.sy) / 2;
        pinch = {
          dist,
          docMid: this.screenToDoc(midX, midY),
          scale: this.view.scale
        };
      };

      this.stage.addEventListener('pointerdown', e => {
        this.stage.setPointerCapture(e.pointerId);
        const pt = getPt(e, true);
        activePointers.set(e.pointerId, { sx: pt.sx, sy: pt.sy });

        if (activePointers.size >= 2) {
          if (this.pointer.down) {
            this.pointer.down = false;
            this.tempCtx.clearRect(0, 0, this.docW, this.docH);
            this.previewFn = null;
            this.render();
          }
          panning = false;
          gestureLock = true;
          startPinch();
          return;
        }

        if (gestureLock) return;

        if (this.pointer.space || e.button === 1 || this.state.toolId === 'hand') {
          panning = true;
          panStart = { sx: pt.sx, sy: pt.sy, vx: this.view.x, vy: this.view.y };
          return;
        }
        if (e.altKey && this.state.toolId !== 'eyedropper') {
          this.tools.get('eyedropper')?.onDown?.(this, pt);
          return;
        }
        this.pointer.down = true;
        const tool = this.tools.get(this.state.toolId);
        tool?.onDown?.(this, tool.useMiddleware ? getPt(e, false) : pt);
      });

      this.stage.addEventListener('pointermove', e => {
        const rawPt = getPt(e, true);
        if (activePointers.has(e.pointerId)) {
          activePointers.set(e.pointerId, { sx: rawPt.sx, sy: rawPt.sy });
        }

        if (pinch && activePointers.size >= 2) {
          const [a, b] = Array.from(activePointers.values());
          const dist = Math.hypot(b.sx - a.sx, b.sy - a.sy) || 1;
          const midX = (a.sx + b.sx) / 2;
          const midY = (a.sy + b.sy) / 2;
          const nextScale = Math.min(8, Math.max(0.1, pinch.scale * (dist / pinch.dist)));
          this.view.scale = nextScale;
          this.view.x = midX - pinch.docMid.x * nextScale;
          this.view.y = midY - pinch.docMid.y * nextScale;
          this._updateStatus();
          this.render();
          return;
        }

        this._updateStatus(rawPt.x, rawPt.y);

        if (panning && panStart) {
          this.view.x = panStart.vx + (rawPt.sx - panStart.sx);
          this.view.y = panStart.vy + (rawPt.sy - panStart.sy);
          this.render();
          return;
        }
        if (!this.pointer.down || gestureLock) return;
        const tool = this.tools.get(this.state.toolId);
        tool?.onMove?.(this, tool.useMiddleware ? getPt(e, false) : rawPt);
      });

      const endPointer = e => {
        activePointers.delete(e.pointerId);
        if (activePointers.size < 2) pinch = null;
        if (activePointers.size === 0) gestureLock = false;

        if (panning) { panning = false; panStart = null; return; }
        if (!this.pointer.down) return;
        this.pointer.down = false;
        const tool = this.tools.get(this.state.toolId);
        tool?.onUp?.(this, getPt(e, true));
      };
      this.stage.addEventListener('pointerup', endPointer);
      this.stage.addEventListener('pointercancel', endPointer);

      this.stage.addEventListener('wheel', e => {
        e.preventDefault();
        const rect = this.stage.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const before = this.screenToDoc(sx, sy);
        const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        this.view.scale = Math.min(8, Math.max(0.1, this.view.scale * factor));
        this.view.x = sx - before.x * this.view.scale;
        this.view.y = sy - before.y * this.view.scale;
        this._updateStatus(before.x, before.y);
        this.render();
      }, { passive: false });

      window.addEventListener('keydown', e => {
        if (['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
        if (e.code === 'Space') { this.pointer.space = true; this.stage.style.cursor = 'grab'; e.preventDefault(); }
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); this.undo(); return; }
        if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) { e.preventDefault(); this.redo(); return; }
        if (e.key === '[') { this.setState({ size: Math.max(1, this.state.size - 2) }); return; }
        if (e.key === ']') { this.setState({ size: Math.min(120, this.state.size + 2) }); return; }
        if (e.key === '0' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.fitView(); return; }
        if (e.key === 'Escape') { this.setState({ selectedVectorId: null }); return; }
        if (!e.ctrlKey && !e.metaKey) {
          for (const t of this.tools.values()) {
            if (t.shortcut && t.shortcut.toLowerCase() === e.key.toLowerCase()) { this.selectTool(t.id); break; }
          }
        }
        this.emit('keydown', e);
      });

      window.addEventListener('keyup', e => {
        if (e.code === 'Space') { this.pointer.space = false; this.stage.style.cursor = 'default'; }
      });
    }
  }

  MG.PaintKernel = PaintKernel;
})();
