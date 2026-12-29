import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { evaluateOutfit, normalizeProfile } from '../sizingEngine.mjs';
import { inspectImageBuffer } from './imageMetrics.mjs';

export const FITVTO_DATASET = 'Yuanhao-Harry-Wang/fitvto-100k';
export const VITONHD_DATASET = 'forgeml/viton_hd';
export const FIT_REGIMES = ['tight', 'cropped', 'fitted', 'oversized'];

const HF_ROWS_ENDPOINT = 'https://datasets-server.huggingface.co/rows';

export function classifyFitRegime({
  bodyHeightCm,
  bodyBustCm,
  garmentBustCm,
  garmentLengthCm
}) {
  const heightCm = round1(Number(bodyHeightCm) || 170);
  const chestCm = round1(Number(bodyBustCm) || 95);
  const gBustCm = round1(Number(garmentBustCm) || 105);
  const gLenCm = round1(Number(garmentLengthCm) || 58);
  const torsoLengthCm = round1(Math.max(52, Math.min(74, heightCm * 0.34)));
  const chestEaseCm = round1(gBustCm - chestCm);
  const hemDeltaFromWaistCm = round1(gLenCm - torsoLengthCm);
  const isCropped = hemDeltaFromWaistCm <= -8;

  let regime = 'fitted';
  if (chestEaseCm <= 2) {
    regime = 'tight';
  } else if (hemDeltaFromWaistCm <= -10) {
    regime = 'cropped';
  } else if (chestEaseCm >= 25) {
    regime = 'oversized';
  }

  return {
    regime,
    chestEaseCm,
    hemDeltaFromWaistCm,
    torsoLengthCm,
    isCropped
  };
}

export function selectStratifiedFitVtoRows(rows, perRegime = 2) {
  const buckets = Object.fromEntries(FIT_REGIMES.map((r) => [r, []]));

  for (const item of rows) {
    const r = item.row || item;
    const rowIndex = item.row_idx ?? item.rowIndex;
    if (!r.person?.src || !r.cloth?.src || !r.target?.src) continue;
    if (r.person.src === r.target.src) continue;

    const fit = classifyFitRegime({
      bodyHeightCm: r.body_height,
      bodyBustCm: r.body_bust,
      garmentBustCm: r.garment_bust,
      garmentLengthCm: r.garment_length
    });

    if (buckets[fit.regime].length >= perRegime) continue;
    buckets[fit.regime].push({ rowIndex, row: r, fit });
  }

  const selected = [];
  for (const regime of FIT_REGIMES) {
    selected.push(...buckets[regime]);
  }
  return selected;
}

export function selectUnpairedVitonHdPairs(rows, count = 4) {
  const valid = rows.filter((item) => {
    const r = item.row || item;
    return Boolean(r.image?.src && r.cloth?.src);
  });
  if (valid.length < 2) {
    throw new Error(`Need at least 2 valid VITON-HD rows to construct unpaired pairs, got ${valid.length}.`);
  }

  const total = Math.min(count, valid.length);
  const stride = Math.max(1, Math.floor(valid.length / 2));
  const pairs = [];

  for (let i = 0; i < total; i++) {
    const personItem = valid[i];
    const clothItem = valid[(i + stride) % valid.length];
    const personRowIndex = personItem.row_idx ?? personItem.rowIndex ?? i;
    const clothRowIndex = clothItem.row_idx ?? clothItem.rowIndex ?? ((i + stride) % valid.length);
    if (personRowIndex === clothRowIndex) {
      throw new Error(`Unpaired VITON-HD pair collapsed onto same row ${personRowIndex}.`);
    }
    pairs.push({
      personRowIndex,
      clothRowIndex,
      personUrl: (personItem.row || personItem).image.src,
      clothUrl: (clothItem.row || clothItem).cloth.src,
      caption: String((clothItem.row || clothItem).caption || '').trim()
    });
  }

  return pairs;
}

export function buildDatasetEvalInputs(fixtureCase, images) {
  const p = fixtureCase.profile || {};
  const profile = normalizeProfile({
    name: `Subject ${fixtureCase.id}`,
    heightCm: p.heightCm || 172,
    weightKg: p.weightKg || 68,
    build: p.build || 'average',
    chestCm: p.chestCm || 95,
    waistCm: p.waistCm || 78,
    hipCm: p.hipCm || 98,
    shoulderCm: p.shoulderCm,
    inseamCm: p.inseamCm,
    bodyPhotoDataUrl: images.personDataUrl
  });

  const spec = fixtureCase.garmentSpec || {
    chestCm: round1(profile.chestCm + 12),
    shoulderCm: round1(profile.shoulderCm + 2),
    lengthCm: round1(profile.torsoLengthCm + 1),
    sleeveCm: 22
  };

  const regimeCut = {
    tight: 'tailored-athletic',
    cropped: 'boxy-cropped',
    fitted: 'regular-tailored',
    oversized: 'relaxed-boxy',
    'real-garment': 'regular-tailored'
  }[fixtureCase.regime] || 'regular-tailored';

  const garmentId = `fixture-${fixtureCase.id}`;
  const customGarment = {
    id: garmentId,
    slot: 'top',
    brand: fixtureCase.track === 'fitvto' ? 'FIT-VTO' : 'VITON-HD',
    name: fixtureCase.garmentTitle || 'Target Top Garment',
    color: 'Exact color and print from Image 2 product reference',
    swatch: null,
    fabric: 'Exact fabric texture and weight from Image 2 product reference',
    fabricWeight: 'medium',
    intendedCut: regimeCut,
    styleNotes: fixtureCase.focusNote || 'Match the exact garment photo in Image 2.',
    price: 0,
    sizes: {
      M: {
        chestCm: spec.chestCm,
        shoulderCm: spec.shoulderCm || round1(profile.shoulderCm + Math.max(0, (spec.chestCm - profile.chestCm) * 0.15)),
        lengthCm: spec.lengthCm,
        sleeveCm: spec.sleeveCm ?? 22
      }
    }
  };

  const outfitReport = evaluateOutfit(
    { id: `eval-${fixtureCase.track}`, bundleDiscountPct: 0 },
    { top: garmentId },
    { top: 'M' },
    profile,
    { customGarments: { [garmentId]: customGarment } }
  );

  const garmentRefs = {
    [garmentId]: {
      productPhotos: [images.clothDataUrl],
      modelPhotos: []
    }
  };

  return { profile, customGarment, outfitReport, garmentRefs };
}

export async function fetchPublicEvalFixtures(
  dataDir,
  {
    fitvtoPerRegime = 2,
    vitonCount = 4,
    force = false,
    fetchImpl = fetch
  } = {}
) {
  const fixturesDir = join(dataDir, 'eval-fixtures');
  const imagesDir = join(fixturesDir, 'images');
  const manifestPath = join(fixturesDir, 'manifest.json');
  mkdirSync(imagesDir, { recursive: true });

  if (!force && existsSync(manifestPath)) {
    const existing = JSON.parse(readFileSync(manifestPath, 'utf8'));
    if (isManifestComplete(fixturesDir, existing, fitvtoPerRegime * FIT_REGIMES.length, vitonCount)) {
      return { manifestPath, manifest: existing, reused: true };
    }
  }

  const fitvtoRows = await fetchHfRows(FITVTO_DATASET, 'eval', 0, 80, fetchImpl);
  const selectedFitVto = selectStratifiedFitVtoRows(fitvtoRows, fitvtoPerRegime);
  if (selectedFitVto.length < fitvtoPerRegime * FIT_REGIMES.length) {
    const moreRows = await fetchHfRows(FITVTO_DATASET, 'eval', 80, 80, fetchImpl);
    const merged = selectStratifiedFitVtoRows([...fitvtoRows, ...moreRows], fitvtoPerRegime);
    selectedFitVto.splice(0, selectedFitVto.length, ...merged);
  }

  const vitonRows = await fetchHfRows(VITONHD_DATASET, 'train', 0, Math.max(20, vitonCount * 4), fetchImpl);
  const selectedViton = selectUnpairedVitonHdPairs(vitonRows, vitonCount);

  const cases = [];

  for (const item of selectedFitVto) {
    const { rowIndex, row, fit } = item;
    const id = `fitvto-${fit.regime}-${String(rowIndex).padStart(3, '0')}`;
    const personRel = `images/${id}-person.jpg`;
    const clothRel = `images/${id}-cloth.jpg`;
    const targetRel = `images/${id}-target.jpg`;

    await Promise.all([
      downloadImageAtomic(row.person.src, join(fixturesDir, personRel), force, fetchImpl),
      downloadImageAtomic(row.cloth.src, join(fixturesDir, clothRel), force, fetchImpl),
      downloadImageAtomic(row.target.src, join(fixturesDir, targetRel), force, fetchImpl)
    ]);

    const heightCm = round1(row.body_height);
    const chestCm = round1(row.body_bust);
    const waistCm = round1(row.body_waist);
    const hipCm = round1(row.body_hips);
    const estWeightKg = round1(estimateWeightFromAnthropometrics(heightCm, chestCm, waistCm, hipCm));
    const garmentBustCm = round1(row.garment_bust);
    const garmentLengthCm = round1(row.garment_length);
    const garmentSleeveCm = round1(row.garment_sleeve_length);

    cases.push({
      id,
      track: 'fitvto',
      dataset: FITVTO_DATASET,
      split: 'eval',
      rowIndex,
      regime: fit.regime,
      label: `FIT-VTO ${fit.regime} (ease ${fit.chestEaseCm >= 0 ? '+' : ''}${fit.chestEaseCm}cm, len ${garmentLengthCm}cm on ${heightCm}cm)`,
      garmentTitle: `${fit.regime} top (${garmentLengthCm}cm len, ${garmentBustCm}cm bust)`,
      personPath: personRel,
      clothPath: clothRel,
      targetPath: targetRel,
      profile: {
        heightCm,
        weightKg: estWeightKg,
        build: inferBuildFromMeasurements(chestCm, waistCm, hipCm),
        chestCm,
        waistCm,
        hipCm
      },
      garmentSpec: {
        chestCm: garmentBustCm,
        lengthCm: garmentLengthCm,
        sleeveCm: garmentSleeveCm
      },
      deltas: {
        chestEaseCm: fit.chestEaseCm,
        hemDeltaFromWaistCm: fit.hemDeltaFromWaistCm,
        torsoLengthCm: fit.torsoLengthCm,
        isCropped: fit.isCropped
      },
      focusNote:
        `Ground-truth sizing regime: ${fit.regime.toUpperCase()}. Subject is ${heightCm}cm (bust ${chestCm}cm, waist ${waistCm}cm). ` +
        `Target garment measures ${garmentBustCm}cm bust (${fit.chestEaseCm >= 0 ? '+' : ''}${fit.chestEaseCm}cm ease), ` +
        `${garmentLengthCm}cm length (${fit.hemDeltaFromWaistCm >= 0 ? '+' : ''}${fit.hemDeltaFromWaistCm}cm vs waist), ` +
        `${garmentSleeveCm}cm sleeve.`
    });
  }

  for (const pair of selectedViton) {
    const id = `vitonhd-p${String(pair.personRowIndex).padStart(3, '0')}-c${String(pair.clothRowIndex).padStart(3, '0')}`;
    const personRel = `images/${id}-person.jpg`;
    const clothRel = `images/${id}-cloth.jpg`;

    await Promise.all([
      downloadImageAtomic(pair.personUrl, join(fixturesDir, personRel), force, fetchImpl),
      downloadImageAtomic(pair.clothUrl, join(fixturesDir, clothRel), force, fetchImpl)
    ]);

    cases.push({
      id,
      track: 'vitonhd',
      dataset: VITONHD_DATASET,
      split: 'train',
      rowIndex: pair.personRowIndex,
      clothRowIndex: pair.clothRowIndex,
      regime: 'real-garment',
      label: `VITON-HD unpaired real-garment transfer (person #${pair.personRowIndex} <- cloth #${pair.clothRowIndex})`,
      garmentTitle: pair.caption || 'Retail top from flat-lay product image',
      personPath: personRel,
      clothPath: clothRel,
      targetPath: null,
      profile: {
        heightCm: 173,
        weightKg: 60,
        build: 'average'
      },
      garmentSpec: null,
      deltas: null,
      focusNote:
        'Unpaired real retail flat-lay transfer. Candidate MUST completely replace the person top with the exact flat-lay garment (color, pattern, graphic/logo, neckline, sleeve length, fabric texture) while preserving face, hair, hands, lower-body clothing, and studio backdrop.'
    });
  }

  const manifest = {
    version: 1,
    createdAt: new Date().toISOString(),
    counts: {
      total: cases.length,
      fitvto: cases.filter((c) => c.track === 'fitvto').length,
      vitonhd: cases.filter((c) => c.track === 'vitonhd').length
    },
    cases
  };

  const tmpManifest = `${manifestPath}.tmp`;
  writeFileSync(tmpManifest, JSON.stringify(manifest, null, 2), 'utf8');
  renameSync(tmpManifest, manifestPath);

  return { manifestPath, manifest, reused: false };
}

export function loadEvalFixtures(dataDir, { track = 'all', caseIds = null } = {}) {
  const fixturesDir = join(dataDir, 'eval-fixtures');
  const manifestPath = join(fixturesDir, 'manifest.json');
  if (!existsSync(manifestPath)) {
    throw new Error(
      `Missing eval fixtures at ${manifestPath}. Run: node scripts/eval.mjs fetch-fixtures`
    );
  }

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  let cases = manifest.cases || [];
  if (track && track !== 'all') {
    cases = cases.filter((c) => c.track === track);
  }
  if (caseIds?.length) {
    const wanted = new Set(caseIds);
    cases = cases.filter((c) => wanted.has(c.id));
  }

  return cases.map((c) => ({
    ...c,
    images: {
      personDataUrl: fileToDataUrl(join(fixturesDir, c.personPath)),
      clothDataUrl: fileToDataUrl(join(fixturesDir, c.clothPath)),
      targetDataUrl: c.targetPath ? fileToDataUrl(join(fixturesDir, c.targetPath)) : null
    }
  }));
}

async function fetchHfRows(dataset, split, offset, length, fetchImpl) {
  const url = `${HF_ROWS_ENDPOINT}?dataset=${encodeURIComponent(dataset)}&config=default&split=${encodeURIComponent(split)}&offset=${offset}&length=${length}`;
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(25_000) });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Hugging Face rows fetch failed for ${dataset} (${res.status}): ${txt.slice(0, 160)}`);
  }
  const data = await res.json();
  return data.rows || [];
}

async function downloadImageAtomic(url, destPath, force, fetchImpl) {
  if (!force && existsSync(destPath)) {
    const rep = inspectImageBuffer(readFileSync(destPath));
    if (rep.ok && rep.isRaster) return;
  }

  const res = await fetchImpl(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) {
    throw new Error(`Image download failed (${res.status}) for ${url.slice(0, 100)}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const rep = inspectImageBuffer(buf);
  if (!rep.ok || !rep.isRaster) {
    throw new Error(`Downloaded non-raster image for ${destPath}: ${rep.error || rep.format}`);
  }
  const tmpPath = `${destPath}.tmp`;
  writeFileSync(tmpPath, buf);
  renameSync(tmpPath, destPath);
}

function isManifestComplete(fixturesDir, manifest, expectedFitVto, expectedViton) {
  if (!manifest || manifest.version !== 1 || !Array.isArray(manifest.cases)) return false;
  const fitCount = manifest.cases.filter((c) => c.track === 'fitvto').length;
  const vitonCount = manifest.cases.filter((c) => c.track === 'vitonhd').length;
  if (fitCount !== expectedFitVto || vitonCount !== expectedViton) return false;

  for (const c of manifest.cases) {
    const requiredPaths = [c.personPath, c.clothPath, ...(c.targetPath ? [c.targetPath] : [])];
    for (const rel of requiredPaths) {
      const full = join(fixturesDir, rel);
      if (!existsSync(full)) return false;
      const rep = inspectImageBuffer(readFileSync(full));
      if (!rep.ok || !rep.isRaster) return false;
    }
  }
  return true;
}

function fileToDataUrl(filePath) {
  const buf = readFileSync(filePath);
  const rep = inspectImageBuffer(buf);
  const mime = rep.format === 'png' ? 'image/png' : rep.format === 'webp' ? 'image/webp' : 'image/jpeg';
  return `data:${mime};base64,${buf.toString('base64')}`;
}

function estimateWeightFromAnthropometrics(heightCm, chestCm, waistCm, hipCm) {
  const avgCirc = (chestCm + waistCm + hipCm) / 3;
  const bmiEst = Math.max(17, Math.min(34, (avgCirc - 56) * 0.56));
  return bmiEst * (heightCm / 100) ** 2;
}

function inferBuildFromMeasurements(chestCm, waistCm, hipCm) {
  if (hipCm - waistCm >= 26) return 'curvy';
  if (chestCm - waistCm >= 20) return 'athletic';
  if (waistCm >= 92) return 'broad';
  if (waistCm <= 72 && chestCm <= 88) return 'lean';
  return 'average';
}

function round1(v) {
  return Math.round(v * 10) / 10;
}
