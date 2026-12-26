/* ============================================================================
   Cadence Local Persistence — IndexedDB
   Stores settings, session reports, error patterns, vocab bank, quiz logs,
   and binary voice sample blobs locally on the device (private & instant).
   ============================================================================ */

const DB_NAME = 'cadence_c1_db';
const DB_VERSION = 1;

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('sessions')) {
        const s = db.createObjectStore('sessions', { keyPath: 'id' });
        s.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('patterns')) {
        db.createObjectStore('patterns', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('vocab')) {
        db.createObjectStore('vocab', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('samples')) {
        const a = db.createObjectStore('samples', { keyPath: 'id' });
        a.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('quizLogs')) {
        db.createObjectStore('quizLogs', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function txGet(store, key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readonly').objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function txGetAll(store) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readonly').objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function txPut(store, value) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readwrite').objectStore(store).put(value);
    req.onsuccess = () => resolve(value);
    req.onerror = () => reject(req.error);
  });
}

async function txDelete(store, key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readwrite').objectStore(store).delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function txClear(store) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readwrite').objectStore(store).clear();
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export const db = {
  async getSettings(defaults) {
    const row = await txGet('settings', 'app_settings');
    return { ...defaults, ...(row?.value || {}) };
  },
  async saveSettings(settings) {
    await txPut('settings', { key: 'app_settings', value: settings });
    return settings;
  },

  async getSessions() {
    const list = await txGetAll('sessions');
    return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  },
  async saveSession(session) {
    return txPut('sessions', session);
  },
  async deleteSession(id) {
    return txDelete('sessions', id);
  },

  async getPatterns() {
    const list = await txGetAll('patterns');
    return list.sort((a, b) => (b.count || 0) - (a.count || 0));
  },
  async savePattern(pattern) {
    return txPut('patterns', pattern);
  },

  async getVocab() {
    const list = await txGetAll('vocab');
    return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  },
  async saveVocab(item) {
    return txPut('vocab', item);
  },

  async getSamples() {
    const list = await txGetAll('samples');
    return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  },
  async saveSample(sample) {
    return txPut('samples', sample);
  },
  async deleteSample(id) {
    return txDelete('samples', id);
  },

  async getQuizLogs() {
    const list = await txGetAll('quizLogs');
    return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  },
  async saveQuizLog(log) {
    return txPut('quizLogs', log);
  },

  async exportAllJSON() {
    const [settingsRow, sessions, patterns, vocab, quizLogs] = await Promise.all([
      txGet('settings', 'app_settings'),
      txGetAll('sessions'),
      txGetAll('patterns'),
      txGetAll('vocab'),
      txGetAll('quizLogs')
    ]);
    // Audio blobs stay on device to keep JSON backups light & portable
    const safeSettings = { ...(settingsRow?.value || {}) };
    delete safeSettings.apiKey; // never export raw API key accidentally
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: safeSettings,
      sessions,
      patterns,
      vocab,
      quizLogs
    };
  },

  async importAllJSON(data, currentSettings) {
    if (!data || typeof data !== 'object') throw new Error('Invalid backup file.');
    if (Array.isArray(data.sessions)) {
      for (const s of data.sessions) await txPut('sessions', s);
    }
    if (Array.isArray(data.patterns)) {
      for (const p of data.patterns) await txPut('patterns', p);
    }
    if (Array.isArray(data.vocab)) {
      for (const v of data.vocab) await txPut('vocab', v);
    }
    if (Array.isArray(data.quizLogs)) {
      for (const q of data.quizLogs) await txPut('quizLogs', q);
    }
    if (data.settings && currentSettings) {
      await txPut('settings', {
        key: 'app_settings',
        value: { ...currentSettings, ...data.settings, apiKey: currentSettings.apiKey }
      });
    }
  },

  async clearAllData() {
    await Promise.all([
      txClear('sessions'),
      txClear('patterns'),
      txClear('vocab'),
      txClear('samples'),
      txClear('quizLogs')
    ]);
  }
};
