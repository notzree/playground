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
  assert.ok(res.measurements.waistCm > 60);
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
    assert.equal(falProvider.models[0].id, 'fal-ai/nano-banana-pro/edit');
    assert.ok(falProvider.models.some((m) => m.id === 'bytedance/seedream/v5.5/edit'));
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
  } finally {
    await new Promise((resolve) => server.close(resolve));
    rmSync(tmpDataDir, { recursive: true, force: true });
  }
});
