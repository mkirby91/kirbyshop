# KirbyShop — Future Improvements & Options Roadmap

A living backlog of potential upgrades and optional paths for **KirbyShop**, prioritized around keeping the app dead-simple for everyday use while keeping ongoing costs at **$0**.

---

## 1. Gemini & AI Decal Automation Options

### 1.1 Side-by-Side Gemini Popup *(Quick Win — $0; Global `Ctrl+V` Auto-Paste already shipped)*
- **What's left:** Optionally open `gemini.google.com` in a positioned side-by-side popup window (`window.open` with explicit width/height) instead of a full tab so both KirbyShop and Gemini stay visible at once. *(Global `Ctrl+V` paste-back and `?prompt=` URL prefill are already live!)*
- **Cost:** $0 forever.
- **Reliability:** High — pure standard browser behavior, never breaks when Gemini updates its UI.

### 1.2 1-Click Free-Tier Gemini *SVG* Vector Decals *(True 1-Click — $0)*
- **What it does:** Uses a free-tier Google AI Studio API key (no credit card required) with a Gemini Flash text/vision model to generate clean **SVG vector graphics** directly inside KirbyShop in one click. Works both from a text idea (e.g., *"checkered racing stripe"*, *"vintage shield with 55"*, *"flame set"*) and by tracing simple logos from a cropped car photo.
- **Why SVG rocks for Hot Wheels:** True transparency out of the box (no background removal needed) and razor-sharp edges at any 600 DPI tiny scale.
- **Tradeoff:** Best for numbers, stripes, flames, badges, and clean graphic logos; not suited for painterly or photorealistic artwork.
- **Cost:** $0 (free-tier AI Studio quota; key stored locally in browser Settings, never committed to git).

### 1.3 Optional 1-Click Direct Gemini Image API *(True 1-Click for Everything — ~$5 Prepaid)*
- **What it does:** Adds an optional API key field in a tucked-away Settings screen so KirbyShop can call the Gemini Image model directly—turning both *"Create New Decal"* and *"Extract Decal from Car Photo"* into a single button click inside KirbyShop with automatic background cleanup. Keeps the free guided wizard available as a fallback.
- **Cost:** One-time **$5 prepaid credit** on Google AI Studio (no monthly fee, hard cap so it can never auto-bill). At ~$0.04/image, $5 covers **~125+ AI decals** (typically 1–2 years of personal use).

### 1.4 Live Prompt Refinement & Hot Wheels Style Presets
- **What it does:** Tune `src/config/geminiPrompts.ts` after testing on real car photos, and add 1-click hobby presets tailored to 1:64 customs (e.g., *Vintage Sponsor Logo*, *Door Number Roundel*, *Hood/Side Flames*, *Mini License Plate*, *Pin-Striping*).

### 1.5 Search-First Existing SVG / Isolated Logo Lookup (Before Generating)
- **Why:** Famous racing sponsors and emblems (Gulf, STP, Goodyear, Pennzoil, Castrol, Mooneyes, OEM badges, etc.) already exist online as crisp official SVGs or isolated PNGs—which avoids AI letter-warping or slightly altered fonts when extracting from an angled, low-res car photo.
- **Two-part approach:**
  1. **Prompt upgrade (`buildExtractDecalPrompt`):** Ask Gemini to first identify whether the decal on the car is a known real-world brand/sponsor/emblem and search for the authentic logo reference—returning a direct link to an existing clean SVG/isolated PNG if found, or using that authentic reference to keep spelling, proportions, and colors exact when flattening/generating.
  2. **1-Click "Search Clean Logo First" button in KirbyShop:** Opens a pre-filtered Google Images search (e.g., `"<decal name>" vector OR "transparent png" OR svg -car -mockup`) so if the real logo pops up immediately, he can just right-click → **Copy Image** and paste it straight into KirbyShop without needing AI generation at all.

### 1.6 Custom KirbyShop Gemini Companion Chrome Extension *(Pre-Fill Prompt + Auto-Attach Car Photo)*
- **What it does:** A lightweight Manifest V3 Chrome extension scoped strictly to KirbyShop + `gemini.google.com`. When clicking **Copy Car Photo & Open Gemini**, KirbyShop hands the cropped car PNG + prompt to the extension (via `window.postMessage` → `chrome.storage.session`), and the extension pre-fills the prompt **and** attaches the cropped photo directly into Gemini's composer—stopping there so the user reviews it and presses **Enter** (no auto-submit, no scraping).
- **Distribution tradeoffs on Windows Chrome:**
  - *Load Unpacked (Developer Mode):* Free ($0), but Windows Chrome periodically shows a *"Disable developer mode extensions"* warning prompt.
  - *Unlisted Chrome Web Store:* Zero warning popups + automatic remote updates, requires a one-time **$5** Chrome Web Store developer registration fee *(compare against Option 1.3's $5 prepaid official Gemini API credit, which needs no extension at all)*.

---

## 2. Hot Wheels Decal Studio Enhancements

### 2.1 Left & Right Mirror Pairs (For Asymmetrical Side Decals)
- **What it does:** A simple **"Print Left & Right Pairs"** toggle per decal that automatically prints half normal and half horizontally flipped—essential for asymmetrical flames, slanted racing numbers, or directional side stripes that need to face forward on both sides of a car.

### 2.2 Reuse Partially Printed Decal Sheets ("Start Lower on Page")
- **What it does:** Waterslide decal paper is expensive—if he only used the top 3 inches of a sheet last week, a simple **"Skip Top ___ inches / mm"** setting lets him feed the same sheet back in and print cleanly in the unused lower half without wasting paper.

### 2.3 Quick 1:64 Scale Size Presets
- **What it does:** One-click helper pills next to Max Width / Max Height for common Hot Wheels dimensions (e.g., *Door Number 0.35"*, *Hood Logo 0.45"*, *Side Graphic 1.50"*, *License Plate 0.22"*) so he doesn't always need to measure from scratch.

### 2.4 Simple Touch-Up Eraser Brush
- **What it does:** Adds a chunky, undo-able manual eraser brush in **From Image File** and **Ask Gemini** cleanup previews so he can dab away a stray pixel or tiny artifact after automatic background removal.

### 2.5 Saved Editable Decal Sheets (In-App + Portable `.kirbyshop` Files) *(Shipped ✓)*
- **In-App "Saved Sheets" (Primary workflow for Dad):**
  - Clean **Sheet Name** bar at the top of the Decal Studio with **Saved Sheets**, **Make a Copy**, and **New Sheet** buttons.
  - Visual sheet picker showing mini thumbnails of the decals inside each saved sheet (e.g., *"'69 Camaro Build — 3 decals · 65 total · Dec 11"*), plus Open, Duplicate, and Delete.
  - **Auto-save while editing** (`IndexedDB`) with a subtle `"Saved ✓"` indicator so he can never accidentally lose work by forgetting to click Save.
  - **Self-contained decal snapshots:** Each saved sheet embeds a snapshot of its decals so deleting an item from *My Saved Library* later never breaks or blanks out old saved sheets.
- **Portable `.kirbyshop` Sheet Files (Backup & Remote Help):**
  - **Save Sheet File** / **Open Sheet File** via the native Windows file picker, bundling the sheet name, White/Clear paper settings, units, sizes, quantities, and decal PNGs into one self-contained `.kirbyshop` JSON file.
  - Lets *you* prep a tricky decal sheet on your own computer and email him the `.kirbyshop` file so he can open, tweak counts/sizes, and print it himself—and doubles as a simple PC-to-PC backup.

---

## 3. Photo Cropping & Combiner Enhancements

### 3.1 Simple Lighting / Brightness Tune-Up
- **What it does:** One gentle **"Brighten Photo"** slider (plus a 1-click **"Auto Fix Lighting"** toggle) for slightly dim tabletop or garage eBay photos—without overwhelming exposure/curves/levels menus.

### 3.2 Fine Straighten Slider (±15°)
- **What it does:** Complements the 90° rotate buttons inside the shared Crop Editor for leveling slightly crooked phone photos.

### 3.3 Optional 1-Click Default Save Folder
- **What it does:** Lets him optionally pick a default folder once (e.g., `Pictures\eBay Ready`) via `showDirectoryPicker` so future saves can drop straight in without browsing folders, while still offering standard "Save As".

---

## 4. Deployment, Remote Updates & Reliability

### 4.1 Automated GitHub Pages / Cloudflare Pages Deploy
- **What it does:** Add a ready-to-use `.github/workflows/deploy.yml` so every `git push` automatically builds, runs `npm test`, and publishes the latest KirbyShop version to his Windows desktop PWA.

### 4.2 Friendly Update Notice
- **What it does:** Shows a gentle *"KirbyShop was updated with improvements!"* confirmation when a new version activates on launch.

### 4.3 Export / Backup "My Saved Decal Library"
- **What it does:** One-click export/import of his IndexedDB Decal Library to a single `.kirbyshop-backup.json` file so his favorite decals are easy to transfer if he ever gets a new Windows PC.
