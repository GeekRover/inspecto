// Runs in the page context. Tracks addEventListener and exposes a simple query API via postMessage.
(function() {
  if (window.__inspectoInjected) return;
  window.__inspectoInjected = true;

  const registry = new WeakMap();
  const origAdd = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function(type, listener, options) {
    try {
      let list = registry.get(this);
      if (!list) { list = []; registry.set(this, list); }
      list.push({
        type,
        listenerName: (listener && listener.name) || 'anonymous',
        capture: typeof options === 'boolean' ? options : !!(options && options.capture)
      });
    } catch (e) { /* ignore */ }
    return origAdd.apply(this, arguments);
  };

  function getInlineHandlers(el) {
    const res = [];
    if (!el) return res;
    const props = Object.getOwnPropertyNames(Object.getPrototypeOf(el)).concat(Object.keys(el));
    for (const k of props) {
      if (k && /^on[a-z]+$/.test(k)) {
        try {
          const v = el[k];
          if (typeof v === 'function') {
            res.push({ type: k.slice(2), listenerName: v.name || 'inline' });
          }
        } catch (e) {}
      }
    }
    return res;
  }

  window.addEventListener('message', (ev) => {
    const data = ev.data;
    if (!data || data.source !== 'inspecto-content') return;

    if (data.type === 'getListeners') {
      const id = data.id;
      const el = document.querySelector(`[data-inspecto-id="${CSS.escape(id)}"]`);
      const collected = [];
      if (el) {
        const tracked = registry.get(el) || [];
        collected.push(...tracked);
        collected.push(...getInlineHandlers(el));
      }
      window.postMessage({ source: 'inspecto-injected', type: 'listeners', id, listeners: collected }, '*');
    }
  }, false);
})();
