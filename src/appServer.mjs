// Zero-dependency Node 22 HTTP server for FITDROP v1 MVP
// Two-Stage Pipeline: Stage 1 (Canonical Studio Twin + Meta SAM 3D Body) -> Stage 2 (Face-Locked Garment Projection)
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
import {
  buildCanonicalStudioTwin,
  refineCanonicalStudioTwin,
  buildSam3DBodyMesh,
  buildTextured3DAvatar
} from './providers/twinBuilder.mjs';
import {
  analyzeUserBodyAndIdentity,
  analyzeGarmentFromPhotos,
  analyzeOwnedFitAnchor
} from './providers/visionAnalyzer.mjs';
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

const MAX_BODY_BYTES = 28 * 1024 * 1024;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization'
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    ...CORS_HEADERS,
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
      throw Object.assign(new Error('Request payload too large (max 28MB).'), { statusCode: 413 });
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

  function getMergedGarments() {
    const merged = { ...GARMENTS, ...(store.state.customGarments || {}) };
    const out = {};
    for (const [id, g] of Object.entries(merged)) {
      const refs = store.state.garmentRefs?.[id];
      out[id] = refs?.modelStats ? { ...g, modelStats: refs.modelStats } : g;
    }
    return out;
  }

  function buildEnrichedPacks() {
    const profile = store.getProfile();
    const customGarments = store.state.customGarments || {};
    const ownedAnchors = store.state.ownedAnchors || [];

    return WEEKLY_PACKS.map((pack) => {
      const defaults = getDefaultPackConfig(pack.id);
      const evaluation = evaluateOutfit(pack, defaults, {}, profile, {
        customGarments,
        ownedAnchors
      });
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

      if (method === 'OPTIONS') {
        res.writeHead(204, CORS_HEADERS);
        return res.end();
      }

      // === HEALTH & BOOTSTRAP ===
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
          garments: getMergedGarments(),
          garmentRefs: store.state.garmentRefs || {},
          ownedAnchors: store.state.ownedAnchors || [],
          digitalTwin: store.getDigitalTwin(),
          packs: buildEnrichedPacks(),
          profile,
          feedPosts: store.state.feedPosts,
          renders: store.state.renders,
          providerStatus: getProviderStatuses(store.state.providerSettings, store.secrets)
        });
      }

      // === PROFILE & BODY MEASUREMENTS ===
      if (pathname === '/api/profile' && method === 'PUT') {
        const body = await readJsonBody(req);
        for (const k of ['facePhotoDataUrl', 'bodyPhotoDataUrl', 'photoDataUrl']) {
          if (body[k] && typeof body[k] === 'string' && !body[k].startsWith('data:image/')) {
            return sendJson(res, 400, { error: `${k} must be a valid image data URL.` });
          }
        }
        const profile = store.updateProfile(body);
        return sendJson(res, 200, { profile, packs: buildEnrichedPacks() });
      }

      if (pathname === '/api/profile/estimate' && method === 'POST') {
        const body = await readJsonBody(req);
        return sendJson(res, 200, { measurements: estimateBodyMeasurements(body) });
      }

      // === STAGE 1: DIGITAL TWIN BUILDER (CANONICAL STUDIO TWIN + META SAM 3D BODY + TRELLIS 2) ===
      if (pathname === '/api/twin/canonical' && method === 'POST') {
        const body = await readJsonBody(req);
        const profile = store.getProfile();
        // Allow direct custom studio photo upload as Canonical Twin
        if (body.customCanonicalDataUrl && typeof body.customCanonicalDataUrl === 'string' && body.customCanonicalDataUrl.startsWith('data:image/')) {
          const digitalTwin = store.updateDigitalTwin({
            canonicalTwinDataUrl: body.customCanonicalDataUrl,
            canonicalTwinModel: 'user-uploaded-studio-photo'
          });
          return sendJson(res, 200, { digitalTwin, durationMs: 0 });
        }

        const result = await buildCanonicalStudioTwin({
          profile,
          model: body.model || 'bytedance/seedream/v5.5/edit',
          savedSecrets: store.secrets
        });

        // Persist VLM-inferred body measurements & leanness summary automatically!
        let updatedProfile = profile;
        if (result.visionAnalysis) {
          const va = result.visionAnalysis;
          updatedProfile = store.updateProfile({
            build: va.inferredBuild || profile.build,
            chestCm: va.measurements?.chestCm || profile.chestCm,
            shoulderCm: va.measurements?.shoulderCm || profile.shoulderCm,
            waistCm: va.measurements?.waistCm || profile.waistCm,
            hipCm: va.measurements?.hipCm || profile.hipCm,
            inseamCm: va.measurements?.inseamCm || profile.inseamCm,
            visionProfile: va
          });
        }

        const digitalTwin = store.updateDigitalTwin({
          canonicalTwinDataUrl: result.canonicalTwinDataUrl,
          canonicalTwinModel: result.canonicalTwinModel
        });
        return sendJson(res, 200, {
          digitalTwin,
          profile: updatedProfile,
          packs: buildEnrichedPacks(),
          visionAnalysis: result.visionAnalysis,
          durationMs: result.durationMs
        });
      }

      if (pathname === '/api/twin/refine' && method === 'POST') {
        const body = await readJsonBody(req);
        const profile = store.getProfile();
        const twin = store.getDigitalTwin();
        const result = await refineCanonicalStudioTwin({
          currentTwinDataUrl: twin.canonicalTwinDataUrl,
          profile,
          refineNote: body.refineNote,
          model: body.model || twin.canonicalTwinModel || 'bytedance/seedream/v5.5/edit',
          savedSecrets: store.secrets
        });
        const digitalTwin = store.updateDigitalTwin({
          canonicalTwinDataUrl: result.canonicalTwinDataUrl,
          canonicalTwinModel: result.canonicalTwinModel
        });
        return sendJson(res, 200, { digitalTwin, durationMs: result.durationMs });
      }

      if (pathname === '/api/vision/analyze-body' && method === 'POST') {
        const profile = store.getProfile();
        const va = await analyzeUserBodyAndIdentity({
          facePhotoDataUrl: profile.facePhotoDataUrl,
          bodyPhotoDataUrl: profile.bodyPhotoDataUrl || profile.photoDataUrl,
          heightCm: profile.heightCm,
          weightKg: profile.weightKg,
          savedSecrets: store.secrets
        });
        const updatedProfile = store.updateProfile({
          build: va.inferredBuild || profile.build,
          chestCm: va.measurements?.chestCm || profile.chestCm,
          shoulderCm: va.measurements?.shoulderCm || profile.shoulderCm,
          waistCm: va.measurements?.waistCm || profile.waistCm,
          hipCm: va.measurements?.hipCm || profile.hipCm,
          inseamCm: va.measurements?.inseamCm || profile.inseamCm,
          visionProfile: va
        });
        return sendJson(res, 200, { visionAnalysis: va, profile: updatedProfile, packs: buildEnrichedPacks() });
      }

      if (pathname === '/api/garments/infer-from-photo' && method === 'POST') {
        const body = await readJsonBody(req);
        const productPhotos = Array.isArray(body.productPhotos) ? body.productPhotos : [];
        const modelPhotos = Array.isArray(body.modelPhotos) ? body.modelPhotos : [];
        if (!productPhotos.length && !modelPhotos.length) {
          return sendJson(res, 400, { error: 'Upload at least 1 garment photo.' });
        }
        const inferred = await analyzeGarmentFromPhotos({
          productPhotos,
          modelPhotos,
          savedSecrets: store.secrets
        });
        const garment = store.upsertCustomGarment({
          ...inferred,
          baseSize: 'M',
          productPhotos,
          modelPhotos
        });
        return sendJson(res, 201, {
          garment,
          inferred,
          garments: getMergedGarments(),
          garmentRefs: store.state.garmentRefs
        });
      }

      if (pathname === '/api/anchors/infer-from-photo' && method === 'POST') {
        const body = await readJsonBody(req);
        if (!body.photoDataUrl || !String(body.photoDataUrl).startsWith('data:image/')) {
          return sendJson(res, 400, { error: 'Upload a photo of you wearing an owned piece.' });
        }
        const profile = store.getProfile();
        const inferred = await analyzeOwnedFitAnchor({
          photoDataUrl: body.photoDataUrl,
          profile,
          savedSecrets: store.secrets
        });
        const anchor = store.addOwnedAnchor({
          ...inferred,
          photoDataUrl: body.photoDataUrl
        });
        return sendJson(res, 201, { anchor, inferred, ownedAnchors: store.state.ownedAnchors });
      }

      if (pathname === '/api/twin/sam3d' && method === 'POST') {
        const body = await readJsonBody(req);
        const profile = store.getProfile();
        const twin = store.getDigitalTwin();
        const sourceImageDataUrl =
          body.source === 'body'
            ? profile.bodyPhotoDataUrl || profile.photoDataUrl
            : twin.canonicalTwinDataUrl || profile.bodyPhotoDataUrl || profile.photoDataUrl;

        const sam3d = await buildSam3DBodyMesh({
          sourceImageDataUrl,
          profile,
          savedSecrets: store.secrets
        });
        const digitalTwin = store.updateDigitalTwin({ sam3d });
        return sendJson(res, 200, { digitalTwin, sam3d });
      }

      if (pathname === '/api/twin/trellis' && method === 'POST') {
        const twin = store.getDigitalTwin();
        const profile = store.getProfile();
        const sourceImageDataUrl = twin.canonicalTwinDataUrl || profile.bodyPhotoDataUrl || profile.photoDataUrl;
        const textured3d = await buildTextured3DAvatar({
          sourceImageDataUrl,
          savedSecrets: store.secrets
        });
        const digitalTwin = store.updateDigitalTwin({ textured3d });
        return sendJson(res, 200, { digitalTwin, textured3d });
      }

      if (pathname === '/api/twin' && method === 'DELETE') {
        const digitalTwin = store.clearDigitalTwin();
        return sendJson(res, 200, { ok: true, digitalTwin });
      }

      // === OWNED CLOTHES FIT ANCHORS (IN-CONTEXT LEARNING) ===
      if (pathname === '/api/anchors' && method === 'POST') {
        const body = await readJsonBody(req);
        const anchor = store.addOwnedAnchor(body);
        return sendJson(res, 201, { anchor, ownedAnchors: store.state.ownedAnchors });
      }

      const anchorDelMatch = pathname.match(/^\/api\/anchors\/([^/]+)$/);
      if (anchorDelMatch && method === 'DELETE') {
        const removed = store.removeOwnedAnchor(decodeURIComponent(anchorDelMatch[1]));
        if (!removed) return sendJson(res, 404, { error: 'Owned fit anchor not found' });
        return sendJson(res, 200, { ok: true, ownedAnchors: store.state.ownedAnchors });
      }

      // === CUSTOM GARMENTS & GARMENT REFERENCE MEDIA ===
      if (pathname === '/api/garments/custom' && method === 'POST') {
        const body = await readJsonBody(req);
        const garment = store.upsertCustomGarment(body);
        return sendJson(res, 201, {
          garment,
          garments: getMergedGarments(),
          garmentRefs: store.state.garmentRefs
        });
      }

      const garmentRefsMatch = pathname.match(/^\/api\/garments\/([^/]+)\/refs$/);
      if (garmentRefsMatch && method === 'PUT') {
        const body = await readJsonBody(req);
        const garmentId = decodeURIComponent(garmentRefsMatch[1]);
        const refs = store.setGarmentRefs(garmentId, body);
        return sendJson(res, 200, {
          garmentId,
          refs,
          garments: getMergedGarments(),
          garmentRefs: store.state.garmentRefs
        });
      }

      // === LIVE SIZING ENGINE EVALUATION ===
      if (pathname === '/api/sizing/evaluate' && method === 'POST') {
        const body = await readJsonBody(req);
        const pack = getPackById(body.packId);
        const items = body.configuredItems || getDefaultPackConfig(pack.id);
        const sizes = body.sizes || {};
        const profile = body.profileOverride ? { ...store.getProfile(), ...body.profileOverride } : store.getProfile();
        const evaluation = evaluateOutfit(pack, items, sizes, profile, {
          measurementOverrides: body.measurementOverrides || {},
          disabledSlots: body.disabledSlots || [],
          customGarments: getMergedGarments(),
          ownedAnchors: store.state.ownedAnchors || []
        });
        return sendJson(res, 200, { evaluation });
      }

      // === STAGE 2: FACE-LOCKED GARMENT PROJECTION ONTO REALISTIC TWIN ===
      if (pathname === '/api/tryon/generate' && method === 'POST') {
        const body = await readJsonBody(req);
        const pack = getPackById(body.packId);
        const items = body.configuredItems || getDefaultPackConfig(pack.id);
        const sizes = body.sizes || {};
        const scenePreset = SCENE_PRESETS.find((s) => s.id === body.sceneId) || SCENE_PRESETS[0];
        const profile = store.getProfile();
        const twin = store.getDigitalTwin();
        const mergedGarments = getMergedGarments();

        const outfitReport = evaluateOutfit(pack, items, sizes, profile, {
          measurementOverrides: body.measurementOverrides || {},
          disabledSlots: body.disabledSlots || [],
          customGarments: mergedGarments,
          ownedAnchors: store.state.ownedAnchors || []
        });

        const activeProvider = body.provider || store.state.providerSettings.provider || 'demo';
        const activeModel = body.model || store.state.providerSettings.model;

        const sizeBadge = outfitReport.slots.outerwear
          ? `OUTER ${outfitReport.resolvedSizes.outerwear} · TOP ${outfitReport.resolvedSizes.top || 'M'}`
          : `TOP ${outfitReport.resolvedSizes.top || 'M'} · BTM ${outfitReport.resolvedSizes.bottom || 'M'}`;

        const result = await runTryOnGeneration({
          pack,
          outfitReport,
          scenePreset,
          poseStyle: body.poseStyle || 'editorial',
          visionProfile: profile.visionProfile || null,
          bodyLandmarks: twin.sam3d?.meshAnalysis?.landmarksFromTop || null,
          canonicalTwinDataUrl: body.useCanonicalTwin === false ? null : twin.canonicalTwinDataUrl,
          facePhotoDataUrl: profile.facePhotoDataUrl,
          bodyPhotoDataUrl: body.userPhotoDataUrl ?? profile.bodyPhotoDataUrl ?? profile.photoDataUrl,
          garmentPhotoDataUrl: body.garmentPhotoDataUrl || null,
          blueprintPngDataUrl: body.blueprintPngDataUrl || null,
          depthMapPngDataUrl: body.depthMapPngDataUrl || null,
          includeBlueprint3D: Boolean(body.includeBlueprint3D), // OFF by default for RGB models!
          includeOwnedAnchors: body.includeOwnedAnchors !== false,
          ownedAnchors: store.state.ownedAnchors || [],
          garmentRefs: store.state.garmentRefs || {},
          provider: activeProvider,
          model: activeModel,
          savedSecrets: store.secrets,
          sizeBadge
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
          refsUsed: result.refsUsed || 0,
          referenceSummary: result.referenceSummary || [],
          prompt: result.prompt,
          durationMs: result.durationMs
        });

        return sendJson(res, 200, {
          render: savedRender,
          evaluation: outfitReport,
          fallbackReason: result.fallbackReason
        });
      }

      const renderDelMatch = pathname.match(/^\/api\/renders\/([^/]+)$/);
      if (renderDelMatch && method === 'DELETE') {
        const removed = store.removeRender(decodeURIComponent(renderDelMatch[1]));
        if (!removed) return sendJson(res, 404, { error: 'Render not found' });
        return sendJson(res, 200, { ok: true, renders: store.state.renders });
      }

      // === SIDE-BY-SIDE SIZE COMPARE ===
      if (pathname === '/api/tryon/compare' && method === 'POST') {
        const body = await readJsonBody(req);
        const pack = getPackById(body.packId);
        const items = body.configuredItems || getDefaultPackConfig(pack.id);
        const baseSizes = body.sizes || {};
        const compareSlot = body.compareSlot || 'top';
        const sizeA = body.sizeA || 'S';
        const sizeB = body.sizeB || 'XL';
        const scenePreset = SCENE_PRESETS.find((s) => s.id === body.sceneId) || SCENE_PRESETS[0];
        const profile = store.getProfile();
        const twin = store.getDigitalTwin();
        const mergedGarments = getMergedGarments();

        const sizesA = { ...baseSizes, [compareSlot]: sizeA };
        const sizesB = { ...baseSizes, [compareSlot]: sizeB };

        const evalA = evaluateOutfit(pack, items, sizesA, profile, {
          disabledSlots: body.disabledSlots || [],
          customGarments: mergedGarments,
          ownedAnchors: store.state.ownedAnchors || []
        });
        const evalB = evaluateOutfit(pack, items, sizesB, profile, {
          disabledSlots: body.disabledSlots || [],
          customGarments: mergedGarments,
          ownedAnchors: store.state.ownedAnchors || []
        });

        const activeProvider = body.provider || store.state.providerSettings.provider || 'demo';
        const activeModel = body.model || store.state.providerSettings.model;

        const [genA, genB] = await Promise.all([
          runTryOnGeneration({
            pack,
            outfitReport: evalA,
            scenePreset,
            poseStyle: 'fitcheck',
            visionProfile: profile.visionProfile || null,
            bodyLandmarks: twin.sam3d?.meshAnalysis?.landmarksFromTop || null,
            canonicalTwinDataUrl: body.useCanonicalTwin === false ? null : twin.canonicalTwinDataUrl,
            facePhotoDataUrl: profile.facePhotoDataUrl,
            bodyPhotoDataUrl: profile.bodyPhotoDataUrl ?? profile.photoDataUrl,
            garmentPhotoDataUrl: body.garmentPhotoDataUrl || null,
            blueprintPngDataUrl: body.blueprintAPngDataUrl || null,
            depthMapPngDataUrl: body.depthMapAPngDataUrl || null,
            includeBlueprint3D: Boolean(body.includeBlueprint3D),
            includeOwnedAnchors: body.includeOwnedAnchors !== false,
            ownedAnchors: store.state.ownedAnchors || [],
            garmentRefs: store.state.garmentRefs || {},
            provider: activeProvider,
            model: activeModel,
            savedSecrets: store.secrets,
            sizeBadge: `${compareSlot.toUpperCase()} SIZE ${sizeA}`
          }),
          runTryOnGeneration({
            pack,
            outfitReport: evalB,
            scenePreset,
            poseStyle: 'fitcheck',
            visionProfile: profile.visionProfile || null,
            bodyLandmarks: twin.sam3d?.meshAnalysis?.landmarksFromTop || null,
            canonicalTwinDataUrl: body.useCanonicalTwin === false ? null : twin.canonicalTwinDataUrl,
            facePhotoDataUrl: profile.facePhotoDataUrl,
            bodyPhotoDataUrl: profile.bodyPhotoDataUrl ?? profile.photoDataUrl,
            garmentPhotoDataUrl: body.garmentPhotoDataUrl || null,
            blueprintPngDataUrl: body.blueprintBPngDataUrl || null,
            depthMapPngDataUrl: body.depthMapBPngDataUrl || null,
            includeBlueprint3D: Boolean(body.includeBlueprint3D),
            includeOwnedAnchors: body.includeOwnedAnchors !== false,
            ownedAnchors: store.state.ownedAnchors || [],
            garmentRefs: store.state.garmentRefs || {},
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
