import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  evaluateGarmentFit,
  evaluateOutfit,
  compileTryOnPrompt,
  normalizeProfile
} from '../src/sizingEngine.mjs';
import { getPackById, getDefaultPackConfig, SCENE_PRESETS } from '../src/catalog.mjs';
import { compileCanonicalTwinPrompt, compileTwinRefinePrompt } from '../src/providers/twinBuilder.mjs';
import { analyzeUserBodyAndIdentity } from '../src/providers/visionAnalyzer.mjs';
import { runTryOnGeneration } from '../src/providers/index.mjs';
import { createAppServer } from '../src/appServer.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');

const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2S8AAAAASUVORK5CYII=';

test('sizing engine distinguishes Size S vs Size XL ease and detects cropped shirt hems', () => {
  const profile = normalizeProfile({
    heightCm: 178,
    weightKg: 74,
    build: 'athletic',
    fitPreference: 'regular'
  });

  const fitS = evaluateGarmentFit('jkt-waxed-work', 'S', profile);
  const fitXL = evaluateGarmentFit('jkt-waxed-work', 'XL', profile);

  assert.ok(fitXL.deltas.chestEaseCm > fitS.deltas.chestEaseCm + 15);
  assert.ok(fitXL.deltas.shoulderDropPerSideCm > fitS.deltas.shoulderDropPerSideCm + 2);
  assert.ok(fitXL.scaleMeter > fitS.scaleMeter);

  const croppedS = evaluateGarmentFit('top-cropped-boxy-tee', 'S', profile);
  assert.equal(croppedS.isCropped, true, '55cm boxy tee on 178cm frame must flag as cropped');
  assert.ok(croppedS.deltas.hemDeltaFromWaistCm < -3);
});

test('Stage-1 Twin prompt and Stage-2 try-on prompt enforce face lock, crop line, and owned-clothes deltas', () => {
  const pack = getPackById('pack-neo-utilitarian');
  const items = getDefaultPackConfig(pack.id);
  const profile = normalizeProfile({ heightCm: 180, weightKg: 76, build: 'athletic', fitPreference: 'oversized' });

  const twinPrompt = compileCanonicalTwinPrompt(profile);
  assert.match(twinPrompt, /IMAGE 1 · FACE & HEAD IDENTITY/);
  assert.match(twinPrompt, /IMAGE 2 · REAL BODY PHYSIQUE/);
  assert.match(twinPrompt, /180cm/);
  assert.doesNotMatch(twinPrompt, /slim-fit|slim-fitting|slim tailored/i);

  const enrichedTwinPrompt = compileCanonicalTwinPrompt(profile, {
    identitySummary: 'East Asian man in late 20s with warm light-olive skin',
    eyewearAndHair: 'thin silver wire-rim rectangular glasses, medium-length side-parted black hair',
    physiqueSummary: 'Athletic broad-shouldered 180cm build',
    upperBodyDetail: 'broad rounded deltoids, full chest, defined upper arms, moderate V-taper',
    proportionNotes: 'Balanced torso-to-leg ratio'
  });
  assert.match(enrichedTwinPrompt, /thin silver wire-rim rectangular glasses/);
  assert.match(enrichedTwinPrompt, /broad rounded deltoids, full chest/);

  const ownedAnchors = [
    {
      id: 'anc-1',
      label: 'My Uniqlo Heavy Tee (L)',
      slot: 'top',
      photoDataUrl: TINY_PNG,
      measurements: { lengthCm: 67, chestCm: 114, shoulderCm: 50 },
      fitNote: 'Hits 2cm below belt'
    }
  ];

  const report = evaluateOutfit(pack, items, { top: 'S', bottom: 'L' }, profile, {
    disabledSlots: ['outerwear'],
    ownedAnchors
  });

  assert.equal(report.slots.outerwear, undefined);
  assert.ok(report.calibrations.length >= 1);
  assert.match(report.calibrations[0].summary, /12cm SHORTER/);

  const prompt = compileTryOnPrompt({
    pack,
    outfitReport: report,
    scenePreset: SCENE_PRESETS[0],
    referenceManifest: [
      { role: 'CANONICAL_TWIN', description: 'Clean studio full-body twin' },
      { role: 'USER_FACE_CLOSEUP', description: 'Exact face lock' },
      { role: 'OWNED_ANCHOR', description: 'User in 67cm Uniqlo tee' }
    ],
    hasUserPhoto: true,
    hasCanonicalTwin: true,
    hasFaceCloseUp: true,
    hasBlueprint3D: false
  });

  assert.match(prompt, /NON-NEGOTIABLE IDENTITY & PHYSIQUE LOCK/);
  assert.match(prompt, /CRITICAL CROP ENFORCEMENT/);
  assert.match(prompt, /IN-CONTEXT FIT CALIBRATION/);
  assert.match(prompt, /Natural candid editorial street-fashion stance/);

  const refinePrompt = compileTwinRefinePrompt(profile, 'leaner waist, longer legs');
  assert.match(refinePrompt, /leaner waist, longer legs/);
});

test('compileTryOnPrompt enforces base-twin crop hem override, oversized volume, uncuffed trouser break, excluded slots, and bodyLandmarks passthrough', async () => {
  const profile = normalizeProfile({ heightCm: 178, weightKg: 74, build: 'athletic', fitPreference: 'regular' });

  // 1. Cropped tee + disabled outerwear + full-length bottom
  const streetPack = getPackById('pack-neo-utilitarian');
  const streetItems = getDefaultPackConfig(streetPack.id);
  const croppedReport = evaluateOutfit(
    streetPack,
    streetItems,
    { top: 'S', bottom: 'L' },
    profile,
    { disabledSlots: ['outerwear'] }
  );

  const defaultLmPrompt = compileTryOnPrompt({
    pack: streetPack,
    outfitReport: croppedReport,
    scenePreset: SCENE_PRESETS[0],
    hasCanonicalTwin: true
  });
  assert.match(defaultLmPrompt, /CRITICAL CROP ENFORCEMENT/);
  assert.match(defaultLmPrompt, /CRITICAL CROP & BASE-TWIN HEM OVERRIDE/);
  assert.match(defaultLmPrompt, /Image 1's base studio shirt is TOO LONG/);
  assert.match(defaultLmPrompt, /menswear boxy crop/);
  assert.match(defaultLmPrompt, /stop cleanly at the top edge of the trouser waistband\/belt/);
  assert.match(defaultLmPrompt, /~45\.4% from crown/);
  assert.match(defaultLmPrompt, /above the 48% hip\/belt line/);
  assert.match(defaultLmPrompt, /belt buckle, waistband, and trouser front fly/);
  assert.match(defaultLmPrompt, /TROUSER HEM & BREAK LOCK/);
  assert.match(defaultLmPrompt, /DO NOT roll, fold, or pin-roll the cuffs/);
  assert.match(defaultLmPrompt, /EXCLUDED SLOTS \(DO NOT RENDER\): DO NOT add any outerwear\/jacket/);
  assert.doesNotMatch(defaultLmPrompt, /OVERSIZED VOLUME & SHOULDER-DROP LOCK/);
  assert.doesNotMatch(defaultLmPrompt, /ELONGATED OVERSIZED LENGTH & VOLUME LOCK/);

  // Custom bodyLandmarks shift hem % and ankle % through runTryOnGeneration
  const customLandmarks = {
    collarNeckPct: 15.5,
    shoulderApexPct: 18.0,
    naturalWaistPct: 39.0,
    beltHipLinePct: 49.5,
    crotchInseamPct: 53.0,
    kneePct: 74.0,
    anklePct: 94.0
  };
  const tryOnRes = await runTryOnGeneration({
    pack: streetPack,
    outfitReport: croppedReport,
    scenePreset: SCENE_PRESETS[0],
    bodyLandmarks: customLandmarks,
    provider: 'demo'
  });
  assert.match(tryOnRes.prompt, /~46\.4% from crown/);
  assert.match(tryOnRes.prompt, /above the 49\.5% hip\/belt line/);
  assert.match(tryOnRes.prompt, /~94% ankle\/shoe line/);

  // 2. Elongated oversized XL 3L shell parka (78cm, +17.5cm below waist) triggers ELONGATED OVERSIZED LENGTH & VOLUME LOCK WITHOUT "boxy"
  const techPack = getPackById('pack-tokyo-shell');
  const techItems = getDefaultPackConfig(techPack.id);
  const xlTechReport = evaluateOutfit(
    techPack,
    techItems,
    { outerwear: 'XL', top: 'M', bottom: 'M' },
    profile
  );
  assert.ok(xlTechReport.slots.outerwear.deltas.chestEaseCm >= 26);
  assert.ok(xlTechReport.slots.outerwear.deltas.hemDeltaFromWaistCm >= 8);
  const xlPrompt = compileTryOnPrompt({
    pack: techPack,
    outfitReport: xlTechReport,
    scenePreset: SCENE_PRESETS[1]
  });
  assert.match(xlPrompt, /ELONGATED OVERSIZED LENGTH & VOLUME LOCK/);
  assert.match(xlPrompt, /\+17\.5cm below the waist\/belt line/);
  assert.match(xlPrompt, /mid-thigh\/knee at ~58\.3% from crown/);
  assert.match(xlPrompt, /\+34\.1cm ease/);
  assert.match(xlPrompt, /\+5\.8cm\/side/);
  assert.match(xlPrompt, /full-length roomy sleeves/);
  assert.match(xlPrompt, /zero tailored waist tapering/);
  assert.doesNotMatch(xlPrompt, /\bboxy\b/i, 'Elongated 78cm oversized parka prompt must NEVER contain the word "boxy"');
  assert.doesNotMatch(xlPrompt, /OVERSIZED VOLUME & SHOULDER-DROP LOCK/);
  assert.doesNotMatch(xlPrompt, /CRITICAL CROP & BASE-TWIN HEM OVERRIDE/);
  assert.doesNotMatch(xlPrompt, /EXCLUDED SLOTS \(DO NOT RENDER\)/);

  // 3. Regular fitted shell + cropped trouser inseam override omit oversized and uncuffed locks
  const fittedCroppedBottomReport = evaluateOutfit(
    techPack,
    techItems,
    { outerwear: 'S', top: 'M', bottom: 'S' },
    profile,
    { measurementOverrides: { bottom: { inseamCm: 70 } } }
  );
  assert.ok(fittedCroppedBottomReport.slots.outerwear.deltas.chestEaseCm < 26);
  assert.ok(fittedCroppedBottomReport.slots.bottom.deltas.inseamDeltaCm < -1.0);
  const fittedPrompt = compileTryOnPrompt({
    pack: techPack,
    outfitReport: fittedCroppedBottomReport,
    scenePreset: SCENE_PRESETS[1]
  });
  assert.doesNotMatch(fittedPrompt, /OVERSIZED VOLUME & SHOULDER-DROP LOCK/);
  assert.doesNotMatch(fittedPrompt, /ELONGATED OVERSIZED LENGTH & VOLUME LOCK/);
  assert.doesNotMatch(fittedPrompt, /TROUSER HEM & BREAK LOCK/);
});

test('vision body analyzer falls back cleanly to neutral estimates when no API keys exist', async () => {
  const res = await analyzeUserBodyAndIdentity({
    facePhotoDataUrl: TINY_PNG,
    bodyPhotoDataUrl: TINY_PNG,
    heightCm: 178,
    weightKg: 70,
    savedSecrets: {}
  });
  assert.equal(res.source, 'fallback');
  assert.equal(res.inferredBuild, 'average');
  assert.equal(res.eyewearAndHair, '');
  assert.equal(res.upperBodyDetail, '');
  assert.ok(res.measurements.waistCm > 60);
});

test('vision analyzer falls back from gemini-3-flash-preview to claude-haiku-4.5 on non-OK HTTP and serializes structured detail errors', async () => {
  const origFetch = globalThis.fetch;
  const requestedModels = [];

  try {
    // 1. Primary returns 422 with structured detail array -> fallback succeeds
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      if (u.includes('storage/upload/initiate')) {
        return new Response(
          JSON.stringify({ upload_url: 'https://upload.example.test/put', file_url: 'https://cdn.example.test/img.png' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u === 'https://upload.example.test/put') {
        return new Response('', { status: 200 });
      }
      if (u.includes('openrouter/router/vision')) {
        const body = JSON.parse(init.body);
        requestedModels.push(body.model);
        if (body.model === 'google/gemini-3-flash-preview') {
          return new Response(
            JSON.stringify({ detail: [{ loc: ['body', 'model'], msg: 'model unavailable', type: 'value_error' }] }),
            { status: 422, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({
            output: JSON.stringify({
              identitySummary: 'South Asian man with warm tan skin',
              eyewearAndHair: 'matte black round acetate frames, short tapered black hair',
              physiqueSummary: 'Solid athletic build with broad shoulders',
              upperBodyDetail: 'wide deltoids, full pectorals, muscular upper arms, natural waist',
              proportionNotes: 'Proportional legs and torso',
              shortBadge: 'Broad athletic frame',
              inferredBuild: 'athletic',
              legsVisible: true,
              photoTip: '',
              measurements: { chestCm: 102, shoulderCm: 47, waistCm: 81, hipCm: 97, inseamCm: 80 }
            })
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected fetch URL: ${u}`);
    };

    const okRes = await analyzeUserBodyAndIdentity({
      facePhotoDataUrl: TINY_PNG,
      bodyPhotoDataUrl: TINY_PNG,
      heightCm: 178,
      weightKg: 78,
      savedSecrets: { falApiKey: 'test-fal-key' }
    });
    assert.deepEqual(requestedModels, ['google/gemini-3-flash-preview', 'anthropic/claude-haiku-4.5']);
    assert.equal(okRes.source, 'vlm');
    assert.equal(okRes.eyewearAndHair, 'matte black round acetate frames, short tapered black hair');
    assert.equal(okRes.upperBodyDetail, 'wide deltoids, full pectorals, muscular upper arms, natural waist');

    // 2. Both fal vision models return 422 with structured detail array -> clean JSON error string
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes('openrouter/router/vision')) {
        return new Response(
          JSON.stringify({ detail: [{ loc: ['body', 'model'], msg: 'retired model', type: 'value_error' }] }),
          { status: 422, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected fetch URL: ${u}`);
    };

    const errRes = await analyzeUserBodyAndIdentity({
      facePhotoDataUrl: TINY_PNG,
      bodyPhotoDataUrl: TINY_PNG,
      heightCm: 178,
      weightKg: 78,
      savedSecrets: { falApiKey: 'test-fal-key' }
    });
    assert.equal(errRes.source, 'fallback');
    assert.doesNotMatch(errRes.error, /\[object Object\]/);
    assert.match(errRes.error, /retired model/);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('HTTP API supports dual Face+Body onboarding, Canonical Studio Twin, face-locked manifest without clay pollution, and custom garments', async () => {
  const tmpDataDir = mkdtempSync(join(tmpdir(), 'fitdrop-test-'));
  const { server } = createAppServer({
    publicDir: join(rootDir, 'public'),
    dataDir: tmpDataDir
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Bootstrap includes digitalTwin and new fal.ai models
    const bootRes = await fetch(`${base}/api/bootstrap`);
    assert.equal(bootRes.status, 200);
    const boot = await bootRes.json();
    const falProvider = boot.providerStatus.providers.find((p) => p.id === 'fal');
    assert.equal(falProvider.models[0].id, 'bytedance/seedream/v5.5/edit');
    assert.equal(falProvider.models[1].id, 'fal-ai/nano-banana-pro/edit');
    assert.ok(falProvider.models.some((m) => m.id === 'fal-ai/kling/v1-5/kolors-virtual-try-on'));

    // 2. Upload separate Clear Face Photo + Full-Body Photo
    const profRes = await fetch(`${base}/api/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        heightCm: 180,
        weightKg: 76,
        build: 'athletic',
        fitPreference: 'oversized',
        facePhotoDataUrl: TINY_PNG,
        bodyPhotoDataUrl: TINY_PNG,
        recalculateMeasurements: true
      })
    });
    assert.equal(profRes.status, 200);
    const profJson = await profRes.json();
    assert.equal(profJson.profile.facePhotoDataUrl, TINY_PNG);
    assert.equal(profJson.profile.bodyPhotoDataUrl, TINY_PNG);

    // 3. Save Canonical Studio Twin photo
    const twinRes = await fetch(`${base}/api/twin/canonical`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customCanonicalDataUrl: TINY_PNG })
    });
    assert.equal(twinRes.status, 200);
    const twinJson = await twinRes.json();
    assert.equal(twinJson.digitalTwin.canonicalTwinDataUrl, TINY_PNG);

    // 4. Add Owned Anchor + Custom Cropped Garment
    await fetch(`${base}/api/anchors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        label: 'My Favorite Boxy Tee',
        slot: 'top',
        photoDataUrl: TINY_PNG,
        measurements: { lengthCm: 66, chestCm: 116 }
      })
    });

    const cgRes = await fetch(`${base}/api/garments/custom`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slot: 'top',
        name: 'Grailed Cropped Tee',
        brand: 'OUR LEGACY',
        color: 'Faded Black',
        measurements: { lengthCm: 55, chestCm: 122, shoulderCm: 54 },
        productPhotos: [TINY_PNG],
        modelPhotos: [TINY_PNG]
      })
    });
    const cgData = await cgRes.json();

    // 5. Generate Stage-2 Try-On: verify CANONICAL_TWIN + USER_FACE_CLOSEUP are included and BLUEPRINT_3D clay is NOT injected!
    const genRes = await fetch(`${base}/api/tryon/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        packId: 'pack-neo-utilitarian',
        configuredItems: { top: cgData.garment.id, bottom: 'btm-double-knee', footwear: 'shoe-lug-derby' },
        disabledSlots: ['outerwear'],
        sizes: { top: 'M', bottom: 'L' },
        blueprintPngDataUrl: TINY_PNG
      })
    });
    assert.equal(genRes.status, 200);
    const gen = await genRes.json();
    const roles = gen.render.referenceSummary.map((r) => r.role);
    assert.ok(roles.includes('CANONICAL_TWIN'), 'Should anchor on Canonical Studio Twin');
    assert.ok(roles.includes('USER_FACE_CLOSEUP'), 'Should include Clear Face Close-Up ref');
    assert.ok(roles.includes('GARMENT_PRODUCT'));
    assert.ok(roles.includes('GARMENT_ON_MODEL'));
    assert.ok(roles.includes('OWNED_ANCHOR'));
    assert.equal(roles.includes('BLUEPRINT_3D'), false, 'Low-poly clay blueprint must NOT be sent to RGB models by default');

    const optRes = await fetch(`${base}/api/bootstrap`, { method: 'OPTIONS' });
    assert.equal(optRes.status, 204);
    assert.equal(optRes.headers.get('access-control-allow-origin'), '*');

    const onboardRes = await fetch(`${base}/api/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ onboardingCompleted: true })
    });
    assert.equal((await onboardRes.json()).profile.onboardingCompleted, true);

    const delRenderRes = await fetch(`${base}/api/renders/${gen.render.id}`, { method: 'DELETE' });
    assert.equal(delRenderRes.status, 200);
    assert.equal((await delRenderRes.json()).renders.length, 0);

    const delTwinRes = await fetch(`${base}/api/twin`, { method: 'DELETE' });
    assert.equal(delTwinRes.status, 200);
    assert.equal((await delTwinRes.json()).digitalTwin.canonicalTwinDataUrl, null);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    rmSync(tmpDataDir, { recursive: true, force: true });
  }
});
