const CACHE_NAME = 'studyhub-v2';
const urlsToCache = [
  '/',
  '/index.html',
  '/manifest.json',
  '/config.js',
  '/css/styles.css',
  '/js/supabase-client.js',
  '/js/alpha.js',
  '/js/auth.js',
  '/js/onboarding.js',
  '/js/ui.js',
  '/js/offline.js',
  '/js/study.js',
  '/js/flashcards.js',
  '/js/skill-tree.js',
  '/js/gamification.js',
  '/js/social.js',
  '/js/friends.js',
  '/js/forums.js',
  '/js/messages.js',
  '/js/chapters.js',
  '/js/activity-feed.js',
  '/js/timetable.js',
  '/js/goals.js',
  '/js/learning-intel.js',
  '/js/dashboard.js',
  '/js/app.js'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(urlsToCache))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('fetch', event => {
  event.respondWith(
    caches.match(event.request)
      .then(response => response || fetch(event.request))
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))
    )).then(() => self.clients.claim())
  );
});

// Priority 10: background sync trigger
self.addEventListener('sync', (event) => {
  if (event.tag === 'studyhub-sync') {
    event.waitUntil(
      self.clients.matchAll({ includeUncontrolled: true }).then((clients) => {
        clients.forEach((client) => client.postMessage({ type: 'processSyncQueue' }));
      })
    );
  }
});