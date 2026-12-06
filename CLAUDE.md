# remalteam-landing (remalteam.com)

Landing site for مكتب الرمال تيم العقارية. Static HTML in `public/`, served by the Cloudflare Worker in `worker.js` (`wrangler.jsonc`). README.md has the full file map; `docs/units.md` has the unit schema and steps.

## This repo is PUBLIC
- No secrets, tokens, `.env`/`.dev.vars` files, database dumps, or client data in any commit, PR, issue, or comment. Client data lives only on Islam's Mac (`~/RT-private`); refer to a client by the last 4 digits of their number.
- The IndexNow key in `public/bef2f3062074c9ff62a6e9800fdf317f.txt` is public by design (`.gitleaksignore`).

## Content and build
- Office data (name, CR, FAL, WhatsApp, address, socials) lives only in `content/site.json`. Never hard-code it elsewhere. When the repo sits inside `~/Code/RT`, the build refuses to run if `site.json` disagrees with `../brand/design-system/company.json`.
- City/service pages: one JSON per page in `content/pages/`. Units: `content/units.json` plus one file per unit in `content/units/`, media in `content/unit-media/<code>/`.
- After any change to `content/`, run `node scripts/build-pages.mjs` and commit the generated files in `public/` with it.
- No unit goes public without its REGA ad licence; figures come from the REGA record. Never invent a figure.
- Public pages carry CR 7053922824, FAL 1200048445, and WhatsApp 0535330034 (from `site.json`). Exception by design: unit pages (`public/units/`) show FAL and WhatsApp but not the CR number (`docs/units.md`). Clients never see bank names or rates.
- WhatsApp CTAs outside the site (TikTok, Snapchat, Google Business, WhatsApp status, anything shared as a link) use `https://remalteam.com/wa/{tiktok|snap|google|site|status}`. `worker.js` 302s them to WhatsApp and counts clicks in Analytics Engine; a new channel needs a new entry there.
- On the site itself, links go straight to wa.me: non-unit pages use only `siteWaHref()` with the site prefill (`scripts/whatsapp-links.test.mjs` enforces it); unit pages carry their own prefill.

## Tests
- `node --test scripts/*.test.mjs` (no dependencies, no `npm install`). Runs on every PR in `.github/workflows/test.yml`.

## Security headers
- Headers live in `public/_headers`; the CSP is enforced. Any new external script, style, font, image, frame, or connect source must be added to the CSP in the same change, or the browser blocks it.
- No inline scripts except the one-line `js` class in `index.html`, allowed by its sha256 in the CSP (change both together). Page scripts go in `public/assets/`.

## 3D hero
- After editing `public/assets/scene.js`, run `scripts/render-hero-fallback.sh` (needs Chrome, node 22+, python3, cwebp, so it runs on the Mac) and commit the new WebP files and `index.html` change.

## Deploy
- `npx wrangler@4.149.0 deploy`, only with Islam's explicit yes for that deploy. Pushing or merging deploys nothing.
- Wrangler is pinned. Upgrade on purpose only, to a release at least two weeks old, in its own PR.
- Local run with the real headers: `npx wrangler@4.149.0 dev --local`.
- Code goes as PRs; merge only with Islam's yes.
