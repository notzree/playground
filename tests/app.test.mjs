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
import { createAppServer } from '../src/appServer.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');

// Valid tiny 1x1 PNG data URL for testing multi-reference manifest packing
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

  assert.ok(fitXL.deltas.chestEaseCm > fitS.deltas.chestEaseCm + 15, 'XL should have substantially more chest ease than S');
  assert.ok(fitXL.deltas.shoulderDropPerSideCm > fitS.deltas.shoulderDropPerSideCm + 2, 'XL should have a wider shoulder drop');
  assert.ok(fitXL.scaleMeter > fitS.scaleMeter, 'XL scaleMeter should be farther toward oversized');

  const croppedS = evaluateGarmentFit('top-cropped-boxy-tee', 'S', profile);
  assert.equal(croppedS.isCropped, true, '55cm boxy tee on 178cm frame must flag as cropped');
  assert.ok(croppedS.deltas.hemDeltaFromWaistCm < -3, 'Cropped hem should sit cleanly above natural waist/belt');
});

test('compiled try-on prompt embeds 3D blueprint lock, crop enforcement, and owned-clothes calibration deltas', () => {
  const pack = getPackById('pack-neo-utilitarian');
  const items = getDefaultPackConfig(pack.id);
  const profile = normalizeProfile({ heightCm: 180, weightKg: 76, build: 'athletic', fitPreference: 'oversized' });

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

  assert.equal(report.slots.outerwear, undefined, 'Disabled outerwear slot should be excluded');
  assert.ok(report.calibrations.length >= 1, 'Should compute calibration against owned top anchor');
  assert.match(report.calibrations[0].summary, /12cm SHORTER/);

  const prompt = compileTryOnPrompt({
    pack,
    outfitReport: report,
    scenePreset: SCENE_PRESETS[0],
    referenceManifest: [
      { role: 'USER_IDENTITY', description: 'Target user' },
      { role: 'BLUEPRINT_3D', description: '3D mannequin crop blueprint' },
      { role: 'OWNED_ANCHOR', description: 'User in 67cm Uniqlo tee' }
    ],
    hasUserPhoto: true,
    hasBlueprint3D: true
  });

  assert.match(prompt, /CRITICAL CROP ENFORCEMENT/);
  assert.match(prompt, /STRICT 3D PROPORTION & SILHOUETTE LOCK/);
  assert.match(prompt, /IN-CONTEXT FIT CALIBRATION/);
  assert.match(prompt, /My Uniqlo Heavy Tee/);
});

test('HTTP API supports owned anchors, custom garments, garment refs, 3D blueprint manifest, and try-on flows', async () => {
  const tmpDataDir = mkdtempSync(join(tmpdir(), 'fitdrop-test-'));
  const { server } = createAppServer({
    publicDir: join(rootDir, 'public'),
    dataDir: tmpDataDir
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Bootstrap
    const bootRes = await fetch(`${base}/api/bootstrap`);
    assert.equal(bootRes.status, 200);
    const boot = await bootRes.json();
    assert.equal(boot.packs.length, 3);
    assert.ok(boot.garments['top-cropped-boxy-tee']);

    // 2. Profile + photo update
    const profRes = await fetch(`${base}/api/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        heightCm: 180,
        weightKg: 76,
        build: 'athletic',
        fitPreference: 'oversized',
        photoDataUrl: TINY_PNG,
        recalculateMeasurements: true
      })
    });
    assert.equal(profRes.status, 200);

    // 3. Add Owned-Clothes Fit Anchor
    const ancRes = await fetch(`${base}/api/anchors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        label: 'My Favorite Boxy Tee',
        slot: 'top',
        photoDataUrl: TINY_PNG,
        measurements: { lengthCm: 66, chestCm: 116, shoulderCm: 50 },
        fitNote: 'Hits right at my belt'
      })
    });
    assert.equal(ancRes.status, 201);
    const ancData = await ancRes.json();
    assert.equal(ancData.ownedAnchors.length, 1);

    // 4. Add Custom Cropped Garment with flat-lay + on-model photos + optional model stats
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
        modelPhotos: [TINY_PNG],
        modelStats: { heightCm: 185, weightKg: 74, wearingSize: 'L' }
      })
    });
    assert.equal(cgRes.status, 201);
    const cgData = await cgRes.json();
    assert.ok(cgData.garment.id.startsWith('custom-'));

    // 5. Generate Try-On passing 3D Blueprint PNG + custom garment + owned anchor
    const genRes = await fetch(`${base}/api/tryon/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        packId: 'pack-neo-utilitarian',
        configuredItems: {
          top: cgData.garment.id,
          bottom: 'btm-double-knee',
          footwear: 'shoe-lug-derby'
        },
        disabledSlots: ['outerwear'],
        sizes: { top: 'M', bottom: 'L' },
        blueprintPngDataUrl: TINY_PNG,
        depthMapPngDataUrl: TINY_PNG,
        includeBlueprint3D: true,
        includeOwnedAnchors: true
      })
    });
    assert.equal(genRes.status, 200);
    const gen = await genRes.json();
    const roles = gen.render.referenceSummary.map((r) => r.role);
    assert.ok(roles.includes('USER_IDENTITY'), 'Manifest should include USER_IDENTITY');
    assert.ok(roles.includes('BLUEPRINT_3D'), 'Manifest should include BLUEPRINT_3D');
    assert.ok(roles.includes('GARMENT_PRODUCT'), 'Manifest should include GARMENT_PRODUCT');
    assert.ok(roles.includes('GARMENT_ON_MODEL'), 'Manifest should include GARMENT_ON_MODEL');
    assert.ok(roles.includes('OWNED_ANCHOR'), 'Manifest should include OWNED_ANCHOR');
    assert.match(gen.render.prompt, /CRITICAL CROP ENFORCEMENT/);
    assert.match(gen.render.prompt, /11cm SHORTER/);

    // 6. Side-by-side S vs XL compare
    const cmpRes = await fetch(`${base}/api/tryon/compare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        packId: 'pack-neo-utilitarian',
        compareSlot: 'top',
        sizeA: 'S',
        sizeB: 'XL'
      })
    });
    assert.equal(cmpRes.status, 200);
    const cmp = await cmpRes.json();
    assert.notEqual(cmp.left.imageDataUrl, cmp.right.imageDataUrl);

    // 7. Save provider key without leaking secret back
    const setRes = await fetch(`${base}/api/settings/providers`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'gemini', model: 'gemini-3-pro-image-preview', geminiApiKey: 'test-secret-123' })
    });
    assert.equal(setRes.status, 200);
    const setJson = await setRes.json();
    assert.equal(JSON.stringify(setJson).includes('test-secret-123'), false, 'API keys must never be echoed back');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    rmSync(tmpDataDir, { recursive: true, force: true });
  }
});
