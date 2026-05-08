// App State
const state = {
    offline: !navigator.onLine,
    currentTask: null,
    step: 1,
    timeElapsed: 0,
    timerInterval: null,
    taskStartTime: null,
    taskData: {
        lahanValid: false,
        materialValid: false,
        photoTaken: false,
        iotConflict: false,
        kendala: ''
    },
    editingTaskId: null
};

const db = {
    users: [],
    tasks: [],
    attendance: [],
    currentUser: null
};

try {
    const savedUsers = localStorage.getItem('agricode_users');
    db.users = savedUsers ? JSON.parse(savedUsers) : [
        { phone: '08123456789', pin: '123456', role: 'Petani (Field Executor)', name: 'Budi' },
        { phone: 'admin', pin: 'admin', role: 'QC', name: 'Agus' }
    ];
    
    const savedTasks = localStorage.getItem('agricode_tasks');
    db.tasks = savedTasks ? JSON.parse(savedTasks) : [];
    
    const savedAttendance = localStorage.getItem('agricode_attendance');
    db.attendance = savedAttendance ? JSON.parse(savedAttendance) : [];
    
    const savedSession = localStorage.getItem('agricode_session');
    db.currentUser = savedSession ? JSON.parse(savedSession) : null;
} catch (e) {
    console.error("Failed to load local database:", e);
    // Fallback to defaults
    db.users = [
        { phone: '08123456789', pin: '123456', role: 'Petani (Field Executor)', name: 'Budi' },
        { phone: 'admin', pin: 'admin', role: 'QC', name: 'Agus' }
    ];
}


// Save DB initially if empty
if (!localStorage.getItem('agricode_users')) {
    localStorage.setItem('agricode_users', JSON.stringify(db.users));
}

const defaultTaskTemplates = [
    { title: 'Cek Sensor VWC Lahan Utama', priority: 'high' },
    { title: 'Pemupukan NPK Area B', priority: 'med' },
    { title: 'Penyemprotan Hama', priority: 'high' },
    { title: 'Inspeksi Debit Air Irigasi', priority: 'low' }
];

function ensureUserTasks(phone) {
    const userTasks = db.tasks.filter(t => t.phone === phone);
    if (userTasks.length === 0) {
        defaultTaskTemplates.forEach((template, idx) => {
            db.tasks.push({
                id: Date.now() + Math.random(),
                phone: phone,
                title: template.title,
                priority: template.priority,
                status: idx === 0 ? 'pending' : 'locked' // unlock first one
            });
        });
        localStorage.setItem('agricode_tasks', JSON.stringify(db.tasks));
    }
}

let stream = null;

// DOM Elements Cache
const views = {};
function initViews() {
    const viewIds = {
        login: 'view-login',
        dashboard: 'view-dashboard',
        'dashboard-qc': 'view-dashboard-qc',
        'report-detail': 'view-report-detail',
        task: 'view-task',
        weather: 'view-weather'
    };
    for (const key in viewIds) {
        views[key] = document.getElementById(viewIds[key]);
    }
}

// Initialization
document.addEventListener('DOMContentLoaded', () => {
    initViews();
    initApp();
    setupEventListeners();
    setupLoginAutocomplete();
});

// Global Popup Helper
window.showPopup = function(title, message, type = 'info', onConfirm = null, onCancel = null) {
    const popup = document.getElementById('global-popup');
    const popupIcon = document.getElementById('popup-icon');
    const popupTitle = document.getElementById('popup-title');
    const popupMessage = document.getElementById('popup-message');
    const btnOk = document.getElementById('popup-btn');
    const btnCancel = document.getElementById('popup-btn-cancel');

    popupTitle.innerText = title;
    popupMessage.innerHTML = message;
    
    popupIcon.className = 'popup-icon ' + type;
    if(type === 'success') popupIcon.innerHTML = '✅';
    else if(type === 'error') popupIcon.innerHTML = '❌';
    else if(type === 'confirm') popupIcon.innerHTML = '❓';
    else popupIcon.innerHTML = 'ℹ️';

    // Reset button events
    btnOk.onclick = null;
    btnCancel.onclick = null;

    if (type === 'confirm') {
        btnCancel.classList.remove('hidden');
        btnOk.innerText = 'Ya';
        btnOk.onclick = () => { closePopup(); if(onConfirm) onConfirm(); };
        btnCancel.onclick = () => { closePopup(); if(onCancel) onCancel(); };
    } else {
        btnCancel.classList.add('hidden');
        btnOk.innerText = 'OK';
        btnOk.onclick = () => { closePopup(); if(onConfirm) onConfirm(); };
    }

    popup.classList.remove('hidden');
}

window.closePopup = function() {
    document.getElementById('global-popup').classList.add('hidden');
}

function initApp() {
    checkOfflineStatus();
    
    // Check Session
    if (db.currentUser) {
        if (db.currentUser.role === 'QC') {
            document.querySelector('#view-dashboard-qc .user-info p').innerHTML = `Role: <strong>${db.currentUser.role} - ${db.currentUser.name}</strong>`;
            renderQCTasks();
            renderQCAttendance();
            switchView('dashboard-qc');
        } else {
            document.querySelector('#view-dashboard .user-info p').innerHTML = `Role: <strong>${db.currentUser.role} - ${db.currentUser.name}</strong>`;
            document.getElementById('petani-name-display').innerText = db.currentUser.name;
            ensureUserTasks(db.currentUser.phone);
            renderTasks();
            switchView('dashboard');
        }
    } else {
        switchView('login');
    }
    
    window.addEventListener('online', checkOfflineStatus);
    window.addEventListener('offline', checkOfflineStatus);
    
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('./sw.js')
            .then(reg => console.log('SW Registered', reg))
            .catch(err => console.log('SW Registration failed', err));
    }
    
    // Real-time Sync Across Tabs using Storage Event
    window.addEventListener('storage', (e) => {
        if (e.key === 'agricode_tasks') {
            db.tasks = JSON.parse(e.newValue || '[]');
            if (db.currentUser) {
                if (db.currentUser.role === 'QC') renderQCTasks();
                else renderTasks();
            }
        }
        if (e.key === 'agricode_attendance' && db.currentUser && db.currentUser.role === 'QC') {
            db.attendance = JSON.parse(e.newValue || '[]');
            renderQCAttendance();
        }
    });
}

function checkOfflineStatus() {
    state.offline = !navigator.onLine;
    const badge = document.getElementById('offline-badge');
    const badgeLogin = document.getElementById('login-offline-badge');
    
    if (state.offline) {
        if(badge) badge.classList.remove('hidden');
        if(badgeLogin) badgeLogin.classList.remove('hidden');
    } else {
        if(badge) badge.classList.add('hidden');
        if(badgeLogin) badgeLogin.classList.add('hidden');
        syncTasks(); // Try to sync when online
    }
}

function syncTasks() {
    console.log("Menyelaraskan data dengan server...");
    // Simulate API Call
    setTimeout(() => {
        showPopup('Sinkronisasi Berhasil', 'Data berhasil disinkronisasi dengan server.', 'success');
    }, 1000);
}

function updateQCStats() {
    let totalDone = 0;
    let totalConflict = 0;
    db.tasks.forEach(t => {
        if (t.status === 'completed' || t.status === 'approved') totalDone++;
        if (t.reportData && t.reportData.iotConflict) totalConflict++;
    });
    
    const elDone = document.getElementById('stat-total-done');
    const elConflict = document.getElementById('stat-total-conflict');
    if(elDone) elDone.innerText = totalDone;
    if(elConflict) elConflict.innerText = totalConflict;
}

function saveTasksLocally() {
    localStorage.setItem('agricode_tasks', JSON.stringify(db.tasks));
}

// Icon Helper for Tasks
function getTaskIconInfo(title) {
    const t = title.toLowerCase();
    if (t.includes('air') || t.includes('irigasi') || t.includes('siram')) {
        return { icon: '💧', class: 'anim-bounce' };
    } else if (t.includes('hama') || t.includes('semprot') || t.includes('serangga')) {
        return { icon: '🐛', class: 'anim-wiggle' };
    } else if (t.includes('pupuk') || t.includes('tanam')) {
        return { icon: '🌿', class: 'anim-sway' };
    } else if (t.includes('panen') || t.includes('buah')) {
        return { icon: '🌾', class: 'anim-sway' };
    } else if (t.includes('sensor') || t.includes('cek')) {
        return { icon: '📡', class: 'anim-pulse' };
    } else {
        return { icon: '📋', class: 'anim-pulse' };
    }
}

function renderTasks() {
    const listPending = document.getElementById('task-list');
    const listRejected = document.getElementById('rejected-task-list');
    const listHistory = document.getElementById('history-task-list');
    const sectionRejected = document.getElementById('rejected-task-section');
    
    if(listPending) listPending.innerHTML = '';
    if(listRejected) listRejected.innerHTML = '';
    if(listHistory) listHistory.innerHTML = '';
    
    let pendingCount = 0;
    let rejectedCount = 0;
    const userTasks = db.tasks.filter(t => t.phone === db.currentUser.phone);
    
    userTasks.forEach((task, index) => {
        const div = document.createElement('div');
        div.className = `task-card priority-${task.priority} ${task.status === 'locked' ? 'locked' : ''}`;
        div.style.animation = `slideUpFade 0.5s ease forwards ${index * 0.1}s`;
        div.style.opacity = '0';
        
        let statusText = task.status;
        if(task.status === 'rejected') statusText = '<span style="color:var(--error);font-weight:bold;">DITOLAK - Perlu Diulang</span>';
        if(task.status === 'approved') statusText = '<span style="color:var(--success);">Disetujui</span>';
        if(task.status === 'completed') statusText = '<span style="color:#f1c40f;">Menunggu Validasi</span>';

        const iconInfo = getTaskIconInfo(task.title);

        div.innerHTML = `
            <div class="task-icon-container"><span class="${iconInfo.class}">${iconInfo.icon}</span></div>
            <div class="task-card-content">
                <h4 style="margin-bottom: 5px;">${task.title}</h4>
                <p>Prioritas: ${task.priority.toUpperCase()} | Status: ${statusText}</p>
            </div>
        `;
        
        if (task.status === 'pending' || task.status === 'rejected') {
            div.addEventListener('click', () => openTask(task));
        }

        if (task.status === 'rejected') {
            rejectedCount++;
            if(listRejected) listRejected.appendChild(div);
        } else if (task.status === 'approved' || task.status === 'completed') {
            if(listHistory) listHistory.appendChild(div);
        } else {
            if (task.status !== 'locked') pendingCount++;
            if(listPending) listPending.appendChild(div);
        }
    });
    
    const countEl = document.getElementById('pending-task-count');
    if(countEl) countEl.innerText = pendingCount + rejectedCount;
    
    if(sectionRejected) {
        if(rejectedCount > 0) sectionRejected.classList.remove('hidden');
        else sectionRejected.classList.add('hidden');
    }
}

function renderQCTasks() {
    updateQCStats();
    
    const listPending = document.getElementById('qc-task-list');
    const listHistory = document.getElementById('qc-history-list');
    if(listPending) listPending.innerHTML = '';
    if(listHistory) listHistory.innerHTML = '';
    
    const pendingTasks = db.tasks.filter(t => t.status === 'completed');
    const historyTasks = db.tasks.filter(t => t.status === 'approved' || t.status === 'rejected');
    
    if(pendingTasks.length === 0 && listPending) {
        listPending.innerHTML = '<p style="text-align:center; color:var(--text-muted);">Belum ada laporan baru dari Petani.</p>';
    }

    pendingTasks.forEach(task => {
        const user = db.users.find(u => u.phone === task.phone);
        const userName = user ? user.name : 'Petani';
        const iconInfo = getTaskIconInfo(task.title);

        const div = document.createElement('div');
        div.className = `task-card`;
        div.innerHTML = `
            <div class="task-icon-container"><span class="${iconInfo.class}">${iconInfo.icon}</span></div>
            <div class="task-card-content">
                <h4 style="margin-bottom: 5px;">${task.title}</h4>
                <p style="color:var(--text-muted)">Dilaporkan oleh: <strong>${userName}</strong></p>
                <div style="margin-top:10px; display:flex; gap:10px;">
                    <button class="btn-primary" style="padding:8px; font-size:12px; width: 100%;" onclick="openQCReport('${task.id}')">Cek Laporan</button>
                </div>
            </div>
        `;
        if(listPending) listPending.appendChild(div);
    });

    // Render Active Tasks (not yet completed)
    const listActive = document.getElementById('qc-active-tasks-list');
    if(listActive) {
        listActive.innerHTML = '';
        const activeTasks = db.tasks.filter(t => t.status === 'pending' || t.status === 'locked');
        
        if(activeTasks.length === 0) {
            listActive.innerHTML = '<p style="text-align:center; color:var(--text-muted);">Tidak ada tugas berjalan.</p>';
        }

        activeTasks.forEach(task => {
            const user = db.users.find(u => u.phone === task.phone);
            const userName = user ? user.name : 'Petani';
            const iconInfo = getTaskIconInfo(task.title);
            let statusLabel = '';
            if (task.status === 'locked') statusLabel = 'Terkunci (Butuh Izin)';
            else if (task.status === 'pending') statusLabel = 'Belum Dimulai';
            else statusLabel = 'Sedang Berjalan';

            const div = document.createElement('div');
            div.className = `task-card ${task.status === 'locked' ? 'locked' : ''}`;
            div.innerHTML = `
                <div class="task-icon-container"><span class="${iconInfo.class}">${iconInfo.icon}</span></div>
                <div class="task-card-content">
                    <h4 style="margin-bottom: 5px;">${task.title}</h4>
                    <p style="color:var(--text-muted)">Dikerjakan oleh: <strong>${userName}</strong></p>
                    <p style="color:var(--primary); font-weight:bold; font-size:12px; margin-top:5px; margin-bottom:10px;">Status: ${statusLabel}</p>
                    <div style="display:flex; gap:10px;">
                        ${task.status === 'locked' ? 
                            `<button class="btn-primary" style="padding:6px; font-size:12px; flex:1;" onclick="unlockTask('${task.id}')">Beri Akses</button>` 
                            : 
                            `<button class="btn-icon" style="padding:6px; font-size:12px; flex:1; color:var(--error); border:1px solid var(--error); margin:0;" onclick="resetTask('${task.id}')">Batalkan (Reset)</button>`
                        }
                    </div>
                </div>
            `;
            listActive.appendChild(div);
        });
    }

    if(historyTasks.length === 0 && listHistory) {
        listHistory.innerHTML = '<p style="text-align:center; color:var(--text-muted);">Belum ada riwayat laporan.</p>';
    }

    historyTasks.forEach(task => {
        const user = db.users.find(u => u.phone === task.phone);
        const userName = user ? user.name : 'Petani';
        const statusColor = task.status === 'approved' ? 'var(--success)' : 'var(--error)';
        const iconInfo = getTaskIconInfo(task.title);

        const div = document.createElement('div');
        div.className = `task-card`;
        div.innerHTML = `
            <div class="task-icon-container"><span class="${iconInfo.class}">${iconInfo.icon}</span></div>
            <div class="task-card-content">
                <h4 style="margin-bottom: 5px;">${task.title}</h4>
                <p style="color:var(--text-muted)">Dilaporkan oleh: <strong>${userName}</strong></p>
                <p style="color:${statusColor}; font-weight:bold; font-size:12px; margin-top:5px;">Status: ${task.status.toUpperCase()}</p>
                <div style="margin-top:10px; display:flex; gap:10px;">
                    <button class="btn-primary" style="padding:8px; font-size:12px; width: 100%; background:var(--surface); border:1px solid var(--text-muted);" onclick="openQCReport('${task.id}')">Lihat Detail</button>
                </div>
            </div>
        `;
        if(listHistory) listHistory.appendChild(div);
    });
}

function renderQCAttendance() {
    const list = document.getElementById('qc-attendance-list');
    list.innerHTML = '';

    if(db.attendance.length === 0) {
        list.innerHTML = '<p style="text-align:center; color:var(--text-muted); font-size:14px;">Belum ada data kehadiran.</p>';
        return;
    }

    db.attendance.slice().reverse().forEach(att => {
        const div = document.createElement('div');
        div.className = 'attendance-card';
        div.innerHTML = `
            <div class="attendance-info">
                <h4>${att.name}</h4>
                <p>Login pada: ${new Date(att.timestamp).toLocaleString()}</p>
            </div>
            <button class="btn-primary" style="width: auto; padding: 6px 12px; font-size: 12px;" onclick="showEmployeeData('${att.phone}')">Cek Data</button>
        `;
        list.appendChild(div);
    });
}

window.showEmployeeData = function(phone) {
    const user = db.users.find(u => u.phone === phone);
    if(user) {
        const totalUserTasks = db.tasks.filter(t => t.phone === phone && (t.status === 'completed' || t.status === 'approved')).length;
        showPopup('Data Pegawai', `Nama: ${user.name}<br>ID/Phone: ${user.phone}<br>Role: ${user.role}<br><br><strong>Total Tugas Diselesaikan: ${totalUserTasks}</strong>`, 'info');
    } else {
        showPopup('Error', 'Data pegawai tidak ditemukan.', 'error');
    }
}

window.openQCReport = function(taskId) {
    const task = db.tasks.find(t => String(t.id) === String(taskId));
    if (!task) return;
    
    const user = db.users.find(u => u.phone === task.phone);
    const petaniNameEl = document.getElementById('report-petani-name');
    if(petaniNameEl) petaniNameEl.innerText = user ? user.name : 'Petani';

    document.getElementById('report-title').innerText = task.title;
    
    // Display condition data
    const listEl = document.getElementById('report-indikasi-list');
    const imgEl = document.getElementById('report-photo');
    const placeholderEl = document.getElementById('report-photo-placeholder');
    listEl.innerHTML = '';

    if (task.reportData) {
        if (task.reportData.lahanData) {
            listEl.innerHTML += `<li><strong>Kondisi Lahan:</strong> ${task.reportData.lahanData.kategori} (${task.reportData.lahanData.persen}%)</li>`;
            listEl.innerHTML += `<li><strong>Kondisi Tanaman:</strong> ${task.reportData.tanamanData.kategori} (${task.reportData.tanamanData.persen}%)</li>`;
        }
        
        document.getElementById('report-start-time').innerText = task.reportData.startTime ? new Date(task.reportData.startTime).toLocaleString() : '-';
        document.getElementById('report-end-time').innerText = task.reportData.endTime ? new Date(task.reportData.endTime).toLocaleString() : '-';
        document.getElementById('report-duration').innerText = task.reportData.duration ? `${Math.floor(task.reportData.duration / 60)} m ${task.reportData.duration % 60} s` : '-';
        document.getElementById('report-kendala').innerText = task.reportData.kendala || 'Tidak ada kendala';

        if (task.reportData.photoUrl) {
            imgEl.src = task.reportData.photoUrl;
            imgEl.style.display = 'block';
            placeholderEl.style.display = 'none';
        } else {
            imgEl.style.display = 'none';
            placeholderEl.style.display = 'block';
        }
    } else {
        listEl.innerHTML = '<li>Data tidak tersedia.</li>';
        document.getElementById('report-start-time').innerText = '-';
        document.getElementById('report-end-time').innerText = '-';
        document.getElementById('report-duration').innerText = '-';
        document.getElementById('report-kendala').innerText = '-';
        imgEl.style.display = 'none';
        placeholderEl.style.display = 'block';
    }
    
    // Simulate IoT conflict check from data (mocked)
    const iotStatus = document.getElementById('report-iot-status');
    if (task.reportData && task.reportData.iotConflict) {
        iotStatus.innerText = "Ada Konflik!";
        iotStatus.style.color = "var(--error)";
    } else {
        iotStatus.innerText = "Tidak Ada";
        iotStatus.style.color = "var(--success)";
    }
    
    const actionBtns = document.getElementById('report-action-buttons');
    if (task.status === 'completed') {
        actionBtns.style.display = 'flex';
        document.getElementById('btn-report-approve').onclick = () => { approveTask(taskId); };
        document.getElementById('btn-report-reject').onclick = () => { rejectTask(taskId); };
    } else {
        actionBtns.style.display = 'none';
    }
    
    switchView('report-detail');
}

window.approveTask = function(taskId) {
    const taskIdx = db.tasks.findIndex(t => String(t.id) === String(taskId));
    if(taskIdx > -1) db.tasks[taskIdx].status = 'approved';
    saveTasksLocally();
    switchView('dashboard-qc');
    renderQCTasks();
    showPopup('Berhasil', 'Laporan disetujui. Stok gudang terpotong.', 'success');
}

window.rejectTask = function(taskId) {
    const taskIdx = db.tasks.findIndex(t => String(t.id) === String(taskId));
    if(taskIdx > -1) db.tasks[taskIdx].status = 'rejected'; // send back to petani
    saveTasksLocally();
    switchView('dashboard-qc');
    renderQCTasks();
    showPopup('Laporan Ditolak', 'Notifikasi dikirim ke Petani. Mereka harus mengulang tugas.', 'error');
}

window.deleteTask = function(taskId) {
    showPopup('Konfirmasi Batal', 'Apakah Anda yakin ingin membatalkan tugas ini?', 'confirm', () => {
        db.tasks = db.tasks.filter(t => String(t.id) !== String(taskId));
        saveTasksLocally();
        renderQCTasks();
        showPopup('Dibatalkan', 'Tugas berhasil dibatalkan dan dihapus dari sistem.', 'success');
    });
}

window.unlockTask = function(taskId) {
    const taskIdx = db.tasks.findIndex(t => String(t.id) === String(taskId));
    if(taskIdx > -1) {
        db.tasks[taskIdx].status = 'pending'; // Beri izin (buka kunci)
        saveTasksLocally();
        renderQCTasks();
        showPopup('Akses Diberikan', 'Tugas telah dibuka. Petani sekarang dapat mengerjakannya.', 'success');
    }
}

window.resetTask = function(taskId) {
    showPopup('Konfirmasi Reset', 'Batalkan dan kembalikan tugas ini ke status awal (Belum Dimulai)?', 'confirm', () => {
        const taskIdx = db.tasks.findIndex(t => String(t.id) === String(taskId));
        if(taskIdx > -1) {
            db.tasks[taskIdx].status = 'pending';
            if (db.tasks[taskIdx].reportData) delete db.tasks[taskIdx].reportData;
            saveTasksLocally();
            renderQCTasks();
            showPopup('Direset', 'Tugas berhasil dikembalikan ke status awal.', 'success');
        }
    });
}




function switchView(viewName) {
    console.log("Switching view to:", viewName);
    
    // Hide all views first
    Object.keys(views).forEach(key => {
        const v = views[key];
        if (v && v.style) {
            v.classList.remove('active');
            v.style.display = 'none';
            v.style.opacity = '0';
            v.style.visibility = 'hidden';
            v.style.zIndex = '-1';
            v.style.pointerEvents = 'none';
        }
    });

    const target = views[viewName];
    if (target) {
        // Force a small delay to ensure display:none has been processed by the browser
        // before switching back to flex, which can sometimes fix transition issues.
        setTimeout(() => {
            target.classList.add('active');
            target.style.display = 'flex'; 
            target.style.opacity = '1';
            target.style.visibility = 'visible';
            target.style.zIndex = '50';
            target.style.pointerEvents = 'auto';
            
            // Scroll to top
            if (target.scrollTop !== undefined) target.scrollTop = 0;
            else if (typeof target.scrollTo === 'function') target.scrollTo(0, 0);
        }, 10);
    } else {
        console.error('View not found in state:', viewName);
        // Fallback to login if target view is missing
        if (viewName !== 'login' && views.login) {
            switchView('login');
        }
    }
}


function openTask(task) {
    state.currentTask = task;
    state.step = 1;
    state.taskStartTime = new Date().toISOString();
    document.getElementById('task-title').innerText = task.title;
    switchView('task');
    updateWizard();
    startTimer();
}

function closeTask() {
    clearInterval(state.timerInterval);
    state.timeElapsed = 0;
    state.currentTask = null;
    stopCamera();
    switchView('dashboard');
}

// Camera Logic
async function startCamera(videoId) {
    try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        const video = document.getElementById(videoId);
        video.srcObject = stream;
    } catch (err) {
        console.warn("Camera access denied or not available", err);
    }
}

function stopCamera() {
    if (stream) {
        stream.getTracks().forEach(track => track.stop());
        stream = null;
    }
}

// Wizard Logic
function updateWizard() {
    document.querySelectorAll('.wizard-step').forEach((el, index) => {
        if (index + 1 === state.step) {
            el.classList.add('active');
            // Init camera based on step
            if (state.step === 1) startCamera('video-lahan');
            else if (state.step === 2) { stopCamera(); startCamera('video-material'); }
            else if (state.step === 4) { stopCamera(); startCamera('video-photo'); }
            else { stopCamera(); }
        } else {
            el.classList.remove('active');
        }
    });
}

function startTimer() {
    state.timeElapsed = 0;
    state.timerInterval = setInterval(() => {
        state.timeElapsed++;
        const mins = Math.floor(state.timeElapsed / 60).toString().padStart(2, '0');
        const secs = (state.timeElapsed % 60).toString().padStart(2, '0');
        document.getElementById('time-elapsed').innerText = `${mins}:${secs}`;
        
        // Poka-Yoke: Unlock submit after 5 seconds for demo purposes (PRD says 5 mins, we use 5s for fast demo)
        if (state.timeElapsed >= 5 && state.taskData.photoTaken) {
            const btnSubmit = document.getElementById('btn-submit');
            btnSubmit.disabled = false;
            btnSubmit.innerText = "Kirim Laporan";
            document.querySelector('.timer-lock').style.color = 'var(--success)';
        }
    }, 1000);
}

// Login Autocomplete Helper
function setupLoginAutocomplete() {
    const phoneInput = document.getElementById('login-phone');
    const suggestionsBox = document.getElementById('login-suggestions');

    phoneInput.addEventListener('input', (e) => {
        const val = e.target.value.toLowerCase();
        suggestionsBox.innerHTML = '';
        if(!val) {
            suggestionsBox.classList.add('hidden');
            return;
        }

        const matches = db.users.filter(u => u.phone.toLowerCase().includes(val) || u.name.toLowerCase().includes(val));
        if(matches.length > 0) {
            matches.forEach(match => {
                const div = document.createElement('div');
                div.className = 'suggestion-item';
                div.innerHTML = `<strong>${match.name}</strong> (${match.phone})`;
                div.addEventListener('click', () => {
                    phoneInput.value = match.phone;
                    document.getElementById('login-pin').focus();
                    suggestionsBox.classList.add('hidden');
                });
                suggestionsBox.appendChild(div);
            });
            suggestionsBox.classList.remove('hidden');
        } else {
            suggestionsBox.classList.add('hidden');
        }
    });

    document.addEventListener('click', (e) => {
        if(!phoneInput.contains(e.target) && !suggestionsBox.contains(e.target)) {
            suggestionsBox.classList.add('hidden');
        }
    });
}

// Event Listeners
function setupEventListeners() {
    // Login Form
    document.getElementById('form-login').addEventListener('submit', (e) => {
        e.preventDefault();
        const phone = document.getElementById('login-phone').value;
        const pin = document.getElementById('login-pin').value;
        const errorMsg = document.getElementById('login-error');

        const user = db.users.find(u => u.phone === phone && u.pin === pin);
        
        if (user) {
            db.currentUser = user;
            localStorage.setItem('agricode_session', JSON.stringify(user));
            
            // Record attendance for Petani
            if(user.role !== 'QC') {
                db.attendance.push({
                    phone: user.phone,
                    name: user.name,
                    timestamp: new Date().toISOString()
                });
                localStorage.setItem('agricode_attendance', JSON.stringify(db.attendance));
            }

            if (user.role === 'QC') {
                document.querySelector('#view-dashboard-qc .user-info p').innerHTML = `Role: <strong>${user.role} - ${user.name}</strong>`;
                renderQCTasks();
                renderQCAttendance();
                switchView('dashboard-qc');
            } else {
                document.querySelector('#view-dashboard .user-info p').innerHTML = `Role: <strong>${user.role} - ${user.name}</strong>`;
                document.getElementById('petani-name-display').innerText = user.name;
                ensureUserTasks(user.phone);
                renderTasks();
                switchView('dashboard');
            }
            
            errorMsg.classList.add('hidden');
            showPopup('Login Berhasil', `Selamat datang kembali, ${user.name}!`, 'success');
        } else {
            errorMsg.innerText = "Nomor Telepon atau PIN salah.";
            errorMsg.classList.remove('hidden');
            showPopup('Login Gagal', 'Nomor Telepon atau PIN yang Anda masukkan salah. Silakan coba lagi.', 'error');
        }
    });

    document.getElementById('btn-back').addEventListener('click', closeTask);

    const logoutHandler = () => {
        showPopup('Konfirmasi Keluar', 'Apakah Anda yakin ingin keluar dari sistem?', 'confirm', () => {
            db.currentUser = null;
            localStorage.removeItem('agricode_session');
            document.getElementById('form-login').reset();
            switchView('login');
        });
    };

    document.getElementById('btn-logout').addEventListener('click', logoutHandler);
    document.getElementById('btn-logout-qc').addEventListener('click', logoutHandler);

    document.getElementById('btn-back-report').addEventListener('click', () => {
        switchView('dashboard-qc');
    });

    // Weather Navigation
    const btnCheckWeather = document.getElementById('btn-check-weather');
    if (btnCheckWeather) {
        btnCheckWeather.addEventListener('click', () => {
            renderWeather();
            switchView('weather');
        });
    }

    const btnBackWeather = document.getElementById('btn-back-weather');
    if (btnBackWeather) {
        btnBackWeather.addEventListener('click', () => {
            switchView('dashboard');
        });
    }


    // Step 1: Scan Lahan
    document.getElementById('btn-scan-lahan').addEventListener('click', () => {
        const status = document.getElementById('lahan-status');
        status.innerText = "Memverifikasi GPS dan QR...";
        status.className = "status-msg text-muted";
        
        setTimeout(() => {
            status.innerText = "Valid! Lahan Sesuai.";
            status.className = "status-msg status-success";
            state.taskData.lahanValid = true;
            setTimeout(() => { state.step = 2; updateWizard(); }, 1000);
        }, 1500);
    });

    // Step 2: Scan Material
    document.getElementById('btn-scan-material').addEventListener('click', () => {
        const status = document.getElementById('material-status');
        status.innerText = "Mengecek Expired Date dan Jenis Material...";
        
        setTimeout(() => {
            status.innerText = "Valid! Material Sesuai.";
            status.className = "status-msg status-success";
            state.taskData.materialValid = true;
            setTimeout(() => { state.step = 3; updateWizard(); }, 1000);
        }, 1500);
    });

    // Step 3: Action Form
    const alertBox = document.getElementById('iot-alert');

    function syncKategoriPersen(selectId, inputId) {
        const select = document.getElementById(selectId);
        const input = document.getElementById(inputId);
        
        select.addEventListener('change', (e) => {
            const val = e.target.value;
            if (val === 'Baik') input.value = 90;
            else if (val === 'Sedang') input.value = 70;
            else if (val === 'Kurang Baik') input.value = 50;
            else if (val.includes('Tidak Baik')) input.value = 30;
            else if (val === 'Perlu Maintenance') input.value = 10;
            checkIotConflict();
        });

        input.addEventListener('input', (e) => {
            const val = parseInt(e.target.value) || 0;
            if (val >= 80) select.value = 'Baik';
            else if (val >= 60) select.value = 'Sedang';
            else if (val >= 40) select.value = 'Kurang Baik';
            else if (val >= 20) {
                const options = Array.from(select.options).map(o => o.value);
                const tidakBaikOption = options.find(o => o.includes('Tidak Baik'));
                select.value = tidakBaikOption;
            } else select.value = 'Perlu Maintenance';
            checkIotConflict();
        });
    }

    syncKategoriPersen('kategori-lahan', 'persen-lahan');
    syncKategoriPersen('kategori-tanaman', 'persen-tanaman');

    const checkIotConflict = () => {
        const lahanVal = document.getElementById('kategori-lahan').value;
        const tanamanVal = document.getElementById('kategori-tanaman').value;
        if (lahanVal.includes('Tidak Baik') || tanamanVal.includes('Tidak Baik')) {
            alertBox.classList.remove('hidden');
            state.taskData.iotConflict = true;
        } else {
            alertBox.classList.add('hidden');
            state.taskData.iotConflict = false;
        }
    };

    document.getElementById('btn-next-action').addEventListener('click', () => {
        state.taskData.lahanData = {
            kategori: document.getElementById('kategori-lahan').value,
            persen: document.getElementById('persen-lahan').value
        };
        state.taskData.tanamanData = {
            kategori: document.getElementById('kategori-tanaman').value,
            persen: document.getElementById('persen-tanaman').value
        };
        state.step = 4;
        updateWizard();
    });

    // Step 4: Photo & Submit
    document.getElementById('btn-take-photo').addEventListener('click', (e) => {
        const video = document.getElementById('video-photo');
        const canvas = document.getElementById('canvas-photo');
        if (video.readyState === video.HAVE_ENOUGH_DATA) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            canvas.getContext('2d').drawImage(video, 0, 0);
            
            // Save photo to state as base64
            state.taskData.photoUrl = canvas.toDataURL('image/jpeg', 0.8);
            
            stopCamera();
        }
        
        e.target.innerText = "Foto Diambil ✓";
        e.target.classList.add('btn-success');
        state.taskData.photoTaken = true;
    });

    document.getElementById('btn-submit').addEventListener('click', () => {
        const endTime = new Date().toISOString();
        const duration = state.timeElapsed;

        const flagText = state.taskData.iotConflict ? "dengan FLAG MERAH (Konflik IoT)!" : "Berhasil!";
        const syncText = state.offline ? "Laporan disimpan LOKAL (Offline). Akan disinkronisasi saat online." : "Laporan terkirim ke Server.";
        
        // Mock completing task
        const taskIdx = db.tasks.findIndex(t => t.id === state.currentTask.id);
        if (taskIdx > -1) {
            db.tasks[taskIdx].status = 'completed';
            db.tasks[taskIdx].reportData = { 
                ...state.taskData,
                startTime: state.taskStartTime,
                endTime: endTime,
                duration: duration,
                kendala: document.getElementById('task-kendala').value || ''
            }; 
            
            // Unlock next task for this specific user
            const userTasks = db.tasks.filter(t => t.phone === state.currentTask.phone);
            const currentUserTaskIdx = userTasks.findIndex(t => t.id === state.currentTask.id);
            if (userTasks[currentUserTaskIdx + 1]) {
                const nextGlobalIdx = db.tasks.findIndex(t => t.id === userTasks[currentUserTaskIdx + 1].id);
                if(nextGlobalIdx > -1) db.tasks[nextGlobalIdx].status = 'pending';
            }
        }
        saveTasksLocally();
        
        // Reset form data for next task
        document.getElementById('kategori-lahan').value = 'Baik';
        document.getElementById('persen-lahan').value = '90';
        document.getElementById('kategori-tanaman').value = 'Baik';
        document.getElementById('persen-tanaman').value = '90';
        document.getElementById('task-kendala').value = '';
        
        closeTask();
        renderTasks();
        showPopup('Tugas Selesai', `Laporan ${flagText}\n${syncText}`, state.taskData.iotConflict ? 'error' : 'success');
    });
}

// Weather Logic
function renderWeather() {
    const todayInfo = document.getElementById('weather-today-info');
    const mainIcon = document.getElementById('weather-main-icon');
    const temp = document.getElementById('weather-current-temp');
    const desc = document.getElementById('weather-current-desc');
    const hourlyList = document.getElementById('weather-hourly-list');

    // Generate Date
    const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    const now = new Date();
    const dayName = days[now.getDay()];
    const date = now.getDate();
    const monthName = months[now.getMonth()];
    const year = now.getFullYear();
    const hours = now.getHours().toString().padStart(2, '0');
    const mins = now.getMinutes().toString().padStart(2, '0');

    todayInfo.innerText = `${dayName}, ${date} ${monthName} ${year} - ${hours}:${mins}`;

    // Mock weather states
    const weatherStates = [
        { desc: 'Cerah Berawan', temp: 28, icon: '⛅', iconClass: 'anim-sun' },
        { desc: 'Hujan Deras', temp: 24, icon: '🌧️', iconClass: 'anim-rain' },
        { desc: 'Cerah', temp: 32, icon: '☀️', iconClass: 'anim-sun' },
        { desc: 'Mendung Gelap', temp: 26, icon: '☁️', iconClass: '' }
    ];

    // Pick random current weather for demo
    const current = weatherStates[Math.floor(Math.random() * weatherStates.length)];
    mainIcon.innerHTML = `<span class="${current.iconClass}">${current.icon}</span>`;
    temp.innerText = `${current.temp}°C`;
    desc.innerText = current.desc;

    // Generate Hourly Mock
    hourlyList.innerHTML = '';
    let currentHour = now.getHours();

    for (let i = 1; i <= 5; i++) {
        const nextHour = (currentHour + i) % 24;
        const state = weatherStates[Math.floor(Math.random() * weatherStates.length)];
        
        const card = document.createElement('div');
        card.className = 'hourly-card';
        card.innerHTML = `
            <div class="hourly-time">${nextHour.toString().padStart(2, '0')}:00</div>
            <div class="hourly-icon"><span class="${state.iconClass}">${state.icon}</span></div>
            <div class="hourly-temp">${state.temp}°C</div>
        `;
        
        card.style.animation = `slideUpFade 0.3s ease forwards ${i * 0.1}s`;
        card.style.opacity = '0';
        
        hourlyList.appendChild(card);
    }
}
