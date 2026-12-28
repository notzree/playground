// Live Frontier AI Image Generation Providers (Zero-dependency Node 22 fetch)
// Supports:
//  1. Google Gemini Image (Nano Banana / gemini-2.5-flash-image / gemini-3-pro-image-preview)
//  2. fal.ai (FLUX.2 / FLUX Kontext Max / FASHN v1.6)
//  3. OpenAI (GPT Image 1 / 1.5)

function parseDataUrl(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
}

/**
 * 1. Google Gemini Image API (Nano Banana / Gemini Image)
 */
export async function generateWithGemini({ prompt, userPhotoDataUrl, garmentPhotoDataUrl, model, apiKey }) {
  if (!apiKey) {
    throw new Error('Missing GEMINI_API_KEY. Add it in Settings or .env to use Google Gemini Image.');
  }
  const resolvedModel = model || 'gemini-2.5-flash-image';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(resolvedModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const parts = [];
  const userImg = parseDataUrl(userPhotoDataUrl);
  if (userImg) {
    parts.push({ inlineData: { mimeType: userImg.mimeType, data: userImg.base64 } });
  }
  const garmentImg = parseDataUrl(garmentPhotoDataUrl);
  if (garmentImg) {
    parts.push({ inlineData: { mimeType: garmentImg.mimeType, data: garmentImg.base64 } });
  }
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
    signal: AbortSignal.timeout(90_000)
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg = payload?.error?.message || `Gemini API returned HTTP ${response.status}`;
    throw new Error(msg);
  }

  const candidates = payload?.candidates || [];
  for (const cand of candidates) {
    for (const part of cand?.content?.parts || []) {
      const inline = part.inlineData || part.inline_data;
      if (inline?.data) {
        const mime = inline.mimeType || inline.mime_type || 'image/png';
        return {
          imageDataUrl: `data:${mime};base64,${inline.data}`,
          provider: 'gemini',
          model: resolvedModel
        };
      }
    }
  }

  throw new Error('Gemini responded without an image part. Check that your selected model supports image output.');
}

/**
 * 2. fal.ai (FLUX Kontext / FLUX.2 / FASHN v1.6)
 */
export async function generateWithFal({ prompt, userPhotoDataUrl, garmentPhotoDataUrl, model, apiKey }) {
  if (!apiKey) {
    throw new Error('Missing FAL_KEY. Add it in Settings or .env to use fal.ai (FLUX / FASHN).');
  }

  let resolvedModel = model || 'fal-ai/flux-pro/kontext/max';
  let body;

  if (resolvedModel.includes('fashn')) {
    if (!userPhotoDataUrl) {
      throw new Error('FASHN v1.6 requires your body photo in Profile. Upload a photo or switch to FLUX Kontext.');
    }
    if (!garmentPhotoDataUrl) {
      throw new Error('FASHN v1.6 requires a custom garment flat-lay photo upload in Fit Studio. For full-pack text+body generation, choose FLUX Kontext or Gemini Image.');
    }
    body = {
      model_image: userPhotoDataUrl,
      garment_image: garmentPhotoDataUrl,
      category: 'auto',
      mode: 'quality'
    };
  } else if (userPhotoDataUrl) {
    body = {
      prompt,
      image_url: userPhotoDataUrl,
      aspect_ratio: '3:4',
      output_format: 'jpeg'
    };
  } else {
    // Text-to-image fallback when user hasn't uploaded a reference photo yet
    if (resolvedModel.includes('kontext') || resolvedModel.includes('/edit')) {
      resolvedModel = 'fal-ai/flux-pro/v1.1';
    }
    body = {
      prompt,
      image_size: 'portrait_4_3',
      output_format: 'jpeg'
    };
  }

  const endpoint = `https://fal.run/${resolvedModel}`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Key ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000)
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg = payload?.detail || payload?.message || payload?.error || `fal.ai returned HTTP ${response.status}`;
    throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }

  const remoteUrl = payload?.images?.[0]?.url || payload?.image?.url || payload?.output?.[0]?.url;
  if (!remoteUrl) {
    throw new Error('fal.ai returned no image URL.');
  }

  const imageDataUrl = await fetchUrlAsDataUrl(remoteUrl);
  return {
    imageDataUrl,
    provider: 'fal',
    model: resolvedModel
  };
}

/**
 * 3. OpenAI GPT Image (gpt-image-1 / gpt-image-1.5)
 */
export async function generateWithOpenAI({ prompt, userPhotoDataUrl, model, apiKey }) {
  if (!apiKey) {
    throw new Error('Missing OPENAI_API_KEY. Add it in Settings or .env to use OpenAI GPT Image.');
  }

  const resolvedModel = model || 'gpt-image-1';
  const userImg = parseDataUrl(userPhotoDataUrl);
  let response;

  if (userImg) {
    const form = new FormData();
    const bytes = Buffer.from(userImg.base64, 'base64');
    const ext = userImg.mimeType.includes('png') ? 'png' : 'jpg';
    form.append('model', resolvedModel);
    form.append('prompt', prompt);
    form.append('size', '1024x1536');
    form.append('image', new Blob([bytes], { type: userImg.mimeType }), `user.${ext}`);

    response = await fetch('https://api.openai.com/v1/images/edits', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(120_000)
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
      signal: AbortSignal.timeout(120_000)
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
      model: resolvedModel
    };
  }
  if (item?.url) {
    const imageDataUrl = await fetchUrlAsDataUrl(item.url);
    return { imageDataUrl, provider: 'openai', model: resolvedModel };
  }

  throw new Error('OpenAI returned no image payload.');
}

async function fetchUrlAsDataUrl(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Failed to fetch generated image (${res.status})`);
  const mime = res.headers.get('content-type') || 'image/jpeg';
  const buf = Buffer.from(await res.arrayBuffer());
  return `data:${mime.split(';')[0]};base64,${buf.toString('base64')}`;
}
