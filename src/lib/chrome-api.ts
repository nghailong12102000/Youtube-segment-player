export const isExtension = typeof chrome !== 'undefined' && !!chrome.storage;

export const storage = {
  get: async (keys: string | string[]) => {
    if (isExtension) {
      return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
    }
    // Mock for web preview
    const result: any = {};
    const keyArray = Array.isArray(keys) ? keys : [keys];
    keyArray.forEach(k => {
      const val = localStorage.getItem(k);
      if (val) result[k] = JSON.parse(val);
    });
    return result;
  },
  set: async (items: Record<string, any>) => {
    if (isExtension) {
      return new Promise((resolve) => chrome.storage.local.set(items, () => resolve(undefined)));
    }
    // Mock for web preview
    Object.entries(items).forEach(([k, v]) => {
      localStorage.setItem(k, JSON.stringify(v));
    });
  }
};

export const sendMessage = async (message: any) => {
  if (isExtension) {
    try {
      const tabs = await new Promise<any[]>((resolve) => chrome.tabs.query({ active: true, currentWindow: true }, resolve));
      if (tabs[0]?.id) {
        chrome.tabs.sendMessage(tabs[0].id, message).catch(() => {});
      }
    } catch (e) {
      console.error("Error sending message", e);
    }
  } else {
    console.log('Mock sendMessage:', message);
  }
};

export const onMessage = {
  addListener: (callback: (message: any) => void) => {
    if (isExtension) {
      chrome.runtime.onMessage.addListener(callback);
    } else {
      // Mock listener
      (window as any).mockChromeMessage = callback;
    }
  },
  removeListener: (callback: (message: any) => void) => {
    if (isExtension) {
      chrome.runtime.onMessage.removeListener(callback);
    } else {
      (window as any).mockChromeMessage = null;
    }
  }
};
