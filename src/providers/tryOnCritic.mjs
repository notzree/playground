import { uploadDataUrlToFal } from './liveProviders.mjs';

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

function extractJsonObject(text = '') {
  const cleaned = String(text)
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Try-on critic did not return valid JSON.');
  }
  return JSON.parse(cleaned.slice(start, end + 1));
}

function clampScore(v, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(Math.max(0, Math.min(5, n)) * 10) / 10;
}

function buildConciseOutfitSpec(outfitReport) {
  if (!outfitReport || typeof outfitReport !== 'object') {
    return 'No structured outfit report provided.';
  }
  const p = outfitReport.profileSummary || {};
  const lines = [];
  if (p.heightCm || p.weightKg) {
    lines.push(`Subject frame: ${p.heightCm || '?'}cm, ${p.weightKg || '?'}kg, ${p.build || 'average'} build.`);
  }

  for (const [slot, r] of Object.entries(outfitReport.slots || {})) {
    const g = r.garment || {};
    const d = r.deltas || {};
    const parts = [`${slot.toUpperCase()}: ${g.brand ? `${g.brand} ` : ''}"${g.name || slot}" (${g.color || 'unspecified color'}, Size ${r.selectedSize || 'M'})`];
    if (r.isCropped) {
      parts.push(
        `CROPPED menswear boxy hem (${d.garmentLengthCm}cm, ${d.hemDeltaFromWaistCm}cm vs waist; crisp horizontal hem right at top edge of high-rise trouser waistband/belt, ZERO bare belly/midriff skin gap)`
      );
    } else if (d.hemDeltaFromWaistCm != null) {
      const sign = d.hemDeltaFromWaistCm >= 0 ? '+' : '';
      parts.push(`length ${d.garmentLengthCm}cm (${sign}${d.hemDeltaFromWaistCm}cm vs waist/belt)`);
    }
    if (d.chestEaseCm != null) {
      const sign = d.chestEaseCm >= 0 ? '+' : '';
      parts.push(`chest ease ${sign}${d.chestEaseCm}cm`);
    }
    if (d.shoulderDropPerSideCm != null && d.shoulderDropPerSideCm >= 3) {
      parts.push(`shoulder drop +${d.shoulderDropPerSideCm}cm/side`);
    }
    if (d.inseamDeltaCm != null) {
      const sign = d.inseamDeltaCm >= 0 ? '+' : '';
      parts.push(`inseam break ${sign}${d.inseamDeltaCm}cm`);
    }
    lines.push(`- ${parts.join(' | ')}`);
  }

  const disabled = outfitReport.disabledSlots || [];
  if (disabled.length) {
    lines.push(`- DISABLED / MUST NOT APPEAR: ${disabled.join(', ')}`);
  }

  return lines.join('\n');
}

export async function critiqueTryOnRender({
  facePhotoDataUrl,
  twinOrBodyDataUrl,
  draftTryOnDataUrl,
  outfitReport,
  savedSecrets = {}
} = {}) {
  const falKey = savedSecrets?.falApiKey || process.env.FAL_KEY || '';
  if (!falKey || !facePhotoDataUrl || !draftTryOnDataUrl) {
    return {
      source: 'fallback',
      needsRepair: false,
      repairInstruction: '',
      defects: []
    };
  }

  const hasTwinOrBody = Boolean(twinOrBodyDataUrl);
  const images = hasTwinOrBody
    ? [facePhotoDataUrl, twinOrBodyDataUrl, draftTryOnDataUrl]
    : [facePhotoDataUrl, draftTryOnDataUrl];
  const draftIdx = images.length;

  const hasCroppedTop = Object.values(outfitReport?.slots || {}).some(
    (r) => (r.slot === 'top' || r.slot === 'outerwear') && r.isCropped
  );

  const systemPrompt =
    'You are a strict virtual try-on quality auditor for photorealistic fashion photography. Return ONLY strict valid JSON with no markdown or commentary.';

  const prompt = [
    `Audit [IMAGE ${draftIdx} · DRAFT TRY-ON RENDER] against the user references and target outfit spec.`,
    `- [IMAGE 1 · EXACT USER FACE REF]: check facial identity, ethnicity, glasses, hair, and authentic skin texture.`,
    ...(hasTwinOrBody
      ? [`- [IMAGE 2 · CANONICAL STUDIO TWIN / BODY REF]: check real body proportions and verify base studio clothes were fully replaced.`]
      : []),
    `- [IMAGE ${draftIdx} · DRAFT TRY-ON RENDER]: candidate 2:3 full-body try-on photograph.`,
    ``,
    `TARGET OUTFIT SPEC:`,
    buildConciseOutfitSpec(outfitReport),
    ``,
    `Check strictly for real defects:`,
    `1. identityScore (0..5): face drift, wrong glasses/hair, or plastic airbrushed skin vs Image 1.`,
    `2. compositionScore (0..5): cropped head/feet, missing configured garment, leftover base clothes, or unwanted disabled slot rendered.`,
    `3. sizingScore (0..5): wrong garment length/volume vs spec — e.g. cropped tee left too long covering waistband; elongated oversized parka/coat shortened into a short jacket; rolled trouser cuffs when full-length is specified.`,
    `4. realismScore (0..5): natural fabric folds, lighting, hands, and DSLR realism.`,
    ...(hasCroppedTop
      ? [
          `5. BINARY CROP CHECK (croppedWaistbandExposed): A top in the spec is explicitly CROPPED. Look directly at the trouser waistband/belt line in Image ${draftIdx}. Set "croppedWaistbandExposed": true ONLY if the trouser waistband/belt is clearly visible and uncovered below the top's bottom hem; set false if the shirt hangs down covering the waistband.`
        ]
      : []),
    `Write ONE concrete surgical repairInstruction (max 240 chars) fixing ONLY the biggest real defects (empty string if scores are strong and no crop miss occurred).`,
    `Return ONLY JSON matching this exact schema:`,
    `{`,
    `  "identityScore": number,`,
    `  "compositionScore": number,`,
    `  "sizingScore": number,`,
    `  "realismScore": number,`,
    `  "croppedWaistbandExposed": true | false | null,`,
    `  "defects": ["concise concrete defect"],`,
    `  "repairInstruction": "concise surgical edit instruction <= 240 chars, or empty string"`,
    `}`
  ].join('\n');

  try {
    const urls = await Promise.all(
      images.map((img, i) => uploadDataUrlToFal(img, falKey, `tryon-critic-${i}`))
    );

    let rawText = '';
    let lastError = null;
    for (const model of FAL_VISION_MODELS) {
      const res = await fetch('https://fal.run/openrouter/router/vision', {
        method: 'POST',
        headers: {
          Authorization: `Key ${falKey}`,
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

    const parsed = extractJsonObject(rawText);
    const identityScore = clampScore(parsed.identityScore, 5);
    const compositionScore = clampScore(parsed.compositionScore, 5);
    const sizingScore = clampScore(parsed.sizingScore, 5);
    const realismScore = clampScore(parsed.realismScore, 5);
    const defects = Array.isArray(parsed.defects)
      ? parsed.defects
          .map((d) => String(d || '').trim())
          .filter(Boolean)
          .slice(0, 5)
      : [];
    const croppedWaistbandExposed =
      typeof parsed.croppedWaistbandExposed === 'boolean' ? parsed.croppedWaistbandExposed : null;
    const cropGateFailed = hasCroppedTop && croppedWaistbandExposed === false;

    let repairInstruction = String(parsed.repairInstruction || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 240)
      .trim();

    if (cropGateFailed && !repairInstruction) {
      repairInstruction =
        'Lift and shorten the cropped top hem upward by 6-8cm so the trouser waistband, belt, and front button/fly sit cleanly visible below the crisp horizontal boxy hem; keep face, trousers, footwear, and lighting identical.';
    }

    const needsRepair =
      cropGateFailed ||
      (Boolean(repairInstruction) &&
        (sizingScore < 3.0 || compositionScore < 3.0 || identityScore < 3.0));

    return {
      source: 'vlm',
      identityScore,
      compositionScore,
      sizingScore,
      realismScore,
      croppedWaistbandExposed,
      cropGateFailed,
      defects,
      repairInstruction,
      needsRepair
    };
  } catch (err) {
    return {
      source: 'fallback',
      error: err?.message || 'Try-on critique failed',
      needsRepair: false,
      repairInstruction: '',
      defects: []
    };
  }
}

export function compileTryOnRepairPrompt({ repairInstruction, outfitReport, hasTwinRef = false } = {}) {
  const instruction = String(repairInstruction || '').trim();
  const specBlock = outfitReport ? buildConciseOutfitSpec(outfitReport) : '';

  return [
    `Perform a surgical edit on [IMAGE 1 · DRAFT TRY-ON TO REPAIR] to apply ONLY this fix: "${instruction}".`,
    ``,
    `REFERENCE ROLES:`,
    `- [IMAGE 1 · DRAFT TRY-ON TO REPAIR]: base full-body photograph to surgically repair. Keep its exact scene background, lighting, camera angle, pose, and every garment that is already accurate.`,
    `- [IMAGE 2 · EXACT USER FACE REF]: strictly preserve exact facial identity, ethnicity, glasses (if worn), hairstyle, and authentic natural skin texture (no airbrushing or face drift).`,
    ...(hasTwinRef
      ? [
          `- [IMAGE 3 · CANONICAL STUDIO TWIN]: preserve the user's true body build and head-to-toe proportions without slimming, elongating, or distorting their frame.`
        ]
      : []),
    ...(specBlock ? [``, `TARGET OUTFIT GEOMETRY REFERENCE:`, specBlock] : []),
    ``,
    `STRICT SURGICAL REPAIR RULES:`,
    `- Apply ONLY the targeted repair ("${instruction}") — DO NOT re-style or replace garments that already match the outfit spec.`,
    `- Strictly preserve facial identity, authentic skin texture, lighting, background, full head-to-toe 2:3 framing, and photorealistic fabric drape.`
  ].join('\n');
}
