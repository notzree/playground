// Pure Zero-Dependency Binary glTF 2.0 (.glb) 3D Body Mesh Analyzer
// Extracts deterministic 3D anthropometric measurements, torso cross-sections (with arm isolation!),
// shoulder-to-waist taper, and 70-keypoint body landmarks from Meta SAM 3D Body .glb outputs.
// Cost: $0.00 per evaluation, ~5ms runtime.

import { estimateBodyMeasurements } from '../sizingEngine.mjs';

const GLB_MAGIC = 0x46546c67; // 'glTF'
const CHUNK_JSON = 0x4e4f534a; // 'JSON'
const CHUNK_BIN = 0x004e4942; // 'BIN\0'

/**
 * Parse a binary glTF 2.0 (.glb) buffer and extract primary body mesh vertices + keypoint centers.
 */
export function parseGlbBodyMesh(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 28) {
    throw new Error('Invalid GLB buffer: too small.');
  }
  if (buf.readUInt32LE(0) !== GLB_MAGIC) {
    throw new Error('Invalid GLB magic header.');
  }

  let offset = 12;
  let gltf = null;
  let binChunk = null;

  while (offset + 8 <= buf.length) {
    const chunkLen = buf.readUInt32LE(offset);
    const chunkType = buf.readUInt32LE(offset + 4);
    const chunkData = buf.subarray(offset + 8, offset + 8 + chunkLen);
    if (chunkType === CHUNK_JSON) {
      gltf = JSON.parse(chunkData.toString('utf8'));
    } else if (chunkType === CHUNK_BIN) {
      binChunk = chunkData;
    }
    offset += 8 + chunkLen;
  }

  if (!gltf || !binChunk) {
    throw new Error('GLB missing JSON or BIN chunk.');
  }

  // Locate primary person mesh (mesh with largest vertex count, typically person_00 / mesh 0)
  let bodyMeshIndex = 0;
  let maxVerts = -1;
  for (let i = 0; i < (gltf.meshes || []).length; i++) {
    const prim = gltf.meshes[i]?.primitives?.[0];
    const posIdx = prim?.attributes?.POSITION;
    const acc = posIdx != null ? gltf.accessors?.[posIdx] : null;
    if (acc && acc.count > maxVerts) {
      maxVerts = acc.count;
      bodyMeshIndex = i;
    }
  }

  const bodyPositions = readAccessorVec3(gltf, binChunk, gltf.meshes[bodyMeshIndex].primitives[0].attributes.POSITION);

  // Compute bounding box
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < bodyPositions.length; i += 3) {
    const x = bodyPositions[i];
    const y = bodyPositions[i + 1];
    const z = bodyPositions[i + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }

  // Extract 3D keypoints (each keypoint_p00_kXX node has a small sphere mesh whose centroid is the joint!)
  const keypoints = [];
  for (const node of gltf.nodes || []) {
    if (!node.name || !node.name.includes('keypoint') || node.mesh == null) continue;
    const prim = gltf.meshes[node.mesh]?.primitives?.[0];
    const posIdx = prim?.attributes?.POSITION;
    if (posIdx == null) continue;
    const acc = gltf.accessors?.[posIdx];
    if (acc?.min && acc?.max) {
      keypoints.push({
        name: node.name,
        x: (acc.min[0] + acc.max[0]) / 2,
        y: (acc.min[1] + acc.max[1]) / 2,
        z: (acc.min[2] + acc.max[2]) / 2
      });
    }
  }

  return {
    vertexCount: bodyPositions.length / 3,
    positions: bodyPositions,
    keypoints,
    bounds: {
      minX, maxX, minY, maxY, minZ, maxZ,
      sizeX: maxX - minX,
      sizeY: maxY - minY,
      sizeZ: maxZ - minZ
    }
  };
}

/**
 * Analyze a SAM 3D Body .glb mesh against the user's known heightCm & weightKg.
 * Returns real 3D circumferences (chest/waist/hip/shoulder), torso-to-leg ratio,
 * shoulder-to-waist taper ratio, and a deterministic 0..100 geometric plausibility score.
 */
export function analyzeBodyMeshBuffer(buf, { heightCm = 178, weightKg = 74 } = {}) {
  const parsed = parseGlbBodyMesh(buf);
  const { positions, bounds, vertexCount, keypoints } = parsed;

  if (vertexCount < 1000 || bounds.sizeY < 0.5) {
    return {
      ok: false,
      error: `Degenerate 3D mesh (${vertexCount} vertices, height ${bounds.sizeY.toFixed(3)}m)`,
      meshScore15: 0,
      plausibilityScore100: 0
    };
  }

  const meshHeightM = bounds.sizeY;
  const cmPerUnit = heightCm / meshHeightM;
  const centerX = (bounds.minX + bounds.maxX) / 2;

  // Map MHR70 keypoints by index (k00..k69) if present
  const kpMap = new Map();
  for (const kp of keypoints) {
    const m = kp.name.match(/k(\d+)$/);
    if (m) kpMap.set(Number(m[1]), kp);
  }
  const kLSh = kpMap.get(5);
  const kRSh = kpMap.get(6);
  const kLHip = kpMap.get(9);
  const kRHip = kpMap.get(10);
  const kLKnee = kpMap.get(11);
  const kRKnee = kpMap.get(12);
  const kLAnk = kpMap.get(13);
  const kRAnk = kpMap.get(14);
  const kNeck = kpMap.get(69);

  // Determine orientation: head is at maxY if shoulders are above hips
  const isYUp =
    kLSh && kLHip
      ? kLSh.y > kLHip.y
      : (sliceStats(positions, bounds.minY, bounds.sizeY, 0.81, 0.025, centerX, false)?.fullWidth || 0) >=
        (sliceStats(positions, bounds.minY, bounds.sizeY, 0.19, 0.025, centerX, false)?.fullWidth || 0);

  const yToNorm = (y) => {
    const raw = (y - bounds.minY) / meshHeightM;
    return isYUp ? raw : 1 - raw;
  };
  const yAtNorm = (norm) => (isYUp ? norm : 1 - norm);

  // Build local body-aligned torso frame from shoulder & hip 3D keypoints (excludes hanging arms + raised phone arms!)
  let torsoFrame = null;
  if (kLSh && kRSh && kLHip && kRHip) {
    const rx = kLSh.x - kRSh.x;
    const rz = kLSh.z - kRSh.z;
    const rLen = Math.hypot(rx, rz) || 1;
    const rightX = rx / rLen;
    const rightZ = rz / rLen;
    // Perpendicular in XZ plane
    const fwdX = -rightZ;
    const fwdZ = rightX;
    const torsoCenterX = (kLSh.x + kRSh.x + kLHip.x + kRHip.x) / 4;
    const torsoCenterZ = (kLSh.z + kRSh.z + kLHip.z + kRHip.z) / 4;
    const shoulderJointSpan = rLen;
    torsoFrame = {
      cx: torsoCenterX,
      cz: torsoCenterZ,
      rightX,
      rightZ,
      fwdX,
      fwdZ,
      shoulderJointSpan,
      maxDepthHalf: meshHeightM * 0.115
    };
  }

  const shoulderNorm = kLSh && kRSh ? yToNorm((kLSh.y + kRSh.y) / 2) : 0.82;
  const hipNorm = kLHip && kRHip ? yToNorm((kLHip.y + kRHip.y) / 2) : 0.52;
  const kneeNorm = kLKnee && kRKnee ? yToNorm((kLKnee.y + kRKnee.y) / 2) : 0.27;
  const ankleNorm = kLAnk && kRAnk ? yToNorm((kLAnk.y + kRAnk.y) / 2) : 0.05;
  const neckNorm = kNeck ? yToNorm(kNeck.y) : 0.855;

  // Anatomically grounded torso slice heights derived from actual 3D shoulder & hip joints
  const chestNorm = hipNorm + (shoulderNorm - hipNorm) * 0.70;
  const waistNorm = hipNorm + (shoulderNorm - hipNorm) * 0.34;
  const hipSliceNorm = hipNorm - 0.015;

  const headSlice = sliceStats(positions, bounds.minY, bounds.sizeY, yAtNorm(0.935), 0.02, centerX, true, torsoFrame, 0.45);
  const shoulderSlice = sliceStats(positions, bounds.minY, bounds.sizeY, yAtNorm(shoulderNorm), 0.02, centerX, false, torsoFrame, 1.45);
  const chestSlice = sliceStats(positions, bounds.minY, bounds.sizeY, yAtNorm(chestNorm), 0.02, centerX, true, torsoFrame, 0.52);
  const waistSlice = sliceStats(positions, bounds.minY, bounds.sizeY, yAtNorm(waistNorm), 0.02, centerX, true, torsoFrame, 0.48);
  const hipSlice = sliceStats(positions, bounds.minY, bounds.sizeY, yAtNorm(hipSliceNorm), 0.02, centerX, true, torsoFrame, 0.58);
  const thighSlice = sliceStats(positions, bounds.minY, bounds.sizeY, yAtNorm(hipNorm - 0.09), 0.02, centerX, false, torsoFrame, 0.70);

  const shoulderBreadthCm = round1((shoulderSlice?.width || shoulderSlice?.fullWidth || 0) * cmPerUnit);
  const chestCm = round1((chestSlice?.perimeter || 0) * cmPerUnit);
  const chestWidthCm = round1((chestSlice?.width || 0) * cmPerUnit);
  const waistCm = round1((waistSlice?.perimeter || 0) * cmPerUnit);
  const waistWidthCm = round1((waistSlice?.width || 0) * cmPerUnit);
  const hipCm = round1((hipSlice?.perimeter || 0) * cmPerUnit);
  const headWidthCm = round1((headSlice?.width || 0) * cmPerUnit);

  // Crotch/inseam height sits right below hip joints (~6% of height below hip joint center)
  let inseamNorm = round3(clamp(hipNorm - 0.06, 0.40, 0.50));
  for (let n = hipNorm - 0.01; n >= Math.max(0.36, hipNorm - 0.12); n -= 0.008) {
    const clusters = clusterSliceX(positions, bounds.minY, bounds.sizeY, yAtNorm(n), 0.012);
    const largeClusters = clusters.filter((c) => c.pts.length >= 12);
    if (largeClusters.length >= 2) {
      inseamNorm = round3(n);
      break;
    }
  }

  const inseamCm = round1(inseamNorm * heightCm);
  const torsoLengthCm = round1((neckNorm - hipNorm) * heightCm); // high-point shoulder/collar to trouser belt/hip line (~60cm on 178cm frame)
  const shoulderToWaistRatio = waistWidthCm > 5 ? round3(shoulderBreadthCm / waistWidthCm) : 0;
  const chestToWaistRatio = waistCm > 20 ? round3(chestCm / waistCm) : 0;
  const metricHeightErrorCm = round1(Math.abs(meshHeightM * 100 - heightCm));

  // Compare against expected anthropometric baseline for (heightCm, weightKg)
  const expected = estimateBodyMeasurements({ heightCm, weightKg, build: 'average' });
  const chestErr = Math.abs(chestCm - expected.chestCm);
  const waistErr = Math.abs(waistCm - expected.waistCm);
  const hipErr = Math.abs(hipCm - expected.hipCm);
  const shoulderErr = Math.abs(shoulderBreadthCm - expected.shoulderCm);

  // Score geometric fidelity & physical plausibility (0..100):
  let score = 0;
  if (vertexCount >= 10000) score += 15;
  else if (vertexCount >= 3000) score += 8;
  if (keypoints.length >= 50) score += 10;
  else if (keypoints.length >= 15) score += 5;

  score += clamp(15 - Math.max(0, metricHeightErrorCm - 4) * 0.8, 0, 15);
  score += clamp(12 - Math.max(0, chestErr - 8) * 0.7, 0, 12);
  score += clamp(12 - Math.max(0, waistErr - 8) * 0.7, 0, 12);
  score += clamp(11 - Math.max(0, hipErr - 8) * 0.7, 0, 11);
  score += clamp(10 - Math.max(0, shoulderErr - 4) * 1.1, 0, 10);

  if (inseamNorm >= 0.41 && inseamNorm <= 0.50) score += 8;
  else score += 3;
  if (shoulderToWaistRatio >= 1.15 && shoulderToWaistRatio <= 1.85) score += 7;
  else score += 2;

  const plausibilityScore100 = round1(clamp(score, 0, 100));
  const meshScore15 = round2((plausibilityScore100 / 100) * 15);

  // Normalized landmark guide (0 = top of head, 100 = bottom of feet) from real 3D keypoints!
  const landmarksFromTop = {
    crownPct: 0,
    collarNeckPct: round1((1 - neckNorm) * 100),
    shoulderApexPct: round1((1 - shoulderNorm) * 100),
    chestLinePct: round1((1 - chestNorm) * 100),
    naturalWaistPct: round1((1 - waistNorm) * 100),
    beltHipLinePct: round1((1 - hipNorm) * 100),
    crotchInseamPct: round1((1 - inseamNorm) * 100),
    kneePct: round1((1 - kneeNorm) * 100),
    anklePct: round1((1 - ankleNorm) * 100),
    solePct: 100
  };

  return {
    ok: true,
    vertexCount,
    keypointsCount: keypoints.length,
    isYUp,
    rawMeshHeightCm: round1(meshHeightM * 100),
    metricHeightErrorCm,
    measurementsCm: {
      heightCm,
      shoulderCm: shoulderBreadthCm,
      chestCm,
      chestWidthCm,
      waistCm,
      waistWidthCm,
      hipCm,
      inseamCm,
      torsoLengthCm,
      headWidthCm
    },
    ratios: {
      shoulderToWaistRatio,
      chestToWaistRatio,
      inseamToHeightRatio: inseamNorm
    },
    landmarksFromTop,
    expectedReferenceCm: {
      chestCm: expected.chestCm,
      waistCm: expected.waistCm,
      hipCm: expected.hipCm,
      shoulderCm: expected.shoulderCm
    },
    thighWidthCm: round1((thighSlice?.fullWidth || 0) * cmPerUnit),
    plausibilityScore100,
    meshScore15
  };
}

export async function analyzeBodyMeshUrl(glbUrl, profile = {}) {
  if (!glbUrl) {
    return { ok: false, error: 'Missing GLB URL', meshScore15: 0, plausibilityScore100: 0 };
  }
  const res = await fetch(glbUrl, { signal: AbortSignal.timeout(45_000) });
  if (!res.ok) {
    return { ok: false, error: `Failed to fetch GLB (${res.status})`, meshScore15: 0, plausibilityScore100: 0 };
  }
  const buf = Buffer.from(await res.arrayBuffer());
  return analyzeBodyMeshBuffer(buf, {
    heightCm: profile.heightCm || 178,
    weightKg: profile.weightKg || 74
  });
}

// === Internal glTF & 2D Cross-Section Geometry Helpers ===

function readAccessorVec3(gltf, binChunk, accessorIdx) {
  const acc = gltf.accessors[accessorIdx];
  const bv = gltf.bufferViews[acc.bufferView];
  const byteOffset = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const stride = bv.byteStride || 12;
  const out = new Float32Array(acc.count * 3);
  for (let i = 0; i < acc.count; i++) {
    const off = byteOffset + i * stride;
    out[i * 3] = binChunk.readFloatLE(off);
    out[i * 3 + 1] = binChunk.readFloatLE(off + 4);
    out[i * 3 + 2] = binChunk.readFloatLE(off + 8);
  }
  return out;
}

function clusterSliceX(positions, minY, sizeY, normY, halfBand) {
  const yLow = minY + (normY - halfBand) * sizeY;
  const yHigh = minY + (normY + halfBand) * sizeY;
  const pts = [];
  for (let i = 0; i < positions.length; i += 3) {
    const y = positions[i + 1];
    if (y >= yLow && y <= yHigh) {
      pts.push({ x: positions[i], z: positions[i + 2] });
    }
  }
  if (!pts.length) return [];

  pts.sort((a, b) => a.x - b.x);
  // Gap threshold ~ 2.2% of body height (~3.9cm) separates hanging arms from waist/chest torso
  const gapThresh = sizeY * 0.022;
  const clusters = [];
  let cur = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].x - pts[i - 1].x > gapThresh) {
      clusters.push(summarizeCluster(cur));
      cur = [pts[i]];
    } else {
      cur.push(pts[i]);
    }
  }
  clusters.push(summarizeCluster(cur));
  return clusters;
}

function summarizeCluster(pts) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return {
    pts,
    minX,
    maxX,
    centerX: (minX + maxX) / 2,
    width: maxX - minX,
    depth: maxZ - minZ
  };
}

function sliceStats(
  positions,
  minY,
  sizeY,
  normY,
  halfBand,
  bodyCenterX,
  isolateCenterTorso,
  torsoFrame = null,
  widthFactorOfShoulderSpan = 0.55
) {
  const yLow = minY + (normY - halfBand) * sizeY;
  const yHigh = minY + (normY + halfBand) * sizeY;
  const rawPts = [];
  for (let i = 0; i < positions.length; i += 3) {
    const y = positions[i + 1];
    if (y >= yLow && y <= yHigh) {
      if (torsoFrame) {
        const dx = positions[i] - torsoFrame.cx;
        const dz = positions[i + 2] - torsoFrame.cz;
        const lx = dx * torsoFrame.rightX + dz * torsoFrame.rightZ;
        const lz = dx * torsoFrame.fwdX + dz * torsoFrame.fwdZ;
        rawPts.push({ x: lx, z: lz });
      } else {
        rawPts.push({ x: positions[i] - bodyCenterX, z: positions[i + 2] });
      }
    }
  }
  if (!rawPts.length) return null;

  let allMinX = Infinity, allMaxX = -Infinity;
  for (const p of rawPts) {
    if (p.x < allMinX) allMinX = p.x;
    if (p.x > allMaxX) allMaxX = p.x;
  }

  let chosenPts = rawPts;
  if (torsoFrame) {
    // Exclude raised arms/hands in front of torso AND hanging arms outside torso corridor
    const halfX = torsoFrame.shoulderJointSpan * widthFactorOfShoulderSpan;
    const filtered = rawPts.filter((p) => {
      if (Math.abs(p.z) > torsoFrame.maxDepthHalf) return false;
      if (isolateCenterTorso && Math.abs(p.x) > halfX) return false;
      return true;
    });
    if (filtered.length >= 10) {
      chosenPts = filtered;
    }
  } else if (isolateCenterTorso) {
    const clusters = clusterSliceX(positions, minY, sizeY, normY, halfBand);
    if (clusters.length > 1) {
      const viable = clusters.filter((c) => c.pts.length >= Math.max(8, rawPts.length * 0.15));
      const pool = viable.length ? viable : clusters;
      pool.sort((a, b) => Math.abs(a.centerX - bodyCenterX) - Math.abs(b.centerX - bodyCenterX));
      chosenPts = pool[0].pts;
    }
  }

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of chosenPts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }

  const hull = convexHull2D(chosenPts);
  const perimeter = polygonPerimeter(hull);

  return {
    pointCount: chosenPts.length,
    fullWidth: allMaxX - allMinX,
    width: maxX - minX,
    depth: maxZ - minZ,
    perimeter
  };
}

// Monotone chain 2D convex hull on (x, z)
function convexHull2D(points) {
  if (points.length <= 2) return points;
  const sorted = [...points].sort((a, b) => (a.x === b.x ? a.z - b.z : a.x - b.x));
  const cross = (o, a, b) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);

  const lower = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }

  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

function polygonPerimeter(hull) {
  if (hull.length < 2) return 0;
  let perim = 0;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    perim += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return perim;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function round1(v) {
  return Math.round(v * 10) / 10;
}

function round2(v) {
  return Math.round(v * 100) / 100;
}

function round3(v) {
  return Math.round(v * 1000) / 1000;
}
