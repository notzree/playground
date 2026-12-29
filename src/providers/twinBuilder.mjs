// Stage-1 Digital Twin Builder:
//  1. Canonical Photorealistic Studio Twin (from Clear Face Ref + Full-Body Ref + Height/Weight)
//     via fal-ai/nano-banana-pro/edit, bytedance/seedream/v5.5/edit, or Google Gemini Image direct.
//  2. High-Fidelity Anatomical 3D Human Body Mesh via Meta SAM 3D Body (fal-ai/sam-3/3d-body, ~$0.02)
//     returning a real MHR .glb mesh + 70 keypoints + side/front reconstruction visualization.
//  3. Optional Textured Photoreal 3D Avatar via Trellis 2 (fal-ai/trellis-2).

import {
  uploadDataUrlToFal,
  fetchUrlAsDataUrl,
  generateWithGemini
} from './liveProviders.mjs';
import { resolveApiKeys } from './index.mjs';

export function compileCanonicalTwinPrompt(profile) {
  const h = profile.heightCm || 178;
  const w = profile.weightKg || 74;
  const ft = Math.floor(h / 30.48);
  const inch = Math.round((h / 2.54) % 12);

  return [
    `Create a pristine, hyper-realistic full-body head-to-toe studio reference photograph of this EXACT person to serve as their clean virtual try-on avatar.`,
    ``,
    `REFERENCE ROLES (STRICTLY FOLLOW BOTH):`,
    `- [IMAGE 1 · FACE & HEAD IDENTITY]: Strictly preserve this exact person's ethnicity, face geometry, eyes, nose, mouth, jawline, ears, skin tone, and hairstyle 1-to-1. Do NOT alter their identity, age, or ethnicity. Remove any cap/hat or phone if present in Image 2.`,
    `- [IMAGE 2 · REAL BODY PHYSIQUE]: Strictly preserve their real body build, shoulder width, chest/torso proportions, arm structure, and physique matching ${h}cm (${ft}'${inch}"), ${w}kg (${profile.build || 'athletic'} build).`,
    ``,
    `STUDIO TWIN DIRECTION:`,
    `- Full head-to-toe shot with entire head, legs, and feet fully visible in frame (small margin above head and below shoes).`,
    `- Natural relaxed upright standing posture facing straight toward the camera, weight evenly balanced, both arms hanging naturally and slightly separated from the torso, empty hands (NO smartphone, NO mirror, NO hat, NO sunglasses).`,
    `- Wearing clean, simple, fitted neutral base studio attire ONLY: a plain fitted white cotton crewneck t-shirt ending cleanly at the natural waistband, fitted dark charcoal slim athletic trousers (or tailored neutral fitted pants), and plain minimal white low-top sneakers.`,
    `- Clean matte light-gray seamless photography studio backdrop, soft even diffused overhead studio lighting, sharp 85mm full-frame DSLR realism, authentic skin texture, zero CGI gloss.`
  ].join('\n');
}

/**
 * Step 1A: Generate the clean, head-to-toe Canonical Photorealistic Studio Twin
 * from Face Photo + Body Photo + Height/Weight.
 */
export async function buildCanonicalStudioTwin({
  profile,
  model = 'fal-ai/nano-banana-pro/edit',
  savedSecrets = {}
}) {
  const faceImg = profile.facePhotoDataUrl;
  const bodyImg = profile.bodyPhotoDataUrl || profile.photoDataUrl;

  if (!faceImg || !bodyImg) {
    throw new Error(
      'Upload BOTH a Clear Face Photo (unobstructed close-up) AND a Full-Body Photo before building your Studio Twin.'
    );
  }

  const keys = resolveApiKeys(savedSecrets);
  const prompt = compileCanonicalTwinPrompt(profile);
  const startedAt = Date.now();

  // Direct Gemini API path
  if (model.startsWith('gemini-')) {
    if (!keys.gemini) {
      throw new Error('Missing GEMINI_API_KEY. Paste it in Twin & AI Settings or select a fal.ai Twin model.');
    }
    const res = await generateWithGemini({
      prompt,
      model,
      apiKey: keys.gemini,
      referenceManifest: [
        { role: 'FACE_IDENTITY', dataUrl: faceImg, description: 'Exact unobstructed face & head identity of the user.' },
        { role: 'BODY_PHYSIQUE', dataUrl: bodyImg, description: 'Exact body build, shoulders, and physique of the user.' }
      ]
    });
    return {
      canonicalTwinDataUrl: res.imageDataUrl,
      canonicalTwinModel: res.model,
      durationMs: Date.now() - startedAt
    };
  }

  // fal.ai path (fal-ai/nano-banana-pro/edit OR bytedance/seedream/v5.5/edit)
  if (!keys.fal) {
    throw new Error('Missing FAL_KEY. Add your fal.ai key in Twin & AI Settings to build your Photoreal Studio Twin.');
  }

  const [faceUrl, bodyUrl] = await Promise.all([
    uploadDataUrlToFal(faceImg, keys.fal, 'twin-face'),
    uploadDataUrlToFal(bodyImg, keys.fal, 'twin-body')
  ]);

  const resolvedModel = model || 'fal-ai/nano-banana-pro/edit';
  const payloadBody = resolvedModel.includes('seedream')
    ? { prompt, image_urls: [faceUrl, bodyUrl], num_images: 1, enable_safety_checker: true }
    : { prompt, image_urls: [faceUrl, bodyUrl], num_images: 1, resolution: '1K' };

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

  const canonicalTwinDataUrl = await fetchUrlAsDataUrl(outUrl);
  return {
    canonicalTwinDataUrl,
    canonicalTwinModel: resolvedModel,
    durationMs: Date.now() - startedAt
  };
}

/**
 * Step 1B: Meta SAM 3D Body (`fal-ai/sam-3/3d-body`, ~$0.02/call)
 * Reconstructs a real high-fidelity anatomical 3D GLB mesh (Momentum Human Rig) + 70 keypoints
 * from the user's Canonical Studio Twin (or full-body photo).
 */
export async function buildSam3DBodyMesh({ sourceImageDataUrl, savedSecrets = {} }) {
  if (!sourceImageDataUrl) {
    throw new Error('Upload a Full-Body Photo (or build your Studio Twin) first to run Meta SAM 3D Body.');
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

  return {
    model: 'fal-ai/sam-3/3d-body',
    glbUrl,
    plyUrl,
    visualizationUrl: vizRemoteUrl,
    visualizationDataUrl,
    keypointsCount,
    durationMs: Date.now() - startedAt,
    createdAt: new Date().toISOString()
  };
}

/**
 * Optional Step 1C: Full-color textured PBR 3D Avatar via Trellis 2 (`fal-ai/trellis-2`)
 */
export async function buildTextured3DAvatar({ sourceImageDataUrl, savedSecrets = {} }) {
  if (!sourceImageDataUrl) {
    throw new Error('Build your Canonical Studio Twin first to generate a textured 3D avatar.');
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
    body: JSON.stringify({
      image_url: imageUrl
    }),
    signal: AbortSignal.timeout(180_000)
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg = data?.detail || data?.message || data?.error || `Trellis 2 returned HTTP ${response.status}`;
    throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }

  const glbUrl = data?.model_mesh?.url || data?.model_glb?.url || data?.glb?.url || null;
  if (!glbUrl) {
    throw new Error('Trellis 2 returned no GLB mesh URL.');
  }

  return {
    model: 'fal-ai/trellis-2',
    glbUrl,
    durationMs: Date.now() - startedAt,
    createdAt: new Date().toISOString()
  };
}
