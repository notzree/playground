// Cheap Cross-Vendor VLM Rubric & Blinded Swapped-Order Pairwise Eval Judge
// Runs via existing FAL_KEY -> fal.run/openrouter/router/vision (~$0.0006-$0.0013/call).
// Enforces anti-ceiling anchored 0-5 rubrics, hard failure caps, and position-swap debiasing.

import { uploadDataUrlToFal } from '../providers/liveProviders.mjs';

export const DEFAULT_FAST_JUDGE = 'google/gemini-3-flash-preview';
export const DEFAULT_SECOND_VENDOR_JUDGE = 'anthropic/claude-haiku-4.5';

// Estimated per-call USD costs for cost/quality Pareto tracking (approximate fal.ai 2026 rates)
export const GENERATION_COST_ESTIMATES_USD = {
  'fal-ai/nano-banana-pro/edit': 0.15,
  'bytedance/seedream/v5.5/edit': 0.04,
  'fal-ai/flux-2/edit': 0.035,
  'fal-ai/kling/v1-5/kolors-virtual-try-on': 0.07,
  'fal-ai/fashn/tryon/v1.6': 0.075,
  'fal-ai/flux-pro/kontext/max/multi': 0.08,
  'fal-ai/sam-3/3d-body': 0.02,
  'fal-ai/trellis-2': 0.05,
  'parametric-fit-twin-v1': 0.0,
  'parametric-3d-blueprint': 0.0
};

export function estimateGenerationCostUsd(modelId) {
  return GENERATION_COST_ESTIMATES_USD[modelId] ?? 0.05;
}

export async function callOpenRouterVision({
  images = [],
  systemPrompt,
  prompt,
  model = DEFAULT_FAST_JUDGE,
  apiKey
}) {
  if (!apiKey) {
    throw new Error('Missing FAL_KEY for OpenRouter vision judge.');
  }
  const startedAt = Date.now();
  const urls = await Promise.all(
    images.filter(Boolean).map((img, i) => uploadDataUrlToFal(img, apiKey, `eval-${i}`))
  );
  if (!urls.length) {
    throw new Error('At least one valid image is required for VLM judging.');
  }

  const res = await fetch('https://fal.run/openrouter/router/vision', {
    method: 'POST',
    headers: {
      Authorization: `Key ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model,
      system_prompt: systemPrompt,
      prompt,
      image_urls: urls
    }),
    signal: AbortSignal.timeout(60_000)
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.detail || data?.message || `OpenRouter vision (${model}) HTTP ${res.status}`;
    throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }

  const rawText = data?.output || data?.text || data?.response || '';
  const json = extractJsonObject(rawText);
  const costUsd = Number(data?.usage?.cost) || 0;

  return {
    json,
    rawText,
    model,
    costUsd,
    usage: data?.usage || null,
    durationMs: Date.now() - startedAt
  };
}

/**
 * Target 1 Eval: Grade Canonical Studio Twin + 3D Body Mesh fidelity (0..100).
 * Weights:
 *   - faceIdentity: 25
 *   - physiqueFidelity: 25
 *   - proportionAndFraming: 20
 *   - studioCleanliness: 15
 *   - meshGeometry (deterministic .glb score, or redistributed if skipped): 15
 */
export async function judgeTwin({
  facePhotoDataUrl,
  bodyPhotoDataUrl,
  candidateTwinDataUrl,
  profile,
  meshReport = null,
  imageReport = null,
  judgeModel = DEFAULT_FAST_JUDGE,
  crossVendor = false,
  apiKey
}) {
  const judgesToRun = crossVendor
    ? [judgeModel, DEFAULT_SECOND_VENDOR_JUDGE]
    : [judgeModel];

  const systemPrompt =
    'You are a strict, calibrated fashion photography QA auditor. Be critical and use the full 0-5 scale. A score of 5 means zero noticeable defect; 4 means minor flaw; 3 means clear flaw a user notices immediately; 2 means major error; 1 means broken/wrong person; 0 means unusable. Return strict JSON only.';

  const prompt = [
    `Evaluate the generated full-body studio avatar (Image 3) against the real person's reference photos:`,
    `- Image 1: Real person's face reference.`,
    `- Image 2: Real person's body physique reference (stated height ${profile.heightCm}cm, weight ${profile.weightKg}kg).`,
    `- Image 3: Candidate Studio Twin avatar to grade.`,
    ``,
    `Score each criterion from 0 to 5 (decimals like 3.5 allowed) strictly against these anchors:`,
    `1. faceIdentity (0-5): Does Image 3 show the EXACT same person as Image 1 (ethnicity, eyes, nose, lips, jawline, hair style/color, glasses if present, skin tone)? 5=identical twin, 3=similar ethnicity/vibe but different face, 1=different person/ethnicity.`,
    `2. physiqueFidelity (0-5): Does Image 3 match the REAL body build/leanness/body-fat/shoulder-to-waist taper of Image 2? Penalize if Image 3 looks noticeably stockier/wider in the waist/chest OR artificially skinnier/stretched than Image 2.`,
    `3. proportionAndFraming (0-5): Is the full body visible head-to-toe (head margin + full shoes inside frame) with realistic leg-to-torso proportions for ${profile.heightCm}cm/${profile.weightKg}kg (not vertically squashed/short-legged)?`,
    `4. studioCleanliness (0-5): Clean matte light-gray studio backdrop, neutral slim white crewneck tee + dark slim trousers + clean white sneakers, natural relaxed empty hands, ZERO leftover hat/cap/phone/mirror/gym clutter.`,
    ``,
    `Also report:`,
    `- "headCountRatioEstimate": estimated total body height divided by head height visible in Image 3 (number, e.g. 7.2),`,
    `- "defects": array of 0-4 short concrete defect strings (empty if perfect),`,
    `- "oneLineVerdict": concise factual summary.`,
    ``,
    `Return ONLY JSON:`,
    `{`,
    `  "faceIdentity": number,`,
    `  "physiqueFidelity": number,`,
    `  "proportionAndFraming": number,`,
    `  "studioCleanliness": number,`,
    `  "headCountRatioEstimate": number,`,
    `  "defects": [string],`,
    `  "oneLineVerdict": string`,
    `}`
  ].join('\n');

  const judgeRuns = await Promise.all(
    judgesToRun.map((m) =>
      callOpenRouterVision({
        images: [facePhotoDataUrl, bodyPhotoDataUrl, candidateTwinDataUrl],
        systemPrompt,
        prompt,
        model: m,
        apiKey
      })
    )
  );

  const avg = (key) =>
    round2(
      judgeRuns.reduce((s, r) => s + clampNum(r.json[key], 0, 0, 5), 0) / judgeRuns.length
    );

  const face5 = avg('faceIdentity');
  const physique5 = avg('physiqueFidelity');
  const prop5 = avg('proportionAndFraming');
  const clean5 = avg('studioCleanliness');

  const hasMesh = Boolean(meshReport && meshReport.ok);
  const imgSpec10 = imageReport?.ok ? imageReport.specScore10 : 0;

  let totalScore;
  if (hasMesh) {
    // 25 + 25 + 20 + 15 + 15 = 100
    totalScore =
      (face5 / 5) * 25 +
      (physique5 / 5) * 25 +
      (prop5 / 5) * 20 +
      (clean5 / 5) * 15 +
      meshReport.meshScore15;
  } else {
    // When SAM 3D mesh isn't present, use deterministic image spec (10) + visual (90)
    totalScore =
      (face5 / 5) * 27 +
      (physique5 / 5) * 27 +
      (prop5 / 5) * 21 +
      (clean5 / 5) * 15 +
      imgSpec10;
  }

  // Hard anti-gaming caps
  const capsApplied = [];
  if (face5 <= 1.5) {
    totalScore = Math.min(totalScore, 35);
    capsApplied.push('faceIdentity<=1.5_cap35');
  }
  if (clean5 <= 1.5) {
    totalScore = Math.min(totalScore, 55);
    capsApplied.push('studioCleanliness<=1.5_cap55');
  }
  if (imageReport && !imageReport.isRaster) {
    totalScore = Math.min(totalScore, 20);
    capsApplied.push('nonRaster_cap20');
  }

  const allDefects = [...new Set(judgeRuns.flatMap((r) => Array.isArray(r.json.defects) ? r.json.defects : []))];

  return {
    target: 'twin',
    totalScore: round1(totalScore),
    subscores: {
      faceIdentity5: face5,
      physiqueFidelity5: physique5,
      proportionAndFraming5: prop5,
      studioCleanliness5: clean5,
      meshScore15: hasMesh ? meshReport.meshScore15 : null,
      imageSpec10: imgSpec10
    },
    headCountRatioEstimate: round2(
      judgeRuns.reduce((s, r) => s + (Number(r.json.headCountRatioEstimate) || 0), 0) / judgeRuns.length
    ),
    capsApplied,
    defects: allDefects.slice(0, 6),
    judgeCostUsd: round6(judgeRuns.reduce((s, r) => s + r.costUsd, 0)),
    judges: judgeRuns.map((r) => ({
      model: r.model,
      costUsd: r.costUsd,
      durationMs: r.durationMs,
      scores: {
        faceIdentity: clampNum(r.json.faceIdentity, 0, 0, 5),
        physiqueFidelity: clampNum(r.json.physiqueFidelity, 0, 0, 5),
        proportionAndFraming: clampNum(r.json.proportionAndFraming, 0, 0, 5),
        studioCleanliness: clampNum(r.json.studioCleanliness, 0, 0, 5)
      },
      verdict: r.json.oneLineVerdict || ''
    }))
  };
}

/**
 * Target 2 Eval: Grade 2D Outfit Projection, Sizing/Crop Geometry, and Multi-Piece Composition (0..100).
 * Weights:
 *   - identityAndBodyLock: 25
 *   - garmentComposition: 25
 *   - sizingAndCutGeometry: 25
 *   - photorealismAndNaturalism: 15
 *   - deterministicSpec (image raster + aspect + res): 10
 */
export async function judgeTryOn({
  facePhotoDataUrl,
  twinOrBodyDataUrl,
  garmentRefDataUrls = [],
  candidateTryOnDataUrl,
  outfitReport,
  caseSpec = null,
  imageReport = null,
  judgeModel = DEFAULT_FAST_JUDGE,
  crossVendor = false,
  apiKey
}) {
  const judgesToRun = crossVendor
    ? [judgeModel, DEFAULT_SECOND_VENDOR_JUDGE]
    : [judgeModel];

  const images = [facePhotoDataUrl, twinOrBodyDataUrl, ...garmentRefDataUrls.slice(0, 2), candidateTryOnDataUrl].filter(Boolean);
  const candidateIdx = images.length;

  const slotDescriptions = Object.entries(outfitReport?.slots || {}).map(([slot, r]) => {
    const g = r.garment;
    const cropTag = r.isCropped
      ? ` [MUST BE CROPPED: ${r.deltas?.garmentLengthCm}cm length, ${Math.abs(r.deltas?.hemDeltaFromWaistCm)}cm ABOVE belt/waistline]`
      : '';
    return `- ${slot.toUpperCase()}: ${g.brand} "${g.name}" (${g.color}, ${g.fabric}), Size ${r.selectedSize} — ${r.visualSummary}${cropTag}`;
  });

  const hasCroppedTarget = Object.values(outfitReport?.slots || {}).some((r) => r.isCropped);
  const disabledNote = outfitReport?.disabledSlots?.length
    ? `EXCLUDED SLOTS (MUST NOT APPEAR): ${outfitReport.disabledSlots.join(', ')}`
    : '';

  const systemPrompt =
    'You are a strict fashion virtual-try-on QA judge. Use the full 0-5 scale critically. Do not inflate scores. If the face is a different person or ethnicity, face/identity MUST be 0-1. If a shirt specified as CROPPED is rendered as normal hip-covering length, sizingAndCutGeometry MUST be <= 2.5. Return strict JSON only.';

  const prompt = [
    `Evaluate the generated try-on photograph (Image ${candidateIdx}) against the user references and exact outfit spec.`,
    `- Image 1: Real user's face reference.`,
    twinOrBodyDataUrl ? `- Image 2: User's body / studio twin reference.` : '',
    garmentRefDataUrls.length ? `- Middle image(s): Reference product photo(s) of target garment(s).` : '',
    `- Image ${candidateIdx}: CANDIDATE TRY-ON RENDER to grade.`,
    ``,
    `TARGET OUTFIT SPECIFICATION (user is ${outfitReport?.profileSummary?.heightCm}cm, ${outfitReport?.profileSummary?.weightKg}kg):`,
    ...slotDescriptions,
    disabledNote,
    caseSpec?.focusNote ? `CASE STRESS TEST FOCUS: ${caseSpec.focusNote}` : '',
    ``,
    `Score each criterion 0 to 5 (decimals like 3.5 allowed):`,
    `1. identityAndBodyLock (0-5): Is Image ${candidateIdx} unmistakably the EXACT same person (face, ethnicity, hairstyle, glasses, skin tone) with the SAME real body build/leanness as Images 1-2? (0-1 = wrong person/ethnicity or clay mannequin; 3 = recognizable but noticeably altered face or wrong body mass; 5 = exact person + exact build).`,
    `2. garmentComposition (0-5): Are ALL configured garments present with accurate type, color, fabric weight, and clean multi-piece layering? Penalize heavily for shirtless skin bleed, leftover gym shorts, leftover base white tee peeking out unintentionally, missing items, or wearing excluded slots.`,
    `3. sizingAndCutGeometry (0-5): Do the rendered silhouette, hem heights, shoulder seam drop, chest volume, and trouser break match the exact cm specifications above?${hasCroppedTarget ? ' CRITICAL: A top is marked CROPPED — check explicitly whether its hem ends AT/ABOVE the trouser waistband exposing the belt/waistline, or if it was lazily stretched to normal shirt length!' : ''}`,
    `4. photorealismAndNaturalism (0-5): Authentic DSLR fashion photo realism, natural gravity folds, coherent lighting, clean hands/fingers/shoes, natural full head-to-toe posture, zero AI plastic gloss or double-clothing glitches.`,
    ``,
    `Return ONLY JSON:`,
    `{`,
    `  "identityAndBodyLock": number,`,
    `  "garmentComposition": number,`,
    `  "sizingAndCutGeometry": number,`,
    `  "photorealismAndNaturalism": number,`,
    `  "croppedHemObserved": true | false | null,`,
    `  "fullBodyVisible": true | false,`,
    `  "defects": [string],`,
    `  "oneLineVerdict": string`,
    `}`
  ].filter(Boolean).join('\n');

  const judgeRuns = await Promise.all(
    judgesToRun.map((m) =>
      callOpenRouterVision({
        images,
        systemPrompt,
        prompt,
        model: m,
        apiKey
      })
    )
  );

  const avg = (key) =>
    round2(
      judgeRuns.reduce((s, r) => s + clampNum(r.json[key], 0, 0, 5), 0) / judgeRuns.length
    );

  const id5 = avg('identityAndBodyLock');
  const comp5 = avg('garmentComposition');
  const size5 = avg('sizingAndCutGeometry');
  const real5 = avg('photorealismAndNaturalism');
  const imgSpec10 = imageReport?.ok ? imageReport.specScore10 : 0;
  const fullBodyVotes = judgeRuns.filter((r) => r.json.fullBodyVisible !== false).length;
  const fullBodyPenalty = fullBodyVotes === 0 ? 3 : 0;

  let totalScore =
    (id5 / 5) * 25 +
    (comp5 / 5) * 25 +
    (size5 / 5) * 25 +
    (real5 / 5) * 15 +
    Math.max(0, imgSpec10 - fullBodyPenalty);

  // Hard failure caps
  const capsApplied = [];
  if (id5 <= 1.5) {
    totalScore = Math.min(totalScore, 30);
    capsApplied.push('identityLock<=1.5_cap30');
  }
  if (comp5 <= 1.5) {
    totalScore = Math.min(totalScore, 40);
    capsApplied.push('garmentComposition<=1.5_cap40');
  }
  if (imageReport && !imageReport.isRaster) {
    totalScore = Math.min(totalScore, 15);
    capsApplied.push('nonRaster_cap15');
  }

  const cropVotes = judgeRuns.map((r) => r.json.croppedHemObserved).filter((v) => v !== null && v !== undefined);
  const croppedHemObserved = cropVotes.length ? cropVotes.filter(Boolean).length >= cropVotes.length / 2 : null;
  const allDefects = [...new Set(judgeRuns.flatMap((r) => Array.isArray(r.json.defects) ? r.json.defects : []))];

  return {
    target: 'tryon',
    totalScore: round1(totalScore),
    subscores: {
      identityAndBodyLock5: id5,
      garmentComposition5: comp5,
      sizingAndCutGeometry5: size5,
      photorealismAndNaturalism5: real5,
      imageSpec10: round2(Math.max(0, imgSpec10 - fullBodyPenalty))
    },
    hasCroppedTarget,
    croppedHemObserved,
    capsApplied,
    defects: allDefects.slice(0, 6),
    judgeCostUsd: round6(judgeRuns.reduce((s, r) => s + r.costUsd, 0)),
    judges: judgeRuns.map((r) => ({
      model: r.model,
      costUsd: r.costUsd,
      durationMs: r.durationMs,
      scores: {
        identityAndBodyLock: clampNum(r.json.identityAndBodyLock, 0, 0, 5),
        garmentComposition: clampNum(r.json.garmentComposition, 0, 0, 5),
        sizingAndCutGeometry: clampNum(r.json.sizingAndCutGeometry, 0, 0, 5),
        photorealismAndNaturalism: clampNum(r.json.photorealismAndNaturalism, 0, 0, 5)
      },
      verdict: r.json.oneLineVerdict || ''
    }))
  };
}

/**
 * Blinded Swapped-Order Pairwise Judge (cancels position bias: order flip => tie).
 * Used as the promotion gate during hill-climbing!
 */
export async function judgePairwiseBlinded({
  targetType = 'tryon',
  referenceImages = [],
  imageA,
  imageB,
  rubricContext = '',
  judgeModels = [DEFAULT_FAST_JUDGE],
  apiKey
}) {
  const systemPrompt =
    'You are a blinded fashion QA judge comparing two candidate renders (Candidate Alpha vs Candidate Beta). Neither label reveals which system made it. Judge strictly on identity fidelity, body proportion accuracy, garment/sizing accuracy, and photorealism. Return strict JSON only.';

  const runPass = async (model, leftImg, rightImg, leftName, rightName) => {
    const imgs = [...referenceImages.filter(Boolean), leftImg, rightImg];
    const alphaIdx = imgs.length - 1;
    const betaIdx = imgs.length;
    const prompt = [
      `Target type: ${targetType}.`,
      `Reference image(s): Images 1..${referenceImages.filter(Boolean).length} (real user face / body references).`,
      `Candidate Alpha is Image ${alphaIdx}. Candidate Beta is Image ${betaIdx}.`,
      rubricContext ? `Specification:\n${rubricContext}` : '',
      `Compare Candidate Alpha vs Candidate Beta strictly on:`,
      `1. Exact facial identity + real body build/leanness match to the user references,`,
      `2. Exact garment composition and sizing/crop geometry accuracy,`,
      `3. Photorealism and absence of artifacts.`,
      `Return ONLY JSON: {"winner":"alpha"|"beta"|"tie","margin":"clear"|"slight"|"tie","reason":"one factual sentence"}`
    ].filter(Boolean).join('\n');

    const res = await callOpenRouterVision({ images: imgs, systemPrompt, prompt, model, apiKey });
    const rawWinner = String(res.json.winner || 'tie').toLowerCase();
    const mappedWinner =
      rawWinner === 'alpha' ? leftName : rawWinner === 'beta' ? rightName : 'tie';
    return {
      model,
      order: `${leftName}_vs_${rightName}`,
      rawWinner,
      mappedWinner,
      margin: res.json.margin || 'slight',
      reason: res.json.reason || '',
      costUsd: res.costUsd
    };
  };

  const passes = [];
  for (const model of judgeModels) {
    const [p1, p2] = await Promise.all([
      runPass(model, imageA, imageB, 'A', 'B'),
      runPass(model, imageB, imageA, 'B', 'A')
    ]);
    passes.push(p1, p2);
  }

  // Per-model consistency check: if Pass 1 and Pass 2 disagree for a model, that model's vote is a tie!
  const modelVotes = [];
  for (let i = 0; i < passes.length; i += 2) {
    const p1 = passes[i];
    const p2 = passes[i + 1];
    const consistent = p1.mappedWinner === p2.mappedWinner;
    modelVotes.push({
      model: p1.model,
      consistent,
      vote: consistent ? p1.mappedWinner : 'tie'
    });
  }

  const votesA = modelVotes.filter((v) => v.vote === 'A').length;
  const votesB = modelVotes.filter((v) => v.vote === 'B').length;
  const winner = votesA > votesB ? 'A' : votesB > votesA ? 'B' : 'tie';
  const consistencyRate = round2(
    modelVotes.filter((v) => v.consistent).length / Math.max(1, modelVotes.length)
  );

  return {
    winner,
    modelVotes,
    consistencyRate,
    passes,
    costUsd: round6(passes.reduce((s, p) => s + p.costUsd, 0))
  };
}

/**
 * Size-Sensitivity Contrast Check:
 * Verifies whether a blinded judge can distinguish a cropped/smaller garment render from a longer/oversized one.
 */
export async function judgeSizeContrast({
  imageCroppedOrSmall,
  imageLongOrLarge,
  question = 'Which image shows a noticeably SHORTER / MORE CROPPED top hem relative to the waist/belt line?',
  judgeModel = DEFAULT_FAST_JUDGE,
  apiKey
}) {
  const systemPrompt = 'You are a blinded fashion sizing inspector. Return strict JSON only.';
  const ask = async (img1, img2, label1, label2) => {
    const res = await callOpenRouterVision({
      images: [img1, img2],
      systemPrompt,
      prompt: `${question}\nImage 1 is Alpha. Image 2 is Beta.\nReturn ONLY JSON: {"choice":"alpha"|"beta"|"same","reason":"short factual observation"}`,
      model: judgeModel,
      apiKey
    });
    const raw = String(res.json.choice || 'same').toLowerCase();
    return {
      mapped: raw === 'alpha' ? label1 : raw === 'beta' ? label2 : 'same',
      reason: res.json.reason || '',
      costUsd: res.costUsd
    };
  };

  const [p1, p2] = await Promise.all([
    ask(imageCroppedOrSmall, imageLongOrLarge, 'cropped', 'long'),
    ask(imageLongOrLarge, imageCroppedOrSmall, 'long', 'cropped')
  ]);

  const contrastPass = p1.mapped === 'cropped' && p2.mapped === 'cropped';
  return {
    contrastPass,
    passes: [p1, p2],
    costUsd: round6(p1.costUsd + p2.costUsd)
  };
}

export async function judgeGroundTruthTryOn({
  personDataUrl,
  clothDataUrl,
  targetDataUrl = null,
  candidateDataUrl,
  fixtureCase,
  imageReport = null,
  judgeModel = DEFAULT_FAST_JUDGE,
  crossVendor = false,
  apiKey
}) {
  const judgesToRun = crossVendor
    ? [judgeModel, DEFAULT_SECOND_VENDOR_JUDGE]
    : [judgeModel];

  const hasTarget = Boolean(targetDataUrl);
  const images = hasTarget
    ? [personDataUrl, clothDataUrl, targetDataUrl, candidateDataUrl]
    : [personDataUrl, clothDataUrl, candidateDataUrl];
  const candidateIdx = images.length;

  const d = fixtureCase?.deltas || null;
  const specLine = fixtureCase?.garmentSpec
    ? `Subject: ${fixtureCase.profile?.heightCm}cm, bust ${fixtureCase.profile?.chestCm}cm, waist ${fixtureCase.profile?.waistCm}cm. Garment: bust ${fixtureCase.garmentSpec.chestCm}cm (${d?.chestEaseCm >= 0 ? '+' : ''}${d?.chestEaseCm}cm ease), length ${fixtureCase.garmentSpec.lengthCm}cm (${d?.hemDeltaFromWaistCm >= 0 ? '+' : ''}${d?.hemDeltaFromWaistCm}cm vs waist), sleeve ${fixtureCase.garmentSpec.sleeveCm}cm. Regime: ${fixtureCase.regime}.`
    : `Unpaired real-garment transfer (${fixtureCase?.regime || 'real-garment'}).`;

  const systemPrompt =
    'You are a strict fashion virtual-try-on QA judge. Use the full 0-5 scale critically. Do not inflate scores. If Image ' +
    candidateIdx +
    ' kept the original top from Image 1 instead of putting on Image 2, set garmentReplaced to false and garmentTransferFidelity <= 1. If a ground-truth target image is provided and the candidate misses its crop/tight/oversized fit regime, fitAndSizingAccuracy MUST be <= 2.5. Return strict JSON only.';

  const prompt = [
    `Grade Candidate Try-On (Image ${candidateIdx}):`,
    `- Image 1: Input person photo (preserve face, hair, body build, pose, hands, lower-body clothing, and background).`,
    `- Image 2: Real target garment flat-lay photo (transfer exact color, pattern, graphic/logo, neckline, sleeve cut, and fabric).`,
    ...(hasTarget
      ? [
          `- Image 3: GROUND-TRUTH TARGET TRY-ON showing how Image 2 physically fits and drapes on Image 1 at the exact measurements below.`
        ]
      : []),
    `- Image ${candidateIdx}: CANDIDATE TRY-ON RENDER to score.`,
    ``,
    `SPECIFICATION: ${specLine}`,
    fixtureCase?.focusNote ? `FOCUS: ${fixtureCase.focusNote}` : '',
    ``,
    `Score each criterion 0 to 5 (decimals allowed):`,
    `1. identityAndPoseLock (0-5): Does Image ${candidateIdx} preserve Image 1's exact face, ethnicity, hair, body build, pose, lower-body clothes, and background?`,
    `2. garmentTransferFidelity (0-5): Did Image ${candidateIdx} faithfully transfer Image 2's exact garment (color tone, pattern/graphics/logos, collar/neckline, sleeve length, seam construction, fabric texture) with zero leftover original top?`,
    `3. fitAndSizingAccuracy (0-5): ${hasTarget ? `Compare Image ${candidateIdx} directly against GROUND-TRUTH Image 3 for hem height, crop/waist exposure, chest tightness vs. oversized drape, and sleeve length.` : `Does Image 2 drape naturally at realistic scale and proportions on Image 1's body?`}`,
    `4. photorealismAndNaturalism (0-5): Realistic fabric folds, lighting match, clean neck/arm/hem edges, zero blending artifacts or double-shirt ghosts.`,
    ``,
    `Return ONLY JSON:`,
    `{`,
    `  "identityAndPoseLock": number,`,
    `  "garmentTransferFidelity": number,`,
    `  "fitAndSizingAccuracy": number,`,
    `  "photorealismAndNaturalism": number,`,
    `  "garmentReplaced": true | false,`,
    `  "defects": [string],`,
    `  "oneLineVerdict": string`,
    `}`
  ].filter(Boolean).join('\n');

  const judgeRuns = await Promise.all(
    judgesToRun.map((m) =>
      callOpenRouterVision({
        images,
        systemPrompt,
        prompt,
        model: m,
        apiKey
      })
    )
  );

  const avg = (key) =>
    round2(
      judgeRuns.reduce((s, r) => s + clampNum(r.json[key], 0, 0, 5), 0) / judgeRuns.length
    );

  const id5 = avg('identityAndPoseLock');
  const transfer5 = avg('garmentTransferFidelity');
  const fit5 = avg('fitAndSizingAccuracy');
  const real5 = avg('photorealismAndNaturalism');
  const imgSpec10 = imageReport?.ok ? imageReport.specScore10 : 0;

  const replacedVotes = judgeRuns.map((r) => r.json.garmentReplaced).filter((v) => typeof v === 'boolean');
  const garmentReplaced = replacedVotes.length ? replacedVotes.every(Boolean) : transfer5 > 1.5;

  let totalScore =
    (id5 / 5) * 25 +
    (transfer5 / 5) * 30 +
    (fit5 / 5) * 25 +
    (real5 / 5) * 10 +
    imgSpec10;

  const capsApplied = [];
  if (!garmentReplaced) {
    totalScore = Math.min(totalScore, 25);
    capsApplied.push('noOp_garmentNotReplaced_cap25');
  }
  if (id5 <= 1.5) {
    totalScore = Math.min(totalScore, 30);
    capsApplied.push('identityLock<=1.5_cap30');
  }
  if (transfer5 <= 1.5) {
    totalScore = Math.min(totalScore, 35);
    capsApplied.push('garmentTransfer<=1.5_cap35');
  }
  if (imageReport && !imageReport.isRaster) {
    totalScore = Math.min(totalScore, 15);
    capsApplied.push('nonRaster_cap15');
  }

  const allDefects = [...new Set(judgeRuns.flatMap((r) => Array.isArray(r.json.defects) ? r.json.defects : []))];

  return {
    target: 'dataset',
    hasGroundTruthTarget: hasTarget,
    totalScore: round1(totalScore),
    subscores: {
      identityAndPoseLock5: id5,
      garmentTransferFidelity5: transfer5,
      fitAndSizingAccuracy5: fit5,
      photorealismAndNaturalism5: real5,
      imageSpec10: imgSpec10
    },
    garmentReplaced,
    capsApplied,
    defects: allDefects.slice(0, 6),
    judgeCostUsd: round6(judgeRuns.reduce((s, r) => s + r.costUsd, 0)),
    judges: judgeRuns.map((r) => ({
      model: r.model,
      costUsd: r.costUsd,
      durationMs: r.durationMs,
      scores: {
        identityAndPoseLock: clampNum(r.json.identityAndPoseLock, 0, 0, 5),
        garmentTransferFidelity: clampNum(r.json.garmentTransferFidelity, 0, 0, 5),
        fitAndSizingAccuracy: clampNum(r.json.fitAndSizingAccuracy, 0, 0, 5),
        photorealismAndNaturalism: clampNum(r.json.photorealismAndNaturalism, 0, 0, 5)
      },
      garmentReplaced: r.json.garmentReplaced,
      verdict: r.json.oneLineVerdict || ''
    }))
  };
}

function extractJsonObject(text = '') {
  const cleaned = String(text)
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error(`Judge did not return JSON: ${cleaned.slice(0, 140)}`);
  }
  return JSON.parse(cleaned.slice(start, end + 1));
}

function clampNum(v, fallback, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function round1(v) {
  return Math.round(v * 10) / 10;
}

function round2(v) {
  return Math.round(v * 100) / 100;
}

function round6(v) {
  return Math.round(v * 1e6) / 1e6;
}
