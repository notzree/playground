import test from 'node:test';
import assert from 'node:assert/strict';
import { critiqueTryOnRender, compileTryOnRepairPrompt } from '../src/providers/tryOnCritic.mjs';
import { runTryOnGeneration } from '../src/providers/index.mjs';
import { evaluateOutfit, normalizeProfile } from '../src/sizingEngine.mjs';
import { getPackById, getDefaultPackConfig, SCENE_PRESETS } from '../src/catalog.mjs';

const FACE_IMG = `data:image/png;base64,${Buffer.from('tryon-face-ref-01').toString('base64')}`;
const TWIN_IMG = `data:image/png;base64,${Buffer.from('tryon-studio-twin-02').toString('base64')}`;
const DRAFT_BYTES = Buffer.from('tryon-draft-render-03');
const REPAIRED_BYTES = Buffer.from('tryon-repaired-render-04');
const DRAFT_DATA_URL = `data:image/png;base64,${DRAFT_BYTES.toString('base64')}`;
const REPAIRED_DATA_URL = `data:image/png;base64,${REPAIRED_BYTES.toString('base64')}`;

function buildCroppedStreetFixture() {
  const pack = getPackById('pack-neo-utilitarian');
  const items = getDefaultPackConfig(pack.id);
  const profile = normalizeProfile({ heightCm: 178, weightKg: 74, build: 'athletic', fitPreference: 'regular' });
  const outfitReport = evaluateOutfit(pack, items, { top: 'S', bottom: 'L' }, profile, {
    disabledSlots: ['outerwear']
  });
  return { pack, outfitReport, scenePreset: SCENE_PRESETS[0] };
}

test('critiqueTryOnRender falls back safely when no API keys exist', async () => {
  const prevFal = process.env.FAL_KEY;
  delete process.env.FAL_KEY;

  try {
    const { outfitReport } = buildCroppedStreetFixture();
    const res = await critiqueTryOnRender({
      facePhotoDataUrl: FACE_IMG,
      twinOrBodyDataUrl: TWIN_IMG,
      draftTryOnDataUrl: DRAFT_DATA_URL,
      outfitReport,
      savedSecrets: {}
    });
    assert.equal(res.source, 'fallback');
    assert.equal(res.needsRepair, false);
    assert.equal(res.repairInstruction, '');
    assert.deepEqual(res.defects, []);
  } finally {
    if (prevFal !== undefined) process.env.FAL_KEY = prevFal;
  }
});

test('compileTryOnRepairPrompt maps Image 1 draft, Image 2 face, and Image 3 twin only when hasTwinRef is true', () => {
  const { outfitReport } = buildCroppedStreetFixture();
  const instruction = 'Lower the cropped tee hem slightly so it meets the trouser waistband top edge with zero bare midriff skin gap.';

  const withTwin = compileTryOnRepairPrompt({
    repairInstruction: instruction,
    outfitReport,
    hasTwinRef: true
  });
  assert.match(withTwin, /\[IMAGE 1 · DRAFT TRY-ON TO REPAIR\]/);
  assert.match(withTwin, /\[IMAGE 2 · EXACT USER FACE REF\]/);
  assert.match(withTwin, /\[IMAGE 3 · CANONICAL STUDIO TWIN\]/);
  assert.ok(withTwin.includes(instruction));
  assert.match(withTwin, /authentic natural skin texture|authentic skin texture/i);
  assert.match(withTwin, /lighting, background/i);
  assert.match(withTwin, /DO NOT re-style or replace garments that already match/i);

  const withoutTwin = compileTryOnRepairPrompt({
    repairInstruction: instruction,
    outfitReport,
    hasTwinRef: false
  });
  assert.match(withoutTwin, /\[IMAGE 1 · DRAFT TRY-ON TO REPAIR\]/);
  assert.match(withoutTwin, /\[IMAGE 2 · EXACT USER FACE REF\]/);
  assert.doesNotMatch(withoutTwin, /\[IMAGE 3 · CANONICAL STUDIO TWIN\]/);
  assert.ok(withoutTwin.includes(instruction));
});

test('runTryOnGeneration runs exactly 1 surgical repair pass when critic flags sizingScore 2.8 and 0 passes when critic passes at 4.5', async () => {
  const origFetch = globalThis.fetch;
  const { pack, outfitReport, scenePreset } = buildCroppedStreetFixture();

  const runScenario = async ({
    critiquePayload,
    failRepairEdit = false,
    failPrimaryVision = false,
    autoRepair = true,
    model = 'bytedance/seedream/v5.5/edit'
  }) => {
    const editCalls = [];
    const visionCalls = [];
    let uploadCounter = 0;

    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      if (u.includes('storage/upload/initiate')) {
        const body = JSON.parse(init.body);
        uploadCounter += 1;
        return new Response(
          JSON.stringify({
            upload_url: `https://upload.example.test/put/${uploadCounter}`,
            file_url: `https://cdn.example.test/${uploadCounter}-${body.file_name}`
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.startsWith('https://upload.example.test/put/')) {
        return new Response('', { status: 200 });
      }
      if (u.includes('openrouter/router/vision')) {
        const body = JSON.parse(init.body);
        visionCalls.push(body);
        if (failPrimaryVision && body.model === 'google/gemini-3-flash-preview') {
          return new Response(
            JSON.stringify({ detail: [{ msg: 'primary vision overloaded' }] }),
            { status: 422, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({ output: JSON.stringify(critiquePayload) }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.includes(`fal.run/${model}`)) {
        const body = JSON.parse(init.body);
        editCalls.push(body);
        if (editCalls.length === 1) {
          return new Response(
            JSON.stringify({ images: [{ url: 'https://cdn.example.test/tryon-draft.png' }] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (failRepairEdit) {
          return new Response(
            JSON.stringify({ detail: 'Repair endpoint timeout' }),
            { status: 503, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({ images: [{ url: 'https://cdn.example.test/tryon-repaired.png' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u === 'https://cdn.example.test/tryon-draft.png') {
        return new Response(DRAFT_BYTES, { status: 200, headers: { 'Content-Type': 'image/png' } });
      }
      if (u === 'https://cdn.example.test/tryon-repaired.png') {
        return new Response(REPAIRED_BYTES, { status: 200, headers: { 'Content-Type': 'image/png' } });
      }
      throw new Error(`Unexpected fetch URL: ${u}`);
    };

    const result = await runTryOnGeneration({
      pack,
      outfitReport,
      scenePreset,
      canonicalTwinDataUrl: TWIN_IMG,
      facePhotoDataUrl: FACE_IMG,
      provider: 'fal',
      model,
      savedSecrets: { falApiKey: 'test-fal-key' },
      autoRepair
    });

    return { result, editCalls, visionCalls };
  };

  try {
    // 1. Critic flags sizingScore 2.8 -> runs exactly 1 repair pass and returns repaired render
    const repairNote = 'Shorten the white tee to a boxy menswear crop sitting right at the trouser waistband top edge with zero bare midriff gap.';
    const repairedRun = await runScenario({
      critiquePayload: {
        identityScore: 4.6,
        compositionScore: 4.7,
        sizingScore: 2.8,
        realismScore: 4.5,
        defects: ['Tee rendered too long over the hips instead of cropped at waistband'],
        repairInstruction: repairNote
      },
      failPrimaryVision: true
    });

    assert.equal(repairedRun.visionCalls.length, 2, 'Should fall back from gemini-3-flash-preview to claude-haiku-4.5');
    assert.deepEqual(
      repairedRun.visionCalls.map((v) => v.model),
      ['google/gemini-3-flash-preview', 'anthropic/claude-haiku-4.5']
    );
    assert.equal(repairedRun.visionCalls[1].image_urls.length, 3, 'Critic must inspect [face, twin, draft]');
    assert.equal(repairedRun.editCalls.length, 2, 'Expected 1 draft generation + 1 surgical repair pass');

    const repairCall = repairedRun.editCalls[1];
    assert.equal(repairCall.image_urls.length, 3, 'Repair pass must pass [draftTryOn, facePhoto, twin]');
    assert.equal(new Set(repairCall.image_urls).size, 3, 'Repair pass refs must be 3 distinct images');
    assert.match(repairCall.prompt, /\[IMAGE 1 · DRAFT TRY-ON TO REPAIR\]/);
    assert.match(repairCall.prompt, /\[IMAGE 2 · EXACT USER FACE REF\]/);
    assert.match(repairCall.prompt, /\[IMAGE 3 · CANONICAL STUDIO TWIN\]/);
    assert.ok(repairCall.prompt.includes(repairNote));

    assert.equal(repairedRun.result.repairPasses, 1);
    assert.equal(repairedRun.result.imageDataUrl, REPAIRED_DATA_URL);
    assert.equal(repairedRun.result.critiqueReport.source, 'vlm');
    assert.equal(repairedRun.result.critiqueReport.sizingScore, 2.8);
    assert.equal(repairedRun.result.critiqueReport.needsRepair, true);

    // 2. Critic passes at sizingScore 4.5 -> 0 repair passes, keeps draft render
    const passingRun = await runScenario({
      critiquePayload: {
        identityScore: 4.7,
        compositionScore: 4.8,
        sizingScore: 4.5,
        realismScore: 4.6,
        defects: [],
        repairInstruction: ''
      }
    });

    assert.equal(passingRun.visionCalls.length, 1);
    assert.equal(passingRun.editCalls.length, 1, 'Passing render must NOT trigger a repair pass');
    assert.equal(passingRun.result.repairPasses, 0);
    assert.equal(passingRun.result.imageDataUrl, DRAFT_DATA_URL);
    assert.equal(passingRun.result.critiqueReport.sizingScore, 4.5);
    assert.equal(passingRun.result.critiqueReport.needsRepair, false);

    // 3. Repair edit fails -> non-fatal fallback keeps valid draft render with repairPasses: 0
    const failedRepairRun = await runScenario({
      critiquePayload: {
        identityScore: 4.6,
        compositionScore: 4.7,
        sizingScore: 2.8,
        realismScore: 4.5,
        defects: ['Tee hem too long'],
        repairInstruction: repairNote
      },
      failRepairEdit: true
    });

    assert.equal(failedRepairRun.editCalls.length, 2);
    assert.equal(failedRepairRun.result.repairPasses, 0);
    assert.equal(failedRepairRun.result.imageDataUrl, DRAFT_DATA_URL);
    assert.equal(failedRepairRun.result.critiqueReport.needsRepair, true);

    // 4. autoRepair: false skips critic & repair entirely
    const disabledRun = await runScenario({
      critiquePayload: {
        identityScore: 4.5,
        compositionScore: 4.5,
        sizingScore: 2.5,
        realismScore: 4.5,
        defects: ['Would have repaired'],
        repairInstruction: repairNote
      },
      autoRepair: false
    });

    assert.equal(disabledRun.visionCalls.length, 0);
    assert.equal(disabledRun.editCalls.length, 1);
    assert.equal(disabledRun.result.repairPasses, 0);
    assert.equal(disabledRun.result.critiqueReport, null);
    assert.equal(disabledRun.result.imageDataUrl, DRAFT_DATA_URL);

    // 5. Binary crop gate: croppedWaistbandExposed=false forces repair even when numeric sizingScore is 3.5
    const cropGateRun = await runScenario({
      critiquePayload: {
        identityScore: 4.5,
        compositionScore: 4.2,
        sizingScore: 3.5,
        realismScore: 4.3,
        croppedWaistbandExposed: false,
        defects: ['Cropped tee covers waistband'],
        repairInstruction: ''
      }
    });
    assert.equal(cropGateRun.editCalls.length, 2, 'Binary crop gate must trigger 1 repair pass');
    assert.equal(cropGateRun.result.repairPasses, 1);
    assert.equal(cropGateRun.result.critiqueReport.cropGateFailed, true);
    assert.equal(cropGateRun.result.critiqueReport.needsRepair, true);
    assert.equal(cropGateRun.result.imageDataUrl, REPAIRED_DATA_URL);
  } finally {
    globalThis.fetch = origFetch;
  }
});
