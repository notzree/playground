import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateGarmentFit, evaluateOutfit, compileTryOnPrompt, normalizeProfile } from '../src/sizingEngine.mjs';
import { getPackById, getDefaultPackConfig, SCENE_PRESETS } from '../src/catalog.mjs';
import { createAppServer } from '../src/appServer.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');

test('sizing engine distinguishes Size S vs Size XL ease and shoulder drop', () => {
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
});

test('compiled try-on prompt embeds exact body measurements and sizing deltas', () => {
  const pack = getPackById('pack-neo-utilitarian');
  const items = getDefaultPackConfig(pack.id);
  const profile = normalizeProfile({ heightCm: 182, weightKg: 80, build: 'broad', fitPreference: 'oversized' });
  const report = evaluateOutfit(pack, items, { outerwear: 'XL', bottom: 'L' }, profile);

  const prompt = compileTryOnPrompt({
    pack,
    outfitReport: report,
    scenePreset: SCENE_PRESETS[0],
    hasUserPhoto: true
  });

  assert.match(prompt, /182cm/);
  assert.match(prompt, /Size XL/);
  assert.match(prompt, /chest ease/i);
  assert.match(prompt, /EXACT person in the reference photo/);
});

test('HTTP API supports bootstrap, profile update, try-on generation, M vs XL compare, and social feed publish', async () => {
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
    assert.ok(boot.feedPosts.length >= 3);
    assert.equal(boot.providerStatus.activeProvider, 'demo');

    // 2. Profile update
    const profRes = await fetch(`${base}/api/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ heightCm: 184, weightKg: 82, build: 'broad', fitPreference: 'oversized', recalculateMeasurements: true })
    });
    assert.equal(profRes.status, 200);
    const profData = await profRes.json();
    assert.equal(profData.profile.heightCm, 184);

    // 3. Try-on generation (Demo Studio)
    const genRes = await fetch(`${base}/api/tryon/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        packId: 'pack-neo-utilitarian',
        sizes: { outerwear: 'L', top: 'L', bottom: 'L' },
        sceneId: 'tokyo-dusk'
      })
    });
    assert.equal(genRes.status, 200);
    const gen = await genRes.json();
    assert.ok(gen.render.imageDataUrl.startsWith('data:image/svg+xml;base64,'));
    assert.equal(gen.render.provider, 'demo');

    // 4. Side-by-side M vs XL compare
    const cmpRes = await fetch(`${base}/api/tryon/compare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        packId: 'pack-neo-utilitarian',
        compareSlot: 'outerwear',
        sizeA: 'S',
        sizeB: 'XL'
      })
    });
    assert.equal(cmpRes.status, 200);
    const cmp = await cmpRes.json();
    assert.notEqual(cmp.left.imageDataUrl, cmp.right.imageDataUrl, 'Parametric S and XL renders must visually differ');

    // 5. Publish render to social feed
    const pubRes = await fetch(`${base}/api/feed/publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ renderId: gen.render.id, caption: 'Testing L on 184cm frame' })
    });
    assert.equal(pubRes.status, 201);
    const pub = await pubRes.json();
    assert.equal(pub.post.caption, 'Testing L on 184cm frame');

    // 6. Save provider key without leaking raw secret back in API
    const setRes = await fetch(`${base}/api/settings/providers`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'gemini', model: 'gemini-2.5-flash-image', geminiApiKey: 'test-secret-123' })
    });
    assert.equal(setRes.status, 200);
    const setJson = await setRes.json();
    const geminiStatus = setJson.providerStatus.providers.find((p) => p.id === 'gemini');
    assert.equal(geminiStatus.hasKey, true);
    assert.equal(JSON.stringify(setJson).includes('test-secret-123'), false, 'API keys must never be echoed back');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    rmSync(tmpDataDir, { recursive: true, force: true });
  }
});
