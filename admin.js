// 🔴 SUPABASE KEYS 🔴
const SUPABASE_URL = "https://zxghniaprzqslgntyget.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inp4Z2huaWFwcnpxc2xnbnR5Z2V0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjY0NjE2MzQsImV4cCI6MjA4MjAzNzYzNH0.g1MkhGJqUKM355WIXfIPqSDLox27auSggFnUPyOJDCk";

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// --- GLOBAL STATE ---
let currentJobs = [];
let realtimeSubscription = null;
let ADMIN_PIN = sessionStorage.getItem('adminPin') || "";
let isLoggingIn = false; 

// --- AUTH & INIT ---
window.onload = function() {
    if (ADMIN_PIN) {
        fetchJobs();
        showDashboard();
    } else {
        showLogin();
    }
};

function showLogin() {
    document.getElementById('loginOverlay').classList.remove('hidden');
    document.getElementById('adminView').classList.add('hidden');
}

function showDashboard() {
    document.getElementById('loginOverlay').classList.add('hidden');
    document.getElementById('adminView').classList.remove('hidden');
    startAdminListener();
}

// --- EMERGENCY UNLOCK LOGIC ---
window.emergencyUnlockPopup = function() {
    document.getElementById('emergencyUnlockModal').classList.remove('hidden');
    document.getElementById('emergencyPukInput').focus();
}

window.submitEmergencyUnlock = async function() {
    const pukInput = document.getElementById('emergencyPukInput');
    const puk = pukInput.value.trim();
    const btn = document.getElementById('emergencyUnlockBtn');
    
    if (!puk) return; 

    btn.disabled = true;
    btn.innerHTML = '<i class="ph ph-spinner animate-spin"></i> Unlocking...';

    try {
        const { data, error } = await supabaseClient.rpc('emergency_unlock', { puk_code: puk });
        
        if (error) {
            if (error.message.includes("BLOCKED")) throw new Error(error.message); 
            else if (error.message.includes("Incorrect Key")) throw new Error("Incorrect Master Key!");
            else throw error;
        }

        if (data === true) {
            alert("✅ System Unlocked! Attempts reset.");
            document.getElementById('emergencyUnlockModal').classList.add('hidden');
            pukInput.value = "";
            document.getElementById('lockedMessage').classList.add('hidden');
            document.getElementById('loginError').classList.add('hidden');
            document.getElementById('adminPinInput').classList.remove('hidden');
            document.getElementById('adminAuthBtn').classList.remove('hidden');
            document.getElementById('adminPinInput').value = "";
            document.getElementById('adminPinInput').focus();
        } else {
            alert("❌ Wrong Master Key!");
        }
    } catch (err) {
        console.error(err);
        alert("Unlock Failed: " + (err.message || "Unknown error"));
    } finally {
        btn.disabled = false;
        btn.innerHTML = 'Unlock System';
    }
}

window.closeEmergencyModal = function() {
    document.getElementById('emergencyUnlockModal').classList.add('hidden');
    document.getElementById('emergencyPukInput').value = "";
}

// 🛡️ SECURE LOGIN FUNCTION
async function attemptLogin() {
    if (isLoggingIn) return; 
    
    const input = document.getElementById('adminPinInput');
    const btn = document.getElementById('adminAuthBtn');
    const errorMsg = document.getElementById('loginError');
    const errorText = document.getElementById('loginErrorText');
    const pin = input.value.trim();
    
    // UI Reset
    errorMsg.classList.add('hidden');
    input.classList.remove('border-red-500', 'focus:ring-red-500');
    
    if (!pin) return;

    // 🔒 Lock Process
    isLoggingIn = true; 
    btn.innerHTML = '<i class="ph ph-spinner animate-spin"></i> Verifying...';
    btn.disabled = true;

    try {
        const { data, error } = await supabaseClient.rpc('verify_admin_pin', { pin_attempt: pin });

        if (error) {
            if (error.message && (error.message.includes("LOCKED") || error.message.includes("System Locked"))) {
                input.classList.add('hidden');
                btn.classList.add('hidden');
                document.getElementById('lockedMessage').classList.remove('hidden');
                return; 
            }
            throw error;
        }

        if (data === true) {
            input.value = ""; 
            ADMIN_PIN = pin; 
            sessionStorage.setItem('adminPin', pin); 
            fetchJobs(); 
            showDashboard();
        } else {
            throw new Error("Incorrect PIN");
        }
    } catch (err) {
        console.error("Login Error:", err);
        errorText.innerText = "Incorrect PIN";
        errorMsg.classList.remove('hidden');
        input.classList.add('border-red-500', 'focus:ring-red-500');
        input.select();
    } finally {
        btn.innerHTML = 'Unlock Dashboard';
        btn.disabled = false;
        isLoggingIn = false;
    }
}

function logoutAdmin() {
    ADMIN_PIN = "";
    sessionStorage.removeItem('adminPin');
    location.reload();
}

// --- 📡 REALTIME DOORBELL LISTENER ---
function startAdminListener() {
    // अगर पुराना कनेक्शन है तो उसे हटा दें
    if (realtimeSubscription) {
        supabaseClient.removeChannel(realtimeSubscription);
    }

    console.log("🔔 Listening for Signals (Doorbell)...");

    realtimeSubscription = supabaseClient
        .channel('public:signals') // अब हम signals टेबल सुन रहे हैं (SECURE)
        .on(
            'postgres_changes', 
            { 
                event: 'INSERT', // जैसे ही कोई घंटी बजाए
                schema: 'public', 
                table: 'signals' 
            }, 
            (payload) => {
                console.log('Ding Dong! New File Arrived 🔔');
                
                // 🔐 अब सुरक्षित तरीके से डेटा मंगवाओ (PIN का इस्तेमाल करके)
                fetchJobs(true); 
                
                // Optional: Sound
                // playNotificationSound();
            }
        )
        .subscribe((status) => {
            console.log("Realtime Status:", status);
        });
}

async function fetchJobs(isSilent = false) {
    const status = document.getElementById('statusMsg');
    if(!isSilent && status) status.classList.remove('hidden');
    
    const { data, error } = await supabaseClient.rpc('get_jobs_secure', { admin_pin: ADMIN_PIN });

    if (error) {
        if (error.message.includes("Access Denied") || error.message.includes("LOCKED")) logoutAdmin();
        if(!isSilent && status) status.innerText = "Connection Error: " + error.message;
        return;
    }

    if (data) {
        currentJobs = data;
        updateStats(data);
        renderAdminJobs(data);
        if(status) status.classList.add('hidden');
    }
}

function updateStats(jobs) {
    let fileCount = 0;
    jobs.forEach(j => { if(j.file_data) fileCount += j.file_data.length; });
    document.getElementById('statTotalFiles').innerText = fileCount;
    document.getElementById('jobCount').innerText = jobs.length + " Jobs";
}

// --- CONFIRMATION & DELETION ---
function showConfirm(message, actionCallback) {
    document.getElementById('confirmMessage').innerText = message;
    window.executeConfirmAction = actionCallback;
    document.getElementById('customConfirmModal').classList.remove('hidden');
}

function closeConfirm() {
    document.getElementById('customConfirmModal').classList.add('hidden');
    window.executeConfirmAction = null;
}

function executeConfirm() {
    if (window.executeConfirmAction) window.executeConfirmAction();
    closeConfirm();
}

// 🚀 FAST JOB DELETE
function deleteSingleJob(jobId) {
    showConfirm("Delete this job?", async () => {
        const jobElement = document.getElementById(`job-${jobId}`);
        if (jobElement) {
            jobElement.classList.add('fade-out');
            setTimeout(() => jobElement.remove(), 300);
        }

        const job = currentJobs.find(j => j.id == jobId);
        currentJobs = currentJobs.filter(j => j.id != jobId);
        updateStats(currentJobs);

        if (!job) return;

        try {
            const promises = [];
            const filesToRemove = []; // Storage से डिलीट करने के लिए ऐरे

            if (job.file_data && Array.isArray(job.file_data)) {
                job.file_data.forEach(f => {
                    if(f.path) {
                        filesToRemove.push(f.path);
                        promises.push(supabaseClient.rpc('delete_file_secure', { admin_pin: ADMIN_PIN, file_path: f.path }));
                    }
                });
            }

            // 🔥 Storage से सारी फाइलें एक साथ डिलीट करें
            if (filesToRemove.length > 0) {
                promises.push(supabaseClient.storage.from('uploads').remove(filesToRemove));
            }

            promises.push(supabaseClient.rpc('delete_job_secure', { admin_pin: ADMIN_PIN, job_id: parseInt(jobId) }));
            await Promise.allSettled(promises);
            console.log(`Job ${jobId} deleted from server and storage.`);
        } catch (error) {
            console.error("Background delete failed:", error);
        }
    });
}

// 🚀 FAST FILE DELETE
function deleteSingleFile(jobId, filePath, btnId) {
    showConfirm("Delete file?", async () => {
        const btn = document.getElementById(btnId);
        if (btn) {
            const row = btn.closest('.file-row'); 
            const parentContainer = row ? row.parentElement : null; 

            if (row) row.remove();

            const remainingRows = document.querySelectorAll(`#job-${jobId} .file-row`);
            
            if (remainingRows.length === 0 && parentContainer) {
                parentContainer.innerHTML = '<p class="text-sm text-slate-400 italic">No files remaining.</p>';
            }
        }

        const job = currentJobs.find(j => j.id == jobId);
        if (job && job.file_data) {
            job.file_data = job.file_data.filter(f => f.path !== filePath);
            updateStats(currentJobs);
        }

        try {
            // 🔥 1. Storage Bucket से फिजिकल फाइल डिलीट करें
            const { error: storageError } = await supabaseClient.storage.from('uploads').remove([filePath]);
            if (storageError) console.error("Storage delete error:", storageError);

            // 2. डेटाबेस से एंट्री डिलीट करें
            const { error: fileError } = await supabaseClient.rpc('delete_file_secure', { admin_pin: ADMIN_PIN, file_path: filePath });
            if (fileError) throw fileError;
            
            if (job) {
                await supabaseClient.rpc('update_job_files_secure', { 
                    admin_pin: ADMIN_PIN, 
                    job_id: parseInt(jobId), 
                    new_file_data: job.file_data 
                });
            }
        } catch (err) {
            console.error("File delete error:", err);
            fetchJobs(true);
        }
    });
}

// 🚀 FAST DELETE ALL
function deleteAllJobs() {
    showConfirm("Clear ALL History?", async () => {
        const btn = document.getElementById('clearAllBtn');
        const originalText = btn.innerHTML;
        
        document.getElementById('jobList').innerHTML = `<div class="text-center p-10 text-slate-400">Cleaning up history...</div>`;
        document.getElementById('statTotalFiles').innerText = "0";
        document.getElementById('jobCount').innerText = "0 Jobs";
        
        btn.innerHTML = '<i class="ph ph-spinner animate-spin"></i> Processing...';
        btn.disabled = true;

        try {
            const { data: jobs } = await supabaseClient.rpc('get_jobs_secure', { admin_pin: ADMIN_PIN });
            
            if (!jobs || jobs.length === 0) {
                 currentJobs = [];
                 renderAdminJobs([]);
                 btn.innerHTML = originalText;
                 btn.disabled = false;
                 return;
            }

            const allFilePaths = jobs.flatMap(j => j.file_data ? j.file_data.map(f => f.path) : []);
            
            // 🔥 Storage से सारे पाथ (paths) डिलीट करें
            if (allFilePaths.length > 0) {
                await supabaseClient.storage.from('uploads').remove(allFilePaths);
            }

            const chunkSize = 10;
            for (let i = 0; i < allFilePaths.length; i += chunkSize) {
                const chunk = allFilePaths.slice(i, i + chunkSize);
                await Promise.allSettled(chunk.map(path => 
                    supabaseClient.rpc('delete_file_secure', { admin_pin: ADMIN_PIN, file_path: path })
                ));
            }

            await Promise.allSettled(jobs.map(job => 
                supabaseClient.rpc('delete_job_secure', { admin_pin: ADMIN_PIN, job_id: job.id })
            ));

            currentJobs = [];
            renderAdminJobs([]); 
            alert("History cleared!");

        } catch (error) { 
            console.error(error);
            alert("Cleanup partial error. Refreshing...");
            fetchJobs(); 
        } finally { 
            btn.innerHTML = originalText; 
            btn.disabled = false; 
        }
    });
}

// --- DOWNLOADS & VIEWING ---
async function downloadFile(path, filename, isView = false) {
    document.body.style.cursor = 'wait';
    try {
        const { data } = supabaseClient.storage.from('uploads').getPublicUrl(path);
        if (!data || !data.publicUrl) throw new Error("Could not generate URL");

        const response = await fetch(data.publicUrl);
        if (!response.ok) throw new Error("Download failed");
        
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.style.display = 'none';
        a.href = url;
        
        if (isView) {
            window.open(url, '_blank');
        } else {
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
        }
        setTimeout(() => window.URL.revokeObjectURL(url), 1000);

    } catch (err) { 
        console.error(err);
        alert("Action Failed: " + err.message); 
    } finally { 
        document.body.style.cursor = 'default'; 
    }
}

// Standard ZIP Download (Old Button)
async function downloadJobZip(jobId) {
    const btn = document.getElementById(`zip-btn-${jobId}`);
    const originalHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<i class="ph ph-spinner animate-spin text-xl"></i>';
    document.body.style.cursor = 'wait';

    try {
        const job = currentJobs.find(j => j.id == jobId);
        if (!job || !job.file_data) return;

        const zip = new JSZip();
        const promises = job.file_data.map(async f => {
            const { data } = supabaseClient.storage.from('uploads').getPublicUrl(f.path);
            const response = await fetch(data.publicUrl); 
            if (response.ok) {
                const blob = await response.blob();
                zip.file(f.name, blob);
            }
        });

        await Promise.all(promises);
        const content = await zip.generateAsync({type:"blob"});
        const safeId = String(job.id);
        saveAs(content, `${job.customer_name}_${safeId.slice(0,4)}.zip`);

    } catch (e) { 
        console.error(e);
        alert("Zip Creation Failed"); 
    } finally { 
        btn.disabled = false; 
        btn.innerHTML = originalHtml;
        document.body.style.cursor = 'default'; 
    }
}

function escapeHtml(text) {
    if (!text) return text;
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

function renderAdminJobs(jobs) {
    const container = document.getElementById('jobList');
    container.innerHTML = "";

    if (jobs.length === 0) {
        container.innerHTML = `<div class="text-center p-10 text-slate-400">No active print jobs found.</div>`;
        return;
    }

    jobs.forEach(job => {
        const jobId = job.id;
        const safeId = String(job.id);
        const shortId = safeId.length > 4 ? safeId.slice(0,4) : safeId;
        const safeCustomerName = escapeHtml(job.customer_name);
        const avatarLetter = safeCustomerName ? safeCustomerName.charAt(0).toUpperCase() : '?';
        const dateStr = new Date(job.created_at).toLocaleDateString();
        const timeStr = new Date(job.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

        let filesHtml = "";
        if (job.file_data && Array.isArray(job.file_data)) {
            filesHtml = job.file_data.map((f, index) => {
                const safeFileName = escapeHtml(f.name); 
                const safeNameJS = f.name.replace(/'/g, "\\'"); 
                const fileBtnId = `file-del-${jobId}-${index}`;
                const iconClass = f.type && f.type.includes('image') ? 'ph-image text-blue-500' : (f.name.endsWith('.txt') ? 'ph-note-pencil text-yellow-500' : 'ph-file-pdf text-red-500');
                
                return `
                <div class="flex flex-col sm:flex-row sm:items-center justify-between bg-gray-50 rounded-lg border border-gray-100 group hover:border-blue-200 hover:bg-blue-50 transition-colors p-3 gap-3 file-row">
                    <div class="flex items-center gap-3 overflow-hidden w-full sm:w-auto">
                        <i class="ph ${iconClass} text-2xl shrink-0"></i>
                        <div class="flex flex-col min-w-0 w-full">
                            <span class="text-sm font-medium text-slate-700 truncate" title="${safeFileName}">${safeFileName}</span>
                            <span class="text-xs text-slate-400">${(f.size/1024).toFixed(1)} KB</span>
                        </div>
                    </div>
                    <div class="flex items-center gap-2 self-end sm:self-auto shrink-0 w-full sm:w-auto justify-end">
                        <button onclick="downloadFile('${f.path}', '${safeNameJS}', true)" class="text-xs bg-white border border-slate-300 px-3 py-1.5 rounded hover:bg-slate-50 text-slate-600 font-semibold flex items-center gap-1 transition-colors">
                            <i class="ph ph-eye text-lg"></i> View
                        </button>
                        <button onclick="downloadFile('${f.path}', '${safeNameJS}', false)" class="text-xs bg-blue-50 border border-blue-200 px-3 py-1.5 rounded hover:bg-blue-100 text-blue-700 font-semibold flex items-center gap-1 transition-colors">
                            <i class="ph ph-download-simple text-lg"></i> Save
                        </button>
                        <button id="${fileBtnId}" onclick="deleteSingleFile('${jobId}', '${f.path}', '${fileBtnId}')" class="text-red-300 hover:text-red-500 p-1.5 rounded transition-colors" title="Delete File">
                            <i class="ph ph-trash text-lg"></i>
                        </button>
                    </div>
                </div>`;
            }).join('');
        }

        const html = `
            <div id="job-${jobId}" class="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden group">
                <div class="bg-slate-50 p-4 border-b border-slate-200 flex flex-row justify-between items-center gap-4">
                <div class="flex items-center gap-3 overflow-hidden">
                    <div class="bg-blue-600 text-white w-10 h-10 rounded-full flex items-center justify-center font-bold shrink-0">
                        ${avatarLetter}
                    </div>
                    <div>
                        <h3 class="font-bold text-slate-800 break-all line-clamp-1">${safeCustomerName}</h3>
                        <div class="flex items-center gap-2 mt-1">
                            <span class="text-xs font-mono text-gray-400">#${shortId}</span>
                            <span class="text-xs text-gray-300">&bull;</span>
                            <span class="text-xs text-gray-500">${dateStr}, ${timeStr}</span>
                        </div>
                    </div>
                </div>
                <div class="flex items-center gap-2">
                    
                    <button id="smart-zip-btn-${jobId}" onclick="downloadSmartZip('${jobId}')" class="text-purple-600 hover:text-purple-800 hover:bg-purple-100 p-2 rounded transition-colors" title="Fix WhatsApp Images (PNG HQ) & ZIP">
                        <i class="ph ph-magic-wand text-xl"></i>
                    </button>

                    <button id="zip-btn-${jobId}" onclick="downloadJobZip('${jobId}')" class="text-blue-600 hover:text-blue-800 hover:bg-blue-100 p-2 rounded transition-colors" title="Download All as ZIP">
                        <i class="ph ph-archive text-xl"></i>
                    </button>
                    <button id="del-btn-${jobId}" onclick="deleteSingleJob('${jobId}')" class="text-gray-400 hover:text-red-600 p-2 rounded hover:bg-red-50 shrink-0" title="Delete Entire Job">
                        <i class="ph ph-trash text-xl"></i>
                    </button>
                </div>
                </div>
                <div class="p-4">
                ${filesHtml || '<p class="text-sm text-slate-400 italic">No files remaining.</p>'}
                </div>
            </div>
        `;
        container.innerHTML += html;
    });
}

// ==========================================
// 🛠️ SMART PHOTOSHOP FIXER & ZIP LOGIC (Safe Mode)
// ==========================================

async function downloadSmartZip(jobId) {
    const btn = document.getElementById(`smart-zip-btn-${jobId}`);
    const originalHtml = btn.innerHTML;
    
    // UI: Loading
    btn.disabled = true;
    btn.innerHTML = '<i class="ph ph-spinner animate-spin text-xl"></i>';
    document.body.style.cursor = 'wait';

    try {
        const job = currentJobs.find(j => j.id == jobId);
        if (!job || !job.file_data) return;

        const zip = new JSZip();
        const folderName = `${job.customer_name}_${String(job.id).slice(0,4)}_PS_Ready`;
        const folder = zip.folder(folderName);

        console.log(`Starting Smart Fix for Job #${jobId}...`);

        // 🟢 STRICT LIST: केवल इन फाइलों को 'Fix' किया जाएगा (WhatsApp Formats)
        const fixableExtensions = ['jpg', 'jpeg', 'png', 'webp', 'jfif', 'heic'];

        const promises = job.file_data.map(async (f) => {
            try {
                // 1. Download
                const { data: fileBlob, error } = await supabaseClient
                    .storage
                    .from('uploads') 
                    .download(f.path);

                if (error) throw error;

                let fileName = f.name;
                // फाइल की Extension निकालो (जैसे pdf, zip, jpg)
                const ext = fileName.split('.').pop().toLowerCase();

                // 2. CHECK: क्या यह 'Fixable' इमेज है?
                if (fixableExtensions.includes(ext)) {
                    // 👉 हाँ, यह इमेज है -> इसे PNG में कन्वर्ट करो (ताकि Photoshop में खुले)
                    const fixedBlob = await fixImageBlob(fileBlob);
                    const cleanName = fileName.replace(/\.[^/.]+$/, "") + ".png";
                    folder.file(cleanName, fixedBlob);
                    
                } else {
                    // 👉 नहीं, यह PDF/ZIP/CDR/PSD है -> इसे टच मत करो, डायरेक्ट डालो
                    folder.file(fileName, fileBlob);
                }

            } catch (err) {
                console.error(`Error processing ${f.name}:`, err);
            }
        });

        await Promise.all(promises);

        const content = await zip.generateAsync({type:"blob"});
        saveAs(content, `${folderName}.zip`);
        
        console.log("Smart ZIP Downloaded!");

    } catch (e) {
        console.error("Smart Zip Failed:", e);
        alert("Error creating Fixed ZIP. Check console.");
    } finally {
        btn.disabled = false;
        btn.innerHTML = originalHtml;
        document.body.style.cursor = 'default'; 
    }
}

// Helper: Fixes Header & Saves as High Quality PNG
function fixImageBlob(originalBlob) {
    return new Promise((resolve) => {
        const img = new Image();
        const url = URL.createObjectURL(originalBlob);
        
        img.onload = () => {
            const canvas = document.createElement("canvas");
            canvas.width = img.width;
            canvas.height = img.height;
            const ctx = canvas.getContext("2d");
            
            // Re-draw to clean metadata
            ctx.drawImage(img, 0, 0);
            
            // Export as PNG (Lossless)
            canvas.toBlob((newBlob) => {
                URL.revokeObjectURL(url);
                resolve(newBlob);
            }, "image/png");
        };
        
        img.onerror = () => {
            // If canvas fails (rare), return original
            resolve(originalBlob);
        };

        img.src = url;
    });
}