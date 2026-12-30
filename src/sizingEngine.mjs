// Exact-Sizing, 3D Proportion Spec & In-Context Owned-Clothes Calibration Engine
// Computes real centimeter ease deltas, crop/hem geometry, fit verdicts,
// anchor-to-target in-context learning deltas, and multimodal reference prompts.

import { SIZES, getGarmentById } from './catalog.mjs';

const BUILD_MODIFIERS = {
  lean:     { chest: -3.5, shoulder: -1.5, waist: -4.0, hip: -3.0 },
  athletic: { chest: +4.0, shoulder: +2.2, waist: -2.0, hip: +1.0 },
  average:  { chest:  0.0, shoulder:  0.0, waist:  0.0, hip:  0.0 },
  broad:    { chest: +6.5, shoulder: +3.0, waist: +5.0, hip: +4.5 },
  curvy:    { chest: +3.0, shoulder: -0.5, waist: -2.5, hip: +7.0 }
};

const FIT_PREF_EASE_SHIFT = {
  tailored:  -4,
  regular:    0,
  oversized: +7
};

export function estimateBodyMeasurements({ heightCm = 178, weightKg = 74, build = 'average' } = {}) {
  const h = clamp(Number(heightCm) || 178, 145, 215);
  const w = clamp(Number(weightKg) || 74, 42, 160);
  const mod = BUILD_MODIFIERS[build] || BUILD_MODIFIERS.average;

  const bmi = w / ((h / 100) ** 2);
  const chestCm = round1(clamp(68 + bmi * 1.32 + (h - 170) * 0.14 + mod.chest, 78, 142));
  const shoulderCm = round1(clamp(35 + (h - 150) * 0.24 + (bmi - 21) * 0.45 + mod.shoulder, 37, 58));
  const waistCm = round1(clamp(50 + bmi * 1.44 + (h - 170) * 0.1 + mod.waist, 60, 130));
  const hipCm = round1(clamp(66 + bmi * 1.48 + (h - 170) * 0.12 + mod.hip, 80, 142));
  const inseamCm = round1(clamp(h * 0.45 - 1.5, 65, 96));
  const torsoLengthCm = round1(clamp(h * 0.34, 52, 74));

  return {
    heightCm: round1(h),
    weightKg: round1(w),
    build,
    chestCm,
    shoulderCm,
    waistCm,
    hipCm,
    inseamCm,
    torsoLengthCm
  };
}

export function normalizeProfile(profile = {}) {
  const est = estimateBodyMeasurements({
    heightCm: profile.heightCm ?? 178,
    weightKg: profile.weightKg ?? 74,
    build: profile.build ?? 'average'
  });

  return {
    name: profile.name || 'Alex Rivera',
    handle: profile.handle || '@alex.fits',
    fitPreference: ['tailored', 'regular', 'oversized'].includes(profile.fitPreference)
      ? profile.fitPreference
      : profile.fitPreference === 'relaxed' ? 'oversized' : 'regular',
    shoeSizeUS: String(profile.shoeSizeUS || '10'),
    facePhotoDataUrl: profile.facePhotoDataUrl || null,
    bodyPhotoDataUrl: profile.bodyPhotoDataUrl || profile.photoDataUrl || null,
    photoDataUrl: profile.bodyPhotoDataUrl || profile.photoDataUrl || null,
    onboardingCompleted: Boolean(profile.onboardingCompleted),
    stylePreferences: Array.isArray(profile.stylePreferences)
      ? profile.stylePreferences.filter((s) => typeof s === 'string' && s.trim()).slice(0, 8)
      : [],
    visionProfile: profile.visionProfile || null,
    heightCm: round1(Number(profile.heightCm) || est.heightCm),
    weightKg: round1(Number(profile.weightKg) || est.weightKg),
    build: profile.build || est.build,
    chestCm: round1(Number(profile.chestCm) || est.chestCm),
    shoulderCm: round1(Number(profile.shoulderCm) || est.shoulderCm),
    waistCm: round1(Number(profile.waistCm) || est.waistCm),
    hipCm: round1(Number(profile.hipCm) || est.hipCm),
    inseamCm: round1(Number(profile.inseamCm) || est.inseamCm),
    torsoLengthCm: est.torsoLengthCm
  };
}

function getTargetUpperChestEase(intendedCut, fitPreference) {
  const shift = FIT_PREF_EASE_SHIFT[fitPreference] || 0;
  switch (intendedCut) {
    case 'tailored-athletic': return { min: 4 + shift * 0.5, ideal: 8 + shift * 0.5, max: 14 + shift };
    case 'regular-tailored':
    case 'regular-layered':   return { min: 8 + shift * 0.5, ideal: 13 + shift * 0.7, max: 20 + shift };
    case 'relaxed-tailored':
    case 'relaxed-technical': return { min: 14 + shift * 0.6, ideal: 21 + shift * 0.8, max: 30 + shift };
    case 'relaxed-boxy':      return { min: 14 + shift * 0.6, ideal: 20 + shift * 0.8, max: 29 + shift };
    case 'boxy-cropped':
    case 'oversized-cropped': return { min: 16 + shift * 0.6, ideal: 24 + shift * 0.8, max: 35 + shift };
    default:                  return { min: 10 + shift * 0.5, ideal: 16 + shift * 0.7, max: 24 + shift };
  }
}

function getTargetBottomWaistEase(intendedCut, fitPreference) {
  const shift = fitPreference === 'oversized' ? 2.5 : fitPreference === 'tailored' ? -1 : 0;
  return { min: -1 + shift, ideal: 2.5 + shift, max: 6.5 + shift };
}

/**
 * Evaluate exact garment fit on the user's body, allowing live measurement overrides
 * (e.g., when a user enters real flat-lay measurements from a listing or tweaks crop length).
 */
export function evaluateGarmentFit(garmentOrId, size, rawProfile, measurementOverride = null, customGarmentMap = {}) {
  const garment =
    typeof garmentOrId === 'string'
      ? customGarmentMap[garmentOrId] || getGarmentById(garmentOrId)
      : garmentOrId;
  const profile = normalizeProfile(rawProfile);

  if (!garment) {
    throw new Error(`Unknown garment: ${garmentOrId}`);
  }

  if (garment.isFootwear) {
    const selected = String(size || profile.shoeSizeUS || '10');
    return {
      garmentId: garment.id,
      slot: garment.slot,
      selectedSize: selected,
      recommendedSize: String(profile.shoeSizeUS || '10'),
      verdict: selected === String(profile.shoeSizeUS) ? 'Dialed In' : 'Custom Size',
      verdictTone: selected === String(profile.shoeSizeUS) ? 'ideal' : 'relaxed',
      fitScore: selected === String(profile.shoeSizeUS) ? 96 : 82,
      scaleMeter: 50,
      spec: { soleHeightCm: garment.intendedCut === 'chunky' ? 4.2 : 2.5 },
      metrics: [
        { label: 'US Size', value: `US ${selected}`, note: 'True to size' },
        { label: 'Profile', value: garment.intendedCut, note: garment.styleNotes }
      ],
      visualSummary: `US ${selected} ${garment.name} (${garment.styleNotes})`
    };
  }

  if (garment.isAccessory) {
    return {
      garmentId: garment.id,
      slot: garment.slot,
      selectedSize: 'OS',
      recommendedSize: 'OS',
      verdict: 'One Size',
      verdictTone: 'ideal',
      fitScore: 95,
      scaleMeter: 50,
      spec: {},
      metrics: [
        { label: 'Sizing', value: 'One Size', note: 'Adjustable proportion' },
        { label: 'Placement', value: garment.intendedCut, note: garment.styleNotes }
      ],
      visualSummary: `${garment.name} (${garment.styleNotes})`
    };
  }

  const validSize = SIZES.includes(size) ? size : 'M';
  const baseSpec = garment.sizes?.[validSize] || garment.sizes?.M || {};
  const spec = mergeMeasurementOverride(baseSpec, measurementOverride);

  // Upper body (outerwear / top)
  if (garment.slot === 'outerwear' || garment.slot === 'top') {
    const chestEaseCm = round1(spec.chestCm - profile.chestCm);
    const shoulderDropPerSideCm = round1((spec.shoulderCm - profile.shoulderCm) / 2);
    // Natural waist/belt line sits right around torsoLengthCm from shoulder apex
    const hemDeltaFromWaistCm = round1(spec.lengthCm - profile.torsoLengthCm);
    const isCropped = spec.lengthCm < 95 && hemDeltaFromWaistCm <= -1.5;
    const isElongated = spec.lengthCm >= 95 || hemDeltaFromWaistCm >= 8;
    const target = getTargetUpperChestEase(garment.intendedCut, profile.fitPreference);

    const { verdict, verdictTone, fitScore, scaleMeter } = scoreUpperFit(chestEaseCm, target, garment.slot, isElongated);

    const shoulderDesc =
      shoulderDropPerSideCm < -1.2
        ? `pulls inward ${Math.abs(shoulderDropPerSideCm)}cm (narrow)`
        : shoulderDropPerSideCm <= 1.2
          ? 'sits cleanly on natural shoulder bone'
          : shoulderDropPerSideCm <= 3.5
            ? `soft ${shoulderDropPerSideCm}cm drop shoulder`
            : isElongated
              ? `heavy ${shoulderDropPerSideCm}cm oversized shoulder drop`
              : `heavy ${shoulderDropPerSideCm}cm boxy shoulder drop`;

    const hemDesc =
      spec.lengthCm >= 95
        ? `longline coat hitting ${spec.lengthCm > profile.heightCm * 0.65 ? 'below knee' : 'at knee'}`
        : hemDeltaFromWaistCm <= -4
          ? `HIGH CROP — terminates ${Math.abs(hemDeltaFromWaistCm)}cm ABOVE belt/waistband, clearly exposing the full trouser waistband and belt below the crisp boxy hem`
          : hemDeltaFromWaistCm <= -1.5
            ? `CROPPED — sits ${Math.abs(hemDeltaFromWaistCm)}cm above hip/belt line, exposing the top of the trouser waistband and belt cleanly`
            : hemDeltaFromWaistCm <= 3.5
              ? `hits cleanly at belt/hip line (+${Math.max(0, hemDeltaFromWaistCm)}cm)`
              : hemDeltaFromWaistCm <= 9.5
                ? `relaxed length falling ${hemDeltaFromWaistCm}cm past waist/belt`
                : `elongated oversized drape (${hemDeltaFromWaistCm}cm below waist)`;

    const recommendedSize = findBestSize(garment, profile);

    return {
      garmentId: garment.id,
      slot: garment.slot,
      selectedSize: validSize,
      recommendedSize,
      verdict,
      verdictTone,
      fitScore,
      scaleMeter,
      spec,
      isCropped,
      deltas: {
        chestEaseCm,
        shoulderDropPerSideCm,
        hemDeltaFromWaistCm,
        garmentLengthCm: spec.lengthCm,
        sleeveCm: spec.sleeveCm || 23
      },
      metrics: [
        {
          label: 'Chest Ease',
          value: `${chestEaseCm >= 0 ? '+' : ''}${chestEaseCm}cm`,
          note: chestEaseCm < 6 ? 'Pulling / tight across chest' : chestEaseCm > 30 ? 'High boxy volume' : 'Balanced drape room'
        },
        {
          label: 'Shoulders',
          value: `${shoulderDropPerSideCm >= 0 ? '+' : ''}${shoulderDropPerSideCm}cm/side`,
          note: shoulderDesc
        },
        {
          label: isCropped ? 'Crop Line' : 'Hem Length',
          value: `${spec.lengthCm}cm`,
          note: hemDesc
        }
      ],
      visualSummary:
        `Size ${validSize} (${verdict}): ${chestEaseCm >= 0 ? '+' : ''}${chestEaseCm}cm chest ease, ` +
        `shoulder seam ${shoulderDesc}, ${hemDesc}. Fabric is ${garment.fabric} (${garment.fabricWeight}).`
    };
  }

  // Lower body (bottom)
  const waistEaseCm = round1(spec.waistCm - profile.waistCm);
  const hipEaseCm = round1(spec.hipCm - profile.hipCm);
  const inseamDeltaCm = round1(spec.inseamCm - profile.inseamCm);
  const targetWaist = getTargetBottomWaistEase(garment.intendedCut, profile.fitPreference);

  const { verdict, verdictTone, fitScore, scaleMeter } = scoreBottomFit(waistEaseCm, hipEaseCm, targetWaist);

  const breakDesc =
    inseamDeltaCm <= -3
      ? `cropped ${Math.abs(inseamDeltaCm)}cm above ankle`
      : inseamDeltaCm < 0.5
        ? 'clean no-break hem kissing shoe collar'
        : inseamDeltaCm <= 3.5
          ? `slight natural break (+${inseamDeltaCm}cm over shoe)`
          : `heavy puddled stack (+${inseamDeltaCm}cm pooling over footwear)`;

  const legDesc =
    spec.legOpeningCm >= 26
      ? `wide architectural ${spec.legOpeningCm}cm hem opening`
      : spec.legOpeningCm >= 23
        ? `relaxed straight ${spec.legOpeningCm}cm opening`
        : `tapered ${spec.legOpeningCm}cm cuff`;

  const recommendedSize = findBestSize(garment, profile);

  return {
    garmentId: garment.id,
    slot: garment.slot,
    selectedSize: validSize,
    recommendedSize,
    verdict,
    verdictTone,
    fitScore,
    scaleMeter,
    spec,
    deltas: {
      waistEaseCm,
      hipEaseCm,
      inseamDeltaCm,
      legOpeningCm: spec.legOpeningCm,
      riseCm: spec.riseCm || 31
    },
    metrics: [
      {
        label: 'Waist Ease',
        value: `${waistEaseCm >= 0 ? '+' : ''}${waistEaseCm}cm`,
        note: waistEaseCm < -1.5 ? 'Tight at waistband' : waistEaseCm > 6 ? 'Needs belt / slouchy waist' : 'Comfortable waist lock'
      },
      {
        label: 'Inseam Break',
        value: `${inseamDeltaCm >= 0 ? '+' : ''}${inseamDeltaCm}cm`,
        note: breakDesc
      },
      {
        label: 'Silhouette',
        value: `${spec.legOpeningCm}cm hem`,
        note: legDesc
      }
    ],
    visualSummary:
      `Size ${validSize} (${verdict}): waist ${waistEaseCm >= 0 ? '+' : ''}${waistEaseCm}cm ease, ` +
      `hip +${hipEaseCm}cm ease, ${legDesc}, ${breakDesc}. Fabric is ${garment.fabric}.`
  };
}

function mergeMeasurementOverride(baseSpec, override) {
  if (!override || typeof override !== 'object') return { ...baseSpec };
  const merged = { ...baseSpec };
  for (const key of ['chestCm', 'shoulderCm', 'lengthCm', 'sleeveCm', 'waistCm', 'hipCm', 'inseamCm', 'legOpeningCm', 'riseCm']) {
    if (override[key] != null && Number.isFinite(Number(override[key])) && Number(override[key]) > 0) {
      merged[key] = round1(Number(override[key]));
    }
  }
  return merged;
}

/**
 * In-Context Learning Calibration:
 * Compare target outfit garments against the user's "Owned Clothes Fit Anchors"
 * (photos of the user wearing garments they already own with known dimensions).
 */
export function computeAnchorCalibrations(outfitReport, ownedAnchors = []) {
  if (!Array.isArray(ownedAnchors) || !ownedAnchors.length) return [];
  const calibrations = [];

  for (const [slot, slotReport] of Object.entries(outfitReport.slots || {})) {
    if (!slotReport?.spec) continue;
    // Match exact slot first, or fall back to comparing top<->outerwear upper-body anchors
    const matching = ownedAnchors.filter((a) =>
      a.slot === slot || ((slot === 'top' || slot === 'outerwear') && (a.slot === 'top' || a.slot === 'outerwear'))
    );

    for (const anchor of matching) {
      const m = anchor.measurements || {};
      const spec = slotReport.spec;
      const notes = [];
      const deltas = {};

      if ((slot === 'top' || slot === 'outerwear') && (anchor.slot === 'top' || anchor.slot === 'outerwear')) {
        if (m.lengthCm && spec.lengthCm) {
          const d = round1(spec.lengthCm - Number(m.lengthCm));
          deltas.lengthDeltaCm = d;
          if (Math.abs(d) >= 1.5) {
            notes.push(
              d < 0
                ? `${Math.abs(d)}cm SHORTER than your "${anchor.label}" (hem must sit ${Math.abs(d)}cm higher on your torso)`
                : `${d}cm LONGER than your "${anchor.label}" (hem falls ${d}cm lower)`
            );
          } else {
            notes.push(`virtually identical length (${d >= 0 ? '+' : ''}${d}cm) to your "${anchor.label}"`);
          }
        }
        if (m.chestCm && spec.chestCm) {
          const d = round1(spec.chestCm - Number(m.chestCm));
          deltas.chestDeltaCm = d;
          if (Math.abs(d) >= 2) {
            notes.push(d > 0 ? `+${d}cm WIDER/boxier in chest` : `${Math.abs(d)}cm SLIMMER in chest`);
          }
        }
        if (m.shoulderCm && spec.shoulderCm) {
          const d = round1((spec.shoulderCm - Number(m.shoulderCm)) / 2);
          deltas.shoulderDropDeltaCm = d;
          if (Math.abs(d) >= 1) {
            notes.push(`${d > 0 ? '+' : ''}${d}cm shoulder drop/side vs owned piece`);
          }
        }
      } else if (slot === 'bottom' && anchor.slot === 'bottom') {
        if (m.inseamCm && spec.inseamCm) {
          const d = round1(spec.inseamCm - Number(m.inseamCm));
          deltas.inseamDeltaCm = d;
          notes.push(d > 0 ? `+${d}cm LONGER inseam (more stack)` : `${Math.abs(d)}cm SHORTER inseam`);
        }
        if (m.legOpeningCm && spec.legOpeningCm) {
          const d = round1(spec.legOpeningCm - Number(m.legOpeningCm));
          deltas.legOpeningDeltaCm = d;
          notes.push(d > 0 ? `+${d}cm WIDER leg opening` : `${Math.abs(d)}cm MORE TAPERED leg`);
        }
        if (m.waistCm && spec.waistCm) {
          const d = round1(spec.waistCm - Number(m.waistCm));
          deltas.waistDeltaCm = d;
          notes.push(`${d >= 0 ? '+' : ''}${d}cm waist difference`);
        }
      }

      if (notes.length || anchor.fitNote) {
        calibrations.push({
          anchorId: anchor.id,
          anchorLabel: anchor.label,
          anchorSlot: anchor.slot,
          targetSlot: slot,
          targetGarmentName: slotReport.garment.name,
          hasPhoto: Boolean(anchor.photoDataUrl),
          anchorFitNote: anchor.fitNote || '',
          deltas,
          summary: notes.join('; ') || `Visual reference from your owned "${anchor.label}"`
        });
      }
    }
  }

  return calibrations;
}

function scoreUpperFit(chestEaseCm, target, slot, isElongated = false) {
  const tightFloor = slot === 'outerwear' ? 6 : 2;
  if (chestEaseCm < tightFloor) {
    return { verdict: 'Too Tight', verdictTone: 'danger', fitScore: 38, scaleMeter: 12 };
  }
  if (chestEaseCm < target.min) {
    return { verdict: 'Snug / Fitted', verdictTone: 'warn', fitScore: 72, scaleMeter: 30 };
  }
  if (chestEaseCm <= target.max) {
    const dist = Math.abs(chestEaseCm - target.ideal);
    const score = Math.round(clamp(98 - dist * 1.4, 82, 99));
    const meter = Math.round(clamp(50 + ((chestEaseCm - target.ideal) / Math.max(1, target.max - target.min)) * 28, 36, 66));
    return {
      verdict: chestEaseCm > target.ideal + 3 ? 'Relaxed Dialed-In' : 'Dialed In',
      verdictTone: 'ideal',
      fitScore: score,
      scaleMeter: meter
    };
  }
  if (chestEaseCm <= target.max + 10) {
    return { verdict: isElongated ? 'Elongated Oversized' : 'Boxy Oversized', verdictTone: 'relaxed', fitScore: 79, scaleMeter: 78 };
  }
  return { verdict: 'Too Baggy / Drowning', verdictTone: 'warn', fitScore: 52, scaleMeter: 93 };
}

function scoreBottomFit(waistEaseCm, hipEaseCm, target) {
  if (waistEaseCm < -2 || hipEaseCm < 2) {
    return { verdict: 'Too Tight', verdictTone: 'danger', fitScore: 36, scaleMeter: 12 };
  }
  if (waistEaseCm < target.min) {
    return { verdict: 'Snug Waist', verdictTone: 'warn', fitScore: 70, scaleMeter: 30 };
  }
  if (waistEaseCm <= target.max) {
    const dist = Math.abs(waistEaseCm - target.ideal);
    const score = Math.round(clamp(98 - dist * 2.5, 83, 99));
    const meter = Math.round(clamp(50 + ((waistEaseCm - target.ideal) / 6) * 24, 36, 66));
    return { verdict: 'Dialed In', verdictTone: 'ideal', fitScore: score, scaleMeter: meter };
  }
  if (waistEaseCm <= target.max + 5) {
    return { verdict: 'Slouchy / Belted', verdictTone: 'relaxed', fitScore: 76, scaleMeter: 78 };
  }
  return { verdict: 'Too Loose at Waist', verdictTone: 'warn', fitScore: 48, scaleMeter: 93 };
}

function findBestSize(garment, profile) {
  let bestSize = 'M';
  let bestScore = -1;
  for (const sz of SIZES) {
    const spec = garment.sizes?.[sz];
    if (!spec) continue;
    let score = 0;
    if (garment.slot === 'outerwear' || garment.slot === 'top') {
      const target = getTargetUpperChestEase(garment.intendedCut, profile.fitPreference);
      const ease = spec.chestCm - profile.chestCm;
      score = 100 - Math.abs(ease - target.ideal) * 2;
    } else {
      const target = getTargetBottomWaistEase(garment.intendedCut, profile.fitPreference);
      const ease = spec.waistCm - profile.waistCm;
      score = 100 - Math.abs(ease - target.ideal) * 4;
    }
    if (score > bestScore) {
      bestScore = score;
      bestSize = sz;
    }
  }
  return bestSize;
}

/**
 * Evaluate an entire configured outfit (supports hidden/toggled-off slots like outerwear,
 * live measurement overrides per slot, custom garments, and owned-clothes fit anchors).
 */
export function evaluateOutfit(
  pack,
  configuredItems,
  selectedSizes = {},
  rawProfile = {},
  {
    measurementOverrides = {},
    disabledSlots = [],
    customGarments = {},
    ownedAnchors = []
  } = {}
) {
  const profile = normalizeProfile(rawProfile);
  const disabledSet = new Set(disabledSlots || []);
  const slotReports = {};
  const resolvedSizes = {};
  let totalPrice = 0;
  let scoreSum = 0;
  let scoreCount = 0;

  for (const [slot, garmentId] of Object.entries(configuredItems)) {
    if (disabledSet.has(slot) || !garmentId) continue;
    const garment = customGarments[garmentId] || getGarmentById(garmentId);
    if (!garment) continue;
    totalPrice += Number(garment.price || 0);

    const override = measurementOverrides?.[slot] || null;
    const initialEval = evaluateGarmentFit(garment, selectedSizes[slot] || 'M', profile, override, customGarments);
    const chosenSize = selectedSizes[slot] || initialEval.recommendedSize;
    const report =
      chosenSize === initialEval.selectedSize
        ? initialEval
        : evaluateGarmentFit(garment, chosenSize, profile, override, customGarments);

    slotReports[slot] = { ...report, garment };
    resolvedSizes[slot] = chosenSize;
    if (!garment.isAccessory) {
      scoreSum += report.fitScore;
      scoreCount += 1;
    }
  }

  const bundleDiscountPct = pack?.bundleDiscountPct || 0;
  const bundlePrice = Math.round(totalPrice * (1 - bundleDiscountPct / 100));
  const overallFitScore = scoreCount ? Math.round(scoreSum / scoreCount) : 90;

  const baseReport = {
    packId: pack?.id,
    profileSummary: {
      heightCm: profile.heightCm,
      weightKg: profile.weightKg,
      build: profile.build,
      fitPreference: profile.fitPreference,
      chestCm: profile.chestCm,
      shoulderCm: profile.shoulderCm,
      waistCm: profile.waistCm,
      hipCm: profile.hipCm,
      inseamCm: profile.inseamCm,
      torsoLengthCm: profile.torsoLengthCm
    },
    overallFitScore,
    totalPrice,
    bundlePrice,
    bundleDiscountPct,
    disabledSlots: [...disabledSet],
    resolvedSizes,
    slots: slotReports
  };

  baseReport.calibrations = computeAnchorCalibrations(baseReport, ownedAnchors);
  return baseReport;
}

const DEFAULT_BODY_LANDMARKS = {
  collarNeckPct: 14.5,
  shoulderApexPct: 17.5,
  naturalWaistPct: 38.0,
  beltHipLinePct: 48.0,
  crotchInseamPct: 52.0,
  kneePct: 73.0,
  anklePct: 95.0
};

const EXCLUDED_SLOT_LABELS = {
  outerwear: 'outerwear/jacket/coat layer',
  top: 'extra shirt/top layer',
  bottom: 'extra bottom layer',
  footwear: 'unconfigured footwear',
  accessory: 'bags, scarves, hats, or accessories'
};

function resolveBodyLandmarks(bodyLandmarks) {
  const resolved = { ...DEFAULT_BODY_LANDMARKS };
  if (bodyLandmarks && typeof bodyLandmarks === 'object') {
    for (const key of Object.keys(DEFAULT_BODY_LANDMARKS)) {
      const value = Number(bodyLandmarks[key]);
      if (Number.isFinite(value) && value > 0 && value < 100) {
        resolved[key] = round1(value);
      }
    }
  }
  return resolved;
}

/**
 * Compile a richly grounded multimodal prompt referencing:
 * - User identity photo
 * - 3D Parametric Blueprint / Depth Map (strict crop/hem/proportion lock!)
 * - Owned-Clothes Fit Anchor photos (in-context learning deltas!)
 * - Target Garment flat-lay & on-model reference photos (with optional model stats)
 */
export function compileTryOnPrompt({
  pack,
  outfitReport,
  scenePreset,
  poseStyle = 'editorial',
  visionProfile = null,
  bodyLandmarks = null,
  referenceManifest = [],
  hasUserPhoto = false,
  hasCanonicalTwin = false,
  hasFaceCloseUp = false,
  hasBlueprint3D = false,
  singleGarmentPreservePose = false
}) {
  const p = outfitReport.profileSummary;
  const lm = resolveBodyLandmarks(bodyLandmarks);
  const heightFt = Math.floor(p.heightCm / 30.48);
  const heightIn = Math.round((p.heightCm / 2.54) % 12);

  const refLines = referenceManifest.map((ref, idx) =>
    `- [IMAGE ${idx + 1} · ${ref.role}]: ${ref.description}`
  );

  const garmentLines = Object.entries(outfitReport.slots).map(([slot, r]) => {
    const g = r.garment;
    const swatchNote = g.swatch ? ` (exact color tone ${g.swatch})` : '';
    const modelStatNote = g.modelStats?.heightCm || g.modelStats?.wearingSize
      ? ` (On-model ref: model ${g.modelStats.heightCm ? `${g.modelStats.heightCm}cm` : ''}${g.modelStats.weightKg ? `/${g.modelStats.weightKg}kg` : ''} wearing ${g.modelStats.wearingSize || 'sample'})`
      : '';
    return `- ${slot.toUpperCase()}: ${g.brand} "${g.name}" in ${g.color}${swatchNote} — ${r.visualSummary}${modelStatNote}`;
  });

  const calibrationLines = (outfitReport.calibrations || []).map((c) =>
    `- ${c.targetSlot.toUpperCase()} vs. User's Owned "${c.anchorLabel}": ${c.summary}${c.anchorFitNote ? ` (User note on owned piece: "${c.anchorFitNote}")` : ''}`
  );

  const geometryLocks = [];
  for (const [slot, r] of Object.entries(outfitReport.slots || {})) {
    if (r.isCropped) {
      const hemPct = round1(
        clamp(
          lm.collarNeckPct + (r.deltas.garmentLengthCm / p.heightCm) * 100,
          28,
          Math.max(30, lm.beltHipLinePct - 0.5)
        )
      );
      geometryLocks.push(
        `CRITICAL CROP ENFORCEMENT (${slot.toUpperCase()}): The ${r.garment.name} is a ${r.deltas.garmentLengthCm}cm menswear boxy crop (${Math.abs(r.deltas.hemDeltaFromWaistCm)}cm shorter than a standard tee). DO NOT lengthen it over the hips — its crisp horizontal hem MUST stop cleanly at the top edge of the trouser waistband/belt so the entire belt, waistband, and top button remain completely uncovered and visible.`,
        `CRITICAL CROP & BASE-TWIN HEM OVERRIDE (${slot.toUpperCase()}): Image 1's base studio shirt is TOO LONG and hangs down over the hips — DO NOT inherit its hem length. Lift and shorten the ${r.garment.name} hem upward to ~${hemPct}% from crown (above the ${lm.beltHipLinePct}% hip/belt line) so its crisp boxy horizontal hem stops cleanly right at the upper edge of the trouser waistband and belt, leaving the full belt buckle, waistband, and trouser front fly unmistakably uncovered and visible.`
      );
    }
    if ((slot === 'top' || slot === 'outerwear') && r.deltas?.chestEaseCm != null && r.deltas.chestEaseCm <= 2) {
      geometryLocks.push(
        `TIGHT FIT LOCK (${slot.toUpperCase()}): The ${r.garment.name} has ${r.deltas.chestEaseCm}cm chest ease — render it snugly fitted and taut across the chest and torso with realistic tension creases, NOT loose or baggy.`
      );
    }
    if (
      (slot === 'top' || slot === 'outerwear') &&
      (r.deltas?.chestEaseCm >= 26 || r.deltas?.shoulderDropPerSideCm >= 4.0)
    ) {
      const isElongated = (r.deltas?.hemDeltaFromWaistCm ?? 0) >= 8 || (r.deltas?.garmentLengthCm ?? 0) >= 95;
      if (isElongated) {
        const hemPct = round1(
          clamp(
            lm.collarNeckPct + (r.deltas.garmentLengthCm / p.heightCm) * 100,
            Math.min(88, lm.beltHipLinePct + 4),
            Math.max(lm.beltHipLinePct + 6, lm.anklePct - 5)
          )
        );
        const lengthZone = hemPct >= lm.kneePct - 2 ? 'knee-length' : 'mid-thigh/knee';
        const sleeveNote = (r.deltas?.sleeveCm ?? 60) >= 45
          ? 'full-length roomy sleeves with natural wrist stack'
          : 'full-length roomy sleeves';
        geometryLocks.push(
          `ELONGATED OVERSIZED LENGTH & VOLUME LOCK (${slot.toUpperCase()} — Size ${r.selectedSize}): The ${r.garment.name} is an elongated ${r.deltas.garmentLengthCm}cm oversized piece — DO NOT shorten or crop the hem. Let the hem fall +${r.deltas.hemDeltaFromWaistCm}cm below the waist/belt line, reaching ${lengthZone} at ~${hemPct}% from crown, with generous wide oversized chest drape (+${r.deltas.chestEaseCm}cm ease standing off the torso), dropped shoulder seams (+${r.deltas.shoulderDropPerSideCm}cm/side overhanging the upper arm), ${sleeveNote}, and zero tailored waist tapering.`
        );
      } else {
        const sleeveNote = (r.deltas?.sleeveCm ?? 60) >= 45
          ? 'roomy sleeves with natural wrist stack'
          : 'roomy wide sleeves dropping toward the elbow';
        geometryLocks.push(
          `OVERSIZED VOLUME & SHOULDER-DROP LOCK (${slot.toUpperCase()} — Size ${r.selectedSize}): The ${r.garment.name} MUST look visibly oversized, NOT a standard regular fit — render wide boxy chest drape (+${r.deltas.chestEaseCm}cm chest ease standing off the torso), dropped shoulder seams overhanging the upper arm by ${r.deltas.shoulderDropPerSideCm}cm per side, ${sleeveNote}, and zero tailored waist tapering.`
        );
      }
    }
    if (slot === 'bottom' && r.deltas?.inseamDeltaCm >= -1.0) {
      geometryLocks.push(
        `TROUSER HEM & BREAK LOCK (${slot.toUpperCase()}): Render the ${r.garment.name} with uncuffed full-length hems reaching the ~${lm.anklePct}% ankle/shoe line and breaking cleanly onto the footwear (${r.deltas.inseamDeltaCm >= 0 ? `+${r.deltas.inseamDeltaCm}` : r.deltas.inseamDeltaCm}cm inseam break) — DO NOT roll, fold, or pin-roll the cuffs.`
      );
    }
  }

  const disabledSlots = outfitReport.disabledSlots || [];
  if (disabledSlots.length > 0) {
    geometryLocks.push(
      `EXCLUDED SLOTS (DO NOT RENDER): ${disabledSlots
        .map((s) => `DO NOT add any ${EXCLUDED_SLOT_LABELS[s] || s}`)
        .join('; ')}.`
    );
  }

  const poseDirection =
    poseStyle === 'fitcheck'
      ? `Straight-on relaxed fit-check stance facing camera cleanly so garment lengths, shoulder drop, and trouser break are easy to compare.`
      : `Natural candid editorial street-fashion stance (subtle relaxed weight shift or slight 3/4 turn, relaxed shoulders, one hand loosely by side or casually near pocket — NOT a stiff mugshot posture).`;

  const openingInstruction = singleGarmentPreservePose
    ? `Edit [IMAGE 1] to dress this EXACT person in the target garment shown in the product reference image while STRICTLY preserving their exact face, hair, skin tone, body build, pose, hands, framing, lower-body clothing, footwear, and background. COMPLETELY REPLACE their original top with the exact garment from the product reference image (matching color, print, graphics, neckline, sleeves, fabric texture, and exact fit measurements below).`
    : hasCanonicalTwin
      ? `Generate a single hyper-realistic 2:3 full-body fashion photograph of the EXACT person shown in the Canonical Studio Twin and Close-Up Face reference images. STRICTLY preserve their exact ethnicity, facial structure, eyes, nose, mouth, hairstyle, glasses (if worn), skin tone, and real body proportions — DO NOT alter their identity or distort their true build. COMPLETELY REPLACE their neutral base studio clothing with the complete configured outfit below.`
      : hasUserPhoto
        ? `Generate a single hyper-realistic 2:3 full-body fashion photograph of the EXACT person in the reference image(s). STRICTLY preserve their exact ethnicity, facial features, hairstyle, skin tone, and real body build — DO NOT substitute a generic model face or distort their body. COMPLETELY REPLACE all original clothing (remove any hats, phones, gym shorts, or background clutter) and dress them head-to-toe in the configured outfit below.`
        : `Generate a single hyper-realistic 2:3 full-body editorial fashion photograph of a ${heightFt}'${heightIn}" (${p.heightCm}cm, ${p.weightKg}kg, ${p.build} build) person wearing the complete configured outfit below.`;

  const sceneBlock = singleGarmentPreservePose
    ? [
        `PRESERVE POSE, FRAMING & BACKGROUND:`,
        `- Keep the exact pose, camera distance, lighting, background, and unswapped lower-body clothing from Image 1.`,
        `- Authentic fabric weave, natural creases, gravity folds, and camera grain. Zero AI plastic skin.`
      ]
    : [
        `POSE, SCENE & PHOTOGRAPHY DIRECTION:`,
        `- ${poseDirection}`,
        `- ${scenePreset?.prompt || 'Full-body street style editorial photograph in natural overcast daylight.'}`,
        `- Full head-to-toe 2:3 vertical framing showing footwear and trouser hem break clearly.`,
        `- Authentic fabric weave, natural creases, gravity folds, and camera grain. Zero AI plastic skin.`
      ];

  return [
    openingInstruction,
    ``,
    ...(hasFaceCloseUp || visionProfile?.identitySummary
      ? [
          `NON-NEGOTIABLE IDENTITY & PHYSIQUE LOCK:`,
          ...(visionProfile?.identitySummary ? [`- Face/Hair: ${visionProfile.identitySummary}`] : []),
          ...(visionProfile?.physiqueSummary ? [`- Real Observed Build: ${visionProfile.physiqueSummary}`] : []),
          ...(visionProfile?.proportionNotes ? [`- Observed Proportions: ${visionProfile.proportionNotes}`] : []),
          `- Match the user's face and true body proportions 1-to-1 from the reference photo(s) without distorting, elongating, slimming, or bulking up their body.`,
          ``
        ]
      : []),
    ...(refLines.length ? [`ATTACHED REFERENCE IMAGES (USE EACH FOR ITS EXACT ROLE):`, ...refLines, ``] : []),
    ...(hasBlueprint3D
      ? [
          `3D DEPTH/PROPORTION STRUCTURE LOCK:`,
          `- Follow the attached structural depth geometry strictly for hem heights and boxy drape, rendered 100% as a real photograph with zero CGI/mannequin artifacts.`,
          ``
        ]
      : []),
    ...geometryLocks,
    ...(geometryLocks.length ? [``] : []),
    `SUBJECT PROPORTIONS (anchor garment length & volume to this real frame):`,
    `- Height: ${p.heightCm}cm (${heightFt}'${heightIn}"), Weight: ${p.weightKg}kg, Build: ${p.build}`,
    `- Body Measurements: Chest ${p.chestCm}cm, Shoulders ${p.shoulderCm}cm, Waist ${p.waistCm}cm, Hips ${p.hipCm}cm, Inseam ${p.inseamCm}cm, Torso-to-Waist ${p.torsoLengthCm}cm`,
    ``,
    ...(calibrationLines.length
      ? [
          `IN-CONTEXT FIT CALIBRATION (COMPARED TO USER'S OWNED CLOTHES PHOTOS):`,
          ...calibrationLines,
          `- Use the user's owned-clothes anchor photo(s) to calibrate how real garment lengths sit on their exact torso/legs, then apply the exact centimeter deltas above.`,
          ``
        ]
      : []),
    `COMPLETE TARGET OUTFIT (REPLACE ALL BASE CLOTHING COMPLETELY — ZERO SHIRTLESS TORSO OR LEFTOVER SHORTS):`,
    ...garmentLines,
    ``,
    ...sceneBlock
  ].join('\n');
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function round1(v) {
  return Math.round(v * 10) / 10;
}
