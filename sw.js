const CACHE_NAME = 'balaji-print-v33'; // Version update
const ASSETS = [
  './',
  './index.html',
  './admin.html',
  './script.js',      
  './admin.js',       
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(clients.claim());
});

// 🛠️ DATABASE HELPER
function openDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('BalajiPrintDB', 2); // Version 2
        request.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains('sharedFiles')) {
                db.createObjectStore('sharedFiles', { autoIncrement: true });
            }
            if (!db.objectStoreNames.contains('metadata')) {
                db.createObjectStore('metadata');
            }
        };
        request.onsuccess = (e) => resolve(e.target.result);
        request.onerror = (e) => reject(e);
    });
}

// 🕐 CHECK AND CLEAR OLD FILES
async function checkAndClearOldFiles(db) {
    try {
        const tx = db.transaction(['metadata', 'sharedFiles'], 'readwrite');
        const metaStore = tx.objectStore('metadata');
        const filesStore = tx.objectStore('sharedFiles');
        
        const timestampReq = metaStore.get('lastFileActivity');
        
        return new Promise((resolve) => {
            timestampReq.onsuccess = async () => {
                const lastActivity = timestampReq.result;
                
                if (lastActivity && lastActivity.value) {
                    const timeDiff = Date.now() - lastActivity.value;
                    const twoMinutes = 2 * 60 * 1000; // 2 minutes
                    
                    if (timeDiff > twoMinutes) {
                        // Purani files clear karo
                        console.log('SW: Clearing old files (2+ min)');
                        await filesStore.clear();
                        await metaStore.delete('lastFileActivity');
                    }
                }
                resolve();
            };
            
            timestampReq.onerror = () => resolve();
        });
    } catch (err) {
        console.error('Timestamp check error:', err);
    }
}

// 🌐 FETCH & SHARE TARGET HANDLER
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // 1️⃣ HANDLE SHARE TARGET (WhatsApp se aayi files)
  if (event.request.method === 'POST' && (url.searchParams.has('shared') || url.searchParams.has('share-target'))) {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const files = formData.getAll('media').length > 0 ? formData.getAll('media') : formData.getAll('file');

          if (files.length > 0) {
              const db = await openDB();
              
              // 🕐 PEHLE purani files check aur clear karo
              await checkAndClearOldFiles(db);
              
              // Ab nayi files save karo
              const tx = db.transaction(['sharedFiles', 'metadata'], 'readwrite');
              const filesStore = tx.objectStore('sharedFiles');
              const metaStore = tx.objectStore('metadata');

              for (const file of files) {
                  filesStore.put(file);
              }
              
              // Naya timestamp save karo
              metaStore.put({ value: Date.now() }, 'lastFileActivity');

              await new Promise((resolve, reject) => {
                  tx.oncomplete = resolve;
                  tx.onerror = reject;
              });
          }

          return Response.redirect('./?shared=true', 303);
        } catch (e) {
          console.error("Share Target Error:", e);
          return Response.redirect('./?error=share_failed', 303);
        }
      })()
    );
    return;
  }

  // 2️⃣ NETWORK FIRST STRATEGY (Supabase & APIs ke liye)
  if (url.origin.includes('supabase.co') || event.request.method !== 'GET') {
    return;
  }

  // 3️⃣ CACHE FALLBACK (Offline Support)
  event.respondWith(
    caches.match(event.request).then((response) => {
      return response || fetch(event.request);
    })
  );
});