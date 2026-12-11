# KirbyShop — Photo & Hot Wheels Decal Studio

A simple, privacy-first Windows PWA built for everyday photo cropping, photo combining (eBay & forum listings), and exact-scale Hot Wheels waterslide decal sheet printing.

- **\$0 ongoing hosting** (100% static client-side app; deploys free on GitHub Pages or Cloudflare Pages).
- **Effortless remote updates** (push a commit → Dad automatically gets the newest version next time he opens KirbyShop).
- **Native Windows Save As dialogs** when installed through Microsoft Edge or Google Chrome.

---

## Local Development

```bash
npm install
npm run dev
```

Run unit tests and production build verification:

```bash
npm test
npm run build
```

---

## Deploying Free & Setting Up on Dad's Windows PC

### 1. Host Free on GitHub Pages (or Cloudflare Pages)
- Push this folder to a GitHub repository.
- **Cloudflare Pages:** Connect the repo, set build command `npm run build` and output directory `dist`. Done!
- **GitHub Pages:** Deploy `dist/` via GitHub Actions (`base: './'` is already configured in `vite.config.ts`).

### 2. One-Time Setup on Dad's Windows PC (2 Minutes)
1. Open your KirbyShop URL in **Microsoft Edge** (preinstalled on Windows) or **Google Chrome**.
2. In Edge: click `...` (top-right) → **Apps** → **Install this site as an app** → name it **KirbyShop**.
3. Check **Pin to taskbar** and **Create Desktop shortcut**.
4. KirbyShop now opens from his Desktop in its own clean app window (no browser tabs or URL bar) and automatically updates whenever you deploy changes!

---

## Tuning the Free Gemini Prompts

All prompt templates for the guided **Ask Gemini (Free)** helper live in one file:
- `src/config/geminiPrompts.ts`

Edit `buildNewDecalPrompt()` or `buildExtractDecalPrompt()` and push to update Dad's app automatically.
