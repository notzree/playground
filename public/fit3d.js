// Zero-dependency 3D Parametric Body & Garment Shell Blueprint + Depth Map Renderer
// Renders an interactive 360° 3D mannequin wearing measurement-accurate garment shells
// directly driven by user body cm + garment flat-lay cm (including exact crop lines,
// shoulder drop, boxy chest volume, coat length, and trouser hem break / puddle stack).
// Exports clean PNGs for Gemini Multi-Ref, FLUX Kontext Multi, FLUX Depth, and OpenAI Edits.

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function hexToRgb(hex = '#888888') {
  const clean = String(hex).replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '8').slice(0, 6);
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixRgb(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t)
  ];
}

/**
 * Convert an ellipse circumference (cm) and aspect ratio (depth/width) into semi-axes (rx, rz).
 * Uses Ramanujan's ellipse perimeter approximation inverse.
 */
function circumferenceToRadii(circCm, depthToWidth = 0.72) {
  const k = depthToWidth;
  // Approximate perimeter P ≈ pi * (a + b) * (1 + 3h / (10 + sqrt(4 - 3h)))
  const h = ((1 - k) / (1 + k)) ** 2;
  const factor = Math.PI * (1 + k) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
  const rx = circCm / factor;
  const rz = rx * k;
  return { rx, rz };
}

/**
 * Build a 3D mesh lofted across vertical cross-section rings.
 * Each ring: { y, rx, rz, cx=0, cz=0, openGapHalfAngle=0 }
 * If openGapHalfAngle > 0, leaves a vertical front opening (e.g. open jacket panels!) around angle = +PI/2 (+Z front).
 */
function addLoftMesh(tris, rings, colorRgb, segments = 20, { capTop = false, capBottom = false, tag = '' } = {}) {
  const ringPts = [];

  for (const r of rings) {
    const cx = r.cx || 0;
    const cz = r.cz || 0;
    const gap = r.openGapHalfAngle || 0;
    const pts = [];

    if (gap > 0) {
      // Sweep from front-right (+PI/2 + gap) all the way around back to front-left (+PI/2 - gap + 2PI)
      const startA = Math.PI / 2 + gap;
      const endA = Math.PI / 2 + Math.PI * 2 - gap;
      for (let i = 0; i <= segments; i++) {
        const a = startA + ((endA - startA) * i) / segments;
        pts.push([cx + Math.cos(a) * r.rx, r.y, cz + Math.sin(a) * r.rz]);
      }
    } else {
      for (let i = 0; i < segments; i++) {
        const a = (Math.PI * 2 * i) / segments;
        pts.push([cx + Math.cos(a) * r.rx, r.y, cz + Math.sin(a) * r.rz]);
      }
    }
    ringPts.push({ pts, open: gap > 0, center: [cx, r.y, cz] });
  }

  for (let rIdx = 0; rIdx < ringPts.length - 1; rIdx++) {
    const aRing = ringPts[rIdx];
    const bRing = ringPts[rIdx + 1];
    const count = aRing.open ? aRing.pts.length - 1 : segments;

    for (let i = 0; i < count; i++) {
      const next = aRing.open ? i + 1 : (i + 1) % segments;
      const p00 = aRing.pts[i];
      const p01 = aRing.pts[next];
      const p10 = bRing.pts[i];
      const p11 = bRing.pts[next];
      // Two triangles forming quad
      tris.push({ a: p00, b: p10, c: p11, color: colorRgb, tag });
      tris.push({ a: p00, b: p11, c: p01, color: colorRgb, tag });
    }
  }

  if (capBottom && !ringPts[0].open) {
    const r = ringPts[0];
    for (let i = 0; i < segments; i++) {
      const next = (i + 1) % segments;
      tris.push({ a: r.center, b: r.pts[next], c: r.pts[i], color: colorRgb, tag });
    }
  }
  if (capTop && !ringPts[ringPts.length - 1].open) {
    const r = ringPts[ringPts.length - 1];
    for (let i = 0; i < segments; i++) {
      const next = (i + 1) % segments;
      tris.push({ a: r.center, b: r.pts[i], c: r.pts[next], color: colorRgb, tag });
    }
  }
}

/**
 * Build a limb loft along a 3D centerline path [{ x, y, z, rx, rz }]
 */
function addTubeMesh(tris, nodes, colorRgb, segments = 14, { capEnds = true, tag = '' } = {}) {
  const rings = nodes.map((n) => ({
    y: n.y,
    cx: n.x,
    cz: n.z || 0,
    rx: n.rx,
    rz: n.rz
  }));
  addLoftMesh(tris, rings, colorRgb, segments, { capTop: capEnds, capBottom: capEnds, tag });
}

/**
 * Build complete 3D parametric human body + draped garment shells from exact cm measurements.
 */
export function buildParametricFitScene({ profile, evaluation }) {
  const H = profile.heightCm || 178;
  const inseam = profile.inseamCm || H * 0.445;
  const shoulderHalf = (profile.shoulderCm || 45) / 2;

  const chestR = circumferenceToRadii(profile.chestCm || 98, 0.72);
  const waistR = circumferenceToRadii(profile.waistCm || 81, 0.76);
  const hipR = circumferenceToRadii(profile.hipCm || 97, 0.74);

  // Key real-world anatomical Y landmarks (cm from floor)
  const yFloor = 0;
  const yAnkle = 8;
  const yKnee = inseam * 0.54;
  const yCrotch = inseam;
  const yHip = inseam + 10;
  const yNaturalWaist = H * 0.605;
  const yChest = H * 0.72;
  const yShoulder = H * 0.815;
  const yHPS = H * 0.835; // High-Point Shoulder (garment length measured down from here!)
  const yNeckTop = H * 0.87;
  const yHeadCenter = H * 0.935;
  const headR = H * 0.062;

  const slots = evaluation?.slots || {};
  const outer = slots.outerwear || null;
  const top = slots.top || null;
  const bottom = slots.bottom || null;
  const shoe = slots.footwear || null;
  const acc = slots.accessory || null;

  // Trouser waistband height driven by bottom's riseCm
  const btmRise = bottom?.spec?.riseCm || 32;
  const yWaistband = clamp(yCrotch + (btmRise - 16), yHip + 2, yNaturalWaist + 3);

  const tris = [];
  const skinColor = [198, 168, 148];
  const clayHead = [212, 186, 168];
  const beltColor = [28, 28, 32];

  // === 1. HEAD & NECK ===
  const headRings = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const phi = -Math.PI / 2 + t * Math.PI;
    const r = Math.max(0.6, Math.cos(phi) * headR * 0.86);
    headRings.push({
      y: yHeadCenter + Math.sin(phi) * headR * 1.12,
      rx: r * 0.92,
      rz: r * 1.04,
      cz: 0.6
    });
  }
  addLoftMesh(tris, headRings, clayHead, 16, { capTop: true, capBottom: true, tag: 'body' });

  addLoftMesh(tris, [
    { y: yHPS - 1.5, rx: 6.4, rz: 6.0 },
    { y: yNeckTop + 2, rx: 5.5, rz: 5.4, cz: 0.3 }
  ], skinColor, 14, { tag: 'body' });

  // === 2. ANATOMICAL TORSO (ALWAYS VISIBLE BELOW CROPPED TOPS!) ===
  addLoftMesh(tris, [
    { y: yCrotch, rx: hipR.rx * 0.95, rz: hipR.rz * 0.95 },
    { y: yHip, rx: hipR.rx, rz: hipR.rz },
    { y: yWaistband, rx: waistR.rx * 1.01, rz: waistR.rz * 1.01 },
    { y: yNaturalWaist, rx: waistR.rx, rz: waistR.rz },
    { y: yChest, rx: chestR.rx, rz: chestR.rz, cz: 0.6 },
    { y: yShoulder, rx: shoulderHalf * 0.98, rz: chestR.rz * 0.78 },
    { y: yHPS, rx: 8.5, rz: 6.8 }
  ], skinColor, 20, { capTop: true, capBottom: true, tag: 'body' });

  // === 3. ARMS & HANDS (Natural 11° relaxed A-pose so garment sleeves separate clearly) ===
  const armLen = H * 0.345;
  const elbowDrop = armLen * 0.5;
  const wristDrop = armLen;
  for (const side of [-1, 1]) {
    const sx = side * (shoulderHalf + 1.2);
    const ex = side * (shoulderHalf + 5.6);
    const wx = side * (shoulderHalf + 9.4);
    const hx = side * (shoulderHalf + 10.2);

    addTubeMesh(tris, [
      { x: sx, y: yShoulder - 1, z: -0.5, rx: 5.6, rz: 5.4 },
      { x: ex, y: yShoulder - elbowDrop, z: -0.4, rx: 4.5, rz: 4.4 },
      { x: wx, y: yShoulder - wristDrop, z: 0.8, rx: 3.4, rz: 3.2 },
      { x: hx, y: yShoulder - wristDrop - 8.5, z: 1.4, rx: 3.8, rz: 2.2 }
    ], skinColor, 12, { capEnds: true, tag: 'body' });
  }

  // === 4. LEGS (Beneath trousers, visible if pants are cropped) ===
  const legSpreadHip = hipR.rx * 0.48;
  const legSpreadFoot = hipR.rx * 0.58;
  for (const side of [-1, 1]) {
    addTubeMesh(tris, [
      { x: side * legSpreadHip, y: yCrotch + 2, z: 0, rx: 9.2, rz: 9.2 },
      { x: side * (legSpreadHip + 0.6), y: yKnee, z: 0.4, rx: 6.4, rz: 6.4 },
      { x: side * legSpreadFoot, y: yAnkle, z: 0, rx: 4.4, rz: 4.5 }
    ], skinColor, 12, { capEnds: false, tag: 'body' });
  }

  // === 5. FOOTWEAR ===
  const shoeColor = hexToRgb(shoe?.garment?.swatch || '#18181b');
  const shoeSole = hexToRgb(shoe?.garment?.accent || '#33333a');
  const soleH = shoe?.spec?.soleHeightCm || 3.4;
  for (const side of [-1, 1]) {
    const fx = side * legSpreadFoot;
    // Sole
    addLoftMesh(tris, [
      { y: yFloor, cx: fx, cz: 4.2, rx: 5.6, rz: 13.4 },
      { y: soleH, cx: fx, cz: 4.0, rx: 5.5, rz: 13.0 }
    ], shoeSole, 14, { capBottom: true, capTop: true, tag: 'footwear' });
    // Upper
    addLoftMesh(tris, [
      { y: soleH, cx: fx, cz: 3.6, rx: 5.2, rz: 12.2 },
      { y: soleH + 4.2, cx: fx, cz: 1.8, rx: 4.8, rz: 8.5 },
      { y: yAnkle + 2.5, cx: fx, cz: 0, rx: 4.7, rz: 5.2 }
    ], shoeColor, 14, { capTop: true, tag: 'footwear' });
  }

  // === 6. BOTTOMS (EXACT WAISTBAND RISE, LEG WIDTH & INSEAM BREAK / STACK) ===
  let yTrouserHem = yAnkle;
  if (bottom) {
    const btmColor = hexToRgb(bottom.garment.swatch || '#222328');
    const btmSpec = bottom.spec || { waistCm: 83, hipCm: 112, inseamCm: 79, legOpeningCm: 26, riseCm: 32 };
    const bWaistR = circumferenceToRadii(Math.max(profile.waistCm + 2, btmSpec.waistCm), 0.76);
    const bHipR = circumferenceToRadii(Math.max(profile.hipCm + 4, btmSpec.hipCm), 0.75);
    const legOpenR = clamp((btmSpec.legOpeningCm || 25) / Math.PI, 5.2, 11.5);
    const inseamDelta = (btmSpec.inseamCm || inseam) - inseam;

    // Hem Y: negative delta = cropped above ankle; positive delta = stacks/puddles onto shoe!
    yTrouserHem = clamp(yAnkle + 1.5 - inseamDelta * 0.85, soleH + 0.6, yKnee * 0.75);
    const stackBulge = inseamDelta > 2 ? clamp((inseamDelta - 1.5) * 0.45, 0, 2.8) : 0;

    // Pelvis / Waistband block
    addLoftMesh(tris, [
      { y: yCrotch - 2, rx: bHipR.rx * 0.98, rz: bHipR.rz * 0.98 },
      { y: yHip, rx: bHipR.rx, rz: bHipR.rz },
      { y: yWaistband - 2.5, rx: bWaistR.rx, rz: bWaistR.rz },
      { y: yWaistband, rx: bWaistR.rx * 0.99, rz: bWaistR.rz * 0.99 }
    ], btmColor, 20, { capTop: true, tag: 'bottom' });

    // Crisp belt/waistband trim so crop line contrast is super obvious!
    addLoftMesh(tris, [
      { y: yWaistband - 2.6, rx: bWaistR.rx + 0.45, rz: bWaistR.rz + 0.45 },
      { y: yWaistband + 0.3, rx: bWaistR.rx + 0.45, rz: bWaistR.rz + 0.45 }
    ], beltColor, 20, { tag: 'waistband' });

    // Left & Right Trouser Legs
    const thighR = Math.max(legOpenR * 1.12, bHipR.rx * 0.56);
    const kneeR = (thighR + legOpenR) * 0.5;
    for (const side of [-1, 1]) {
      const nodes = [
        { x: side * (bHipR.rx * 0.47), y: yCrotch + 2, z: 0, rx: thighR, rz: thighR * 0.94 },
        { x: side * (legSpreadHip + 0.8), y: yKnee, z: 0.4, rx: kneeR, rz: kneeR * 0.94 }
      ];
      if (stackBulge > 0.3) {
        nodes.push({
          x: side * legSpreadFoot,
          y: yTrouserHem + 8,
          z: 0.8,
          rx: legOpenR + stackBulge * 0.7,
          rz: legOpenR + stackBulge * 0.9
        });
        nodes.push({
          x: side * legSpreadFoot,
          y: yTrouserHem + 3.5,
          z: 1.4,
          rx: legOpenR + stackBulge * 1.1,
          rz: legOpenR + stackBulge * 1.2
        });
      }
      nodes.push({
        x: side * legSpreadFoot,
        y: yTrouserHem,
        z: stackBulge > 0 ? 1.8 : 0.4,
        rx: legOpenR,
        rz: legOpenR * 0.96
      });
      addTubeMesh(tris, nodes, btmColor, 16, { capEnds: false, tag: 'bottom' });
    }
  }

  // === 7. TOP LAYER (EXACT LENGTH CROP LINE, CHEST BOXY DRAPE, DROP SHOULDER & SLEEVE LENGTH) ===
  let yTopHem = null;
  if (top) {
    const topColor = hexToRgb(top.garment.swatch || '#ece7de');
    const tSpec = top.spec || { chestCm: 116, shoulderCm: 51, lengthCm: 64, sleeveCm: 23 };
    const tChestR = circumferenceToRadii(Math.max(profile.chestCm + 3, tSpec.chestCm), 0.74);
    const tShoulderHalf = Math.max(shoulderHalf + 0.8, (tSpec.shoulderCm || 50) / 2);
    const tLength = clamp(tSpec.lengthCm || 64, 38, 92);

    // Exact Y of the top hem measured straight down from High Point Shoulder!
    yTopHem = clamp(yHPS - tLength, yCrotch - 8, yChest - 4);
    const boxyHemRx = tChestR.rx * (top.garment.intendedCut?.includes('boxy') ? 0.99 : 0.92);
    const boxyHemRz = tChestR.rz * (top.garment.intendedCut?.includes('boxy') ? 0.97 : 0.90);

    addLoftMesh(tris, [
      { y: yTopHem, rx: boxyHemRx, rz: boxyHemRz, cz: 0.4 },
      { y: (yTopHem + yChest) / 2, rx: (boxyHemRx + tChestR.rx) / 2, rz: (boxyHemRz + tChestR.rz) / 2, cz: 0.5 },
      { y: yChest, rx: tChestR.rx, rz: tChestR.rz, cz: 0.6 },
      { y: yShoulder, rx: tShoulderHalf, rz: tChestR.rz * 0.82 },
      { y: yHPS, rx: 9.8, rz: 7.8 }
    ], topColor, 22, { capBottom: true, capTop: true, tag: 'top' });

    // Top Sleeves (short sleeve boxy drop OR long sleeve knit/thermal)
    const sleeveLen = clamp(tSpec.sleeveCm || 23, 14, 69);
    const isLongSleeve = sleeveLen > 40;
    const sleeveFrac = clamp(sleeveLen / armLen, 0.25, 1.02);
    const sleeveR = clamp(6.6 + (tSpec.chestCm - profile.chestCm) * 0.08, 5.8, 10.5);

    for (const side of [-1, 1]) {
      const startX = side * (tShoulderHalf - 1.2);
      const endX = side * (shoulderHalf + 1.2 + 8.4 * sleeveFrac + (tShoulderHalf - shoulderHalf) * 0.55);
      const endY = yShoulder - 1 - armLen * sleeveFrac;
      const midX = (startX + endX) / 2;
      const midY = (yShoulder - 1 + endY) / 2;

      addTubeMesh(tris, [
        { x: startX, y: yShoulder - 1.5, z: -0.3, rx: sleeveR, rz: sleeveR * 0.96 },
        { x: midX, y: midY, z: 0, rx: sleeveR * (isLongSleeve ? 0.82 : 0.95), rz: sleeveR * 0.9 },
        { x: endX, y: endY, z: 0.4, rx: isLongSleeve ? 4.8 : sleeveR * 0.92, rz: isLongSleeve ? 4.6 : sleeveR * 0.88 }
      ], topColor, 14, { capEnds: true, tag: 'top' });
    }
  }

  // === 8. OUTERWEAR LAYER (OPEN-FRONT BOXY JACKET OR LONGLINE OVERCOAT) ===
  let yOuterHem = null;
  if (outer) {
    const outColor = hexToRgb(outer.garment.swatch || '#27292d');
    const outAccent = hexToRgb(outer.garment.accent || '#4a4e54');
    const oSpec = outer.spec || { chestCm: 126, shoulderCm: 53, lengthCm: 64, sleeveCm: 62 };
    const oChestR = circumferenceToRadii(Math.max(profile.chestCm + 8, oSpec.chestCm), 0.77);
    const oShoulderHalf = Math.max(shoulderHalf + 2.2, (oSpec.shoulderCm || 53) / 2);
    const oLength = clamp(oSpec.lengthCm || 64, 46, 130);

    yOuterHem = clamp(yHPS - oLength, yAnkle + 12, yChest - 5);
    const openGap = oLength >= 95 ? 0.28 : 0.34; // Open front so inner cropped tee & waistband remain visible!

    const outRings = [
      { y: yOuterHem, rx: oChestR.rx * 1.02, rz: oChestR.rz * 1.02, cz: 0.5, openGapHalfAngle: openGap },
      { y: (yOuterHem + yChest) / 2, rx: oChestR.rx * 1.03, rz: oChestR.rz * 1.03, cz: 0.6, openGapHalfAngle: openGap * 0.95 },
      { y: yChest, rx: oChestR.rx * 1.04, rz: oChestR.rz * 1.04, cz: 0.7, openGapHalfAngle: openGap * 0.85 },
      { y: yShoulder, rx: oShoulderHalf + 1.2, rz: oChestR.rz * 0.88, openGapHalfAngle: openGap * 0.65 },
      { y: yHPS + 1.2, rx: 11.4, rz: 9.2, openGapHalfAngle: openGap * 0.5 }
    ];
    addLoftMesh(tris, outRings, outColor, 24, { tag: 'outerwear' });

    // Raised Collar
    addLoftMesh(tris, [
      { y: yHPS, rx: 10.6, rz: 8.8, openGapHalfAngle: 0.42 },
      { y: yHPS + 5.2, rx: 9.6, rz: 8.2, openGapHalfAngle: 0.52 }
    ], outAccent, 18, { tag: 'outerwear' });

    // Outerwear Sleeves
    const oSleeveFrac = clamp((oSpec.sleeveCm || 62) / armLen, 0.78, 1.08);
    const oSleeveR = clamp(7.8 + (oSpec.chestCm - profile.chestCm) * 0.09, 6.8, 12.2);
    for (const side of [-1, 1]) {
      const startX = side * (oShoulderHalf - 0.6);
      const endX = side * (shoulderHalf + 1.2 + 9.2 * oSleeveFrac + (oShoulderHalf - shoulderHalf) * 0.5);
      const endY = yShoulder - 1 - armLen * oSleeveFrac;
      const midX = (startX + endX) / 2;
      const midY = (yShoulder - 1 + endY) / 2;
      addTubeMesh(tris, [
        { x: startX, y: yShoulder - 1, z: -0.3, rx: oSleeveR, rz: oSleeveR * 0.96 },
        { x: midX, y: midY, z: 0.1, rx: oSleeveR * 0.88, rz: oSleeveR * 0.86 },
        { x: endX, y: endY, z: 0.7, rx: oSleeveR * 0.68, rz: oSleeveR * 0.66 }
      ], outColor, 14, { capEnds: true, tag: 'outerwear' });
    }
  }

  // === 9. ACCESSORY (Beanie / Scarf / Crossbody) ===
  if (acc?.garment?.id === 'acc-beanie-rib') {
    const bColor = hexToRgb(acc.garment.swatch);
    addLoftMesh(tris, [
      { y: yHeadCenter + headR * 0.18, rx: headR * 0.88, rz: headR * 0.98, cz: 0.5 },
      { y: yHeadCenter + headR * 0.75, rx: headR * 0.76, rz: headR * 0.84, cz: 0.4 },
      { y: yHeadCenter + headR * 1.22, rx: 2.2, rz: 2.2, cz: 0.2 }
    ], bColor, 16, { capTop: true, tag: 'accessory' });
  } else if (acc?.garment?.id === 'acc-mohair-scarf') {
    const sColor = hexToRgb(acc.garment.swatch);
    addLoftMesh(tris, [
      { y: yHPS - 4, rx: 12.5, rz: 10.5, cz: 1.0 },
      { y: yHPS + 4, rx: 11.2, rz: 9.8, cz: 1.0 }
    ], sColor, 16, { capTop: true, tag: 'accessory' });
  }

  return {
    tris,
    landmarks: {
      H,
      yHPS,
      yShoulder,
      yChest,
      yNaturalWaist,
      yWaistband,
      yCrotch,
      yTopHem,
      yOuterHem,
      yTrouserHem,
      shoulderHalf
    }
  };
}

/**
 * Render the 3D scene onto an HTML5 Canvas in either:
 *  - 'blueprint': Sculpted editorial 3D clay/garment model (great for interactive turntable & Gemini/FLUX Kontext Multi!)
 *  - 'depth': Pure grayscale Z-buffer depth map (great for FLUX Depth / ControlNet!)
 */
export function render3DSceneToCanvas(canvas, scene, {
  yawRad = 0,
  mode = 'blueprint',
  showGuides = false,
  topIsCropped = false,
  cropDeltaCm = 0,
  outerSize = '',
  topSize = '',
  bottomSize = ''
} = {}) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const Hpx = canvas.height;
  const Hcm = scene.landmarks.H;

  // Background
  if (mode === 'depth') {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, W, Hpx);
  } else {
    const grad = ctx.createLinearGradient(0, 0, 0, Hpx);
    grad.addColorStop(0, '#1e2026');
    grad.addColorStop(0.65, '#131418');
    grad.addColorStop(1, '#0b0c0f');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, Hpx);

    // Subtle studio floor shadow ellipse
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(W * 0.5, Hpx * 0.915, W * 0.24, Hpx * 0.022, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Perspective camera centered vertically on the body midpoint
  const camDist = 330; // cm away
  const fovScale = Hpx * 1.48;
  const centerY = Hcm * 0.51;
  const cosY = Math.cos(yawRad);
  const sinY = Math.sin(yawRad);

  function project(pt) {
    const x0 = pt[0];
    const y0 = pt[1] - centerY;
    const z0 = pt[2];
    const rx = x0 * cosY + z0 * sinY;
    const rz = -x0 * sinY + z0 * cosY;
    const depth = camDist - rz; // smaller depth = closer to camera
    const scale = fovScale / Math.max(40, depth);
    return {
      x: W * 0.5 + rx * scale,
      y: Hpx * 0.51 - y0 * scale,
      z: depth,
      rx,
      ry: y0,
      rz
    };
  }

  // Light vectors (normalized)
  const keyLight = normalize3([0.45, 0.55, 0.7]);
  const rimLight = normalize3([-0.65, 0.25, -0.7]);

  // Transform & sort triangles back-to-front
  const projected = [];
  let minDepth = Infinity;
  let maxDepth = -Infinity;

  for (const t of scene.tris) {
    const pa = project(t.a);
    const pb = project(t.b);
    const pc = project(t.c);

    // 3D rotated normal
    const ux = pb.rx - pa.rx;
    const uy = pb.ry - pa.ry;
    const uz = pb.rz - pa.rz;
    const vx = pc.rx - pa.rx;
    const vy = pc.ry - pa.ry;
    const vz = pc.rz - pa.rz;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    const nnx = nx / nLen;
    const nny = ny / nLen;
    const nnz = nz / nLen;

    // For closed surfaces, cull backfaces; for open jacket panels keep double-sided
    const isDoubleSided = t.tag === 'outerwear';
    if (!isDoubleSided && nnz < -0.18) continue;

    const flip = nnz < 0 ? -1 : 1;
    const zAvg = (pa.z + pb.z + pc.z) / 3;
    if (zAvg < minDepth) minDepth = zAvg;
    if (zAvg > maxDepth) maxDepth = zAvg;

    projected.push({
      pa,
      pb,
      pc,
      zAvg,
      nx: nnx * flip,
      ny: nny * flip,
      nz: nnz * flip,
      color: t.color,
      tag: t.tag
    });
  }

  projected.sort((a, b) => b.zAvg - a.zAvg);

  const depthSpan = Math.max(25, maxDepth - minDepth);

  for (const p of projected) {
    ctx.beginPath();
    ctx.moveTo(p.pa.x, p.pa.y);
    ctx.lineTo(p.pb.x, p.pb.y);
    ctx.lineTo(p.pc.x, p.pc.y);
    ctx.closePath();

    if (mode === 'depth') {
      // Near = bright white (248), Far = muted gray (62), Background = black (0)
      const norm = 1 - clamp((p.zAvg - minDepth) / depthSpan, 0, 1);
      const val = Math.round(62 + Math.pow(norm, 0.9) * 186);
      const c = `rgb(${val},${val},${val})`;
      ctx.fillStyle = c;
      ctx.strokeStyle = c;
      ctx.lineWidth = 0.7;
      ctx.fill();
      ctx.stroke();
    } else {
      const diff = Math.max(0, p.nx * keyLight[0] + p.ny * keyLight[1] + p.nz * keyLight[2]);
      const rim = Math.max(0, p.nx * rimLight[0] + p.ny * rimLight[1] + p.nz * rimLight[2]);
      const intensity = clamp(0.36 + diff * 0.62 + rim * 0.16, 0.25, 1.18);
      const shaded = [
        clamp(Math.round(p.color[0] * intensity), 0, 255),
        clamp(Math.round(p.color[1] * intensity), 0, 255),
        clamp(Math.round(p.color[2] * intensity), 0, 255)
      ];
      const finalRgb = p.tag === 'waistband' ? mixRgb(shaded, [212, 255, 42], 0.12) : shaded;
      const c = `rgb(${finalRgb[0]},${finalRgb[1]},${finalRgb[2]})`;
      ctx.fillStyle = c;
      ctx.strokeStyle = c;
      ctx.lineWidth = 0.65;
      ctx.fill();
      ctx.stroke();
    }
  }

  // Optional interactive measurement guides (NEVER included in clean PNG exports sent to AI!)
  if (showGuides && mode === 'blueprint') {
    const lm = scene.landmarks;
    const drawHLine = (yCm, color, label, alignRight = false) => {
      if (yCm == null) return;
      const pt = project([0, yCm, 14]);
      const y = pt.y;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.3;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(W * 0.12, y);
      ctx.lineTo(W * 0.88, y);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      const pad = 6;
      const tw = ctx.measureText(label).width;
      const bx = alignRight ? W * 0.88 - tw - pad * 2 : W * 0.12;
      ctx.fillStyle = 'rgba(9,9,11,0.86)';
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      roundRect(ctx, bx, y - 19, tw + pad * 2, 17, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.fillText(label, bx + pad, y - 7);
      ctx.restore();
    };

    drawHLine(lm.yWaistband, 'rgba(255,255,255,0.55)', 'WAISTBAND / BELT', true);
    if (lm.yTopHem != null) {
      drawHLine(
        lm.yTopHem,
        topIsCropped ? '#d4ff2a' : '#63e6ff',
        topIsCropped ? `TOP CROP (${cropDeltaCm}cm ABOVE BELT)` : `TOP HEM (${topSize || 'M'})`,
        false
      );
    }
    if (lm.yOuterHem != null) {
      drawHLine(lm.yOuterHem, '#ffb84d', `OUTER HEM (${outerSize || 'M'})`, true);
    }
    if (lm.yTrouserHem != null) {
      drawHLine(lm.yTrouserHem, '#fafaf9', `TROUSER BREAK (${bottomSize || 'M'})`, false);
    }
  }
}

/**
 * Offscreen export helper: returns clean PNG data URLs (no HUD text!)
 * for both the 3D Blueprint and the Z-Buffer Depth Map.
 */
export function exportClean3DGuides({ profile, evaluation, yawRad = 0, width = 768, height = 1152 }) {
  const scene = buildParametricFitScene({ profile, evaluation });
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  render3DSceneToCanvas(canvas, scene, { yawRad, mode: 'blueprint', showGuides: false });
  const blueprintPngDataUrl = canvas.toDataURL('image/png');

  render3DSceneToCanvas(canvas, scene, { yawRad, mode: 'depth', showGuides: false });
  const depthMapPngDataUrl = canvas.toDataURL('image/png');

  return { blueprintPngDataUrl, depthMapPngDataUrl };
}

function normalize3([x, y, z]) {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
