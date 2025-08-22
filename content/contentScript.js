// contentScript.js – builds the hover inspector UI with a Shadow DOM for isolation.
(function() {
  const STATE = { enabled: false, raf: 0, lastTarget: null, idCounter: 1 };
  const ATTR_ID = 'data-inspecto-id';

  // Inject page script to track event listeners
  function injectPageScript() {
    const script = document.createElement('script');
    script.src = chrome.runtime.getURL('content/inject.js');
    script.type = 'module';
    (document.head || document.documentElement).appendChild(script);
    script.remove();
  }
  injectPageScript();

  // root overlay (shadow DOM) for UI + highlight box
  const host = document.createElement('div');
  host.style.all = 'initial';
  host.style.position = 'fixed';
  host.style.pointerEvents = 'none';
  host.style.top = '0';
  host.style.left = '0';
  host.style.zIndex = '2147483647'; // above everything
  document.documentElement.appendChild(host);
  const shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = `
    :host { all: initial; }
    .panel {
      position: fixed;
      max-width: 520px;
      min-width: 360px;
      max-height: 60vh;
      overflow: hidden;
      font: 13px/1.45 system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial;
      color: #111;
      background: rgba(255,255,255,.96);
      border: 1px solid rgba(0,0,0,.08);
      box-shadow: 0 6px 24px rgba(0,0,0,.15);
      border-radius: 14px;
      padding: 10px 10px 8px;
      backdrop-filter: blur(6px);
      pointer-events: auto;
      transition: opacity .12s ease, transform .12s ease;
    }
    .hidden { opacity: 0; transform: translateY(4px); pointer-events: none; }
    .row { display: flex; align-items: center; gap: 8px; }
    .title { font-weight: 600; font-size: 13px; }
    .tags { font-size: 11px; color: #555; margin-left: auto; display: flex; gap: 6px; }
    .tag { padding: 2px 6px; background: #f3f4f6; border-radius: 999px; border: 1px solid #e5e7eb; }
    .tabs { display: flex; gap: 6px; margin-top: 8px; }
    .tab { padding: 4px 8px; border: 1px solid #e5e7eb; border-radius: 8px; background: #f9fafb; cursor: pointer; user-select: none; }
    .tab.active { background: #111827; color: white; border-color: #111827; }
    .body { margin-top: 8px; background: #fff; border: 1px solid #e5e7eb; border-radius: 10px; overflow: auto; max-height: 42vh; }
    pre { margin: 0; padding: 10px 12px; white-space: pre-wrap; word-break: break-word; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
    .controls { display: flex; gap: 8px; margin-top: 8px; }
    .btn { padding: 6px 10px; border: 1px solid #e5e7eb; border-radius: 8px; background: #f9fafb; cursor: pointer; user-select: none; }
    .btn:hover { background: #111827; color: #fff; border-color: #111827; }
    .highlight {
      position: fixed; border: 2px solid #60a5fa; border-radius: 6px;
      outline: 2000px solid rgba(96,165,250,.08); /* dim rest slightly */
      pointer-events: none;
    }
    .search { width: 100%; padding: 6px 10px; border: 1px solid #e5e7eb; border-radius: 8px; }
  `;
  shadow.appendChild(style);

  const panel = document.createElement('div');
  panel.className = 'panel hidden';
  panel.innerHTML = `
    <div class="row">
      <div class="title">Inspecto</div>
      <div class="tags">
        <span class="tag" id="elTag"></span>
        <span class="tag" id="sizeTag"></span>
      </div>
    </div>
    <div class="tabs">
      <div class="tab active" data-tab="html">HTML</div>
      <div class="tab" data-tab="css">CSS</div>
      <div class="tab" data-tab="events">Events</div>
      <div class="tab" data-tab="data">Data</div>
    </div>
    <input class="search" id="search" placeholder="Filter (⌘/Ctrl+F)">
    <div class="body"><pre id="content"></pre></div>
    <div class="controls">
      <div class="btn" id="copyBtn">Copy</div>
      <div class="btn" id="toggleAll">CSS: changed only</div>
      <div class="btn" id="pinBtn">Pin</div>
    </div>
  `;
  shadow.appendChild(panel);

  const highlight = document.createElement('div');
  highlight.className = 'highlight';
  shadow.appendChild(highlight);

  let pinned = false;
  let cssShowAll = false;
  let currentTab = 'html';
  let currentText = '';

  function setPanelVisible(v) {
    panel.classList.toggle('hidden', !v);
    highlight.style.display = v ? 'block' : 'none';
  }

  function getPathFor(el) {
    const parts = [];
    while (el && el.nodeType === 1 && parts.length < 5) {
      let sel = el.nodeName.toLowerCase();
      if (el.id) { sel += `#${el.id}`; parts.unshift(sel); break; }
      let nth = 1, sib = el;
      while ((sib = sib.previousElementSibling) != null) if (sib.nodeName === el.nodeName) nth++;
      sel += `:nth-of-type(${nth})`;
      parts.unshift(sel);
      el = el.parentElement;
    }
    return parts.join(' > ');
  }

  function shallowHTML(el) {
    const clone = el.cloneNode(false); // no descendants
    for (const child of el.children) {
      clone.appendChild(child.cloneNode(false));
    }
    const tmp = document.createElement('div');
    tmp.appendChild(clone);
    return tmp.innerHTML;
  }

  function prettify(html) {
    try {
      return html.replace(/></g, '>\n<');
    } catch (e) { return html; }
  }

  function collectCSS(el) {
    const computed = getComputedStyle(el);
    const entries = {};
    // Inline styles
    for (let i = 0; i < el.style.length; i++) {
      const prop = el.style[i];
      entries[prop] = entries[prop] || [];
      entries[prop].push({ value: el.style.getPropertyValue(prop), origin: 'inline', selector: 'style=""', href: null });
    }
    // Stylesheets (best-effort; cross-origin is inaccessible)
    for (const sheet of Array.from(document.styleSheets)) {
      let origin = 'internal';
      try {
        if (sheet.ownerNode && sheet.ownerNode.tagName === 'LINK') origin = sheet.href ? 'external' : 'internal';
      } catch (e) {}
      let rules;
      try {
        rules = sheet.cssRules;
      } catch (e) {
        // likely cross-origin
        continue;
      }
      if (!rules) continue;
      for (const rule of Array.from(rules)) {
        if (rule.type === CSSRule.STYLE_RULE) {
          try {
            if (el.matches(rule.selectorText)) {
              const style = rule.style;
              for (let i = 0; i < style.length; i++) {
                const prop = style[i];
                entries[prop] = entries[prop] || [];
                entries[prop].push({ value: style.getPropertyValue(prop), origin, selector: rule.selectorText, href: sheet.href || null });
              }
            }
          } catch (e) {}
        }
      }
    }
    // Build computed dump with origin hint where possible
    const out = [];
    for (const prop of Array.from(computed)) {
      const val = computed.getPropertyValue(prop);
      if (!cssShowAll) {
        // Heuristic: show if there is an origin entry or if inline set
        if (!entries[prop] && val === '') continue;
      }
      const origins = entries[prop] || [];
      const originText = origins.length
        ? origins.map(o => `${o.origin}${o.href ? `(${new URL(o.href, location.href).hostname})` : ''} ${o.selector ? `⇐ ${o.selector}` : ''}` ).join(' | ')
        : 'computed (UA/cascade/cross-origin)';
      out.push(`${prop}: ${val};   /* ${originText} */`);
    }
    return out.join('\n');
  }

  function collectEvents(el, idForPage) {
    return new Promise((resolve) => {
      function onMsg(ev) {
        const d = ev.data;
        if (d && d.source === 'inspecto-injected' && d.type === 'listeners' && d.id === idForPage) {
          window.removeEventListener('message', onMsg);
          resolve(d.listeners || []);
        }
      }
      window.addEventListener('message', onMsg, false);
      window.postMessage({ source: 'inspecto-content', type: 'getListeners', id: idForPage }, '*');
      setTimeout(() => { window.removeEventListener('message', onMsg); resolve([]); }, 200);
    }).then(list => {
      if (!list || !list.length) return 'No direct listeners found.';
      return list.map(l => `• ${l.type} → ${l.listenerName}${l.capture ? ' (capture)' : ''}`).join('\n');
    });
  }

  function collectDataAttrs(el) {
    const out = [];
    for (const [k, v] of Object.entries(el.dataset || {})) {
      out.push(`data-${k.replace(/[A-Z]/g, m => '-' + m.toLowerCase())}="${v}"`);
    }
    return out.length ? out.join('\n') : 'No data-* attributes.';
  }

  function updateTags(el) {
    const elTag = shadow.getElementById('elTag');
    const sizeTag = shadow.getElementById('sizeTag');
    const rect = el.getBoundingClientRect();
    elTag.textContent = el.tagName.toLowerCase() + (el.id ? `#${el.id}` : '') + (el.className ? '.' + String(el.className).trim().split(/\s+/).slice(0,3).join('.') : '');
    sizeTag.textContent = `${Math.round(rect.width)}×${Math.round(rect.height)}`;
  }

  async function render(el, pageId) {
    updateTags(el);
    const rect = el.getBoundingClientRect();
    // Position highlight
    highlight.style.top = `${Math.max(0, rect.top + window.scrollY) - 2}px`;
    highlight.style.left = `${Math.max(0, rect.left + window.scrollX) - 2}px`;
    highlight.style.width = `${Math.max(0, rect.width) + 4}px`;
    highlight.style.height = `${Math.max(0, rect.height) + 4}px`;

    // Position panel near cursor/element
    const x = Math.min(window.innerWidth - 560, rect.left + 8 + window.scrollX);
    const y = Math.min(window.innerHeight - 200, rect.bottom + 8 + window.scrollY);
    panel.style.left = `${Math.max(8, x)}px`;
    panel.style.top = `${Math.max(8, y)}px`;

    const html = prettify(shallowHTML(el));
    const css = collectCSS(el);
    const events = await collectEvents(el, pageId);
    const data = collectDataAttrs(el);

    const contentEl = shadow.getElementById('content');
    const searchEl = shadow.getElementById('search');
    let text = html;
    if (currentTab === 'css') text = css;
    if (currentTab === 'events') text = events;
    if (currentTab === 'data') text = data;
    currentText = text;
    contentEl.textContent = text;
    searchEl.value = '';
    setPanelVisible(true);
  }

  function enable() {
    if (STATE.enabled) return;
    STATE.enabled = true;
    host.style.display = 'block';
    document.addEventListener('mousemove', onMove, { passive: true });
    document.addEventListener('keydown', onKey, { passive: true });
  }
  function disable() {
    if (!STATE.enabled) return;
    STATE.enabled = false;
    host.style.display = 'none';
    setPanelVisible(false);
    document.removeEventListener('mousemove', onMove, { passive: true });
    document.removeEventListener('keydown', onKey, { passive: true });
  }

  function onMove(e) {
    if (!STATE.enabled || pinned) return;
    cancelAnimationFrame(STATE.raf);
    STATE.raf = requestAnimationFrame(() => {
      let target = e.target;
      if (!target || target === document.documentElement || target === document.body) return setPanelVisible(false);
      // avoid hovering over our panel (inside shadow DOM it's separate, but just in case)
      if (target === host) return;
      if (target.closest && target.closest('inspecto-panel')) return;

      STATE.lastTarget = target;
      // Assign unique id for event listener lookup
      let id = target.getAttribute(ATTR_ID);
      if (!id) {
        id = String(++STATE.idCounter);
        try { target.setAttribute(ATTR_ID, id); } catch (err) {}
      }
      render(target, id);
    });
  }

  function onKey(e) {
    // Ctrl/Cmd + F focuses filter
    const isMac = navigator.platform.toUpperCase().includes('MAC');
    if ((isMac && e.metaKey && e.key.toLowerCase() === 'f') || (!isMac && e.ctrlKey && e.key.toLowerCase() === 'f')) {
      const el = shadow.getElementById('search');
      el.focus();
      el.select();
      e.preventDefault();
    }
  }

  // Tab switching
  shadow.addEventListener('click', (e) => {
    const t = e.target;
    if (t.classList.contains('tab')) {
      for (const el of shadow.querySelectorAll('.tab')) el.classList.remove('active');
      t.classList.add('active');
      currentTab = t.dataset.tab;
      if (STATE.lastTarget) {
        const id = STATE.lastTarget.getAttribute(ATTR_ID) || '0';
        render(STATE.lastTarget, id);
      }
    } else if (t.id === 'copyBtn') {
      navigator.clipboard.writeText(currentText).catch(()=>{});
      t.textContent = 'Copied!';
      setTimeout(() => t.textContent = 'Copy', 900);
    } else if (t.id === 'toggleAll') {
      cssShowAll = !cssShowAll;
      t.textContent = cssShowAll ? 'CSS: show all' : 'CSS: changed only';
      if (currentTab === 'css' && STATE.lastTarget) {
        const id = STATE.lastTarget.getAttribute(ATTR_ID) || '0';
        render(STATE.lastTarget, id);
      }
    } else if (t.id === 'pinBtn') {
      pinned = !pinned;
      t.textContent = pinned ? 'Unpin' : 'Pin';
    }
  });

  // Filter
  shadow.getElementById('search').addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    const contentEl = shadow.getElementById('content');
    if (!q) { contentEl.textContent = currentText; return; }
    const lines = currentText.split('\n');
    contentEl.textContent = lines.filter(l => l.toLowerCase().includes(q)).join('\n');
  });

  // Listen to storage and runtime toggle
  chrome.storage.onChanged.addListener((changes) => {
    if ('inspectoEnabled' in changes) {
      const val = changes.inspectoEnabled.newValue;
      if (val) enable(); else disable();
    }
  });
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === 'INSPECTO_TOGGLE') {
      if (msg.enabled) enable(); else disable();
    }
  });

  // initial state
  chrome.storage.local.get('inspectoEnabled').then(({inspectoEnabled}) => {
    if (inspectoEnabled) enable(); else disable();
  });

  // Clicks inside the panel shouldn't trigger page actions
  panel.addEventListener('mousedown', (e) => e.stopPropagation(), true);
  panel.addEventListener('click', (e) => e.stopPropagation(), true);
})();
