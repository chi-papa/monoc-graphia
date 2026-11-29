(() => {
  'use strict';

  const MG = (window.MonocGraphia = window.MonocGraphia || { plugins: {} });

  /* =========================================================
   * カラーホイール用スタイル自動注入（style.css の編集不要）
   * ========================================================= */
  if (!document.getElementById('mg-wheel-style')) {
    const st = document.createElement('style');
    st.id = 'mg-wheel-style';
    st.textContent = `
      .mg-color-btn {
        display: inline-flex; align-items: center; gap: 6px;
        padding: 3px 8px 3px 4px; border-radius: 5px;
        background: var(--bg, #111214); border: 1px solid var(--border, #2B2F36);
        color: var(--text, #EAECEF); font-size: 11px; cursor: pointer;
        touch-action: manipulation;
      }
      .mg-color-btn:hover { border-color: var(--accent, #4D8DFF); }
      .mg-color-dot {
        width: 18px; height: 18px; border-radius: 4px;
        border: 1px solid rgba(255, 255, 255, 0.22); flex-shrink: 0;
        position: relative; overflow: hidden;
      }
      .mg-color-dot.is-none {
        background: linear-gradient(135deg, transparent 43%, #E05A5A 43%, #E05A5A 57%, transparent 57%), #111214 !important;
      }
      .mg-qcolor-btn {
        width: 26px; height: 26px; border-radius: 50%; flex-shrink: 0;
        border: 2px solid #EAECEF; box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.6);
        cursor: pointer; touch-action: manipulation;
      }

      /* Color Wheel Modal */
      #mg-cw-backdrop {
        position: fixed; inset: 0; z-index: 120;
        background: rgba(0, 0, 0, 0.56);
        display: none; align-items: center; justify-content: center;
        padding: 16px;
      }
      #mg-cw-backdrop.open { display: flex; }
      #mg-cw-modal {
        width: 100%; max-width: 292px;
        background: var(--panel, #181A1E);
        border: 1px solid var(--border, #2B2F36);
        border-radius: 14px;
        box-shadow: 0 14px 40px rgba(0, 0, 0, 0.65);
        padding: 14px;
        display: flex; flex-direction: column; gap: 12px;
      }
      .mg-cw-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
      }
      .mg-cw-title {
        font-size: 12px; font-weight: 700; letter-spacing: 0.06em; color: var(--text, #EAECEF);
      }
      .mg-cw-canvas-wrap {
        display: grid; place-items: center; padding: 2px 0;
      }
      #mg-cw-canvas {
        width: 204px; height: 204px; display: block;
        touch-action: none; -webkit-touch-callout: none; cursor: crosshair;
      }
      .mg-cw-row {
        display: flex; align-items: center; gap: 8px;
      }
      .mg-cw-preview {
        width: 32px; height: 32px; border-radius: 6px; flex-shrink: 0;
        border: 1px solid rgba(255, 255, 255, 0.22);
      }
      .mg-cw-hex {
        flex: 1; min-width: 0; padding: 6px 8px;
        background: var(--bg, #111214); border: 1px solid var(--border, #2B2F36);
        border-radius: 6px; color: var(--text, #EAECEF);
        font-size: 12px; font-variant-numeric: tabular-nums; text-transform: uppercase;
        user-select: text; -webkit-user-select: text;
      }
      .mg-cw-hex:focus { border-color: var(--accent, #4D8DFF); }
      .mg-cw-subhead {
        font-size: 10px; font-weight: 700; letter-spacing: 0.08em;
        color: var(--muted, #8E95A2); margin-bottom: 4px;
      }
      .mg-cw-swatches {
        display: grid; grid-template-columns: repeat(8, 1fr); gap: 5px;
      }
      .mg-cw-sw {
        height: 24px; border-radius: 4px;
        border: 1px solid rgba(255, 255, 255, 0.16); cursor: pointer;
        touch-action: manipulation;
      }
      .mg-cw-sw.active { outline: 2px solid var(--accent, #4D8DFF); outline-offset: 1px; }
      .mg-cw-actions {
        display: flex; align-items: center; justify-content: flex-end; gap: 6px;
      }
    `;
    document.head.appendChild(st);
  }

  /* =========================================================
   * HSV <-> HEX 変換ユーティリティ
   * ========================================================= */
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

  function hsvToHex(h, s, v) {
    h = ((h % 360) + 360) % 360;
    s = clamp(s, 0, 1);
    v = clamp(v, 0, 1);
    const c = v * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = v - c;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    const toHex = n => Math.round(clamp(n + m, 0, 1) * 255).toString(16).padStart(2, '0');
    return '#' + toHex(r) + toHex(g) + toHex(b);
  }

  function hexToHsv(hex, fallbackH = 215) {
    if (typeof hex !== 'string') return null;
    let clean = hex.trim().replace(/^#/, '');
    if (clean.length === 3) clean = clean.split('').map(ch => ch + ch).join('');
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    let h = fallbackH;
    if (d !== 0) {
      if (max === r) h = 60 * (((g - b) / d) % 6);
      else if (max === g) h = 60 * ((b - r) / d + 2);
      else h = 60 * ((r - g) / d + 4);
      if (h < 0) h += 360;
    }
    const s = max === 0 ? 0 : d / max;
    return { h, s, v: max };
  }

  /* =========================================================
   * 共有カラーホイール・モーダル（軽量キャッシュ描画）
   * ========================================================= */
  function createColorWheelController(presetSwatches) {
    const SIZE = 204;
    const CX = SIZE / 2;
    const CY = SIZE / 2;
    const OUTER_R = 96;
    const INNER_R = 72;
    const MID_R = (OUTER_R + INNER_R) / 2;
    const SQ_HALF = 46;
    const SQ_X = CX - SQ_HALF;
    const SQ_Y = CY - SQ_HALF;
    const SQ_SIZE = SQ_HALF * 2;
    const DPR = Math.min(window.devicePixelRatio || 1, 2);

    const recentColors = [];
    let hsv = { h: 215, s: 0.7, v: 1 };
    let currentSession = null; // { title, allowNone, onChange, onCommit }
    let dragMode = null; // 'hue' | 'sv' | null

    const backdrop = document.createElement('div');
    backdrop.id = 'mg-cw-backdrop';
    backdrop.innerHTML = `
      <div id="mg-cw-modal" role="dialog" aria-modal="true">
        <div class="mg-cw-head">
          <span class="mg-cw-title" id="mg-cw-title">カラーホイール</span>
          <button class="btn" id="mg-cw-close">✕</button>
        </div>
        <div class="mg-cw-canvas-wrap">
          <canvas id="mg-cw-canvas"></canvas>
        </div>
        <div class="mg-cw-row">
          <div class="mg-cw-preview" id="mg-cw-preview"></div>
          <input type="text" class="mg-cw-hex" id="mg-cw-hex" maxlength="7" spellcheck="false" autocomplete="off">
          <button class="btn" id="mg-cw-none" style="display:none;border:1px solid var(--border)">なし</button>
        </div>
        <div id="mg-cw-recent-wrap" style="display:none">
          <div class="mg-cw-subhead">最近使った色</div>
          <div class="mg-cw-swatches" id="mg-cw-recent"></div>
        </div>
        <div>
          <div class="mg-cw-subhead">パレット</div>
          <div class="mg-cw-swatches" id="mg-cw-presets"></div>
        </div>
        <div class="mg-cw-actions">
          <button class="btn primary" id="mg-cw-ok" style="width:100%;justify-content:center;padding:8px;">決定</button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);

    const $ = id => backdrop.querySelector('#' + id);
    const canvas = $('mg-cw-canvas');
    const ctx = canvas.getContext('2d');
    canvas.width = SIZE * DPR;
    canvas.height = SIZE * DPR;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

    // 外周の色相リングを初回1回だけオフスクリーン生成（iPadでも高速動作）
    const ringCache = document.createElement('canvas');
    ringCache.width = SIZE * DPR;
    ringCache.height = SIZE * DPR;
    const rctx = ringCache.getContext('2d');
    rctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    rctx.lineWidth = OUTER_R - INNER_R;
    for (let deg = 0; deg < 360; deg += 1) {
      const a0 = ((deg - 0.8) * Math.PI) / 180;
      const a1 = ((deg + 1.2) * Math.PI) / 180;
      rctx.beginPath();
      rctx.strokeStyle = `hsl(${deg}, 100%, 50%)`;
      rctx.arc(CX, CY, MID_R, a0, a1);
      rctx.stroke();
    }

    const pushRecent = hex => {
      if (!hex || hex === 'none') return;
      const upper = hex.toUpperCase();
      const idx = recentColors.indexOf(upper);
      if (idx >= 0) recentColors.splice(idx, 1);
      recentColors.unshift(upper);
      if (recentColors.length > 8) recentColors.pop();
    };

    const drawWheel = () => {
      ctx.clearRect(0, 0, SIZE, SIZE);

      // 1) キャッシュ済み色相リング
      ctx.drawImage(ringCache, 0, 0, SIZE, SIZE);

      // 2) 内側の彩度・明度（SV）正方形
      ctx.save();
      ctx.fillStyle = `hsl(${hsv.h}, 100%, 50%)`;
      ctx.fillRect(SQ_X, SQ_Y, SQ_SIZE, SQ_SIZE);

      const gWhite = ctx.createLinearGradient(SQ_X, SQ_Y, SQ_X + SQ_SIZE, SQ_Y);
      gWhite.addColorStop(0, 'rgba(255,255,255,1)');
      gWhite.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gWhite;
      ctx.fillRect(SQ_X, SQ_Y, SQ_SIZE, SQ_SIZE);

      const gBlack = ctx.createLinearGradient(SQ_X, SQ_Y, SQ_X, SQ_Y + SQ_SIZE);
      gBlack.addColorStop(0, 'rgba(0,0,0,0)');
      gBlack.addColorStop(1, 'rgba(0,0,0,1)');
      ctx.fillStyle = gBlack;
      ctx.fillRect(SQ_X, SQ_Y, SQ_SIZE, SQ_SIZE);

      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1;
      ctx.strokeRect(SQ_X + 0.5, SQ_Y + 0.5, SQ_SIZE - 1, SQ_SIZE - 1);
      ctx.restore();

      // 3) 色相リング上のハンドル
      const rad = (hsv.h * Math.PI) / 180;
      const hx = CX + Math.cos(rad) * MID_R;
      const hy = CY + Math.sin(rad) * MID_R;
      ctx.save();
      ctx.beginPath();
      ctx.arc(hx, hy, 8, 0, Math.PI * 2);
      ctx.fillStyle = `hsl(${hsv.h}, 100%, 50%)`;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.stroke();
      ctx.restore();

      // 4) SV四角形上のハンドル
      const sx = SQ_X + hsv.s * SQ_SIZE;
      const sy = SQ_Y + (1 - hsv.v) * SQ_SIZE;
      const curHex = hsvToHex(hsv.h, hsv.s, hsv.v);
      ctx.save();
      ctx.beginPath();
      ctx.arc(sx, sy, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = curHex;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0,0,0,0.65)';
      ctx.stroke();
      ctx.restore();
    };

    const syncModalControls = () => {
      const hex = hsvToHex(hsv.h, hsv.s, hsv.v).toUpperCase();
      $('mg-cw-preview').style.background = hex;
      if (document.activeElement !== $('mg-cw-hex')) {
        $('mg-cw-hex').value = hex;
      }
      backdrop.querySelectorAll('.mg-cw-sw').forEach(b => {
        b.classList.toggle('active', b.dataset.hex === hex);
      });
      drawWheel();
    };

    const emitChange = (commit = false) => {
      const hex = hsvToHex(hsv.h, hsv.s, hsv.v);
      syncModalControls();
      if (currentSession) {
        currentSession.onChange(hex);
        if (commit) {
          pushRecent(hex);
          renderRecentSwatches();
          if (currentSession.onCommit) currentSession.onCommit(hex);
        }
      }
    };

    const renderRecentSwatches = () => {
      const wrap = $('mg-cw-recent-wrap');
      const box = $('mg-cw-recent');
      wrap.style.display = recentColors.length ? 'block' : 'none';
      box.innerHTML = '';
      recentColors.forEach(hex => {
        const b = document.createElement('button');
        b.className = 'mg-cw-sw';
        b.dataset.hex = hex;
        b.style.background = hex;
        b.onclick = () => {
          const parsed = hexToHsv(hex, hsv.h);
          if (parsed) { hsv = parsed; emitChange(true); }
        };
        box.appendChild(b);
      });
    };

    // パレットスウォッチ構築
    const presetBox = $('mg-cw-presets');
    presetSwatches.forEach(hex => {
      const upper = hex.toUpperCase();
      const b = document.createElement('button');
      b.className = 'mg-cw-sw';
      b.dataset.hex = upper;
      b.style.background = upper;
      b.onclick = () => {
        const parsed = hexToHsv(upper, hsv.h);
        if (parsed) { hsv = parsed; emitChange(true); }
      };
      presetBox.appendChild(b);
    });

    // ホイール上のポインタ操作
    const getCanvasXY = e => {
      const r = canvas.getBoundingClientRect();
      return {
        x: ((e.clientX - r.left) / r.width) * SIZE,
        y: ((e.clientY - r.top) / r.height) * SIZE
      };
    };

    const updateFromPoint = (x, y) => {
      if (dragMode === 'hue') {
        const ang = Math.atan2(y - CY, x - CX);
        hsv.h = ((ang * 180) / Math.PI + 360) % 360;
        emitChange(false);
      } else if (dragMode === 'sv') {
        hsv.s = clamp((x - SQ_X) / SQ_SIZE, 0, 1);
        hsv.v = clamp(1 - (y - SQ_Y) / SQ_SIZE, 0, 1);
        emitChange(false);
      }
    };

    canvas.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
    canvas.addEventListener('touchmove', e => e.preventDefault(), { passive: false });

    canvas.addEventListener('pointerdown', e => {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      const { x, y } = getCanvasXY(e);
      const dist = Math.hypot(x - CX, y - CY);
      if (dist >= INNER_R - 6 && dist <= OUTER_R + 10) {
        dragMode = 'hue';
      } else if (x >= SQ_X - 8 && x <= SQ_X + SQ_SIZE + 8 && y >= SQ_Y - 8 && y <= SQ_Y + SQ_SIZE + 8) {
        dragMode = 'sv';
      } else {
        return;
      }
      updateFromPoint(x, y);
    });

    canvas.addEventListener('pointermove', e => {
      if (!dragMode) return;
      const { x, y } = getCanvasXY(e);
      updateFromPoint(x, y);
    });

    const endDrag = () => {
      if (!dragMode) return;
      dragMode = null;
      const hex = hsvToHex(hsv.h, hsv.s, hsv.v);
      pushRecent(hex);
      renderRecentSwatches();
      if (currentSession && currentSession.onCommit) currentSession.onCommit(hex);
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);

    // HEX直接入力
    $('mg-cw-hex').addEventListener('input', e => {
      const parsed = hexToHsv(e.target.value, hsv.h);
      if (parsed) {
        hsv = parsed;
        emitChange(false);
      }
    });
    $('mg-cw-hex').addEventListener('change', e => {
      const parsed = hexToHsv(e.target.value, hsv.h);
      if (parsed) {
        hsv = parsed;
        emitChange(true);
      } else {
        syncModalControls();
      }
    });

    const close = () => {
      backdrop.classList.remove('open');
      currentSession = null;
      dragMode = null;
    };

    $('mg-cw-none').onclick = () => {
      if (currentSession) {
        currentSession.onChange('none');
        if (currentSession.onCommit) currentSession.onCommit('none');
      }
      close();
    };
    $('mg-cw-close').onclick = close;
    $('mg-cw-ok').onclick = close;
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });

    return {
      open({ title, initialHex, allowNone = false, onChange, onCommit }) {
        currentSession = { title, allowNone, onChange, onCommit };
        $('mg-cw-title').textContent = title || 'カラーホイール';
        $('mg-cw-none').style.display = allowNone ? 'inline-flex' : 'none';
        const parsed = hexToHsv(initialHex, hsv.h);
        if (parsed) hsv = parsed;
        renderRecentSwatches();
        syncModalControls();
        backdrop.classList.add('open');
      }
    };
  }

  /* =========================================================
   * 上部コントロール（戻す・進む・全体表示）
   * ========================================================= */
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

  /* =========================================================
   * 右パネル（カラーホイール・プロパティ・キャンバスサイズ・レイヤー）
   * ========================================================= */
  MG.plugins.RightPanelPlugin = function RightPanelPlugin(core) {
    const panel = document.getElementById('panel');
    const backdrop = document.getElementById('panel-backdrop');
    const SWATCHES = [
      '#111111', '#4A4F59', '#9AA1AE', '#FFFFFF', '#E05A5A', '#F09A3E', '#E5C64B', '#4BB574',
      '#39A7B8', '#4D8DFF', '#7B61FF', '#D966B8', '#8C5E3C', '#2B3A4A', '#1F2937', '#F472B6'
    ];

    const colorWheel = createColorWheelController(SWATCHES);

    // モバイル用「設定」トグルボタン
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
          <button class="mg-color-btn" id="btn-color" title="カラーホイールを開く">
            <span class="mg-color-dot" id="dot-color" style="background:#111111"></span>
            <span id="txt-color">#111111</span>
          </button>
        </div>
        <div class="swatches" id="brush-swatches"></div>
        <div class="row"><span class="label">サイズ</span><input type="range" id="in-size" min="1" max="160" value="14"><span class="val" id="val-size">14px</span></div>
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
            <button class="mg-color-btn" id="btn-fill" title="カラーホイールで塗り色を選択">
              <span class="mg-color-dot" id="dot-fill" style="background:#4D8DFF"></span>
              <span id="txt-fill">#4D8DFF</span>
            </button>
            <button class="mini-btn" id="btn-fill-none" title="塗りなし">なし</button>
          </div>
        </div>
        <div class="row-between">
          <span class="label">枠線</span>
          <div class="row">
            <button class="mg-color-btn" id="btn-stroke" title="カラーホイールで枠線色を選択">
              <span class="mg-color-dot" id="dot-stroke" style="background:#111111"></span>
              <span id="txt-stroke">#111111</span>
            </button>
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

    // ブラシ用スウォッチ
    const swBox = $('brush-swatches');
    SWATCHES.forEach(hex => {
      const b = document.createElement('button');
      b.className = 'swatch';
      b.style.background = hex;
      b.onclick = () => core.setState({ color: hex });
      swBox.appendChild(b);
    });

    const openBrushWheel = () => {
      colorWheel.open({
        title: '描画色（カラーホイール）',
        initialHex: core.state.color,
        allowNone: false,
        onChange: hex => core.setState({ color: hex })
      });
    };

    $('btn-color').onclick = openBrushWheel;

    // キャンバス下のブラシクイックバーが存在すれば、色丸ボタンを先頭に追加
    let qColorBtn = null;
    const drawQuickBar = document.getElementById('mg-draw-quickbar');
    if (drawQuickBar && !document.getElementById('mg-qcolor')) {
      qColorBtn = document.createElement('button');
      qColorBtn.id = 'mg-qcolor';
      qColorBtn.className = 'mg-qcolor-btn';
      qColorBtn.title = 'カラーホイールで色を選ぶ';
      qColorBtn.onclick = openBrushWheel;
      drawQuickBar.insertBefore(qColorBtn, drawQuickBar.firstChild);
    }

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

    $('btn-fill').onclick = () => {
      const v = core.getSelectedVector();
      const cur = v ? v.fill : core.state.fillColor;
      colorWheel.open({
        title: 'シェイプの塗り色',
        initialHex: cur && cur !== 'none' ? cur : '#4D8DFF',
        allowNone: true,
        onChange: hex => updateSelectedOrDefault('fill', hex, false),
        onCommit: () => { if (core.getSelectedVector()) core.pushHistory(true); }
      });
    };
    $('btn-fill-none').onclick = () => updateSelectedOrDefault('fill', 'none', true);

    $('btn-stroke').onclick = () => {
      const v = core.getSelectedVector();
      const cur = v ? v.stroke : core.state.strokeColor;
      colorWheel.open({
        title: 'シェイプの枠線色',
        initialHex: cur && cur !== 'none' ? cur : '#111111',
        allowNone: true,
        onChange: hex => updateSelectedOrDefault('stroke', hex, false),
        onCommit: () => { if (core.getSelectedVector()) core.pushHistory(true); }
      });
    };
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

    const updateColorChip = (dotId, txtId, val) => {
      const dot = $(dotId);
      const txt = $(txtId);
      const isNone = !val || val === 'none';
      dot.classList.toggle('is-none', isNone);
      dot.style.background = isNone ? '' : val;
      txt.textContent = isNone ? 'なし' : val.toUpperCase();
    };

    const syncUI = () => {
      const st = core.state;
      updateColorChip('dot-color', 'txt-color', st.color);
      if (qColorBtn) {
        qColorBtn.style.background = st.color;
        qColorBtn.style.display = st.toolId === 'pen' ? 'inline-block' : 'none';
      }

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
      updateColorChip('dot-fill', 'txt-fill', fill);
      updateColorChip('dot-stroke', 'txt-stroke', stroke);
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
