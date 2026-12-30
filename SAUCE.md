# SAUCE.md

Playground strategy, monetization architecture, unit economics, and execution plan.

Evidence labels: `[measured]` = Playground repo benchmarks, `[reported]` = public filings, pricing sheets, or 2024 to 2026 market reports, `[modeled]` = math derived from measured and reported inputs.

---

## 1. The thesis

Playground is a free iOS and Android fashion curation app with a stark, editorial SSENSE aesthetic. Every week, Playground drops curated full fits rendered realistically on the user's own body using frontier vision and image generation models.

**Try-on is the hook and conversion engine, not the business.**
- Standalone AI try-on apps fail to retain paid consumers. Google shut down Doppl within one year of launch (June 2025 to April 30, 2026) `[reported]`. Every funded 2025 to 2026 AI fashion peer (Doji $14M, Alta $31M, Daydream $50M, Phia $43M, Gensmo $60M+, Glance AI $200M) is free to consumers `[reported]`.
- AI consumer subscription apps churn ~30% faster than non-AI apps, keeping only 6.1% of monthly subscribers at 12 months (RevenueCat 2026) `[reported]`.
- Pure luxury outbound affiliate links also fail on iOS. Luxury retailers pay 3.5% to 7% nominal, sub-networks take 18% to 25%, and iOS tracking limits (Safari ITP plus 80% to 85% ATT opt-out) leak 40% to 60% of conversions `[reported]`.

**The real business is brand demand generation and native full-fit commerce.**
- Emerging contemporary DTC apparel brands ($1M to $20M revenue) spend 25% to 35% of revenue on marketing, pay $80 to $250+ CAC on Meta (rising 5% to 9% YoY), and lose 20% to 35% of orders to returns `[reported]`.
- Physical clothing commerce pays **0% Apple and Google App Store fee** (App Store Guideline 3.1.3(e)), unlike the 15% to 30% cut on digital subscriptions and credit packs `[reported]`.
- Playground captures a signal Meta and TikTok do not have: explicit body geometry plus which exact garments a user tried on their own body, sized, saved, shared, or skipped.

---

## 2. The two-gate rule (protecting taste integrity)

Paid brand placement kills a fashion app if users think weekly drops are bought by mediocre labels. Every brand monetization mechanic sits behind two gates:

1. **Editorial gate first.** Only brands that match Playground's aesthetic and quality bar enter the catalog. Unapproved brands cannot buy placement.
2. **Taste-matched distribution second.** Approved brands pay to boost reach only to users whose style preferences, body geometry, and try-on history match those garments.

Users see clothes they actually want, brands beat Meta CAC, and Playground preserves editorial trust.

---

## 3. Monetization stages

### Stage 1: Native full-fit commerce (0 to 5k active users)
Do not sell ads before proving conversion. Make money directly by selling clothes for curated indie brands at zero upfront risk to the brand.

- **Partner profile:** 10 to 20 emerging contemporary Shopify/DTC brands ($1M to $15M/yr) that fit the SSENSE aesthetic and feel Meta CAC pressure.
- **Commerce rail:** Shopify Collective (0% platform fee, 20% to 30% wholesale margin, Checkout Kit / Shop Pay, $50k GMV minimum removed) or Violet.io (15% to 25% negotiated direct commission, single multi-merchant cart, brand as Merchant of Record so Stripe processing does not crush Playground's share) `[reported]`.
- **Catalog breadth fallback:** Direct S2S affiliate integrations (Impact, Rakuten, Partnerize) with app-to-app deep links for anchor luxury pieces only. Skip 25% sub-network cuts (Skimlinks) and never hold wholesale inventory.
- **Consumer experience:** Weekly drop try-ons stay 100% free, naturally bounded to the drop cadence (3 to 4 looks per week = 12 to 16 renders per active user per month).

### Stage 2: Brand-funded drops and performance budgets (5k to 50k active users)
Once Stage 1 proves real conversion numbers (try-ons to orders and effective CPA), pull directly from brands' Meta acquisition budgets.

- **Target-CAC boosted drops (Shopify Shop Campaigns / Depop Boosted model):** Approved brands bid a higher pay-per-sale CPA (20% to 30%) to increase allocation to taste-matched users in weekly drops. Zero wasted-impression risk for the brand.
- **Qualified cost-per-try-on (CPTO):** Brands co-fund drops at $0.50 to $1.50 per personalized user try-on. Against $0.049 measured render COGS, try-on compute flips from a cost center into a ~90% gross-margin revenue line `[modeled]`.
- **Sponsored weekly drop slots and capsules:** $5k to $25k flat placement plus 10% to 15% net sales share for an approved brand to anchor a drop.

### Stage 3: Social loop, brand SaaS, and optional power tier (50k+ active users)
- **Consumer social loop (acquisition engine):** One-tap sharing of rendered fits ("Cop or Drop" to iMessage, IG Stories, and friend feeds) drives organic installs so Playground does not burn commerce margin buying Meta ads.
- **Brand portal SaaS (ShopMy / Alta playbook):** $500 to $3,000/month recurring subscriptions for self-serve drop submissions, try-on-to-buy funnels, size-preference telemetry, and white-label sizing-accurate VTO widgets to reduce 20% to 35% return rates `[reported]`.
- **Optional consumer membership (never core):** $9.99/month (capped at 60 to 80 off-drop renders) or credit packs ($4.99 for 25 renders) strictly for off-drop power features (paste any external product URL, unlimited closet remixes, early drop access). Weekly drops stay free forever.

---

## 4. Unit economics snapshot

Base compute from Playground evals `[measured]`:
- Stage-2 try-on render (`bytedance/seedream/v5.5/edit`): **$0.049 / render**
- Stage-1 Studio Twin (one-time onboarding): **$0.0675** ($0.0113/month amortized over 6 months) `[modeled]`
- Steady-state monthly COGS: 10 try-ons = **$0.50**, 30 try-ons = **$1.48**, 100 try-ons = **$4.91** `[modeled]`

| Model | Net Rev / Unit / Mo | Gross Margin @ 10/mo | Gross Margin @ 30/mo | Gross Margin @ 100/mo | Verdict |
|---|---:|---:|---:|---:|---|
| Freemium $9.99 sub (5% paid, free = 10/mo) | $0.42 / MAU | n/a | -30% | Negative | Fails on free-tier drag `[modeled]` |
| Outbound luxury affiliate mid (3.5% conv, $450 AOV, 8.5%, ret-adj) | $1.00 / MAU | 50% | -48% | -389% | Fails above 10 renders/MAU `[modeled]` |
| Native checkout base (5% conv, $450 AOV, 15% net, ret-adj) | $2.70 / MAU | 81% | 45% | -82% | Healthy across weekly drops `[modeled]` |
| Native checkout high (6% conv, $600 AOV, 18% net, ret-adj) | $5.18 / MAU | 90% | 71% | 5% | Positive even at heavy use `[modeled]` |
| Capped $9.99 power tier (15% IAP, 60 render cap) | $8.49 / paying | 94% | 83% | Capped at 60 | Safe COGS shield for power users `[modeled]` |

One $450 full-fit sale at 20% net native checkout generates **$90**, covering ~1,800 Seedream 5.5 try-on renders `[modeled]`.

---

## 5. Data flywheel and telemetry to build from user #1

Every user session should emit structured events to build the taste and sizing graph before any heavy ML is needed:

- `onboarding_style_selected` (`stylePreferences`, `heightCm`)
- `drop_viewed` (`packId`, `dropCode`, `position`)
- `fit_tryon_requested` (`packId`, `garmentIds`, `sizes`, `provider`, `durationMs`, `costUsd`)
- `garment_size_changed` (`garmentId`, `fromSize`, `toSize`, `profileHeightCm`)
- `fit_saved` / `fit_deleted` / `fit_shared` (`renderId`, `packId`, `channel`)
- `garment_shop_clicked` (`garmentId`, `brand`, `size`, `price`, `checkoutRail`)
- `order_completed` / `order_returned` (`orderId`, `garmentIds`, `sizes`, `gmv`, `commissionNet`)

This dataset enables:
1. Per-user drop ranking and personalized fit curation.
2. Brand attribution proof (try-ons to clicks to net kept sales).
3. Sizing calibration feedback (which real cm ease deltas lead to kept purchases vs returns).

---

## 6. Product build sequence

1. **Real-garment try-on quality (eval-driven):** Continue hill-climbing `feat/tryon-eval-hillclimb` against the frozen `FIT-VTO` + `VITON-HD` dataset benchmark (`node scripts/eval.mjs dataset`) so real product flat-lays transfer accurately across tight, cropped, fitted, and oversized cuts, then validate on a small private multi-size golden photo panel.
2. **Mobile MVP polish (`feat/mobile-app-mvp`):** Keep the 3-step SSENSE onboarding, photo manager, and weekly drop experience minimal and fast on iOS and Android. Add structured event logging (`src/events`) and one-tap fit sharing.
3. **Real catalog + first checkout rail:** Replace placeholder `example.com` items in `src/catalog.mjs` with 10 to 15 real indie Shopify/DTC garments (real flat-lay product photos, real size charts, real checkout links / Shopify Collective or Violet sandbox integration).
4. **First 500 users + conversion proof:** Ship weekly drops to early users, track `tryon -> shop click -> purchase` conversion, and use those verified numbers to close paid Stage-2 brand drop deals.
