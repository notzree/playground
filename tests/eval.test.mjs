import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspectImageDataUrl } from '../src/eval/imageMetrics.mjs';
import { parseGlbBodyMesh, analyzeBodyMeshBuffer } from '../src/eval/meshMetrics.mjs';
import {
  classifyFitRegime,
  selectStratifiedFitVtoRows,
  selectUnpairedVitonHdPairs,
  buildDatasetEvalInputs,
  fetchPublicEvalFixtures,
  loadEvalFixtures
} from '../src/eval/publicDatasets.mjs';
import { resolveSavedMeshAnalysis } from '../src/eval/benchmarkSuite.mjs';
import { buildReferenceManifest } from '../src/providers/index.mjs';
import { compileTryOnPrompt } from '../src/sizingEngine.mjs';

// 1x1 PNG
const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2S8AAAAASUVORK5CYII=';

// Minimal valid synthetic GLB with a cylinder-like torso mesh (12000 verts) and 50 keypoints
function buildSyntheticBodyGlb(heightM = 1.78) {
  const verts = [];
  // 100 vertical rings x 120 angular steps = 12,000 vertices
  for (let r = 0; r < 100; r++) {
    const t = r / 99;
    const y = t * heightM;
    // Narrower waist around t=0.62, wider shoulders around t=0.82
    const rx = t > 0.78 && t < 0.86 ? 0.23 : t > 0.56 && t < 0.67 ? 0.14 : 0.17;
    const rz = t > 0.56 && t < 0.67 ? 0.105 : 0.125;
    for (let a = 0; a < 120; a++) {
      const ang = (a / 120) * Math.PI * 2;
      verts.push(Math.cos(ang) * rx, y, Math.sin(ang) * rz);
    }
  }
  const f32 = new Float32Array(verts);
  const binBuf = Buffer.from(f32.buffer);
  const binPad = (4 - (binBuf.length % 4)) % 4;
  const paddedBin = Buffer.concat([binBuf, Buffer.alloc(binPad)]);

  const accessors = [
    {
      bufferView: 0,
      componentType: 5126,
      count: verts.length / 3,
      type: 'VEC3',
      min: [-0.23, 0, -0.125],
      max: [0.23, heightM, 0.125]
    }
  ];
  const meshes = [{ name: 'body', primitives: [{ attributes: { POSITION: 0 } }] }];
  const nodes = [{ name: 'person_00', mesh: 0 }];

  // Add keypoint nodes including k05/k06 shoulders, k09/k10 hips, k69 neck
  const kpCoords = {
    5: [0.18, heightM * 0.82, 0],
    6: [-0.18, heightM * 0.82, 0],
    9: [0.10, heightM * 0.52, 0],
    10: [-0.10, heightM * 0.52, 0],
    11: [0.09, heightM * 0.27, 0],
    12: [-0.09, heightM * 0.27, 0],
    13: [0.09, heightM * 0.05, 0],
    14: [-0.09, heightM * 0.05, 0],
    69: [0, heightM * 0.855, 0]
  };
  for (let k = 0; k < 70; k++) {
    const c = kpCoords[k] || [0, heightM * 0.5, 0];
    const accIdx = accessors.length;
    accessors.push({
      bufferView: 0,
      componentType: 5126,
      count: 1,
      type: 'VEC3',
      min: c,
      max: c
    });
    const meshIdx = meshes.length;
    meshes.push({ name: `kp_${k}`, primitives: [{ attributes: { POSITION: accIdx } }] });
    nodes.push({ name: `keypoint_p00_k${String(k).padStart(2, '0')}`, mesh: meshIdx });
  }

  const gltf = {
    asset: { version: '2.0' },
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: binBuf.length }],
    buffers: [{ byteLength: binBuf.length }],
    accessors,
    meshes,
    nodes
  };
  const jsonBuf = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  const paddedJson = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);

  const totalLen = 12 + 8 + paddedJson.length + 8 + paddedBin.length;
  const out = Buffer.alloc(totalLen);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(totalLen, 8);
  out.writeUInt32LE(paddedJson.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  paddedJson.copy(out, 20);
  const binOff = 20 + paddedJson.length;
  out.writeUInt32LE(paddedBin.length, binOff);
  out.writeUInt32LE(0x004e4942, binOff + 4);
  paddedBin.copy(out, binOff + 8);
  return out;
}

test('imageMetrics inspects raster PNG vs SVG data URLs deterministically', () => {
  const pngRep = inspectImageDataUrl(TINY_PNG);
  assert.equal(pngRep.ok, true);
  assert.equal(pngRep.format, 'png');
  assert.equal(pngRep.width, 1);
  assert.equal(pngRep.height, 1);
  assert.equal(pngRep.isRaster, true);

  const svgRep = inspectImageDataUrl('data:image/svg+xml;utf8,<svg width="800" height="1200"></svg>');
  assert.equal(svgRep.ok, true);
  assert.equal(svgRep.isRaster, false);
  assert.equal(svgRep.width, 800);
  assert.equal(svgRep.height, 1200);
});

test('meshMetrics parses synthetic GLB body mesh and extracts anthropometric circumferences & landmarks', () => {
  const glb = buildSyntheticBodyGlb(1.78);
  const parsed = parseGlbBodyMesh(glb);
  assert.equal(parsed.vertexCount, 12000);
  assert.equal(parsed.keypoints.length, 70);

  const analysis = analyzeBodyMeshBuffer(glb, { heightCm: 178, weightKg: 76 });
  assert.equal(analysis.ok, true);
  assert.equal(analysis.isYUp, true);
  assert.ok(analysis.measurementsCm.shoulderCm > 40 && analysis.measurementsCm.shoulderCm < 52);
  assert.ok(analysis.measurementsCm.waistCm > 70 && analysis.measurementsCm.waistCm < 95);
  assert.ok(analysis.measurementsCm.torsoLengthCm > 55 && analysis.measurementsCm.torsoLengthCm < 65);
  assert.ok(analysis.ratios.shoulderToWaistRatio > 1.3);
  assert.ok(analysis.plausibilityScore100 >= 80);
  assert.ok(analysis.landmarksFromTop.beltHipLinePct > 40 && analysis.landmarksFromTop.beltHipLinePct < 55);
});

test('publicDatasets stratifies FIT-VTO regimes, builds unpaired VITON-HD pairs, and fetches idempotently', async () => {
  assert.equal(
    classifyFitRegime({ bodyHeightCm: 174, bodyBustCm: 106, garmentBustCm: 102, garmentLengthCm: 62 }).regime,
    'tight'
  );
  assert.equal(
    classifyFitRegime({ bodyHeightCm: 174, bodyBustCm: 94, garmentBustCm: 112, garmentLengthCm: 45 }).regime,
    'cropped'
  );
  assert.equal(
    classifyFitRegime({ bodyHeightCm: 174, bodyBustCm: 94, garmentBustCm: 104, garmentLengthCm: 62 }).regime,
    'fitted'
  );
  assert.equal(
    classifyFitRegime({ bodyHeightCm: 165, bodyBustCm: 90, garmentBustCm: 122, garmentLengthCm: 58 }).regime,
    'oversized'
  );

  const fitRows = [
    { row_idx: 0, row: { body_height: 174, body_bust: 106, body_waist: 92, body_hips: 104, garment_bust: 102, garment_length: 62, garment_sleeve_length: 20, person: { src: 'https://x/p0.png' }, cloth: { src: 'https://x/c0.png' }, target: { src: 'https://x/t0.png' } } },
    { row_idx: 1, row: { body_height: 174, body_bust: 94, body_waist: 78, body_hips: 98, garment_bust: 112, garment_length: 45, garment_sleeve_length: 14, person: { src: 'https://x/p1.png' }, cloth: { src: 'https://x/c1.png' }, target: { src: 'https://x/t1.png' } } },
    { row_idx: 2, row: { body_height: 174, body_bust: 94, body_waist: 78, body_hips: 98, garment_bust: 104, garment_length: 62, garment_sleeve_length: 22, person: { src: 'https://x/p2.png' }, cloth: { src: 'https://x/c2.png' }, target: { src: 'https://x/t2.png' } } },
    { row_idx: 3, row: { body_height: 162, body_bust: 90, body_waist: 74, body_hips: 96, garment_bust: 124, garment_length: 56, garment_sleeve_length: 24, person: { src: 'https://x/p3.png' }, cloth: { src: 'https://x/c3.png' }, target: { src: 'https://x/t3.png' } } },
    { row_idx: 4, row: { body_height: 170, body_bust: 92, body_waist: 75, body_hips: 96, garment_bust: 100, garment_length: 60, garment_sleeve_length: 20, person: { src: 'https://x/same.png' }, cloth: { src: 'https://x/c4.png' }, target: { src: 'https://x/same.png' } } }
  ];
  const selectedFit = selectStratifiedFitVtoRows(fitRows, 1);
  assert.deepEqual(
    selectedFit.map((s) => s.fit.regime),
    ['tight', 'cropped', 'fitted', 'oversized']
  );

  const vitonRows = [0, 1, 2, 3].map((i) => ({
    row_idx: i,
    row: { image: { src: `https://v/img${i}.png` }, cloth: { src: `https://v/cloth${i}.png` }, caption: `Top ${i}` }
  }));
  const unpaired = selectUnpairedVitonHdPairs(vitonRows, 2);
  assert.equal(unpaired.length, 2);
  for (const pair of unpaired) {
    assert.notEqual(pair.personRowIndex, pair.clothRowIndex);
  }

  const pngBytes = Buffer.from(TINY_PNG.split(',')[1], 'base64');
  let fetchCalls = 0;
  const mockFetch = async (url) => {
    fetchCalls += 1;
    if (url.includes('fitvto-100k')) {
      return { ok: true, json: async () => ({ rows: fitRows }) };
    }
    if (url.includes('viton_hd')) {
      return { ok: true, json: async () => ({ rows: vitonRows }) };
    }
    return { ok: true, arrayBuffer: async () => pngBytes.buffer.slice(pngBytes.byteOffset, pngBytes.byteOffset + pngBytes.byteLength) };
  };

  const tmpDir = mkdtempSync(join(tmpdir(), 'fitdrop-eval-'));
  try {
    const first = await fetchPublicEvalFixtures(tmpDir, { fitvtoPerRegime: 1, vitonCount: 2, fetchImpl: mockFetch });
    assert.equal(first.reused, false);
    assert.equal(first.manifest.counts.total, 6);
    const callsAfterFirst = fetchCalls;

    const second = await fetchPublicEvalFixtures(tmpDir, { fitvtoPerRegime: 1, vitonCount: 2, fetchImpl: mockFetch });
    assert.equal(second.reused, true);
    assert.equal(fetchCalls, callsAfterFirst);

    const loaded = loadEvalFixtures(tmpDir, { track: 'all' });
    assert.equal(loaded.length, 6);
    const tightCase = loaded.find((c) => c.regime === 'tight');
    const { outfitReport, garmentRefs } = buildDatasetEvalInputs(tightCase, tightCase.images);
    const manifest = buildReferenceManifest({
      canonicalTwinDataUrl: tightCase.images.personDataUrl,
      outfitReport,
      garmentRefs,
      singleGarmentPreservePose: true
    });
    assert.deepEqual(
      manifest.map((r) => r.role),
      ['CANONICAL_TWIN', 'GARMENT_PRODUCT']
    );
    const prompt = compileTryOnPrompt({
      outfitReport,
      referenceManifest: manifest,
      hasCanonicalTwin: true,
      singleGarmentPreservePose: true
    });
    assert.match(prompt, /TIGHT FIT LOCK/);
    assert.match(prompt, /PRESERVE POSE, FRAMING & BACKGROUND/);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('resolveSavedMeshAnalysis reads sam3d.meshAnalysis before legacy root meshAnalysis', () => {
  const modern = { sam3d: { meshAnalysis: { ok: true, landmarksFromTop: { beltHipLinePct: 47.2 } } } };
  const legacy = { meshAnalysis: { ok: true, landmarksFromTop: { beltHipLinePct: 48.0 } } };
  assert.equal(resolveSavedMeshAnalysis(modern).landmarksFromTop.beltHipLinePct, 47.2);
  assert.equal(resolveSavedMeshAnalysis(legacy).landmarksFromTop.beltHipLinePct, 48.0);
  assert.equal(resolveSavedMeshAnalysis(null), null);
});
