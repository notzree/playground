// Pluggable Multi-Provider Try-On Dispatcher + Photographic Reference Manifest Builder

import { compileTryOnPrompt } from '../sizingEngine.mjs';
import { renderDemoTryOnSvg } from './demoRenderer.mjs';
import { generateWithGemini, generateWithFal, generateWithOpenAI } from './liveProviders.mjs';
import { critiqueTryOnRender, compileTryOnRepairPrompt } from './tryOnCritic.mjs';

export const PROVIDER_CATALOG = [
  {
    id: 'demo',
    name: 'Demo Studio (Instant)',
    tagline: 'Zero-API-key sizing preview — switch to fal.ai (Nano Banana Pro / Seedream / Kling) for photoreal try-on.',
    requiresKey: false,
    models: [
      { id: 'parametric-fit-twin-v1', label: 'Demo Sizing Preview (Free · Instant)' }
    ]
  },
  {
    id: 'fal',
    name: 'fal.ai (All-in-One Frontier Hub)',
    tagline: 'Single FAL_KEY unlocks Nano Banana Pro, Seedream 5.5, Kling Kolors VTON, FASHN v1.6, SAM 3D Body & FLUX.',
    requiresKey: true,
    envVar: 'FAL_KEY',
    models: [
      { id: 'bytedance/seedream/v5.5/edit', label: 'Seedream 5.5 Edit (Recommended · Best Value & Fashion Swaps · 14 refs)' },
      { id: 'fal-ai/nano-banana-pro/edit', label: 'Nano Banana Pro Edit (Best Face Lock · 14 refs)' },
      { id: 'fal-ai/kling/v1-5/kolors-virtual-try-on', label: 'Kling Kolors v1.5 VTON (Pixel-Exact Face + 1 Garment)' },
      { id: 'fal-ai/fashn/tryon/v1.6', label: 'FASHN v1.6 VTON (Strict Garment Fidelity + 1 Garment)' },
      { id: 'fal-ai/flux-2/edit', label: 'FLUX.2 Edit (Photoreal Multi-Ref)' },
      { id: 'fal-ai/flux-pro/kontext/max/multi', label: 'FLUX Kontext Max Multi (Legacy)' },
      { id: 'fal-ai/flux-pro/v1/depth', label: 'FLUX Pro Depth (Strict Depth Map Only)' }
    ]
  },
  {
    id: 'gemini',
    name: 'Google Gemini Image (Direct)',
    tagline: 'Direct Gemini API — multi-image fusion with Canonical Twin + Face Lock + Garment Refs + Owned Anchors.',
    requiresKey: true,
    envVar: 'GEMINI_API_KEY',
    models: [
      { id: 'gemini-3-pro-image-preview', label: 'Gemini 3 Pro Image (Up to 14 refs · Best Context)' },
      { id: 'gemini-2.5-flash-image', label: 'Gemini 2.5 Flash Image (Fast · Up to 4 refs)' }
    ]
  },
  {
    id: 'openai',
    name: 'OpenAI GPT Image (Direct)',
    tagline: 'Multi-image FormData edits (image[]), strong graphics/logos and layered outfit following.',
    requiresKey: true,
    envVar: 'OPENAI_API_KEY',
    models: [
      { id: 'gpt-image-1.5', label: 'GPT Image 1.5 (High Detail · Multi-Ref)' },
      { id: 'gpt-image-1', label: 'GPT Image 1 (Standard · Multi-Ref)' }
    ]
  }
];

export function resolveApiKeys(savedSecrets = {}) {
  return {
    gemini: savedSecrets.geminiApiKey || process.env.GEMINI_API_KEY || '',
    fal: savedSecrets.falApiKey || process.env.FAL_KEY || '',
    openai: savedSecrets.openaiApiKey || process.env.OPENAI_API_KEY || ''
  };
}

export function getProviderStatuses(settings = {}, savedSecrets = {}) {
  const keys = resolveApiKeys(savedSecrets);
  return {
    activeProvider: settings.provider || 'demo',
    activeModel: settings.model || 'parametric-fit-twin-v1',
    providers: PROVIDER_CATALOG.map((p) => ({
      ...p,
      hasKey: p.id === 'demo' ? true : Boolean(keys[p.id]),
      keySource:
        p.id === 'demo'
          ? 'built-in'
          : savedSecrets[`${p.id}ApiKey`]
            ? 'settings'
            : process.env[p.envVar]
              ? 'env'
              : 'none'
    }))
  };
}

/**
 * Assemble the ordered photographic reference manifest for Stage-2 Garment Projection.
 * IMPORTANT: Never injects low-poly clay renders into RGB models (Nano Banana / Seedream / FLUX)
 * unless explicitly requested via `includeBlueprint3D: true`.
 */
export function buildReferenceManifest({
  canonicalTwinDataUrl = null,
  facePhotoDataUrl = null,
  bodyPhotoDataUrl = null,
  blueprintPngDataUrl = null,
  includeBlueprint3D = false,
  includeOwnedAnchors = true,
  ownedAnchors = [],
  outfitReport,
  garmentRefs = {},
  adHocGarmentPhoto = null,
  singleGarmentPreservePose = false
}) {
  const manifest = [];

  if (isRasterDataUrl(canonicalTwinDataUrl)) {
    manifest.push({
      role: 'CANONICAL_TWIN',
      label: singleGarmentPreservePose ? 'Target Subject' : 'Studio Twin',
      dataUrl: canonicalTwinDataUrl,
      description: singleGarmentPreservePose
        ? 'Target subject photo. Preserve exact face, hair, body build, pose, lower-body clothing, and background; replace ONLY their upper-body garment with the product reference garment.'
        : 'Clean head-to-toe studio photograph of the exact user. Preserve their exact face, ethnicity, hairstyle, skin tone, and athletic body build, and COMPLETELY REPLACE their neutral base white tee / dark pants with the target outfit.'
    });
  } else if (isRasterDataUrl(bodyPhotoDataUrl)) {
    manifest.push({
      role: 'USER_BODY',
      label: 'Body Ref',
      dataUrl: bodyPhotoDataUrl,
      description: 'Real body physique and build reference of the target user. Preserve their real body proportions and skin tone, but COMPLETELY REMOVE original gym/casual clothing, hats, phones, and background clutter.'
    });
  }

  // 2. Unobstructed Close-Up Face Reference (CRITICAL identity lock!)
  if (isRasterDataUrl(facePhotoDataUrl)) {
    manifest.push({
      role: 'USER_FACE_CLOSEUP',
      label: 'Face Lock',
      dataUrl: facePhotoDataUrl,
      description: 'Unobstructed close-up face reference of the EXACT target user. Match their face 1-to-1 (exact ethnicity, eyes, nose, lips, jawline, eyebrows, hair, and skin tone). Never substitute a generic model face.'
    });
  }

  // 3. Target Garment Product Flat-Lay & On-Model Photos
  const slotPriority = ['top', 'outerwear', 'bottom', 'footwear', 'accessory'];
  const slots = outfitReport?.slots || {};
  for (const slot of slotPriority) {
    const slotReport = slots[slot];
    if (!slotReport) continue;
    const g = slotReport.garment;
    const refs = garmentRefs[g.id];
    if (!refs) continue;

    for (const prodImg of (refs.productPhotos || []).slice(0, 1)) {
      if (!isRasterDataUrl(prodImg)) continue;
      manifest.push({
        role: 'GARMENT_PRODUCT',
        slot,
        label: `${slot.toUpperCase()} Flat-Lay`,
        dataUrl: prodImg,
        description: `Product reference photo for ${slot.toUpperCase()}: ${g.brand} "${g.name}" (${g.color}, ${g.fabric}). Copy its exact color wash, fabric texture, collar, seams, and graphics.`
      });
    }

    for (const modelImg of (refs.modelPhotos || []).slice(0, 1)) {
      if (!isRasterDataUrl(modelImg)) continue;
      const ms = refs.modelStats || {};
      const statStr = ms.heightCm || ms.weightKg || ms.wearingSize
        ? ` (Reference model stats: ${[ms.heightCm && `${ms.heightCm}cm`, ms.weightKg && `${ms.weightKg}kg`, ms.wearingSize && `wearing ${ms.wearingSize}`].filter(Boolean).join(', ')})`
        : ' (Use for garment drape/cut only; anchor exact length to the user measurements)';
      manifest.push({
        role: 'GARMENT_ON_MODEL',
        slot,
        label: `${slot.toUpperCase()} On-Model`,
        dataUrl: modelImg,
        description: `On-model photo of ${slot.toUpperCase()} "${g.name}" showing how the fabric hangs and drapes${statStr}.`
      });
    }
  }

  if (isRasterDataUrl(adHocGarmentPhoto)) {
    manifest.push({
      role: 'GARMENT_PRODUCT',
      label: 'Quick Garment Ref',
      dataUrl: adHocGarmentPhoto,
      description: 'Target garment reference photo. Preserve its exact color, texture, print, and silhouette.'
    });
  }

  // 4. User's Owned Clothes Fit Anchors (In-Context Calibration!)
  if (includeOwnedAnchors && Array.isArray(ownedAnchors)) {
    const activeSlots = new Set(Object.keys(slots));
    const sortedAnchors = [...ownedAnchors]
      .filter((a) => isRasterDataUrl(a.photoDataUrl))
      .sort((a, b) => Number(activeSlots.has(b.slot)) - Number(activeSlots.has(a.slot)))
      .slice(0, 2);

    for (const anchor of sortedAnchors) {
      const mParts = Object.entries(anchor.measurements || {})
        .map(([k, v]) => `${k.replace('Cm', '')}: ${v}cm`)
        .join(', ');
      manifest.push({
        role: 'OWNED_ANCHOR',
        slot: anchor.slot,
        label: `Owned: ${anchor.label}`,
        dataUrl: anchor.photoDataUrl,
        description: `IN-CONTEXT FIT ANCHOR — Real photo of the user wearing their own ${anchor.slot} ("${anchor.label}"${mParts ? `; dimensions: ${mParts}` : ''}).${anchor.fitNote ? ` User note: "${anchor.fitNote}".` : ''} Calibrate real garment lengths on their torso/legs from this photo, then apply the exact cm delta for the target piece.`
      });
    }
  }

  // 5. Optional structural blueprint (OFF by default for RGB models so clay never contaminates photoreal faces/shoulders!)
  if (includeBlueprint3D && isRasterDataUrl(blueprintPngDataUrl)) {
    manifest.push({
      role: 'BLUEPRINT_3D',
      label: '3D Crop Guide',
      dataUrl: blueprintPngDataUrl,
      description: 'Geometric proportion reference only (hem height / crop line). Ignore its clay texture completely — keep 100% real human face and photography from the Studio Twin and Face Lock images.'
    });
  }

  return manifest;
}

export async function runTryOnGeneration({
  pack,
  outfitReport,
  scenePreset,
  poseStyle = 'editorial',
  visionProfile = null,
  bodyLandmarks = null,
  canonicalTwinDataUrl = null,
  facePhotoDataUrl = null,
  bodyPhotoDataUrl = null,
  userPhotoDataUrl = null, // legacy alias
  garmentPhotoDataUrl = null,
  blueprintPngDataUrl = null,
  depthMapPngDataUrl = null,
  includeBlueprint3D = false,
  includeOwnedAnchors = true,
  ownedAnchors = [],
  garmentRefs = {},
  provider = 'demo',
  model,
  savedSecrets = {},
  sizeBadge,
  autoRepair = true,
  singleGarmentPreservePose = false
}) {
  const startedAt = Date.now();
  const effectiveBody = bodyPhotoDataUrl || userPhotoDataUrl;

  const referenceManifest = buildReferenceManifest({
    canonicalTwinDataUrl,
    facePhotoDataUrl,
    bodyPhotoDataUrl: effectiveBody,
    blueprintPngDataUrl,
    includeBlueprint3D,
    includeOwnedAnchors,
    ownedAnchors,
    outfitReport,
    garmentRefs,
    adHocGarmentPhoto: garmentPhotoDataUrl,
    singleGarmentPreservePose
  });

  const prompt = compileTryOnPrompt({
    pack,
    outfitReport,
    scenePreset,
    poseStyle,
    visionProfile,
    bodyLandmarks,
    referenceManifest,
    hasUserPhoto: Boolean(canonicalTwinDataUrl || facePhotoDataUrl || effectiveBody),
    hasCanonicalTwin: Boolean(canonicalTwinDataUrl),
    hasFaceCloseUp: Boolean(facePhotoDataUrl),
    hasBlueprint3D: Boolean(includeBlueprint3D && blueprintPngDataUrl),
    singleGarmentPreservePose
  });

  const keys = resolveApiKeys(savedSecrets);
  let result;
  let fallbackReason = null;
  let repairPasses = 0;
  let critiqueReport = null;

  if (provider === 'gemini') {
    if (!keys.gemini) {
      fallbackReason = 'No GEMINI_API_KEY configured — rendered via Demo Studio instead.';
    } else {
      result = await generateWithGemini({
        prompt,
        referenceManifest,
        model,
        apiKey: keys.gemini
      });
    }
  } else if (provider === 'fal') {
    if (!keys.fal) {
      fallbackReason = 'No FAL_KEY configured — rendered via Demo Studio instead.';
    } else {
      result = await generateWithFal({
        prompt,
        referenceManifest,
        depthMapPngDataUrl,
        model,
        apiKey: keys.fal
      });
    }
  } else if (provider === 'openai') {
    if (!keys.openai) {
      fallbackReason = 'No OPENAI_API_KEY configured — rendered via Demo Studio instead.';
    } else {
      result = await generateWithOpenAI({
        prompt,
        referenceManifest,
        model,
        apiKey: keys.openai
      });
    }
  }

  const isMultiRefFalEdit =
    provider === 'fal' &&
    Boolean(keys.fal) &&
    Boolean(result?.imageDataUrl) &&
    (String(result?.model || '').includes('seedream') || String(result?.model || '').includes('nano-banana'));

  if (autoRepair && isMultiRefFalEdit && Boolean(facePhotoDataUrl)) {
    const twinOrBodyDataUrl = isRasterDataUrl(canonicalTwinDataUrl)
      ? canonicalTwinDataUrl
      : isRasterDataUrl(effectiveBody)
        ? effectiveBody
        : null;

    try {
      critiqueReport = await critiqueTryOnRender({
        facePhotoDataUrl,
        twinOrBodyDataUrl,
        draftTryOnDataUrl: result.imageDataUrl,
        outfitReport,
        savedSecrets
      });

      if (critiqueReport?.needsRepair && critiqueReport.repairInstruction) {
        const repairManifest = [
          {
            role: 'DRAFT_TRYON',
            label: 'Draft Try-On',
            dataUrl: result.imageDataUrl,
            description: 'Draft try-on photograph to surgically repair.'
          },
          {
            role: 'USER_FACE_CLOSEUP',
            label: 'Face Lock',
            dataUrl: facePhotoDataUrl,
            description: 'Exact user facial identity and authentic skin texture reference.'
          },
          ...(twinOrBodyDataUrl
            ? [
                {
                  role: 'CANONICAL_TWIN',
                  label: 'Studio Twin',
                  dataUrl: twinOrBodyDataUrl,
                  description: 'Canonical studio twin / body proportion reference.'
                }
              ]
            : [])
        ];

        const repairPrompt = compileTryOnRepairPrompt({
          repairInstruction: critiqueReport.repairInstruction,
          outfitReport,
          hasTwinRef: Boolean(twinOrBodyDataUrl)
        });

        const repaired = await generateWithFal({
          prompt: repairPrompt,
          referenceManifest: repairManifest,
          model: result.model,
          apiKey: keys.fal
        });

        if (repaired?.imageDataUrl) {
          result = {
            ...result,
            imageDataUrl: repaired.imageDataUrl
          };
          repairPasses = 1;
        }
      }
    } catch {
      repairPasses = 0;
    }
  }

  if (!result) {
    const imageDataUrl = renderDemoTryOnSvg({
      pack,
      outfitReport,
      scenePreset,
      userPhotoDataUrl: facePhotoDataUrl || effectiveBody,
      sizeBadge
    });
    result = {
      imageDataUrl,
      provider: 'demo',
      model: 'parametric-fit-twin-v1',
      refsUsed: referenceManifest.length
    };
  }

  return {
    ...result,
    requestedProvider: provider,
    fallbackReason,
    prompt,
    repairPasses,
    critiqueReport,
    referenceSummary: referenceManifest.map((r, i) => ({
      index: i + 1,
      role: r.role,
      label: r.label,
      slot: r.slot || null
    })),
    durationMs: Date.now() - startedAt
  };
}

function isRasterDataUrl(v) {
  return typeof v === 'string' && /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(v);
}
