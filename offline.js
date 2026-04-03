// IndexedDB wrapper for offline storage
const OfflineDB = (() => {
  let db;
  const DB_NAME = 'StudyHubDB';
  const DB_VERSION = 2;

  function waitForTxComplete(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction error'));
      tx.onabort = () =>
        reject(tx.error || new Error('IndexedDB transaction aborted'));
    });
  }

  function openDB() {
      return new Promise((resolve, reject) => {
          const request = indexedDB.open(DB_NAME, DB_VERSION);
          request.onerror = () => reject(request.error);
          request.onsuccess = () => {
              db = request.result;
              resolve(db);
          };
          request.onupgradeneeded = (event) => {
              const db = event.target.result;
              if (!db.objectStoreNames.contains('papers')) db.createObjectStore('papers', { keyPath: 'id' });
              if (!db.objectStoreNames.contains('flashcards')) db.createObjectStore('flashcards', { keyPath: 'id' });
              if (!db.objectStoreNames.contains('syncQueue')) db.createObjectStore('syncQueue', { keyPath: 'id', autoIncrement: true });
              if (!db.objectStoreNames.contains('offlineActivity')) db.createObjectStore('offlineActivity', { keyPath: 'id', autoIncrement: true });
          };
      });
  }

  async function savePaper(paper) {
      await openDB();
      const tx = db.transaction(['papers'], 'readwrite');
      tx.objectStore('papers').put(paper);
      await waitForTxComplete(tx);
  }

  async function getPaper(id) {
      await openDB();
      return new Promise((resolve, reject) => {
          const tx = db.transaction(['papers'], 'readonly');
          const req = tx.objectStore('papers').get(id);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
      });
  }

  async function getAllPapers() {
      await openDB();
      return new Promise((resolve, reject) => {
          const tx = db.transaction(['papers'], 'readonly');
          const req = tx.objectStore('papers').getAll();
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
      });
  }

  async function addToSyncQueue(action) {
      await openDB();
      const tx = db.transaction(['syncQueue'], 'readwrite');
      tx.objectStore('syncQueue').add({
        ...action,
        attempts: action?.attempts || 0,
        createdAt: action?.createdAt || Date.now(),
        nextRetryAt: action?.nextRetryAt || 0,
      });
      await waitForTxComplete(tx);
  }

  async function processSyncQueue() {
      // #region agent log
      fetch('http://127.0.0.1:7884/ingest/aab067f7-8f83-4554-b3f5-3e9df2085127', {
          method: 'POST',
          headers: {
              'Content-Type': 'application/json',
              'X-Debug-Session-Id': 'f6a665',
          },
          body: JSON.stringify({
              sessionId: 'f6a665',
              runId: 'pre-fix',
              hypothesisId: 'H3',
              location: 'offline.js:processSyncQueue',
              message: 'processSyncQueue_invoked',
              data: {},
              timestamp: Date.now(),
          }),
      }).catch(() => {});
      // #endregion

      await openDB();
      if (!navigator.onLine) return;

      const tx = db.transaction(['syncQueue'], 'readwrite');
      const store = tx.objectStore('syncQueue');

      const all = await new Promise((resolve, reject) => {
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });

      const now = Date.now();
      for (const item of all) {
        if (!item) continue;
        if (item.nextRetryAt && item.nextRetryAt > now) continue;

        try {
          // Supported action shapes:
          // { op: 'upsert', table: '...', payload: {...} }
          // { op: 'insert', table: '...', payload: {...} }
          // { op: 'update', table: '...', match: { col, val }, payload: {...} }
          // { op: 'delete', table: '...', match: { col, val } }
          const op = item.op;
          const table = item.table;
          if (!op || !table) throw new Error('Invalid queued action');

          if (op === 'upsert') {
            const { error } = await supabase.from(table).upsert(item.payload);
            if (error) throw error;
          } else if (op === 'insert') {
            const { error } = await supabase.from(table).insert(item.payload);
            if (error) throw error;
          } else if (op === 'update') {
            const q = supabase.from(table).update(item.payload);
            const col = item.match?.col;
            const val = item.match?.val;
            if (col != null) q.eq(col, val);
            const { error } = await q;
            if (error) throw error;
          } else if (op === 'delete') {
            const q = supabase.from(table).delete();
            const col = item.match?.col;
            const val = item.match?.val;
            if (col != null) q.eq(col, val);
            const { error } = await q;
            if (error) throw error;
          }

          // success: remove
          store.delete(item.id);
        } catch (e) {
          // exponential backoff up to 60s
          const attempts = (item.attempts || 0) + 1;
          const delay = Math.min(60000, 1000 * Math.pow(2, Math.min(6, attempts - 1)));
          store.put({ ...item, attempts, nextRetryAt: Date.now() + delay, lastError: String(e?.message || e) });
        }
      }

      await waitForTxComplete(tx);
  }

  async function recordOfflineActivity({ type = 'study', minutes = 15, at = Date.now() } = {}) {
    await openDB();
    const tx = db.transaction(['offlineActivity'], 'readwrite');
    tx.objectStore('offlineActivity').add({ type, minutes, at });
    await waitForTxComplete(tx);
  }

  async function drainOfflineActivity() {
    await openDB();
    const tx = db.transaction(['offlineActivity'], 'readwrite');
    const store = tx.objectStore('offlineActivity');
    const rows = await new Promise((resolve, reject) => {
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    // clear all
    await new Promise((resolve, reject) => {
      const req = store.clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
    await waitForTxComplete(tx);
    return rows || [];
  }

  async function applyOfflineCatchupBonus() {
    if (!APP_CONFIG?.features?.offlineEnhancements) return;
    const user = Auth.currentUser();
    if (!user) return;
    if (!navigator.onLine) return;

    const rows = await drainOfflineActivity();
    if (!rows.length) return;

    // Award catch-up bonus
    try {
      const bonusXp = Math.min(50, rows.length * 5);
      const bonusCoins = Math.min(10, rows.length);
      if (window.Gamification?.awardXP) await window.Gamification.awardXP(user.id, bonusXp, 'offline_catchup');
      if (window.Gamification?.awardStudyCoins) await window.Gamification.awardStudyCoins(user.id, bonusCoins, 'offline_catchup');
      UI.showNotification(`Offline catch-up: +${bonusXp} XP, +${bonusCoins} coins`, 'success');
    } catch {
      // ignore
    }
  }
  async function saveFlashcard(flashcard) {
    await openDB();
    const tx = db.transaction(['flashcards'], 'readwrite');
    tx.objectStore('flashcards').put(flashcard);
    await waitForTxComplete(tx);
  }

  return {
    savePaper,
    getPaper,
    getAllPapers,
    addToSyncQueue,
    processSyncQueue,
    saveFlashcard,
    recordOfflineActivity,
    applyOfflineCatchupBonus,
  };
})();