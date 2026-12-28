# FITDROP — v1 MVP

A mobile-first fashion social PWA built around **weekly curated fashion packs**, **exact garment-to-body sizing telemetry**, **community Cop/Drop fit checks**, and a **pluggable frontier AI virtual try-on backend**.

Zero npm dependencies — runs directly on **Node.js 22+**.

---

## Quick Start

```bash
node server.mjs
```

Then open **http://localhost:3000** on your desktop or phone browser (PWA installable).

To run automated tests:

```bash
node --test tests/*.test.mjs
```

---

## Key Features

- **Weekly Fashion Drops (`Drops` tab):** Curated full-outfit packs with live drop countdown, personalized Fit Score per pack, Cop/Drop community voting, bookmarks, and discussion comments.
- **Fit Studio & Exact Sizing Engine (`Fit Studio` tab):**
  - Swap individual pieces across `Outerwear`, `Top`, `Bottom`, `Footwear`, and `Accessory`.
  - Toggle sizes (`XS`–`XXL`, US shoe sizes) with real-time centimeter ease math (`Chest ease`, `Shoulder drop/side`, `Hem length`, `Waist ease`, `Inseam break`) and auto-recommended sizes.
  - **S vs. XL Side-by-Side Split Compare** to visually decide whether to size up or cop.
  - **Inspectable Exact-Sizing Prompt:** Translates real cm deltas into explicit drape instructions for frontier image models.
- **Social Fit Check Feed (`Feed` tab):** Publish your try-on renders for the community to vote Cop or Drop, or tap **"Try On Me →"** on anyone's post to load their outfit scaled to *your* body.
- **Digital Body Twin & Pluggable AI Engine (`Twin & AI` tab):**
  - Upload a reference body photo + height/weight/build/fit preference (with anthropometric auto-estimator and manual cm fine-tuning).
  - Switch between:
    - **Demo Studio (Built-in, Free):** Parametric editorial silhouette that visibly expands/contracts shoulders, chest volume, coat length, and trouser stack based on real sizing math.
    - **Google Gemini Image (`GEMINI_API_KEY`):** `gemini-2.5-flash-image` / `gemini-3-pro-image-preview` multi-reference try-on.
    - **fal.ai (`FAL_KEY`):** `fal-ai/flux-pro/kontext/max`, `fal-ai/flux-2/edit`, or `fal-ai/fashn/tryon/v1.6`.
    - **OpenAI GPT Image (`OPENAI_API_KEY`):** `gpt-image-1` / `gpt-image-1.5`.

---

## Configuring Live AI Keys

Either copy `.env.example` to `.env` and fill in any key, **or** paste your key directly in the app's **Twin & AI → Image Generation Engine** card (stored locally in gitignored `data/secrets.json`).

```bash
cp .env.example .env
```
