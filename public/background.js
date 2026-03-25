chrome.sidePanel.setPanelBehavior({ openPanelOnActionIconClick: true }).catch((error) => console.error(error));

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (tab.url && tab.url.includes('youtube.com/watch') && tab.url.includes('list=')) {
    chrome.sidePanel.setOptions({
      tabId,
      path: 'index.html',
      enabled: true
    });
  }
});
