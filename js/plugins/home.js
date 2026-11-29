(() => {
  'use strict';

  const MG = (window.MonocGraphia = window.MonocGraphia || { plugins: {} });

  /* --- core.js を編集せずに必要なメソッドだけ自動追加 --- */
  if (MG.PaintKernel && !MG.PaintKernel.prototype.exportProjectData) {
    Object.assign(MG.PaintKernel.prototype, {
      createThumbnail(maxSide = 360) {
        const flat = this.composeFlatCanvas();
        const ratio = Math.min(maxSide / this.docW, maxSide / this.docH, 1);
        const tw = Math.max(1, Math.round(this.docW * ratio));
        const th = Math.max(1, Math.round(this.docH * ratio));
        const thumb = this._makeCanvas(tw, th);
        thumb.getContext('2d').drawImage(flat, 0, 0, tw, th);
        return thumb.toDataURL('image/jpeg', 0.82);
      },

      exportProjectData() {
        return {
          app: 'MONOC GRAPHIA',
          version: 1,
          width: this.docW,
          height: this.docH,
          bgColor: this.state.bgColor,
          vectors: this.vectors,
          layers: this.layers.map(l => ({
            id: l.id,
            name: l.name,
            visible: l.visible,
            opacity: l.opacity,
            png: l.canvas.toDataURL('image/png')
          }))
        };
      },

      async importProjectData(data, name, handle = null) {
        if (!data || !Array.isArray(data.layers)) throw new Error('無効なプロジェクトファイルです');
        this.docW = data.width || 1280;
        this.docH = data.height || 800;
        this.tempCanvas.width = this.docW;
        this.tempCanvas.height = this.docH;
        this.state.bgColor = data.bgColor || '#FFFFFF';

        const restored = [];
        for (const sl of data.layers) {
          const c = this._makeCanvas(this.docW, this.docH);
          const ctx = c.getContext('2d', { willReadFrequently: true });
          if (sl.png) {
            await new Promise((res, rej) => {
              const img = new Image();
              img.onload = () => { ctx.drawImage(img, 0, 0); res(); };
              img.onerror = rej;
              img.src = sl.png;
            });
          }
          restored.push({
            id: sl.id,
            name: sl.name,
            visible: sl.visible !== false,
            opacity: sl.opacity ?? 1,
            canvas: c,
            ctx
          });
        }

        this.layers = restored;
        this.vectors = Array.isArray(data.vectors) ? data.vectors : [];
        this.state.activeLayerId = restored[0]?.id || null;
        this.state.selectedVectorId = null;
        this.state.fileName = name;
        this.state.fileHandle = handle;
        this.history = [];
        this.historyIndex = -1;
        this.pushHistory(false);
        this.setDirty(false);
        this.fitView();
        this.emit('doc:change');
        this.emit('state:change', this.state);
        this.toast(`開きました: ${name}`);
      }
    });
  }

  const PRESETS = [
    { name: 'スマホ縦 3:4',  desc: 'イラスト・SNS縦長', w: 1080, h: 1440 },
    { name: '正方形 1:1',    desc: 'アイコン・正方形',   w: 1080, h: 1080 },
    { name: '標準 16:10',    desc: 'PC向け標準サイズ',   w: 1280, h: 800  },
    { name: 'ワイド 16:9',   desc: 'サムネイル・壁紙',   w: 1920, h: 1080 },
    { name: 'ハガキ比率',    desc: 'ポストカード縦',     w: 1181, h: 1748 },
    { name: 'A4 縦',         desc: 'チラシ・一枚絵',     w: 1240, h: 1754 }
  ];

  const RecentStore = {
    DB_NAME: 'monoc_graphia_db',
    STORE: 'recents',
    MAX: 12,
    _open() {
      return new Promise((resolve, reject) => {
        if (!window.indexedDB) return reject(new Error('IndexedDB unavailable'));
        const req = indexedDB.open(this.DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(this.STORE)) {
            db.createObjectStore(this.STORE, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    },
    async list() {
      try {
        const db = await this._open();
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(this.STORE, 'readonly');
          const req = tx.objectStore(this.STORE).getAll();
          req.onsuccess = () => resolve((req.result || []).sort((a, b) => b.updatedAt - a.updatedAt));
          req.onerror = () => reject(req.error);
        });
      } catch {
        return [];
      }
    },
    async save(entry) {
      try {
        const db = await this._open();
        await new Promise((resolve, reject) => {
          const tx = db.transaction(this.STORE, 'readwrite');
          tx.objectStore(this.STORE).put(entry);
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error);
        });
        const all = await this.list();
        if (all.length > this.MAX) {
          for (const old of all.slice(this.MAX)) await this.remove(old.id);
        }
      } catch {}
    },
    async remove(id) {
      try {
        const db = await this._open();
        await new Promise((resolve, reject) => {
          const tx = db.transaction(this.STORE, 'readwrite');
          tx.objectStore(this.STORE).delete(id);
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error);
        });
      } catch {}
    }
  };

  MG.plugins.HomeScreenPlugin = function HomeScreenPlugin(core) {
    let hasSession = false;

    const screen = document.createElement('section');
    screen.id = 'home-screen';
    screen.innerHTML = `
      <div class="home-inner">
        <header class="home-header">
          <div class="home-brand">
            <svg class="home-logo" viewBox="0 0 64 64" aria-hidden="true">
              <rect x="6.5" y="6.5" width="51" height="51" fill="none" stroke="currentColor" stroke-width="5"/>
              <path fill="currentColor" d="M17 47V17h3.8L32 34.5L43.2 17H47v30h-4.2V25.2L32 41.8L21.2 25.2V47Z"/>
            </svg>
            <div>
              <h1>MONOC GRAPHIA</h1>
              <p>ローカル完結型 ペイント &amp; ベクターシェイプ</p>
            </div>
          </div>
          <div class="home-header-actions">
            <button class="btn" id="home-open-local">📂 ファイルを開く</button>
            <button class="btn primary" id="home-resume" style="display:none">編集中に戻る →</button>
          </div>
        </header>

        <div class="home-section">
          <div class="home-sec-head">
            <h2>最近使った作品</h2>
            <span id="home-recent-count"></span>
          </div>
          <div class="home-recent-grid" id="home-recent-grid"></div>
        </div>

        <div class="home-section">
          <div class="home-sec-head">
            <h2>サイズを選んで新規作成</h2>
          </div>
          <div class="home-preset-grid" id="home-preset-grid"></div>
        </div>

        <div class="home-section">
          <div class="home-sec-head">
            <h2>カスタムサイズで作成</h2>
          </div>
          <div class="home-custom-bar">
            <label class="home-field home-field-title">
              <span>タイトル</span>
              <input type="text" id="home-custom-title" placeholder="作品名（空欄なら日付）">
            </label>
            <label class="home-field">
              <span>幅 (px)</span>
              <input type="number" id="home-custom-w" min="64" max="4096" value="1080">
            </label>
            <button class="btn home-swap-btn" id="home-swap" title="縦横を入れ替え">⇄</button>
            <label class="home-field">
              <span>高さ (px)</span>
              <input type="number" id="home-custom-h" min="64" max="4096" value="1440">
            </label>
            <label class="home-field home-field-bg">
              <span>背景色</span>
              <input type="color" id="home-custom-bg" value="#FFFFFF">
            </label>
            <button class="btn primary home-create-btn" id="home-custom-create">作成して描く</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(screen);

    const $ = id => screen.querySelector('#' + id);
    const rec = MG.PaintKernel.getRecommendedSize();
    $('home-custom-w').value = rec.w;
    $('home-custom-h').value = rec.h;

    const makeDefaultTitle = () => {
      const d = new Date();
      const pad = n => String(n).padStart(2, '0');
      return `作品_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
    };

    const formatDate = ts => {
      const d = new Date(ts);
      const pad = n => String(n).padStart(2, '0');
      return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };

    const saveCurrentToRecent = async () => {
      if (!hasSession) return;
      const id = core.state.projectId || ('P_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6));
      core.state.projectId = id;
      await RecentStore.save({
        id,
        fileName: core.state.fileName,
        width: core.docW,
        height: core.docH,
        updatedAt: Date.now(),
        thumb: core.createThumbnail(360),
        data: core.exportProjectData()
      });
    };

    const closeHome = () => {
      hasSession = true;
      screen.classList.add('hidden');
      core._resizeViewport();
      core.fitView();
    };

    const openHome = async () => {
      if (hasSession && core.state.dirty) await saveCurrentToRecent();
      $('home-resume').style.display = hasSession ? 'inline-flex' : 'none';
      screen.classList.remove('hidden');
      await renderRecents();
    };

    const startNewCanvas = async (w, h, title, bgColor = '#FFFFFF') => {
      if (hasSession && core.state.dirty) await saveCurrentToRecent();
      const cleanTitle = (title || '').trim() || makeDefaultTitle();
      core.state.projectId = 'P_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      core.state.fileHandle = null;
      core.state.fileName = cleanTitle.endsWith('.mgraph') ? cleanTitle : cleanTitle + '.mgraph';
      core.state.bgColor = bgColor;
      core._initDocument(w, h, false);
      closeHome();
      core.toast(`新規作成: ${w} × ${h}`);
    };

    const renderPresets = () => {
      const grid = $('home-preset-grid');
      grid.innerHTML = '';
      PRESETS.forEach(p => {
        const ratio = p.w / p.h;
        const maxBox = 44;
        const pw = ratio >= 1 ? maxBox : Math.max(16, Math.round(maxBox * ratio));
        const ph = ratio >= 1 ? Math.max(16, Math.round(maxBox / ratio)) : maxBox;

        const card = document.createElement('button');
        card.className = 'home-preset-card';
        card.innerHTML = `
          <div class="preset-preview"><div class="preset-box" style="width:${pw}px;height:${ph}px"></div></div>
          <div class="preset-info">
            <div class="preset-name">${p.name}</div>
            <div class="preset-meta">${p.w} × ${p.h}</div>
            <div class="preset-desc">${p.desc}</div>
          </div>
        `;
        card.onclick = () => startNewCanvas(p.w, p.h, $('home-custom-title').value, $('home-custom-bg').value);
        grid.appendChild(card);
      });
    };

    const renderRecents = async () => {
      const list = await RecentStore.list();
      const grid = $('home-recent-grid');
      $('home-recent-count').textContent = list.length ? `${list.length} 件` : '';
      grid.innerHTML = '';

      if (!list.length) {
        grid.innerHTML = `<div class="home-empty">まだ最近使った作品はありません。下のサイズから新規作成するか、ローカルの .mgraph ファイルを開いてください。</div>`;
        return;
      }

      list.forEach(item => {
        const card = document.createElement('div');
        card.className = 'home-recent-card';
        const displayTitle = (item.fileName || '無題').replace(/\.mgraph$/i, '');
        card.innerHTML = `
          <div class="recent-thumb">
            <img src="${item.thumb}" alt="">
            <button class="recent-del" title="履歴から削除">✕</button>
          </div>
          <div class="recent-meta">
            <div class="recent-title" title="${displayTitle}">${displayTitle}</div>
            <div class="recent-sub">${item.width}×${item.height} ・ ${formatDate(item.updatedAt)}</div>
          </div>
        `;
        card.querySelector('.recent-del').onclick = async e => {
          e.stopPropagation();
          await RecentStore.remove(item.id);
          renderRecents();
        };
        card.onclick = async () => {
          try {
            core.state.projectId = item.id;
            await core.importProjectData(item.data, item.fileName, null);
            closeHome();
          } catch {
            core.toast('作品の読み込みに失敗しました');
          }
        };
        grid.appendChild(card);
      });
    };

    $('home-resume').onclick = closeHome;
    $('home-open-local').onclick = () => core.emit('file:request-open');
    $('home-swap').onclick = () => {
      const w = $('home-custom-w').value;
      $('home-custom-w').value = $('home-custom-h').value;
      $('home-custom-h').value = w;
    };
    $('home-custom-create').onclick = () => {
      const w = Math.max(64, Math.min(4096, parseInt($('home-custom-w').value, 10) || 1080));
      const h = Math.max(64, Math.min(4096, parseInt($('home-custom-h').value, 10) || 1440));
      startNewCanvas(w, h, $('home-custom-title').value, $('home-custom-bg').value);
    };

    const brandBtn = document.querySelector('#topbar .brand');
    if (brandBtn) {
      brandBtn.style.cursor = 'pointer';
      brandBtn.title = 'トップページ（ホーム）へ戻る';
      brandBtn.addEventListener('click', openHome);
    }

    core.on('project:saved', () => { hasSession = true; saveCurrentToRecent(); });
    core.on('project:loaded', () => { closeHome(); saveCurrentToRecent(); });
    core.on('home:open', openHome);

    renderPresets();
    renderRecents();
  };
})();
