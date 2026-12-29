// Curated Weekly Fashion Packs Catalog with exact garment measurements per size

export const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
export const SHOE_SIZES = ['7', '8', '9', '10', '11', '12', '13'];

export const SCENE_PRESETS = [
  {
    id: 'soho-daylight',
    label: 'SoHo Daylight',
    prompt: 'Candid editorial street-style photograph on a cobblestone SoHo Manhattan street in crisp overcast daylight, natural 50mm lens depth of field, subtle film grain, authentic skin and fabric textures.'
  },
  {
    id: 'tokyo-dusk',
    label: 'Tokyo Dusk',
    prompt: 'Moody blue-hour street fashion lookbook photo in Shibuya/Aoyama Tokyo, warm storefront neon reflections on wet asphalt, 85mm editorial fashion photography, hyper-realistic fabric drape.'
  },
  {
    id: 'studio-editorial',
    label: 'Studio Minimal',
    prompt: 'High-fashion SSENSE-style full-body studio lookbook photograph against a soft matte concrete cyclorama wall, diffused overhead softbox lighting, crisp shadow detail showing exact garment silhouette.'
  },
  {
    id: 'mirror-check',
    label: 'Mirror Fit Check',
    prompt: 'Authentic candid full-length mirror fit-check photo inside a minimalist loft apartment with warm natural window light, smartphone-style realistic framing without artificial gloss.'
  }
];

export const GARMENTS = {
  // === PACK 1: NEO-UTILITARIAN STREET ===
  'jkt-waxed-work': {
    id: 'jkt-waxed-work',
    slot: 'outerwear',
    brand: 'ATELIER KOVAL',
    name: 'Boxy Waxed Canvas Work Jacket',
    color: 'Washed Charcoal',
    swatch: '#27292d',
    accent: '#4a4e54',
    price: 265,
    fabric: '480gsm Heavy Waxed Cotton Duck',
    fabricWeight: 'heavy-structured',
    intendedCut: 'boxy-cropped',
    styleNotes: 'Dropped shoulders, heavy brass two-way zip, cropped slightly above hip with stiff boxy volume.',
    buyUrl: 'https://example.com/shop/jkt-waxed-work',
    sizes: {
      XS: { chestCm: 112, shoulderCm: 48, lengthCm: 59, sleeveCm: 58 },
      S:  { chestCm: 118, shoulderCm: 50, lengthCm: 61, sleeveCm: 60 },
      M:  { chestCm: 124, shoulderCm: 52.5, lengthCm: 63.5, sleeveCm: 62 },
      L:  { chestCm: 130, shoulderCm: 55, lengthCm: 66, sleeveCm: 64 },
      XL: { chestCm: 138, shoulderCm: 57.5, lengthCm: 68.5, sleeveCm: 66 },
      XXL:{ chestCm: 146, shoulderCm: 60, lengthCm: 71, sleeveCm: 68 }
    }
  },
  'jkt-nylon-bomber': {
    id: 'jkt-nylon-bomber',
    slot: 'outerwear',
    brand: 'NORD-09',
    name: 'Cropped Matte Flight Bomber',
    color: 'Deep Olive',
    swatch: '#3a4236',
    accent: '#596352',
    price: 290,
    fabric: '240gsm Crinkled Flight Nylon + Primaloft Fill',
    fabricWeight: 'puffy-structured',
    intendedCut: 'oversized-cropped',
    styleNotes: 'Rounded balloon sleeves, ribbed hem that cinch-stacks at waist, matte tactical sheen.',
    buyUrl: 'https://example.com/shop/jkt-nylon-bomber',
    sizes: {
      XS: { chestCm: 116, shoulderCm: 49, lengthCm: 58, sleeveCm: 60 },
      S:  { chestCm: 122, shoulderCm: 51, lengthCm: 60, sleeveCm: 62 },
      M:  { chestCm: 128, shoulderCm: 53.5, lengthCm: 62.5, sleeveCm: 64 },
      L:  { chestCm: 134, shoulderCm: 56, lengthCm: 65, sleeveCm: 66 },
      XL: { chestCm: 142, shoulderCm: 58.5, lengthCm: 67.5, sleeveCm: 68 },
      XXL:{ chestCm: 150, shoulderCm: 61, lengthCm: 70, sleeveCm: 70 }
    }
  },
  'top-cropped-boxy-tee': {
    id: 'top-cropped-boxy-tee',
    slot: 'top',
    brand: 'FORM // 04',
    name: 'Cropped 360gsm Boxy Studio Tee',
    color: 'Washed Chalk',
    swatch: '#ece7de',
    accent: '#cec7ba',
    price: 78,
    fabric: '360gsm Heavyweight Dry-Hand Cotton Jersey',
    fabricWeight: 'heavy-structured',
    intendedCut: 'boxy-cropped',
    styleNotes: 'Intentionally cropped above the trouser waistband with wide drop shoulders and stiff boxy drape that exposes the belt/waistline.',
    buyUrl: 'https://example.com/shop/top-cropped-boxy-tee',
    sizes: {
      XS: { chestCm: 108, shoulderCm: 49, lengthCm: 52.5, sleeveCm: 20.5 },
      S:  { chestCm: 114, shoulderCm: 51, lengthCm: 55, sleeveCm: 21.5 },
      M:  { chestCm: 120, shoulderCm: 53.5, lengthCm: 57.5, sleeveCm: 23 },
      L:  { chestCm: 126, shoulderCm: 56, lengthCm: 60.5, sleeveCm: 24.5 },
      XL: { chestCm: 134, shoulderCm: 58.5, lengthCm: 63.5, sleeveCm: 26 },
      XXL:{ chestCm: 142, shoulderCm: 61, lengthCm: 66.5, sleeveCm: 27.5 }
    }
  },
  'top-heavy-tee': {
    id: 'top-heavy-tee',
    slot: 'top',
    brand: 'FORM // 04',
    name: '340gsm Pigment-Dyed Boxy Tee',
    color: 'Chalk Bone',
    swatch: '#e8e4dc',
    accent: '#cfc9be',
    price: 68,
    fabric: '340gsm Open-End Combed Cotton Jersey',
    fabricWeight: 'heavy-drape',
    intendedCut: 'relaxed-boxy',
    styleNotes: 'Thick mock-rib collar, elbow-grazing sleeves, hangs cleanly off the chest without clinging.',
    buyUrl: 'https://example.com/shop/top-heavy-tee',
    sizes: {
      XS: { chestCm: 104, shoulderCm: 47, lengthCm: 65, sleeveCm: 21 },
      S:  { chestCm: 110, shoulderCm: 49, lengthCm: 67.5, sleeveCm: 22 },
      M:  { chestCm: 116, shoulderCm: 51.5, lengthCm: 70, sleeveCm: 23.5 },
      L:  { chestCm: 122, shoulderCm: 54, lengthCm: 72.5, sleeveCm: 25 },
      XL: { chestCm: 130, shoulderCm: 56.5, lengthCm: 75, sleeveCm: 26.5 },
      XXL:{ chestCm: 138, shoulderCm: 59, lengthCm: 77.5, sleeveCm: 28 }
    }
  },
  'top-waffle-thermal': {
    id: 'top-waffle-thermal',
    slot: 'top',
    brand: 'ATELIER KOVAL',
    name: 'Distressed Heavy Waffle Long Sleeve',
    color: 'Ash Heather',
    swatch: '#9c9b97',
    accent: '#767572',
    price: 95,
    fabric: '380gsm Thermal Waffle Knit Cotton',
    fabricWeight: 'medium-textured',
    intendedCut: 'regular-layered',
    styleNotes: 'Slightly elongated cuffs that peek below cropped jackets, raw flatlock seam texture.',
    buyUrl: 'https://example.com/shop/top-waffle-thermal',
    sizes: {
      XS: { chestCm: 96, shoulderCm: 43, lengthCm: 66, sleeveCm: 61 },
      S:  { chestCm: 102, shoulderCm: 45, lengthCm: 68, sleeveCm: 62.5 },
      M:  { chestCm: 108, shoulderCm: 47, lengthCm: 70.5, sleeveCm: 64 },
      L:  { chestCm: 114, shoulderCm: 49.5, lengthCm: 73, sleeveCm: 65.5 },
      XL: { chestCm: 122, shoulderCm: 52, lengthCm: 75.5, sleeveCm: 67 },
      XXL:{ chestCm: 130, shoulderCm: 54.5, lengthCm: 78, sleeveCm: 68.5 }
    }
  },
  'btm-double-knee': {
    id: 'btm-double-knee',
    slot: 'bottom',
    brand: 'FORM // 04',
    name: 'Wide Double-Knee Carpenter Denim',
    color: 'Faded Coal Black',
    swatch: '#1f2023',
    accent: '#37393f',
    price: 165,
    fabric: '14.5oz Raw Washed Japanese Selvedge Denim',
    fabricWeight: 'heavy-structured',
    intendedCut: 'wide-baggy',
    styleNotes: 'Full wide-leg puddle drape over chunky footwear, architectural knee paneling, high-mid rise.',
    buyUrl: 'https://example.com/shop/btm-double-knee',
    sizes: {
      XS: { waistCm: 73, hipCm: 104, inseamCm: 76, legOpeningCm: 25, riseCm: 31 },
      S:  { waistCm: 78, hipCm: 109, inseamCm: 78, legOpeningCm: 26, riseCm: 32 },
      M:  { waistCm: 83, hipCm: 114, inseamCm: 80, legOpeningCm: 27, riseCm: 33 },
      L:  { waistCm: 88, hipCm: 120, inseamCm: 82, legOpeningCm: 28, riseCm: 34 },
      XL: { waistCm: 94, hipCm: 126, inseamCm: 83, legOpeningCm: 29, riseCm: 35 },
      XXL:{ waistCm: 100, hipCm: 132, inseamCm: 84, legOpeningCm: 30, riseCm: 36 }
    }
  },
  'btm-pleated-cargo': {
    id: 'btm-pleated-cargo',
    slot: 'bottom',
    brand: 'NORD-09',
    name: 'Balloon Ripstop Parachute Pant',
    color: 'Slate Sage',
    swatch: '#4c544f',
    accent: '#68736c',
    price: 180,
    fabric: '210gsm Cotton-Nylon Ripstop',
    fabricWeight: 'crisp-light',
    intendedCut: 'wide-baggy',
    styleNotes: 'Articulated knee pleats with bungee drawcord hems to switch between wide drape and stacked cuff.',
    buyUrl: 'https://example.com/shop/btm-pleated-cargo',
    sizes: {
      XS: { waistCm: 72, hipCm: 108, inseamCm: 75, legOpeningCm: 26, riseCm: 32 },
      S:  { waistCm: 77, hipCm: 113, inseamCm: 77, legOpeningCm: 27, riseCm: 33 },
      M:  { waistCm: 82, hipCm: 118, inseamCm: 79, legOpeningCm: 28, riseCm: 34 },
      L:  { waistCm: 87, hipCm: 124, inseamCm: 81, legOpeningCm: 29, riseCm: 35 },
      XL: { waistCm: 93, hipCm: 130, inseamCm: 82, legOpeningCm: 30, riseCm: 36 },
      XXL:{ waistCm: 99, hipCm: 136, inseamCm: 83, legOpeningCm: 31, riseCm: 37 }
    }
  },
  'shoe-lug-derby': {
    id: 'shoe-lug-derby',
    slot: 'footwear',
    brand: 'SOLA STUDIO',
    name: 'Vibram Lug Leather Derby',
    color: 'Matte Pitch Black',
    swatch: '#141416',
    accent: '#2f2f35',
    price: 310,
    fabric: 'Full-Grain Calfskin + 42mm Vibram Commando Sole',
    fabricWeight: 'structured',
    intendedCut: 'chunky',
    styleNotes: 'Adds ~4cm visual height, anchors wide-leg trousers cleanly without heel drag.',
    buyUrl: 'https://example.com/shop/shoe-lug-derby',
    isFootwear: true
  },
  'shoe-retro-runner': {
    id: 'shoe-retro-runner',
    slot: 'footwear',
    brand: 'KINETIC LAB',
    name: 'Metallic Mesh Technical Runner',
    color: 'Chrome / Stone',
    swatch: '#a6a8ad',
    accent: '#d0d2d7',
    price: 195,
    fabric: 'Open Air-Mesh + Brushed Silver Overlays',
    fabricWeight: 'light',
    intendedCut: 'athletic',
    styleNotes: 'Low-slung technical profile that lets baggy denim stack naturally across the toe box.',
    buyUrl: 'https://example.com/shop/shoe-retro-runner',
    isFootwear: true
  },
  'acc-silver-crossbody': {
    id: 'acc-silver-crossbody',
    slot: 'accessory',
    brand: 'ATELIER KOVAL',
    name: 'Brushed Steel Buckle Sling Bag',
    color: 'Onyx Nylon',
    swatch: '#1c1d21',
    accent: '#8f949e',
    price: 120,
    fabric: 'Ballistic Cordura + CNC Aluminum Clasp',
    fabricWeight: 'structured',
    intendedCut: 'one-size',
    styleNotes: 'Worn high across the chest, breaks up boxy outerwear silhouette with metallic hardware.',
    buyUrl: 'https://example.com/shop/acc-silver-crossbody',
    isAccessory: true
  },

  // === PACK 2: QUIET LUXURY WINTER ===
  'jkt-wool-overcoat': {
    id: 'jkt-wool-overcoat',
    slot: 'outerwear',
    brand: 'MAISON VERRE',
    name: 'Double-Faced Wool Raglan Overcoat',
    color: 'Espresso Melange',
    swatch: '#3b2e28',
    accent: '#59463e',
    price: 520,
    fabric: '680gsm Italian Virgin Wool-Cashmere Blend',
    fabricWeight: 'fluid-heavy',
    intendedCut: 'relaxed-tailored',
    styleNotes: 'Clean raglan shoulder line, falls just past the knee with effortless vertical movement.',
    buyUrl: 'https://example.com/shop/jkt-wool-overcoat',
    sizes: {
      XS: { chestCm: 110, shoulderCm: 46, lengthCm: 108, sleeveCm: 61 },
      S:  { chestCm: 116, shoulderCm: 48, lengthCm: 111, sleeveCm: 62.5 },
      M:  { chestCm: 122, shoulderCm: 50, lengthCm: 114, sleeveCm: 64 },
      L:  { chestCm: 128, shoulderCm: 52, lengthCm: 117, sleeveCm: 65.5 },
      XL: { chestCm: 135, shoulderCm: 54.5, lengthCm: 120, sleeveCm: 67 },
      XXL:{ chestCm: 142, shoulderCm: 57, lengthCm: 122, sleeveCm: 68.5 }
    }
  },
  'top-cashmere-knit': {
    id: 'top-cashmere-knit',
    slot: 'top',
    brand: 'MAISON VERRE',
    name: 'Brushed Cashmere Crewneck Knit',
    color: 'Oatmeal Cream',
    swatch: '#dfd5c5',
    accent: '#c3b59f',
    price: 240,
    fabric: '7-Gauge Scottish Cashmere',
    fabricWeight: 'soft-fluid',
    intendedCut: 'regular-tailored',
    styleNotes: 'Soft halo texture, clean ribbed cuff and waist that sits smoothly over pleated trousers.',
    buyUrl: 'https://example.com/shop/top-cashmere-knit',
    sizes: {
      XS: { chestCm: 98, shoulderCm: 43, lengthCm: 62, sleeveCm: 60 },
      S:  { chestCm: 104, shoulderCm: 45, lengthCm: 64, sleeveCm: 61.5 },
      M:  { chestCm: 110, shoulderCm: 47, lengthCm: 66.5, sleeveCm: 63 },
      L:  { chestCm: 116, shoulderCm: 49, lengthCm: 69, sleeveCm: 64.5 },
      XL: { chestCm: 123, shoulderCm: 51.5, lengthCm: 71.5, sleeveCm: 66 },
      XXL:{ chestCm: 130, shoulderCm: 54, lengthCm: 74, sleeveCm: 67.5 }
    }
  },
  'btm-pleated-wool': {
    id: 'btm-pleated-wool',
    slot: 'bottom',
    brand: 'MAISON VERRE',
    name: 'Double-Pleat Wide Flannel Trouser',
    color: 'Heather Charcoal',
    swatch: '#3a3b40',
    accent: '#565860',
    price: 215,
    fabric: '340gsm Brushed Merino Flannel',
    fabricWeight: 'fluid-tailored',
    intendedCut: 'relaxed-straight',
    styleNotes: 'Deep front pleats create a crisp pressed crease and gentle single break over leather loafers.',
    buyUrl: 'https://example.com/shop/btm-pleated-wool',
    sizes: {
      XS: { waistCm: 73, hipCm: 100, inseamCm: 76, legOpeningCm: 23, riseCm: 30 },
      S:  { waistCm: 78, hipCm: 105, inseamCm: 77.5, legOpeningCm: 23.5, riseCm: 31 },
      M:  { waistCm: 83, hipCm: 110, inseamCm: 79, legOpeningCm: 24, riseCm: 32 },
      L:  { waistCm: 88, hipCm: 116, inseamCm: 80.5, legOpeningCm: 25, riseCm: 33 },
      XL: { waistCm: 94, hipCm: 122, inseamCm: 81.5, legOpeningCm: 26, riseCm: 34 },
      XXL:{ waistCm: 100, hipCm: 128, inseamCm: 82.5, legOpeningCm: 27, riseCm: 35 }
    }
  },
  'shoe-penny-loafer': {
    id: 'shoe-penny-loafer',
    slot: 'footwear',
    brand: 'SOLA STUDIO',
    name: 'Hand-Welted Soft Calf Penny Loafer',
    color: 'Dark Cordovan',
    swatch: '#3d1e1e',
    accent: '#613333',
    price: 295,
    fabric: 'Aniline Box Calf + Stacked Leather Sole',
    fabricWeight: 'structured',
    intendedCut: 'sleek',
    styleNotes: 'Refined rounded almond toe, pairs with cream ribbed socks and wide wool trousers.',
    buyUrl: 'https://example.com/shop/shoe-penny-loafer',
    isFootwear: true
  },
  'acc-mohair-scarf': {
    id: 'acc-mohair-scarf',
    slot: 'accessory',
    brand: 'MAISON VERRE',
    name: 'Oversized Brushed Mohair Scarf',
    color: 'Warm Camel',
    swatch: '#b8946e',
    accent: '#d4b592',
    price: 110,
    fabric: 'Kid Mohair-Wool Blend',
    fabricWeight: 'soft-fluid',
    intendedCut: 'one-size',
    styleNotes: 'Draped loosely under overcoat lapels for warm tonal contrast.',
    buyUrl: 'https://example.com/shop/acc-mohair-scarf',
    isAccessory: true
  },

  // === PACK 3: TOKYO TECHNICAL SHELL ===
  'jkt-3l-shell': {
    id: 'jkt-3l-shell',
    slot: 'outerwear',
    brand: 'KURA TECHNICAL',
    name: '3L Seam-Sealed Storm Shell Parka',
    color: 'Glacier Slate',
    swatch: '#4a5562',
    accent: '#768596',
    price: 395,
    fabric: '3-Layer Waterproof Matte Membrane (190gsm)',
    fabricWeight: 'crisp-structured',
    intendedCut: 'relaxed-technical',
    styleNotes: 'Articulated elbows, high architectural storm collar, crisp angular folds with zero cling.',
    buyUrl: 'https://example.com/shop/jkt-3l-shell',
    sizes: {
      XS: { chestCm: 112, shoulderCm: 47, lengthCm: 68, sleeveCm: 62 },
      S:  { chestCm: 118, shoulderCm: 49, lengthCm: 70.5, sleeveCm: 64 },
      M:  { chestCm: 124, shoulderCm: 51.5, lengthCm: 73, sleeveCm: 66 },
      L:  { chestCm: 130, shoulderCm: 54, lengthCm: 75.5, sleeveCm: 68 },
      XL: { chestCm: 138, shoulderCm: 56.5, lengthCm: 78, sleeveCm: 70 },
      XXL:{ chestCm: 146, shoulderCm: 59, lengthCm: 80.5, sleeveCm: 72 }
    }
  },
  'top-merino-zip': {
    id: 'top-merino-zip',
    slot: 'top',
    brand: 'KURA TECHNICAL',
    name: 'Half-Zip Tech Merino Midlayer',
    color: 'Carbon Black',
    swatch: '#191a1d',
    accent: '#393c44',
    price: 135,
    fabric: '260gsm Merino-Nylon Core-Spun Knit',
    fabricWeight: 'medium-stretch',
    intendedCut: 'tailored-athletic',
    styleNotes: 'Clean close-to-body layering base under technical shells without bulk at the arms.',
    buyUrl: 'https://example.com/shop/top-merino-zip',
    sizes: {
      XS: { chestCm: 92, shoulderCm: 42, lengthCm: 64, sleeveCm: 61 },
      S:  { chestCm: 98, shoulderCm: 44, lengthCm: 66, sleeveCm: 62.5 },
      M:  { chestCm: 104, shoulderCm: 46, lengthCm: 68.5, sleeveCm: 64 },
      L:  { chestCm: 110, shoulderCm: 48, lengthCm: 71, sleeveCm: 65.5 },
      XL: { chestCm: 117, shoulderCm: 50.5, lengthCm: 73.5, sleeveCm: 67 },
      XXL:{ chestCm: 124, shoulderCm: 53, lengthCm: 76, sleeveCm: 68.5 }
    }
  },
  'btm-tech-articulated': {
    id: 'btm-tech-articulated',
    slot: 'bottom',
    brand: 'KURA TECHNICAL',
    name: 'DWR 4-Way Stretch Articulated Pant',
    color: 'Graphite',
    swatch: '#26282c',
    accent: '#464a52',
    price: 190,
    fabric: '220gsm Schoeller-Style Technical Twill',
    fabricWeight: 'crisp-stretch',
    intendedCut: 'relaxed-tapered',
    styleNotes: 'Ergonomic darted knees, subtle matte sheen, clean slight break over trail sneakers.',
    buyUrl: 'https://example.com/shop/btm-tech-articulated',
    sizes: {
      XS: { waistCm: 73, hipCm: 98, inseamCm: 74, legOpeningCm: 20, riseCm: 29 },
      S:  { waistCm: 78, hipCm: 103, inseamCm: 76, legOpeningCm: 21, riseCm: 30 },
      M:  { waistCm: 83, hipCm: 108, inseamCm: 78, legOpeningCm: 22, riseCm: 31 },
      L:  { waistCm: 88, hipCm: 114, inseamCm: 80, legOpeningCm: 23, riseCm: 32 },
      XL: { waistCm: 94, hipCm: 120, inseamCm: 81, legOpeningCm: 24, riseCm: 33 },
      XXL:{ waistCm: 100, hipCm: 126, inseamCm: 82, legOpeningCm: 25, riseCm: 34 }
    }
  },
  'acc-beanie-rib': {
    id: 'acc-beanie-rib',
    slot: 'accessory',
    brand: 'KURA TECHNICAL',
    name: 'Fisherman Merino Watch Cap',
    color: 'Acid Moss',
    swatch: '#6b7a3a',
    accent: '#98ad52',
    price: 55,
    fabric: '100% Extrafine Merino Rib',
    fabricWeight: 'medium',
    intendedCut: 'one-size',
    styleNotes: 'Short cuffed profile sitting just above the ear, adds a subtle color pop to monochrome outerwear.',
    buyUrl: 'https://example.com/shop/acc-beanie-rib',
    isAccessory: true
  }
};

export const WEEKLY_PACKS = [
  {
    id: 'pack-neo-utilitarian',
    dropCode: 'DROP 052 // 01',
    weekLabel: 'Week 52 · Live Drop',
    isLive: true,
    title: 'Neo-Utilitarian Street',
    subtitle: 'Heavy waxed canvas proportions anchored by wide selvedge & Vibram lugs.',
    stylist: { handle: '@mira.archive', role: 'Lead Curator · NYC' },
    vibeTags: ['Boxy Cropped', 'Workwear', 'Heavyweight'],
    defaultScene: 'soho-daylight',
    bundleDiscountPct: 12,
    heroGradient: ['#1a1d22', '#2d3138', '#141518'],
    accentHex: '#d4ff2a',
    slots: {
      outerwear: ['jkt-waxed-work', 'jkt-nylon-bomber'],
      top: ['top-cropped-boxy-tee', 'top-heavy-tee', 'top-waffle-thermal'],
      bottom: ['btm-double-knee', 'btm-pleated-cargo'],
      footwear: ['shoe-lug-derby', 'shoe-retro-runner'],
      accessory: ['acc-silver-crossbody', 'acc-beanie-rib']
    }
  },
  {
    id: 'pack-quiet-winter',
    dropCode: 'DROP 052 // 02',
    weekLabel: 'Week 52 · Live Drop',
    isLive: true,
    title: 'Quiet Luxury Winter',
    subtitle: 'Fluid espresso wool over oatmeal cashmere and double-pleated flannel.',
    stylist: { handle: '@julien.form', role: 'Editorial Stylist · Paris' },
    vibeTags: ['Tailored Fluid', 'Tonal', 'Wool & Cashmere'],
    defaultScene: 'studio-editorial',
    bundleDiscountPct: 10,
    heroGradient: ['#2b221e', '#473830', '#181412'],
    accentHex: '#e6c79c',
    slots: {
      outerwear: ['jkt-wool-overcoat', 'jkt-waxed-work'],
      top: ['top-cashmere-knit', 'top-heavy-tee'],
      bottom: ['btm-pleated-wool', 'btm-double-knee'],
      footwear: ['shoe-penny-loafer', 'shoe-lug-derby'],
      accessory: ['acc-mohair-scarf', 'acc-silver-crossbody']
    }
  },
  {
    id: 'pack-tokyo-shell',
    dropCode: 'DROP 052 // 03',
    weekLabel: 'Week 52 · Live Drop',
    isLive: true,
    title: 'Tokyo Technical Shell',
    subtitle: '3L seam-sealed storm armor layered over core-spun merino and articulated twill.',
    stylist: { handle: '@kenji.tech', role: 'Gorp & Tech Curator · Tokyo' },
    vibeTags: ['Gorpcore', '3L Shell', 'Articulated'],
    defaultScene: 'tokyo-dusk',
    bundleDiscountPct: 15,
    heroGradient: ['#1a2129', '#31404f', '#101419'],
    accentHex: '#63e6ff',
    slots: {
      outerwear: ['jkt-3l-shell', 'jkt-nylon-bomber'],
      top: ['top-merino-zip', 'top-waffle-thermal'],
      bottom: ['btm-tech-articulated', 'btm-pleated-cargo'],
      footwear: ['shoe-retro-runner', 'shoe-lug-derby'],
      accessory: ['acc-beanie-rib', 'acc-silver-crossbody']
    }
  }
];

export function getPackById(packId) {
  return WEEKLY_PACKS.find((p) => p.id === packId) || WEEKLY_PACKS[0];
}

export function getGarmentById(garmentId) {
  return GARMENTS[garmentId] || null;
}

export function getDefaultPackConfig(packId) {
  const pack = getPackById(packId);
  const items = {};
  for (const [slot, ids] of Object.entries(pack.slots)) {
    items[slot] = ids[0];
  }
  return items;
}
