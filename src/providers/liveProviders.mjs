// Live Frontier AI Image Generation Providers (Zero-dependency Node 22 fetch)
// Supports:
//  - fal.ai: Nano Banana Pro Edit, Seedream 5.5 Edit, Kling Kolors VTON, FASHN v1.6, FLUX Kontext Multi, FLUX Depth, FLUX.2 Edit
//  - Google Gemini Image API direct
//  - OpenAI GPT Image API direct (multi-image `image[]` edits)

import { createHash } from 'node:crypto';

export function parseDataUrl(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
}

// In-memory cache so identical reference images aren't re-uploaded to fal-cdn-v3 on every click
const falUploadCache = new Map();

/**
 * Upload a local base64 PNG/JPEG data URL to fal.ai's CDN (fal-cdn-v3)
 * and return a real HTTPS file_url usable by all fal.ai endpoints.
 */
export async function uploadDataUrlToFal(dataUrl, apiKey, label = 'ref') {
  if (!dataUrl) return null;
  if (/^https?:\/\//i.test(dataUrl)) return dataUrl;

  const parsed = parseDataUrl(dataUrl);
  if (!parsed) throw new Error(`Invalid image data URL for ${label}`);

  const digest = createHash('sha256').update(parsed.base64).digest('hex').slice(0, 20);
  const cacheKey = `${digest}:${parsed.mimeType}`;
  if (falUploadCache.has(cacheKey)) {
    return falUploadCache.get(cacheKey);
  }

  const ext = parsed.mimeType.includes('png') ? 'png' : parsed.mimeType.includes('webp') ? 'webp' : 'jpg';
  const fileName = `fitdrop-${label}-${digest.slice(0, 8)}.${ext}`;

  const initRes = await fetch('https://rest.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3', {
    method: 'POST',
    headers: {
      Authorization: `Key ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      file_name: fileName,
      content_type: parsed.mimeType
    }),
    signal: AbortSignal.timeout(25_000)
  });

  if (!initRes.ok) {
    const txt = await initRes.text().catch(() => '');
    throw new Error(`fal.ai storage initiate failed (${initRes.status}): ${txt.slice(0, 180)}`);
  }

  const { upload_url, file_url } = await initRes.json();
  if (!upload_url || !file_url) {
    throw new Error('fal.ai storage initiate did not return upload_url/file_url.');
  }

  const bytes = Buffer.from(parsed.base64, 'base64');
  const putRes = await fetch(upload_url, {
    method: 'PUT',
    headers: { 'Content-Type': parsed.mimeType },
    body: bytes,
    signal: AbortSignal.timeout(45_000)
  });

  if (!putRes.ok) {
    throw new Error(`fal.ai storage PUT failed (${putRes.status})`);
  }

  falUploadCache.set(cacheKey, file_url);
  if (falUploadCache.size > 80) {
    const firstKey = falUploadCache.keys().next().value;
    falUploadCache.delete(firstKey);
  }
  return file_url;
}

export async function fetchUrlAsDataUrl(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(45_000) });
  if (!res.ok) throw new Error(`Failed to fetch generated image (${res.status})`);
  const mime = res.headers.get('content-type') || 'image/jpeg';
  const buf = Buffer.from(await res.arrayBuffer());
  return `data:${mime.split(';')[0]};base64,${buf.toString('base64')}`;
}

/**
 * 1. Google Gemini Image API Direct (Gemini 3 Pro Image / Gemini 2.5 Flash Image)
 */
export async function generateWithGemini({ prompt, referenceManifest = [], model, apiKey }) {
  if (!apiKey) {
    throw new Error('Missing GEMINI_API_KEY. Add it in Twin & AI Settings or .env to use Google Gemini Image.');
  }
  const resolvedModel = model || 'gemini-3-pro-image-preview';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(resolvedModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const maxRefs = resolvedModel.includes('3-pro') ? 10 : 4;
  const selectedRefs = referenceManifest.slice(0, maxRefs);

  const parts = [];
  selectedRefs.forEach((ref, idx) => {
    const parsed = parseDataUrl(ref.dataUrl);
    if (!parsed) return;
    parts.push({ text: `[IMAGE ${idx + 1} · ${ref.role}]: ${ref.description}` });
    parts.push({ inlineData: { mimeType: parsed.mimeType, data: parsed.base64 } });
  });
  parts.push({ text: prompt });

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: {
        responseModalities: ['TEXT', 'IMAGE']
      }
    }),
    signal: AbortSignal.timeout(110_000)
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg = payload?.error?.message || `Gemini API returned HTTP ${response.status}`;
    throw new Error(msg);
  }

  for (const cand of payload?.candidates || []) {
    for (const part of cand?.content?.parts || []) {
      const inline = part.inlineData || part.inline_data;
      if (inline?.data) {
        const mime = inline.mimeType || inline.mime_type || 'image/png';
        return {
          imageDataUrl: `data:${mime};base64,${inline.data}`,
          provider: 'gemini',
          model: resolvedModel,
          refsUsed: selectedRefs.length
        };
      }
    }
  }

  throw new Error('Gemini responded without an image part. Verify the selected model supports image output.');
}

/**
 * 2. fal.ai Unified Multi-Model Dispatcher:
 *   - fal-ai/nano-banana-pro/edit (Gemini 3 Pro Image on fal.ai — up to 14 refs, BEST face lock!)
 *   - bytedance/seedream/v5.5/edit (Seedream 5.5 — up to 14 refs, elite outfit swaps!)
 *   - fal-ai/kling/v1-5/kolors-virtual-try-on (Strict single-garment VTON onto Canonical Studio Twin)
 *   - fal-ai/fashn/tryon/v1.6 (Strict single-garment VTON onto Canonical Studio Twin)
 *   - fal-ai/flux-pro/kontext/max/multi & fal-ai/flux-2/edit
 *   - fal-ai/flux-pro/v1/depth (Strict 3D depth map lock)
 */
export async function generateWithFal({
  prompt,
  referenceManifest = [],
  depthMapPngDataUrl = null,
  model,
  apiKey
}) {
  if (!apiKey) {
    throw new Error('Missing FAL_KEY. Add it in Twin & AI Settings or .env to use fal.ai.');
  }

  let resolvedModel = model || 'bytedance/seedream/v5.5/edit';
  let body;
  let refsUsed = 0;

  const twinOrBodyRef =
    referenceManifest.find((r) => r.role === 'CANONICAL_TWIN') ||
    referenceManifest.find((r) => r.role === 'USER_BODY');
  const garmentRef =
    referenceManifest.find((r) => r.role === 'GARMENT_PRODUCT') ||
    referenceManifest.find((r) => r.role === 'GARMENT_ON_MODEL');

  // A. Dedicated VTON: Kling Kolors v1.5
  if (resolvedModel.includes('kolors-virtual-try-on')) {
    if (!twinOrBodyRef) {
      throw new Error('Kling Kolors VTON requires a Studio Twin or Full-Body Photo in Twin & AI.');
    }
    if (!garmentRef) {
      throw new Error('Kling Kolors VTON requires a garment flat-lay or on-model photo attached to the active piece in Fit Studio.');
    }
    const [humanUrl, garmentUrl] = await Promise.all([
      uploadDataUrlToFal(twinOrBodyRef.dataUrl, apiKey, 'human'),
      uploadDataUrlToFal(garmentRef.dataUrl, apiKey, 'garment')
    ]);
    refsUsed = 2;
    body = {
      human_image_url: humanUrl,
      garment_image_url: garmentUrl
    };
  }
  // B. Dedicated VTON: FASHN v1.6
  else if (resolvedModel.includes('fashn')) {
    if (!twinOrBodyRef) {
      throw new Error('FASHN v1.6 requires a Studio Twin or Full-Body Photo in Twin & AI.');
    }
    if (!garmentRef) {
      throw new Error('FASHN v1.6 requires a garment flat-lay or on-model photo attached to the active piece in Fit Studio.');
    }
    const [modelUrl, garmentUrl] = await Promise.all([
      uploadDataUrlToFal(twinOrBodyRef.dataUrl, apiKey, 'model'),
      uploadDataUrlToFal(garmentRef.dataUrl, apiKey, 'garment')
    ]);
    refsUsed = 2;
    body = {
      model_image: modelUrl,
      garment_image: garmentUrl,
      category: 'auto',
      mode: 'quality'
    };
  }
  // C. Google Nano Banana Pro Edit on fal.ai (up to 14 multi-image refs!)
  else if (resolvedModel.includes('nano-banana')) {
    const selected = referenceManifest.slice(0, 10);
    if (!selected.length) {
      throw new Error('Upload your Face + Body photo (or build your Studio Twin) before running Nano Banana Pro Edit.');
    }
    const urls = await Promise.all(selected.map((r, i) => uploadDataUrlToFal(r.dataUrl, apiKey, `nb${i}`)));
    refsUsed = urls.length;
    body = {
      prompt,
      image_urls: urls,
      num_images: 1,
      aspect_ratio: '2:3',
      resolution: '1K'
    };
  }
  // D. ByteDance Seedream Edit on fal.ai (up to 14 multi-image refs!)
  else if (resolvedModel.includes('seedream')) {
    const selected = referenceManifest.slice(0, 10);
    if (!selected.length) {
      throw new Error('Upload your Face + Body photo (or build your Studio Twin) before running Seedream Edit.');
    }
    const urls = await Promise.all(selected.map((r, i) => uploadDataUrlToFal(r.dataUrl, apiKey, `sd${i}`)));
    refsUsed = urls.length;
    body = {
      prompt,
      image_urls: urls,
      num_images: 1,
      enable_safety_checker: true
    };
  }
  // E. FLUX Depth ControlNet
  else if (resolvedModel.includes('depth')) {
    if (!depthMapPngDataUrl) {
      throw new Error('FLUX Depth requires the 3D Depth Map. Enable 3D Guide in Fit Studio or switch to Nano Banana Pro.');
    }
    const depthUrl = await uploadDataUrlToFal(depthMapPngDataUrl, apiKey, 'depth3d');
    refsUsed = 1;
    body = {
      prompt,
      control_image_url: depthUrl,
      guidance_scale: 3.5,
      num_inference_steps: 28,
      output_format: 'jpeg'
    };
  }
  // F. FLUX Kontext Max Multi / FLUX.2 Edit
  else if (resolvedModel.includes('kontext/max/multi') || resolvedModel.includes('flux-2/edit')) {
    const selected = referenceManifest.slice(0, 4);
    if (selected.length === 0) {
      resolvedModel = 'fal-ai/flux-pro/v1.1';
      body = { prompt, image_size: 'portrait_4_3', output_format: 'jpeg' };
    } else if (selected.length === 1 && resolvedModel.includes('kontext/max/multi')) {
      resolvedModel = 'fal-ai/flux-pro/kontext/max';
      const url = await uploadDataUrlToFal(selected[0].dataUrl, apiKey, 'ref0');
      refsUsed = 1;
      body = { prompt, image_url: url, aspect_ratio: '3:4', output_format: 'jpeg' };
    } else {
      const urls = await Promise.all(selected.map((r, i) => uploadDataUrlToFal(r.dataUrl, apiKey, `ref${i}`)));
      refsUsed = urls.length;
      body = {
        prompt,
        image_urls: urls,
        guidance_scale: 3.5,
        output_format: 'jpeg'
      };
    }
  } else if (twinOrBodyRef || referenceManifest[0]) {
    const primary = twinOrBodyRef || referenceManifest[0];
    const url = await uploadDataUrlToFal(primary.dataUrl, apiKey, 'primary');
    refsUsed = 1;
    body = {
      prompt,
      image_url: url,
      aspect_ratio: '3:4',
      output_format: 'jpeg'
    };
  } else {
    resolvedModel = 'fal-ai/flux-pro/v1.1';
    body = { prompt, image_size: 'portrait_4_3', output_format: 'jpeg' };
  }

  const endpoint = `https://fal.run/${resolvedModel}`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Key ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(150_000)
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg = payload?.detail || payload?.message || payload?.error || `fal.ai (${resolvedModel}) returned HTTP ${response.status}`;
    throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }

  const remoteUrl = payload?.images?.[0]?.url || payload?.image?.url || payload?.output?.[0]?.url;
  if (!remoteUrl) {
    throw new Error(`fal.ai (${resolvedModel}) returned no image URL.`);
  }

  const imageDataUrl = await fetchUrlAsDataUrl(remoteUrl);
  return {
    imageDataUrl,
    provider: 'fal',
    model: resolvedModel,
    refsUsed
  };
}

/**
 * 3. OpenAI GPT Image (gpt-image-1.5 / gpt-image-1)
 */
export async function generateWithOpenAI({ prompt, referenceManifest = [], model, apiKey }) {
  if (!apiKey) {
    throw new Error('Missing OPENAI_API_KEY. Add it in Twin & AI Settings or .env to use OpenAI GPT Image.');
  }

  const resolvedModel = model || 'gpt-image-1.5';
  const selected = referenceManifest.slice(0, 6).filter((r) => parseDataUrl(r.dataUrl));
  let response;

  if (selected.length > 0) {
    const form = new FormData();
    form.append('model', resolvedModel);
    form.append('prompt', prompt);
    form.append('size', '1024x1536');

    selected.forEach((ref, idx) => {
      const parsed = parseDataUrl(ref.dataUrl);
      const bytes = Buffer.from(parsed.base64, 'base64');
      const ext = parsed.mimeType.includes('png') ? 'png' : 'jpg';
      const fieldName = selected.length > 1 ? 'image[]' : 'image';
      form.append(fieldName, new Blob([bytes], { type: parsed.mimeType }), `ref-${idx + 1}.${ext}`);
    });

    response = await fetch('https://api.openai.com/v1/images/edits', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(130_000)
    });
  } else {
    response = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: resolvedModel,
        prompt,
        size: '1024x1536'
      }),
      signal: AbortSignal.timeout(130_000)
    });
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg = payload?.error?.message || `OpenAI Images API returned HTTP ${response.status}`;
    throw new Error(msg);
  }

  const item = payload?.data?.[0];
  if (item?.b64_json) {
    return {
      imageDataUrl: `data:image/png;base64,${item.b64_json}`,
      provider: 'openai',
      model: resolvedModel,
      refsUsed: selected.length
    };
  }
  if (item?.url) {
    const imageDataUrl = await fetchUrlAsDataUrl(item.url);
    return { imageDataUrl, provider: 'openai', model: resolvedModel, refsUsed: selected.length };
  }

  throw new Error('OpenAI returned no image payload.');
}
