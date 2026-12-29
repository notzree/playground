// FITDROP v1 MVP — Two-Stage Digital Twin (Canonical Studio Twin + Meta SAM 3D Body) -> Face-Locked Garment Projection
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

  // Twin Builder busy states
  twinBusy: {
    canonical: false,
    sam3d: false,
    trellis: false,
    selectedTwinModel: 'fal-ai/nano-banana-pro/edit'
  },

  // Fit Studio working state
  studio: {
    packId: null,
    configuredItems: {},
    sizes: {},
    disabledSlots: [],
    measurementOverrides: {},
    activeSlot: 'top',
    sceneId: 'soho-daylight',
    stageMode: 'render', // 'render' | 'twin' | 'sam3d' | 'compare' | 'blueprint'
    yawRad: 0.12,
    show3DGuides: true,
    useCanonicalTwin: true,
    includeBlueprint3D: false, // IMPORTANT: OFF by default so clay never pollutes photoreal faces/shoulders!
    includeOwnedAnchors: true,
    evaluation: null,
    currentRender: null,
    compareResult: null,
    isGenerating: false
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
    state.digitalTwin = data.digitalTwin || state.digitalTwin;
    state.packs = data.packs;
    state.profile = data.profile;
    state.feedPosts = data.feedPosts;
    state.renders = data.renders;
    state.providerStatus = data.providerStatus;

    // If user already had fal configured with legacy FLUX Kontext, suggest Nano Banana Pro seamlessly
    if (
      state.providerStatus?.activeProvider === 'fal' &&
      state.providerStatus?.activeModel === 'fal-ai/flux-pro/kontext/max/multi'
    ) {
      state.providerStatus.activeModel = 'fal-ai/nano-banana-pro/edit';
    }

    updateHeaderProviderChip();
    startCountdownTicker();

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
  if (tabName === 'studio' && state.studio.stageMode === 'blueprint') {
    requestAnimationFrame(() => drawStudio3DCanvas());
  }
}

function updateHeaderProviderChip() {
  const ps = state.providerStatus;
  if (!ps) return;
  const active = ps.providers.find((p) => p.id === ps.activeProvider);
  let label = active ? active.name.split(' (')[0] : 'Demo Studio';
  if (ps.activeProvider === 'fal' && ps.activeModel) {
    if (ps.activeModel.includes('nano-banana')) label = 'fal · Nano Banana';
    else if (ps.activeModel.includes('seedream')) label = 'fal · Seedream 5.5';
    else if (ps.activeModel.includes('kolors')) label = 'fal · Kling VTON';
    else if (ps.activeModel.includes('fashn')) label = 'fal · FASHN v1.6';
    else label = 'fal · FLUX';
  }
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
  const hasTwin = Boolean(state.digitalTwin?.canonicalTwinDataUrl);
  const bodySummary = p
    ? `${cmToFeetInches(p.heightCm)} · ${p.weightKg}kg · ${hasTwin ? 'Twin Ready' : 'Setup Twin'}`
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
            Try On This Pack On My Twin →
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
        <span class="pill ${hasTwin ? 'lime' : 'warn'} mono" style="cursor:pointer;" id="bannerTwinPill">${esc(bodySummary)}</span>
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
// TAB 2: FIT STUDIO (STAGE 2 — FACE-LOCKED GARMENT PROJECTION)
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
  state.studio.stageMode = state.studio.currentRender
    ? 'render'
    : state.digitalTwin?.canonicalTwinDataUrl
      ? 'twin'
      : 'render';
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

function drawStudio3DCanvas() {
  const canvas = document.getElementById('fit3dCanvas');
  const s = state.studio;
  if (!canvas || !state.profile || !s.evaluation) return;
  const scene = buildParametricFitScene({ profile: state.profile, evaluation: s.evaluation });
  const topSlot = s.evaluation.slots.top;

  render3DSceneToCanvas(canvas, scene, {
    yawRad: s.yawRad,
    mode: 'blueprint',
    showGuides: s.show3DGuides,
    topIsCropped: Boolean(topSlot?.isCropped),
    cropDeltaCm: Math.abs(topSlot?.deltas?.hemDeltaFromWaistCm || 0),
    outerSize: s.evaluation.slots.outerwear?.selectedSize || '',
    topSize: topSlot?.selectedSize || '',
    bottomSize: s.evaluation.slots.bottom?.selectedSize || ''
  });
}

async function generateStudioTryOn({ forceProvider = null, forceModel = null } = {}) {
  const s = state.studio;
  s.isGenerating = true;
  renderStudioTab();

  try {
    const provider = forceProvider || state.providerStatus?.activeProvider || 'demo';
    const model = forceModel || state.providerStatus?.activeModel;

    // Only export depth/blueprint PNG if user explicitly picked FLUX Depth or opted in
    let blueprintPngDataUrl = null;
    let depthMapPngDataUrl = null;
    const needsDepth = Boolean(model && model.includes('depth'));
    if (s.includeBlueprint3D || needsDepth) {
      const guides = exportClean3DGuides({
        profile: state.profile,
        evaluation: s.evaluation,
        yawRad: 0.08
      });
      blueprintPngDataUrl = guides.blueprintPngDataUrl;
      depthMapPngDataUrl = guides.depthMapPngDataUrl;
    }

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
        model,
        useCanonicalTwin: s.useCanonicalTwin,
        blueprintPngDataUrl,
        depthMapPngDataUrl,
        includeBlueprint3D: s.includeBlueprint3D,
        includeOwnedAnchors: s.includeOwnedAnchors
      })
    });

    s.currentRender = data.render;
    s.evaluation = data.evaluation;
    s.stageMode = 'render';

    state.renders.unshift(data.render);
    if (data.fallbackReason) {
      showToast(data.fallbackReason);
    } else {
      showToast(`Rendered via ${data.render.model} (${data.render.refsUsed || 0} refs · ${(data.render.durationMs / 1000).toFixed(1)}s)`);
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
  renderStudioTab();

  try {
    const provider = state.providerStatus?.activeProvider || 'demo';
    const model = state.providerStatus?.activeModel;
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
        model,
        useCanonicalTwin: s.useCanonicalTwin,
        includeBlueprint3D: false,
        includeOwnedAnchors: s.includeOwnedAnchors
      })
    });
    s.compareResult = data;
    showToast(`Comparing ${slot.toUpperCase()} Size ${sizeA} vs ${sizeB}`);
  } catch (err) {
    s.stageMode = 'render';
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

  const twin = state.digitalTwin || {};
  const hasCanonicalTwin = Boolean(twin.canonicalTwinDataUrl);
  const hasFacePhoto = Boolean(state.profile?.facePhotoDataUrl);
  const hasSam3D = Boolean(twin.sam3d?.glbUrl || twin.sam3d?.visualizationDataUrl);
  const hasTextured3D = Boolean(twin.textured3d?.glbUrl);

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
  const totalGarmentRefCount = countTotalGarmentRefs(s.configuredItems, s.disabledSlots);
  const anchorPhotoCount = (state.ownedAnchors || []).filter((a) => a.photoDataUrl).length;
  const isSizableApparel = slotReport && !slotReport.garment.isFootwear && !slotReport.garment.isAccessory;
  const sizeChoices = slotReport?.garment?.isFootwear ? state.shoeSizes : state.sizes;
  const matchingCalibrations = (s.evaluation.calibrations || []).filter((c) => c.targetSlot === s.activeSlot);

  const ps = state.providerStatus;
  const isFalActive = ps?.activeProvider === 'fal';
  const falModelsQuick = [
    { id: 'fal-ai/nano-banana-pro/edit', short: 'Nano Banana Pro ★' },
    { id: 'bytedance/seedream/v5.5/edit', short: 'Seedream 5.5' },
    { id: 'fal-ai/kling/v1-5/kolors-virtual-try-on', short: 'Kling VTON' },
    { id: 'fal-ai/fashn/tryon/v1.6', short: 'FASHN v1.6' },
    { id: 'fal-ai/flux-2/edit', short: 'FLUX.2' }
  ];

  // Stage Content
  let stageContentHtml = '';
  if (s.stageMode === 'twin') {
    stageContentHtml = `
      <div class="stage-single">
        <div class="stage-overlay-top">
          <span class="pill lime mono">STAGE 1 · CANONICAL STUDIO TWIN</span>
          ${twin.canonicalTwinModel ? `<span class="pill mono">${esc(twin.canonicalTwinModel.split('/').slice(-2).join('/'))}</span>` : ''}
        </div>
        ${hasCanonicalTwin
          ? `<img src="${twin.canonicalTwinDataUrl}" alt="Canonical Studio Twin" />`
          : `<div style="padding:26px;text-align:center;display:flex;flex-direction:column;gap:10px;align-items:center;">
              <div style="font-weight:800;font-size:15px;">Build Your Photoreal Studio Twin First</div>
              <div class="muted" style="font-size:12px;">Upload 1 clear face close-up + 1 body photo in <strong>Twin & AI</strong> so every try-on preserves your exact face & physique with zero gym clutter.</div>
              <button class="btn btn-primary btn-sm" id="stageGoTwinBtn">Go to Twin Builder →</button>
            </div>`}
      </div>
    `;
  } else if (s.stageMode === 'sam3d') {
    const glbSrc = twin.textured3d?.glbUrl || twin.sam3d?.glbUrl || null;
    stageContentHtml = `
      <div class="stage-single" style="flex-direction:column;">
        <div class="stage-overlay-top">
          <span class="pill cyan mono">${hasTextured3D ? 'TRELLIS 2 TEXTURED 3D' : hasSam3D ? 'META SAM 3D BODY (MHR · 70 KP)' : 'REAL 3D BODY MESH'}</span>
          ${glbSrc ? `<a href="${esc(glbSrc)}" target="_blank" rel="noopener" class="pill mono" style="pointer-events:auto;text-decoration:none;">↓ GLB</a>` : ''}
        </div>
        ${glbSrc
          ? `<model-viewer src="${esc(glbSrc)}" camera-controls auto-rotate shadow-intensity="1" exposure="1.05" alt="Your Real 3D Body Mesh"></model-viewer>`
          : twin.sam3d?.visualizationDataUrl
            ? `<img src="${twin.sam3d.visualizationDataUrl}" alt="SAM 3D Body Reconstruction" />`
            : `<div style="padding:26px;text-align:center;display:flex;flex-direction:column;gap:10px;align-items:center;">
                <div style="font-weight:800;font-size:15px;">Meta SAM 3D Body Not Run Yet</div>
                <div class="muted" style="font-size:12px;">Reconstruct a real anatomical 3D body mesh (70 keypoints, MHR rig, ~$0.02 on fal.ai) in <strong>Twin & AI</strong>—no low-poly Roblox look.</div>
                <button class="btn btn-primary btn-sm" id="stageRunSamBtn">Run Meta SAM 3D Body →</button>
              </div>`}
      </div>
    `;
  } else if (s.stageMode === 'blueprint') {
    const topSlot = s.evaluation.slots.top;
    stageContentHtml = `
      <div class="canvas-3d-wrap" id="canvas3dWrap">
        <div class="stage-overlay-top">
          <span class="pill mono">CM CROP GUIDE (MEASUREMENT ONLY)</span>
          ${topSlot?.isCropped
            ? `<span class="pill lime mono">CROPPED ${Math.abs(topSlot.deltas.hemDeltaFromWaistCm)}cm ABOVE WAIST</span>`
            : `<span class="pill mono">DRAG TO SPIN</span>`}
        </div>
        <canvas id="fit3dCanvas" width="720" height="1080"></canvas>
        <div class="canvas-controls-bottom">
          <div style="display:flex;gap:4px;">
            <button class="cam-btn ${Math.abs(s.yawRad) < 0.18 ? 'active' : ''}" data-cam-yaw="0">Front</button>
            <button class="cam-btn ${Math.abs(s.yawRad - 0.55) < 0.25 ? 'active' : ''}" data-cam-yaw="0.55">3/4</button>
            <button class="cam-btn ${Math.abs(s.yawRad - 1.45) < 0.25 ? 'active' : ''}" data-cam-yaw="1.45">Side</button>
          </div>
          <button class="cam-btn ${s.show3DGuides ? 'active' : ''}" id="toggle3DGuidesBtn">Lines ${s.show3DGuides ? 'ON' : 'OFF'}</button>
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
          <span class="pill mono">${esc((s.currentRender?.model || ps?.activeModel || 'demo').split('/').slice(-2).join('/'))}</span>
        </div>
        ${s.currentRender
          ? `<img src="${s.currentRender.imageDataUrl}" alt="Generated try-on preview" />`
          : hasCanonicalTwin
            ? `<img src="${twin.canonicalTwinDataUrl}" alt="Studio Twin ready for try-on" style="opacity:0.9;" />`
            : `<div style="padding:26px;text-align:center;display:flex;flex-direction:column;gap:10px;align-items:center;">
                <div style="font-weight:800;font-size:15px;">Ready for Face-Locked Try-On</div>
                <div class="muted" style="font-size:12px;">For best results: upload your <strong>Clear Face Photo + Body Photo</strong> and build your <strong>Studio Twin</strong> in Twin & AI, then tap <strong>Generate AI Fit</strong>.</div>
                <button class="btn btn-secondary btn-sm" id="emptyGoTwinBtn">Setup Face + Studio Twin →</button>
              </div>`}
      </div>
    `;
  }

  // Live Measurement Sliders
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
            <span class="section-eyebrow">EXACT GARMENT DIMENSIONS (CM)</span>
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
            <span class="section-eyebrow">EXACT GARMENT DIMENSIONS (CM)</span>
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
      <div class="stage-mode-bar" style="grid-template-columns:repeat(5,1fr);">
        <button class="mode-tab ${s.stageMode === 'render' ? 'active' : ''}" data-stage-mode="render">AI Render</button>
        <button class="mode-tab ${s.stageMode === 'twin' ? 'active' : ''}" data-stage-mode="twin">Twin</button>
        <button class="mode-tab ${s.stageMode === 'sam3d' ? 'active' : ''}" data-stage-mode="sam3d">Real 3D</button>
        <button class="mode-tab ${s.stageMode === 'compare' ? 'active' : ''}" data-stage-mode="compare">S vs XL</button>
        <button class="mode-tab ${s.stageMode === 'blueprint' ? 'active' : ''}" data-stage-mode="blueprint">Cm Guide</button>
      </div>

      ${stageContentHtml}

      ${s.isGenerating ? `
        <div class="stage-loading">
          <div class="spinner"></div>
          <div style="font-weight:700;font-size:14px;">Projecting Outfit Onto Your Twin...</div>
          <div class="muted" style="font-size:11.5px;">Model: <strong>${esc(ps?.activeModel || 'demo')}</strong> · Face-locked with ${hasCanonicalTwin ? 'Studio Twin' : 'Body Ref'}${hasFacePhoto ? ' + Clear Face Close-Up' : ''}</div>
        </div>
      ` : ''}

      <div class="stage-footer">
        <!-- Photographic Context Strip (ZERO Roblox clay sent by default!) -->
        <div class="context-strip">
          <button class="ctx-toggle ${hasCanonicalTwin && s.useCanonicalTwin ? 'on' : 'warn'}" id="ctxTwinChip">
            ${hasCanonicalTwin ? (s.useCanonicalTwin ? '✓ Studio Twin' : '○ Studio Twin') : '⚠ Build Studio Twin'}
          </button>
          <button class="ctx-toggle ${hasFacePhoto ? 'on' : 'warn'}" id="ctxFaceChip">
            ${hasFacePhoto ? '✓ Face Lock' : '⚠ Add Face Ref'}
          </button>
          <button class="ctx-toggle ${s.includeOwnedAnchors && anchorPhotoCount ? 'on' : ''}" id="ctxToggleAnchors">
            ${anchorPhotoCount ? (s.includeOwnedAnchors ? `✓ ${anchorPhotoCount} Owned` : `○ ${anchorPhotoCount} Owned`) : '+ Owned Ref'}
          </button>
          <span class="ctx-toggle ${totalGarmentRefCount ? 'on' : ''}" style="cursor:default;">
            ${totalGarmentRefCount ? `✓ ${totalGarmentRefCount} Garment Img` : '0 Garment Img'}
          </span>
        </div>

        <!-- 1-Tap fal.ai Model Switcher right inside Studio! -->
        ${isFalActive ? `
          <div class="pill-scroll">
            ${falModelsQuick.map((m) => `
              <button class="filter-pill ${ps.activeModel === m.id ? 'active' : ''}" data-quick-fal-model="${m.id}" style="padding:5px 10px;font-size:11px;">
                ${esc(m.short)}
              </button>
            `).join('')}
          </div>
        ` : ''}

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
            ✦ Generate Me In Fit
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
          <strong>${esc(s.activeSlot.toUpperCase())}</strong> is hidden so your top/crop is clearly visible.
          <div style="margin-top:8px;"><button class="btn btn-secondary btn-sm" id="reEnableSlotBtn">Turn ${esc(s.activeSlot)} Back ON</button></div>
        </div>
      ` : `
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

        ${slidersHtml}

        ${matchingCalibrations.length ? `
          <div class="calibration-callout">
            <div class="mono" style="font-size:10px;color:var(--cyan);font-weight:800;margin-bottom:3px;">IN-CONTEXT OWNED-CLOTHES CALIBRATION</div>
            ${matchingCalibrations.map((c) => `
              <div>• vs. <strong>${esc(c.anchorLabel)}</strong>: ${esc(c.summary)}</div>
            `).join('')}
          </div>
        ` : ''}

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

        ${activeGarment ? `
          <div style="border-top:1px solid var(--border);padding-top:11px;display:flex;flex-direction:column;gap:10px;">
            <div>
              <div class="section-eyebrow">GARMENT VISUAL CONTEXT (${esc(activeGarment.name)})</div>
              <div class="muted" style="font-size:11px;margin-top:2px;">Attach product flat-lay and/or on-model photos so Nano Banana Pro, Seedream, Kling, or FASHN projects the exact garment.</div>
            </div>

            <div>
              <div class="row-between" style="margin-bottom:6px;">
                <span style="font-size:11.5px;font-weight:700;">1. Product / Flat-Lay Photos</span>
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
                `).join('') || `<span class="muted" style="font-size:11px;">None attached yet — attach a real garment photo for exact projection.</span>`}
              </div>
            </div>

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
                `).join('') || `<span class="muted" style="font-size:11px;">None attached yet — optional, helps show real fabric drape.</span>`}
              </div>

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

      ${s.currentRender?.prompt ? `
        <details class="prompt-box">
          <summary>Inspect Reference Manifest & Prompt (${s.currentRender.referenceSummary?.length || 0} images sent)</summary>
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

  if (s.stageMode === 'blueprint') {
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

  document.getElementById('stageGoTwinBtn')?.addEventListener('click', () => switchTab('profile'));
  document.getElementById('emptyGoTwinBtn')?.addEventListener('click', () => switchTab('profile'));
  document.getElementById('stageRunSamBtn')?.addEventListener('click', () => {
    switchTab('profile');
    setTimeout(() => document.getElementById('twinBuilderCard')?.scrollIntoView({ behavior: 'smooth' }), 80);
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

  document.getElementById('ctxTwinChip')?.addEventListener('click', () => {
    if (!hasCanonicalTwin) {
      switchTab('profile');
      setTimeout(() => document.getElementById('twinBuilderCard')?.scrollIntoView({ behavior: 'smooth' }), 80);
      return;
    }
    s.useCanonicalTwin = !s.useCanonicalTwin;
    showToast(s.useCanonicalTwin ? 'Using Canonical Studio Twin' : 'Using Raw Body Ref (A/B mode)');
    renderStudioTab();
  });

  document.getElementById('ctxFaceChip')?.addEventListener('click', () => switchTab('profile'));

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

  // 1-tap fal.ai model switch right inside Fit Studio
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
      showToast(`Switched to ${nextModel.split('/').slice(-2).join('/')}`);
    });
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

  let sliderDebounce = null;
  root.querySelectorAll('[data-measure-slider]').forEach((input) => {
    input.addEventListener('input', () => {
      const key = input.dataset.measureSlider;
      const val = Number(input.value);
      s.measurementOverrides[s.activeSlot] = {
        ...(s.measurementOverrides[s.activeSlot] || {}),
        [key]: val
      };
      if (s.evaluation?.slots?.[s.activeSlot]?.spec) {
        s.evaluation.slots[s.activeSlot].spec[key] = val;
        if (s.stageMode === 'blueprint') drawStudio3DCanvas();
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

  wrap.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    wrap.setPointerCapture(e.pointerId);
    dragging = true;
    lastX = e.clientX;
  });
  wrap.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    state.studio.yawRad += (e.clientX - lastX) * 0.012;
    lastX = e.clientX;
    drawStudio3DCanvas();
  });
  wrap.addEventListener('pointerup', () => { dragging = false; });
  wrap.addEventListener('pointercancel', () => { dragging = false; });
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
      showToast(`Loaded ${post.authorHandle}'s fit — scaled to your body twin`);
    });
  });
}

// =========================================================================
// TAB 4: PROFILE — FACE+BODY REFS, STAGE-1 DIGITAL TWIN BUILDER, OWNED ANCHORS, AI SETTINGS
// =========================================================================
function renderProfileTab() {
  const root = document.getElementById('tab-profile');
  const p = state.profile;
  const ps = state.providerStatus;
  const twin = state.digitalTwin || {};
  const busy = state.twinBusy;
  if (!p || !ps) return;

  const activeProviderObj = ps.providers.find((x) => x.id === ps.activeProvider) || ps.providers[0];
  const hasFace = Boolean(p.facePhotoDataUrl);
  const hasBody = Boolean(p.bodyPhotoDataUrl || p.photoDataUrl);
  const samGlb = twin.textured3d?.glbUrl || twin.sam3d?.glbUrl || null;

  root.innerHTML = `
    <div>
      <div class="section-eyebrow">STAGE 1 · DIGITAL TWIN ONBOARDING</div>
      <h2 class="section-title">Your Realistic Model & AI</h2>
    </div>

    <!-- 1. Dual Reference Photos (Face Close-Up + Full Body) -->
    <div class="card" style="display:flex;flex-direction:column;gap:12px;">
      <div>
        <div class="section-eyebrow">STEP 1 · REQUIRED USER PHOTOS</div>
        <div class="muted" style="font-size:11.5px;margin-top:2px;">Separating your <strong>unobstructed face close-up</strong> from your <strong>body physique photo</strong> prevents generic face drift and gym-clothing bleed.</div>
      </div>

      <div class="dual-photo-grid">
        <div class="photo-slot-card ${hasFace ? 'filled' : ''}">
          <div class="row-between">
            <span class="mono" style="font-size:10px;font-weight:800;color:${hasFace ? 'var(--lime)' : 'var(--amber)'};">1. CLEAR FACE</span>
            ${hasFace ? `<button class="btn btn-ghost btn-sm" style="padding:2px 6px;font-size:10px;" id="removeFacePhotoBtn">✕</button>` : ''}
          </div>
          <div class="photo-slot-preview">
            ${hasFace ? `<img src="${p.facePhotoDataUrl}" alt="Face ref" />` : 'Upload clear close-up face<br/>(no hat, no phone)'}
          </div>
          <label class="btn ${hasFace ? 'btn-secondary' : 'btn-primary'} btn-sm btn-full" style="cursor:pointer;">
            ${hasFace ? 'Replace Face' : '+ Upload Face'}
            <input type="file" accept="image/*" id="facePhotoInput" class="hidden" />
          </label>
        </div>

        <div class="photo-slot-card ${hasBody ? 'filled' : ''}">
          <div class="row-between">
            <span class="mono" style="font-size:10px;font-weight:800;color:${hasBody ? 'var(--lime)' : 'var(--amber)'};">2. FULL BODY</span>
            ${hasBody ? `<button class="btn btn-ghost btn-sm" style="padding:2px 6px;font-size:10px;" id="removeBodyPhotoBtn">✕</button>` : ''}
          </div>
          <div class="photo-slot-preview">
            ${hasBody ? `<img src="${p.bodyPhotoDataUrl || p.photoDataUrl}" alt="Body ref" />` : 'Upload body photo<br/>(shows your real build)'}
          </div>
          <label class="btn ${hasBody ? 'btn-secondary' : 'btn-primary'} btn-sm btn-full" style="cursor:pointer;">
            ${hasBody ? 'Replace Body' : '+ Upload Body'}
            <input type="file" accept="image/*" id="bodyPhotoInput" class="hidden" />
          </label>
        </div>
      </div>

      <!-- Body Dimensions -->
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

      <details class="prompt-box">
        <summary>Fine-Tune Exact Measurements (Chest ${p.chestCm} · Shoulder ${p.shoulderCm} · Waist ${p.waistCm})</summary>
        <div style="display:flex;flex-direction:column;gap:8px;margin-top:10px;">
          <div class="field-grid">
            <div class="field"><label>Name</label><input class="input" id="profName" value="${esc(p.name)}" /></div>
            <div class="field"><label>Handle</label><input class="input" id="profHandle" value="${esc(p.handle)}" /></div>
          </div>
          <div class="row-between">
            <span class="section-eyebrow">ANTHROPOMETRIC CM</span>
            <button class="btn btn-ghost btn-sm" id="autoEstimateBtn">Auto-Estimate</button>
          </div>
          <div class="field-grid" style="grid-template-columns:repeat(3, 1fr);">
            <div class="field"><label>Chest</label><input class="input mono" type="number" step="0.5" id="profChest" value="${p.chestCm}" /></div>
            <div class="field"><label>Shoulder</label><input class="input mono" type="number" step="0.5" id="profShoulder" value="${p.shoulderCm}" /></div>
            <div class="field"><label>Waist</label><input class="input mono" type="number" step="0.5" id="profWaist" value="${p.waistCm}" /></div>
            <div class="field"><label>Hips</label><input class="input mono" type="number" step="0.5" id="profHip" value="${p.hipCm}" /></div>
            <div class="field"><label>Inseam</label><input class="input mono" type="number" step="0.5" id="profInseam" value="${p.inseamCm}" /></div>
            <div class="field">
              <label>Shoe</label>
              <select class="select mono" id="profShoe">
                ${state.shoeSizes.map((sz) => `<option value="${sz}" ${String(p.shoeSizeUS) === sz ? 'selected' : ''}>US ${sz}</option>`).join('')}
              </select>
            </div>
          </div>
        </div>
      </details>

      <button class="btn btn-secondary btn-full" id="saveProfileBtn">Save Measurements & Fit Scores</button>
    </div>

    <!-- 2. High-Fidelity Digital Twin Builder (Canonical Studio Twin + Meta SAM 3D Body + Trellis 2) -->
    <div class="card" id="twinBuilderCard" style="display:flex;flex-direction:column;gap:12px;border-color:rgba(212,255,42,0.28);">
      <div class="row-between">
        <div>
          <div class="section-eyebrow">STEP 2 · HIGH-FIDELITY DIGITAL TWIN</div>
          <div style="font-size:16px;font-weight:800;margin-top:2px;">Studio Twin + Real 3D Body</div>
        </div>
        <span class="pill ${twin.canonicalTwinDataUrl ? 'lime' : 'cyan'} mono">${twin.canonicalTwinDataUrl ? 'TWIN LOCKED' : 'NOT BUILT'}</span>
      </div>

      <div class="muted" style="font-size:11.5px;">
        First synthesizes a pristine head-to-toe <strong>Studio Twin</strong> of YOU (exact face + physique, neutral white tee & dark pants, zero gym clutter), then reconstructs your real anatomical 3D body mesh via <strong>Meta SAM 3D Body</strong> (~$0.02 on fal.ai).
      </div>

      <div class="field">
        <label>Studio Twin Generator Model</label>
        <select class="select mono" id="twinModelSelect" style="font-size:11.5px;">
          <option value="fal-ai/nano-banana-pro/edit" ${busy.selectedTwinModel === 'fal-ai/nano-banana-pro/edit' ? 'selected' : ''}>fal-ai/nano-banana-pro/edit (Recommended · FAL_KEY)</option>
          <option value="bytedance/seedream/v5.5/edit" ${busy.selectedTwinModel === 'bytedance/seedream/v5.5/edit' ? 'selected' : ''}>bytedance/seedream/v5.5/edit (FAL_KEY)</option>
          <option value="gemini-3-pro-image-preview" ${busy.selectedTwinModel === 'gemini-3-pro-image-preview' ? 'selected' : ''}>gemini-3-pro-image-preview (GEMINI_API_KEY)</option>
        </select>
      </div>

      <div class="row-between" style="gap:8px;">
        <button class="btn btn-primary" style="flex:1.3;" id="buildCanonicalTwinBtn" ${busy.canonical ? 'disabled' : ''}>
          ${busy.canonical ? 'Building Studio Twin...' : twin.canonicalTwinDataUrl ? '↻ Rebuild Studio Twin' : '✦ Build Studio Twin'}
        </button>
        <button class="btn btn-secondary" style="flex:1;" id="runSam3DBtn" ${busy.sam3d ? 'disabled' : ''}>
          ${busy.sam3d ? 'Running SAM 3D...' : '✦ Meta SAM 3D'}
        </button>
      </div>

      <div class="row-between" style="gap:8px;">
        <button class="btn btn-ghost btn-sm" style="flex:1;" id="runTrellis3DBtn" ${busy.trellis ? 'disabled' : ''}>
          ${busy.trellis ? 'Generating 3D...' : '+ Textured 3D (Trellis 2)'}
        </button>
        <label class="btn btn-ghost btn-sm" style="flex:1;cursor:pointer;">
          Upload Own Studio Photo
          <input type="file" accept="image/*" id="customCanonicalInput" class="hidden" />
        </label>
      </div>

      <!-- Twin Assets Side-by-Side Preview -->
      <div class="twin-preview-grid">
        <div class="twin-asset-box">
          <div class="twin-asset-media">
            ${busy.canonical
              ? `<div class="spinner"></div>`
              : twin.canonicalTwinDataUrl
                ? `<img src="${twin.canonicalTwinDataUrl}" alt="Canonical Studio Twin" />`
                : 'Canonical Studio Twin<br/>(Clean Full-Body You)'}
          </div>
          <div class="twin-asset-footer">
            <span class="mono" style="color:var(--lime);font-weight:700;">STUDIO TWIN</span>
            <span class="muted" style="font-size:10px;">${twin.canonicalTwinDataUrl ? 'Ready' : 'Pending'}</span>
          </div>
        </div>

        <div class="twin-asset-box">
          <div class="twin-asset-media">
            ${busy.sam3d || busy.trellis
              ? `<div class="spinner"></div>`
              : samGlb
                ? `<model-viewer src="${esc(samGlb)}" camera-controls auto-rotate shadow-intensity="1" alt="Real 3D Body Mesh"></model-viewer>`
                : twin.sam3d?.visualizationDataUrl
                  ? `<img src="${twin.sam3d.visualizationDataUrl}" alt="SAM 3D Body" />`
                  : 'Meta SAM 3D Body<br/>(Real MHR .glb Mesh)'}
          </div>
          <div class="twin-asset-footer">
            <span class="mono" style="color:var(--cyan);font-weight:700;">${twin.textured3d?.glbUrl ? 'TRELLIS 3D' : 'SAM 3D MESH'}</span>
            ${samGlb
              ? `<a href="${esc(samGlb)}" target="_blank" rel="noopener" class="mono" style="color:var(--ink);font-size:10px;">↓ .glb</a>`
              : `<span class="muted" style="font-size:10px;">~$0.02</span>`}
          </div>
        </div>
      </div>

      ${twin.sam3d?.visualizationDataUrl ? `
        <details class="prompt-box">
          <summary>View Meta SAM 3D Body Keypoint & Multi-View Overlay (${twin.sam3d.keypointsCount || 70} keypoints)</summary>
          <img src="${twin.sam3d.visualizationDataUrl}" alt="SAM 3D Body Multi-View" style="width:100%;border-radius:10px;margin-top:8px;" />
        </details>
      ` : ''}
    </div>

    <!-- 3. Owned Clothes Fit Anchors -->
    <div class="card" id="ownedAnchorsCard" style="display:flex;flex-direction:column;gap:11px;">
      <div class="row-between">
        <div>
          <div class="section-eyebrow">IN-CONTEXT FIT CALIBRATION</div>
          <div style="font-size:15.5px;font-weight:800;margin-top:2px;">Owned Clothes Fit Anchors</div>
        </div>
        <button class="btn btn-primary btn-sm" id="addOwnedAnchorBtn">+ Add Owned Fit</button>
      </div>
      <div class="muted" style="font-size:11.5px;">
        Upload photos of <strong>yourself wearing clothes you already own</strong> + their dimensions (e.g., 66cm tee). The AI sees how that real length sits on your torso and applies the exact cm delta!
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
        : `<div class="muted" style="padding:8px 10px;background:var(--surface-2);border-radius:11px;font-size:11.5px;">No owned fit anchors yet. Add 1 photo of you in a tee you know the length of to dial in cropped hems.</div>`}
    </div>

    <!-- 4. AI Provider Engine Settings -->
    <div class="card" id="aiSettingsCard" style="display:flex;flex-direction:column;gap:12px;">
      <div class="row-between">
        <div>
          <div class="section-eyebrow">STAGE 2 · PLUGGABLE FRONTIER AI</div>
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
          <label>fal.ai API Key — unlocks Nano Banana, Seedream, Kling, FASHN & SAM 3D (${badgeForKey(ps, 'fal')})</label>
          <input class="input mono" type="password" id="keyFal" placeholder="fal key... (leave blank to keep existing)" autocomplete="off" />
        </div>
        <div class="field">
          <label>Google Gemini Direct Key (${badgeForKey(ps, 'gemini')})</label>
          <input class="input mono" type="password" id="keyGemini" placeholder="AIza... (optional if using fal.ai)" autocomplete="off" />
        </div>
        <div class="field">
          <label>OpenAI API Key (${badgeForKey(ps, 'openai')})</label>
          <input class="input mono" type="password" id="keyOpenAI" placeholder="sk-... (optional)" autocomplete="off" />
        </div>
      </div>

      <button class="btn btn-primary btn-full" id="saveProviderBtn">Save AI Engine Settings</button>
    </div>

    <!-- 5. Saved Lookbook Renders -->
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

  // Bind Face & Body Photo Uploads
  document.getElementById('facePhotoInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await compressImageFile(file, 1024);
    const res = await api('/api/profile', { method: 'PUT', body: JSON.stringify({ facePhotoDataUrl: dataUrl }) });
    state.profile = res.profile;
    showToast('Clear Face photo saved!');
    renderProfileTab();
    renderStudioTab();
  });

  document.getElementById('removeFacePhotoBtn')?.addEventListener('click', async () => {
    const res = await api('/api/profile', { method: 'PUT', body: JSON.stringify({ facePhotoDataUrl: null }) });
    state.profile = res.profile;
    renderProfileTab();
    renderStudioTab();
  });

  document.getElementById('bodyPhotoInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await compressImageFile(file, 1024);
    const res = await api('/api/profile', { method: 'PUT', body: JSON.stringify({ bodyPhotoDataUrl: dataUrl }) });
    state.profile = res.profile;
    showToast('Full-Body photo saved!');
    renderProfileTab();
    renderStudioTab();
  });

  document.getElementById('removeBodyPhotoBtn')?.addEventListener('click', async () => {
    const res = await api('/api/profile', { method: 'PUT', body: JSON.stringify({ bodyPhotoDataUrl: null, photoDataUrl: null }) });
    state.profile = res.profile;
    renderProfileTab();
    renderStudioTab();
  });

  // Twin Builder Actions
  document.getElementById('twinModelSelect')?.addEventListener('change', (e) => {
    state.twinBusy.selectedTwinModel = e.target.value;
  });

  document.getElementById('buildCanonicalTwinBtn')?.addEventListener('click', async () => {
    state.twinBusy.canonical = true;
    renderProfileTab();
    try {
      const res = await api('/api/twin/canonical', {
        method: 'POST',
        body: JSON.stringify({ model: state.twinBusy.selectedTwinModel })
      });
      state.digitalTwin = res.digitalTwin;
      showToast(`Studio Twin built in ${(res.durationMs / 1000).toFixed(1)}s!`);
      renderAll();
    } catch (err) {
      showToast(`Twin error: ${err.message}`);
    } finally {
      state.twinBusy.canonical = false;
      renderProfileTab();
    }
  });

  document.getElementById('customCanonicalInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await compressImageFile(file, 1200);
    const res = await api('/api/twin/canonical', {
      method: 'POST',
      body: JSON.stringify({ customCanonicalDataUrl: dataUrl })
    });
    state.digitalTwin = res.digitalTwin;
    showToast('Custom Studio Twin photo saved!');
    renderAll();
  });

  document.getElementById('runSam3DBtn')?.addEventListener('click', async () => {
    state.twinBusy.sam3d = true;
    renderProfileTab();
    try {
      const res = await api('/api/twin/sam3d', { method: 'POST', body: JSON.stringify({}) });
      state.digitalTwin = res.digitalTwin;
      showToast(`Meta SAM 3D Body reconstructed (${res.sam3d.keypointsCount} keypoints)!`);
      renderAll();
    } catch (err) {
      showToast(`SAM 3D error: ${err.message}`);
    } finally {
      state.twinBusy.sam3d = false;
      renderProfileTab();
    }
  });

  document.getElementById('runTrellis3DBtn')?.addEventListener('click', async () => {
    state.twinBusy.trellis = true;
    renderProfileTab();
    try {
      const res = await api('/api/twin/trellis', { method: 'POST', body: JSON.stringify({}) });
      state.digitalTwin = res.digitalTwin;
      showToast('Textured 3D Avatar (Trellis 2) generated!');
      renderAll();
    } catch (err) {
      showToast(`Trellis 2 error: ${err.message}`);
    } finally {
      state.twinBusy.trellis = false;
      renderProfileTab();
    }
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
        name: document.getElementById('profName')?.value.trim() || p.name,
        handle: document.getElementById('profHandle')?.value.trim() || p.handle,
        heightCm: Number(document.getElementById('profHeight').value),
        weightKg: Number(document.getElementById('profWeight').value),
        build: document.getElementById('profBuild').value,
        fitPreference: document.getElementById('profFitPref').value,
        chestCm: Number(document.getElementById('profChest')?.value || p.chestCm),
        shoulderCm: Number(document.getElementById('profShoulder')?.value || p.shoulderCm),
        waistCm: Number(document.getElementById('profWaist')?.value || p.waistCm),
        hipCm: Number(document.getElementById('profHip')?.value || p.hipCm),
        inseamCm: Number(document.getElementById('profInseam')?.value || p.inseamCm),
        shoeSizeUS: document.getElementById('profShoe')?.value || p.shoeSizeUS
      })
    });
    state.profile = res.profile;
    state.packs = res.packs;
    await evaluateStudioSizing();
    renderAll();
    showToast('Measurements saved & drop fit scores recalculated!');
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
    showToast(`AI Engine set to ${payload.model}`);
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
    renderStudioTab();
    showToast(`Equipped "${res.garment.name}" in Fit Studio!`);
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
    showToast('Tap "Generate Me In Fit" first before posting to the feed!');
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
      <textarea class="textarea" id="shareCaption" rows="3" placeholder="Testing the cropped 56cm tee on my studio twin — cop or drop?"></textarea>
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
        resolve(canvas.toDataURL('image/jpeg', 0.88));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

init();
