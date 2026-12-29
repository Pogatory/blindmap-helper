import { STORAGE_KEYS } from './constants.js';

const hasChromeStorage = () => typeof chrome !== 'undefined' && Boolean(chrome.storage?.local);

export async function loadValue(key, fallback = null) {
  try {
    if (hasChromeStorage()) {
      const result = await chrome.storage.local.get(key);
      return result && Object.prototype.hasOwnProperty.call(result, key) ? result[key] : fallback;
    }
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    }
  } catch (error) {
    console.warn(`Blindmap Helper: could not read ${key}.`, error);
  }
  return fallback;
}

export async function saveValue(key, value) {
  try {
    if (hasChromeStorage()) {
      await chrome.storage.local.set({ [key]: value });
      return true;
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    }
  } catch (error) {
    console.warn(`Blindmap Helper: could not save ${key}.`, error);
  }
  return false;
}

export async function removeValue(key) {
  try {
    if (hasChromeStorage()) {
      await chrome.storage.local.remove(key);
      return true;
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
      return true;
    }
  } catch (error) {
    console.warn(`Blindmap Helper: could not remove ${key}.`, error);
  }
  return false;
}

export async function clearAllAppData() {
  await Promise.all([removeValue(STORAGE_KEYS.session), removeValue(STORAGE_KEYS.draftSubject)]);
}
