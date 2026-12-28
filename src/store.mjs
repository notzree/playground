// Lightweight persistent JSON datastore (stored in gitignored ./data/)
import { mkdirSync, existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { WEEKLY_PACKS, SCENE_PRESETS, getDefaultPackConfig } from './catalog.mjs';
import { normalizeProfile, evaluateOutfit } from './sizingEngine.mjs';
import { renderDemoTryOnSvg } from './providers/demoRenderer.mjs';

function buildSeedCommunityPosts() {
  const seeds = [
    {
      id: 'post-seed-1',
      authorName: 'Kai Tanaka',
      authorHandle: '@kai.drape',
      bodyTag: `5'11" · 75kg · Athletic`,
      packId: 'pack-neo-utilitarian',
      sceneId: 'soho-daylight',
      sizes: { outerwear: 'L', top: 'M', bottom: 'L', footwear: '10', accessory: 'OS' },
      caption: 'Sized up to L on the waxed work jacket for the boxy shoulder drop — keeping the tee M so it barely peeks. Instant cop.',
      copCount: 47,
      dropCount: 6,
      userVote: null,
      createdAt: new Date(Date.now() - 1000 * 60 * 95).toISOString()
    },
    {
      id: 'post-seed-2',
      authorName: 'Sora Lindqvist',
      authorHandle: '@sora.minimal',
      bodyTag: `5'8" · 64kg · Lean`,
      packId: 'pack-quiet-winter',
      sceneId: 'studio-editorial',
      sizes: { outerwear: 'M', top: 'S', bottom: 'S', footwear: '9', accessory: 'OS' },
      caption: 'Tried S vs M on the espresso wool coat. M hits right past the knee with zero pulling over the cashmere knit.',
      copCount: 63,
      dropCount: 4,
      userVote: null,
      createdAt: new Date(Date.now() - 1000 * 60 * 240).toISOString()
    },
    {
      id: 'post-seed-3',
      authorName: 'Devon Brooks',
      authorHandle: '@dev.gorp',
      bodyTag: `6'1" · 84kg · Broad`,
      packId: 'pack-tokyo-shell',
      sceneId: 'tokyo-dusk',
      sizes: { outerwear: 'XL', top: 'L', bottom: 'L', footwear: '11', accessory: 'OS' },
      caption: '3L storm shell in XL gives +24cm chest room for layering without looking sloppy. Articulated pants stack cleanly on runners.',
      copCount: 38,
      dropCount: 11,
      userVote: null,
      createdAt: new Date(Date.now() - 1000 * 60 * 410).toISOString()
    }
  ];

  return seeds.map((s) => {
    const pack = WEEKLY_PACKS.find((p) => p.id === s.packId) || WEEKLY_PACKS[0];
    const items = getDefaultPackConfig(pack.id);
    const fakeProfile = normalizeProfile(
      s.id === 'post-seed-2'
        ? { heightCm: 173, weightKg: 64, build: 'lean', fitPreference: 'regular' }
        : s.id === 'post-seed-3'
          ? { heightCm: 185, weightKg: 84, build: 'broad', fitPreference: 'oversized' }
          : { heightCm: 180, weightKg: 75, build: 'athletic', fitPreference: 'oversized' }
    );
    const outfitReport = evaluateOutfit(pack, items, s.sizes, fakeProfile);
    const scenePreset = SCENE_PRESETS.find((sc) => sc.id === s.sceneId) || SCENE_PRESETS[0];
    const imageDataUrl = renderDemoTryOnSvg({
      pack,
      outfitReport,
      scenePreset,
      sizeBadge: `OUTER ${s.sizes.outerwear} · BTM ${s.sizes.bottom}`
    });

    return {
      ...s,
      configuredItems: items,
      overallFitScore: outfitReport.overallFitScore,
      imageDataUrl,
      provider: 'demo'
    };
  });
}

function createInitialStore() {
  const packSocial = {};
  const seedStats = {
    'pack-neo-utilitarian': { cop: 312, drop: 41, saved: true, userVote: null },
    'pack-quiet-winter':    { cop: 248, drop: 29, saved: false, userVote: null },
    'pack-tokyo-shell':     { cop: 194, drop: 52, saved: false, userVote: null }
  };

  for (const pack of WEEKLY_PACKS) {
    const st = seedStats[pack.id] || { cop: 100, drop: 20, saved: false, userVote: null };
    packSocial[pack.id] = {
      ...st,
      comments: [
        {
          id: randomUUID(),
          handle: '@mira.archive',
          text: `Pro tip: size up one on the ${pack.title.toLowerCase()} outerwear if you want an extra boxy drop shoulder.`,
          createdAt: new Date(Date.now() - 1000 * 60 * 180).toISOString()
        }
      ]
    };
  }

  return {
    profile: normalizeProfile({
      name: 'Alex Rivera',
      handle: '@alex.fits',
      heightCm: 178,
      weightKg: 74,
      build: 'athletic',
      fitPreference: 'oversized',
      shoeSizeUS: '10'
    }),
    providerSettings: {
      provider: 'demo',
      model: 'parametric-fit-twin-v1'
    },
    packSocial,
    feedPosts: buildSeedCommunityPosts(),
    renders: []
  };
}

export class FitDropStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.storePath = join(dataDir, 'store.json');
    this.secretsPath = join(dataDir, 'secrets.json');
    mkdirSync(dataDir, { recursive: true });
    this.state = this.#loadJson(this.storePath, () => createInitialStore());
    this.secrets = this.#loadJson(this.secretsPath, () => ({}));
  }

  #loadJson(filePath, fallbackFactory) {
    if (existsSync(filePath)) {
      try {
        return JSON.parse(readFileSync(filePath, 'utf8'));
      } catch {
        // Re-seed if corrupted
      }
    }
    const fresh = fallbackFactory();
    this.#saveJson(filePath, fresh);
    return fresh;
  }

  #saveJson(filePath, obj) {
    const tmp = `${filePath}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
    renameSync(tmp, filePath);
  }

  saveState() {
    this.#saveJson(this.storePath, this.state);
  }

  saveSecrets() {
    this.#saveJson(this.secretsPath, this.secrets);
  }

  getProfile() {
    this.state.profile = normalizeProfile(this.state.profile);
    return this.state.profile;
  }

  updateProfile(patch) {
    const merged = { ...this.state.profile, ...patch };
    // Re-estimate derived body measurements only when caller asks or didn't supply manual overrides
    if (patch.recalculateMeasurements) {
      delete merged.chestCm;
      delete merged.shoulderCm;
      delete merged.waistCm;
      delete merged.hipCm;
      delete merged.inseamCm;
    }
    delete merged.recalculateMeasurements;
    this.state.profile = normalizeProfile(merged);
    this.saveState();
    return this.state.profile;
  }

  updateProviderSettings({ provider, model, geminiApiKey, falApiKey, openaiApiKey }) {
    if (provider) this.state.providerSettings.provider = provider;
    if (model) this.state.providerSettings.model = model;
    this.saveState();

    let secretsChanged = false;
    if (typeof geminiApiKey === 'string') {
      this.secrets.geminiApiKey = geminiApiKey.trim();
      secretsChanged = true;
    }
    if (typeof falApiKey === 'string') {
      this.secrets.falApiKey = falApiKey.trim();
      secretsChanged = true;
    }
    if (typeof openaiApiKey === 'string') {
      this.secrets.openaiApiKey = openaiApiKey.trim();
      secretsChanged = true;
    }
    if (secretsChanged) this.saveSecrets();
  }

  votePack(packId, action) {
    const social = this.state.packSocial[packId];
    if (!social) return null;

    if (action === 'save') {
      social.saved = !social.saved;
    } else if (action === 'cop' || action === 'drop') {
      if (social.userVote === action) {
        social[action] = Math.max(0, social[action] - 1);
        social.userVote = null;
      } else {
        if (social.userVote) {
          social[social.userVote] = Math.max(0, social[social.userVote] - 1);
        }
        social[action] += 1;
        social.userVote = action;
      }
    }
    this.saveState();
    return social;
  }

  addPackComment(packId, text) {
    const social = this.state.packSocial[packId];
    if (!social) return null;
    const comment = {
      id: randomUUID(),
      handle: this.state.profile.handle || '@you',
      text: String(text || '').trim().slice(0, 280),
      createdAt: new Date().toISOString()
    };
    if (!comment.text) return null;
    social.comments.unshift(comment);
    this.saveState();
    return comment;
  }

  addRender(renderRecord) {
    const entry = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      ...renderRecord
    };
    this.state.renders.unshift(entry);
    // Keep gallery lean (last 24 renders)
    if (this.state.renders.length > 24) {
      this.state.renders = this.state.renders.slice(0, 24);
    }
    this.saveState();
    return entry;
  }

  publishFeedPost({ renderId, caption }) {
    const render = this.state.renders.find((r) => r.id === renderId);
    if (!render) return null;
    const p = this.getProfile();
    const ft = Math.floor(p.heightCm / 30.48);
    const inch = Math.round((p.heightCm / 2.54) % 12);

    const post = {
      id: randomUUID(),
      authorName: p.name,
      authorHandle: p.handle,
      bodyTag: `${ft}'${inch}" · ${p.weightKg}kg · ${capitalize(p.build)}`,
      packId: render.packId,
      sceneId: render.sceneId,
      sizes: render.sizes,
      configuredItems: render.configuredItems,
      overallFitScore: render.overallFitScore,
      imageDataUrl: render.imageDataUrl,
      provider: render.provider,
      caption: String(caption || 'Testing this week’s drop in my exact measurements — cop or drop?').trim().slice(0, 280),
      copCount: 1,
      dropCount: 0,
      userVote: 'cop',
      createdAt: new Date().toISOString()
    };

    this.state.feedPosts.unshift(post);
    this.saveState();
    return post;
  }

  reactFeedPost(postId, vote) {
    const post = this.state.feedPosts.find((p) => p.id === postId);
    if (!post) return null;
    if (vote !== 'cop' && vote !== 'drop') return post;

    if (post.userVote === vote) {
      post[`${vote}Count`] = Math.max(0, post[`${vote}Count`] - 1);
      post.userVote = null;
    } else {
      if (post.userVote) {
        post[`${post.userVote}Count`] = Math.max(0, post[`${post.userVote}Count`] - 1);
      }
      post[`${vote}Count`] += 1;
      post.userVote = vote;
    }
    this.saveState();
    return post;
  }
}

function capitalize(str = '') {
  return str ? str[0].toUpperCase() + str.slice(1) : '';
}
