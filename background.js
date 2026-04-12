const TIMEOUT_MINUTES = 4;
const targetDomains = [
  'x.com',
  'twitter.com',
  'instagram.com',
  'linkedin.com',
  'facebook.com',
  'www.facebook.com',
  'tiktok.com',
];

const STORAGE_KEY = 'timeTracking';

// Track active tab for time recording (all sites)
let activeTabId = null;
let activeTabUrl = null;
let activeTabStartTime = null;

// Track social media tabs for auto-close using cumulative time
// tabTimers[tabId] = { startTime, accumulated, url }
// startTime: when the current active session began (null if tab is not active)
// accumulated: total ms already spent on this tab
let tabTimers = {};

function getDomain(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

function getDateKey(date = new Date()) {
  return date.toISOString().slice(0, 10); // "YYYY-MM-DD"
}

function isValidUrl(url) {
  if (!url || typeof url !== 'string') return false;
  return url.startsWith('http://') || url.startsWith('https://');
}

async function addTimeToStorage(domain, seconds) {
  if (!domain || seconds <= 0) return;
  const dateKey = getDateKey();
  const data = await chrome.storage.local.get(STORAGE_KEY);
  const tracking = data[STORAGE_KEY] || {};
  const day = tracking[dateKey] || {};
  day[domain] = (day[domain] || 0) + Math.round(seconds);
  tracking[dateKey] = day;
  await chrome.storage.local.set({ [STORAGE_KEY]: tracking });
}

function recordActiveTabTime() {
  if (activeTabId === null || !activeTabUrl || !activeTabStartTime) return;
  const domain = getDomain(activeTabUrl);
  if (!domain || !isValidUrl(activeTabUrl)) return;
  const seconds = (Date.now() - activeTabStartTime) / 1000;
  addTimeToStorage(domain, seconds);
  activeTabId = null;
  activeTabUrl = null;
  activeTabStartTime = null;
}

function startTrackingTab(tabId, url) {
  recordActiveTabTime();
  if (!url || !isValidUrl(url)) return;
  activeTabId = tabId;
  activeTabUrl = url;
  activeTabStartTime = Date.now();
}

// Cooling period: after a site is auto-closed, block it for this duration
const COOLDOWN_MINUTES = 120;
const COOLDOWN_MS = COOLDOWN_MINUTES * 60 * 1000;
// cooldowns[domain] = timestamp when cooldown expires
let cooldowns = {};

function isInCooldown(domain) {
  if (!domain) return false;
  // Check if any cooldown domain matches
  for (const [cooledDomain, expiresAt] of Object.entries(cooldowns)) {
    if (domain.includes(cooledDomain) || cooledDomain.includes(domain)) {
      if (Date.now() < expiresAt) return true;
      delete cooldowns[cooledDomain];
    }
  }
  return false;
}

function addCooldown(domain) {
  if (!domain) return;
  cooldowns[domain] = Date.now() + COOLDOWN_MS;
}

// Social media: track cumulative time and close when limit is reached
const TIMEOUT_MS = TIMEOUT_MINUTES * 60 * 1000;
const CHECK_INTERVAL_NAME = 'social-media-check';

// Start the alarm-based checker (survives service worker restarts)
chrome.alarms.create(CHECK_INTERVAL_NAME, { periodInMinutes: 0.25 }); // check every 15s

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== CHECK_INTERVAL_NAME) return;
  const now = Date.now();
  for (const [tabIdStr, info] of Object.entries(tabTimers)) {
    const tabId = Number(tabIdStr);
    let total = info.accumulated;
    if (info.startTime) {
      total += now - info.startTime;
    }
    if (total >= TIMEOUT_MS) {
      const domain = getDomain(info.url);
      addCooldown(domain);
      chrome.tabs.remove(tabId).catch(() => {});
      delete tabTimers[tabId];
    }
  }
});

function startTimer(tabId, url) {
  if (!tabTimers[tabId]) {
    // First time seeing this tab on a social media domain
    tabTimers[tabId] = { startTime: Date.now(), accumulated: 0, url };
  } else {
    // Tab already tracked — just mark it as active again
    if (!tabTimers[tabId].startTime) {
      tabTimers[tabId].startTime = Date.now();
    }
    tabTimers[tabId].url = url;
  }
}

function pauseTimer(tabId) {
  const info = tabTimers[tabId];
  if (info && info.startTime) {
    info.accumulated += Date.now() - info.startTime;
    info.startTime = null;
  }
}

// Tab activated: record previous, start tracking new
chrome.tabs.onActivated.addListener(async (activeInfo) => {
  // Pause social timer on the tab we're leaving
  if (activeTabId !== null && tabTimers[activeTabId]) {
    pauseTimer(activeTabId);
  }
  recordActiveTabTime();
  try {
    const tab = await chrome.tabs.get(activeInfo.tabId);
    if (tab.url) startTrackingTab(activeInfo.tabId, tab.url);
    const domain = tab.url ? getDomain(tab.url) : null;
    if (domain && targetDomains.some((t) => domain.includes(t))) {
      startTimer(activeInfo.tabId, tab.url);
    }
  } catch (_) {}
});

// Tab updated (e.g. navigation): record old URL time, track new URL
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.url) {
    const domain = getDomain(tab.url);
    // Enforce cooldown: close immediately if domain is in cooling period
    if (domain && isInCooldown(domain)) {
      chrome.tabs.remove(tabId).catch(() => {});
      delete tabTimers[tabId];
      if (tabId === activeTabId) {
        activeTabId = null;
        activeTabUrl = null;
        activeTabStartTime = null;
      }
      return;
    }
    if (tabId === activeTabId) {
      if (activeTabUrl !== tab.url) {
        recordActiveTabTime();
        startTrackingTab(tabId, tab.url);
      }
    } else {
      // Might be the first tab or we missed activation
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0]?.id === tabId) startTrackingTab(tabId, tab.url);
      });
    }
    if (domain && targetDomains.some((t) => domain.includes(t))) {
      startTimer(tabId, tab.url);
    }
  }
});

// Tab removed: record its time and clear social timer
chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === activeTabId) recordActiveTabTime();
  delete tabTimers[tabId];
});

// On startup, start tracking the active tab if any
chrome.runtime.onStartup.addListener(() => {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0]?.url) startTrackingTab(tabs[0].id, tabs[0].url);
  });
});

// When extension loads, same
chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  if (tabs[0]?.url) startTrackingTab(tabs[0].id, tabs[0].url);
});
