// Stage-1 Digital Twin Builder (Vision-Guided, Tall 2:3 Proportional Framing, 1-Line Refinement)
//  1. Automatically runs VLM body/identity analysis so leanness, V-taper & proportions match the real user
//  2. Generates Canonical Photorealistic Studio Twin in 2:3 portrait (7.5-8 head-to-body ratio, never compressed legs)
//  3. Supports 1-line iterative Twin Refinement ("leaner waist, longer legs")
//  4. Meta SAM 3D Body (fal-ai/sam-3/3d-body) & optional Trellis 2 textured 3D

import {
  uploadDataUrlToFal,
  fetchUrlAsDataUrl,
  generateWithGemini
} from './liveProviders.mjs';
import { resolveApiKeys } from './index.mjs';
import { analyzeUserBodyAndIdentity, critiqueStudioTwinDraft } from './visionAnalyzer.mjs';
import { analyzeBodyMeshUrl } from '../eval/meshMetrics.mjs';

export function compileCanonicalTwinPrompt(profile, visionAnalysis = null) {
  const h = profile.heightCm || 178;
  const w = profile.weightKg || 74;
  const ft = Math.floor(h / 30.48);
  const inch = Math.round((h / 2.54) % 12);

  const identityLine = visionAnalysis?.identitySummary
    ? `EXACT INFERRED FACIAL IDENTITY: ${visionAnalysis.identitySummary}`
    : `Strictly preserve the exact ethnicity, facial structure, eyes, nose, mouth, jawline, hair, glasses (if worn in Image 1), and skin tone from Image 1.`;

  const eyewearAndHairLine = visionAnalysis?.eyewearAndHair
    ? `- [EYEWEAR & HAIR LOCK]: ${visionAnalysis.eyewearAndHair}`
    : null;

  const physiqueLine = visionAnalysis?.physiqueSummary
    ? `EXACT INFERRED PHYSIQUE: ${visionAnalysis.physiqueSummary}`
    : `Strictly preserve their real body build and proportions matching ${h}cm (${ft}'${inch}") and ${w}kg directly from Image 2.`;

  const upperBodyLine = visionAnalysis?.upperBodyDetail
    ? `- [UPPER-BODY ANATOMY FROM IMAGE 2]: ${visionAnalysis.upperBodyDetail}`
    : null;

  const proportionLine = visionAnalysis?.proportionNotes
    ? `OBSERVED PROPORTIONS: ${visionAnalysis.proportionNotes}`
    : `Preserve their real-world natural head-to-body and torso-to-leg proportions for a ${h}cm, ${w}kg person.`;

  return [
    `Create a full-body head-to-toe editorial studio reference photograph of this EXACT person to serve as their clean virtual try-on avatar.`,
    ``,
    `REFERENCE ROLES:`,
    `- [IMAGE 1 · FACE & HEAD IDENTITY]: ${identityLine} Remove any hat/cap or phone if present in Image 2.`,
    ...(eyewearAndHairLine ? [eyewearAndHairLine] : []),
    `- [IMAGE 2 · REAL BODY PHYSIQUE]: ${physiqueLine}`,
    ...(upperBodyLine ? [upperBodyLine] : []),
    ``,
    `TRUE-TO-LIFE PROPORTIONS (NO IDEALIZATION OR DISTORTION):`,
    `- ${proportionLine}`,
    `- Match their actual body build, shoulder width, chest fullness, arm volume, waist width, and limb proportions faithfully from Image 2 — do NOT artificially elongate, slim down, or bulk up their real body.`,
    `- Full head-to-toe 2:3 vertical framing with breathing room above head and below sneakers, shot from waist-level on an 85mm full-frame lens so perspective never squashes or stretches the legs.`,
    ``,
    `CLEAN STUDIO POSE & BASE ATTIRE:`,
    `- Relaxed, natural upright standing stance facing camera, shoulders relaxed, arms hanging naturally at sides with empty hands (NO phone, NO mirror, NO cap).`,
    `- Wearing simple, anatomy-faithful neutral base studio clothes ONLY: a well-fitted matte white cotton crewneck t-shirt ending right at the waistband that follows the exact chest fullness, shoulder breadth, upper-arm musculature, and waist taper from Image 2 without narrowing the frame, clean straight-tapered dark charcoal trousers showing true leg length and natural stance for ${h}cm, and minimal clean white low-top sneakers.`,
    `- Matte light-gray studio seamless wall, soft diffused even studio lighting, true DSLR photo realism, zero CGI gloss.`
  ].join('\n');
}

export function compileTwinRefinePrompt(profile, refineNote, { hasBodyRef = false } = {}) {
  const h = profile.heightCm || 178;
  const w = profile.weightKg || 74;
  if (hasBodyRef) {
    return [
      `Edit [IMAGE 1 · CURRENT STUDIO TWIN] to apply ONLY this surgical refinement: "${refineNote}".`,
      ``,
      `REFERENCE ROLES:`,
      `- [IMAGE 1 · CURRENT STUDIO TWIN]: base full-body studio photograph to refine while keeping its clean light-gray studio backdrop, even studio lighting, upright relaxed pose, matte white crewneck tee, straight-tapered dark charcoal trousers, and clean white sneakers.`,
      `- [IMAGE 2 · CLEAR FACE REF]: restore authentic natural skin texture (no airbrushing/softening), exact eyes/nose/jawline, exact glasses frame shape and thickness (if worn), and exact hairstyle.`,
      `- [IMAGE 3 · REAL BODY PHYSIQUE REF]: match the user's real shoulder breadth, chest fullness, arm muscularity, and waist-to-shoulder taper faithfully for a ${h}cm, ${w}kg frame without artificially slimming or exaggerating.`,
      ``,
      `STRICT RULES:`,
      `- Apply ONLY the targeted fix ("${refineNote}") grounded directly in [IMAGE 2 · CLEAR FACE REF] and [IMAGE 3 · REAL BODY PHYSIQUE REF].`,
      `- Preserve full head-to-toe 2:3 studio framing, natural stance, empty hands, and authentic DSLR realism.`
    ].join('\n');
  }
  return [
    `Edit [IMAGE 1 · CURRENT STUDIO TWIN] to apply ONLY this body/proportion refinement requested by the user: "${refineNote}".`,
    ``,
    `STRICT RULES:`,
    `- Keep the EXACT same face, ethnicity, hairstyle, glasses, and skin tone from [IMAGE 2 · CLEAR FACE REF] and [IMAGE 1].`,
    `- Preserve the exact same clean light-gray studio backdrop, lighting, neutral white fitted tee, dark slim trousers, and white sneakers.`,
    `- Adjust the body build/proportions accurately for a ${h}cm, ${w}kg person according to the user's refinement ("${refineNote}"), maintaining realistic natural proportions and authentic DSLR realism.`
  ].join('\n');
}

/**
 * Step 1A: Automatically run VLM Body & Identity Analysis -> build tall 2:3 Canonical Studio Twin
 * with optional 1-pass auto-critique & body-ref-grounded refinement.
 */
export async function buildCanonicalStudioTwin({
  profile,
  model = 'bytedance/seedream/v5.5/edit',
  savedSecrets = {},
  skipVision = false,
  autoRefine = true
}) {
  const faceImg = profile.facePhotoDataUrl;
  const bodyImg = profile.bodyPhotoDataUrl || profile.photoDataUrl;

  if (!faceImg || !bodyImg) {
    throw new Error(
      'Upload BOTH a Clear Face Photo AND a Full-Body Photo before creating your Digital Twin.'
    );
  }

  const startedAt = Date.now();
  const keys = resolveApiKeys(savedSecrets);

  // Automatic Vision Inference: extract real leanness, V-taper, face traits & cm!
  const visionAnalysis = skipVision
    ? profile.visionProfile || null
    : await analyzeUserBodyAndIdentity({
        facePhotoDataUrl: faceImg,
        bodyPhotoDataUrl: bodyImg,
        heightCm: profile.heightCm,
        weightKg: profile.weightKg,
        savedSecrets
      });

  const prompt = compileCanonicalTwinPrompt(profile, visionAnalysis);
  let draftTwinDataUrl;
  let resolvedModel = model || 'bytedance/seedream/v5.5/edit';

  if (resolvedModel.startsWith('gemini-')) {
    if (!keys.gemini) {
      throw new Error('Missing GEMINI_API_KEY. Paste it in Settings or use fal.ai.');
    }
    const res = await generateWithGemini({
      prompt,
      model: resolvedModel,
      apiKey: keys.gemini,
      referenceManifest: [
        { role: 'FACE_IDENTITY', dataUrl: faceImg, description: 'Exact unobstructed face & head identity of the user.' },
        { role: 'BODY_PHYSIQUE', dataUrl: bodyImg, description: 'Exact body build, leanness, and V-taper physique of the user.' }
      ]
    });
    draftTwinDataUrl = res.imageDataUrl;
    resolvedModel = res.model;
  } else {
    if (!keys.fal) {
      throw new Error('Missing FAL_KEY. Add your fal.ai key in Settings to create your Digital Twin.');
    }

    const [faceUrl, bodyUrl] = await Promise.all([
      uploadDataUrlToFal(faceImg, keys.fal, 'twin-face'),
      uploadDataUrlToFal(bodyImg, keys.fal, 'twin-body')
    ]);

    const payloadBody = resolvedModel.includes('seedream')
      ? { prompt, image_urls: [faceUrl, bodyUrl], num_images: 1, image_size: 'portrait_16_9', enable_safety_checker: true }
      : { prompt, image_urls: [faceUrl, bodyUrl], num_images: 1, aspect_ratio: '2:3', resolution: '1K' };

    const response = await fetch(`https://fal.run/${resolvedModel}`, {
      method: 'POST',
      headers: {
        Authorization: `Key ${keys.fal}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payloadBody),
      signal: AbortSignal.timeout(150_000)
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const msg = data?.detail || data?.message || data?.error || `fal.ai (${resolvedModel}) HTTP ${response.status}`;
      throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
    }

    const outUrl = data?.images?.[0]?.url || data?.image?.url;
    if (!outUrl) {
      throw new Error(`Twin builder (${resolvedModel}) returned no image URL.`);
    }

    draftTwinDataUrl = await fetchUrlAsDataUrl(outUrl);
  }

  let canonicalTwinDataUrl = draftTwinDataUrl;
  let refinementPasses = 0;
  let critiqueReport = null;

  if (autoRefine && !skipVision) {
    try {
      critiqueReport = await critiqueStudioTwinDraft({
        facePhotoDataUrl: faceImg,
        bodyPhotoDataUrl: bodyImg,
        draftTwinDataUrl,
        profile,
        savedSecrets
      });
      if (critiqueReport?.needsRefine && critiqueReport.refineInstruction) {
        const refined = await refineCanonicalStudioTwin({
          currentTwinDataUrl: draftTwinDataUrl,
          profile,
          refineNote: critiqueReport.refineInstruction,
          model: resolvedModel,
          savedSecrets
        });
        if (refined?.canonicalTwinDataUrl) {
          canonicalTwinDataUrl = refined.canonicalTwinDataUrl;
          refinementPasses = 1;
        }
      }
    } catch (err) {
      critiqueReport = critiqueReport || {
        source: 'fallback',
        error: err?.message || 'Auto-critique refinement failed',
        needsRefine: false,
        refineInstruction: '',
        defects: []
      };
    }
  }

  return {
    canonicalTwinDataUrl,
    canonicalTwinModel: resolvedModel,
    visionAnalysis,
    refinementPasses,
    critiqueReport,
    durationMs: Date.now() - startedAt
  };
}

/**
 * Step 1A-Refine: 1-line iterative tweak on existing Studio Twin (e.g. "leaner waist, longer legs").
 */
export async function refineCanonicalStudioTwin({
  currentTwinDataUrl,
  profile,
  refineNote,
  model = 'fal-ai/nano-banana-pro/edit',
  savedSecrets = {}
}) {
  if (!currentTwinDataUrl) {
    throw new Error('Create your Digital Twin first before refining it.');
  }
  const note = String(refineNote || '').trim();
  if (!note) {
    throw new Error('Enter a quick tweak note (e.g. "leaner waist and chest, slightly longer legs").');
  }

  const startedAt = Date.now();
  const keys = resolveApiKeys(savedSecrets);
  const faceImg = profile.facePhotoDataUrl;
  const bodyImg = profile.bodyPhotoDataUrl || profile.photoDataUrl;
  const prompt = compileTwinRefinePrompt(profile, note, { hasBodyRef: Boolean(bodyImg) });

  if (model.startsWith('gemini-')) {
    if (!keys.gemini) throw new Error('Missing GEMINI_API_KEY.');
    const refs = [{ role: 'CURRENT_TWIN', dataUrl: currentTwinDataUrl, description: 'Current studio twin to refine.' }];
    if (faceImg) refs.push({ role: 'FACE_IDENTITY', dataUrl: faceImg, description: 'Exact face, skin texture, glasses, and hair reference.' });
    if (bodyImg) refs.push({ role: 'BODY_PHYSIQUE', dataUrl: bodyImg, description: 'Real body shoulder breadth, chest fullness, arm muscularity, and waist taper reference.' });
    const res = await generateWithGemini({ prompt, model, apiKey: keys.gemini, referenceManifest: refs });
    return {
      canonicalTwinDataUrl: res.imageDataUrl,
      canonicalTwinModel: res.model,
      durationMs: Date.now() - startedAt
    };
  }

  if (!keys.fal) throw new Error('Missing FAL_KEY.');

  const imgsToUpload = [currentTwinDataUrl, ...(faceImg ? [faceImg] : []), ...(bodyImg ? [bodyImg] : [])];
  const urls = await Promise.all(imgsToUpload.map((u, i) => uploadDataUrlToFal(u, keys.fal, `refine-${i}`)));

  const resolvedModel = model || 'bytedance/seedream/v5.5/edit';
  const payloadBody = resolvedModel.includes('seedream')
    ? { prompt, image_urls: urls, num_images: 1, image_size: 'portrait_16_9', enable_safety_checker: true }
    : { prompt, image_urls: urls, num_images: 1, aspect_ratio: '2:3', resolution: '1K' };

  const response = await fetch(`https://fal.run/${resolvedModel}`, {
    method: 'POST',
    headers: {
      Authorization: `Key ${keys.fal}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payloadBody),
    signal: AbortSignal.timeout(150_000)
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg = data?.detail || data?.message || data?.error || `Refine (${resolvedModel}) HTTP ${response.status}`;
    throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }

  const outUrl = data?.images?.[0]?.url || data?.image?.url;
  if (!outUrl) throw new Error('Twin refinement returned no image URL.');

  return {
    canonicalTwinDataUrl: await fetchUrlAsDataUrl(outUrl),
    canonicalTwinModel: resolvedModel,
    durationMs: Date.now() - startedAt
  };
}

/**
 * Step 1B: Meta SAM 3D Body (`fal-ai/sam-3/3d-body`, ~$0.02/call)
 */
export async function buildSam3DBodyMesh({ sourceImageDataUrl, profile = {}, savedSecrets = {} }) {
  if (!sourceImageDataUrl) {
    throw new Error('Create your Studio Twin (or upload a Full-Body Photo) first to run Meta SAM 3D Body.');
  }
  const keys = resolveApiKeys(savedSecrets);
  if (!keys.fal) {
    throw new Error('Missing FAL_KEY. Meta SAM 3D Body runs on fal.ai (~$0.02/call).');
  }

  const startedAt = Date.now();
  const imageUrl = await uploadDataUrlToFal(sourceImageDataUrl, keys.fal, 'sam3d-input');

  const response = await fetch('https://fal.run/fal-ai/sam-3/3d-body', {
    method: 'POST',
    headers: {
      Authorization: `Key ${keys.fal}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      image_url: imageUrl,
      export_meshes: true,
      include_3d_keypoints: true,
      include_mhr_params: true
    }),
    signal: AbortSignal.timeout(150_000)
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg = data?.detail || data?.message || data?.error || `SAM 3D Body returned HTTP ${response.status}`;
    throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }

  const glbUrl =
    data?.model_glb?.url ||
    (typeof data?.model_glb === 'string' ? data.model_glb : null) ||
    data?.glb?.url ||
    null;

  const vizRemoteUrl =
    data?.visualization?.url ||
    (typeof data?.visualization === 'string' ? data.visualization : null) ||
    null;

  let visualizationDataUrl = null;
  if (vizRemoteUrl) {
    try {
      visualizationDataUrl = await fetchUrlAsDataUrl(vizRemoteUrl);
    } catch {
      visualizationDataUrl = vizRemoteUrl;
    }
  }

  const plyUrl = data?.meshes?.[0]?.url || null;
  const keypointsCount =
    data?.metadata?.num_keypoints ||
    data?.metadata?.keypoints_3d?.length ||
    data?.metadata?.persons?.[0]?.keypoints_3d?.length ||
    70;

  let meshAnalysis = null;
  if (glbUrl) {
    try {
      meshAnalysis = await analyzeBodyMeshUrl(glbUrl, profile);
    } catch (err) {
      meshAnalysis = {
        ok: false,
        error: err?.message || 'Mesh analysis failed',
        meshScore15: 0,
        plausibilityScore100: 0
      };
    }
  }

  return {
    model: 'fal-ai/sam-3/3d-body',
    glbUrl,
    plyUrl,
    visualizationUrl: vizRemoteUrl,
    visualizationDataUrl,
    keypointsCount,
    meshAnalysis,
    durationMs: Date.now() - startedAt,
    createdAt: new Date().toISOString()
  };
}

/**
 * Optional Step 1C: Full-color textured PBR 3D Avatar via Trellis 2 (`fal-ai/trellis-2`)
 */
export async function buildTextured3DAvatar({ sourceImageDataUrl, savedSecrets = {} }) {
  if (!sourceImageDataUrl) {
    throw new Error('Create your Studio Twin first to generate a textured 3D avatar.');
  }
  const keys = resolveApiKeys(savedSecrets);
  if (!keys.fal) {
    throw new Error('Missing FAL_KEY. Trellis 2 runs on fal.ai.');
  }

  const startedAt = Date.now();
  const imageUrl = await uploadDataUrlToFal(sourceImageDataUrl, keys.fal, 'trellis2-input');

  const response = await fetch('https://fal.run/fal-ai/trellis-2', {
    method: 'POST',
    headers: {
      Authorization: `Key ${keys.fal}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ image_url: imageUrl }),
    signal: AbortSignal.timeout(180_000)
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg = data?.detail || data?.message || data?.error || `Trellis 2 returned HTTP ${response.status}`;
    throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }

  const glbUrl = data?.model_mesh?.url || data?.model_glb?.url || data?.glb?.url || null;
  if (!glbUrl) throw new Error('Trellis 2 returned no GLB mesh URL.');

  return {
    model: 'fal-ai/trellis-2',
    glbUrl,
    durationMs: Date.now() - startedAt,
    createdAt: new Date().toISOString()
  };
}
