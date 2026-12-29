// Pluggable Multi-Provider Try-On Dispatcher + Multi-Reference Context Manifest Builder

import { compileTryOnPrompt } from '../sizingEngine.mjs';
import { renderDemoTryOnSvg } from './demoRenderer.mjs';
import { generateWithGemini, generateWithFal, generateWithOpenAI } from './liveProviders.mjs';

export const PROVIDER_CATALOG = [
  {
    id: 'demo',
    name: 'Demo Studio (Instant)',
    tagline: 'Zero-API-key 3D blueprint & parametric silhouette — instant M vs XL & crop checks.',
    requiresKey: false,
    models: [
      { id: 'parametric-fit-twin-v1', label: 'Parametric 3D Fit Twin (Free · Instant)' }
    ]
  },
  {
    id: 'gemini',
    name: 'Google Gemini Image',
    tagline: 'Best all-around multi-image fusion: user photo + 3D blueprint + owned-clothes anchors + garment refs.',
    requiresKey: true,
    envVar: 'GEMINI_API_KEY',
    models: [
      { id: 'gemini-3-pro-image-preview', label: 'Gemini 3 Pro Image (Up to 14 refs · Best Context)' },
      { id: 'gemini-2.5-flash-image', label: 'Gemini 2.5 Flash Image (Fast · Up to 4 refs · ~$0.03)' }
    ]
  },
  {
    id: 'fal',
    name: 'fal.ai (FLUX Multi / Depth / FASHN)',
    tagline: 'FLUX Kontext Multi for multi-ref outfits, FLUX Depth for strict 3D Z-buffer crop lock, or FASHN v1.6.',
    requiresKey: true,
    envVar: 'FAL_KEY',
    models: [
      { id: 'fal-ai/flux-pro/kontext/max/multi', label: 'FLUX Kontext Max Multi (Multi-Ref Editorial)' },
      { id: 'fal-ai/flux-pro/v1/depth', label: 'FLUX Pro Depth (Strict 3D Depth Map Lock)' },
      { id: 'fal-ai/flux-2/edit', label: 'FLUX.2 Edit (Photoreal Multi-Ref)' },
      { id: 'fal-ai/fashn/tryon/v1.6', label: 'FASHN v1.6 (Single-Garment Strict VTON)' }
    ]
  },
  {
    id: 'openai',
    name: 'OpenAI GPT Image',
    tagline: 'Strong multi-image edits (image[]), graphic/logo fidelity, and structured crop/layering rules.',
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
 * Assemble the ordered multi-image reference manifest sent to frontier image models.
 * Order reflects priority so lower-ref-limit models (e.g. 4 refs) always receive the highest-leverage anchors first.
 */
export function buildReferenceManifest({
  userPhotoDataUrl,
  blueprintPngDataUrl,
  includeBlueprint3D = true,
  includeOwnedAnchors = true,
  ownedAnchors = [],
  outfitReport,
  garmentRefs = {},
  adHocGarmentPhoto = null
}) {
  const manifest = [];

  // 1. User identity photo (highest priority)
  if (isRasterDataUrl(userPhotoDataUrl)) {
    manifest.push({
      role: 'USER_IDENTITY',
      label: 'User Photo',
      dataUrl: userPhotoDataUrl,
      description: 'The target user. Strictly preserve their face, hairstyle, skin tone, proportions, and natural identity.'
    });
  }

  // 2. 3D Parametric Fit Blueprint (exact crop line, boxy width, shoulder drop, hem break)
  if (includeBlueprint3D && isRasterDataUrl(blueprintPngDataUrl)) {
    manifest.push({
      role: 'BLUEPRINT_3D',
      label: '3D Fit Blueprint',
      dataUrl: blueprintPngDataUrl,
      description: 'Parametric 3D mannequin scaled to the user’s exact cm measurements wearing exact-dimension garment shells. Follow the exact hem heights, crop line above waistband, boxy chest width, shoulder drop, and trouser stack shown here, rendered as a real photograph (not 3D CGI).'
    });
  }

  // 3. Target Garment Product Flat-Lay & On-Model Reference Photos (prioritize active top/outerwear/bottom)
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
        description: `Product reference photo for ${slot.toUpperCase()}: ${g.brand} "${g.name}" (${g.color}, ${g.fabric}). Match its exact fabric texture, color wash, collar, hardware, and graphics.`
      });
    }

    for (const modelImg of (refs.modelPhotos || []).slice(0, 1)) {
      if (!isRasterDataUrl(modelImg)) continue;
      const ms = refs.modelStats || {};
      const statStr = ms.heightCm || ms.weightKg || ms.wearingSize
        ? ` (Reference model stats: ${[ms.heightCm && `${ms.heightCm}cm`, ms.weightKg && `${ms.weightKg}kg`, ms.wearingSize && `wearing ${ms.wearingSize}`].filter(Boolean).join(', ')})`
        : ' (Reference model stats unknown — use for drape & garment detail only, anchor exact length to the 3D Blueprint and user measurements)';
      manifest.push({
        role: 'GARMENT_ON_MODEL',
        slot,
        label: `${slot.toUpperCase()} On-Model`,
        dataUrl: modelImg,
        description: `On-model photo of ${slot.toUpperCase()} "${g.name}" showing fabric drape and structure${statStr}.`
      });
    }
  }

  // Ad-hoc uploaded garment ref in studio (legacy / quick attach)
  if (isRasterDataUrl(adHocGarmentPhoto)) {
    manifest.push({
      role: 'GARMENT_PRODUCT',
      label: 'Quick Garment Ref',
      dataUrl: adHocGarmentPhoto,
      description: 'Target garment reference photo uploaded in Fit Studio. Preserve its exact color, fabric weight, print, and silhouette.'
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
        description: `IN-CONTEXT FIT ANCHOR — Real photo of the user wearing their own ${anchor.slot} ("${anchor.label}"${mParts ? `; known dimensions: ${mParts}` : ''}).${anchor.fitNote ? ` User note: "${anchor.fitNote}".` : ''} Calibrate how real garment lengths sit on this user's body from this photo, then apply the exact cm delta for the target outfit.`
      });
    }
  }

  return manifest;
}

export async function runTryOnGeneration({
  pack,
  outfitReport,
  scenePreset,
  userPhotoDataUrl,
  garmentPhotoDataUrl,
  blueprintPngDataUrl = null,
  depthMapPngDataUrl = null,
  includeBlueprint3D = true,
  includeOwnedAnchors = true,
  ownedAnchors = [],
  garmentRefs = {},
  provider = 'demo',
  model,
  savedSecrets = {},
  sizeBadge
}) {
  const startedAt = Date.now();

  const referenceManifest = buildReferenceManifest({
    userPhotoDataUrl,
    blueprintPngDataUrl,
    includeBlueprint3D,
    includeOwnedAnchors,
    ownedAnchors,
    outfitReport,
    garmentRefs,
    adHocGarmentPhoto: garmentPhotoDataUrl
  });

  const prompt = compileTryOnPrompt({
    pack,
    outfitReport,
    scenePreset,
    referenceManifest,
    hasUserPhoto: Boolean(userPhotoDataUrl),
    hasBlueprint3D: Boolean(includeBlueprint3D && blueprintPngDataUrl)
  });

  const keys = resolveApiKeys(savedSecrets);
  let result;
  let fallbackReason = null;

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

  if (!result) {
    // In Demo Studio, prefer the real 3D Blueprint PNG when provided by the browser; otherwise server SVG fallback
    const imageDataUrl =
      includeBlueprint3D && isRasterDataUrl(blueprintPngDataUrl)
        ? blueprintPngDataUrl
        : renderDemoTryOnSvg({
            pack,
            outfitReport,
            scenePreset,
            userPhotoDataUrl,
            sizeBadge
          });
    result = {
      imageDataUrl,
      provider: 'demo',
      model: isRasterDataUrl(blueprintPngDataUrl) ? 'parametric-3d-blueprint' : 'parametric-fit-twin-v1',
      refsUsed: referenceManifest.length
    };
  }

  return {
    ...result,
    requestedProvider: provider,
    fallbackReason,
    prompt,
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
