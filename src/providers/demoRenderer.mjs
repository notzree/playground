// Parametric Demo Studio Renderer
// Produces a crisp editorial SVG lookbook preview whose silhouette proportions
// visibly respond to the exact computed sizing deltas (chest ease, shoulder drop,
// hem length, trouser width, and inseam break) so M vs XL is immediately visible
// even before adding a live AI API key.

function esc(str = '') {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

const SCENE_BACKDROPS = {
  'soho-daylight': {
    bgTop: '#24272c',
    bgMid: '#181a1f',
    bgBot: '#0f1013',
    glow: '#d4ff2a',
    glowOpacity: '0.10',
    floor: '#1a1c21',
    label: 'SOHO DAYLIGHT · 50MM'
  },
  'tokyo-dusk': {
    bgTop: '#141c2c',
    bgMid: '#1a1a2e',
    bgBot: '#0d0f18',
    glow: '#63e6ff',
    glowOpacity: '0.16',
    floor: '#141926',
    label: 'TOKYO DUSK · 85MM'
  },
  'studio-editorial': {
    bgTop: '#2a2928',
    bgMid: '#1c1b1a',
    bgBot: '#121110',
    glow: '#e6c79c',
    glowOpacity: '0.14',
    floor: '#201f1e',
    label: 'STUDIO CYCLORAMA · SOFTBOX'
  },
  'mirror-check': {
    bgTop: '#23201e',
    bgMid: '#171514',
    bgBot: '#0e0d0c',
    glow: '#f5d0a9',
    glowOpacity: '0.12',
    floor: '#1a1816',
    label: 'LOFT MIRROR CHECK · NATURAL'
  }
};

export function renderDemoTryOnSvg({ pack, outfitReport, scenePreset, userPhotoDataUrl, sizeBadge }) {
  const scene = SCENE_BACKDROPS[scenePreset?.id] || SCENE_BACKDROPS['soho-daylight'];
  const slots = outfitReport.slots || {};
  const outer = slots.outerwear;
  const top = slots.top;
  const bottom = slots.bottom;
  const shoe = slots.footwear;
  const acc = slots.accessory;

  // Compute parametric silhouette geometry from real centimeter deltas
  const outerEase = outer?.deltas?.chestEaseCm ?? 22;
  const outerDrop = outer?.deltas?.shoulderDropPerSideCm ?? 3;
  const outerLen = outer?.deltas?.garmentLengthCm ?? 64;
  const isLongCoat = outerLen >= 95;

  const topEase = top?.deltas?.chestEaseCm ?? 16;
  const btmOpening = bottom?.deltas?.legOpeningCm ?? 26;
  const btmInseamDelta = bottom?.deltas?.inseamDeltaCm ?? 1.5;

  // Map physical ease to visual pixel width/length on a 720x1080 canvas (center x=360)
  const shoulderHalf = Math.round(clamp(96 + outerDrop * 5.2, 82, 134));
  const torsoHalf = Math.round(clamp(76 + outerEase * 1.15, 68, 126));
  const outerHemY = isLongCoat
    ? Math.round(clamp(720 + (outerLen - 110) * 3.5, 690, 815))
    : Math.round(clamp(515 + (outerLen - 63) * 4.5, 470, 590));
  const topHemY = Math.round(clamp(545 + ((top?.deltas?.garmentLengthCm ?? 70) - 68) * 3.5, 510, 610));
  const innerTorsoHalf = Math.round(clamp(62 + topEase * 0.85, 56, 94));
  const sleeveLenY = Math.round(clamp(540 + outerDrop * 6.5, 515, 610));
  const sleeveWidth = Math.round(clamp(34 + outerEase * 0.45, 28, 56));

  const legWidth = Math.round(clamp(46 + (btmOpening - 20) * 3.2, 40, 84));
  const trouserHemY = Math.round(clamp(875 + btmInseamDelta * 5.5, 835, 922));
  const hasStack = btmInseamDelta >= 2.5;

  const outerColor = outer?.garment?.swatch || '#2a2d33';
  const outerAccent = outer?.garment?.accent || '#4b505a';
  const topColor = top?.garment?.swatch || '#e8e4dc';
  const btmColor = bottom?.garment?.swatch || '#1e1f23';
  const btmAccent = bottom?.garment?.accent || '#3a3d45';
  const shoeColor = shoe?.garment?.swatch || '#151518';
  const shoeAccent = shoe?.garment?.accent || '#383840';
  const accColor = acc?.garment?.swatch || '#1f2126';
  const accAccent = acc?.garment?.accent || '#9da3ae';

  const safePhoto =
    typeof userPhotoDataUrl === 'string' && /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(userPhotoDataUrl)
      ? userPhotoDataUrl
      : null;

  const chestEaseTxt = `${outerEase >= 0 ? '+' : ''}${outerEase}cm EASE`;
  const shoulderTxt = `${outerDrop >= 0 ? '+' : ''}${outerDrop}cm DROP`;
  const breakTxt =
    btmInseamDelta <= -2
      ? `CROPPED ${Math.abs(btmInseamDelta)}cm`
      : btmInseamDelta >= 2.5
        ? `STACK +${btmInseamDelta}cm`
        : `CLEAN BREAK`;

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 1080" width="720" height="1080">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${scene.bgTop}"/>
      <stop offset="55%" stop-color="${scene.bgMid}"/>
      <stop offset="100%" stop-color="${scene.bgBot}"/>
    </linearGradient>
    <radialGradient id="spot" cx="50%" cy="28%" r="55%">
      <stop offset="0%" stop-color="${scene.glow}" stop-opacity="${scene.glowOpacity}"/>
      <stop offset="100%" stop-color="${scene.glow}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="coatShade" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${outerAccent}" stop-opacity="0.35"/>
      <stop offset="28%" stop-color="${outerColor}" stop-opacity="1"/>
      <stop offset="72%" stop-color="${outerColor}" stop-opacity="1"/>
      <stop offset="100%" stop-color="#050507" stop-opacity="0.55"/>
    </linearGradient>
    <linearGradient id="pantShade" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${btmAccent}" stop-opacity="0.4"/>
      <stop offset="40%" stop-color="${btmColor}" stop-opacity="1"/>
      <stop offset="100%" stop-color="#050507" stop-opacity="0.55"/>
    </linearGradient>
    <clipPath id="faceClip">
      <circle cx="360" cy="196" r="46"/>
    </clipPath>
    <clipPath id="photoRefClip">
      <rect x="556" y="84" width="128" height="164" rx="16"/>
    </clipPath>
  </defs>

  <!-- Studio Backdrop -->
  <rect width="720" height="1080" fill="url(#bg)"/>
  <rect width="720" height="1080" fill="url(#spot)"/>

  <!-- Architectural Perspective Grid -->
  <g stroke="rgba(255,255,255,0.045)" stroke-width="1">
    <line x1="0" y1="880" x2="720" y2="880"/>
    <line x1="0" y1="935" x2="720" y2="935"/>
    <line x1="0" y1="1000" x2="720" y2="1000"/>
    <line x1="180" y1="0" x2="180" y2="880"/>
    <line x1="540" y1="0" x2="540" y2="880"/>
  </g>
  <ellipse cx="360" cy="952" rx="175" ry="26" fill="rgba(0,0,0,0.52)"/>

  <!-- Editorial Header Watermark -->
  <text x="36" y="54" fill="rgba(255,255,255,0.5)" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="13" letter-spacing="2.4">${esc(pack?.dropCode || 'FITDROP')} // ${esc(scene.label)}</text>
  <text x="36" y="76" fill="#fafaf9" font-family="system-ui, -apple-system, sans-serif" font-size="22" font-weight="700">${esc(pack?.title || 'Configured Fit')}</text>

  ${sizeBadge ? `
  <g transform="translate(36, 94)">
    <rect width="178" height="32" rx="16" fill="#d4ff2a"/>
    <text x="89" y="21" text-anchor="middle" fill="#09090b" font-family="ui-monospace, monospace" font-size="13" font-weight="800" letter-spacing="1.2">${esc(sizeBadge)}</text>
  </g>` : ''}

  ${safePhoto ? `
  <!-- User Reference Portrait Badge -->
  <g>
    <rect x="554" y="82" width="132" height="168" rx="18" fill="#121215" stroke="rgba(255,255,255,0.22)" stroke-width="1.5"/>
    <image href="${safePhoto}" x="556" y="84" width="128" height="164" preserveAspectRatio="xMidYMid slice" clip-path="url(#photoRefClip)"/>
    <rect x="564" y="220" width="112" height="22" rx="11" fill="rgba(9,9,11,0.78)"/>
    <text x="620" y="235" text-anchor="middle" fill="#d4ff2a" font-family="ui-monospace, monospace" font-size="10" font-weight="700" letter-spacing="1">YOUR REF PHOTO</text>
  </g>` : ''}

  <!-- === PARAMETRIC FULL-BODY SILHOUETTE === -->
  <!-- Neck & Head -->
  <rect x="342" y="232" width="36" height="36" rx="14" fill="#c9a892"/>
  ${safePhoto
    ? `<circle cx="360" cy="196" r="48" fill="#18181c" stroke="rgba(255,255,255,0.28)" stroke-width="2"/>
       <image href="${safePhoto}" x="314" y="150" width="92" height="92" preserveAspectRatio="xMidYMin slice" clip-path="url(#faceClip)"/>`
    : `<circle cx="360" cy="196" r="46" fill="#d4b59e"/>
       <path d="M316 188 C320 148, 400 148, 404 188 C392 172, 330 172, 316 188 Z" fill="#1e1c1b"/>`}

  ${acc?.garment?.id === 'acc-beanie-rib' ? `
  <!-- Beanie Accessory -->
  <path d="M312 184 C314 140, 406 140, 408 184 Z" fill="${accColor}" stroke="${accAccent}" stroke-width="1.5"/>
  <rect x="310" y="172" width="100" height="16" rx="8" fill="${accColor}" stroke="${accAccent}" stroke-width="1"/>` : ''}

  <!-- Footwear -->
  <g>
    <path d="M${346 - legWidth * 0.55} 916 L${346 + legWidth * 0.28} 916 L${346 + legWidth * 0.34} 948 C${346 + legWidth * 0.1} 958, ${346 - legWidth * 0.72} 958, ${346 - legWidth * 0.78} 945 Z" fill="${shoeColor}" stroke="${shoeAccent}" stroke-width="2"/>
    <path d="M${374 - legWidth * 0.28} 916 L${374 + legWidth * 0.55} 916 L${374 + legWidth * 0.78} 945 C${374 + legWidth * 0.72} 958, ${374 - legWidth * 0.1} 958, ${374 - legWidth * 0.34} 948 Z" fill="${shoeColor}" stroke="${shoeAccent}" stroke-width="2"/>
    <!-- Sole detail -->
    <rect x="${346 - legWidth * 0.78}" y="944" width="${legWidth * 1.12}" height="10" rx="4" fill="#09090b" stroke="${shoeAccent}" stroke-width="1"/>
    <rect x="${374 - legWidth * 0.34}" y="944" width="${legWidth * 1.12}" height="10" rx="4" fill="#09090b" stroke="${shoeAccent}" stroke-width="1"/>
  </g>

  <!-- Trousers / Bottoms (Width & Break Driven by Real Measurements) -->
  <g>
    <!-- Left Leg -->
    <path d="M${358 - Math.round(innerTorsoHalf * 0.92)} 540 L358 540 L352 ${trouserHemY} L${352 - legWidth} ${trouserHemY} Z" fill="url(#pantShade)" stroke="${btmAccent}" stroke-width="1.5"/>
    <!-- Right Leg -->
    <path d="M362 540 L${362 + Math.round(innerTorsoHalf * 0.92)} 540 L${368 + legWidth} ${trouserHemY} L368 ${trouserHemY} Z" fill="url(#pantShade)" stroke="${btmAccent}" stroke-width="1.5"/>
    <!-- Waistband -->
    <rect x="${360 - Math.round(innerTorsoHalf * 0.94)}" y="528" width="${Math.round(innerTorsoHalf * 1.88)}" height="22" rx="4" fill="${btmColor}" stroke="${btmAccent}" stroke-width="1.2"/>
    ${hasStack ? `
    <!-- Stacked Fabric Creases at Ankle -->
    <path d="M${352 - legWidth + 4} ${trouserHemY - 18} Q${352 - legWidth * 0.5} ${trouserHemY - 8} 348 ${trouserHemY - 16}" stroke="rgba(255,255,255,0.22)" stroke-width="2" fill="none"/>
    <path d="M372 ${trouserHemY - 16} Q${368 + legWidth * 0.5} ${trouserHemY - 8} ${368 + legWidth - 4} ${trouserHemY - 18}" stroke="rgba(255,255,255,0.22)" stroke-width="2" fill="none"/>` : ''}
  </g>

  <!-- Inner Top Layer (Visible Center Placket + Hem Peek Below Cropped Jacket) -->
  <path d="M${360 - innerTorsoHalf} 274 L${360 + innerTorsoHalf} 274 L${360 + Math.round(innerTorsoHalf * 0.98)} ${topHemY} L${360 - Math.round(innerTorsoHalf * 0.98)} ${topHemY} Z" fill="${topColor}" stroke="rgba(0,0,0,0.18)" stroke-width="1.5"/>

  <!-- Outerwear Sleeves (Driven by Shoulder Drop + Chest Ease) -->
  <g>
    <!-- Left Sleeve -->
    <path d="M${360 - shoulderHalf} 278 L${360 - shoulderHalf - sleeveWidth * 0.95} ${sleeveLenY} L${360 - shoulderHalf + sleeveWidth * 0.25} ${sleeveLenY + 6} L${360 - torsoHalf + 10} 370 Z" fill="${outerColor}" stroke="${outerAccent}" stroke-width="1.5"/>
    <!-- Right Sleeve -->
    <path d="M${360 + shoulderHalf} 278 L${360 + shoulderHalf + sleeveWidth * 0.95} ${sleeveLenY} L${360 + shoulderHalf - sleeveWidth * 0.25} ${sleeveLenY + 6} L${360 + torsoHalf - 10} 370 Z" fill="${outerColor}" stroke="${outerAccent}" stroke-width="1.5"/>
    <!-- Hands -->
    <ellipse cx="${360 - shoulderHalf - sleeveWidth * 0.35}" cy="${sleeveLenY + 14}" rx="13" ry="18" fill="#c9a892"/>
    <ellipse cx="${360 + shoulderHalf + sleeveWidth * 0.35}" cy="${sleeveLenY + 14}" rx="13" ry="18" fill="#c9a892"/>
  </g>

  <!-- Outerwear Body Panels (Open Front to Reveal Layered Top) -->
  <g>
    <!-- Left Panel -->
    <path d="M332 264 L${360 - shoulderHalf} 278 L${360 - torsoHalf} ${outerHemY} L336 ${outerHemY} Z" fill="url(#coatShade)" stroke="${outerAccent}" stroke-width="1.5"/>
    <!-- Right Panel -->
    <path d="M388 264 L${360 + shoulderHalf} 278 L${360 + torsoHalf} ${outerHemY} L384 ${outerHemY} Z" fill="url(#coatShade)" stroke="${outerAccent}" stroke-width="1.5"/>
    <!-- Collar / Lapel -->
    <path d="M332 264 L344 252 L338 308 L322 296 Z" fill="${outerAccent}" opacity="0.85"/>
    <path d="M388 264 L376 252 L382 308 L398 296 Z" fill="${outerAccent}" opacity="0.85"/>
  </g>

  ${acc?.garment?.id === 'acc-silver-crossbody' ? `
  <!-- Crossbody Sling Accessory -->
  <path d="M${360 - shoulderHalf * 0.72} 276 L${360 + torsoHalf * 0.78} 495" stroke="${accColor}" stroke-width="18" stroke-linecap="round"/>
  <rect x="342" y="376" width="38" height="22" rx="4" fill="${accAccent}" transform="rotate(36 361 387)"/>` : ''}

  ${acc?.garment?.id === 'acc-mohair-scarf' ? `
  <!-- Mohair Scarf Accessory -->
  <path d="M326 264 Q360 288 394 264 L388 430 L368 424 L372 294 L348 294 L342 412 L322 406 Z" fill="${accColor}" opacity="0.92" stroke="${accAccent}" stroke-width="1"/>` : ''}

  <!-- === EXACT FIT TELEMETRY CALLOUTS === -->
  <g font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11.5" font-weight="700">
    <!-- Shoulder Callout -->
    <line x1="${360 - shoulderHalf}" y1="278" x2="108" y2="278" stroke="#d4ff2a" stroke-width="1.2" stroke-dasharray="4 4"/>
    <circle cx="${360 - shoulderHalf}" cy="278" r="4.5" fill="#d4ff2a"/>
    <rect x="32" y="254" width="166" height="46" rx="10" fill="rgba(9,9,11,0.84)" stroke="rgba(212,255,42,0.45)"/>
    <text x="44" y="273" fill="rgba(255,255,255,0.55)" font-size="10">OUTER · SIZE ${esc(outer?.selectedSize || 'M')}</text>
    <text x="44" y="290" fill="#d4ff2a">${esc(shoulderTxt)}</text>

    <!-- Chest Ease Callout -->
    <line x1="${360 + torsoHalf}" y1="392" x2="554" y2="392" stroke="#63e6ff" stroke-width="1.2" stroke-dasharray="4 4"/>
    <circle cx="${360 + torsoHalf}" cy="392" r="4.5" fill="#63e6ff"/>
    <rect x="520" y="368" width="168" height="46" rx="10" fill="rgba(9,9,11,0.84)" stroke="rgba(99,230,255,0.45)"/>
    <text x="532" y="387" fill="rgba(255,255,255,0.55)" font-size="10">TORSO DRAPE</text>
    <text x="532" y="404" fill="#63e6ff">${esc(chestEaseTxt)}</text>

    <!-- Hem Break Callout -->
    <line x1="${368 + legWidth}" y1="${trouserHemY}" x2="538" y2="${trouserHemY}" stroke="#fafaf9" stroke-width="1.2" stroke-dasharray="4 4"/>
    <circle cx="${368 + legWidth}" cy="${trouserHemY}" r="4.5" fill="#fafaf9"/>
    <rect x="514" y="${trouserHemY - 24}" width="174" height="46" rx="10" fill="rgba(9,9,11,0.84)" stroke="rgba(255,255,255,0.28)"/>
    <text x="526" y="${trouserHemY - 5}" fill="rgba(255,255,255,0.55)" font-size="10">BOTTOM · SIZE ${esc(bottom?.selectedSize || 'M')}</text>
    <text x="526" y="${trouserHemY + 12}" fill="#fafaf9">${esc(breakTxt)}</text>
  </g>

  <!-- Bottom Editorial Spec Footer -->
  <rect x="28" y="990" width="664" height="64" rx="16" fill="rgba(9,9,11,0.86)" stroke="rgba(255,255,255,0.14)"/>
  <circle cx="54" cy="1022" r="6" fill="#d4ff2a"/>
  <text x="72" y="1017" fill="#fafaf9" font-family="system-ui, -apple-system, sans-serif" font-size="14" font-weight="700">DEMO FIT TWIN · PARAMETRIC SILHOUETTE</text>
  <text x="72" y="1037" fill="rgba(255,255,255,0.62)" font-family="ui-monospace, monospace" font-size="11.5">FIT SCORE ${outfitReport.overallFitScore}/100 · ADD GEMINI / FAL / OPENAI KEY IN SETTINGS FOR PHOTOREAL AI</text>
</svg>`;

  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}
