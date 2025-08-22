# Inspecto – Hover to Inspect (Chrome Extension)

**Inspecto** lets you hover over any element and instantly see:
- The element's HTML (with immediate children only)
- Computed CSS (with best-effort origin: inline, internal `<style>`, external `<link>`, or "computed (UA/cascade/cross-origin)")
- Direct JavaScript event listeners (captured after activation + inline `on*` handlers)
- `data-*` attributes

### Highlights
- **Fast & Lightweight**: Single overlay, throttled via `requestAnimationFrame`, passive listeners, Shadow DOM isolation.
- **Intuitive UI**: Clean panel, subtle highlight, search filter, tabs, copy buttons, and a "changed-only" CSS view (default) for readability.
- **Toggle Easily**: Popup switch or **Alt+Shift+I**.
- **Robust**: Works on modern frameworks, handles dynamic DOM; avoids crashing on cross-origin stylesheets.
- **Copy-to-Clipboard**: One click to copy any tab's content.

> Note: Browser security prevents reading CSS rules from **cross-origin stylesheets**; these appear as `computed (UA/cascade/cross-origin)`. Also, event listeners added *before activation* are not tracked (there is no standard page API), but inline `on*` handlers are shown. Listeners added **after activation** are captured via a light monkey patch.

## Install (Developer Mode)
1. Download and unzip the release (or the `.zip` created by this package).
2. Go to `chrome://extensions` → enable **Developer mode** (top-right).
3. Click **Load unpacked** and select the unzipped `Inspecto` folder.

## Usage
- Click the extension icon to open the popup, then flip the toggle **on**.
- Or press **Alt+Shift+I** to toggle.
- Hover any element to see details; use the **tabs** to switch between HTML / CSS / Events / Data.
- **Copy** copies the current tab's content.
- **Pin** freezes the panel for the current element; click **Unpin** to resume hover.
- In **CSS** tab, "CSS: changed only" (default) tries to keep output concise. Click to "show all".

## Files
- `manifest.json` – MV3 manifest
- `background.js` – handles keyboard command + broadcast toggle
- `content/contentScript.js` – hover overlay and collectors (HTML/CSS/Events/Data)
- `content/inject.js` – page-context script that tracks **addEventListener** registrations
- `popup/*` – minimal UI to toggle

## Design & Performance Notes
- Single Shadow DOM overlay to avoid site CSS conflicts and to keep reflows minimal.
- Mousemove processing is **rAF-throttled**; listeners are passive.
- CSS rule origin is computed by scanning `document.styleSheets` (same-origin only). We gracefully skip cross-origin.
- Computed styles rely on `getComputedStyle`. "Changed-only" is a heuristic that prefers properties with known origins or non-empty computed values.
- Event listeners: we track those added **after** activation by wrapping `EventTarget.prototype.addEventListener`. Inline `on*` handlers are surfaced. Framework-internal delegation may not expose per-element functions (by design).

## Cross-Browser
Built with standard DOM APIs and should port to other Chromium browsers and (with small manifest changes) to Firefox MV3 (still evolving).

## Privacy
Inspecto does not collect or transmit data. All work happens in-page.
