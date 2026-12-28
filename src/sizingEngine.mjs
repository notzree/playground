// Exact-Sizing & Garment-vs-Body Fit Engine
// Computes real centimeter ease deltas, fit verdicts, size recommendations,
// and measurement-grounded visual prompts for frontier image models.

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

/**
 * Estimate anthropometric body measurements from height, weight, and build
 * so onboarding takes 10 seconds while still allowing exact manual overrides.
 */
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

/**
 * Normalize a user profile by filling any omitted measurements from the estimator.
 */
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
      : 'relaxed' === profile.fitPreference ? 'oversized' : 'regular',
    shoeSizeUS: String(profile.shoeSizeUS || '10'),
    photoDataUrl: profile.photoDataUrl || null,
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

/**
 * Determine target ease range based on garment cut + user's fit preference.
 */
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
    case 'oversized-cropped': return { min: 18 + shift * 0.6, ideal: 26 + shift * 0.8, max: 36 + shift };
    default:                  return { min: 10 + shift * 0.5, ideal: 16 + shift * 0.7, max: 24 + shift };
  }
}

function getTargetBottomWaistEase(intendedCut, fitPreference) {
  const shift = fitPreference === 'oversized' ? 2.5 : fitPreference === 'tailored' ? -1 : 0;
  return { min: -1 + shift, ideal: 2.5 + shift, max: 6.5 + shift };
}

/**
 * Evaluate exact garment fit on the user's body for a single item + selected size.
 */
export function evaluateGarmentFit(garmentOrId, size, rawProfile) {
  const garment = typeof garmentOrId === 'string' ? getGarmentById(garmentOrId) : garmentOrId;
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
      scaleMeter: 50, // 0=too tight, 50=ideal, 100=too big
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
      metrics: [
        { label: 'Sizing', value: 'One Size', note: 'Adjustable proportion' },
        { label: 'Placement', value: garment.intendedCut, note: garment.styleNotes }
      ],
      visualSummary: `${garment.name} (${garment.styleNotes})`
    };
  }

  const validSize = SIZES.includes(size) ? size : 'M';
  const spec = garment.sizes[validSize];

  // Upper body (outerwear / top)
  if (garment.slot === 'outerwear' || garment.slot === 'top') {
    const chestEaseCm = round1(spec.chestCm - profile.chestCm);
    const shoulderDropPerSideCm = round1((spec.shoulderCm - profile.shoulderCm) / 2);
    const hemDeltaFromWaistCm = round1(spec.lengthCm - profile.torsoLengthCm);
    const target = getTargetUpperChestEase(garment.intendedCut, profile.fitPreference);

    const { verdict, verdictTone, fitScore, scaleMeter } = scoreUpperFit(chestEaseCm, target, garment.slot);

    const shoulderDesc =
      shoulderDropPerSideCm < -1.2
        ? `pulls inward ${Math.abs(shoulderDropPerSideCm)}cm (narrow)`
        : shoulderDropPerSideCm <= 1.2
          ? 'sits cleanly on natural shoulder bone'
          : shoulderDropPerSideCm <= 3.5
            ? `soft ${shoulderDropPerSideCm}cm drop shoulder`
            : `heavy ${shoulderDropPerSideCm}cm boxy shoulder drop`;

    const hemDesc =
      spec.lengthCm >= 95
        ? `longline coat hitting ${spec.lengthCm > profile.heightCm * 0.65 ? 'below knee' : 'at knee'}`
        : hemDeltaFromWaistCm < -2
          ? `cropped ${Math.abs(hemDeltaFromWaistCm)}cm above belt line`
          : hemDeltaFromWaistCm <= 4
            ? `hits cleanly at hip/belt line (+${Math.max(0, hemDeltaFromWaistCm)}cm)`
            : hemDeltaFromWaistCm <= 10
              ? `relaxed length falling ${hemDeltaFromWaistCm}cm past hip`
              : `elongated oversized drape (${hemDeltaFromWaistCm}cm below hip)`;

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
      deltas: {
        chestEaseCm,
        shoulderDropPerSideCm,
        hemDeltaFromWaistCm,
        garmentLengthCm: spec.lengthCm
      },
      metrics: [
        {
          label: 'Chest Ease',
          value: `${chestEaseCm >= 0 ? '+' : ''}${chestEaseCm}cm`,
          note: chestEaseCm < 6 ? 'Pulling / tight across chest' : chestEaseCm > 30 ? 'High oversized volume' : 'Balanced drape room'
        },
        {
          label: 'Shoulders',
          value: `${shoulderDropPerSideCm >= 0 ? '+' : ''}${shoulderDropPerSideCm}cm/side`,
          note: shoulderDesc
        },
        {
          label: 'Hem Length',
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
    deltas: {
      waistEaseCm,
      hipEaseCm,
      inseamDeltaCm,
      legOpeningCm: spec.legOpeningCm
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

function scoreUpperFit(chestEaseCm, target, slot) {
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
    return { verdict: 'Boxy Oversized', verdictTone: 'relaxed', fitScore: 79, scaleMeter: 78 };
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
    const spec = garment.sizes[sz];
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
 * Evaluate an entire configured outfit and compute recommended default sizes if omitted.
 */
export function evaluateOutfit(pack, configuredItems, selectedSizes = {}, rawProfile = {}) {
  const profile = normalizeProfile(rawProfile);
  const slotReports = {};
  const resolvedSizes = {};
  let totalPrice = 0;
  let scoreSum = 0;
  let scoreCount = 0;

  for (const [slot, garmentId] of Object.entries(configuredItems)) {
    const garment = getGarmentById(garmentId);
    if (!garment) continue;
    totalPrice += garment.price;

    // Pick user's selected size, or fall back to recommended size for their body!
    const initialEval = evaluateGarmentFit(garment, selectedSizes[slot] || 'M', profile);
    const chosenSize = selectedSizes[slot] || initialEval.recommendedSize;
    const report = chosenSize === initialEval.selectedSize
      ? initialEval
      : evaluateGarmentFit(garment, chosenSize, profile);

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

  return {
    packId: pack?.id,
    profileSummary: {
      heightCm: profile.heightCm,
      weightKg: profile.weightKg,
      build: profile.build,
      fitPreference: profile.fitPreference,
      chestCm: profile.chestCm,
      shoulderCm: profile.shoulderCm,
      waistCm: profile.waistCm,
      inseamCm: profile.inseamCm
    },
    overallFitScore,
    totalPrice,
    bundlePrice,
    bundleDiscountPct,
    resolvedSizes,
    slots: slotReports
  };
}

/**
 * Compile a measurement-grounded, photorealistic editorial try-on prompt
 * for frontier multi-reference models (Gemini Image, FLUX.2, GPT Image, FASHN).
 */
export function compileTryOnPrompt({ pack, outfitReport, scenePreset, hasUserPhoto }) {
  const p = outfitReport.profileSummary;
  const heightFt = Math.floor(p.heightCm / 30.48);
  const heightIn = Math.round((p.heightCm / 2.54) % 12);

  const garmentLines = Object.entries(outfitReport.slots).map(([slot, r]) => {
    const g = r.garment;
    return `- ${slot.toUpperCase()}: ${g.brand} "${g.name}" in ${g.color} — ${r.visualSummary}`;
  });

  return [
    hasUserPhoto
      ? `Generate a hyper-realistic full-body fashion photograph of the EXACT person in the reference photo (strictly preserve their face, hairstyle, skin tone, proportions, and identity) wearing the complete configured outfit below.`
      : `Generate a hyper-realistic full-body editorial fashion photograph of a ${heightFt}'${heightIn}" (${p.heightCm}cm, ${p.weightKg}kg, ${p.build} build) person wearing the complete configured outfit below.`,
    ``,
    `SUBJECT PROPORTIONS (anchor garment scale accurately to this exact frame):`,
    `- Height: ${p.heightCm}cm (${heightFt}'${heightIn}"), Weight: ${p.weightKg}kg, Build: ${p.build}`,
    `- Body Measurements: Chest ${p.chestCm}cm, Shoulders ${p.shoulderCm}cm, Waist ${p.waistCm}cm, Inseam ${p.inseamCm}cm`,
    ``,
    `EXACT GARMENTS & PHYSICAL SIZING DRAPE (DO NOT auto-tailor away intentional tightness or oversize):`,
    ...garmentLines,
    ``,
    `SCENE & PHOTOGRAPHY DIRECTION:`,
    `- ${scenePreset?.prompt || 'Full-body street style editorial photograph in natural overcast daylight.'}`,
    `- Full head-to-toe framing showing footwear and trouser hem break clearly.`,
    `- Realistic fabric gravity, creases, tension folds, matte/sheen contrast, and natural contact shadows. Zero CGI gloss or AI plastic skin.`
  ].join('\n');
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function round1(v) {
  return Math.round(v * 10) / 10;
}
