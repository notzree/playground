// Pluggable Multi-Provider Try-On Dispatcher

import { compileTryOnPrompt } from '../sizingEngine.mjs';
import { renderDemoTryOnSvg } from './demoRenderer.mjs';
import { generateWithGemini, generateWithFal, generateWithOpenAI } from './liveProviders.mjs';

export const PROVIDER_CATALOG = [
  {
    id: 'demo',
    name: 'Demo Studio (Instant)',
    tagline: 'Zero-API-key parametric fit silhouette — responds live to cm ease & M vs XL sizing.',
    requiresKey: false,
    models: [
      { id: 'parametric-fit-twin-v1', label: 'Parametric Fit Twin v1 (Free · Instant)' }
    ]
  },
  {
    id: 'gemini',
    name: 'Google Gemini Image',
    tagline: 'Nano Banana / Gemini multi-ref fusion — best for full outfits + editorial scenes.',
    requiresKey: true,
    envVar: 'GEMINI_API_KEY',
    models: [
      { id: 'gemini-2.5-flash-image', label: 'Gemini 2.5 Flash Image (Fast · ~$0.03)' },
      { id: 'gemini-3-pro-image-preview', label: 'Gemini 3 Pro Image (Max Fidelity)' }
    ]
  },
  {
    id: 'fal',
    name: 'fal.ai (FLUX / FASHN)',
    tagline: 'FLUX Kontext Max for full-outfit editorial lookbooks or FASHN v1.6 for strict VTON.',
    requiresKey: true,
    envVar: 'FAL_KEY',
    models: [
      { id: 'fal-ai/flux-pro/kontext/max', label: 'FLUX Kontext Max (Editorial Full Fit)' },
      { id: 'fal-ai/flux-2/edit', label: 'FLUX.2 Edit (Photorealism)' },
      { id: 'fal-ai/fashn/tryon/v1.6', label: 'FASHN v1.6 (Dedicated VTON + Garment Ref)' }
    ]
  },
  {
    id: 'openai',
    name: 'OpenAI GPT Image',
    tagline: 'Top-tier graphic/logo fidelity and structured multi-layer outfit prompts.',
    requiresKey: true,
    envVar: 'OPENAI_API_KEY',
    models: [
      { id: 'gpt-image-1', label: 'GPT Image 1 (Standard)' },
      { id: 'gpt-image-1.5', label: 'GPT Image 1.5 (High Detail)' }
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

export async function runTryOnGeneration({
  pack,
  outfitReport,
  scenePreset,
  userPhotoDataUrl,
  garmentPhotoDataUrl,
  provider = 'demo',
  model,
  savedSecrets = {},
  sizeBadge
}) {
  const startedAt = Date.now();
  const prompt = compileTryOnPrompt({
    pack,
    outfitReport,
    scenePreset,
    hasUserPhoto: Boolean(userPhotoDataUrl)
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
        userPhotoDataUrl,
        garmentPhotoDataUrl,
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
        userPhotoDataUrl,
        garmentPhotoDataUrl,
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
        userPhotoDataUrl,
        model,
        apiKey: keys.openai
      });
    }
  }

  if (!result) {
    const imageDataUrl = renderDemoTryOnSvg({
      pack,
      outfitReport,
      scenePreset,
      userPhotoDataUrl,
      sizeBadge
    });
    result = {
      imageDataUrl,
      provider: 'demo',
      model: 'parametric-fit-twin-v1'
    };
  }

  return {
    ...result,
    requestedProvider: provider,
    fallbackReason,
    prompt,
    durationMs: Date.now() - startedAt
  };
}
