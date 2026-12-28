// Zero-dependency Node 22 HTTP server for FITDROP v1 MVP
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import {
  WEEKLY_PACKS,
  GARMENTS,
  SCENE_PRESETS,
  SIZES,
  SHOE_SIZES,
  getPackById,
  getDefaultPackConfig
} from './catalog.mjs';
import { evaluateOutfit, estimateBodyMeasurements } from './sizingEngine.mjs';
import { getProviderStatuses, runTryOnGeneration } from './providers/index.mjs';
import { FitDropStore } from './store.mjs';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

const MAX_BODY_BYTES = 12 * 1024 * 1024; // 12MB to comfortably allow base64 phone photos

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      throw Object.assign(new Error('Request payload too large (max 12MB).'), { statusCode: 413 });
    }
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  const text = Buffer.concat(chunks).toString('utf8');
  try {
    return JSON.parse(text);
  } catch {
    throw Object.assign(new Error('Invalid JSON payload.'), { statusCode: 400 });
  }
}

export function createAppServer({ publicDir, dataDir }) {
  const store = new FitDropStore(dataDir);
  const resolvedPublicDir = resolve(publicDir);

  function buildEnrichedPacks() {
    const profile = store.getProfile();
    return WEEKLY_PACKS.map((pack) => {
      const defaults = getDefaultPackConfig(pack.id);
      const evaluation = evaluateOutfit(pack, defaults, {}, profile);
      const social = store.state.packSocial[pack.id] || { cop: 0, drop: 0, saved: false, userVote: null, comments: [] };
      return {
        ...pack,
        defaultItems: defaults,
        recommendedSizes: evaluation.resolvedSizes,
        totalPrice: evaluation.totalPrice,
        bundlePrice: evaluation.bundlePrice,
        overallFitScore: evaluation.overallFitScore,
        social
      };
    });
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname;
      const method = req.method || 'GET';

      // === API ROUTES ===
      if (pathname === '/api/health' && method === 'GET') {
        return sendJson(res, 200, { ok: true, service: 'fitdrop-mvp', time: new Date().toISOString() });
      }

      if (pathname === '/api/bootstrap' && method === 'GET') {
        const profile = store.getProfile();
        return sendJson(res, 200, {
          dropEndsAt: new Date(Date.now() + 1000 * 60 * 60 * 114).toISOString(),
          sizes: SIZES,
          shoeSizes: SHOE_SIZES,
          scenePresets: SCENE_PRESETS,
          garments: GARMENTS,
          packs: buildEnrichedPacks(),
          profile,
          feedPosts: store.state.feedPosts,
          renders: store.state.renders,
          providerStatus: getProviderStatuses(store.state.providerSettings, store.secrets)
        });
      }

      if (pathname === '/api/profile' && method === 'PUT') {
        const body = await readJsonBody(req);
        if (body.photoDataUrl && typeof body.photoDataUrl === 'string' && !body.photoDataUrl.startsWith('data:image/')) {
          return sendJson(res, 400, { error: 'photoDataUrl must be a valid image data URL.' });
        }
        const profile = store.updateProfile(body);
        return sendJson(res, 200, { profile, packs: buildEnrichedPacks() });
      }

      if (pathname === '/api/profile/estimate' && method === 'POST') {
        const body = await readJsonBody(req);
        return sendJson(res, 200, { measurements: estimateBodyMeasurements(body) });
      }

      if (pathname === '/api/sizing/evaluate' && method === 'POST') {
        const body = await readJsonBody(req);
        const pack = getPackById(body.packId);
        const items = body.configuredItems || getDefaultPackConfig(pack.id);
        const sizes = body.sizes || {};
        const profile = body.profileOverride ? { ...store.getProfile(), ...body.profileOverride } : store.getProfile();
        const evaluation = evaluateOutfit(pack, items, sizes, profile);
        return sendJson(res, 200, { evaluation });
      }

      if (pathname === '/api/tryon/generate' && method === 'POST') {
        const body = await readJsonBody(req);
        const pack = getPackById(body.packId);
        const items = body.configuredItems || getDefaultPackConfig(pack.id);
        const sizes = body.sizes || {};
        const scenePreset = SCENE_PRESETS.find((s) => s.id === body.sceneId) || SCENE_PRESETS[0];
        const profile = store.getProfile();
        const outfitReport = evaluateOutfit(pack, items, sizes, profile);

        const activeProvider = body.provider || store.state.providerSettings.provider || 'demo';
        const activeModel = body.model || store.state.providerSettings.model;

        const result = await runTryOnGeneration({
          pack,
          outfitReport,
          scenePreset,
          userPhotoDataUrl: body.userPhotoDataUrl ?? profile.photoDataUrl,
          garmentPhotoDataUrl: body.garmentPhotoDataUrl || null,
          provider: activeProvider,
          model: activeModel,
          savedSecrets: store.secrets,
          sizeBadge: `OUTER ${outfitReport.resolvedSizes.outerwear || 'M'} · BTM ${outfitReport.resolvedSizes.bottom || 'M'}`
        });

        const savedRender = store.addRender({
          packId: pack.id,
          packTitle: pack.title,
          sceneId: scenePreset.id,
          configuredItems: items,
          sizes: outfitReport.resolvedSizes,
          overallFitScore: outfitReport.overallFitScore,
          imageDataUrl: result.imageDataUrl,
          provider: result.provider,
          model: result.model,
          prompt: result.prompt,
          durationMs: result.durationMs
        });

        return sendJson(res, 200, {
          render: savedRender,
          evaluation: outfitReport,
          fallbackReason: result.fallbackReason
        });
      }

      if (pathname === '/api/tryon/compare' && method === 'POST') {
        const body = await readJsonBody(req);
        const pack = getPackById(body.packId);
        const items = body.configuredItems || getDefaultPackConfig(pack.id);
        const baseSizes = body.sizes || {};
        const compareSlot = body.compareSlot || 'outerwear';
        const sizeA = body.sizeA || 'M';
        const sizeB = body.sizeB || 'XL';
        const scenePreset = SCENE_PRESETS.find((s) => s.id === body.sceneId) || SCENE_PRESETS[0];
        const profile = store.getProfile();

        const sizesA = { ...baseSizes, [compareSlot]: sizeA };
        const sizesB = { ...baseSizes, [compareSlot]: sizeB };

        const evalA = evaluateOutfit(pack, items, sizesA, profile);
        const evalB = evaluateOutfit(pack, items, sizesB, profile);

        const activeProvider = body.provider || store.state.providerSettings.provider || 'demo';
        const activeModel = body.model || store.state.providerSettings.model;

        const [genA, genB] = await Promise.all([
          runTryOnGeneration({
            pack,
            outfitReport: evalA,
            scenePreset,
            userPhotoDataUrl: profile.photoDataUrl,
            garmentPhotoDataUrl: body.garmentPhotoDataUrl || null,
            provider: activeProvider,
            model: activeModel,
            savedSecrets: store.secrets,
            sizeBadge: `${compareSlot.toUpperCase()} SIZE ${sizeA}`
          }),
          runTryOnGeneration({
            pack,
            outfitReport: evalB,
            scenePreset,
            userPhotoDataUrl: profile.photoDataUrl,
            garmentPhotoDataUrl: body.garmentPhotoDataUrl || null,
            provider: activeProvider,
            model: activeModel,
            savedSecrets: store.secrets,
            sizeBadge: `${compareSlot.toUpperCase()} SIZE ${sizeB}`
          })
        ]);

        return sendJson(res, 200, {
          compareSlot,
          left: { size: sizeA, evaluation: evalA, ...genA },
          right: { size: sizeB, evaluation: evalB, ...genB }
        });
      }

      const packVoteMatch = pathname.match(/^\/api\/packs\/([^/]+)\/vote$/);
      if (packVoteMatch && method === 'POST') {
        const body = await readJsonBody(req);
        const social = store.votePack(decodeURIComponent(packVoteMatch[1]), body.action);
        if (!social) return sendJson(res, 404, { error: 'Pack not found' });
        return sendJson(res, 200, { social });
      }

      const packCommentMatch = pathname.match(/^\/api\/packs\/([^/]+)\/comments$/);
      if (packCommentMatch && method === 'POST') {
        const body = await readJsonBody(req);
        const comment = store.addPackComment(decodeURIComponent(packCommentMatch[1]), body.text);
        if (!comment) return sendJson(res, 400, { error: 'Invalid pack or empty comment' });
        return sendJson(res, 201, { comment });
      }

      if (pathname === '/api/feed/publish' && method === 'POST') {
        const body = await readJsonBody(req);
        const post = store.publishFeedPost(body);
        if (!post) return sendJson(res, 404, { error: 'Render not found. Generate a fit first!' });
        return sendJson(res, 201, { post });
      }

      const feedReactMatch = pathname.match(/^\/api\/feed\/([^/]+)\/react$/);
      if (feedReactMatch && method === 'POST') {
        const body = await readJsonBody(req);
        const post = store.reactFeedPost(decodeURIComponent(feedReactMatch[1]), body.vote);
        if (!post) return sendJson(res, 404, { error: 'Feed post not found' });
        return sendJson(res, 200, { post });
      }

      if (pathname === '/api/settings/providers' && method === 'PUT') {
        const body = await readJsonBody(req);
        store.updateProviderSettings(body);
        return sendJson(res, 200, {
          providerStatus: getProviderStatuses(store.state.providerSettings, store.secrets)
        });
      }

      // === STATIC PWA ASSETS ===
      if (method === 'GET' || method === 'HEAD') {
        const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
        const safePath = resolve(resolvedPublicDir, normalize(relPath));
        if (!safePath.startsWith(resolvedPublicDir)) {
          return sendJson(res, 403, { error: 'Forbidden' });
        }
        try {
          const buf = await readFile(safePath);
          const mime = MIME_TYPES[extname(safePath)] || 'application/octet-stream';
          res.writeHead(200, {
            'Content-Type': mime,
            'Cache-Control': pathname === '/sw.js' ? 'no-cache' : 'public, max-age=60'
          });
          return res.end(method === 'HEAD' ? undefined : buf);
        } catch {
          // SPA fallback for non-API routes
          if (!pathname.startsWith('/api/')) {
            const indexBuf = await readFile(join(resolvedPublicDir, 'index.html'));
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            return res.end(method === 'HEAD' ? undefined : indexBuf);
          }
        }
      }

      return sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      const status = err?.statusCode || 500;
      return sendJson(res, status, { error: err?.message || 'Internal server error' });
    }
  });

  return { server, store };
}
