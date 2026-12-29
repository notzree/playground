# FITDROP — v1 MVP (+ Path 1 3D Fit Blueprint & Multi-Context Calibration)

A mobile-first fashion social PWA built around **weekly curated fashion packs**, **parametric 3D fit blueprints & depth maps**, **owned-clothes in-context fit calibration**, **community Cop/Drop fit checks**, and a **pluggable frontier AI virtual try-on backend**.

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

## Key Capabilities

- **Path 1 3D Fit Blueprint & Depth Map (`public/fit3d.js`):**
  - Interactive 360° rotatable 3D mannequin built directly from your body measurements (`height`, `chest`, `shoulders`, `waist`, `hips`, `inseam`) wearing parametric garment shells scaled to each piece's exact cm dimensions.
  - Visually locks **cropped hems** (exposing the belt/waistband when a shirt is shorter than your torso), boxy chest volume, drop shoulders, coat lengths, and trouser ankle stack.
  - Exports clean, HUD-free **3D Blueprint PNGs** (for Gemini Multi-Ref, FLUX Kontext Max Multi, and OpenAI `image[]` edits) and **Z-Buffer Depth Map PNGs** (for `fal-ai/flux-pro/v1/depth`).
- **In-Context Fit Calibration ("Owned Clothes Fit Anchors"):**
  - Upload photos of **yourself wearing clothes you already own** + their known dimensions (e.g., a 66cm tee).
  - FITDROP calculates the exact cm delta against any target garment (e.g., *"-11cm shorter than your owned tee → hem must sit 11cm higher"*) and passes the owned-clothes photo right into the AI model's multimodal context.
- **Rich Garment Visual Context & Custom Pieces:**
  - Attach **flat-lay/product photos** + **on-human-model photos** (plus optional model height/weight/size) to any pack item, or click **`+ Custom`** in Fit Studio to drop in any real garment from Grailed/SSENSE with exact flat-lay cm measurements.
  - Live **cm override sliders** (`Length`, `Chest`, `Shoulder`, `Inseam`, `Hem Opening`) and a **Jacket ON/OFF** toggle let you inspect cropped tops clearly in 3D before generating.
- **Pluggable Frontier AI Providers (`src/providers/`):**
  - **Google Gemini Image (`GEMINI_API_KEY`):** `gemini-3-pro-image-preview` (up to 14 refs — best for full multi-context!) and `gemini-2.5-flash-image` (fast, up to 4 priority refs).
  - **fal.ai (`FAL_KEY`):** Auto-uploads local PNGs to `fal-cdn-v3` and supports `fal-ai/flux-pro/kontext/max/multi`, `fal-ai/flux-pro/v1/depth` (strict 3D depth lock), `fal-ai/flux-2/edit`, and `fal-ai/fashn/tryon/v1.6`.
  - **OpenAI GPT Image (`OPENAI_API_KEY`):** `gpt-image-1.5` / `gpt-image-1` via multi-image `FormData` `image[]` edits.
  - **Demo Studio (Built-in, Free):** Works immediately with zero API keys.

---

## Configuring Live AI Keys

Copy `.env.example` to `.env`, **or** paste your key directly in the app under **Twin & AI → Image Generation Engine** (stored locally in gitignored `data/secrets.json`).

```bash
cp .env.example .env
```
