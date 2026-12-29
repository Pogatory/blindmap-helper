const APP_PAGE = 'app.html';
const STUDY_ALARM = 'blindmap-study-timer';
const TEST_ALARM = 'blindmap-test-timer';

async function openApp() {
  const url = chrome.runtime.getURL(APP_PAGE);
  try {
    if (chrome.runtime.getContexts) {
      const contexts = await chrome.runtime.getContexts({
        contextTypes: ['TAB'],
        documentUrls: [url],
      });
      const existing = contexts.find((context) => typeof context.tabId === 'number' && context.tabId >= 0);
      if (existing) {
        await chrome.tabs.update(existing.tabId, { active: true });
        if (typeof existing.windowId === 'number' && existing.windowId >= 0) {
          await chrome.windows.update(existing.windowId, { focused: true });
        }
        return;
      }
    }
  } catch (error) {
    console.warn('Blindmap Helper: could not focus an existing tab.', error);
  }
  await chrome.tabs.create({ url });
}

function showNotification(id, title, message) {
  try {
    const result = chrome.notifications.create(id, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title,
      message,
      priority: 2,
    });
    if (result && typeof result.catch === 'function') result.catch(() => {});
  } catch (error) {
    console.warn('Blindmap Helper: could not show notification.', error);
  }
}

chrome.action.onClicked.addListener(() => {
  openApp().catch((error) => console.warn('Blindmap Helper: could not open the app.', error));
});

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    openApp().catch(() => {});
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === STUDY_ALARM) {
    showNotification(
      'blindmap-study-complete',
      'Study sprint complete',
      'Time is up. Open Blindmap Helper to build your retrieval test.',
    );
  }
  if (alarm.name === TEST_ALARM) {
    showNotification(
      'blindmap-test-complete',
      'Retrieval test time is up',
      'Open Blindmap Helper to finish and grade your test.',
    );
  }
});

chrome.notifications.onClicked.addListener((notificationId) => {
  if (notificationId === 'blindmap-study-complete' || notificationId === 'blindmap-test-complete') {
    chrome.notifications.clear(notificationId);
    openApp().catch(() => {});
  }
});
