// FITDROP v1 MVP + Path 1 3D Parametric Blueprint & In-Context Owned-Clothes Calibration
import {
  buildParametricFitScene,
  render3DSceneToCanvas,
  exportClean3DGuides
} from './fit3d.js';

const state = {
  activeTab: 'drops',
  dropEndsAt: null,
  sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
  shoeSizes: ['7', '8', '9', '10', '11', '12', '13'],
  scenePresets: [],
  garments: {},
  garmentRefs: {},
  ownedAnchors: [],
  packs: [],
  profile: null,
  feedPosts: [],
  renders: [],
  providerStatus: null,

  // Fit Studio working state
  studio: {
    packId: null,
    configuredItems: {},
    sizes: {},
    disabledSlots: [], // e.g. ['outerwear'] to clearly inspect a cropped tee!
    measurementOverrides: {}, // e.g. { top: { lengthCm: 54, chestCm: 122 } }
    activeSlot: 'top',
    sceneId: 'soho-daylight',
    stageMode: 'blueprint', // 'blueprint' | 'depth' | 'render' | 'compare'
    yawRad: 0.14,
    show3DGuides: true,
    includeBlueprint3D: true,
    includeOwnedAnchors: true,
    evaluation: null,
    currentRender: null,
    compareResult: null,
    compareSizeA: 'S',
    compareSizeB: 'XL',
    isGenerating: false,
    lastFallbackReason: null
  }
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
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3400);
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
  registerServiceWorker();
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
    state.packs = data.packs;
    state.profile = data.profile;
    state.feedPosts = data.feedPosts;
    state.renders = data.renders;
    state.providerStatus = data.providerStatus;

    updateHeaderProviderChip();
    startCountdownTicker();

    // Pre-load first pack into Fit Studio (with cropped boxy tee ready to inspect!)
    await loadPackIntoStudio(state.packs[0].id);
    renderAll();
  } catch (err) {
    showToast(`Failed to load app: ${err.message}`);
  }
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
}

function bindGlobalEvents() {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.nav));
  });

  document.getElementById('providerQuickBtn').addEventListener('click', () => {
    switchTab('profile');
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
  if (tabName === 'studio') {
    requestAnimationFrame(() => drawStudio3DCanvas());
  }
}

function updateHeaderProviderChip() {
  const ps = state.providerStatus;
  if (!ps) return;
  const active = ps.providers.find((p) => p.id === ps.activeProvider);
  const label = active ? active.name.replace(' (Instant)', '') : 'Demo Studio';
  document.getElementById('providerQuickLabel').textContent = label;
  const dot = document.getElementById('providerDot');
  dot.classList.toggle('live', ps.activeProvider !== 'demo' && active?.hasKey);
}

function startCountdownTicker() {
  const update = () => {
    if (!state.dropEndsAt) return;
    const diff = Math.max(0, new Date(state.dropEndsAt).getTime() - Date.now());
    const d = Math.floor(diff / 86_400_000);
    const h = Math.floor((diff % 86_400_000) / 3_600_000);
    const m = Math.floor((diff % 3_600_000) / 60_000);
    const s = Math.floor((diff % 60_000) / 1000);
    const set = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(v).padStart(2, '0');
    };
    set('cdDays', d);
    set('cdHours', h);
    set('cdMins', m);
    set('cdSecs', s);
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
// TAB 1: WEEKLY DROPS
// =========================================================================
function renderDropsTab() {
  const root = document.getElementById('tab-drops');
  const p = state.profile;
  const bodySummary = p
    ? `${cmToFeetInches(p.heightCm)} · ${p.weightKg}kg · ${p.fitPreference} fit`
    : 'Configure body twin';

  const cardsHtml = state.packs.map((pack) => {
    const cop = pack.social?.cop || 0;
    const drop = pack.social?.drop || 0;
    const totalVotes = Math.max(1, cop + drop);
    const copPct = Math.round((cop / totalVotes) * 100);
    const [g1, g2, g3] = pack.heroGradient || ['#19191f', '#272730', '#111115'];

    const slotOrder = ['outerwear', 'top', 'bottom', 'footwear', 'accessory'];
    const swatches = slotOrder.map((slot) => {
      const gid = pack.defaultItems[slot];
      const g = state.garments[gid];
      const recSize = pack.recommendedSizes[slot] || 'M';
      return `
        <div class="swatch-tile">
          <div class="swatch-color" style="background:${esc(g?.swatch || '#333')}"></div>
          <span class="swatch-slot">${slot.slice(0, 5)}</span>
          <span class="swatch-size">${esc(recSize)}</span>
        </div>
      `;
    }).join('');

    return `
      <article class="pack-card">
        <div class="pack-hero" style="background: linear-gradient(145deg, ${g1} 0%, ${g2} 55%, ${g3} 100%);">
          <div class="pack-badge-row">
            <span class="pill mono">${esc(pack.dropCode)}</span>
            <span class="pill lime mono">FIT SCORE ${pack.overallFitScore}%</span>
          </div>
          <h3 class="pack-title">${esc(pack.title)}</h3>
          <p class="pack-sub">${esc(pack.subtitle)}</p>
          <div class="swatch-strip">${swatches}</div>
        </div>

        <div class="pack-body">
          <div class="row-between">
            <div>
              <div style="font-size:12px;font-weight:700;">Curated by ${esc(pack.stylist.handle)}</div>
              <div class="muted" style="font-size:11px;">${esc(pack.stylist.role)} · ${pack.vibeTags.join(' · ')}</div>
            </div>
            <div style="text-align:right;">
              <div class="mono" style="font-size:15px;font-weight:800;">$${pack.bundlePrice}</div>
              <div class="muted mono" style="font-size:10px;text-decoration:line-through;">$${pack.totalPrice} (-${pack.bundleDiscountPct}%)</div>
            </div>
          </div>

          <div>
            <div class="row-between" style="margin-bottom:5px;font-size:11px;">
              <span class="mono" style="color:var(--lime);font-weight:700;">COP ${copPct}% (${cop})</span>
              <span class="mono" style="color:var(--ink-dim);">DROP ${100 - copPct}% (${drop})</span>
            </div>
            <div class="cop-meter-track">
              <div class="cop-meter-fill" style="width:${copPct}%"></div>
            </div>
          </div>

          <div class="vote-bar">
            <button class="vote-btn ${pack.social?.userVote === 'cop' ? 'voted-cop' : ''}" data-pack-vote="${pack.id}" data-action="cop">▲ Cop</button>
            <button class="vote-btn ${pack.social?.userVote === 'drop' ? 'voted-drop' : ''}" data-pack-vote="${pack.id}" data-action="drop">▼ Drop</button>
            <button class="vote-btn ${pack.social?.saved ? 'saved' : ''}" data-pack-vote="${pack.id}" data-action="save" title="Save pack">${pack.social?.saved ? '★' : '☆'}</button>
            <button class="vote-btn" data-pack-comments="${pack.id}" title="Comments">💬 ${pack.social?.comments?.length || 0}</button>
          </div>

          <button class="btn btn-primary btn-full" data-open-studio="${pack.id}">
            Open 3D Fit Blueprint & AI Try-On →
          </button>
        </div>
      </article>
    `;
  }).join('');

  root.innerHTML = `
    <div class="drop-banner">
      <div class="row-between">
        <div>
          <div class="section-eyebrow">WEEKLY CURATED PACKS</div>
          <h1 class="section-title">Drop 052 // Winter Archive</h1>
        </div>
        <span class="pill cyan mono">${esc(bodySummary)}</span>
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

  root.querySelectorAll('[data-pack-vote]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const packId = btn.dataset.packVote;
      const action = btn.dataset.action;
      const { social } = await api(`/api/packs/${encodeURIComponent(packId)}/vote`, {
        method: 'POST',
        body: JSON.stringify({ action })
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
// TAB 2: FIT STUDIO (3D BLUEPRINT + DEPTH MAP + MULTI-CONTEXT AI TRY-ON)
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
  state.studio.stageMode = 'blueprint';
  state.studio.compareResult = null;
  state.studio.lastFallbackReason = null;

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

function drawStudio3DCanvas() {
  const canvas = document.getElementById('fit3dCanvas');
  const s = state.studio;
  if (!canvas || !state.profile || !s.evaluation) return;
  const mode = s.stageMode === 'depth' ? 'depth' : 'blueprint';
  const scene = buildParametricFitScene({ profile: state.profile, evaluation: s.evaluation });
  const topSlot = s.evaluation.slots.top;

  render3DSceneToCanvas(canvas, scene, {
    yawRad: s.yawRad,
    mode,
    showGuides: s.show3DGuides && mode === 'blueprint',
    topIsCropped: Boolean(topSlot?.isCropped),
    cropDeltaCm: Math.abs(topSlot?.deltas?.hemDeltaFromWaistCm || 0),
    outerSize: s.evaluation.slots.outerwear?.selectedSize || '',
    topSize: topSlot?.selectedSize || '',
    bottomSize: s.evaluation.slots.bottom?.selectedSize || ''
  });
}

async function generateStudioTryOn({ forceProvider = null } = {}) {
  const s = state.studio;
  s.isGenerating = true;
  renderStudioTab();

  try {
    // Export clean front-facing 3D Blueprint PNG & Z-Buffer Depth Map PNG (zero HUD text!)
    const { blueprintPngDataUrl, depthMapPngDataUrl } = exportClean3DGuides({
      profile: state.profile,
      evaluation: s.evaluation,
      yawRad: 0.08 // subtle natural front angle
    });

    const provider = forceProvider || state.providerStatus?.activeProvider || 'demo';
    const data = await api('/api/tryon/generate', {
      method: 'POST',
      body: JSON.stringify({
        packId: s.packId,
        configuredItems: s.configuredItems,
        sizes: s.sizes,
        disabledSlots: s.disabledSlots,
        measurementOverrides: s.measurementOverrides,
        sceneId: s.sceneId,
        provider,
        blueprintPngDataUrl,
        depthMapPngDataUrl,
        includeBlueprint3D: s.includeBlueprint3D,
        includeOwnedAnchors: s.includeOwnedAnchors
      })
    });

    s.currentRender = data.render;
    s.evaluation = data.evaluation;
    s.lastFallbackReason = data.fallbackReason || null;
    s.stageMode = 'render';

    state.renders.unshift(data.render);
    if (data.fallbackReason) {
      showToast(data.fallbackReason);
    } else {
      showToast(`Generated via ${data.render.provider.toUpperCase()} (${data.render.refsUsed || 0} refs · ${(data.render.durationMs / 1000).toFixed(1)}s)`);
    }
    renderProfileTab();
  } catch (err) {
    showToast(`Generation error: ${err.message}`);
  } finally {
    s.isGenerating = false;
    renderStudioTab();
  }
}

async function runSizeComparison(slot, sizeA, sizeB) {
  const s = state.studio;
  s.isGenerating = true;
  s.stageMode = 'compare';
  s.compareSizeA = sizeA;
  s.compareSizeB = sizeB;
  renderStudioTab();

  try {
    // Evaluate & export clean 3D Blueprints + Depth Maps for BOTH Size A and Size B!
    const [evalARes, evalBRes] = await Promise.all([
      api('/api/sizing/evaluate', {
        method: 'POST',
        body: JSON.stringify({
          packId: s.packId,
          configuredItems: s.configuredItems,
          sizes: { ...s.sizes, [slot]: sizeA },
          disabledSlots: s.disabledSlots
        })
      }),
      api('/api/sizing/evaluate', {
        method: 'POST',
        body: JSON.stringify({
          packId: s.packId,
          configuredItems: s.configuredItems,
          sizes: { ...s.sizes, [slot]: sizeB },
          disabledSlots: s.disabledSlots
        })
      })
    ]);

    const guidesA = exportClean3DGuides({ profile: state.profile, evaluation: evalARes.evaluation, yawRad: 0.08 });
    const guidesB = exportClean3DGuides({ profile: state.profile, evaluation: evalBRes.evaluation, yawRad: 0.08 });

    const provider = state.providerStatus?.activeProvider || 'demo';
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
        provider,
        blueprintAPngDataUrl: guidesA.blueprintPngDataUrl,
        depthMapAPngDataUrl: guidesA.depthMapPngDataUrl,
        blueprintBPngDataUrl: guidesB.blueprintPngDataUrl,
        depthMapBPngDataUrl: guidesB.depthMapPngDataUrl,
        includeBlueprint3D: s.includeBlueprint3D,
        includeOwnedAnchors: s.includeOwnedAnchors
      })
    });
    s.compareResult = data;
    showToast(`Comparing ${slot.toUpperCase()} Size ${sizeA} vs ${sizeB}`);
  } catch (err) {
    s.stageMode = 'blueprint';
    showToast(`Compare failed: ${err.message}`);
  } finally {
    s.isGenerating = false;
    renderStudioTab();
  }
}

function getSlotGarmentOptions(pack, slot) {
  const ids = [...(pack.slots[slot] || [])];
  // Also include any user-created custom garments matching this slot!
  for (const g of Object.values(state.garments)) {
    if (g.isCustom && g.slot === slot && !ids.includes(g.id)) {
      ids.unshift(g.id);
    }
  }
  return ids.map((id) => state.garments[id]).filter(Boolean);
}

function countTotalGarmentRefs(configuredItems, disabledSlots) {
  let count = 0;
  const off = new Set(disabledSlots || []);
  for (const [slot, gid] of Object.entries(configuredItems || {})) {
    if (off.has(slot)) continue;
    const refs = state.garmentRefs[gid];
    if (!refs) continue;
    count += (refs.productPhotos?.length || 0) + (refs.modelPhotos?.length || 0);
  }
  return count;
}

function renderStudioTab() {
  const root = document.getElementById('tab-studio');
  const s = state.studio;
  const pack = state.packs.find((p) => p.id === s.packId) || state.packs[0];
  if (!pack || !s.evaluation) {
    root.innerHTML = `<div class="card muted">Loading Fit Studio...</div>`;
    return;
  }

  const outerwearOff = s.disabledSlots.includes('outerwear');
  const activeSlotDisabled = s.disabledSlots.includes(s.activeSlot);
  const slotReport = s.evaluation.slots[s.activeSlot] || null;
  const activeGarmentId = s.configuredItems[s.activeSlot];
  const activeGarment = state.garments[activeGarmentId];
  const activeRefs = state.garmentRefs[activeGarmentId] || {
    productPhotos: [],
    modelPhotos: [],
    modelStats: { heightCm: null, weightKg: null, wearingSize: '' }
  };

  const slotOptions = getSlotGarmentOptions(pack, s.activeSlot);
  const activeProviderName = state.providerStatus?.providers.find((p) => p.id === state.providerStatus.activeProvider)?.name || 'Demo Studio';
  const totalGarmentRefCount = countTotalGarmentRefs(s.configuredItems, s.disabledSlots);
  const anchorPhotoCount = (state.ownedAnchors || []).filter((a) => a.photoDataUrl).length;

  const isSizableApparel = slotReport && !slotReport.garment.isFootwear && !slotReport.garment.isAccessory;
  const sizeChoices = slotReport?.garment?.isFootwear ? state.shoeSizes : state.sizes;

  const matchingCalibrations = (s.evaluation.calibrations || []).filter((c) => c.targetSlot === s.activeSlot);

  // Stage Content based on stageMode
  let stageContentHtml = '';
  if (s.stageMode === 'blueprint' || s.stageMode === 'depth') {
    const topSlot = s.evaluation.slots.top;
    stageContentHtml = `
      <div class="canvas-3d-wrap" id="canvas3dWrap">
        <div class="stage-overlay-top">
          <span class="pill lime mono">FIT ${s.evaluation.overallFitScore}/100</span>
          ${topSlot?.isCropped
            ? `<span class="pill cyan mono">CROPPED ${Math.abs(topSlot.deltas.hemDeltaFromWaistCm)}cm ABOVE WAIST</span>`
            : `<span class="pill mono">${s.stageMode === 'depth' ? 'Z-BUFFER DEPTH MAP' : 'DRAG TO SPIN 360°'}</span>`}
        </div>
        <canvas id="fit3dCanvas" width="720" height="1080"></canvas>
        <div class="canvas-controls-bottom">
          <div style="display:flex;gap:4px;">
            <button class="cam-btn ${Math.abs(s.yawRad) < 0.18 ? 'active' : ''}" data-cam-yaw="0">Front</button>
            <button class="cam-btn ${Math.abs(s.yawRad - 0.55) < 0.25 ? 'active' : ''}" data-cam-yaw="0.55">3/4</button>
            <button class="cam-btn ${Math.abs(s.yawRad - 1.45) < 0.25 ? 'active' : ''}" data-cam-yaw="1.45">Side</button>
            <button class="cam-btn ${Math.abs(Math.abs(s.yawRad) - Math.PI) < 0.3 ? 'active' : ''}" data-cam-yaw="3.14">Back</button>
          </div>
          ${s.stageMode === 'blueprint'
            ? `<button class="cam-btn ${s.show3DGuides ? 'active' : ''}" id="toggle3DGuidesBtn">Lines ${s.show3DGuides ? 'ON' : 'OFF'}</button>`
            : `<span class="cam-btn active">FLUX Depth Ready</span>`}
        </div>
      </div>
    `;
  } else if (s.stageMode === 'compare' && s.compareResult) {
    stageContentHtml = `
      <div class="stage-compare">
        <div class="compare-pane">
          <img src="${s.compareResult.left.imageDataUrl}" alt="Size ${esc(s.compareResult.left.size)}" />
          <div class="compare-tag">
            <span>${esc(s.compareResult.compareSlot.toUpperCase())} ${esc(s.compareResult.left.size)}</span>
            <span style="color:var(--lime)">${esc(s.compareResult.left.evaluation.slots[s.compareResult.compareSlot]?.deltas?.garmentLengthCm ? `${s.compareResult.left.evaluation.slots[s.compareResult.compareSlot].deltas.garmentLengthCm}cm` : '')}</span>
          </div>
        </div>
        <div class="compare-pane">
          <img src="${s.compareResult.right.imageDataUrl}" alt="Size ${esc(s.compareResult.right.size)}" />
          <div class="compare-tag">
            <span>${esc(s.compareResult.compareSlot.toUpperCase())} ${esc(s.compareResult.right.size)}</span>
            <span style="color:var(--cyan)">${esc(s.compareResult.right.evaluation.slots[s.compareResult.compareSlot]?.deltas?.garmentLengthCm ? `${s.compareResult.right.evaluation.slots[s.compareResult.compareSlot].deltas.garmentLengthCm}cm` : '')}</span>
          </div>
        </div>
      </div>
    `;
  } else {
    stageContentHtml = `
      <div class="stage-single">
        <div class="stage-overlay-top">
          <span class="pill lime mono">FIT ${s.evaluation.overallFitScore}/100</span>
          <span class="pill mono">${esc((s.currentRender?.provider || 'demo').toUpperCase())} · ${s.currentRender?.refsUsed || 0} REFS</span>
        </div>
        ${s.currentRender
          ? `<img src="${s.currentRender.imageDataUrl}" alt="Generated try-on preview" />`
          : `<div class="muted" style="padding:20px;text-align:center;">Tap <strong>Generate Me In Fit</strong> below to render photorealistically using your 3D Blueprint + Context Refs.</div>`}
      </div>
    `;
  }

  // Live Measurement Sliders for active garment (lets user test exact crop length / boxy chest live!)
  let slidersHtml = '';
  if (isSizableApparel && slotReport.spec) {
    const sp = slotReport.spec;
    const hasOverride = Boolean(s.measurementOverrides[s.activeSlot]);
    if (s.activeSlot === 'top' || s.activeSlot === 'outerwear') {
      const minLen = s.activeSlot === 'outerwear' && sp.lengthCm > 90 ? 90 : 44;
      const maxLen = s.activeSlot === 'outerwear' && sp.lengthCm > 90 ? 128 : 82;
      slidersHtml = `
        <div style="border-top:1px solid var(--border);padding-top:10px;display:flex;flex-direction:column;gap:8px;">
          <div class="row-between">
            <span class="section-eyebrow">LIVE CM FIT OVERRIDE (UPDATES 3D LIVE)</span>
            ${hasOverride ? `<button class="btn btn-ghost btn-sm" style="padding:3px 7px;font-size:10px;" id="resetMeasureOverrideBtn">Reset Chart</button>` : ''}
          </div>
          <div class="slider-row">
            <div class="row-between" style="font-size:11px;">
              <span>Garment Length (Crop ↔ Long)</span>
              <strong class="mono" style="color:${slotReport.isCropped ? 'var(--lime)' : 'var(--ink)'}">${sp.lengthCm} cm</strong>
            </div>
            <input type="range" min="${minLen}" max="${maxLen}" step="0.5" value="${sp.lengthCm}" data-measure-slider="lengthCm" />
          </div>
          <div class="field-grid">
            <div class="slider-row">
              <div class="row-between" style="font-size:10.5px;"><span>Chest</span><strong class="mono">${sp.chestCm}cm</strong></div>
              <input type="range" min="86" max="156" step="1" value="${sp.chestCm}" data-measure-slider="chestCm" />
            </div>
            <div class="slider-row">
              <div class="row-between" style="font-size:10.5px;"><span>Shoulder</span><strong class="mono">${sp.shoulderCm}cm</strong></div>
              <input type="range" min="40" max="66" step="0.5" value="${sp.shoulderCm}" data-measure-slider="shoulderCm" />
            </div>
          </div>
        </div>
      `;
    } else if (s.activeSlot === 'bottom') {
      slidersHtml = `
        <div style="border-top:1px solid var(--border);padding-top:10px;display:flex;flex-direction:column;gap:8px;">
          <div class="row-between">
            <span class="section-eyebrow">LIVE CM FIT OVERRIDE (UPDATES 3D LIVE)</span>
            ${hasOverride ? `<button class="btn btn-ghost btn-sm" style="padding:3px 7px;font-size:10px;" id="resetMeasureOverrideBtn">Reset Chart</button>` : ''}
          </div>
          <div class="field-grid">
            <div class="slider-row">
              <div class="row-between" style="font-size:10.5px;"><span>Inseam</span><strong class="mono">${sp.inseamCm}cm</strong></div>
              <input type="range" min="64" max="90" step="0.5" value="${sp.inseamCm}" data-measure-slider="inseamCm" />
            </div>
            <div class="slider-row">
              <div class="row-between" style="font-size:10.5px;"><span>Hem Opening</span><strong class="mono">${sp.legOpeningCm}cm</strong></div>
              <input type="range" min="17" max="34" step="0.5" value="${sp.legOpeningCm}" data-measure-slider="legOpeningCm" />
            </div>
          </div>
        </div>
      `;
    }
  }

  root.innerHTML = `
    <!-- Pack Selector -->
    <div class="pill-scroll">
      ${state.packs.map((p) => `
        <button class="filter-pill ${p.id === pack.id ? 'active' : ''}" data-studio-pack="${p.id}">
          ${esc(p.title)}
        </button>
      `).join('')}
    </div>

    <!-- Render Stage -->
    <div class="render-stage">
      <div class="stage-mode-bar">
        <button class="mode-tab ${s.stageMode === 'blueprint' ? 'active' : ''}" data-stage-mode="blueprint">3D Fit</button>
        <button class="mode-tab ${s.stageMode === 'depth' ? 'active' : ''}" data-stage-mode="depth">Depth Map</button>
        <button class="mode-tab ${s.stageMode === 'render' ? 'active' : ''}" data-stage-mode="render">AI Render</button>
        <button class="mode-tab ${s.stageMode === 'compare' ? 'active' : ''}" data-stage-mode="compare">S vs XL</button>
      </div>

      ${stageContentHtml}

      ${s.isGenerating ? `
        <div class="stage-loading">
          <div class="spinner"></div>
          <div style="font-weight:700;font-size:14px;">Generating Photoreal Fit...</div>
          <div class="muted" style="font-size:11.5px;">Sending ${s.includeBlueprint3D ? '3D Blueprint + Depth Map + ' : ''}${anchorPhotoCount && s.includeOwnedAnchors ? `${anchorPhotoCount} Owned Fit Anchor(s) + ` : ''}exact cm deltas to ${esc(activeProviderName)}</div>
        </div>
      ` : ''}

      <div class="stage-footer">
        <!-- Multi-Context Conditioning Strip -->
        <div class="context-strip">
          <button class="ctx-toggle ${state.profile?.photoDataUrl ? 'on' : 'warn'}" id="ctxUserPhotoChip">
            ${state.profile?.photoDataUrl ? '✓' : '+'} User Photo
          </button>
          <button class="ctx-toggle ${s.includeBlueprint3D ? 'on' : ''}" id="ctxToggle3D">
            ${s.includeBlueprint3D ? '✓' : '○'} 3D Guide
          </button>
          <button class="ctx-toggle ${s.includeOwnedAnchors && anchorPhotoCount ? 'on' : anchorPhotoCount ? '' : 'warn'}" id="ctxToggleAnchors">
            ${anchorPhotoCount ? (s.includeOwnedAnchors ? `✓ ${anchorPhotoCount} Owned Anchor` : `○ ${anchorPhotoCount} Owned Anchor`) : '+ Owned Clothes Ref'}
          </button>
          <span class="ctx-toggle ${totalGarmentRefCount ? 'on' : ''}" style="cursor:default;">
            ${totalGarmentRefCount ? `✓ ${totalGarmentRefCount} Garment Ref` : '0 Garment Photos'}
          </span>
        </div>

        <!-- Scene Presets -->
        <div class="pill-scroll">
          ${state.scenePresets.map((sc) => `
            <button class="filter-pill ${sc.id === s.sceneId ? 'active' : ''}" data-scene-id="${sc.id}" style="padding:5px 10px;font-size:11px;">
              ${esc(sc.label)}
            </button>
          `).join('')}
        </div>

        <div class="row-between" style="gap:8px;">
          <button class="btn btn-primary" style="flex:1.5;" id="generateFitBtn" ${s.isGenerating ? 'disabled' : ''}>
            ✦ Generate AI Fit
          </button>
          <button class="btn btn-secondary" style="flex:1;" id="compareSizesBtn" ${s.isGenerating ? 'disabled' : ''}>
            Compare S vs XL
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

    <!-- Piece-by-Piece Configurator -->
    <div class="card" style="display:flex;flex-direction:column;gap:12px;">
      <div class="row-between">
        <div>
          <div class="section-eyebrow">OUTFIT & CONTEXT CONFIGURATOR</div>
          <div style="font-size:15px;font-weight:800;margin-top:2px;">Pieces, Exact Sizing & Refs</div>
        </div>
        <div style="display:flex;gap:5px;">
          <button class="btn btn-ghost btn-sm" style="padding:5px 8px;font-size:11px;" id="toggleOuterwearBtn">
            Jacket ${outerwearOff ? 'OFF' : 'ON'}
          </button>
          <button class="btn btn-secondary btn-sm" style="padding:5px 9px;font-size:11px;color:var(--lime);" id="addCustomGarmentBtn">
            + Custom
          </button>
        </div>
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
        <div class="muted" style="text-align:center;padding:12px 6px;">
          <strong>${esc(s.activeSlot.toUpperCase())}</strong> is currently hidden (great for inspecting cropped tops clearly!).
          <div style="margin-top:8px;"><button class="btn btn-secondary btn-sm" id="reEnableSlotBtn">Turn ${esc(s.activeSlot)} Back ON</button></div>
        </div>
      ` : `
        <!-- Garment Options in Active Slot -->
        <div style="display:flex;flex-direction:column;gap:7px;">
          ${slotOptions.map((g) => {
            const gRefs = state.garmentRefs[g.id];
            const refCount = (gRefs?.productPhotos?.length || 0) + (gRefs?.modelPhotos?.length || 0);
            return `
              <div class="garment-option ${activeGarmentId === g.id ? 'selected' : ''}" data-select-garment="${g.id}">
                <div class="garment-swatch" style="background:${esc(g.swatch)};"></div>
                <div style="flex:1;min-width:0;">
                  <div style="font-size:10px;color:var(--ink-muted);font-family:var(--mono);">${esc(g.brand)} · ${esc(g.color)}${g.isCustom ? ' · CUSTOM' : ''}${refCount ? ` · ${refCount} REF` : ''}</div>
                  <div style="font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(g.name)}</div>
                  <div style="font-size:11px;color:var(--ink-muted);">${esc(g.fabric)}</div>
                </div>
                <div class="mono" style="font-size:12.5px;font-weight:800;">$${g.price}</div>
              </div>
            `;
          }).join('')}
        </div>

        <!-- Exact Size Selector -->
        ${slotReport && !slotReport.garment.isAccessory ? `
          <div>
            <div class="row-between" style="margin-bottom:7px;">
              <span class="section-eyebrow">${slotReport.garment.isFootwear ? 'SHOE SIZE (US)' : 'GARMENT SIZE'}</span>
              <span class="muted" style="font-size:11px;">● Recommended: <strong style="color:var(--lime)">${esc(slotReport.recommendedSize)}</strong></span>
            </div>
            <div class="size-grid" style="grid-template-columns:repeat(${sizeChoices.length}, 1fr);">
              ${sizeChoices.map((sz) => `
                <button
                  class="size-btn ${s.sizes[s.activeSlot] === sz ? 'active' : ''} ${slotReport.recommendedSize === sz ? 'recommended' : ''}"
                  data-select-size="${sz}"
                >${esc(sz)}</button>
              `).join('')}
            </div>
          </div>
        ` : ''}

        <!-- Live Measurement Override Sliders -->
        ${slidersHtml}

        <!-- In-Context Owned Clothes Calibration Insights -->
        ${matchingCalibrations.length ? `
          <div class="calibration-callout">
            <div class="mono" style="font-size:10px;color:var(--cyan);font-weight:800;margin-bottom:3px;">IN-CONTEXT OWNED-CLOTHES CALIBRATION</div>
            ${matchingCalibrations.map((c) => `
              <div>• vs. <strong>${esc(c.anchorLabel)}</strong>: ${esc(c.summary)}</div>
            `).join('')}
          </div>
        ` : ''}

        <!-- Exact Sizing Telemetry -->
        ${slotReport ? `
          <div style="border-top:1px solid var(--border);padding-top:11px;">
            <div class="row-between">
              <span style="font-size:12.5px;font-weight:700;">Exact Sizing Telemetry</span>
              <span class="pill ${tonePillClass(slotReport.verdictTone)} mono">${esc(slotReport.verdict)} · ${slotReport.fitScore}%</span>
            </div>

            ${isSizableApparel ? `
              <div class="fit-gauge-track">
                <div class="fit-gauge-thumb" style="left:${slotReport.scaleMeter}%"></div>
              </div>
              <div class="fit-gauge-labels">
                <span>TIGHT</span>
                <span>TAILORED</span>
                <span>DIALED IN</span>
                <span>BOXY</span>
                <span>OVERSIZED</span>
              </div>
            ` : ''}

            <div class="metrics-grid" style="grid-template-columns:repeat(${slotReport.metrics.length}, 1fr);">
              ${slotReport.metrics.map((m) => `
                <div class="metric-box">
                  <div class="m-label">${esc(m.label)}</div>
                  <div class="m-val">${esc(m.value)}</div>
                  <div class="m-note">${esc(m.note)}</div>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}

        <!-- Garment Reference Photos (Flat-Lay + On-Human-Model + Optional Model Stats) -->
        ${activeGarment ? `
          <div style="border-top:1px solid var(--border);padding-top:11px;display:flex;flex-direction:column;gap:10px;">
            <div>
              <div class="section-eyebrow">GARMENT VISUAL CONTEXT (${esc(activeGarment.name)})</div>
              <div class="muted" style="font-size:11px;margin-top:2px;">Attach flat-lays and/or on-model photos so Gemini, FLUX Kontext Multi, or FASHN copies the exact garment.</div>
            </div>

            <!-- Flat-Lay Product Photos -->
            <div>
              <div class="row-between" style="margin-bottom:6px;">
                <span style="font-size:11.5px;font-weight:700;">1. Garment Product / Flat-Lay Photos</span>
                <label class="btn btn-secondary btn-sm" style="cursor:pointer;padding:4px 9px;font-size:11px;">
                  + Add Flat-Lay
                  <input type="file" accept="image/*" id="addProductRefInput" class="hidden" />
                </label>
              </div>
              <div class="ref-thumb-row">
                ${(activeRefs.productPhotos || []).map((img, i) => `
                  <div class="ref-thumb">
                    <img src="${img}" alt="Product ref" />
                    <button data-remove-ref="product" data-ref-idx="${i}" title="Remove">✕</button>
                  </div>
                `).join('') || `<span class="muted" style="font-size:11px;">None attached yet — optional, boosts exact color/logo fidelity.</span>`}
              </div>
            </div>

            <!-- On-Human-Model Reference Photos -->
            <div>
              <div class="row-between" style="margin-bottom:6px;">
                <span style="font-size:11.5px;font-weight:700;">2. Garment On-Model Photos</span>
                <label class="btn btn-secondary btn-sm" style="cursor:pointer;padding:4px 9px;font-size:11px;">
                  + Add On-Model
                  <input type="file" accept="image/*" id="addModelRefInput" class="hidden" />
                </label>
              </div>
              <div class="ref-thumb-row">
                ${(activeRefs.modelPhotos || []).map((img, i) => `
                  <div class="ref-thumb">
                    <img src="${img}" alt="On-model ref" />
                    <button data-remove-ref="model" data-ref-idx="${i}" title="Remove">✕</button>
                  </div>
                `).join('') || `<span class="muted" style="font-size:11px;">None attached yet — optional, teaches the AI real fabric drape.</span>`}
              </div>

              <!-- Optional Model Stats -->
              <div class="field-grid" style="grid-template-columns:1fr 1fr 1fr auto;margin-top:8px;align-items:end;gap:6px;">
                <div class="field">
                  <label style="font-size:10px;">Model cm (opt)</label>
                  <input class="input mono" style="padding:6px 7px;font-size:11.5px;" type="number" id="refModelHeight" placeholder="183" value="${activeRefs.modelStats?.heightCm || ''}" />
                </div>
                <div class="field">
                  <label style="font-size:10px;">Model kg (opt)</label>
                  <input class="input mono" style="padding:6px 7px;font-size:11.5px;" type="number" id="refModelWeight" placeholder="72" value="${activeRefs.modelStats?.weightKg || ''}" />
                </div>
                <div class="field">
                  <label style="font-size:10px;">Worn Sz (opt)</label>
                  <input class="input mono" style="padding:6px 7px;font-size:11.5px;" id="refModelSize" placeholder="L" value="${esc(activeRefs.modelStats?.wearingSize || '')}" />
                </div>
                <button class="btn btn-ghost btn-sm" style="padding:7px 9px;font-size:11px;" id="saveModelStatsBtn">Save</button>
              </div>
            </div>
          </div>
        ` : ''}
      `}

      <!-- Inspect Compiled Multi-Ref Prompt + Reference Manifest -->
      ${s.currentRender?.prompt ? `
        <details class="prompt-box">
          <summary>Inspect Multi-Ref Prompt & Manifest (${s.currentRender.referenceSummary?.length || 0} images)</summary>
          ${s.currentRender.referenceSummary?.length ? `
            <div class="row-wrap" style="margin-top:8px;">
              ${s.currentRender.referenceSummary.map((r) => `<span class="pill mono" style="font-size:9.5px;">#${r.index} ${esc(r.role)}</span>`).join('')}
            </div>
          ` : ''}
          <pre>${esc(s.currentRender.prompt)}</pre>
        </details>
      ` : ''}
    </div>
  `;

  // Render live 3D Canvas if visible
  if (s.stageMode === 'blueprint' || s.stageMode === 'depth') {
    requestAnimationFrame(() => drawStudio3DCanvas());
    bind3DCanvasDrag();
  }

  // Bind Studio Events
  root.querySelectorAll('[data-studio-pack]').forEach((btn) => {
    btn.addEventListener('click', () => loadPackIntoStudio(btn.dataset.studioPack));
  });

  root.querySelectorAll('[data-stage-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.stageMode;
      if (mode === 'compare' && !s.compareResult) {
        const targetSlot = ['top', 'outerwear', 'bottom'].includes(s.activeSlot) && !s.disabledSlots.includes(s.activeSlot)
          ? s.activeSlot
          : 'top';
        runSizeComparison(targetSlot, 'S', 'XL');
        return;
      }
      s.stageMode = mode;
      renderStudioTab();
    });
  });

  root.querySelectorAll('[data-cam-yaw]').forEach((btn) => {
    btn.addEventListener('click', () => {
      s.yawRad = Number(btn.dataset.camYaw);
      renderStudioTab();
    });
  });

  document.getElementById('toggle3DGuidesBtn')?.addEventListener('click', () => {
    s.show3DGuides = !s.show3DGuides;
    renderStudioTab();
  });

  document.getElementById('ctxUserPhotoChip')?.addEventListener('click', () => switchTab('profile'));

  document.getElementById('ctxToggle3D')?.addEventListener('click', () => {
    s.includeBlueprint3D = !s.includeBlueprint3D;
    showToast(s.includeBlueprint3D ? '3D Fit Blueprint Guide ON' : '3D Fit Blueprint Guide OFF (for A/B testing)');
    renderStudioTab();
  });

  document.getElementById('ctxToggleAnchors')?.addEventListener('click', () => {
    if (!anchorPhotoCount) {
      switchTab('profile');
      setTimeout(() => document.getElementById('ownedAnchorsCard')?.scrollIntoView({ behavior: 'smooth' }), 80);
      return;
    }
    s.includeOwnedAnchors = !s.includeOwnedAnchors;
    showToast(s.includeOwnedAnchors ? 'Owned-Clothes Calibration ON' : 'Owned-Clothes Calibration OFF');
    renderStudioTab();
  });

  root.querySelectorAll('[data-scene-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      s.sceneId = btn.dataset.sceneId;
      renderStudioTab();
    });
  });

  root.querySelectorAll('[data-slot-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      s.activeSlot = btn.dataset.slotTab;
      renderStudioTab();
    });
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

  document.getElementById('addCustomGarmentBtn')?.addEventListener('click', () => openCustomGarmentModal());

  root.querySelectorAll('[data-select-garment]').forEach((el) => {
    el.addEventListener('click', async () => {
      s.configuredItems[s.activeSlot] = el.dataset.selectGarment;
      delete s.measurementOverrides[s.activeSlot];
      await evaluateStudioSizing();
      renderStudioTab();
    });
  });

  root.querySelectorAll('[data-select-size]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      s.sizes[s.activeSlot] = btn.dataset.selectSize;
      delete s.measurementOverrides[s.activeSlot];
      await evaluateStudioSizing();
      renderStudioTab();
    });
  });

  // Live measurement override sliders (instant 3D preview update!)
  let sliderDebounce = null;
  root.querySelectorAll('[data-measure-slider]').forEach((input) => {
    input.addEventListener('input', () => {
      const key = input.dataset.measureSlider;
      const val = Number(input.value);
      s.measurementOverrides[s.activeSlot] = {
        ...(s.measurementOverrides[s.activeSlot] || {}),
        [key]: val
      };
      // Optimistically update local spec so 3D canvas responds at 60fps while dragging!
      if (s.evaluation?.slots?.[s.activeSlot]?.spec) {
        s.evaluation.slots[s.activeSlot].spec[key] = val;
        if (key === 'lengthCm') {
          const torso = s.evaluation.profileSummary.torsoLengthCm || 60;
          const delta = Math.round((val - torso) * 10) / 10;
          s.evaluation.slots[s.activeSlot].deltas.hemDeltaFromWaistCm = delta;
          s.evaluation.slots[s.activeSlot].deltas.garmentLengthCm = val;
          s.evaluation.slots[s.activeSlot].isCropped = val < 95 && delta <= -1.5;
        }
        drawStudio3DCanvas();
      }
      clearTimeout(sliderDebounce);
      sliderDebounce = setTimeout(async () => {
        await evaluateStudioSizing();
        renderStudioTab();
      }, 180);
    });
  });

  document.getElementById('resetMeasureOverrideBtn')?.addEventListener('click', async () => {
    delete s.measurementOverrides[s.activeSlot];
    await evaluateStudioSizing();
    renderStudioTab();
  });

  // Garment Product & On-Model Reference Photo Uploads
  document.getElementById('addProductRefInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file || !activeGarmentId) return;
    const dataUrl = await compressImageFile(file, 1024);
    const nextPhotos = [...(activeRefs.productPhotos || []), dataUrl].slice(0, 3);
    const res = await api(`/api/garments/${encodeURIComponent(activeGarmentId)}/refs`, {
      method: 'PUT',
      body: JSON.stringify({ productPhotos: nextPhotos })
    });
    state.garmentRefs = res.garmentRefs;
    state.garments = res.garments;
    showToast('Product flat-lay reference saved!');
    renderStudioTab();
  });

  document.getElementById('addModelRefInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file || !activeGarmentId) return;
    const dataUrl = await compressImageFile(file, 1024);
    const nextPhotos = [...(activeRefs.modelPhotos || []), dataUrl].slice(0, 3);
    const res = await api(`/api/garments/${encodeURIComponent(activeGarmentId)}/refs`, {
      method: 'PUT',
      body: JSON.stringify({ modelPhotos: nextPhotos })
    });
    state.garmentRefs = res.garmentRefs;
    state.garments = res.garments;
    showToast('On-model reference photo saved!');
    renderStudioTab();
  });

  root.querySelectorAll('[data-remove-ref]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const kind = btn.dataset.removeRef;
      const idx = Number(btn.dataset.refIdx);
      const key = kind === 'product' ? 'productPhotos' : 'modelPhotos';
      const nextList = [...(activeRefs[key] || [])];
      nextList.splice(idx, 1);
      const res = await api(`/api/garments/${encodeURIComponent(activeGarmentId)}/refs`, {
        method: 'PUT',
        body: JSON.stringify({ [key]: nextList })
      });
      state.garmentRefs = res.garmentRefs;
      state.garments = res.garments;
      renderStudioTab();
    });
  });

  document.getElementById('saveModelStatsBtn')?.addEventListener('click', async () => {
    const res = await api(`/api/garments/${encodeURIComponent(activeGarmentId)}/refs`, {
      method: 'PUT',
      body: JSON.stringify({
        modelStats: {
          heightCm: document.getElementById('refModelHeight').value || null,
          weightKg: document.getElementById('refModelWeight').value || null,
          wearingSize: document.getElementById('refModelSize').value.trim()
        }
      })
    });
    state.garmentRefs = res.garmentRefs;
    state.garments = res.garments;
    showToast('Optional model reference stats saved');
    renderStudioTab();
  });

  document.getElementById('generateFitBtn')?.addEventListener('click', () => generateStudioTryOn());

  document.getElementById('compareSizesBtn')?.addEventListener('click', () => {
    const targetSlot = ['top', 'outerwear', 'bottom'].includes(s.activeSlot) && !s.disabledSlots.includes(s.activeSlot)
      ? s.activeSlot
      : 'top';
    runSizeComparison(targetSlot, 'S', 'XL');
  });

  document.getElementById('shareFitBtn')?.addEventListener('click', () => openShareModal());
  document.getElementById('copOutfitBtn')?.addEventListener('click', () => openCopModal());
}

function bind3DCanvasDrag() {
  const wrap = document.getElementById('canvas3dWrap');
  if (!wrap) return;
  let dragging = false;
  let lastX = 0;

  const start = (x) => {
    dragging = true;
    lastX = x;
  };
  const move = (x) => {
    if (!dragging) return;
    const dx = x - lastX;
    lastX = x;
    state.studio.yawRad += dx * 0.012;
    drawStudio3DCanvas();
  };
  const end = () => {
    dragging = false;
  };

  wrap.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    wrap.setPointerCapture(e.pointerId);
    start(e.clientX);
  });
  wrap.addEventListener('pointermove', (e) => move(e.clientX));
  wrap.addEventListener('pointerup', end);
  wrap.addEventListener('pointercancel', end);
}

// =========================================================================
// TAB 3: SOCIAL FIT CHECK FEED
// =========================================================================
function renderFeedTab() {
  const root = document.getElementById('tab-feed');

  const postsHtml = state.feedPosts.map((post) => {
    const pack = state.packs.find((p) => p.id === post.packId);
    const total = Math.max(1, post.copCount + post.dropCount);
    const copPct = Math.round((post.copCount / total) * 100);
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
            <div class="cop-meter-track">
              <div class="cop-meter-fill" style="width:${copPct}%"></div>
            </div>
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
      await loadPackIntoStudio(post.packId, {
        configuredItems: post.configuredItems,
        sceneId: post.sceneId
      });
      switchTab('studio');
      showToast(`Loaded ${post.authorHandle}'s fit — auto-scaled to your 3D body twin`);
    });
  });
}

// =========================================================================
// TAB 4: PROFILE / BODY TWIN + OWNED CLOTHES ANCHORS + AI SETTINGS
// =========================================================================
function renderProfileTab() {
  const root = document.getElementById('tab-profile');
  const p = state.profile;
  const ps = state.providerStatus;
  if (!p || !ps) return;

  const activeProviderObj = ps.providers.find((x) => x.id === ps.activeProvider) || ps.providers[0];

  root.innerHTML = `
    <div>
      <div class="section-eyebrow">DIGITAL BODY TWIN</div>
      <h2 class="section-title">Measurements, Anchors & AI</h2>
    </div>

    <!-- Photo & Body Measurements Card -->
    <div class="card" style="display:flex;flex-direction:column;gap:12px;">
      <div class="photo-upload-box">
        <div class="photo-thumb">
          ${p.photoDataUrl ? `<img src="${p.photoDataUrl}" alt="Your body photo" style="width:100%;height:100%;object-fit:cover;" />` : 'No Photo<br/>Uploaded'}
        </div>
        <div style="flex:1;">
          <div style="font-size:13.5px;font-weight:700;">Your Reference Body Photo</div>
          <div class="muted" style="font-size:11.5px;margin:3px 0 9px;">Front-facing full-body photo used to lock your face, build, and skin tone across all try-ons.</div>
          <div class="row-wrap">
            <label class="btn btn-primary btn-sm" style="cursor:pointer;">
              ${p.photoDataUrl ? 'Replace Photo' : 'Upload Photo'}
              <input type="file" accept="image/*" id="userPhotoInput" class="hidden" />
            </label>
            ${p.photoDataUrl ? `<button class="btn btn-ghost btn-sm" id="removeUserPhotoBtn">Remove</button>` : ''}
          </div>
        </div>
      </div>

      <div class="field-grid">
        <div class="field">
          <label>Display Name</label>
          <input class="input" id="profName" value="${esc(p.name)}" />
        </div>
        <div class="field">
          <label>Handle</label>
          <input class="input" id="profHandle" value="${esc(p.handle)}" />
        </div>
      </div>

      <div class="field-grid">
        <div class="field">
          <label>Height (cm) · <span class="mono" style="color:var(--lime)">${cmToFeetInches(p.heightCm)}</span></label>
          <input class="input" type="number" id="profHeight" value="${p.heightCm}" min="145" max="215" />
        </div>
        <div class="field">
          <label>Weight (kg) · <span class="mono" style="color:var(--cyan)">${Math.round(p.weightKg * 2.205)} lbs</span></label>
          <input class="input" type="number" id="profWeight" value="${p.weightKg}" min="42" max="160" />
        </div>
      </div>

      <div class="field-grid">
        <div class="field">
          <label>Body Build</label>
          <select class="select" id="profBuild">
            ${['lean', 'athletic', 'average', 'broad', 'curvy'].map((b) => `<option value="${b}" ${p.build === b ? 'selected' : ''}>${b[0].toUpperCase() + b.slice(1)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>Fit Preference</label>
          <select class="select" id="profFitPref">
            ${['tailored', 'regular', 'oversized'].map((f) => `<option value="${f}" ${p.fitPreference === f ? 'selected' : ''}>${f[0].toUpperCase() + f.slice(1)}</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="row-between" style="padding-top:4px;">
        <span class="section-eyebrow">ANTHROPOMETRIC FINE-TUNE (CM)</span>
        <button class="btn btn-ghost btn-sm" id="autoEstimateBtn">Auto-Estimate</button>
      </div>

      <div class="field-grid" style="grid-template-columns:repeat(3, 1fr);">
        <div class="field">
          <label>Chest</label>
          <input class="input mono" type="number" step="0.5" id="profChest" value="${p.chestCm}" />
        </div>
        <div class="field">
          <label>Shoulders</label>
          <input class="input mono" type="number" step="0.5" id="profShoulder" value="${p.shoulderCm}" />
        </div>
        <div class="field">
          <label>Waist</label>
          <input class="input mono" type="number" step="0.5" id="profWaist" value="${p.waistCm}" />
        </div>
        <div class="field">
          <label>Hips</label>
          <input class="input mono" type="number" step="0.5" id="profHip" value="${p.hipCm}" />
        </div>
        <div class="field">
          <label>Inseam</label>
          <input class="input mono" type="number" step="0.5" id="profInseam" value="${p.inseamCm}" />
        </div>
        <div class="field">
          <label>Shoe (US)</label>
          <select class="select mono" id="profShoe">
            ${state.shoeSizes.map((sz) => `<option value="${sz}" ${String(p.shoeSizeUS) === sz ? 'selected' : ''}>US ${sz}</option>`).join('')}
          </select>
        </div>
      </div>

      <button class="btn btn-primary btn-full" id="saveProfileBtn">Save Body Twin & Recalculate 3D Fit</button>
    </div>

    <!-- Owned Clothes Fit Anchors (In-Context Learning Calibration!) -->
    <div class="card" id="ownedAnchorsCard" style="display:flex;flex-direction:column;gap:11px;">
      <div class="row-between">
        <div>
          <div class="section-eyebrow">IN-CONTEXT FIT CALIBRATION</div>
          <div style="font-size:15.5px;font-weight:800;margin-top:2px;">Owned Clothes Fit Anchors</div>
        </div>
        <button class="btn btn-primary btn-sm" id="addOwnedAnchorBtn">+ Add Owned Fit</button>
      </div>
      <div class="muted" style="font-size:11.5px;">
        Upload photos of <strong>yourself wearing clothes you already own</strong> + their dimensions (e.g., 66cm tee). The AI sees how that real length sits on your torso and applies the exact cm delta to target drops!
      </div>

      ${state.ownedAnchors.length
        ? state.ownedAnchors.map((a) => {
            const mStr = Object.entries(a.measurements || {})
              .map(([k, v]) => `${k.replace('Cm', '')} ${v}cm`)
              .join(' · ');
            return `
              <div class="anchor-card">
                ${a.photoDataUrl
                  ? `<img src="${a.photoDataUrl}" alt="${esc(a.label)}" />`
                  : `<div class="photo-thumb" style="width:54px;height:72px;flex:0 0 54px;">No Img</div>`}
                <div style="flex:1;min-width:0;">
                  <div class="mono" style="font-size:10px;color:var(--cyan);">${esc(a.slot.toUpperCase())} ANCHOR</div>
                  <div style="font-size:13px;font-weight:700;">${esc(a.label)}</div>
                  <div class="mono muted" style="font-size:10.5px;">${esc(mStr || 'Visual photo reference')}</div>
                  ${a.fitNote ? `<div class="muted" style="font-size:11px;margin-top:2px;">"${esc(a.fitNote)}"</div>` : ''}
                </div>
                <button class="btn btn-ghost btn-sm" style="padding:5px 8px;" data-delete-anchor="${a.id}">✕</button>
              </div>
            `;
          }).join('')
        : `<div class="muted" style="padding:8px 10px;background:var(--surface-2);border-radius:11px;font-size:11.5px;">No owned fit anchors yet. Add even 1 photo of you in a tee you know the length of to supercharge crop/hem accuracy.</div>`}
    </div>

    <!-- AI Provider Engine Card -->
    <div class="card" id="aiSettingsCard" style="display:flex;flex-direction:column;gap:12px;">
      <div class="row-between">
        <div>
          <div class="section-eyebrow">PLUGGABLE FRONTIER AI</div>
          <div style="font-size:16px;font-weight:800;margin-top:2px;">Image Generation Engine</div>
        </div>
        <span class="pill ${activeProviderObj.hasKey && activeProviderObj.id !== 'demo' ? 'lime' : 'cyan'} mono">
          ${activeProviderObj.id === 'demo' ? 'DEMO MODE' : activeProviderObj.hasKey ? 'KEY READY' : 'NEEDS KEY'}
        </span>
      </div>

      <div class="field">
        <label>Active Provider</label>
        <select class="select" id="providerSelect">
          ${ps.providers.map((prov) => `
            <option value="${prov.id}" ${prov.id === ps.activeProvider ? 'selected' : ''}>
              ${esc(prov.name)} ${prov.id !== 'demo' ? (prov.hasKey ? '✓ Key Configured' : '(Add Key)') : ''}
            </option>
          `).join('')}
        </select>
        <div class="muted" style="font-size:11px;margin-top:3px;">${esc(activeProviderObj.tagline)}</div>
      </div>

      <div class="field">
        <label>Model Variant</label>
        <select class="select mono" id="modelSelect">
          ${activeProviderObj.models.map((m) => `
            <option value="${esc(m.id)}" ${m.id === ps.activeModel ? 'selected' : ''}>${esc(m.label)}</option>
          `).join('')}
        </select>
      </div>

      <div style="border-top:1px solid var(--border);padding-top:10px;display:flex;flex-direction:column;gap:8px;">
        <div class="section-eyebrow">LOCAL API KEYS (GITIGNORED data/secrets.json)</div>
        <div class="field">
          <label>Google Gemini API Key (${badgeForKey(ps, 'gemini')})</label>
          <input class="input mono" type="password" id="keyGemini" placeholder="AIza... (leave blank to keep existing)" autocomplete="off" />
        </div>
        <div class="field">
          <label>fal.ai API Key (${badgeForKey(ps, 'fal')})</label>
          <input class="input mono" type="password" id="keyFal" placeholder="fal key... (FLUX Multi / FLUX Depth / FASHN v1.6)" autocomplete="off" />
        </div>
        <div class="field">
          <label>OpenAI API Key (${badgeForKey(ps, 'openai')})</label>
          <input class="input mono" type="password" id="keyOpenAI" placeholder="sk-... (GPT Image 1 / 1.5)" autocomplete="off" />
        </div>
      </div>

      <button class="btn btn-primary btn-full" id="saveProviderBtn">Save AI Engine Settings</button>
    </div>

    <!-- Saved Lookbook Renders -->
    <div class="card" style="display:flex;flex-direction:column;gap:10px;">
      <div class="row-between">
        <div>
          <div class="section-eyebrow">YOUR WARDROBE HISTORY</div>
          <div style="font-size:15px;font-weight:800;margin-top:2px;">Recent Try-On Renders (${state.renders.length})</div>
        </div>
      </div>
      ${state.renders.length
        ? `<div class="gallery-grid">
            ${state.renders.slice(0, 9).map((r) => `
              <div class="gallery-thumb" data-load-render="${r.id}">
                <img src="${r.imageDataUrl}" alt="${esc(r.packTitle)}" />
                <span>${esc(r.sizes?.top || r.sizes?.outerwear || 'M')} · ${esc(r.provider.toUpperCase())}</span>
              </div>
            `).join('')}
          </div>`
        : `<div class="muted">Generate a fit in the Fit Studio and your looks will appear here.</div>`}
    </div>
  `;

  // Bind Profile Events
  document.getElementById('userPhotoInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await compressImageFile(file, 1024);
    const res = await api('/api/profile', {
      method: 'PUT',
      body: JSON.stringify({ photoDataUrl: dataUrl })
    });
    state.profile = res.profile;
    showToast('Reference body photo saved!');
    renderProfileTab();
    renderStudioTab();
  });

  document.getElementById('removeUserPhotoBtn')?.addEventListener('click', async () => {
    const res = await api('/api/profile', {
      method: 'PUT',
      body: JSON.stringify({ photoDataUrl: null })
    });
    state.profile = res.profile;
    showToast('Photo removed');
    renderProfileTab();
    renderStudioTab();
  });

  document.getElementById('autoEstimateBtn')?.addEventListener('click', async () => {
    const { measurements } = await api('/api/profile/estimate', {
      method: 'POST',
      body: JSON.stringify({
        heightCm: Number(document.getElementById('profHeight').value),
        weightKg: Number(document.getElementById('profWeight').value),
        build: document.getElementById('profBuild').value
      })
    });
    document.getElementById('profChest').value = measurements.chestCm;
    document.getElementById('profShoulder').value = measurements.shoulderCm;
    document.getElementById('profWaist').value = measurements.waistCm;
    document.getElementById('profHip').value = measurements.hipCm;
    document.getElementById('profInseam').value = measurements.inseamCm;
    showToast('Anthropometric defaults updated');
  });

  document.getElementById('saveProfileBtn')?.addEventListener('click', async () => {
    const res = await api('/api/profile', {
      method: 'PUT',
      body: JSON.stringify({
        name: document.getElementById('profName').value.trim(),
        handle: document.getElementById('profHandle').value.trim(),
        heightCm: Number(document.getElementById('profHeight').value),
        weightKg: Number(document.getElementById('profWeight').value),
        build: document.getElementById('profBuild').value,
        fitPreference: document.getElementById('profFitPref').value,
        chestCm: Number(document.getElementById('profChest').value),
        shoulderCm: Number(document.getElementById('profShoulder').value),
        waistCm: Number(document.getElementById('profWaist').value),
        hipCm: Number(document.getElementById('profHip').value),
        inseamCm: Number(document.getElementById('profInseam').value),
        shoeSizeUS: document.getElementById('profShoe').value
      })
    });
    state.profile = res.profile;
    state.packs = res.packs;
    await evaluateStudioSizing();
    renderAll();
    showToast('Body twin saved — 3D proportions & fit scores updated!');
  });

  document.getElementById('addOwnedAnchorBtn')?.addEventListener('click', () => openOwnedAnchorModal());

  root.querySelectorAll('[data-delete-anchor]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await api(`/api/anchors/${encodeURIComponent(btn.dataset.deleteAnchor)}`, { method: 'DELETE' });
      state.ownedAnchors = res.ownedAnchors;
      await evaluateStudioSizing();
      renderProfileTab();
      renderStudioTab();
      showToast('Owned fit anchor removed');
    });
  });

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
    const gKey = document.getElementById('keyGemini').value.trim();
    const fKey = document.getElementById('keyFal').value.trim();
    const oKey = document.getElementById('keyOpenAI').value.trim();
    if (gKey) payload.geminiApiKey = gKey;
    if (fKey) payload.falApiKey = fKey;
    if (oKey) payload.openaiApiKey = oKey;

    const { providerStatus } = await api('/api/settings/providers', {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
    state.providerStatus = providerStatus;
    updateHeaderProviderChip();
    renderProfileTab();
    renderStudioTab();
    showToast(`AI Engine set to ${payload.provider.toUpperCase()} (${payload.model})`);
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
      state.studio.stageMode = 'render';
      renderStudioTab();
      switchTab('studio');
    });
  });
}

function badgeForKey(ps, id) {
  const p = ps.providers.find((x) => x.id === id);
  if (!p?.hasKey) return 'not set';
  return p.keySource === 'env' ? 'active via .env' : 'saved locally';
}

// =========================================================================
// MODALS (OWNED FIT ANCHOR, CUSTOM GARMENT, COMMENTS, SHARE, COP)
// =========================================================================
function openModal(title, html) {
  document.getElementById('modalTitle').textContent = title;
  document.getElementById('modalBody').innerHTML = html;
  document.getElementById('modalBackdrop').classList.remove('hidden');
}

function closeModal() {
  document.getElementById('modalBackdrop').classList.add('hidden');
}

function openOwnedAnchorModal() {
  let uploadedPhoto = null;

  openModal('Add Owned Clothes Fit Anchor', `
    <div style="display:flex;flex-direction:column;gap:10px;">
      <div class="muted" style="font-size:11.5px;">Upload a photo of yourself wearing a piece you already own + whatever measurements you know.</div>

      <div class="photo-upload-box">
        <div class="photo-thumb" id="anchorPreviewThumb">Upload<br/>Photo</div>
        <div style="flex:1;">
          <label class="btn btn-primary btn-sm" style="cursor:pointer;">
            Choose Photo of You Wearing It
            <input type="file" accept="image/*" id="anchorPhotoInput" class="hidden" />
          </label>
        </div>
      </div>

      <div class="field-grid">
        <div class="field">
          <label>Piece Name</label>
          <input class="input" id="anchorLabel" placeholder="Uniqlo U Heavy Tee (L)" />
        </div>
        <div class="field">
          <label>Category</label>
          <select class="select" id="anchorSlot">
            <option value="top">Top / Tee / Knit</option>
            <option value="outerwear">Outerwear / Jacket</option>
            <option value="bottom">Bottom / Pant</option>
          </select>
        </div>
      </div>

      <div class="field-grid" style="grid-template-columns:repeat(3,1fr);" id="anchorDimsUpper">
        <div class="field"><label>Length (cm)</label><input class="input mono" type="number" step="0.5" id="ancLen" placeholder="66" /></div>
        <div class="field"><label>Chest (cm)</label><input class="input mono" type="number" step="0.5" id="ancChest" placeholder="116" /></div>
        <div class="field"><label>Shoulder (cm)</label><input class="input mono" type="number" step="0.5" id="ancShld" placeholder="50" /></div>
      </div>

      <div class="field-grid hidden" style="grid-template-columns:repeat(3,1fr);" id="anchorDimsLower">
        <div class="field"><label>Waist (cm)</label><input class="input mono" type="number" step="0.5" id="ancWaist" placeholder="82" /></div>
        <div class="field"><label>Inseam (cm)</label><input class="input mono" type="number" step="0.5" id="ancInseam" placeholder="78" /></div>
        <div class="field"><label>Hem Open (cm)</label><input class="input mono" type="number" step="0.5" id="ancHem" placeholder="24" /></div>
      </div>

      <div class="field">
        <label>How does it fit you? (In-context hint)</label>
        <input class="input" id="anchorNote" placeholder="Hits 2cm below belt, relaxed boxy chest" />
      </div>

      <button class="btn btn-primary btn-full" id="saveAnchorModalBtn">Save Owned Fit Anchor</button>
    </div>
  `);

  document.getElementById('anchorSlot').addEventListener('change', (e) => {
    const isBottom = e.target.value === 'bottom';
    document.getElementById('anchorDimsUpper').classList.toggle('hidden', isBottom);
    document.getElementById('anchorDimsLower').classList.toggle('hidden', !isBottom);
  });

  document.getElementById('anchorPhotoInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    uploadedPhoto = await compressImageFile(file, 1024);
    document.getElementById('anchorPreviewThumb').innerHTML = `<img src="${uploadedPhoto}" style="width:100%;height:100%;object-fit:cover;" />`;
  });

  document.getElementById('saveAnchorModalBtn').addEventListener('click', async () => {
    const slot = document.getElementById('anchorSlot').value;
    const measurements = slot === 'bottom'
      ? {
          waistCm: Number(document.getElementById('ancWaist').value) || undefined,
          inseamCm: Number(document.getElementById('ancInseam').value) || undefined,
          legOpeningCm: Number(document.getElementById('ancHem').value) || undefined
        }
      : {
          lengthCm: Number(document.getElementById('ancLen').value) || undefined,
          chestCm: Number(document.getElementById('ancChest').value) || undefined,
          shoulderCm: Number(document.getElementById('ancShld').value) || undefined
        };

    const res = await api('/api/anchors', {
      method: 'POST',
      body: JSON.stringify({
        label: document.getElementById('anchorLabel').value.trim() || 'My Owned Reference Piece',
        slot,
        photoDataUrl: uploadedPhoto,
        measurements,
        fitNote: document.getElementById('anchorNote').value.trim()
      })
    });
    state.ownedAnchors = res.ownedAnchors;
    closeModal();
    await evaluateStudioSizing();
    renderProfileTab();
    renderStudioTab();
    showToast('Owned fit anchor added — calibration active!');
  });
}

function openCustomGarmentModal() {
  const defaultSlot = ['top', 'outerwear', 'bottom'].includes(state.studio.activeSlot)
    ? state.studio.activeSlot
    : 'top';
  let prodPhoto = null;
  let modelPhoto = null;

  openModal('Add Custom Garment + Measurements', `
    <div style="display:flex;flex-direction:column;gap:10px;">
      <div class="muted" style="font-size:11.5px;">Drop in any real piece you want to try on (e.g. a cropped tee from Grailed/SSENSE) with its flat-lay cm measurements and reference photos.</div>

      <div class="field-grid">
        <div class="field">
          <label>Garment Name</label>
          <input class="input" id="cgName" placeholder="Cropped Heavy Boxy Tee" />
        </div>
        <div class="field">
          <label>Slot</label>
          <select class="select" id="cgSlot">
            <option value="top" ${defaultSlot === 'top' ? 'selected' : ''}>Top / Tee / Knit</option>
            <option value="outerwear" ${defaultSlot === 'outerwear' ? 'selected' : ''}>Outerwear / Jacket</option>
            <option value="bottom" ${defaultSlot === 'bottom' ? 'selected' : ''}>Bottom / Pant</option>
          </select>
        </div>
      </div>

      <div class="field-grid" style="grid-template-columns:1fr 1fr 70px;">
        <div class="field"><label>Brand</label><input class="input" id="cgBrand" placeholder="Our Legacy" /></div>
        <div class="field"><label>Color / Wash</label><input class="input" id="cgColor" placeholder="Washed Black" /></div>
        <div class="field"><label>Swatch</label><input class="input" type="color" id="cgSwatch" value="#242529" style="padding:3px;height:40px;" /></div>
      </div>

      <div class="field-grid" style="grid-template-columns:repeat(3,1fr);" id="cgDimsUpper">
        <div class="field"><label>Length cm</label><input class="input mono" type="number" step="0.5" id="cgLen" value="56" /></div>
        <div class="field"><label>Chest cm</label><input class="input mono" type="number" step="0.5" id="cgChest" value="120" /></div>
        <div class="field"><label>Shoulder cm</label><input class="input mono" type="number" step="0.5" id="cgShld" value="53" /></div>
      </div>

      <div class="field-grid hidden" style="grid-template-columns:repeat(3,1fr);" id="cgDimsLower">
        <div class="field"><label>Waist cm</label><input class="input mono" type="number" step="0.5" id="cgWaist" value="82" /></div>
        <div class="field"><label>Inseam cm</label><input class="input mono" type="number" step="0.5" id="cgInseam" value="80" /></div>
        <div class="field"><label>Hem Open cm</label><input class="input mono" type="number" step="0.5" id="cgHem" value="27" /></div>
      </div>

      <div class="field-grid">
        <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
          <span id="cgProdLbl">+ Flat-Lay Photo</span>
          <input type="file" accept="image/*" id="cgProdInput" class="hidden" />
        </label>
        <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
          <span id="cgModelLbl">+ On-Model Photo</span>
          <input type="file" accept="image/*" id="cgModelInput" class="hidden" />
        </label>
      </div>

      <button class="btn btn-primary btn-full" id="saveCustomGarmentBtn">Add & Equip In Fit Studio</button>
    </div>
  `);

  const syncDims = () => {
    const isBottom = document.getElementById('cgSlot').value === 'bottom';
    document.getElementById('cgDimsUpper').classList.toggle('hidden', isBottom);
    document.getElementById('cgDimsLower').classList.toggle('hidden', !isBottom);
  };
  syncDims();
  document.getElementById('cgSlot').addEventListener('change', syncDims);

  document.getElementById('cgProdInput').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    prodPhoto = await compressImageFile(f, 1024);
    document.getElementById('cgProdLbl').textContent = '✓ Flat-Lay Added';
  });

  document.getElementById('cgModelInput').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    modelPhoto = await compressImageFile(f, 1024);
    document.getElementById('cgModelLbl').textContent = '✓ On-Model Added';
  });

  document.getElementById('saveCustomGarmentBtn').addEventListener('click', async () => {
    const slot = document.getElementById('cgSlot').value;
    const measurements = slot === 'bottom'
      ? {
          waistCm: Number(document.getElementById('cgWaist').value) || 82,
          inseamCm: Number(document.getElementById('cgInseam').value) || 80,
          legOpeningCm: Number(document.getElementById('cgHem').value) || 27
        }
      : {
          lengthCm: Number(document.getElementById('cgLen').value) || 56,
          chestCm: Number(document.getElementById('cgChest').value) || 120,
          shoulderCm: Number(document.getElementById('cgShld').value) || 53
        };

    const res = await api('/api/garments/custom', {
      method: 'POST',
      body: JSON.stringify({
        slot,
        baseSize: state.studio.sizes[slot] || 'M',
        name: document.getElementById('cgName').value.trim() || 'Custom Cropped Garment',
        brand: document.getElementById('cgBrand').value.trim() || 'CUSTOM',
        color: document.getElementById('cgColor').value.trim() || 'Washed Black',
        swatch: document.getElementById('cgSwatch').value,
        measurements,
        productPhotos: prodPhoto ? [prodPhoto] : [],
        modelPhotos: modelPhoto ? [modelPhoto] : []
      })
    });

    state.garments = res.garments;
    state.garmentRefs = res.garmentRefs;
    state.studio.activeSlot = slot;
    state.studio.configuredItems[slot] = res.garment.id;
    state.studio.disabledSlots = state.studio.disabledSlots.filter((x) => x !== slot);
    delete state.studio.measurementOverrides[slot];

    closeModal();
    await evaluateStudioSizing();
    state.studio.stageMode = 'blueprint';
    renderStudioTab();
    showToast(`Equipped "${res.garment.name}" in 3D Fit Studio!`);
  });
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
    const input = document.getElementById('newCommentInput');
    const text = input.value.trim();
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
  if (!render) {
    showToast('Tap "Generate AI Fit" first before posting to the feed!');
    return;
  }

  openModal('Post Fit Check to Community Feed', `
    <div style="display:flex;gap:12px;align-items:center;margin-bottom:12px;">
      <img src="${render.imageDataUrl}" alt="Preview" style="width:74px;height:110px;object-fit:cover;border-radius:12px;border:1px solid var(--border);" />
      <div style="flex:1;">
        <div style="font-weight:700;font-size:14px;">${esc(render.packTitle)}</div>
        <div class="muted mono" style="font-size:11px;margin-top:4px;">Fit Score ${render.overallFitScore}% · ${esc(render.sizes.top || 'M')} / ${esc(render.sizes.bottom || 'M')}</div>
      </div>
    </div>
    <div class="field" style="margin-bottom:12px;">
      <label>Caption (ask the community to Cop or Drop)</label>
      <textarea class="textarea" id="shareCaption" rows="3" placeholder="Testing the cropped 56cm tee against my owned tee anchor — cop or drop?"></textarea>
    </div>
    <button class="btn btn-primary btn-full" id="confirmPublishBtn">Publish Fit Check</button>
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
    showToast('Published your Fit Check to the community feed!');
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
        <div style="font-size:12px;color:var(--ink-muted);">Full Pack Bundle (-${ev.bundleDiscountPct}%)</div>
        <div class="mono" style="font-size:20px;font-weight:900;color:var(--lime);">$${ev.bundlePrice} <span style="font-size:12px;color:var(--ink-dim);text-decoration:line-through;">$${ev.totalPrice}</span></div>
      </div>
      <span class="pill lime mono">ALL SIZES LOCKED</span>
    </div>
    <button class="btn btn-primary btn-full" id="confirmCopOrderBtn">Reserve Weekly Drop Pack ($${ev.bundlePrice})</button>
    <div class="muted" style="text-align:center;font-size:11px;margin-top:8px;">MVP Checkout Preview — links directly to brand carts in production.</div>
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
        resolve(canvas.toDataURL('image/jpeg', 0.86));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

init();
