//
// ⚡ SUPABASE KEYS ⚡
const SUPABASE_URL = "https://zxghniaprzqslgntyget.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inp4Z2huaWFwcnpxc2xnbnR5Z2V0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjY0NjE2MzQsImV4cCI6MjA4MjAzNzYzNH0.g1MkhGJqUKM355WIXfIPqSDLox27auSggFnUPyOJDCk";

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let selectedFiles = [];
let deferredPrompt; 

// Service Worker Registration
if ('serviceWorker' in navigator) {
     navigator.serviceWorker.register('./sw.js')
        .then(reg => {
            console.log('SW Registered');
            reg.onupdatefound = () => {
                const installingWorker = reg.installing;
                installingWorker.onstatechange = () => {
                    if (installingWorker.state === 'installed' && navigator.serviceWorker.controller) {
                        window.location.reload();
                    }
                };
            };
        })
        .catch(err => console.warn('SW Error:', err));
}

// PWA Install Prompt
window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    if (!localStorage.getItem('pwaInstallDismissed')) {
        setTimeout(() => document.getElementById('installModal').classList.remove('hidden'), 3000); 
    }
});

async function installPWA() {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    deferredPrompt = null;
    document.getElementById('installModal').classList.add('hidden');
}

function closeInstall() {
    document.getElementById('installModal').classList.add('hidden');
    localStorage.setItem('pwaInstallDismissed', 'true');
}

// 🟢 ON LOAD
window.addEventListener('DOMContentLoaded', async () => {
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('shared') === 'true' || urlParams.get('share') === 'true') {
        window.history.replaceState({}, document.title, window.location.pathname);
    }
    await checkAndClearIfExpired();
    await retrieveSharedFiles();
});

// 🚨 APP RESUME
document.addEventListener('visibilitychange', async () => {
    if (!document.hidden) {
        await checkAndClearIfExpired();
        await retrieveSharedFiles();
    }
});

// 🛠️ DATABASE HELPER
function openDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('BalajiPrintDB', 2);
        request.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains('sharedFiles')) db.createObjectStore('sharedFiles', { autoIncrement: true });
            if (!db.objectStoreNames.contains('metadata')) db.createObjectStore('metadata');
        };
        request.onsuccess = (e) => resolve(e.target.result);
        request.onerror = (e) => reject(e);
    });
}

// ⏳ EXPIRY CHECKER
async function checkAndClearIfExpired() {
    try {
        const db = await openDB();
        const tx = db.transaction(['metadata', 'sharedFiles'], 'readwrite');
        const metaStore = tx.objectStore('metadata');
        const filesStore = tx.objectStore('sharedFiles');

        return new Promise((resolve) => {
            const req = metaStore.get('lastFileActivity');
            req.onsuccess = async () => {
                const data = req.result;
                if (data && data.value) {
                    const timeDiff = Date.now() - data.value;
                    const LIMIT = 2 * 60 * 1000; 

                    if (timeDiff > LIMIT) {
                        filesStore.clear();
                        metaStore.delete('lastFileActivity');
                        selectedFiles = []; 
                    }
                }
                resolve();
            };
            req.onerror = () => resolve();
        });
    } catch (err) {
        console.error("Expiry Check Error:", err);
    }
}

// 💾 SAVE TO DB
function saveFileToDB(file) {
    const request = indexedDB.open('BalajiPrintDB', 2);
    request.onsuccess = (e) => {
        const db = e.target.result;
        const tx = db.transaction(['sharedFiles', 'metadata'], 'readwrite');
        const store = tx.objectStore('sharedFiles');
        const addReq = store.add(file);
        
        addReq.onsuccess = (ev) => { file.dbKey = ev.target.result; };
        tx.objectStore('metadata').put({ value: Date.now() }, 'lastFileActivity');
    };
}

function deleteFileFromDB(key) {
    if (!key) return;
    const request = indexedDB.open('BalajiPrintDB', 2);
    request.onsuccess = (e) => {
        const db = e.target.result;
        const tx = db.transaction('sharedFiles', 'readwrite');
        tx.objectStore('sharedFiles').delete(key);
    };
}

// 📂 RETRIEVE FILES
async function retrieveSharedFiles() {
    try {
        const db = await openDB();
        const tx = db.transaction('sharedFiles', 'readonly');
        const store = tx.objectStore('sharedFiles');
        const files = [];

        store.openCursor().onsuccess = (event) => {
            const cursor = event.target.result;
            if (cursor) {
                let f = cursor.value;
                let fileObj = (f instanceof File) ? f : new File([f], "Shared Document", { type: f.type || "application/octet-stream" });
                fileObj.dbKey = cursor.key; 
                files.push(fileObj);
                cursor.continue();
            } else {
                const currentNames = selectedFiles.map(f => `${f.name}-${f.size}`).join(',');
                const newNames = files.map(f => `${f.name}-${f.size}`).join(',');

                if (currentNames !== newNames) {
                    selectedFiles = files;
                    renderFileList();
                    updateUploadBtn();
                }
            }
        };
    } catch (err) { console.error(err); }
}

function clearSharedFilesDB() {
    const request = indexedDB.open('BalajiPrintDB', 2);
    request.onsuccess = (e) => {
        const db = e.target.result;
        const tx = db.transaction(['sharedFiles', 'metadata'], 'readwrite');
        tx.objectStore('sharedFiles').clear();
        tx.objectStore('metadata').delete('lastFileActivity');
    };
}

function handleFileSelect(input) {
    if (input.files.length > 0) {
        addFiles(input.files);
        input.value = ''; 
    }
}

function addFiles(fileList) {
    const incomingFiles = Array.from(fileList);
    const uniqueFiles = [];
    let duplicateCount = 0;
    const existingSignatures = new Set(selectedFiles.map(f => `${f.name}-${f.size}`));

    incomingFiles.forEach(newFile => {
        const fileSignature = `${newFile.name}-${newFile.size}`;
        if (existingSignatures.has(fileSignature)) {
            duplicateCount++;
        } else {
            uniqueFiles.push(newFile);
            existingSignatures.add(fileSignature);
        }
    });

    if (uniqueFiles.length === 0 && duplicateCount > 0) {
        alert("⚠️ File already added! Duplicate file rejected.");
        return;
    }
    if (duplicateCount > 0) {
        alert(`⚠️ ${duplicateCount} duplicate file(s) skipped.`);
    }
    if (uniqueFiles.length > 0) {
        selectedFiles = [...selectedFiles, ...uniqueFiles];
        renderFileList();
        updateUploadBtn();
        uniqueFiles.forEach(file => saveFileToDB(file));
    }
}

function addTextAsFile() {
    const input = document.getElementById('textLinkInput');
    const text = input.value.trim();
    if (!text) return;
    const timestamp = new Date().toISOString().slice(11, 19).replace(/:/g, "-");
    const fileName = `Note_${timestamp}.txt`;
    const file = new File([text], fileName, { type: "text/plain" });
    
    const isDuplicate = selectedFiles.some(f => f.name === fileName && f.size === file.size);
    if(isDuplicate) {
        alert("⚠️ Note already added!");
        return;
    }

    selectedFiles = [...selectedFiles, file];
    renderFileList();
    updateUploadBtn();
    saveFileToDB(file);
    input.value = ""; 
}

function removeFile(index) {
    const fileToRemove = selectedFiles[index];
    if (fileToRemove.dbKey) deleteFileFromDB(fileToRemove.dbKey);
    selectedFiles.splice(index, 1);
    renderFileList();
    updateUploadBtn();
}

function renderFileList() {
    const list = document.getElementById('fileList');
    const dropZone = document.getElementById('dropZone');
    if (selectedFiles.length > 0) {
        list.classList.remove('hidden');
        dropZone.classList.add('border-blue-400', 'bg-blue-50');
        list.innerHTML = selectedFiles.map((file, index) => `
            <div class="flex items-center justify-between bg-white p-3 rounded-lg border border-gray-200 shadow-sm animate-fade-in">
                <div class="flex items-center gap-3 overflow-hidden">
                    <div class="bg-blue-100 p-2 rounded-lg text-blue-600">
                        <i class="ph ${file.type.includes('image') ? 'ph-image' : 'ph-file-text'} text-xl"></i>
                    </div>
                    <div class="flex flex-col min-w-0">
                        <span class="text-sm font-medium truncate text-gray-700">${file.name}</span>
                        <span class="text-xs text-gray-400">${(file.size/1024).toFixed(2)} KB</span>
                    </div>
                </div>
                <button onclick="removeFile(${index})" class="text-red-400 hover:text-red-600 p-2"><i class="ph ph-x"></i></button>
            </div>
        `).join('');
    } else {
        list.classList.add('hidden');
        dropZone.classList.remove('border-blue-400', 'bg-blue-50');
    }
}

function updateUploadBtn() {
    const btn = document.getElementById('uploadBtn');
    const textInput = document.getElementById('textLinkInput');
    const hasText = textInput && textInput.value.trim().length > 0;
    const hasFiles = selectedFiles.length > 0;
    
    const disabledClasses = "w-full bg-gray-100 text-gray-400 font-bold py-4 rounded-xl flex items-center justify-center gap-2 cursor-not-allowed transition-all mt-4";
    const activeClasses = "w-full bg-gradient-to-r from-blue-600 to-blue-700 text-white font-bold py-4 rounded-xl flex items-center justify-center gap-2 shadow-xl shadow-blue-500/30 hover:shadow-blue-500/50 hover:scale-[1.02] active:scale-[0.98] transition-all duration-300 cursor-pointer mt-4";

    if (hasFiles || hasText) {
        btn.disabled = false;
        btn.className = activeClasses;
        const totalCount = selectedFiles.length + (hasText ? 1 : 0);
        const label = totalCount > 1 ? 'Items' : (hasText && !hasFiles ? 'Note' : 'File');
        btn.innerHTML = `<span>Send ${totalCount} ${label}</span> <i class="ph ph-paper-plane-right text-xl"></i>`;
    } else {
        btn.disabled = true;
        btn.className = disabledClasses;
        btn.innerHTML = `<span>Send All Files</span> <i class="ph ph-paper-plane-right text-lg"></i>`;
    }
}

window.addEventListener('DOMContentLoaded', () => {
    const dropZone = document.getElementById('dropZone');
    if(!dropZone) return;
    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
        dropZone.addEventListener(eventName, (e) => { e.preventDefault(); e.stopPropagation(); }, false);
        document.body.addEventListener(eventName, (e) => { e.preventDefault(); e.stopPropagation(); }, false);
    });
    ['dragenter', 'dragover'].forEach(eventName => {
        dropZone.addEventListener(eventName, () => dropZone.classList.add('border-blue-500', 'bg-blue-100', 'scale-[1.02]'), false);
    });
    ['dragleave', 'drop'].forEach(eventName => {
        dropZone.addEventListener(eventName, () => {
            dropZone.classList.remove('border-blue-500', 'bg-blue-100', 'scale-[1.02]');
            if(selectedFiles.length > 0) dropZone.classList.add('border-blue-400', 'bg-blue-50');
        }, false);
    });
    dropZone.addEventListener('drop', (e) => {
        const dt = e.dataTransfer;
        if (dt.files.length > 0) addFiles(dt.files);
    }, false);
});

function generateSecureId() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
        var r = Math.random() * 16 | 0, v = c == 'x' ? r : (r & 0x3 | 0x8);
        return v.toString(16);
    });
}

// 🚀 UPDATED UPLOAD FUNCTION WITH DOORBELL LOGIC
async function uploadFiles() {
    if (!navigator.onLine) return alert("You are offline.");
    const nameInput = document.getElementById('customerName');
    const textInput = document.getElementById('textLinkInput');
    const name = nameInput.value.trim() || "Customer";
    const textContent = textInput.value.trim();

    const fileCount = selectedFiles.length;
    const hasText = textContent.length > 0;
    
    if (fileCount === 0 && !hasText) return alert("Please select a file or enter text to send.");

    const totalCount = fileCount + (hasText ? 1 : 0);
    if (totalCount > 8) {
        alert(`⚠️ Limit Error: You selected ${totalCount} items.\nMaximum allowed is 8 items per job.`);
        return; 
    }

    const MAX_TOTAL_SIZE = 50 * 1024 * 1024; 
    const totalSize = selectedFiles.reduce((sum, file) => sum + file.size, 0);
    if (totalSize > MAX_TOTAL_SIZE) return alert(`Total size too large (Max 50MB).`);

    const overlay = document.getElementById('loadingOverlay');
    overlay.classList.remove('hidden');
    
    try {
        const secureId = generateSecureId();
        const jobFolder = `${Date.now()}_${secureId}`;
        const uploadedLinks = [];

        const uploadWithRetry = async (path, fileBody, retries = 3) => {
            for (let i = 0; i < retries; i++) {
                try {
                    const { error } = await supabaseClient.storage.from('uploads').upload(path, fileBody, { cacheControl: '3600', upsert: false });
                    if (error) throw error;
                    return; 
                } catch (err) {
                    if (i === retries - 1) throw err;
                    await new Promise(res => setTimeout(res, 1000 * Math.pow(2, i))); 
                }
            }
        };

        for (const file of selectedFiles) {
            const safeName = file.name.replace(/[^a-zA-Z0-9.-]/g, '_');
            const filePath = `${jobFolder}/${safeName}`;
            await uploadWithRetry(filePath, file);
            const { data: { publicUrl } } = supabaseClient.storage.from('uploads').getPublicUrl(filePath);
            uploadedLinks.push({ name: file.name, url: publicUrl, path: filePath, size: file.size, type: file.type });
        }

        if (textContent) {
            const timestamp = new Date().toISOString().slice(11, 19).replace(/:/g, "-");
            const fileName = `Note_${timestamp}.txt`;
            const filePath = `${jobFolder}/${fileName}`;
            const fileBody = new Blob([textContent], { type: 'text/plain' });
            await uploadWithRetry(filePath, fileBody); 
            const { data: { publicUrl } } = supabaseClient.storage.from('uploads').getPublicUrl(filePath);
            uploadedLinks.push({ name: fileName, url: publicUrl, path: filePath, size: fileBody.size, type: "text/plain" });
        }

        // 1. Insert Data (Secured)
        const { error: dbError } = await supabaseClient.from('print_jobs').insert([{ 
            customer_name: name, file_data: uploadedLinks, status: 'pending' 
        }]);
        if (dbError) throw dbError;

        // 🔔 2. RING THE DOORBELL (Signal)
        // यह खाली टेबल है जो एडमिन को बताएगी कि "फाइल आ गई"
        try {
            await supabaseClient.from('signals').insert({});
            console.log("🔔 Doorbell rung!");
        } catch (sigErr) {
            console.warn("Signal failed, but upload succeeded", sigErr);
        }

        overlay.classList.add('hidden');
        document.getElementById('successOverlay').classList.remove('hidden');
        
        clearSharedFilesDB();
        
        selectedFiles = [];
        textInput.value = "";
        renderFileList();
        updateUploadBtn();
        nameInput.value = "";

    } catch (error) {
        console.error(error);
        overlay.classList.add('hidden');
        alert("Upload Failed: " + (error.message || "Unknown Error"));
    }
}