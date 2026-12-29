#!/usr/bin/env node

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDotEnv } from '../src/env.mjs';
import { analyzeBodyMeshUrl } from '../src/eval/meshMetrics.mjs';
import { fetchPublicEvalFixtures } from '../src/eval/publicDatasets.mjs';
import {
  runCalibration,
  runTwinBenchmark,
  runTryOnBenchmark,
  runDatasetBenchmark,
  compareSavedRuns
} from '../src/eval/benchmarkSuite.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');
const dataDir = join(rootDir, 'data');
loadDotEnv(rootDir);

const [cmd, ...rest] = process.argv.slice(2);
const flags = parseFlags(rest);

async function main() {
  if (!cmd || cmd === '--help' || cmd === '-h') {
    console.log([
      'FITDROP Dual-Target Eval CLI',
      '  node scripts/eval.mjs fetch-fixtures [--fitvto-per-regime 2] [--viton-count 4] [--force]',
      '  node scripts/eval.mjs dataset [--track all|fitvto|vitonhd] [--cases id1,id2] [--model bytedance/seedream/v5.5/edit] [--samples 1] [--cross-vendor] [--auto-repair] [--tag name]',
      '  node scripts/eval.mjs calibrate [--cross-vendor]',
      '  node scripts/eval.mjs mesh <glbUrl> [--height 178] [--weight 79]',
      '  node scripts/eval.mjs twin [--model bytedance/seedream/v5.5/edit] [--samples 1] [--skip-sam3d] [--cross-vendor] [--tag baseline]',
      '  node scripts/eval.mjs tryon [--cases cropped-street,layered-luxury,tech-oversized] [--model bytedance/seedream/v5.5/edit] [--samples 1] [--cross-vendor] [--twin-run path] [--tag baseline]',
      '  node scripts/eval.mjs compare <runA.json> <runB.json> [--cross-vendor]'
    ].join('\n'));
    return;
  }

  if (cmd === 'fetch-fixtures') {
    const res = await fetchPublicEvalFixtures(dataDir, {
      fitvtoPerRegime: Number(flags['fitvto-per-regime']) || 2,
      vitonCount: Number(flags['viton-count']) || 4,
      force: Boolean(flags.force)
    });
    console.log('\n=== PUBLIC EVAL FIXTURES ===');
    console.log(
      `Manifest: ${res.manifestPath} | Reused: ${res.reused} | Total: ${res.manifest.counts.total} ` +
      `(fitvto=${res.manifest.counts.fitvto}, vitonhd=${res.manifest.counts.vitonhd})`
    );
    for (const c of res.manifest.cases) {
      console.log(`  [${c.track}] ${c.id.padEnd(24)} | ${c.regime.padEnd(12)} | ${c.label}`);
    }
    return;
  }

  if (cmd === 'dataset') {
    const caseIds = flags.cases ? String(flags.cases).split(',').map((s) => s.trim()).filter(Boolean) : null;
    const { summary, artifactPath } = await runDatasetBenchmark(dataDir, {
      track: flags.track || 'all',
      caseIds,
      provider: flags.provider || 'fal',
      model: flags.model || 'bytedance/seedream/v5.5/edit',
      samples: Number(flags.samples) || 1,
      crossVendor: Boolean(flags['cross-vendor']),
      autoRepair: Boolean(flags['auto-repair']),
      tag: flags.tag || 'dataset'
    });
    console.log('\n=== PUBLIC DATASET BENCHMARK (REAL GARMENTS + GROUND-TRUTH SIZING) ===');
    console.log(
      `Run: ${summary.runId} | Model: ${summary.model} | Track: ${summary.track} | Work: ${summary.totalWorkItems} | Errors: ${summary.errors}`
    );
    console.log(
      `Composite: ${summary.compositeScore}/100 | Garment Transfer: ${summary.transferAvg5}/5 | ` +
      `Fit/Sizing: ${summary.fitAvg5}/5 | Cost/Render: $${summary.costPerRenderUsd} | Quality/$: ${summary.qualityPerDollar}`
    );
    for (const [tName, tStats] of Object.entries(summary.byTrack || {})) {
      console.log(`  Track [${tName}]: composite=${tStats.compositeScore}/100 | transfer=${tStats.transferAvg5}/5 | fit=${tStats.fitAvg5}/5 (n=${tStats.cases})`);
    }
    for (const [rName, rStats] of Object.entries(summary.byRegime || {})) {
      console.log(`  Regime [${rName}]: composite=${rStats.compositeScore}/100 | fit=${rStats.fitAvg5}/5 (n=${rStats.cases})`);
    }
    for (const c of summary.caseResults) {
      console.log(`  Case [${c.caseId}] (${c.regime}): median=${c.medianScore}/100 | transfer=${c.transferMedian5}/5 | fit=${c.fitMedian5}/5 | spread=${c.spread}`);
      for (const r of c.sampleRuns) {
        if (r.error) {
          console.log(`    Sample #${r.sampleIndex} ERROR: ${r.error}`);
          continue;
        }
        const s = r.eval.subscores;
        console.log(
          `    #${r.sampleIndex}: ${r.eval.totalScore}/100 | id=${s.identityAndPoseLock5} xfer=${s.garmentTransferFidelity5} ` +
          `fit=${s.fitAndSizingAccuracy5} real=${s.photorealismAndNaturalism5} spec=${s.imageSpec10}/10 ` +
          `| replaced=${r.eval.garmentReplaced} | refs=${r.refsUsed} | caps=${(r.eval.capsApplied || []).join(',') || 'none'} | ${r.durationMs}ms`
        );
        if (r.eval.defects?.length) console.log(`      Defects: ${r.eval.defects.slice(0, 3).join(' | ')}`);
      }
    }
    console.log(`Artifact: ${artifactPath}`);
    return;
  }

  if (cmd === 'mesh') {
    const url = flags._[0];
    if (!url) throw new Error('Usage: node scripts/eval.mjs mesh <glbUrl>');
    const rep = await analyzeBodyMeshUrl(url, {
      heightCm: Number(flags.height) || 178,
      weightKg: Number(flags.weight) || 79
    });
    console.log(JSON.stringify(rep, null, 2));
    return;
  }

  if (cmd === 'calibrate') {
    const res = await runCalibration(dataDir, { crossVendor: Boolean(flags['cross-vendor']) });
    console.log('\n=== CALIBRATION & SENSITIVITY PROOF ===');
    if (res.twinCalibration) {
      const t = res.twinCalibration;
      console.log(
        `Stored Twin (${t.model}): score=${t.eval.totalScore}/100 ` +
        `[face=${t.eval.subscores.faceIdentity5}/5, physique=${t.eval.subscores.physiqueFidelity5}/5, ` +
        `prop=${t.eval.subscores.proportionAndFraming5}/5, clean=${t.eval.subscores.studioCleanliness5}/5, ` +
        `mesh=${t.eval.subscores.meshScore15}/15]`
      );
      if (t.meshReport?.ok) {
        console.log(
          `  3D GLB Mesh: verts=${t.meshReport.vertexCount}, kps=${t.meshReport.keypointsCount}, ` +
          `rawH=${t.meshReport.rawMeshHeightCm}cm, chest=${t.meshReport.measurementsCm.chestCm}cm, ` +
          `waist=${t.meshReport.measurementsCm.waistCm}cm, shoulder=${t.meshReport.measurementsCm.shoulderCm}cm, ` +
          `S/W=${t.meshReport.ratios.shoulderToWaistRatio}, inseam=${t.meshReport.measurementsCm.inseamCm}cm`
        );
      }
      if (t.eval.defects?.length) console.log(`  Twin defects: ${t.eval.defects.join(' | ')}`);
    }
    console.log('\nStored Renders:');
    for (const r of res.renderCalibrations) {
      if (r.error) {
        console.log(`  [ERR] ${r.renderId?.slice(0, 8)} (${r.model}): ${r.error}`);
        continue;
      }
      const s = r.eval.subscores || {};
      console.log(
        `  ${r.renderId.slice(0, 8)} | ${r.model.padEnd(34)} | score=${String(r.eval.totalScore).padStart(5)}/100 ` +
        `| id=${s.identityAndBodyLock5 ?? '-'} comp=${s.garmentComposition5 ?? '-'} size=${s.sizingAndCutGeometry5 ?? '-'} real=${s.photorealismAndNaturalism5 ?? '-'} ` +
        `| caps=${(r.eval.capsApplied || []).join(',') || 'none'}`
      );
      if (r.eval.defects?.length) console.log(`      defects: ${r.eval.defects.slice(0, 3).join(' ; ')}`);
    }
    console.log('\nSensitivity Check:', JSON.stringify(res.sensitivityCheck));
    console.log(`Errors: ${res.errors} | Total judge cost: $${res.totalJudgeCostUsd.toFixed(5)}`);
    if (!res.sensitivityCheck.passed) process.exitCode = 2;
    return;
  }

  if (cmd === 'twin') {
    const { summary, artifactPath } = await runTwinBenchmark(dataDir, {
      model: flags.model || 'bytedance/seedream/v5.5/edit',
      samples: Number(flags.samples) || 1,
      skipSam3d: Boolean(flags['skip-sam3d']),
      crossVendor: Boolean(flags['cross-vendor']),
      tag: flags.tag || 'run'
    });
    console.log('\n=== TARGET 1: DIGITAL TWIN EVAL ===');
    console.log(
      `Run: ${summary.runId} | Model: ${summary.model} | Samples: ${summary.samplesCompleted}/${summary.samplesRequested} | Errors: ${summary.errors}`
    );
    console.log(
      `Median Score: ${summary.medianScore}/100 (Mean: ${summary.meanScore}, Spread: ${summary.spread}) | ` +
      `Avg Latency: ${summary.avgDurationMs}ms | Cost/Sample: $${summary.costPerSampleUsd}`
    );
    for (const r of summary.runs) {
      if (r.error) {
        console.log(`  Sample #${r.sampleIndex} ERROR: ${r.error}`);
        continue;
      }
      const s = r.eval.subscores;
      console.log(
        `  Sample #${r.sampleIndex}: ${r.eval.totalScore}/100 | face=${s.faceIdentity5} phys=${s.physiqueFidelity5} ` +
        `prop=${s.proportionAndFraming5} clean=${s.studioCleanliness5} mesh=${s.meshScore15 ?? '-'} ` +
        `| vision=${r.visionSource}${r.visionError ? `(${r.visionError.slice(0, 40)})` : ''} | refine=${r.refinementPasses}`
      );
      if (r.meshReport?.ok) {
        console.log(
          `    3D Mesh: chest=${r.meshReport.measurementsCm.chestCm}cm waist=${r.meshReport.measurementsCm.waistCm}cm ` +
          `shoulder=${r.meshReport.measurementsCm.shoulderCm}cm S/W=${r.meshReport.ratios.shoulderToWaistRatio} inseam=${r.meshReport.measurementsCm.inseamCm}cm`
        );
      }
      if (r.eval.defects?.length) console.log(`    Defects: ${r.eval.defects.join(' | ')}`);
    }
    console.log(`Artifact: ${artifactPath}`);
    return;
  }

  if (cmd === 'tryon') {
    let twinDataUrlOverride = null;
    let meshReportOverride = null;
    if (flags['twin-run']) {
      const tr = JSON.parse(readFileSync(resolve(flags['twin-run']), 'utf8'));
      const firstOk = tr.runs?.find((r) => r.canonicalTwinDataUrl);
      twinDataUrlOverride = firstOk?.canonicalTwinDataUrl || null;
      meshReportOverride = firstOk?.meshReport || null;
    }
    const caseIds = flags.cases ? String(flags.cases).split(',').map((s) => s.trim()).filter(Boolean) : null;
    const { summary, artifactPath } = await runTryOnBenchmark(dataDir, {
      caseIds,
      provider: flags.provider || 'fal',
      model: flags.model || 'bytedance/seedream/v5.5/edit',
      samples: Number(flags.samples) || 1,
      crossVendor: Boolean(flags['cross-vendor']),
      twinDataUrlOverride,
      meshReportOverride,
      tag: flags.tag || 'run'
    });
    console.log('\n=== TARGET 2: TRY-ON PROJECTION & COMPOSITION EVAL ===');
    console.log(
      `Run: ${summary.runId} | Model: ${summary.model} | Work: ${summary.totalWorkItems} | Errors: ${summary.errors}`
    );
    console.log(
      `Composite Score: ${summary.compositeScore}/100 | Sizing Avg: ${summary.sizingAvg5}/5 | ` +
      `Cost/Render: $${summary.costPerRenderUsd} | Quality/$: ${summary.qualityPerDollar}`
    );
    for (const c of summary.caseResults) {
      console.log(`  Case [${c.caseId}]: median=${c.medianScore}/100 (sizing=${c.sizingMedian5}/5, spread=${c.spread})`);
      for (const r of c.sampleRuns) {
        if (r.error) {
          console.log(`    Sample #${r.sampleIndex} ERROR: ${r.error}`);
          continue;
        }
        const s = r.eval.subscores;
        console.log(
          `    #${r.sampleIndex}: ${r.eval.totalScore}/100 | id=${s.identityAndBodyLock5} comp=${s.garmentComposition5} ` +
          `size=${s.sizingAndCutGeometry5} real=${s.photorealismAndNaturalism5} spec=${s.imageSpec10}/10 ` +
          `| cropObs=${r.eval.croppedHemObserved} | repairs=${r.repairPasses} | ${r.durationMs}ms`
        );
        if (r.eval.defects?.length) console.log(`      Defects: ${r.eval.defects.slice(0, 3).join(' | ')}`);
      }
    }
    console.log(`Artifact: ${artifactPath}`);
    return;
  }

  if (cmd === 'compare') {
    const [pA, pB] = flags._;
    if (!pA || !pB) throw new Error('Usage: node scripts/eval.mjs compare <runA.json> <runB.json> [--cross-vendor]');
    const cmp = await compareSavedRuns(dataDir, resolve(pA), resolve(pB), {
      crossVendor: flags['cross-vendor'] !== false
    });
    console.log('\n=== BLINDED SWAPPED-ORDER PAIRWISE COMPARISON ===');
    console.log(
      `Target: ${cmp.target} | A=${cmp.runA} (${cmp.scoreA}) vs B=${cmp.runB} (${cmp.scoreB})`
    );
    console.log(
      `Verdict: ${cmp.overallWinner} (Wins A=${cmp.winsA}, Wins B=${cmp.winsB}, Ties=${cmp.ties}) | Cost: $${cmp.totalCostUsd}`
    );
    for (const c of cmp.comparisons) {
      console.log(`  [${c.id}] winner=${c.winner} consistency=${c.consistencyRate}`);
      for (const p of c.passes) {
        console.log(`    ${p.model} (${p.order}): -> ${p.mappedWinner} (${p.margin}) — ${p.reason}`);
      }
    }
    return;
  }

  throw new Error(`Unknown command: ${cmd}`);
}

function parseFlags(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        out[k] = next;
        i += 1;
      } else {
        out[k] = true;
      }
    } else {
      out._.push(a);
    }
  }
  return out;
}

main().catch((err) => {
  console.error('Eval failed:', err.message);
  process.exit(1);
});
