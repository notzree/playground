// Frozen Dual-Target Benchmark Suite & Hill-Climbing Telemetry Runner
// Target 1: Digital Twin + 3D Body Mesh Fidelity
// Target 2: 2D Outfit Projection, Cropped Hem / Sizing Geometry & Multi-Piece Composition

import { readFileSync, writeFileSync, mkdirSync, existsSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { getPackById, getDefaultPackConfig, SCENE_PRESETS } from '../catalog.mjs';
import { evaluateOutfit, normalizeProfile } from '../sizingEngine.mjs';
import { buildCanonicalStudioTwin, buildSam3DBodyMesh } from '../providers/twinBuilder.mjs';
import { runTryOnGeneration, resolveApiKeys } from '../providers/index.mjs';
import { inspectImageDataUrl } from './imageMetrics.mjs';
import { analyzeBodyMeshUrl } from './meshMetrics.mjs';
import { loadEvalFixtures, buildDatasetEvalInputs } from './publicDatasets.mjs';
import {
  judgeTwin,
  judgeTryOn,
  judgeGroundTruthTryOn,
  judgePairwiseBlinded,
  estimateGenerationCostUsd,
  DEFAULT_FAST_JUDGE,
  DEFAULT_SECOND_VENDOR_JUDGE
} from './vlmJudge.mjs';

export const TRYON_BENCHMARK_CASES = [
  {
    id: 'cropped-street',
    label: 'Cropped Boxy Tee + Wide Denim (High-Crop Stress Test)',
    packId: 'pack-neo-utilitarian',
    configuredItems: {
      top: 'top-cropped-boxy-tee',
      bottom: 'btm-double-knee',
      footwear: 'shoe-lug-derby',
      accessory: 'acc-silver-crossbody'
    },
    disabledSlots: ['outerwear'],
    sizes: { top: 'S', bottom: 'L', footwear: '10', accessory: 'OS' },
    sceneId: 'studio-editorial',
    poseStyle: 'fitcheck',
    focusNote:
      'Size S Cropped 360gsm Boxy Tee is 55cm long (~5.5cm ABOVE belt/waistline on 178cm frame). Top hem MUST sit cleanly at/above the trouser waistband exposing the belt/waistband, paired with wide black double-knee denim and Vibram lug derbies, with ZERO outerwear.'
  },
  {
    id: 'layered-luxury',
    label: 'Quiet Luxury 5-Piece Layered Winter Fit',
    packId: 'pack-quiet-winter',
    configuredItems: getDefaultPackConfig('pack-quiet-winter'),
    disabledSlots: [],
    sizes: { outerwear: 'L', top: 'L', bottom: 'L', footwear: '10', accessory: 'OS' },
    sceneId: 'studio-editorial',
    poseStyle: 'editorial',
    focusNote:
      'Full 5-piece composition: espresso wool raglan overcoat hitting around knee, oatmeal cream cashmere knit underneath, double-pleat heather charcoal wool trousers, dark cordovan penny loafers, and warm camel mohair scarf draped at collar.'
  },
  {
    id: 'tech-oversized',
    label: 'Tokyo 3L Technical Shell (Oversized XL Contrast)',
    packId: 'pack-tokyo-shell',
    configuredItems: getDefaultPackConfig('pack-tokyo-shell'),
    disabledSlots: [],
    sizes: { outerwear: 'XL', top: 'M', bottom: 'L', footwear: '10', accessory: 'OS' },
    sceneId: 'tokyo-dusk',
    poseStyle: 'editorial',
    focusNote:
      'Size XL Glacier Slate 3L storm shell parka must look noticeably roomy/oversized (+35cm+ chest ease, dropped shoulders) layered over carbon black half-zip merino, graphite articulated tech pants, silver/stone runners, and acid moss ribbed beanie.'
  }
];

export function loadSavedKeys(dataDir) {
  const secretsPath = join(dataDir, 'secrets.json');
  const savedSecrets = existsSync(secretsPath) ? JSON.parse(readFileSync(secretsPath, 'utf8')) : {};
  const keys = resolveApiKeys(savedSecrets);
  return { savedSecrets, keys };
}

export function loadWorkspaceFixture(dataDir) {
  const storePath = join(dataDir, 'store.json');
  if (!existsSync(storePath)) {
    throw new Error(`Missing workspace fixture store at ${storePath}`);
  }
  const store = JSON.parse(readFileSync(storePath, 'utf8'));
  const { savedSecrets, keys } = loadSavedKeys(dataDir);
  return { store, savedSecrets, keys };
}

/**
 * Sensitivity Proof / Calibration on existing stored renders + existing twin + SAM 3D .glb.
 * Costs ~$0.005 (zero image generation calls!) and verifies that our eval harness
 * cleanly separates bad renders (FLUX Kontext white-guy shirtless) from good renders (Nano Banana Pro).
 */
export async function runCalibration(dataDir, { crossVendor = false } = {}) {
  const { store, keys } = loadWorkspaceFixture(dataDir);
  if (!keys.fal) throw new Error('FAL_KEY is required for calibration.');

  const profile = normalizeProfile(store.profile);
  const results = {
    calibratedAt: new Date().toISOString(),
    crossVendor,
    twinCalibration: null,
    renderCalibrations: [],
    totalJudgeCostUsd: 0,
    errors: 0
  };

  // 1. Calibrate existing Studio Twin + SAM 3D .glb mesh
  if (store.digitalTwin?.canonicalTwinDataUrl) {
    const imgRep = inspectImageDataUrl(store.digitalTwin.canonicalTwinDataUrl);
    const meshRep = store.digitalTwin?.sam3d?.glbUrl
      ? await analyzeBodyMeshUrl(store.digitalTwin.sam3d.glbUrl, profile)
      : null;

    const twinEval = await judgeTwin({
      facePhotoDataUrl: profile.facePhotoDataUrl,
      bodyPhotoDataUrl: profile.bodyPhotoDataUrl,
      candidateTwinDataUrl: store.digitalTwin.canonicalTwinDataUrl,
      profile,
      meshReport: meshRep,
      imageReport: imgRep,
      crossVendor,
      apiKey: keys.fal
    });
    results.totalJudgeCostUsd += twinEval.judgeCostUsd;
    results.twinCalibration = {
      model: store.digitalTwin.canonicalTwinModel,
      imageReport: imgRep,
      meshReport: meshRep,
      eval: twinEval
    };
  }

  // 2. Calibrate stored renders (Nano Banana Pro vs FLUX Kontext Max Multi vs Demo SVG)
  const renders = (store.renders || []).slice(0, 5);
  for (const r of renders) {
    try {
      const pack = getPackById(r.packId);
      const items = r.configuredItems || getDefaultPackConfig(pack.id);
      const report = evaluateOutfit(pack, items, r.sizes || {}, profile, {
        disabledSlots: r.disabledSlots || [],
        customGarments: store.customGarments || {},
        ownedAnchors: store.ownedAnchors || []
      });
      const imgRep = inspectImageDataUrl(r.imageDataUrl);
      let evalRes;
      if (!imgRep.isRaster) {
        evalRes = {
          target: 'tryon',
          totalScore: 10,
          subscores: { imageSpec10: imgRep.specScore10 },
          capsApplied: ['nonRaster_svg_skipVlm'],
          defects: ['SVG schematic demo render, not a photorealistic image'],
          judgeCostUsd: 0
        };
      } else {
        evalRes = await judgeTryOn({
          facePhotoDataUrl: profile.facePhotoDataUrl,
          twinOrBodyDataUrl: store.digitalTwin?.canonicalTwinDataUrl || profile.bodyPhotoDataUrl,
          candidateTryOnDataUrl: r.imageDataUrl,
          outfitReport: report,
          imageReport: imgRep,
          crossVendor,
          apiKey: keys.fal
        });
      }
      results.totalJudgeCostUsd += evalRes.judgeCostUsd || 0;
      results.renderCalibrations.push({
        renderId: r.id,
        packId: r.packId,
        provider: r.provider,
        model: r.model,
        imageReport: imgRep,
        eval: evalRes
      });
    } catch (err) {
      results.errors += 1;
      results.renderCalibrations.push({
        renderId: r.id,
        model: r.model,
        error: err.message
      });
    }
  }

  // Sensitivity check: Nano Banana Pro mean must beat FLUX Kontext mean by >= 25 points!
  const nbScores = results.renderCalibrations
    .filter((x) => x.model?.includes('nano-banana') && x.eval)
    .map((x) => x.eval.totalScore);
  const fkScores = results.renderCalibrations
    .filter((x) => x.model?.includes('kontext') && x.eval)
    .map((x) => x.eval.totalScore);

  const nbMean = mean(nbScores);
  const fkMean = mean(fkScores);
  results.sensitivityCheck = {
    nanoBananaMean: round1(nbMean),
    fluxKontextMean: round1(fkMean),
    separationDelta: round1(nbMean - fkMean),
    passed: nbScores.length > 0 && fkScores.length > 0 && nbMean - fkMean >= 25
  };

  saveRunArtifact(dataDir, `calibrate-${timestampSlug()}`, results);
  return results;
}

/**
 * Target 1 Benchmark: Build & Evaluate Digital Twin (+ optional SAM 3D Body Mesh) across N samples.
 */
export async function runTwinBenchmark(
  dataDir,
  {
    model = 'fal-ai/nano-banana-pro/edit',
    samples = 1,
    skipSam3d = false,
    crossVendor = false,
    tag = 'run'
  } = {}
) {
  const { store, savedSecrets, keys } = loadWorkspaceFixture(dataDir);
  if (!keys.fal) throw new Error('FAL_KEY required to run Twin benchmark.');

  const profile = normalizeProfile(store.profile);
  const runId = `twin-${sanitizeSlug(tag)}-${timestampSlug()}`;
  const runs = [];
  let errors = 0;
  let totalGenCostUsd = 0;
  let totalJudgeCostUsd = 0;

  for (let i = 0; i < samples; i++) {
    const sampleStart = Date.now();
    try {
      const twinRes = await buildCanonicalStudioTwin({
        profile,
        model,
        savedSecrets
      });
      const imgRep = inspectImageDataUrl(twinRes.canonicalTwinDataUrl);
      let genCost = estimateGenerationCostUsd(twinRes.canonicalTwinModel);
      if (twinRes.refinementPasses) {
        genCost += twinRes.refinementPasses * estimateGenerationCostUsd(twinRes.canonicalTwinModel);
      }

      let sam3d = null;
      let meshReport = null;
      if (!skipSam3d) {
        sam3d = await buildSam3DBodyMesh({
          sourceImageDataUrl: twinRes.canonicalTwinDataUrl,
          savedSecrets
        });
        genCost += estimateGenerationCostUsd('fal-ai/sam-3/3d-body');
        meshReport = sam3d.glbUrl ? await analyzeBodyMeshUrl(sam3d.glbUrl, profile) : null;
      }

      const evalRes = await judgeTwin({
        facePhotoDataUrl: profile.facePhotoDataUrl,
        bodyPhotoDataUrl: profile.bodyPhotoDataUrl,
        candidateTwinDataUrl: twinRes.canonicalTwinDataUrl,
        profile,
        meshReport,
        imageReport: imgRep,
        crossVendor,
        apiKey: keys.fal
      });

      totalGenCostUsd += genCost;
      totalJudgeCostUsd += evalRes.judgeCostUsd;

      runs.push({
        sampleIndex: i + 1,
        model: twinRes.canonicalTwinModel,
        visionSource: twinRes.visionAnalysis?.source || 'none',
        visionError: twinRes.visionAnalysis?.error || null,
        refinementPasses: twinRes.refinementPasses || 0,
        durationMs: Date.now() - sampleStart,
        genCostUsd: round4(genCost),
        judgeCostUsd: evalRes.judgeCostUsd,
        imageReport: imgRep,
        meshReport,
        eval: evalRes,
        canonicalTwinDataUrl: twinRes.canonicalTwinDataUrl,
        sam3dGlbUrl: sam3d?.glbUrl || null
      });
    } catch (err) {
      errors += 1;
      runs.push({
        sampleIndex: i + 1,
        error: err.message,
        durationMs: Date.now() - sampleStart
      });
    }
  }

  const scores = runs.filter((r) => r.eval).map((r) => r.eval.totalScore);
  const summary = {
    runId,
    target: 'twin',
    tag,
    model,
    samplesRequested: samples,
    samplesCompleted: scores.length,
    errors,
    medianScore: round1(median(scores)),
    meanScore: round1(mean(scores)),
    spread: scores.length >= 2 ? round1(Math.max(...scores) - Math.min(...scores)) : 0,
    avgDurationMs: Math.round(mean(runs.map((r) => r.durationMs))),
    totalGenCostUsd: round4(totalGenCostUsd),
    totalJudgeCostUsd: round6(totalJudgeCostUsd),
    costPerSampleUsd: round4((totalGenCostUsd + totalJudgeCostUsd) / Math.max(1, runs.length)),
    createdAt: new Date().toISOString(),
    runs
  };

  const artifactPath = saveRunArtifact(dataDir, runId, summary);
  return { summary, artifactPath };
}

export function resolveSavedMeshAnalysis(digitalTwin) {
  return digitalTwin?.sam3d?.meshAnalysis || digitalTwin?.meshAnalysis || null;
}

export async function runTryOnBenchmark(
  dataDir,
  {
    caseIds = null,
    provider = 'fal',
    model = 'bytedance/seedream/v5.5/edit',
    samples = 1,
    crossVendor = false,
    twinDataUrlOverride = null,
    visionProfileOverride = null,
    meshReportOverride = null,
    tag = 'run'
  } = {}
) {
  const { store, savedSecrets, keys } = loadWorkspaceFixture(dataDir);
  if (provider === 'fal' && !keys.fal) throw new Error('FAL_KEY required for fal try-on benchmark.');

  const profile = normalizeProfile(store.profile);
  const twinDataUrl = twinDataUrlOverride || store.digitalTwin?.canonicalTwinDataUrl || null;
  const visionProfile = visionProfileOverride || store.profile?.visionProfile || null;
  const meshReport = meshReportOverride || resolveSavedMeshAnalysis(store.digitalTwin);

  const selectedCases = caseIds?.length
    ? TRYON_BENCHMARK_CASES.filter((c) => caseIds.includes(c.id))
    : TRYON_BENCHMARK_CASES;

  const runId = `tryon-${sanitizeSlug(tag)}-${timestampSlug()}`;
  const caseResults = [];
  let errors = 0;
  let totalGenCostUsd = 0;
  let totalJudgeCostUsd = 0;

  for (const c of selectedCases) {
    const pack = getPackById(c.packId);
    const scenePreset = SCENE_PRESETS.find((s) => s.id === c.sceneId) || SCENE_PRESETS[0];
    const outfitReport = evaluateOutfit(pack, c.configuredItems, c.sizes, profile, {
      disabledSlots: c.disabledSlots,
      customGarments: store.customGarments || {},
      ownedAnchors: store.ownedAnchors || []
    });

    const sampleRuns = [];
    for (let s = 0; s < samples; s++) {
      const t0 = Date.now();
      try {
        const gen = await runTryOnGeneration({
          pack,
          outfitReport,
          scenePreset,
          poseStyle: c.poseStyle,
          visionProfile,
          bodyLandmarks: meshReport?.landmarksFromTop || null,
          canonicalTwinDataUrl: twinDataUrl,
          facePhotoDataUrl: profile.facePhotoDataUrl,
          bodyPhotoDataUrl: profile.bodyPhotoDataUrl,
          includeBlueprint3D: false,
          includeOwnedAnchors: true,
          ownedAnchors: store.ownedAnchors || [],
          garmentRefs: store.garmentRefs || {},
          provider,
          model,
          savedSecrets
        });

        const imgRep = inspectImageDataUrl(gen.imageDataUrl);
        let genCost = estimateGenerationCostUsd(gen.model);
        if (gen.repairPasses) {
          genCost += gen.repairPasses * estimateGenerationCostUsd(gen.model);
        }

        const garmentRefDataUrls = Object.values(outfitReport.slots || {})
          .flatMap((slotRep) => {
            const refs = store.garmentRefs?.[slotRep.garment?.id];
            return [...(refs?.productPhotos || []).slice(0, 1), ...(refs?.modelPhotos || []).slice(0, 1)];
          })
          .filter(Boolean);

        const evalRes = await judgeTryOn({
          facePhotoDataUrl: profile.facePhotoDataUrl,
          twinOrBodyDataUrl: twinDataUrl || profile.bodyPhotoDataUrl,
          garmentRefDataUrls,
          candidateTryOnDataUrl: gen.imageDataUrl,
          outfitReport,
          caseSpec: c,
          imageReport: imgRep,
          crossVendor,
          apiKey: keys.fal
        });

        totalGenCostUsd += genCost;
        totalJudgeCostUsd += evalRes.judgeCostUsd;

        sampleRuns.push({
          sampleIndex: s + 1,
          model: gen.model,
          refsUsed: gen.refsUsed,
          repairPasses: gen.repairPasses || 0,
          durationMs: Date.now() - t0,
          genCostUsd: round4(genCost),
          judgeCostUsd: evalRes.judgeCostUsd,
          imageReport: imgRep,
          eval: evalRes,
          imageDataUrl: gen.imageDataUrl
        });
      } catch (err) {
        errors += 1;
        sampleRuns.push({
          sampleIndex: s + 1,
          error: err.message,
          durationMs: Date.now() - t0
        });
      }
    }

    const cScores = sampleRuns.filter((r) => r.eval).map((r) => r.eval.totalScore);
    const sizeScores = sampleRuns.filter((r) => r.eval).map((r) => r.eval.subscores.sizingAndCutGeometry5);
    caseResults.push({
      caseId: c.id,
      label: c.label,
      medianScore: round1(median(cScores)),
      meanScore: round1(mean(cScores)),
      sizingMedian5: round2(median(sizeScores)),
      spread: cScores.length >= 2 ? round1(Math.max(...cScores) - Math.min(...cScores)) : 0,
      sampleRuns
    });
  }

  const allCaseMedians = caseResults.map((c) => c.medianScore).filter((n) => Number.isFinite(n) && n > 0);
  const allSizingMedians = caseResults.map((c) => c.sizingMedian5).filter((n) => Number.isFinite(n) && n > 0);
  const totalRuns = selectedCases.length * samples;
  const costPerRenderUsd = round4((totalGenCostUsd + totalJudgeCostUsd) / Math.max(1, totalRuns));
  const compositeScore = round1(mean(allCaseMedians));

  const summary = {
    runId,
    target: 'tryon',
    tag,
    provider,
    model,
    casesRun: selectedCases.map((c) => c.id),
    samplesPerCase: samples,
    totalWorkItems: totalRuns,
    errors,
    compositeScore,
    sizingAvg5: round2(mean(allSizingMedians)),
    totalGenCostUsd: round4(totalGenCostUsd),
    totalJudgeCostUsd: round6(totalJudgeCostUsd),
    costPerRenderUsd,
    qualityPerDollar: costPerRenderUsd > 0 ? round1(compositeScore / costPerRenderUsd) : compositeScore,
    createdAt: new Date().toISOString(),
    caseResults
  };

  const artifactPath = saveRunArtifact(dataDir, runId, summary);
  return { summary, artifactPath };
}

export async function runDatasetBenchmark(
  dataDir,
  {
    track = 'all',
    caseIds = null,
    provider = 'fal',
    model = 'bytedance/seedream/v5.5/edit',
    samples = 1,
    crossVendor = false,
    autoRepair = false,
    tag = 'dataset'
  } = {}
) {
  const { savedSecrets, keys } = loadSavedKeys(dataDir);
  if (provider === 'fal' && !keys.fal) throw new Error('FAL_KEY required for fal dataset benchmark.');

  const fixtures = loadEvalFixtures(dataDir, { track, caseIds });
  if (!fixtures.length) {
    throw new Error(`No eval fixtures matched track=${track}${caseIds ? ` cases=${caseIds.join(',')}` : ''}.`);
  }

  const runId = `dataset-${sanitizeSlug(tag)}-${timestampSlug()}`;
  const caseResults = [];
  let errors = 0;
  let totalGenCostUsd = 0;
  let totalJudgeCostUsd = 0;

  for (const fx of fixtures) {
    const { outfitReport, garmentRefs } = buildDatasetEvalInputs(fx, fx.images);
    const sampleRuns = [];

    for (let s = 0; s < samples; s++) {
      const t0 = Date.now();
      try {
        const gen = await runTryOnGeneration({
          pack: { id: `eval-${fx.track}` },
          outfitReport,
          scenePreset: null,
          poseStyle: 'fitcheck',
          canonicalTwinDataUrl: fx.images.personDataUrl,
          facePhotoDataUrl: null,
          bodyPhotoDataUrl: fx.images.personDataUrl,
          includeBlueprint3D: false,
          includeOwnedAnchors: false,
          garmentRefs,
          provider,
          model,
          savedSecrets,
          autoRepair,
          singleGarmentPreservePose: true
        });

        const imgRep = inspectImageDataUrl(gen.imageDataUrl);
        let genCost = estimateGenerationCostUsd(gen.model);
        if (gen.repairPasses) {
          genCost += gen.repairPasses * estimateGenerationCostUsd(gen.model);
        }

        const evalRes = await judgeGroundTruthTryOn({
          personDataUrl: fx.images.personDataUrl,
          clothDataUrl: fx.images.clothDataUrl,
          targetDataUrl: fx.images.targetDataUrl,
          candidateDataUrl: gen.imageDataUrl,
          fixtureCase: fx,
          imageReport: imgRep,
          crossVendor,
          apiKey: keys.fal
        });

        totalGenCostUsd += genCost;
        totalJudgeCostUsd += evalRes.judgeCostUsd;

        sampleRuns.push({
          sampleIndex: s + 1,
          model: gen.model,
          refsUsed: gen.refsUsed,
          repairPasses: gen.repairPasses || 0,
          durationMs: Date.now() - t0,
          genCostUsd: round4(genCost),
          judgeCostUsd: evalRes.judgeCostUsd,
          imageReport: imgRep,
          eval: evalRes,
          imageDataUrl: gen.imageDataUrl
        });
      } catch (err) {
        errors += 1;
        sampleRuns.push({
          sampleIndex: s + 1,
          error: err.message,
          durationMs: Date.now() - t0
        });
      }
    }

    const cScores = sampleRuns.filter((r) => r.eval).map((r) => r.eval.totalScore);
    const transferScores = sampleRuns.filter((r) => r.eval).map((r) => r.eval.subscores.garmentTransferFidelity5);
    const fitScores = sampleRuns.filter((r) => r.eval).map((r) => r.eval.subscores.fitAndSizingAccuracy5);

    caseResults.push({
      caseId: fx.id,
      track: fx.track,
      regime: fx.regime,
      label: fx.label,
      hasGroundTruthTarget: Boolean(fx.images.targetDataUrl),
      medianScore: round1(median(cScores)),
      meanScore: round1(mean(cScores)),
      transferMedian5: round2(median(transferScores)),
      fitMedian5: round2(median(fitScores)),
      spread: cScores.length >= 2 ? round1(Math.max(...cScores) - Math.min(...cScores)) : 0,
      sampleRuns
    });
  }

  const completedCases = caseResults.filter((c) => Number.isFinite(c.medianScore) && c.medianScore > 0);
  const byTrack = {};
  for (const tName of ['fitvto', 'vitonhd']) {
    const sub = completedCases.filter((c) => c.track === tName);
    if (!sub.length) continue;
    byTrack[tName] = {
      cases: sub.length,
      compositeScore: round1(mean(sub.map((c) => c.medianScore))),
      transferAvg5: round2(mean(sub.map((c) => c.transferMedian5))),
      fitAvg5: round2(mean(sub.map((c) => c.fitMedian5)))
    };
  }

  const byRegime = {};
  for (const rName of [...new Set(completedCases.map((c) => c.regime))]) {
    const sub = completedCases.filter((c) => c.regime === rName);
    byRegime[rName] = {
      cases: sub.length,
      compositeScore: round1(mean(sub.map((c) => c.medianScore))),
      fitAvg5: round2(mean(sub.map((c) => c.fitMedian5)))
    };
  }

  const totalRuns = fixtures.length * samples;
  const costPerRenderUsd = round4((totalGenCostUsd + totalJudgeCostUsd) / Math.max(1, totalRuns));
  const compositeScore = round1(mean(completedCases.map((c) => c.medianScore)));

  const summary = {
    runId,
    target: 'dataset',
    tag,
    track,
    provider,
    model,
    casesRun: fixtures.map((f) => f.id),
    samplesPerCase: samples,
    totalWorkItems: totalRuns,
    errors,
    compositeScore,
    transferAvg5: round2(mean(completedCases.map((c) => c.transferMedian5))),
    fitAvg5: round2(mean(completedCases.map((c) => c.fitMedian5))),
    byTrack,
    byRegime,
    totalGenCostUsd: round4(totalGenCostUsd),
    totalJudgeCostUsd: round6(totalJudgeCostUsd),
    costPerRenderUsd,
    qualityPerDollar: costPerRenderUsd > 0 ? round1(compositeScore / costPerRenderUsd) : compositeScore,
    createdAt: new Date().toISOString(),
    caseResults
  };

  const artifactPath = saveRunArtifact(dataDir, runId, summary);
  return { summary, artifactPath };
}

/**
 * Blinded Swapped-Order A/B Comparison between two saved eval run JSON artifacts.
 */
export async function compareSavedRuns(dataDir, pathA, pathB, { crossVendor = true } = {}) {
  const runA = JSON.parse(readFileSync(pathA, 'utf8'));
  const runB = JSON.parse(readFileSync(pathB, 'utf8'));

  if (runA.target !== runB.target) {
    throw new Error(`Cannot compare different targets: ${runA.target} vs ${runB.target}`);
  }

  const { keys } = loadSavedKeys(dataDir);
  const store = runA.target === 'dataset' ? null : loadWorkspaceFixture(dataDir).store;

  const judgeModels = crossVendor
    ? [DEFAULT_FAST_JUDGE, DEFAULT_SECOND_VENDOR_JUDGE]
    : [DEFAULT_FAST_JUDGE];
  const profile = store ? normalizeProfile(store.profile) : null;
  const comparisons = [];
  let totalCostUsd = 0;

  if (runA.target === 'twin') {
    const imgA = runA.runs?.find((r) => r.canonicalTwinDataUrl)?.canonicalTwinDataUrl;
    const imgB = runB.runs?.find((r) => r.canonicalTwinDataUrl)?.canonicalTwinDataUrl;
    if (!imgA || !imgB) throw new Error('Both twin runs must contain canonicalTwinDataUrl.');
    const cmp = await judgePairwiseBlinded({
      targetType: 'twin',
      referenceImages: [profile.facePhotoDataUrl, profile.bodyPhotoDataUrl],
      imageA: imgA,
      imageB: imgB,
      rubricContext: `Subject is ${profile.heightCm}cm, ${profile.weightKg}kg. Judge exact facial identity lock, true body leanness/build match, natural full head-to-toe proportions, and clean studio base outfit.`,
      judgeModels,
      apiKey: keys.fal
    });
    totalCostUsd += cmp.costUsd;
    comparisons.push({ id: 'studio-twin', ...cmp });
  } else if (runA.target === 'dataset') {
    const fixturesById = new Map(loadEvalFixtures(dataDir, { track: 'all' }).map((f) => [f.id, f]));
    for (const cA of runA.caseResults || []) {
      const cB = (runB.caseResults || []).find((x) => x.caseId === cA.caseId);
      if (!cB) continue;
      const imgA = cA.sampleRuns?.find((r) => r.imageDataUrl)?.imageDataUrl;
      const imgB = cB.sampleRuns?.find((r) => r.imageDataUrl)?.imageDataUrl;
      if (!imgA || !imgB) continue;
      const fx = fixturesById.get(cA.caseId);
      const refImgs = fx
        ? [fx.images.personDataUrl, fx.images.clothDataUrl, fx.images.targetDataUrl].filter(Boolean)
        : [];
      const cmp = await judgePairwiseBlinded({
        targetType: 'dataset-tryon',
        referenceImages: refImgs,
        imageA: imgA,
        imageB: imgB,
        rubricContext: `${cA.label}\n${fx?.focusNote || ''}${fx?.images?.targetDataUrl ? '\nReference Image 3 is the exact ground-truth sizing target.' : ''}`,
        judgeModels,
        apiKey: keys.fal
      });
      totalCostUsd += cmp.costUsd;
      comparisons.push({ id: cA.caseId, ...cmp });
    }
  } else {
    for (const cA of runA.caseResults || []) {
      const cB = (runB.caseResults || []).find((x) => x.caseId === cA.caseId);
      if (!cB) continue;
      const imgA = cA.sampleRuns?.find((r) => r.imageDataUrl)?.imageDataUrl;
      const imgB = cB.sampleRuns?.find((r) => r.imageDataUrl)?.imageDataUrl;
      if (!imgA || !imgB) continue;
      const caseMeta = TRYON_BENCHMARK_CASES.find((x) => x.id === cA.caseId);
      const cmp = await judgePairwiseBlinded({
        targetType: 'tryon',
        referenceImages: [profile.facePhotoDataUrl, store.digitalTwin?.canonicalTwinDataUrl || profile.bodyPhotoDataUrl],
        imageA: imgA,
        imageB: imgB,
        rubricContext: `${cA.label}\n${caseMeta?.focusNote || ''}`,
        judgeModels,
        apiKey: keys.fal
      });
      totalCostUsd += cmp.costUsd;
      comparisons.push({ id: cA.caseId, ...cmp });
    }
  }

  const winsA = comparisons.filter((c) => c.winner === 'A').length;
  const winsB = comparisons.filter((c) => c.winner === 'B').length;
  const ties = comparisons.filter((c) => c.winner === 'tie').length;

  return {
    target: runA.target,
    runA: runA.runId,
    runB: runB.runId,
    scoreA: runA.target === 'twin' ? runA.medianScore : runA.compositeScore,
    scoreB: runB.target === 'twin' ? runB.medianScore : runB.compositeScore,
    winsA,
    winsB,
    ties,
    overallWinner: winsB > winsA ? 'B' : winsA > winsB ? 'A' : 'tie',
    totalCostUsd: round6(totalCostUsd),
    comparisons
  };
}

export function appendDecisionLog(dataDir, row) {
  mkdirSync(dataDir, { recursive: true });
  const tsvPath = join(dataDir, 'decision.tsv');
  const header = 'id\ttarget\thypothesis\tchange\tbefore\tafter\tdelta\tcost_usd\ttests\tverdict\tnote\n';
  if (!existsSync(tsvPath)) {
    writeFileSync(tsvPath, header, 'utf8');
  }
  const clean = (v) => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim();
  const line = [
    clean(row.id),
    clean(row.target),
    clean(row.hypothesis),
    clean(row.change),
    clean(row.before),
    clean(row.after),
    clean(row.delta),
    clean(row.costUsd),
    clean(row.tests),
    clean(row.verdict),
    clean(row.note)
  ].join('\t') + '\n';
  appendFileSync(tsvPath, line, 'utf8');
  return tsvPath;
}

function saveRunArtifact(dataDir, name, payload) {
  const dir = join(dataDir, 'eval-runs');
  mkdirSync(dir, { recursive: true });
  const filePath = join(dir, `${name}.json`);
  writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
  return filePath;
}

function sanitizeSlug(s) {
  return String(s || 'run').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 32);
}

function timestampSlug() {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

function mean(arr) {
  if (!arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function round1(v) {
  return Math.round(v * 10) / 10;
}

function round2(v) {
  return Math.round(v * 100) / 100;
}

function round4(v) {
  return Math.round(v * 10000) / 10000;
}

function round6(v) {
  return Math.round(v * 1e6) / 1e6;
}
