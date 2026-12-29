// FITDROP — Vision-First Consumer Fashion PWA
// Zero-friction consumer flow: 2 photos + height/weight -> VLM-inferred Digital Twin -> 1-tap photo try-on.
// Technical tools (model switcher, SAM 3D viewer, manual cm, prompt inspector) live cleanly inside Studio Lab.

const state = {
  activeTab: 'drops',
  dropEndsAt: null,
  sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
  shoeSizes: ['7', '8', '9', '10', '11', '12', '13'],
  scenePresets: [],
  garments: {},
  garmentRefs: {},
  ownedAnchors: [],
  digitalTwin: {
    canonicalTwinDataUrl: null,
    canonicalTwinModel: null,
    sam3d: null,
    textured3d: null,
    builtAt: null
  },
  packs: [],
  profile: null,
  feedPosts: [],
  renders: [],
  providerStatus: null,

  // Async busy states
  busy: {
    twinBuild: false,
    twinRefine: false,
    sam3d: false,
    trellis: false,
    inferGarment: false,
    inferAnchor: false
  },

  // Clean consumer studio state
  studio: {
    packId: null,
    configuredItems: {},
    sizes: {},
    disabledSlots: [],
    measurementOverrides: {},
    activeSlot: 'top',
    sceneId: 'soho-daylight',
    poseStyle: 'editorial', // 'editorial' (Candid) | 'fitcheck' (Straight-on)
    viewMode: 'render', // 'render' | 'compare'
    useCanonicalTwin: true,
    includeOwnedAnchors: true,
    evaluation: null,
    currentRender: null,
    compareResult: null,
    isGenerating: false,
    labOpen: false
  },

  profileLabOpen: false
};

// === API HELPER ===
async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3600);
}

function esc(str = '') {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function cmToFeetInches(cm) {
  const totalIn = cm / 2.54;
  const ft = Math.floor(totalIn / 12);
  const inch = Math.round(totalIn % 12);
  return `${ft}'${inch}"`;
}

function tonePillClass(tone) {
  if (tone === 'ideal') return 'lime';
  if (tone === 'relaxed') return 'cyan';
  if (tone === 'danger') return 'danger';
  return 'warn';
}

// === BOOTSTRAP ===
async function init() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
  bindGlobalEvents();

  try {
    const data = await api('/api/bootstrap');
    state.dropEndsAt = data.dropEndsAt;
    state.sizes = data.sizes;
    state.shoeSizes = data.shoeSizes;
    state.scenePresets = data.scenePresets;
    state.garments = data.garments;
    state.garmentRefs = data.garmentRefs || {};
    state.ownedAnchors = data.ownedAnchors || [];
    state.digitalTwin = data.digitalTwin || state.digitalTwin;
    state.packs = data.packs;
    state.profile = data.profile;
    state.feedPosts = data.feedPosts;
    state.renders = data.renders;
    state.providerStatus = data.providerStatus;

    // Auto-open AI settings drawer only if user has zero live keys yet
    const hasAnyKey = state.providerStatus?.providers?.some((p) => p.id !== 'demo' && p.hasKey);
    if (!hasAnyKey) state.profileLabOpen = true;

    updateHeaderProviderChip();
    startCountdownTicker();
    await loadPackIntoStudio(state.packs[0].id);
    renderAll();
  } catch (err) {
    showToast(`Failed to load app: ${err.message}`);
  }
}

function bindGlobalEvents() {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.nav));
  });

  document.getElementById('providerQuickBtn').addEventListener('click', () => {
    state.profileLabOpen = true;
    switchTab('profile');
    renderProfileTab();
    setTimeout(() => {
      document.getElementById('aiSettingsCard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  });

  document.getElementById('modalCloseBtn').addEventListener('click', closeModal);
  document.getElementById('modalBackdrop').addEventListener('click', (e) => {
    if (e.target.id === 'modalBackdrop') closeModal();
  });
}

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nav === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.dataset.tab === tabName);
  });
  document.getElementById('mainViewport').scrollTo({ top: 0, behavior: 'instant' });
}

function updateHeaderProviderChip() {
  const ps = state.providerStatus;
  if (!ps) return;
  const active = ps.providers.find((p) => p.id === ps.activeProvider);
  let label = active ? active.name.split(' (')[0] : 'Demo';
  if (ps.activeProvider === 'fal' && ps.activeModel) {
    if (ps.activeModel.includes('nano-banana')) label = 'Nano Banana';
    else if (ps.activeModel.includes('seedream')) label = 'Seedream 5.5';
    else if (ps.activeModel.includes('kolors')) label = 'Kling VTON';
    else if (ps.activeModel.includes('fashn')) label = 'FASHN v1.6';
    else label = 'FLUX';
  }
  document.getElementById('providerQuickLabel').textContent = label;
  const dot = document.getElementById('providerDot');
  dot.classList.toggle('live', ps.activeProvider !== 'demo' && active?.hasKey);
}

function startCountdownTicker() {
  const update = () => {
    if (!state.dropEndsAt) return;
    const diff = Math.max(0, new Date(state.dropEndsAt).getTime() - Date.now());
    const set = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(v).padStart(2, '0');
    };
    set('cdDays', Math.floor(diff / 86_400_000));
    set('cdHours', Math.floor((diff % 86_400_000) / 3_600_000));
    set('cdMins', Math.floor((diff % 3_600_000) / 60_000));
    set('cdSecs', Math.floor((diff % 60_000) / 1000));
  };
  update();
  setInterval(update, 1000);
}

function renderAll() {
  renderDropsTab();
  renderStudioTab();
  renderFeedTab();
  renderProfileTab();
}

// =========================================================================
// TAB 1: WEEKLY DROPS (CLEAN CONSUMER LOOKBOOK FEED)
// =========================================================================
function renderDropsTab() {
  const root = document.getElementById('tab-drops');
  const p = state.profile;
  const hasTwin = Boolean(state.digitalTwin?.canonicalTwinDataUrl);
  const badgeText = hasTwin
    ? `✓ ${p?.visionProfile?.shortBadge || 'Twin Ready'}`
    : 'Setup Your Twin →';

  const cardsHtml = state.packs.map((pack) => {
    const cop = pack.social?.cop || 0;
    const drop = pack.social?.drop || 0;
    const copPct = Math.round((cop / Math.max(1, cop + drop)) * 100);
    const [g1, g2, g3] = pack.heroGradient || ['#19191f', '#272730', '#111115'];

    const slotOrder = ['outerwear', 'top', 'bottom', 'footwear', 'accessory'];
    const swatches = slotOrder.map((slot) => {
      const g = state.garments[pack.defaultItems[slot]];
      return `
        <div class="swatch-tile">
          <div class="swatch-color" style="background:${esc(g?.swatch || '#333')}"></div>
          <span class="swatch-slot">${slot.slice(0, 5)}</span>
          <span class="swatch-size">${esc(pack.recommendedSizes[slot] || 'M')}</span>
        </div>
      `;
    }).join('');

    return `
      <article class="pack-card">
        <div class="pack-hero" style="background: linear-gradient(145deg, ${g1} 0%, ${g2} 55%, ${g3} 100%);">
          <div class="pack-badge-row">
            <span class="pill mono">${esc(pack.dropCode)}</span>
            <span class="pill lime mono">${pack.overallFitScore}% MATCH</span>
          </div>
          <h3 class="pack-title">${esc(pack.title)}</h3>
          <p class="pack-sub">${esc(pack.subtitle)}</p>
          <div class="swatch-strip">${swatches}</div>
        </div>

        <div class="pack-body">
          <div class="row-between">
            <div>
              <div style="font-size:12px;font-weight:700;">${esc(pack.stylist.handle)}</div>
              <div class="muted" style="font-size:11px;">${pack.vibeTags.join(' · ')}</div>
            </div>
            <div style="text-align:right;">
              <div class="mono" style="font-size:15px;font-weight:800;">$${pack.bundlePrice}</div>
              <div class="muted mono" style="font-size:10px;text-decoration:line-through;">$${pack.totalPrice} (-${pack.bundleDiscountPct}%)</div>
            </div>
          </div>

          <div>
            <div class="row-between" style="margin-bottom:5px;font-size:11px;">
              <span class="mono" style="color:var(--lime);font-weight:700;">COP ${copPct}%</span>
              <span class="mono" style="color:var(--ink-dim);">${cop} cop · ${drop} drop</span>
            </div>
            <div class="cop-meter-track"><div class="cop-meter-fill" style="width:${copPct}%"></div></div>
          </div>

          <div class="vote-bar">
            <button class="vote-btn ${pack.social?.userVote === 'cop' ? 'voted-cop' : ''}" data-pack-vote="${pack.id}" data-action="cop">▲ Cop</button>
            <button class="vote-btn ${pack.social?.userVote === 'drop' ? 'voted-drop' : ''}" data-pack-vote="${pack.id}" data-action="drop">▼ Drop</button>
            <button class="vote-btn ${pack.social?.saved ? 'saved' : ''}" data-pack-vote="${pack.id}" data-action="save">${pack.social?.saved ? '★' : '☆'}</button>
            <button class="vote-btn" data-pack-comments="${pack.id}">💬 ${pack.social?.comments?.length || 0}</button>
          </div>

          <button class="btn btn-primary btn-full" data-open-studio="${pack.id}">
            Try On Me →
          </button>
        </div>
      </article>
    `;
  }).join('');

  root.innerHTML = `
    <div class="drop-banner">
      <div class="row-between">
        <div>
          <div class="section-eyebrow">WEEKLY DROPS</div>
          <h1 class="section-title">Drop 052 // Winter</h1>
        </div>
        <span class="pill ${hasTwin ? 'lime' : 'warn'} mono" style="cursor:pointer;" id="bannerTwinPill">${esc(badgeText)}</span>
      </div>
      <div class="countdown-row">
        <div class="countdown-box"><strong id="cdDays">04</strong><span>Days</span></div>
        <div class="countdown-box"><strong id="cdHours">18</strong><span>Hours</span></div>
        <div class="countdown-box"><strong id="cdMins">00</strong><span>Mins</span></div>
        <div class="countdown-box"><strong id="cdSecs">00</strong><span>Secs</span></div>
      </div>
    </div>
    ${cardsHtml}
  `;

  document.getElementById('bannerTwinPill')?.addEventListener('click', () => switchTab('profile'));

  root.querySelectorAll('[data-pack-vote]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const packId = btn.dataset.packVote;
      const { social } = await api(`/api/packs/${encodeURIComponent(packId)}/vote`, {
        method: 'POST',
        body: JSON.stringify({ action: btn.dataset.action })
      });
      const pack = state.packs.find((x) => x.id === packId);
      if (pack) pack.social = social;
      renderDropsTab();
    });
  });

  root.querySelectorAll('[data-pack-comments]').forEach((btn) => {
    btn.addEventListener('click', () => openCommentsModal(btn.dataset.packComments));
  });

  root.querySelectorAll('[data-open-studio]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await loadPackIntoStudio(btn.dataset.openStudio);
      switchTab('studio');
    });
  });
}

// =========================================================================
// TAB 2: FIT STUDIO (CLEAN CONSUMER TRY-ON + 1-TAP PHOTO DROP)
// =========================================================================
async function loadPackIntoStudio(packId, { configuredItems, sizes, sceneId } = {}) {
  const pack = state.packs.find((p) => p.id === packId) || state.packs[0];
  if (!pack) return;

  state.studio.packId = pack.id;
  state.studio.configuredItems = configuredItems ? { ...configuredItems } : { ...pack.defaultItems };
  state.studio.sizes = sizes ? { ...sizes } : { ...pack.recommendedSizes };
  state.studio.disabledSlots = [];
  state.studio.measurementOverrides = {};
  state.studio.sceneId = sceneId || pack.defaultScene || 'soho-daylight';
  state.studio.viewMode = 'render';
  state.studio.compareResult = null;

  await evaluateStudioSizing();
  renderStudioTab();
}

async function evaluateStudioSizing() {
  const s = state.studio;
  const { evaluation } = await api('/api/sizing/evaluate', {
    method: 'POST',
    body: JSON.stringify({
      packId: s.packId,
      configuredItems: s.configuredItems,
      sizes: s.sizes,
      disabledSlots: s.disabledSlots,
      measurementOverrides: s.measurementOverrides
    })
  });
  s.evaluation = evaluation;
  s.sizes = { ...s.sizes, ...evaluation.resolvedSizes };
}

async function generateStudioTryOn() {
  const s = state.studio;
  s.isGenerating = true;
  s.viewMode = 'render';
  renderStudioTab();

  try {
    const provider = state.providerStatus?.activeProvider || 'demo';
    const model = state.providerStatus?.activeModel;

    const data = await api('/api/tryon/generate', {
      method: 'POST',
      body: JSON.stringify({
        packId: s.packId,
        configuredItems: s.configuredItems,
        sizes: s.sizes,
        disabledSlots: s.disabledSlots,
        measurementOverrides: s.measurementOverrides,
        sceneId: s.sceneId,
        poseStyle: s.poseStyle,
        provider,
        model,
        useCanonicalTwin: s.useCanonicalTwin,
        includeBlueprint3D: false,
        includeOwnedAnchors: s.includeOwnedAnchors
      })
    });

    s.currentRender = data.render;
    s.evaluation = data.evaluation;
    state.renders.unshift(data.render);
    showToast(
      data.fallbackReason ||
        `Fit ready (${(data.render.durationMs / 1000).toFixed(1)}s)`
    );
    renderProfileTab();
  } catch (err) {
    showToast(`Try-on failed: ${err.message}`);
  } finally {
    s.isGenerating = false;
    renderStudioTab();
  }
}

async function runSizeComparison(slot, sizeA, sizeB) {
  const s = state.studio;
  s.isGenerating = true;
  s.viewMode = 'compare';
  renderStudioTab();

  try {
    const data = await api('/api/tryon/compare', {
      method: 'POST',
      body: JSON.stringify({
        packId: s.packId,
        configuredItems: s.configuredItems,
        sizes: s.sizes,
        disabledSlots: s.disabledSlots,
        compareSlot: slot,
        sizeA,
        sizeB,
        sceneId: s.sceneId,
        provider: state.providerStatus?.activeProvider || 'demo',
        model: state.providerStatus?.activeModel,
        useCanonicalTwin: s.useCanonicalTwin,
        includeBlueprint3D: false,
        includeOwnedAnchors: s.includeOwnedAnchors
      })
    });
    s.compareResult = data;
    showToast(`Comparing Size ${sizeA} vs ${sizeB}`);
  } catch (err) {
    s.viewMode = 'render';
    showToast(`Compare failed: ${err.message}`);
  } finally {
    s.isGenerating = false;
    renderStudioTab();
  }
}

function getSlotGarmentOptions(pack, slot) {
  const ids = [...(pack.slots[slot] || [])];
  for (const g of Object.values(state.garments)) {
    if (g.isCustom && g.slot === slot && !ids.includes(g.id)) {
      ids.unshift(g.id);
    }
  }
  return ids.map((id) => state.garments[id]).filter(Boolean);
}

function renderStudioTab() {
  const root = document.getElementById('tab-studio');
  const s = state.studio;
  const pack = state.packs.find((p) => p.id === s.packId) || state.packs[0];
  if (!pack || !s.evaluation) {
    root.innerHTML = `<div class="card muted">Loading Fit Studio...</div>`;
    return;
  }

  const twin = state.digitalTwin || {};
  const hasTwin = Boolean(twin.canonicalTwinDataUrl);
  const outerwearOff = s.disabledSlots.includes('outerwear');
  const activeSlotDisabled = s.disabledSlots.includes(s.activeSlot);
  const slotReport = s.evaluation.slots[s.activeSlot] || null;
  const activeGarmentId = s.configuredItems[s.activeSlot];
  const activeGarment = state.garments[activeGarmentId];
  const activeRefs = state.garmentRefs[activeGarmentId] || { productPhotos: [], modelPhotos: [] };
  const slotOptions = getSlotGarmentOptions(pack, s.activeSlot);
  const sizeChoices = slotReport?.garment?.isFootwear ? state.shoeSizes : state.sizes;
  const matchingCalibrations = (s.evaluation.calibrations || []).filter((c) => c.targetSlot === s.activeSlot);

  const ps = state.providerStatus;
  const falModelsQuick = [
    { id: 'fal-ai/nano-banana-pro/edit', short: 'Nano Banana Pro' },
    { id: 'bytedance/seedream/v5.5/edit', short: 'Seedream 5.5' },
    { id: 'fal-ai/kling/v1-5/kolors-virtual-try-on', short: 'Kling VTON' },
    { id: 'fal-ai/fashn/tryon/v1.6', short: 'FASHN v1.6' },
    { id: 'fal-ai/flux-2/edit', short: 'FLUX.2' }
  ];

  // Clean Consumer Hero Stage (only Render OR S vs XL Compare!)
  const stageHtml = s.viewMode === 'compare' && s.compareResult
    ? `
      <div class="stage-compare">
        <div class="compare-pane">
          <img src="${s.compareResult.left.imageDataUrl}" alt="Size ${esc(s.compareResult.left.size)}" />
          <div class="compare-tag">
            <span>SIZE ${esc(s.compareResult.left.size)}</span>
            <span style="color:var(--lime)">${esc(s.compareResult.left.evaluation.slots[s.compareResult.compareSlot]?.verdict || '')}</span>
          </div>
        </div>
        <div class="compare-pane">
          <img src="${s.compareResult.right.imageDataUrl}" alt="Size ${esc(s.compareResult.right.size)}" />
          <div class="compare-tag">
            <span>SIZE ${esc(s.compareResult.right.size)}</span>
            <span style="color:var(--cyan)">${esc(s.compareResult.right.evaluation.slots[s.compareResult.compareSlot]?.verdict || '')}</span>
          </div>
        </div>
      </div>
    `
    : `
      <div class="stage-single">
        <div class="stage-overlay-top">
          <span class="pill lime mono">${s.evaluation.overallFitScore}% FIT MATCH</span>
          ${slotReport?.isCropped
            ? `<span class="pill cyan mono">CROPPED FIT</span>`
            : hasTwin
              ? `<span class="pill mono">✓ YOUR TWIN</span>`
              : `<button class="pill warn mono" style="pointer-events:auto;cursor:pointer;" id="stageSetupTwinBtn">Setup Twin →</button>`}
        </div>
        ${s.currentRender
          ? `<img src="${s.currentRender.imageDataUrl}" alt="Your try-on look" />`
          : hasTwin
            ? `<img src="${twin.canonicalTwinDataUrl}" alt="Your Digital Twin" />`
            : `<div style="padding:28px;text-align:center;display:flex;flex-direction:column;gap:10px;align-items:center;">
                <div style="font-weight:800;font-size:16px;">See Yourself In This Drop</div>
                <div class="muted" style="font-size:12.5px;">Drop 2 photos + your height & weight once—AI automatically infers your exact proportions.</div>
                <button class="btn btn-primary btn-sm" id="emptySetupTwinBtn">Create My Twin (30s) →</button>
              </div>`}
      </div>
    `;

  root.innerHTML = `
    <!-- Pack Selector -->
    <div class="pill-scroll">
      ${state.packs.map((p) => `
        <button class="filter-pill ${p.id === pack.id ? 'active' : ''}" data-studio-pack="${p.id}">
          ${esc(p.title)}
        </button>
      `).join('')}
    </div>

    <!-- Clean Hero Try-On Stage -->
    <div class="render-stage">
      ${stageHtml}

      ${s.isGenerating ? `
        <div class="stage-loading">
          <div class="spinner"></div>
          <div style="font-weight:700;font-size:14px;">Styling Your Look...</div>
          <div class="muted" style="font-size:11.5px;">Projecting exact fit & drape onto your Digital Twin</div>
        </div>
      ` : ''}

      <div class="stage-footer">
        <!-- Pose & Scene Vibe Row -->
        <div class="row-between" style="gap:6px;">
          <div class="pill-scroll" style="flex:1;">
            ${state.scenePresets.map((sc) => `
              <button class="filter-pill ${sc.id === s.sceneId ? 'active' : ''}" data-scene-id="${sc.id}" style="padding:5px 10px;font-size:11px;">
                ${esc(sc.label)}
              </button>
            `).join('')}
          </div>
          <button class="chip-btn" id="togglePoseBtn" title="Switch pose style">
            ${s.poseStyle === 'editorial' ? 'Candid' : 'Fit Check'}
          </button>
        </div>

        <!-- Main Consumer CTAs -->
        <div class="row-between" style="gap:8px;">
          <button class="btn btn-primary" style="flex:1.5;" id="generateFitBtn" ${s.isGenerating ? 'disabled' : ''}>
            ✦ Try On Me
          </button>
          <button class="btn btn-secondary" style="flex:1;" id="compareSizesBtn" ${s.isGenerating ? 'disabled' : ''}>
            ${s.viewMode === 'compare' ? 'Single View' : 'S vs XL'}
          </button>
        </div>

        <div class="row-between" style="gap:8px;">
          <button class="btn btn-ghost btn-sm" style="flex:1;" id="shareFitBtn">Post Fit Check</button>
          <button class="btn btn-secondary btn-sm" style="flex:1;border-color:rgba(212,255,42,0.35);color:var(--lime);" id="copOutfitBtn">
            Cop Pack · $${s.evaluation.bundlePrice}
          </button>
        </div>
      </div>
    </div>

    <!-- Zero-Form "Try Any Piece From Photo" Drop Bar -->
    <div class="card" style="padding:12px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px;border-color:rgba(99,230,255,0.28);background:linear-gradient(135deg, rgba(99,230,255,0.06), rgba(18,18,22,1));">
      <div style="min-width:0;">
        <div style="font-size:13px;font-weight:800;">Try Any Piece From a Photo</div>
        <div class="muted" style="font-size:11px;">Drop a screenshot or flat-lay—AI auto-detects cut, crop & sizing.</div>
      </div>
      <label class="btn btn-primary btn-sm" style="cursor:pointer;flex:0 0 auto;">
        ${state.busy.inferGarment ? 'Analyzing...' : '+ Drop Photo'}
        <input type="file" accept="image/*" id="magicGarmentPhotoInput" class="hidden" ${state.busy.inferGarment ? 'disabled' : ''} />
      </label>
    </div>

    <!-- Clean Outfit Pieces & Size Picker -->
    <div class="card" style="display:flex;flex-direction:column;gap:12px;">
      <div class="row-between">
        <div style="font-size:14.5px;font-weight:800;">Outfit Pieces & Sizes</div>
        <button class="btn btn-ghost btn-sm" style="padding:4px 9px;font-size:11px;" id="toggleOuterwearBtn">
          Jacket ${outerwearOff ? 'OFF' : 'ON'}
        </button>
      </div>

      <div class="slot-tabs">
        ${['outerwear', 'top', 'bottom', 'footwear', 'accessory'].map((slot) => {
          const isOff = s.disabledSlots.includes(slot);
          return `
            <button class="slot-tab ${slot === s.activeSlot ? 'active' : ''} ${isOff ? 'off' : ''}" data-slot-tab="${slot}">
              ${slot.slice(0, 5).toUpperCase()}
              <small>${isOff ? 'OFF' : esc(s.sizes[slot] || 'OS')}</small>
            </button>
          `;
        }).join('')}
      </div>

      ${activeSlotDisabled ? `
        <div class="muted" style="text-align:center;padding:10px;">
          Jacket hidden so your top fit is clearly visible.
          <div style="margin-top:8px;"><button class="btn btn-secondary btn-sm" id="reEnableSlotBtn">Turn Jacket Back ON</button></div>
        </div>
      ` : `
        <div style="display:flex;flex-direction:column;gap:7px;">
          ${slotOptions.map((g) => {
            const gRefs = state.garmentRefs[g.id];
            const thumb = gRefs?.productPhotos?.[0] || gRefs?.modelPhotos?.[0] || null;
            return `
              <div class="garment-option ${activeGarmentId === g.id ? 'selected' : ''}" data-select-garment="${g.id}">
                ${thumb
                  ? `<img src="${thumb}" alt="" style="width:40px;height:40px;border-radius:10px;object-fit:cover;flex:0 0 40px;border:1px solid var(--border-strong);" />`
                  : `<div class="garment-swatch" style="background:${esc(g.swatch)};"></div>`}
                <div style="flex:1;min-width:0;">
                  <div style="font-size:10px;color:var(--ink-muted);font-family:var(--mono);">${esc(g.brand)} · ${esc(g.color)}${g.isCustom ? ' · AI SCANNED' : ''}</div>
                  <div style="font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(g.name)}</div>
                </div>
                <div class="mono" style="font-size:12.5px;font-weight:800;">$${g.price}</div>
              </div>
            `;
          }).join('')}
        </div>

        ${slotReport && !slotReport.garment.isAccessory ? `
          <div>
            <div class="row-between" style="margin-bottom:7px;">
              <span class="section-eyebrow">SIZE</span>
              <span class="pill ${tonePillClass(slotReport.verdictTone)} mono" style="font-size:10px;">
                ${esc(slotReport.verdict)} · Rec: ${esc(slotReport.recommendedSize)}
              </span>
            </div>
            <div class="size-grid" style="grid-template-columns:repeat(${sizeChoices.length}, 1fr);">
              ${sizeChoices.map((sz) => `
                <button
                  class="size-btn ${s.sizes[s.activeSlot] === sz ? 'active' : ''} ${slotReport.recommendedSize === sz ? 'recommended' : ''}"
                  data-select-size="${sz}"
                >${esc(sz)}</button>
              `).join('')}
            </div>
            <div class="muted" style="font-size:11.5px;margin-top:8px;">
              ${slotReport.metrics.map((m) => `<strong>${esc(m.label)}:</strong> ${esc(m.note)}`).join(' · ')}
            </div>
          </div>
        ` : ''}

        ${matchingCalibrations.length ? `
          <div class="calibration-callout">
            <strong style="color:var(--cyan);">Matched to your wardrobe:</strong> ${esc(matchingCalibrations[0].summary)}
          </div>
        ` : ''}
      `}
    </div>

    <!-- Collapsible Studio Lab (All Technical / Dev Controls Tucked Away Cleanly!) -->
    <details class="prompt-box" id="studioLabDetails" ${s.labOpen ? 'open' : ''}>
      <summary>⚙ Studio Lab (Model Switcher, Extra Refs & Prompt Inspector)</summary>
      <div style="display:flex;flex-direction:column;gap:12px;margin-top:12px;">
        ${ps?.activeProvider === 'fal' ? `
          <div>
            <div class="section-eyebrow" style="margin-bottom:6px;">SWITCH FAL.AI MODEL</div>
            <div class="pill-scroll">
              ${falModelsQuick.map((m) => `
                <button class="filter-pill ${ps.activeModel === m.id ? 'active' : ''}" data-quick-fal-model="${m.id}" style="padding:5px 10px;font-size:11px;">
                  ${esc(m.short)}
                </button>
              `).join('')}
            </div>
          </div>
        ` : ''}

        ${activeGarment ? `
          <div>
            <div class="section-eyebrow" style="margin-bottom:6px;">ATTACH EXTRA PHOTOS TO "${esc(activeGarment.name)}"</div>
            <div class="row-wrap">
              <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
                + Flat-Lay (${activeRefs.productPhotos?.length || 0})
                <input type="file" accept="image/*" id="addProductRefInput" class="hidden" />
              </label>
              <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
                + On-Model (${activeRefs.modelPhotos?.length || 0})
                <input type="file" accept="image/*" id="addModelRefInput" class="hidden" />
              </label>
            </div>
          </div>
        ` : ''}

        ${s.currentRender?.prompt ? `
          <div>
            <div class="section-eyebrow" style="margin-bottom:5px;">LAST REQUEST MANIFEST (${s.currentRender.referenceSummary?.length || 0} REFS)</div>
            <div class="row-wrap" style="margin-bottom:6px;">
              ${(s.currentRender.referenceSummary || []).map((r) => `<span class="pill mono" style="font-size:9.5px;">#${r.index} ${esc(r.role)}</span>`).join('')}
            </div>
            <pre>${esc(s.currentRender.prompt)}</pre>
          </div>
        ` : ''}
      </div>
    </details>
  `;

  // Bind Studio Events
  document.getElementById('studioLabDetails')?.addEventListener('toggle', (e) => {
    s.labOpen = e.target.open;
  });

  document.getElementById('stageSetupTwinBtn')?.addEventListener('click', () => switchTab('profile'));
  document.getElementById('emptySetupTwinBtn')?.addEventListener('click', () => switchTab('profile'));

  root.querySelectorAll('[data-studio-pack]').forEach((btn) => {
    btn.addEventListener('click', () => loadPackIntoStudio(btn.dataset.studioPack));
  });

  root.querySelectorAll('[data-scene-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      s.sceneId = btn.dataset.sceneId;
      renderStudioTab();
    });
  });

  document.getElementById('togglePoseBtn')?.addEventListener('click', () => {
    s.poseStyle = s.poseStyle === 'editorial' ? 'fitcheck' : 'editorial';
    renderStudioTab();
    showToast(s.poseStyle === 'editorial' ? 'Pose: Natural Candid Street' : 'Pose: Straight-On Fit Check');
  });

  // Zero-form Magic Garment Photo Inference!
  document.getElementById('magicGarmentPhotoInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    state.busy.inferGarment = true;
    renderStudioTab();
    try {
      const dataUrl = await compressImageFile(file, 1024);
      const res = await api('/api/garments/infer-from-photo', {
        method: 'POST',
        body: JSON.stringify({ productPhotos: [dataUrl] })
      });
      state.garments = res.garments;
      state.garmentRefs = res.garmentRefs;
      s.activeSlot = res.garment.slot;
      s.configuredItems[res.garment.slot] = res.garment.id;
      s.disabledSlots = s.disabledSlots.filter((x) => x !== res.garment.slot);
      // If the scanned piece is a cropped top, auto-hide outerwear so you can see the crop immediately!
      if (res.garment.slot === 'top' && res.inferred?.isVisuallyCropped && !s.disabledSlots.includes('outerwear')) {
        s.disabledSlots.push('outerwear');
      }
      await evaluateStudioSizing();
      showToast(`Detected "${res.garment.name}" (${res.inferred?.isVisuallyCropped ? 'Cropped · ' : ''}${res.garment.intendedCut})!`);
    } catch (err) {
      showToast(`Could not analyze garment: ${err.message}`);
    } finally {
      state.busy.inferGarment = false;
      renderStudioTab();
    }
  });

  document.getElementById('toggleOuterwearBtn')?.addEventListener('click', async () => {
    if (s.disabledSlots.includes('outerwear')) {
      s.disabledSlots = s.disabledSlots.filter((x) => x !== 'outerwear');
    } else {
      s.disabledSlots = [...s.disabledSlots, 'outerwear'];
      if (s.activeSlot === 'outerwear') s.activeSlot = 'top';
    }
    await evaluateStudioSizing();
    renderStudioTab();
  });

  document.getElementById('reEnableSlotBtn')?.addEventListener('click', async () => {
    s.disabledSlots = s.disabledSlots.filter((x) => x !== s.activeSlot);
    await evaluateStudioSizing();
    renderStudioTab();
  });

  root.querySelectorAll('[data-slot-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      s.activeSlot = btn.dataset.slotTab;
      renderStudioTab();
    });
  });

  root.querySelectorAll('[data-select-garment]').forEach((el) => {
    el.addEventListener('click', async () => {
      s.configuredItems[s.activeSlot] = el.dataset.selectGarment;
      await evaluateStudioSizing();
      renderStudioTab();
    });
  });

  root.querySelectorAll('[data-select-size]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      s.sizes[s.activeSlot] = btn.dataset.selectSize;
      await evaluateStudioSizing();
      renderStudioTab();
    });
  });

  root.querySelectorAll('[data-quick-fal-model]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const nextModel = btn.dataset.quickFalModel;
      const { providerStatus } = await api('/api/settings/providers', {
        method: 'PUT',
        body: JSON.stringify({ provider: 'fal', model: nextModel })
      });
      state.providerStatus = providerStatus;
      updateHeaderProviderChip();
      renderStudioTab();
      renderProfileTab();
      showToast(`Model: ${nextModel.split('/').slice(-2).join('/')}`);
    });
  });

  document.getElementById('addProductRefInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file || !activeGarmentId) return;
    const dataUrl = await compressImageFile(file, 1024);
    const res = await api(`/api/garments/${encodeURIComponent(activeGarmentId)}/refs`, {
      method: 'PUT',
      body: JSON.stringify({ productPhotos: [...(activeRefs.productPhotos || []), dataUrl].slice(0, 3) })
    });
    state.garmentRefs = res.garmentRefs;
    state.garments = res.garments;
    showToast('Flat-lay photo attached');
    renderStudioTab();
  });

  document.getElementById('addModelRefInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file || !activeGarmentId) return;
    const dataUrl = await compressImageFile(file, 1024);
    const res = await api(`/api/garments/${encodeURIComponent(activeGarmentId)}/refs`, {
      method: 'PUT',
      body: JSON.stringify({ modelPhotos: [...(activeRefs.modelPhotos || []), dataUrl].slice(0, 3) })
    });
    state.garmentRefs = res.garmentRefs;
    state.garments = res.garments;
    showToast('On-model photo attached');
    renderStudioTab();
  });

  document.getElementById('generateFitBtn')?.addEventListener('click', () => generateStudioTryOn());

  document.getElementById('compareSizesBtn')?.addEventListener('click', () => {
    if (s.viewMode === 'compare') {
      s.viewMode = 'render';
      renderStudioTab();
      return;
    }
    const targetSlot = ['top', 'outerwear', 'bottom'].includes(s.activeSlot) && !s.disabledSlots.includes(s.activeSlot)
      ? s.activeSlot
      : 'top';
    runSizeComparison(targetSlot, 'S', 'XL');
  });

  document.getElementById('shareFitBtn')?.addEventListener('click', () => openShareModal());
  document.getElementById('copOutfitBtn')?.addEventListener('click', () => openCopModal());
}

// =========================================================================
// TAB 3: SOCIAL FIT CHECK FEED
// =========================================================================
function renderFeedTab() {
  const root = document.getElementById('tab-feed');

  const postsHtml = state.feedPosts.map((post) => {
    const pack = state.packs.find((p) => p.id === post.packId);
    const copPct = Math.round((post.copCount / Math.max(1, post.copCount + post.dropCount)) * 100);
    const initials = (post.authorName || 'FD').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
    const sizeTags = Object.entries(post.sizes || {})
      .filter(([slot]) => slot !== 'accessory')
      .map(([slot, sz]) => `${slot.slice(0, 3).toUpperCase()} ${sz}`)
      .join(' · ');

    return `
      <article class="feed-card">
        <div class="feed-header">
          <div style="display:flex;align-items:center;gap:10px;">
            <div class="avatar-circle">${esc(initials)}</div>
            <div>
              <div style="font-size:13px;font-weight:700;">${esc(post.authorHandle)}</div>
              <div class="muted mono" style="font-size:10.5px;">${esc(post.bodyTag)}</div>
            </div>
          </div>
          <span class="pill lime mono">FIT ${post.overallFitScore || 92}%</span>
        </div>

        <img class="feed-image" src="${post.imageDataUrl}" alt="Community fit check" loading="lazy" />

        <div class="feed-body">
          <div class="row-wrap">
            <span class="pill mono">${esc(pack?.title || 'Weekly Drop')}</span>
            <span class="pill cyan mono">${esc(sizeTags)}</span>
          </div>
          <p style="margin:0;font-size:13px;line-height:1.45;">${esc(post.caption)}</p>
          <div>
            <div class="row-between" style="margin-bottom:4px;font-size:11px;">
              <span class="mono" style="color:var(--lime);font-weight:700;">COP ${copPct}%</span>
              <span class="mono" style="color:var(--ink-dim);">${post.copCount} cop · ${post.dropCount} drop</span>
            </div>
            <div class="cop-meter-track"><div class="cop-meter-fill" style="width:${copPct}%"></div></div>
          </div>
          <div class="row-between" style="gap:6px;">
            <button class="vote-btn ${post.userVote === 'cop' ? 'voted-cop' : ''}" style="flex:1;" data-feed-react="${post.id}" data-vote="cop">▲ Cop (${post.copCount})</button>
            <button class="vote-btn ${post.userVote === 'drop' ? 'voted-drop' : ''}" style="flex:1;" data-feed-react="${post.id}" data-vote="drop">▼ Drop (${post.dropCount})</button>
            <button class="btn btn-secondary btn-sm" data-remix-post="${post.id}">Try On Me →</button>
          </div>
        </div>
      </article>
    `;
  }).join('');

  root.innerHTML = `
    <div class="row-between">
      <div>
        <div class="section-eyebrow">COMMUNITY FIT CHECKS</div>
        <h2 class="section-title">Cop or Drop Feed</h2>
      </div>
      <button class="btn btn-primary btn-sm" id="feedNewFitBtn">+ Post Mine</button>
    </div>
    ${postsHtml}
  `;

  document.getElementById('feedNewFitBtn')?.addEventListener('click', () => switchTab('studio'));

  root.querySelectorAll('[data-feed-react]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const { post } = await api(`/api/feed/${encodeURIComponent(btn.dataset.feedReact)}/react`, {
        method: 'POST',
        body: JSON.stringify({ vote: btn.dataset.vote })
      });
      const idx = state.feedPosts.findIndex((p) => p.id === post.id);
      if (idx >= 0) state.feedPosts[idx] = post;
      renderFeedTab();
    });
  });

  root.querySelectorAll('[data-remix-post]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const post = state.feedPosts.find((p) => p.id === btn.dataset.remixPost);
      if (!post) return;
      await loadPackIntoStudio(post.packId, { configuredItems: post.configuredItems, sceneId: post.sceneId });
      switchTab('studio');
      showToast(`Loaded ${post.authorHandle}'s fit — scaled to your body`);
    });
  });
}

// =========================================================================
// TAB 4: ZERO-FRICTION DIGITAL TWIN ONBOARDING + COLLAPSIBLE LAB SETTINGS
// =========================================================================
function renderProfileTab() {
  const root = document.getElementById('tab-profile');
  const p = state.profile;
  const ps = state.providerStatus;
  const twin = state.digitalTwin || {};
  const b = state.busy;
  if (!p || !ps) return;

  const activeProviderObj = ps.providers.find((x) => x.id === ps.activeProvider) || ps.providers[0];
  const hasFace = Boolean(p.facePhotoDataUrl);
  const hasBody = Boolean(p.bodyPhotoDataUrl || p.photoDataUrl);
  const vp = p.visionProfile;
  const samGlb = twin.textured3d?.glbUrl || twin.sam3d?.glbUrl || null;

  root.innerHTML = `
    <div>
      <div class="section-eyebrow">YOUR DIGITAL TWIN</div>
      <h2 class="section-title">2 Photos + Height & Weight</h2>
    </div>

    <!-- Minimal Consumer Onboarding Card -->
    <div class="card" style="display:flex;flex-direction:column;gap:12px;">
      <div class="dual-photo-grid">
        <div class="photo-slot-card ${hasFace ? 'filled' : ''}">
          <div class="row-between">
            <span class="mono" style="font-size:10px;font-weight:800;color:${hasFace ? 'var(--lime)' : 'var(--amber)'};">1. FACE</span>
            ${hasFace ? `<button class="btn btn-ghost btn-sm" style="padding:2px 6px;font-size:10px;" id="removeFacePhotoBtn">✕</button>` : ''}
          </div>
          <div class="photo-slot-preview">
            ${hasFace ? `<img src="${p.facePhotoDataUrl}" alt="Face" />` : 'Clear close-up<br/>(no hat / phone)'}
          </div>
          <label class="btn ${hasFace ? 'btn-secondary' : 'btn-primary'} btn-sm btn-full" style="cursor:pointer;">
            ${hasFace ? 'Change' : '+ Upload Face'}
            <input type="file" accept="image/*" id="facePhotoInput" class="hidden" />
          </label>
        </div>

        <div class="photo-slot-card ${hasBody ? 'filled' : ''}">
          <div class="row-between">
            <span class="mono" style="font-size:10px;font-weight:800;color:${hasBody ? 'var(--lime)' : 'var(--amber)'};">2. FULL BODY</span>
            ${hasBody ? `<button class="btn btn-ghost btn-sm" style="padding:2px 6px;font-size:10px;" id="removeBodyPhotoBtn">✕</button>` : ''}
          </div>
          <div class="photo-slot-preview">
            ${hasBody ? `<img src="${p.bodyPhotoDataUrl || p.photoDataUrl}" alt="Body" />` : 'Head-to-toe shot<br/>(best with legs)'}
          </div>
          <label class="btn ${hasBody ? 'btn-secondary' : 'btn-primary'} btn-sm btn-full" style="cursor:pointer;">
            ${hasBody ? 'Change' : '+ Upload Body'}
            <input type="file" accept="image/*" id="bodyPhotoInput" class="hidden" />
          </label>
        </div>
      </div>

      <div class="field-grid">
        <div class="field">
          <label>Height (cm) · <span class="mono" style="color:var(--lime)">${cmToFeetInches(p.heightCm)}</span></label>
          <input class="input mono" type="number" id="profHeight" value="${p.heightCm}" min="145" max="215" />
        </div>
        <div class="field">
          <label>Weight (kg) · <span class="mono" style="color:var(--cyan)">${Math.round(p.weightKg * 2.205)} lbs</span></label>
          <input class="input mono" type="number" id="profWeight" value="${p.weightKg}" min="42" max="160" />
        </div>
      </div>

      <button class="btn btn-primary btn-full" id="buildCanonicalTwinBtn" ${b.twinBuild ? 'disabled' : ''}>
        ${b.twinBuild ? 'Analyzing Build & Creating Twin...' : twin.canonicalTwinDataUrl ? '↻ Rebuild My Digital Twin' : '✦ Create My Digital Twin'}
      </button>

      ${vp?.shortBadge ? `
        <div class="calibration-callout">
          <div class="mono" style="font-size:10px;color:var(--cyan);font-weight:800;">AI INFERRED BODY PROFILE</div>
          <div style="margin-top:2px;"><strong>${esc(vp.shortBadge)}</strong> — ${esc(vp.physiqueSummary)}</div>
          ${vp.photoTip ? `<div class="muted" style="font-size:11px;margin-top:4px;">Tip: ${esc(vp.photoTip)}</div>` : ''}
        </div>
      ` : ''}

      <!-- Built Studio Twin Preview + 1-Line Instant Tweak -->
      ${twin.canonicalTwinDataUrl ? `
        <div class="render-stage" style="border-radius:16px;">
          <div class="stage-single" style="aspect-ratio:2/3;">
            <div class="stage-overlay-top">
              <span class="pill lime mono">✓ YOUR DIGITAL TWIN</span>
            </div>
            <img src="${twin.canonicalTwinDataUrl}" alt="Your Digital Twin" />
            ${b.twinBuild || b.twinRefine ? `<div class="stage-loading"><div class="spinner"></div><div style="font-weight:700;">Refining Your Twin...</div></div>` : ''}
          </div>
          <div class="stage-footer">
            <div class="row-wrap">
              <button class="filter-pill" style="padding:4px 9px;font-size:10.5px;" data-quick-tweak="Make my waist, torso, and arms noticeably leaner with a sharper V-taper">Leaner build</button>
              <button class="filter-pill" style="padding:4px 9px;font-size:10.5px;" data-quick-tweak="Make my legs slightly longer and more proportional to my height">Longer legs</button>
              <button class="filter-pill" style="padding:4px 9px;font-size:10.5px;" data-quick-tweak="Make my shoulders and chest slimmer, less bulky">Less bulky</button>
            </div>
            <div style="display:flex;gap:6px;">
              <input class="input" id="twinRefineInput" placeholder="Tweak twin (e.g. leaner waist, longer legs)..." style="padding:8px 10px;font-size:12px;" />
              <button class="btn btn-secondary btn-sm" id="twinRefineBtn" ${b.twinRefine ? 'disabled' : ''}>Refine</button>
            </div>
          </div>
        </div>
      ` : ''}
    </div>

    <!-- Zero-Form Style Calibration (Drop 1 Photo of You In Owned Clothes) -->
    <div class="card" id="ownedAnchorsCard" style="display:flex;flex-direction:column;gap:10px;">
      <div class="row-between">
        <div>
          <div style="font-size:14.5px;font-weight:800;">Improve Fit With Your Closet</div>
          <div class="muted" style="font-size:11.5px;">Drop a photo of you in clothes you already own—AI learns how lengths fit you automatically.</div>
        </div>
        <label class="btn btn-secondary btn-sm" style="cursor:pointer;flex:0 0 auto;color:var(--lime);border-color:rgba(212,255,42,0.35);">
          ${b.inferAnchor ? 'Scanning...' : '+ Add Photo'}
          <input type="file" accept="image/*" id="magicAnchorPhotoInput" class="hidden" ${b.inferAnchor ? 'disabled' : ''} />
        </label>
      </div>

      ${state.ownedAnchors.map((a) => `
        <div class="anchor-card">
          ${a.photoDataUrl ? `<img src="${a.photoDataUrl}" alt="${esc(a.label)}" />` : ''}
          <div style="flex:1;min-width:0;">
            <div style="font-size:12.5px;font-weight:700;">${esc(a.label)}</div>
            <div class="muted" style="font-size:11px;">${esc(a.fitNote || 'Calibrated automatically')}</div>
          </div>
          <button class="btn btn-ghost btn-sm" style="padding:4px 7px;" data-delete-anchor="${a.id}">✕</button>
        </div>
      `).join('')}
    </div>

    <!-- Collapsible Lab & AI Engine Settings (Keys, Model Picker, Meta SAM 3D Body, Manual Overrides) -->
    <details class="prompt-box" id="profileLabDetails" ${state.profileLabOpen ? 'open' : ''}>
      <summary>⚙ AI Engine Keys & 3D Lab Settings</summary>
      <div style="display:flex;flex-direction:column;gap:14px;margin-top:12px;" id="aiSettingsCard">
        <div class="field">
          <label>Active Provider</label>
          <select class="select" id="providerSelect">
            ${ps.providers.map((prov) => `
              <option value="${prov.id}" ${prov.id === ps.activeProvider ? 'selected' : ''}>
                ${esc(prov.name)} ${prov.id !== 'demo' ? (prov.hasKey ? '✓' : '(Add Key)') : ''}
              </option>
            `).join('')}
          </select>
        </div>

        <div class="field">
          <label>Model</label>
          <select class="select mono" id="modelSelect">
            ${activeProviderObj.models.map((m) => `
              <option value="${esc(m.id)}" ${m.id === ps.activeModel ? 'selected' : ''}>${esc(m.label)}</option>
            `).join('')}
          </select>
        </div>

        <div class="field">
          <label>fal.ai Key — all-in-one (Nano Banana, Seedream, Kling, FASHN, VLM, SAM 3D · ${badgeForKey(ps, 'fal')})</label>
          <input class="input mono" type="password" id="keyFal" placeholder="fal key... (blank keeps current)" autocomplete="off" />
        </div>
        <div class="field">
          <label>Google Gemini Direct Key (${badgeForKey(ps, 'gemini')})</label>
          <input class="input mono" type="password" id="keyGemini" placeholder="AIza... (optional)" autocomplete="off" />
        </div>
        <div class="field">
          <label>OpenAI Key (${badgeForKey(ps, 'openai')})</label>
          <input class="input mono" type="password" id="keyOpenAI" placeholder="sk-... (optional)" autocomplete="off" />
        </div>

        <button class="btn btn-primary btn-full" id="saveProviderBtn">Save AI Engine Settings</button>

        <!-- Experimental 3D Body Lab (Meta SAM 3D Body + Trellis 2) -->
        <div style="border-top:1px solid var(--border);padding-top:12px;display:flex;flex-direction:column;gap:10px;">
          <div class="section-eyebrow">3D MESH LAB (RUNS ON YOUR APPROVED STUDIO TWIN)</div>
          <div class="row-between" style="gap:8px;">
            <button class="btn btn-secondary btn-sm" style="flex:1;" id="runSam3DBtn" ${b.sam3d ? 'disabled' : ''}>
              ${b.sam3d ? 'Running SAM 3D...' : '✦ Meta SAM 3D Body (~$0.02)'}
            </button>
            <button class="btn btn-ghost btn-sm" style="flex:1;" id="runTrellis3DBtn" ${b.trellis ? 'disabled' : ''}>
              ${b.trellis ? 'Running Trellis...' : '+ Textured 3D (Trellis 2)'}
            </button>
          </div>
          ${samGlb ? `
            <div class="twin-asset-box">
              <div class="twin-asset-media" style="aspect-ratio:1/1;">
                <model-viewer src="${esc(samGlb)}" camera-orbit="180deg 85deg auto" camera-controls auto-rotate shadow-intensity="1" alt="3D Body Mesh"></model-viewer>
              </div>
              <div class="twin-asset-footer">
                <span class="mono" style="color:var(--cyan);">${twin.textured3d?.glbUrl ? 'TRELLIS 2 GLB' : 'META SAM 3D MHR'}</span>
                <a href="${esc(samGlb)}" target="_blank" rel="noopener" class="mono" style="color:var(--ink);">↓ Download .glb</a>
              </div>
            </div>
          ` : ''}
        </div>
      </div>
    </details>

    <!-- Wardrobe History -->
    ${state.renders.length ? `
      <div class="card" style="display:flex;flex-direction:column;gap:10px;">
        <div class="section-eyebrow">RECENT LOOKS (${state.renders.length})</div>
        <div class="gallery-grid">
          ${state.renders.slice(0, 9).map((r) => `
            <div class="gallery-thumb" data-load-render="${r.id}">
              <img src="${r.imageDataUrl}" alt="${esc(r.packTitle)}" />
              <span>${esc(r.sizes?.top || r.sizes?.outerwear || 'M')}</span>
            </div>
          `).join('')}
        </div>
      </div>
    ` : ''}
  `;

  // Bind Profile Events
  document.getElementById('profileLabDetails')?.addEventListener('toggle', (e) => {
    state.profileLabOpen = e.target.open;
  });

  const saveHeightWeight = async () => {
    const h = Number(document.getElementById('profHeight').value);
    const w = Number(document.getElementById('profWeight').value);
    if (!h || !w) return;
    const res = await api('/api/profile', {
      method: 'PUT',
      body: JSON.stringify({ heightCm: h, weightKg: w, recalculateMeasurements: true })
    });
    state.profile = res.profile;
    state.packs = res.packs;
    await evaluateStudioSizing();
    renderDropsTab();
    renderStudioTab();
  };

  document.getElementById('profHeight')?.addEventListener('change', saveHeightWeight);
  document.getElementById('profWeight')?.addEventListener('change', saveHeightWeight);

  document.getElementById('facePhotoInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await compressImageFile(file, 1024);
    const res = await api('/api/profile', { method: 'PUT', body: JSON.stringify({ facePhotoDataUrl: dataUrl }) });
    state.profile = res.profile;
    showToast('Face photo saved');
    renderProfileTab();
  });

  document.getElementById('removeFacePhotoBtn')?.addEventListener('click', async () => {
    const res = await api('/api/profile', { method: 'PUT', body: JSON.stringify({ facePhotoDataUrl: null }) });
    state.profile = res.profile;
    renderProfileTab();
  });

  document.getElementById('bodyPhotoInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await compressImageFile(file, 1024);
    const res = await api('/api/profile', { method: 'PUT', body: JSON.stringify({ bodyPhotoDataUrl: dataUrl }) });
    state.profile = res.profile;
    showToast('Body photo saved');
    renderProfileTab();
  });

  document.getElementById('removeBodyPhotoBtn')?.addEventListener('click', async () => {
    const res = await api('/api/profile', { method: 'PUT', body: JSON.stringify({ bodyPhotoDataUrl: null, photoDataUrl: null }) });
    state.profile = res.profile;
    renderProfileTab();
  });

  // One-click Magic Twin Builder (auto-saves height/weight -> VLM body analysis -> 2:3 Studio Twin!)
  document.getElementById('buildCanonicalTwinBtn')?.addEventListener('click', async () => {
    await saveHeightWeight();
    state.busy.twinBuild = true;
    renderProfileTab();
    try {
      const preferredModel =
        state.providerStatus?.activeProvider === 'gemini'
          ? 'gemini-3-pro-image-preview'
          : 'fal-ai/nano-banana-pro/edit';
      const res = await api('/api/twin/canonical', {
        method: 'POST',
        body: JSON.stringify({ model: preferredModel })
      });
      state.digitalTwin = res.digitalTwin;
      if (res.profile) state.profile = res.profile;
      if (res.packs) state.packs = res.packs;
      await evaluateStudioSizing();
      showToast(`Digital Twin ready (${(res.durationMs / 1000).toFixed(1)}s)!`);
      renderAll();
    } catch (err) {
      showToast(`Twin error: ${err.message}`);
    } finally {
      state.busy.twinBuild = false;
      renderProfileTab();
    }
  });

  const runRefine = async (noteText) => {
    const note = (noteText || document.getElementById('twinRefineInput')?.value || '').trim();
    if (!note) return showToast('Enter a tweak like "leaner waist, longer legs"');
    state.busy.twinRefine = true;
    renderProfileTab();
    try {
      const res = await api('/api/twin/refine', {
        method: 'POST',
        body: JSON.stringify({ refineNote: note })
      });
      state.digitalTwin = res.digitalTwin;
      showToast('Digital Twin refined!');
      renderAll();
    } catch (err) {
      showToast(`Refine error: ${err.message}`);
    } finally {
      state.busy.twinRefine = false;
      renderProfileTab();
    }
  };

  document.getElementById('twinRefineBtn')?.addEventListener('click', () => runRefine());
  root.querySelectorAll('[data-quick-tweak]').forEach((btn) => {
    btn.addEventListener('click', () => runRefine(btn.dataset.quickTweak));
  });

  // Zero-form Owned Clothes Photo Inference!
  document.getElementById('magicAnchorPhotoInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    state.busy.inferAnchor = true;
    renderProfileTab();
    try {
      const dataUrl = await compressImageFile(file, 1024);
      const res = await api('/api/anchors/infer-from-photo', {
        method: 'POST',
        body: JSON.stringify({ photoDataUrl: dataUrl })
      });
      state.ownedAnchors = res.ownedAnchors;
      await evaluateStudioSizing();
      showToast(`Learned fit from "${res.anchor.label}"!`);
      renderAll();
    } catch (err) {
      showToast(`Could not scan closet photo: ${err.message}`);
    } finally {
      state.busy.inferAnchor = false;
      renderProfileTab();
    }
  });

  root.querySelectorAll('[data-delete-anchor]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await api(`/api/anchors/${encodeURIComponent(btn.dataset.deleteAnchor)}`, { method: 'DELETE' });
      state.ownedAnchors = res.ownedAnchors;
      await evaluateStudioSizing();
      renderProfileTab();
      renderStudioTab();
    });
  });

  // Lab: SAM 3D Body & Trellis 2
  document.getElementById('runSam3DBtn')?.addEventListener('click', async () => {
    state.busy.sam3d = true;
    renderProfileTab();
    try {
      const res = await api('/api/twin/sam3d', { method: 'POST', body: JSON.stringify({}) });
      state.digitalTwin = res.digitalTwin;
      showToast('Meta SAM 3D Body mesh ready!');
      renderProfileTab();
    } catch (err) {
      showToast(`SAM 3D error: ${err.message}`);
    } finally {
      state.busy.sam3d = false;
      renderProfileTab();
    }
  });

  document.getElementById('runTrellis3DBtn')?.addEventListener('click', async () => {
    state.busy.trellis = true;
    renderProfileTab();
    try {
      const res = await api('/api/twin/trellis', { method: 'POST', body: JSON.stringify({}) });
      state.digitalTwin = res.digitalTwin;
      showToast('Textured 3D Avatar ready!');
      renderProfileTab();
    } catch (err) {
      showToast(`Trellis 2 error: ${err.message}`);
    } finally {
      state.busy.trellis = false;
      renderProfileTab();
    }
  });

  // Provider settings
  document.getElementById('providerSelect')?.addEventListener('change', (e) => {
    const newProv = e.target.value;
    const provObj = state.providerStatus.providers.find((x) => x.id === newProv);
    state.providerStatus.activeProvider = newProv;
    state.providerStatus.activeModel = provObj?.models?.[0]?.id || '';
    renderProfileTab();
  });

  document.getElementById('saveProviderBtn')?.addEventListener('click', async () => {
    const payload = {
      provider: document.getElementById('providerSelect').value,
      model: document.getElementById('modelSelect').value
    };
    const fKey = document.getElementById('keyFal').value.trim();
    const gKey = document.getElementById('keyGemini').value.trim();
    const oKey = document.getElementById('keyOpenAI').value.trim();
    if (fKey) payload.falApiKey = fKey;
    if (gKey) payload.geminiApiKey = gKey;
    if (oKey) payload.openaiApiKey = oKey;

    const { providerStatus } = await api('/api/settings/providers', {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
    state.providerStatus = providerStatus;
    updateHeaderProviderChip();
    renderProfileTab();
    renderStudioTab();
    showToast('AI Engine saved');
  });

  root.querySelectorAll('[data-load-render]').forEach((el) => {
    el.addEventListener('click', async () => {
      const render = state.renders.find((r) => r.id === el.dataset.loadRender);
      if (!render) return;
      await loadPackIntoStudio(render.packId, {
        configuredItems: render.configuredItems,
        sizes: render.sizes,
        sceneId: render.sceneId
      });
      state.studio.currentRender = render;
      renderStudioTab();
      switchTab('studio');
    });
  });
}

function badgeForKey(ps, id) {
  const p = ps.providers.find((x) => x.id === id);
  if (!p?.hasKey) return 'not set';
  return p.keySource === 'env' ? 'active via .env' : 'saved';
}

// =========================================================================
// MODALS (COMMENTS, SHARE, COP)
// =========================================================================
function openModal(title, html) {
  document.getElementById('modalTitle').textContent = title;
  document.getElementById('modalBody').innerHTML = html;
  document.getElementById('modalBackdrop').classList.remove('hidden');
}

function closeModal() {
  document.getElementById('modalBackdrop').classList.add('hidden');
}

function openCommentsModal(packId) {
  const pack = state.packs.find((p) => p.id === packId);
  if (!pack) return;
  const comments = pack.social?.comments || [];

  openModal(`${pack.title} · Discussion`, `
    <div style="display:flex;gap:8px;margin-bottom:12px;">
      <input class="input" id="newCommentInput" placeholder="Drop sizing advice or thoughts..." />
      <button class="btn btn-primary btn-sm" id="postCommentBtn">Post</button>
    </div>
    <div style="display:flex;flex-direction:column;gap:8px;">
      ${comments.map((c) => `
        <div class="card" style="padding:10px 12px;background:var(--surface-2);">
          <div style="font-size:11.5px;font-weight:700;color:var(--lime);margin-bottom:3px;">${esc(c.handle)}</div>
          <div style="font-size:13px;line-height:1.4;">${esc(c.text)}</div>
        </div>
      `).join('')}
    </div>
  `);

  document.getElementById('postCommentBtn')?.addEventListener('click', async () => {
    const text = document.getElementById('newCommentInput').value.trim();
    if (!text) return;
    const { comment } = await api(`/api/packs/${encodeURIComponent(packId)}/comments`, {
      method: 'POST',
      body: JSON.stringify({ text })
    });
    pack.social.comments.unshift(comment);
    renderDropsTab();
    openCommentsModal(packId);
  });
}

function openShareModal() {
  const render = state.studio.currentRender;
  if (!render) return showToast('Tap "Try On Me" first before posting!');

  openModal('Post Fit Check', `
    <div style="display:flex;gap:12px;align-items:center;margin-bottom:12px;">
      <img src="${render.imageDataUrl}" alt="Preview" style="width:74px;height:110px;object-fit:cover;border-radius:12px;border:1px solid var(--border);" />
      <div style="flex:1;">
        <div style="font-weight:700;font-size:14px;">${esc(render.packTitle)}</div>
        <div class="muted mono" style="font-size:11px;margin-top:4px;">${render.overallFitScore}% match · ${esc(render.sizes.top || 'M')} / ${esc(render.sizes.bottom || 'M')}</div>
      </div>
    </div>
    <div class="field" style="margin-bottom:12px;">
      <label>Caption</label>
      <textarea class="textarea" id="shareCaption" rows="3" placeholder="Cop or drop?"></textarea>
    </div>
    <button class="btn btn-primary btn-full" id="confirmPublishBtn">Publish to Feed</button>
  `);

  document.getElementById('confirmPublishBtn')?.addEventListener('click', async () => {
    const caption = document.getElementById('shareCaption').value.trim();
    const { post } = await api('/api/feed/publish', {
      method: 'POST',
      body: JSON.stringify({ renderId: render.id, caption })
    });
    state.feedPosts.unshift(post);
    closeModal();
    renderFeedTab();
    switchTab('feed');
    showToast('Posted to community feed!');
  });
}

function openCopModal() {
  const ev = state.studio.evaluation;
  const pack = state.packs.find((p) => p.id === state.studio.packId);
  if (!ev || !pack) return;

  const rows = Object.entries(ev.slots).map(([slot, r]) => `
    <div class="row-between" style="padding:10px 0;border-bottom:1px solid var(--border);">
      <div>
        <div class="mono" style="font-size:10px;color:var(--ink-muted);">${slot.toUpperCase()} · SIZE ${esc(r.selectedSize)} · ${esc(r.verdict)}</div>
        <div style="font-size:13px;font-weight:700;">${esc(r.garment.brand)} — ${esc(r.garment.name)}</div>
      </div>
      <div class="mono" style="font-weight:800;">$${r.garment.price}</div>
    </div>
  `).join('');

  openModal(`Cop ${pack.title}`, `
    <div style="margin-bottom:10px;">${rows}</div>
    <div class="row-between" style="padding:8px 0 14px;">
      <div>
        <div style="font-size:12px;color:var(--ink-muted);">Pack Bundle (-${ev.bundleDiscountPct}%)</div>
        <div class="mono" style="font-size:20px;font-weight:900;color:var(--lime);">$${ev.bundlePrice} <span style="font-size:12px;color:var(--ink-dim);text-decoration:line-through;">$${ev.totalPrice}</span></div>
      </div>
      <span class="pill lime mono">SIZES LOCKED</span>
    </div>
    <button class="btn btn-primary btn-full" id="confirmCopOrderBtn">Reserve Drop Pack ($${ev.bundlePrice})</button>
  `);

  document.getElementById('confirmCopOrderBtn')?.addEventListener('click', () => {
    closeModal();
    showToast(`Reserved ${pack.title} in your exact sizes!`);
  });
}

// === CLIENT IMAGE COMPRESSION ===
function compressImageFile(file, maxDim = 1024) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.88));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

init();
