const toggleEl = document.getElementById('toggle');

(async function init() {
  const { inspectoEnabled = false } = await chrome.storage.local.get('inspectoEnabled');
  toggleEl.checked = inspectoEnabled;
})();

toggleEl.addEventListener('change', async (e) => {
  const enabled = !!e.target.checked;
  await chrome.storage.local.set({ inspectoEnabled: enabled });
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) chrome.tabs.sendMessage(tab.id, { type: "INSPECTO_TOGGLE", enabled });
});
