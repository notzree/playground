import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compileTwinRefinePrompt,
  buildCanonicalStudioTwin,
  buildSam3DBodyMesh
} from '../src/providers/twinBuilder.mjs';
import { critiqueStudioTwinDraft } from '../src/providers/visionAnalyzer.mjs';

const FACE_IMG = `data:image/png;base64,${Buffer.from('face-ref-bytes-01').toString('base64')}`;
const BODY_IMG = `data:image/png;base64,${Buffer.from('body-ref-bytes-02').toString('base64')}`;
const DRAFT_BYTES = Buffer.from('draft-twin-bytes-03');
const REFINED_BYTES = Buffer.from('refined-twin-bytes-04');
const DRAFT_DATA_URL = `data:image/png;base64,${DRAFT_BYTES.toString('base64')}`;
const REFINED_DATA_URL = `data:image/png;base64,${REFINED_BYTES.toString('base64')}`;

test('compileTwinRefinePrompt maps Image 3 body ref only when hasBodyRef is true', () => {
  const profile = { heightCm: 178, weightKg: 76 };
  const note = 'Match broader shoulders and fuller chest from gym reference';

  const withBody = compileTwinRefinePrompt(profile, note, { hasBodyRef: true });
  assert.match(withBody, /\[IMAGE 1 · CURRENT STUDIO TWIN\]/);
  assert.match(withBody, /\[IMAGE 2 · CLEAR FACE REF\]/);
  assert.match(withBody, /\[IMAGE 3 · REAL BODY PHYSIQUE REF\]/);
  assert.match(withBody, /skin texture/i);
  assert.match(withBody, /glasses frame/i);
  assert.match(withBody, /shoulder breadth, chest fullness, arm muscularity/i);
  assert.match(withBody, /Match broader shoulders and fuller chest from gym reference/);

  const withoutBody = compileTwinRefinePrompt(profile, note, { hasBodyRef: false });
  assert.match(withoutBody, /\[IMAGE 1 · CURRENT STUDIO TWIN\]/);
  assert.match(withoutBody, /\[IMAGE 2 · CLEAR FACE REF\]/);
  assert.doesNotMatch(withoutBody, /\[IMAGE 3 · REAL BODY PHYSIQUE REF\]/);

  const defaultPrompt = compileTwinRefinePrompt(profile, note);
  assert.doesNotMatch(defaultPrompt, /\[IMAGE 3 · REAL BODY PHYSIQUE REF\]/);
});

test('critiqueStudioTwinDraft falls back safely when no API keys exist', async () => {
  const prevFal = process.env.FAL_KEY;
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevOpenAi = process.env.OPENAI_API_KEY;
  delete process.env.FAL_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.OPENAI_API_KEY;

  try {
    const res = await critiqueStudioTwinDraft({
      facePhotoDataUrl: FACE_IMG,
      bodyPhotoDataUrl: BODY_IMG,
      draftTwinDataUrl: DRAFT_DATA_URL,
      profile: { heightCm: 178, weightKg: 76 },
      savedSecrets: {}
    });
    assert.equal(res.source, 'fallback');
    assert.equal(res.needsRefine, false);
    assert.equal(res.refineInstruction, '');
    assert.deepEqual(res.defects, []);
  } finally {
    if (prevFal !== undefined) process.env.FAL_KEY = prevFal;
    if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini;
    if (prevOpenAi !== undefined) process.env.OPENAI_API_KEY = prevOpenAi;
  }
});

test('buildCanonicalStudioTwin autoRefine runs 1 body-grounded refine pass when critic flags physiqueScore 3.5, and 0 passes when scores pass', async () => {
  const origFetch = globalThis.fetch;

  const runScenario = async ({ critiquePayload, failRefineEdit = false }) => {
    const editCalls = [];
    const visionCalls = [];
    let uploadCounter = 0;

    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      if (u.includes('storage/upload/initiate')) {
        const body = JSON.parse(init.body);
        uploadCounter += 1;
        const fileUrl = `https://cdn.example.test/${uploadCounter}-${body.file_name}`;
        return new Response(
          JSON.stringify({ upload_url: `https://upload.example.test/put/${uploadCounter}`, file_url: fileUrl }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.startsWith('https://upload.example.test/put/')) {
        return new Response('', { status: 200 });
      }
      if (u.includes('openrouter/router/vision')) {
        const body = JSON.parse(init.body);
        visionCalls.push(body);
        if (visionCalls.length === 1) {
          return new Response(
            JSON.stringify({
              output: JSON.stringify({
                identitySummary: 'East Asian man with thin dark rectangular glasses',
                eyewearAndHair: 'thin dark rectangular glasses, short side-parted black hair',
                physiqueSummary: 'Muscular broad-shouldered athletic build',
                upperBodyDetail: 'broad deltoids, full chest, defined upper arms, tapered waist',
                proportionNotes: 'Balanced torso-to-leg ratio',
                shortBadge: 'Muscular athletic build',
                inferredBuild: 'athletic',
                legsVisible: true,
                photoTip: '',
                measurements: { chestCm: 104, shoulderCm: 48, waistCm: 80, hipCm: 97, inseamCm: 80 }
              })
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({ output: JSON.stringify(critiquePayload) }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.includes('fal.run/fal-ai/nano-banana-pro/edit')) {
        const body = JSON.parse(init.body);
        editCalls.push(body);
        if (editCalls.length === 1) {
          return new Response(
            JSON.stringify({ images: [{ url: 'https://cdn.example.test/out-draft.png' }] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (failRefineEdit) {
          return new Response(JSON.stringify({ detail: 'Temporary refine timeout' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        return new Response(
          JSON.stringify({ images: [{ url: 'https://cdn.example.test/out-refined.png' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u === 'https://cdn.example.test/out-draft.png') {
        return new Response(DRAFT_BYTES, { status: 200, headers: { 'Content-Type': 'image/png' } });
      }
      if (u === 'https://cdn.example.test/out-refined.png') {
        return new Response(REFINED_BYTES, { status: 200, headers: { 'Content-Type': 'image/png' } });
      }
      throw new Error(`Unexpected fetch URL: ${u}`);
    };

    const result = await buildCanonicalStudioTwin({
      profile: {
        heightCm: 178,
        weightKg: 76,
        facePhotoDataUrl: FACE_IMG,
        bodyPhotoDataUrl: BODY_IMG
      },
      model: 'fal-ai/nano-banana-pro/edit',
      savedSecrets: { falApiKey: 'test-fal-key' },
      autoRefine: true
    });

    return { result, editCalls, visionCalls };
  };

  try {
    // 1. Critic flags catastrophic physiqueScore 2.5 -> executes 1 refine pass with 3 refs (draft + face + body)
    const refineNote = 'Widen shoulders and add chest and upper-arm fullness to match Image 2 without altering glasses.';
    const flagged = await runScenario({
      critiquePayload: {
        faceScore: 4.5,
        physiqueScore: 2.5,
        proportionScore: 4.4,
        cleanlinessScore: 4.8,
        defects: ['Shoulders and chest rendered leaner than Image 2'],
        refineInstruction: refineNote
      }
    });

    assert.equal(flagged.editCalls.length, 2, 'Expected 1 draft edit + 1 refine edit');
    assert.equal(flagged.visionCalls.length, 2, 'Expected 1 body analysis + 1 draft critique');
    assert.equal(flagged.visionCalls[1].image_urls.length, 3, 'Critique must inspect [face, body, draft]');

    const refineCall = flagged.editCalls[1];
    assert.equal(refineCall.image_urls.length, 3, 'Refine pass must send 3 refs: draft + face + body');
    assert.equal(new Set(refineCall.image_urls).size, 3, 'Refine pass refs must be 3 distinct images');
    assert.match(refineCall.prompt, /\[IMAGE 3 · REAL BODY PHYSIQUE REF\]/);
    assert.ok(refineCall.prompt.includes(refineNote));

    assert.equal(flagged.result.refinementPasses, 1);
    assert.equal(flagged.result.canonicalTwinDataUrl, REFINED_DATA_URL);
    assert.equal(flagged.result.critiqueReport.source, 'vlm');
    assert.equal(flagged.result.critiqueReport.physiqueScore, 2.5);
    assert.equal(flagged.result.critiqueReport.needsRefine, true);

    // 2. Critic returns passing scores -> 0 refine passes, returns draft
    const passing = await runScenario({
      critiquePayload: {
        faceScore: 4.7,
        physiqueScore: 4.6,
        proportionScore: 4.5,
        cleanlinessScore: 4.9,
        defects: [],
        refineInstruction: ''
      }
    });
    assert.equal(passing.editCalls.length, 1);
    assert.equal(passing.result.refinementPasses, 0);
    assert.equal(passing.result.canonicalTwinDataUrl, DRAFT_DATA_URL);
    assert.equal(passing.result.critiqueReport.needsRefine, false);

    // 3. Refine pass fails -> non-fatal fallback returns valid draft Twin
    const fallbackOnError = await runScenario({
      critiquePayload: {
        faceScore: 4.4,
        physiqueScore: 2.4,
        proportionScore: 4.3,
        cleanlinessScore: 4.7,
        defects: ['Chest too narrow'],
        refineInstruction: refineNote
      },
      failRefineEdit: true
    });
    assert.equal(fallbackOnError.editCalls.length, 2);
    assert.equal(fallbackOnError.result.refinementPasses, 0);
    assert.equal(fallbackOnError.result.canonicalTwinDataUrl, DRAFT_DATA_URL);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('buildSam3DBodyMesh attaches meshAnalysis when glbUrl is returned and stays non-fatal on GLB error', async () => {
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes('storage/upload/initiate')) {
        return new Response(
          JSON.stringify({ upload_url: 'https://upload.example.test/sam', file_url: 'https://cdn.example.test/sam-in.png' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u === 'https://upload.example.test/sam') {
        return new Response('', { status: 200 });
      }
      if (u.includes('fal.run/fal-ai/sam-3/3d-body')) {
        return new Response(
          JSON.stringify({
            model_glb: { url: 'https://cdn.example.test/body.glb' },
            metadata: { num_keypoints: 70 }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u === 'https://cdn.example.test/body.glb') {
        return new Response('not-a-valid-glb', { status: 200 });
      }
      throw new Error(`Unexpected fetch URL: ${u}`);
    };

    const res = await buildSam3DBodyMesh({
      sourceImageDataUrl: DRAFT_DATA_URL,
      profile: { heightCm: 178, weightKg: 76 },
      savedSecrets: { falApiKey: 'test-fal-key' }
    });
    assert.equal(res.glbUrl, 'https://cdn.example.test/body.glb');
    assert.equal(res.keypointsCount, 70);
    assert.equal(res.meshAnalysis.ok, false);
    assert.match(res.meshAnalysis.error, /Invalid GLB/i);
  } finally {
    globalThis.fetch = origFetch;
  }
});
