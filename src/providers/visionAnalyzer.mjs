// Vision-Language Model (VLM) Auto-Inference Service
// Eliminates manual SaaS forms by visually inferring:
//  1. User body leanness, V-taper, facial identity & anthropometric cm from photos + height/weight
//  2. Garment category, cut/crop proportion, fabric & estimated size chart from 1-2 garment photos
//  3. Owned-clothes fit calibration notes & dimensions from a photo of the user in clothes they own
//
// Runs seamlessly via existing FAL_KEY (fal.run/openrouter/router/vision -> google/gemini-3-flash-preview, fallback anthropic/claude-haiku-4.5),
// with automatic fallback to direct GEMINI_API_KEY or OPENAI_API_KEY.

import { uploadDataUrlToFal, parseDataUrl } from './liveProviders.mjs';
import { resolveApiKeys } from './index.mjs';
import { estimateBodyMeasurements } from '../sizingEngine.mjs';

const FAL_VISION_MODELS = ['google/gemini-3-flash-preview', 'anthropic/claude-haiku-4.5'];

function formatApiError(data, fallbackMessage) {
  const raw = data?.detail ?? data?.error?.message ?? data?.error ?? data?.message;
  if (raw == null || raw === '') return fallbackMessage;
  if (typeof raw === 'string') return raw;
  try {
    return JSON.stringify(raw);
  } catch {
    return fallbackMessage;
  }
}

/**
 * Call a Vision-Language Model with 1+ image data URLs and parse strict JSON output.
 */
async function callVisionJson({ imageDataUrls = [], systemPrompt, prompt, savedSecrets = {} }) {
  const keys = resolveApiKeys(savedSecrets);
  const validImages = imageDataUrls.filter((u) => typeof u === 'string' && u.startsWith('data:image/'));
  if (!validImages.length) {
    throw new Error('At least one image is required for vision analysis.');
  }

  let rawText = '';

  // Route 1: fal.ai OpenRouter Vision (zero extra keys needed when user already has FAL_KEY!)
  if (keys.fal) {
    const urls = await Promise.all(
      validImages.map((img, i) => uploadDataUrlToFal(img, keys.fal, `vlm-${i}`))
    );
    let lastError = null;
    for (const model of FAL_VISION_MODELS) {
      const res = await fetch('https://fal.run/openrouter/router/vision', {
        method: 'POST',
        headers: {
          Authorization: `Key ${keys.fal}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model,
          system_prompt: systemPrompt,
          prompt,
          image_urls: urls
        }),
        signal: AbortSignal.timeout(45_000)
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        rawText = data?.output || data?.text || data?.response || '';
        lastError = null;
        break;
      }
      lastError = new Error(formatApiError(data, `fal VLM (${model}) returned HTTP ${res.status}`));
    }
    if (lastError) {
      throw lastError;
    }
  }
  // Route 2: Direct Google Gemini API
  else if (keys.gemini) {
    const parts = [];
    for (const img of validImages) {
      const parsed = parseDataUrl(img);
      if (parsed) parts.push({ inlineData: { mimeType: parsed.mimeType, data: parsed.base64 } });
    }
    parts.push({ text: `${systemPrompt}\n\n${prompt}` });

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(keys.gemini)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig: { responseMimeType: 'application/json' }
        }),
        signal: AbortSignal.timeout(45_000)
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(formatApiError(data, `Gemini VLM returned HTTP ${res.status}`));
    }
    rawText = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('\n') || '';
  }
  // Route 3: Direct OpenAI Vision API
  else if (keys.openai) {
    const content = [{ type: 'text', text: prompt }];
    for (const img of validImages) {
      content.push({ type: 'image_url', image_url: { url: img } });
    }
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${keys.openai}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content }
        ]
      }),
      signal: AbortSignal.timeout(45_000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(formatApiError(data, `OpenAI VLM returned HTTP ${res.status}`));
    }
    rawText = data?.choices?.[0]?.message?.content || '';
  } else {
    throw new Error('NO_VLM_KEY');
  }

  return extractJsonObject(rawText);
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
    throw new Error('Vision model did not return valid JSON.');
  }
  return JSON.parse(cleaned.slice(start, end + 1));
}

/**
 * 1. AUTO-INFER USER IDENTITY, LEANNESS, PROPORTIONS & ANTHROPOMETRIC CM
 * Input: Face Photo + Body Photo(s) + Height + Weight. Zero sliders needed!
 */
export async function analyzeUserBodyAndIdentity({
  facePhotoDataUrl,
  bodyPhotoDataUrl,
  heightCm = 178,
  weightKg = 74,
  savedSecrets = {}
}) {
  const images = [facePhotoDataUrl, bodyPhotoDataUrl].filter(Boolean);
  const fallbackEst = estimateBodyMeasurements({ heightCm, weightKg, build: 'average' });

  const systemPrompt =
    'You are an expert fashion tailor and human anatomy vision analyst. Return ONLY strict valid JSON with no markdown or commentary.';

  const prompt = [
    `Analyze these reference photo(s) of a fashion app user whose height is ${heightCm}cm and weight is ${weightKg}kg.`,
    images.length >= 2
      ? `Image 1 is their face reference; Image 2 is their body reference.`
      : `This photo is their reference image.`,
    `Be strictly faithful and objective to their REAL body in the photos — do NOT idealize, slim down, elongate, or bulk up their build. Describe their true body-fat level, shoulder-to-waist ratio, limb proportions, and natural head-to-body scale for their ${heightCm}cm height.`,
    `Return ONLY a JSON object matching this exact schema:`,
    `{`,
    `  "identitySummary": "concise 1-sentence facial/hair/ethnicity/glasses/skin-tone description for 1-to-1 identity lock",`,
    `  "eyewearAndHair": "exact glasses frame shape, bridge, rim thickness, and material/color (or 'none' if no glasses in Image 1), plus exact hair cut, part, color, and volume from Image 1",`,
    `  "physiqueSummary": "concise 1-2 sentence objective description of their real body build, leanness/fullness, shoulder-to-waist shape, and limb proportions",`,
    `  "upperBodyDetail": "concrete observed deltoid breadth, chest/pectoral fullness, arm muscularity, waist taper, and body-fat look from Image 2 (strictly objective, never biased toward skinny or bulky)",`,
    `  "proportionNotes": "concise note on their real observed head-to-shoulder scale and torso-to-leg balance (or estimated proportionally from height if legs are not visible)",`,
    `  "shortBadge": "3-5 word consumer badge accurately describing their observed build",`,
    `  "inferredBuild": "lean" | "athletic" | "average" | "broad" | "curvy",`,
    `  "legsVisible": true | false,`,
    `  "photoTip": "optional short friendly tip if legs are cropped or lighting is dim, else empty string",`,
    `  "measurements": {`,
    `    "chestCm": number,`,
    `    "shoulderCm": number,`,
    `    "waistCm": number,`,
    `    "hipCm": number,`,
    `    "inseamCm": number`,
    `  }`,
    `}`
  ].join('\n');

  try {
    const parsed = await callVisionJson({ imageDataUrls: images, systemPrompt, prompt, savedSecrets });
    const m = parsed.measurements || {};
    return {
      source: 'vlm',
      identitySummary: String(parsed.identitySummary || '').trim(),
      eyewearAndHair: String(parsed.eyewearAndHair || '').trim(),
      physiqueSummary: String(parsed.physiqueSummary || '').trim(),
      upperBodyDetail: String(parsed.upperBodyDetail || '').trim(),
      proportionNotes: String(parsed.proportionNotes || '').trim(),
      shortBadge: String(parsed.shortBadge || 'Proportions inferred').trim(),
      inferredBuild: ['lean', 'athletic', 'average', 'broad', 'curvy'].includes(parsed.inferredBuild)
        ? parsed.inferredBuild
        : 'average',
      legsVisible: Boolean(parsed.legsVisible),
      photoTip: String(parsed.photoTip || '').trim(),
      measurements: {
        chestCm: clampNum(m.chestCm, fallbackEst.chestCm, 76, 138),
        shoulderCm: clampNum(m.shoulderCm, fallbackEst.shoulderCm, 37, 57),
        waistCm: clampNum(m.waistCm, fallbackEst.waistCm, 60, 125),
        hipCm: clampNum(m.hipCm, fallbackEst.hipCm, 80, 138),
        inseamCm: clampNum(m.inseamCm, fallbackEst.inseamCm, 66, 95)
      },
      analyzedAt: new Date().toISOString()
    };
  } catch (err) {
    return {
      source: 'fallback',
      error: err.message === 'NO_VLM_KEY' ? null : err.message,
      identitySummary: '',
      eyewearAndHair: '',
      physiqueSummary: `Natural ${heightCm}cm, ${weightKg}kg physique matching the user's reference photo without artificial slimming or bulking.`,
      upperBodyDetail: '',
      proportionNotes: `Natural real-world proportions consistent with a ${heightCm}cm, ${weightKg}kg frame.`,
      shortBadge: 'Auto-estimated proportions',
      inferredBuild: 'average',
      legsVisible: false,
      photoTip: '',
      measurements: {
        chestCm: fallbackEst.chestCm,
        shoulderCm: fallbackEst.shoulderCm,
        waistCm: fallbackEst.waistCm,
        hipCm: fallbackEst.hipCm,
        inseamCm: fallbackEst.inseamCm
      },
      analyzedAt: new Date().toISOString()
    };
  }
}

/**
 * 2. AUTO-INFER GARMENT SPEC, CUT/CROP, FABRIC & SIZE CHART FROM 1-2 PHOTOS
 * User just drops a flat-lay or on-model screenshot — zero form typing!
 */
export async function analyzeGarmentFromPhotos({
  productPhotos = [],
  modelPhotos = [],
  savedSecrets = {}
}) {
  const images = [...productPhotos, ...modelPhotos].filter(Boolean).slice(0, 3);

  const systemPrompt =
    'You are an expert technical fashion designer and apparel merchandiser. Return ONLY strict valid JSON with no markdown.';

  const prompt = [
    `Inspect the uploaded clothing photo(s) (may be product flat-lay and/or worn on a model).`,
    `Infer the garment details and its realistic Size M flat-lay/garment measurements in centimeters.`,
    `Pay EXTRA attention to whether the top/jacket is CROPPED (e.g. ending at/above waistband ~52-58cm length), regular (~64-69cm), or elongated/coat (~74-118cm), and whether it is boxy/oversized vs fitted.`,
    `Return ONLY JSON matching this schema:`,
    `{`,
    `  "name": "short stylish product title e.g. Cropped Heavy Boxy Tee",`,
    `  "brand": "detected brand or 'UPLOADED PIECE'",`,
    `  "slot": "top" | "outerwear" | "bottom" | "footwear" | "accessory",`,
    `  "color": "colorway name e.g. Washed Charcoal",`,
    `  "swatch": "#hex6color",`,
    `  "fabric": "estimated fabric weight & material e.g. 340gsm Heavy Cotton Jersey",`,
    `  "intendedCut": "boxy-cropped" | "oversized-cropped" | "relaxed-boxy" | "regular-tailored" | "tailored-athletic" | "wide-baggy" | "relaxed-straight" | "relaxed-tapered",`,
    `  "isVisuallyCropped": true | false,`,
    `  "styleNotes": "1 concise sentence describing silhouette, hem crop position, shoulder drop, drape, and key visual details",`,
    `  "measurementsM": {`,
    `    "chestCm": number (for top/outerwear),`,
    `    "shoulderCm": number (for top/outerwear),`,
    `    "lengthCm": number (for top/outerwear — shoulder-to-hem cm! Cropped tees are ~53-58cm, regular ~67-71cm),`,
    `    "sleeveCm": number (for top/outerwear),`,
    `    "waistCm": number (for bottom),`,
    `    "hipCm": number (for bottom),`,
    `    "inseamCm": number (for bottom),`,
    `    "legOpeningCm": number (for bottom),`,
    `    "riseCm": number (for bottom)`,
    `  }`,
    `}`
  ].join('\n');

  const parsed = await callVisionJson({ imageDataUrls: images, systemPrompt, prompt, savedSecrets });
  const slot = ['top', 'outerwear', 'bottom', 'footwear', 'accessory'].includes(parsed.slot) ? parsed.slot : 'top';
  const m = parsed.measurementsM || {};

  return {
    name: String(parsed.name || 'Uploaded Piece').trim().slice(0, 70),
    brand: String(parsed.brand || 'UPLOADED').trim().slice(0, 40),
    slot,
    color: String(parsed.color || 'Neutral').trim().slice(0, 40),
    swatch: /^#[0-9a-fA-F]{6}$/.test(parsed.swatch || '') ? parsed.swatch : '#2b2d33',
    fabric: String(parsed.fabric || 'Heavyweight Cotton').trim().slice(0, 70),
    intendedCut: String(parsed.intendedCut || (parsed.isVisuallyCropped ? 'boxy-cropped' : 'relaxed-boxy')),
    isVisuallyCropped: Boolean(parsed.isVisuallyCropped),
    styleNotes: String(parsed.styleNotes || 'Inferred automatically from uploaded garment photo.').trim().slice(0, 220),
    measurements:
      slot === 'bottom'
        ? {
            waistCm: clampNum(m.waistCm, 82, 62, 120),
            hipCm: clampNum(m.hipCm, 112, 82, 145),
            inseamCm: clampNum(m.inseamCm, 79, 60, 94),
            legOpeningCm: clampNum(m.legOpeningCm, 26, 15, 38),
            riseCm: clampNum(m.riseCm, 32, 22, 42)
          }
        : slot === 'top' || slot === 'outerwear'
          ? {
              chestCm: clampNum(m.chestCm, 118, 86, 160),
              shoulderCm: clampNum(m.shoulderCm, 51, 38, 66),
              lengthCm: clampNum(m.lengthCm, parsed.isVisuallyCropped ? 56 : 67, 42, 130),
              sleeveCm: clampNum(m.sleeveCm, slot === 'outerwear' ? 62 : 22, 14, 72)
            }
          : {}
  };
}

/**
 * 3. AUTO-INFER OWNED-CLOTHES FIT ANCHOR FROM A SINGLE PHOTO OF THE USER WEARING IT
 * User drops 1 mirror/fit photo — zero ruler or manual input needed!
 */
export async function analyzeOwnedFitAnchor({ photoDataUrl, profile, savedSecrets = {} }) {
  const h = profile?.heightCm || 178;
  const systemPrompt =
    'You are an expert fashion tailor analyzing how a garment fits a specific person. Return ONLY strict valid JSON.';

  const prompt = [
    `This photo shows a ${h}cm tall user wearing a garment they already own.`,
    `Identify the main focal garment (top, outerwear, or bottom), describe visually how it fits on their exact body (hem position relative to waist/belt, tightness/boxiness, shoulder drop, or trouser break), and estimate its garment dimensions in cm calibrated to their ${h}cm height.`,
    `Return ONLY JSON:`,
    `{`,
    `  "label": "short name e.g. Black Heavyweight Tee",`,
    `  "slot": "top" | "outerwear" | "bottom",`,
    `  "fitNote": "1 short concrete visual fit observation e.g. 'Hits 2cm below belt line, slightly boxy chest, soft shoulder drop'",`,
    `  "measurements": {`,
    `    "lengthCm": number (if top/outerwear),`,
    `    "chestCm": number (if top/outerwear),`,
    `    "shoulderCm": number (if top/outerwear),`,
    `    "waistCm": number (if bottom),`,
    `    "inseamCm": number (if bottom),`,
    `    "legOpeningCm": number (if bottom)`,
    `  }`,
    `}`
  ].join('\n');

  const parsed = await callVisionJson({
    imageDataUrls: [photoDataUrl],
    systemPrompt,
    prompt,
    savedSecrets
  });

  const slot = ['top', 'outerwear', 'bottom'].includes(parsed.slot) ? parsed.slot : 'top';
  const m = parsed.measurements || {};

  return {
    label: String(parsed.label || 'My Owned Fit').trim().slice(0, 70),
    slot,
    fitNote: String(parsed.fitNote || '').trim().slice(0, 220),
    measurements:
      slot === 'bottom'
        ? {
            waistCm: clampNum(m.waistCm, profile?.waistCm ? profile.waistCm + 2 : 82, 62, 120),
            inseamCm: clampNum(m.inseamCm, profile?.inseamCm || 78, 60, 94),
            legOpeningCm: clampNum(m.legOpeningCm, 24, 15, 38)
          }
        : {
            lengthCm: clampNum(m.lengthCm, 66, 44, 125),
            chestCm: clampNum(m.chestCm, profile?.chestCm ? profile.chestCm + 16 : 114, 84, 155),
            shoulderCm: clampNum(m.shoulderCm, profile?.shoulderCm ? profile.shoulderCm + 5 : 49, 38, 65)
          }
  };
}

/**
 * 4. AUTO-CRITIQUE DRAFT STUDIO TWIN AGAINST FACE REF (IMAGE 1) AND BODY REF (IMAGE 2)
 * Produces a single surgical refineInstruction when material face, physique, proportion, or studio defects exist.
 */
export async function critiqueStudioTwinDraft({
  facePhotoDataUrl,
  bodyPhotoDataUrl,
  draftTwinDataUrl,
  profile = {},
  savedSecrets = {}
}) {
  if (!facePhotoDataUrl || !bodyPhotoDataUrl || !draftTwinDataUrl) {
    return {
      source: 'fallback',
      needsRefine: false,
      refineInstruction: '',
      defects: []
    };
  }

  const h = profile?.heightCm || 178;
  const w = profile?.weightKg || 74;

  const systemPrompt =
    'You are a strict digital-twin quality auditor for a photorealistic virtual try-on studio. Return ONLY strict valid JSON with no markdown or commentary.';

  const prompt = [
    `Audit [IMAGE 3 · DRAFT STUDIO TWIN] against the real user's reference photos (${h}cm, ${w}kg):`,
    `- [IMAGE 1 · CLEAR FACE REF]: exact facial structure, natural skin texture (no airbrushing/softening), exact glasses frame shape/color/thickness (if worn), and exact hairstyle.`,
    `- [IMAGE 2 · REAL BODY PHYSIQUE REF]: exact shoulder breadth, chest/pectoral fullness, upper-arm musculature, waist taper, and leg proportions.`,
    `- [IMAGE 3 · DRAFT STUDIO TWIN]: candidate full-body studio avatar wearing matte white tee, dark charcoal trousers, white sneakers on a clean light-gray studio backdrop.`,
    `Be strictly objective. Flag specifically if Image 3 rendered the torso leaner, narrower-shouldered, or less muscular than Image 2, or softened facial skin texture / drifted glasses geometry vs Image 1, or has framing/prop artifacts (phone, cap, cropped head/feet).`,
    `Score each dimension 0..5 (5 = near-identical photorealistic fidelity, 4 = minor nitpick, <=3.5 = noticeable discrepancy).`,
    `Write ONE concrete, surgical refineInstruction (max 220 chars) addressing ONLY the largest real visual discrepancies against Image 1 and Image 2 (or empty string if all dimensions are strong).`,
    `Return ONLY JSON matching this schema:`,
    `{`,
    `  "faceScore": number,`,
    `  "physiqueScore": number,`,
    `  "proportionScore": number,`,
    `  "cleanlinessScore": number,`,
    `  "defects": ["short concrete defect 1", "short concrete defect 2"],`,
    `  "refineInstruction": "concise surgical edit instruction <= 220 chars, or empty string"`,
    `}`
  ].join('\n');

  try {
    const parsed = await callVisionJson({
      imageDataUrls: [facePhotoDataUrl, bodyPhotoDataUrl, draftTwinDataUrl],
      systemPrompt,
      prompt,
      savedSecrets
    });

    const faceScore = clampScore(parsed.faceScore, 5);
    const physiqueScore = clampScore(parsed.physiqueScore, 5);
    const proportionScore = clampScore(parsed.proportionScore, 5);
    const cleanlinessScore = clampScore(parsed.cleanlinessScore, 5);
    const defects = Array.isArray(parsed.defects)
      ? parsed.defects
          .map((d) => String(d || '').trim())
          .filter(Boolean)
          .slice(0, 5)
      : [];
    const refineInstruction = String(parsed.refineInstruction || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 220)
      .trim();

    const needsRefine =
      Boolean(refineInstruction) &&
      (faceScore < 3.0 || physiqueScore < 3.0 || proportionScore < 3.0 || cleanlinessScore < 3.0);

    return {
      source: 'vlm',
      faceScore,
      physiqueScore,
      proportionScore,
      cleanlinessScore,
      defects,
      refineInstruction,
      needsRefine,
      critiquedAt: new Date().toISOString()
    };
  } catch (err) {
    return {
      source: 'fallback',
      error: err.message === 'NO_VLM_KEY' ? null : err.message,
      needsRefine: false,
      refineInstruction: '',
      defects: []
    };
  }
}

function clampScore(v, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(Math.max(0, Math.min(5, n)) * 10) / 10;
}

function clampNum(v, fallback, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.round(Math.max(min, Math.min(max, n)) * 10) / 10;
}
