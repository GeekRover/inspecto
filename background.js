chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.set({ inspectoEnabled: false });
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command === "toggle-inspecto") {
    const { inspectoEnabled = false } = await chrome.storage.local.get("inspectoEnabled");
    const next = !inspectoEnabled;
    await chrome.storage.local.set({ inspectoEnabled: next });
    // inform all tabs
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (tab.id) chrome.tabs.sendMessage(tab.id, { type: "INSPECTO_TOGGLE", enabled: next });
    }
  }
});
