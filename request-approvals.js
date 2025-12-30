// Request Approvals page logic
// Relies on window.firebaseAuth, window.firebaseFirestore, window.onAuthStateChanged, window.firestore

let raAuth, raDb;
let raCompanyId = null;
let raCurrentUser = null;
let raCurrentUserEmail = null;
let raCurrentUserId = null;
let raCurrentUserRole = null;

/** @type {Array<any>} */
let raRequests = [];
let raSelectedStatus = null; // null = all, 'pending', 'approved', 'rejected'
let raPendingRequest = null;
let raPendingActionType = null; // 'approve' or 'reject'

// Cache Manager for Approval Requests
const RACacheManager = {
    CACHE_KEY: 'ra_approval_requests_cache',
    CACHE_TIMESTAMP_KEY: 'ra_approval_requests_timestamp',
    CACHE_DURATION: 2 * 60 * 1000, // 2 minutes cache duration
    MAX_CACHE_ITEMS: 200, // Limit cache to most recent 200 requests
    
    // Get cache key with company ID
    getCacheKey() {
        const companyId = raCompanyId || 'default';
        return `${this.CACHE_KEY}_${companyId}`;
    },
    
    getTimestampKey() {
        const companyId = raCompanyId || 'default';
        return `${this.CACHE_TIMESTAMP_KEY}_${companyId}`;
    },
    
    // Save to cache (only recent requests to avoid quota issues)
    saveToCache(data) {
        if (!raCompanyId) return;
        try {
            // Only cache the most recent requests to avoid quota issues
            const dataToCache = Array.isArray(data) && data.length > this.MAX_CACHE_ITEMS 
                ? data.slice(0, this.MAX_CACHE_ITEMS) 
                : data;
            
            const cacheKey = this.getCacheKey();
            const timestampKey = this.getTimestampKey();
            const timestamp = Date.now();
            
            // Try to save, but limit payload size
            const json = JSON.stringify(dataToCache);
            if (json.length > 2 * 1024 * 1024) { // 2MB limit
                // Too large, don't cache
                return;
            }
            
            localStorage.setItem(cacheKey, json);
            localStorage.setItem(timestampKey, timestamp.toString());
        } catch (error) {
            // Ignore cache errors (quota exceeded, etc.)
            // Don't log to avoid console spam
        }
    },
    
    // Get from cache
    getFromCache() {
        if (!raCompanyId) return null;
        try {
            const cacheKey = this.getCacheKey();
            const timestampKey = this.getTimestampKey();
            
            const cachedData = localStorage.getItem(cacheKey);
            const cachedTimestamp = localStorage.getItem(timestampKey);
            
            if (!cachedData || !cachedTimestamp) {
                return null;
            }
            
            const timestamp = parseInt(cachedTimestamp);
            const age = Date.now() - timestamp;
            
            // Return cached data even if slightly stale (for faster loading)
            if (age > this.CACHE_DURATION * 2) {
                return null; // Too old, invalidate
            }
            
            return JSON.parse(cachedData);
        } catch (error) {
            return null;
        }
    },
    
    // Clear cache
    clearCache() {
        if (!raCompanyId) return;
        try {
            const cacheKey = this.getCacheKey();
            const timestampKey = this.getTimestampKey();
            localStorage.removeItem(cacheKey);
            localStorage.removeItem(timestampKey);
        } catch (error) {
            // Ignore
        }
    }
};

document.addEventListener('DOMContentLoaded', () => {
    // Wait for Firebase globals
    let attempts = 0;
    const maxAttempts = 50;

    const interval = setInterval(() => {
        attempts++;
        if (window.firebaseAuth && window.firebaseFirestore && window.onAuthStateChanged && window.firestore) {
            raAuth = window.firebaseAuth;
            raDb = window.firebaseFirestore;
            clearInterval(interval);
            initRequestApprovalsPage();
        } else if (attempts >= maxAttempts) {
            clearInterval(interval);
            raShowToast('Failed to initialize Firebase. Please refresh.', true);
        }
    }, 100);
});

function initRequestApprovalsPage() {
    window.onAuthStateChanged(raAuth, async (user) => {
        if (!user) {
            window.location.href = 'index.html';
            return;
        }
        raCurrentUser = user;
        raCurrentUserId = user.uid;
        raCurrentUserEmail = user.email || '';
        raSetupUserInfo(user);
        raSetupEventListeners();
        await raLoadUserCompany(user.uid);
        if (!raCompanyId) {
            // Hide loading state if company ID is missing
            const loadingEl = document.getElementById('requestsLoading');
            if (loadingEl) loadingEl.style.display = 'none';
            const emptyEl = document.getElementById('requestsEmpty');
            if (emptyEl) {
                emptyEl.innerHTML = `
                    <div class="reports-empty-icon" aria-hidden="true">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                            <circle cx="12" cy="12" r="10"/>
                            <line x1="12" y1="8" x2="12" y2="12"/>
                            <line x1="12" y1="16" x2="12.01" y2="16"/>
                        </svg>
                    </div>
                    <div class="reports-empty-title">Company Information Missing</div>
                    <div class="reports-empty-subtitle">Your profile is missing company information. Please contact your administrator.</div>
                `;
                emptyEl.hidden = false;
            }
            return;
        }
        await raLoadApprovalRequests();
    });
}

async function raLoadUserCompany(userId) {
    try {
        const { doc, getDoc } = window.firestore;
        const userRef = doc(raDb, 'users', userId);
        const snap = await getDoc(userRef);
        if (!snap.exists()) {
            raShowToast('User profile not found.', true);
            return;
        }
        const data = snap.data();
        raCompanyId = data.companyId || null;
        raCurrentUserRole = data.role || null;
        if (!raCompanyId) {
            raShowToast('Your profile is missing company information.', true);
        }
    } catch (e) {
        console.error('[Request Approvals] Error loading user company', e);
        raShowToast('Error loading profile. Please try again.', true);
    }
}

function raSetupUserInfo(user) {
    const userName = document.getElementById('userName');
    const userEmail = document.getElementById('userEmail');
    const userAvatar = document.getElementById('userAvatar');
    const avatarCircle = userAvatar?.querySelector('.avatar-circle') || document.querySelector('.dropdown-avatar');

    const displayName = user.displayName || (user.email ? user.email.split('@')[0] : 'User');
    const initial = displayName.charAt(0).toUpperCase();

    if (userName) userName.textContent = displayName;
    if (userEmail) userEmail.textContent = user.email || '';
    if (avatarCircle) avatarCircle.textContent = initial;
}

function raSetupEventListeners() {
    // Logout
    const logoutBtn = document.getElementById('logoutButton');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', async () => {
            try {
                await window.signOut(raAuth);
                window.location.href = 'index.html';
            } catch (e) {
                console.error(e);
                raShowToast('Error signing out.', true);
            }
        });
    }

    // User dropdown
    const userAvatarBtn = document.getElementById('userAvatar');
    const userDropdown = document.getElementById('userDropdown');
    if (userAvatarBtn && userDropdown) {
        let isOpen = false;
        userAvatarBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            isOpen = !isOpen;
            if (isOpen) {
                userDropdown.classList.add('show');
            } else {
                userDropdown.classList.remove('show');
            }
        });
        document.addEventListener('click', (e) => {
            if (isOpen && !userAvatarBtn.contains(e.target) && !userDropdown.contains(e.target)) {
                isOpen = false;
                userDropdown.classList.remove('show');
            }
        });
    }

    // Refresh button
    const refreshBtn = document.getElementById('refreshButton');
    if (refreshBtn) {
        refreshBtn.addEventListener('click', async () => {
            // Force refresh - clear cache and reload
            RACacheManager.clearCache();
            await raLoadApprovalRequests(true);
        });
    }

    // Close detail modal
    const closeDetailModal = document.getElementById('closeDetailModal');
    const detailModal = document.getElementById('requestDetailModal');
    if (closeDetailModal && detailModal) {
        closeDetailModal.addEventListener('click', () => {
            detailModal.classList.remove('active');
        });
        detailModal.addEventListener('click', (e) => {
            if (e.target === detailModal) {
                detailModal.classList.remove('active');
            }
        });
    }

    // Decision notes modal
    const closeDecisionModal = document.getElementById('closeDecisionModal');
    const decisionModal = document.getElementById('decisionNotesModal');
    const cancelDecisionBtn = document.getElementById('cancelDecisionBtn');
    const confirmDecisionBtn = document.getElementById('confirmDecisionBtn');
    
    if (closeDecisionModal && decisionModal) {
        closeDecisionModal.addEventListener('click', () => {
            decisionModal.classList.remove('active');
            raPendingRequest = null;
            raPendingActionType = null;
            document.getElementById('decisionNotesInput').value = '';
        });
        decisionModal.addEventListener('click', (e) => {
            if (e.target === decisionModal) {
                decisionModal.classList.remove('active');
                raPendingRequest = null;
                raPendingActionType = null;
                document.getElementById('decisionNotesInput').value = '';
            }
        });
    }

    if (cancelDecisionBtn) {
        cancelDecisionBtn.addEventListener('click', () => {
            decisionModal.classList.remove('active');
            raPendingRequest = null;
            raPendingActionType = null;
            document.getElementById('decisionNotesInput').value = '';
        });
    }

    if (confirmDecisionBtn) {
        confirmDecisionBtn.addEventListener('click', async () => {
            if (!raPendingRequest || !raPendingActionType) return;
            
            const notes = document.getElementById('decisionNotesInput').value.trim();
            decisionModal.classList.remove('active');
            
            if (raPendingActionType === 'approve') {
                await raApproveRequest(raPendingRequest, notes || null);
            } else if (raPendingActionType === 'reject') {
                await raRejectRequest(raPendingRequest, notes || null);
            }
            
            raPendingRequest = null;
            raPendingActionType = null;
            document.getElementById('decisionNotesInput').value = '';
        });
    }
}

async function raFetchApprovalRequests() {
    if (!raCompanyId || !window.firestore) {
        throw new Error('Company ID or Firestore not available');
    }

    const { collection, query, orderBy, getDocs } = window.firestore;
    const requestsRef = collection(raDb, 'companies', raCompanyId, 'inventoryApprovalRequests');
    
    let snapshot;
    let usedOrderBy = false;
    
    try {
        // Try with orderBy for better performance (fetch all, no limit)
        const q = query(requestsRef, orderBy('createdAt', 'desc'));
        snapshot = await getDocs(q);
        usedOrderBy = true;
    } catch (queryError) {
        // If ordering fails (missing index), try without orderBy
        if (queryError.code === 'failed-precondition' || queryError.message?.includes('index')) {
            snapshot = await getDocs(requestsRef);
        } else {
            throw queryError;
        }
    }

    // Process documents efficiently - only extract needed fields
    const requests = [];
    const docSnaps = snapshot.docs;
    
    for (let i = 0; i < docSnaps.length; i++) {
        const docSnap = docSnaps[i];
        const data = docSnap.data();
        
        // Fast date conversion
        let createdAt = data.createdAt;
        if (createdAt?.toDate) {
            createdAt = createdAt.toDate();
        } else if (createdAt?.seconds) {
            createdAt = new Date(createdAt.seconds * 1000);
        } else if (createdAt) {
            createdAt = new Date(createdAt);
        } else {
            createdAt = new Date();
        }
        
        let approvedAt = data.approvedAt;
        if (approvedAt?.toDate) {
            approvedAt = approvedAt.toDate();
        } else if (approvedAt?.seconds) {
            approvedAt = new Date(approvedAt.seconds * 1000);
        } else if (approvedAt) {
            approvedAt = new Date(approvedAt);
        } else {
            approvedAt = null;
        }
        
        const requestData = {
            id: docSnap.id,
            type: data.type,
            productId: data.productId,
            productName: data.productName,
            productSku: data.productSku,
            requestedByUserId: data.requestedByUserId,
            requestedByEmail: data.requestedByEmail,
            requestedByRole: data.requestedByRole,
            status: data.status,
            payload: data.payload,
            createdAt: createdAt,
            approvedByUserId: data.approvedByUserId,
            approvedByEmail: data.approvedByEmail,
            approvedAt: approvedAt,
            decisionNotes: data.decisionNotes
        };
        
        requests.push(requestData);
    }

    // Only sort if we didn't use orderBy
    if (!usedOrderBy && requests.length > 0) {
        requests.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    }

    // Save to cache for next time (convert dates to ISO strings for JSON storage)
    try {
        const cacheData = requests.map(req => ({
            ...req,
            createdAt: req.createdAt.toISOString(),
            approvedAt: req.approvedAt ? req.approvedAt.toISOString() : null
        }));
        RACacheManager.saveToCache(cacheData);
    } catch (e) {
        // Ignore cache errors - data is still loaded
    }

    return requests;
}

async function raLoadApprovalRequests(forceRefresh = false) {
    const loadingEl = document.getElementById('requestsLoading');
    const emptyEl = document.getElementById('requestsEmpty');
    const listEl = document.getElementById('requestsList');

    if (!raCompanyId) {
        // Hide loading if company ID missing
        if (loadingEl) loadingEl.style.display = 'none';
        if (emptyEl) {
            emptyEl.innerHTML = `
                <div class="reports-empty-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                        <circle cx="12" cy="12" r="10"/>
                        <line x1="12" y1="8" x2="12" y2="12"/>
                        <line x1="12" y1="16" x2="12.01" y2="16"/>
                    </svg>
                </div>
                <div class="reports-empty-title">Company Information Missing</div>
                <div class="reports-empty-subtitle">Please refresh the page and try again.</div>
            `;
            emptyEl.hidden = false;
        }
        return;
    }

    // Try to load from cache first (for instant display)
    if (!forceRefresh) {
        const cachedData = RACacheManager.getFromCache();
        if (cachedData && Array.isArray(cachedData)) {
            // Convert date strings back to Date objects
            raRequests = cachedData.map(req => ({
                ...req,
                createdAt: req.createdAt ? new Date(req.createdAt) : new Date(),
                approvedAt: req.approvedAt ? new Date(req.approvedAt) : null
            }));
            raRenderUI();
            if (loadingEl) loadingEl.style.display = 'none';
            
            // Fetch fresh data in background (don't block UI)
            raFetchApprovalRequests()
                .then(requests => {
                    raRequests = requests;
                    raRenderUI();
                })
                .catch(error => {
                    console.error('[Request Approvals] Error fetching fresh data:', error);
                    // Keep showing cached data on error
                });
            return;
        }
    }

    // No cache or force refresh - fetch from Firestore
    if (loadingEl) loadingEl.style.display = 'block';
    if (emptyEl) emptyEl.hidden = true;
    if (listEl) listEl.style.display = 'none';

    try {
        raRequests = await raFetchApprovalRequests();
        raRenderUI();
    } catch (e) {
        console.error('[Request Approvals] Error loading approval requests', e);
        
        // Check if it's a permission error
        let errorMessage = 'Please refresh the page and try again.';
        if (e.code === 'permission-denied' || e.message?.includes('permission') || e.message?.includes('Permission')) {
            errorMessage = 'You do not have permission to view approval requests. Only privileged users (owners/managers) can access this page.';
        } else if (e.message) {
            errorMessage = e.message;
        }
        
        raShowToast('Error loading approval requests: ' + errorMessage, true);
        
        // Show error state
        if (emptyEl) {
            emptyEl.innerHTML = `
                <div class="reports-empty-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                        <circle cx="12" cy="12" r="10"/>
                        <line x1="12" y1="8" x2="12" y2="12"/>
                        <line x1="12" y1="16" x2="12.01" y2="16"/>
                    </svg>
                </div>
                <div class="reports-empty-title">Error Loading Requests</div>
                <div class="reports-empty-subtitle">${errorMessage}</div>
            `;
            emptyEl.hidden = false;
        }
        raRequests = [];
        raRenderUI();
    } finally {
        if (loadingEl) loadingEl.style.display = 'none';
    }
}

function raGetFilteredRequests() {
    if (!raSelectedStatus) {
        return raRequests;
    }
    return raRequests.filter(req => req.status === raSelectedStatus);
}

function raGetPendingRequests() {
    return raRequests.filter(req => req.status === 'pending');
}

function raGetApprovedRequests() {
    return raRequests.filter(req => req.status === 'approved');
}

function raGetRejectedRequests() {
    return raRequests.filter(req => req.status === 'rejected');
}

function raRenderUI() {
    try {
        raRenderStatusFilters();
        raRenderSummaryCards();
        raRenderRequestsList();
        raUpdateHeaderSubtitle();
        raUpdateRequestsCount();
    } catch (renderError) {
        console.error('[Request Approvals] Error rendering UI:', renderError);
        throw renderError;
    }
}

function raRenderStatusFilters() {
    const container = document.getElementById('statusFilters');
    if (!container) return;

    const allCount = raRequests.length;
    const pendingCount = raGetPendingRequests().length;
    const approvedCount = raGetApprovedRequests().length;
    const rejectedCount = raGetRejectedRequests().length;

    const filters = [
        { title: 'All', status: null, count: allCount },
        { title: 'Pending', status: 'pending', count: pendingCount },
        { title: 'Approved', status: 'approved', count: approvedCount },
        { title: 'Rejected', status: 'rejected', count: rejectedCount }
    ];

    container.innerHTML = filters.map(filter => {
        const isActive = raSelectedStatus === filter.status;
        return `
            <button class="chip ${isActive ? 'active' : ''}" 
                    data-status="${filter.status || ''}">
                <span>${filter.title}</span>
                <span class="chip-count">${filter.count}</span>
            </button>
        `;
    }).join('');

    // Add event listeners
    container.querySelectorAll('.chip').forEach(btn => {
        btn.addEventListener('click', () => {
            const status = btn.dataset.status || null;
            raSelectedStatus = status === '' ? null : status;
            raRenderUI();
        });
    });
}

function raRenderSummaryCards() {
    const container = document.getElementById('summaryCards');
    if (!container) return;

    const pendingCount = raGetPendingRequests().length;
    const approvedCount = raGetApprovedRequests().length;
    const rejectedCount = raGetRejectedRequests().length;

    container.innerHTML = `
        <div class="report-card">
            <div class="report-icon" style="background: linear-gradient(135deg, rgba(249, 115, 22, 0.18), rgba(251, 146, 60, 0.12)); color: #f97316;">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <circle cx="12" cy="12" r="10"/>
                    <polyline points="12 6 12 12 16 14"/>
                </svg>
            </div>
            <div class="report-meta">
                <div class="report-title-row">
                    <div class="report-title">Pending Decisions</div>
                </div>
                <div class="report-desc">${pendingCount} request${pendingCount === 1 ? '' : 's'} awaiting your review</div>
            </div>
        </div>
        <div class="report-card">
            <div class="report-icon" style="background: linear-gradient(135deg, rgba(16, 185, 129, 0.18), rgba(52, 211, 153, 0.12)); color: #10b981;">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M9 11l3 3L22 4"/>
                    <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>
                </svg>
            </div>
            <div class="report-meta">
                <div class="report-title-row">
                    <div class="report-title">Approved</div>
                </div>
                <div class="report-desc">${approvedCount} completed approval${approvedCount === 1 ? '' : 's'}</div>
            </div>
        </div>
        <div class="report-card">
            <div class="report-icon" style="background: linear-gradient(135deg, rgba(239, 68, 68, 0.18), rgba(248, 113, 113, 0.12)); color: #ef4444;">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M6 18L18 6M6 6l12 12"/>
                </svg>
            </div>
            <div class="report-meta">
                <div class="report-title-row">
                    <div class="report-title">Rejected</div>
                </div>
                <div class="report-desc">${rejectedCount} declined change${rejectedCount === 1 ? '' : 's'}</div>
            </div>
        </div>
    `;
}

function raRenderRequestsList() {
    const loadingEl = document.getElementById('requestsLoading');
    const emptyEl = document.getElementById('requestsEmpty');
    const listEl = document.getElementById('requestsList');
    
    // Hide loading
    if (loadingEl) loadingEl.style.display = 'none';
    
    const filtered = raGetFilteredRequests();
    
    if (filtered.length === 0) {
        if (emptyEl) {
            emptyEl.hidden = false;
            emptyEl.innerHTML = `
                <div class="reports-empty-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M9 11l3 3L22 4"/>
                        <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>
                    </svg>
                </div>
                <div class="reports-empty-title">No requests found</div>
                <div class="reports-empty-subtitle">Switch filters to review historical approvals or wait for new submissions.</div>
            `;
        }
        if (listEl) listEl.style.display = 'none';
        return;
    }
    
    if (emptyEl) emptyEl.hidden = true;
    if (listEl) listEl.style.display = 'grid';
    
    listEl.innerHTML = filtered.map(request => raRenderRequestCard(request)).join('');
    
    // Add event listeners for cards
    listEl.querySelectorAll('.report-card').forEach(card => {
        const requestId = card.dataset.requestId;
        card.addEventListener('click', (e) => {
            // Don't open detail if clicking action buttons
            if (e.target.closest('.report-actions')) return;
            const request = raRequests.find(r => r.id === requestId);
            if (request) raOpenDetailModal(request);
        });
    });
    
    // Add event listeners for action buttons
    listEl.querySelectorAll('[data-action="approve"]').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const requestId = btn.dataset.requestId;
            const request = raRequests.find(r => r.id === requestId);
            if (request) {
                raPendingRequest = request;
                raPendingActionType = 'approve';
                document.getElementById('decisionNotesInput').value = '';
                document.getElementById('decisionModalTitle').textContent = 'Approve Request';
                document.getElementById('decisionNotesModal').classList.add('active');
            }
        });
    });
    
    listEl.querySelectorAll('[data-action="reject"]').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const requestId = btn.dataset.requestId;
            const request = raRequests.find(r => r.id === requestId);
            if (request) {
                raPendingRequest = request;
                raPendingActionType = 'reject';
                document.getElementById('decisionNotesInput').value = '';
                document.getElementById('decisionModalTitle').textContent = 'Reject Request';
                document.getElementById('decisionNotesModal').classList.add('active');
            }
        });
    });
}

function raRenderRequestCard(request) {
    const typeConfig = raGetTypeConfig(request.type);
    const statusConfig = raGetStatusConfig(request.status);
    const createdAt = request.createdAt ? raFormatDate(request.createdAt) : 'Unknown';
    
    // Get badge style based on status
    let badgeStyle = '';
    if (request.status === 'pending') {
        badgeStyle = 'background: rgba(249, 115, 22, 0.10); border-color: rgba(249, 115, 22, 0.22); color: #f97316;';
    } else if (request.status === 'approved') {
        badgeStyle = 'background: rgba(16, 185, 129, 0.10); border-color: rgba(16, 185, 129, 0.22); color: #10b981;';
    } else if (request.status === 'rejected') {
        badgeStyle = 'background: rgba(239, 68, 68, 0.10); border-color: rgba(239, 68, 68, 0.22); color: #ef4444;';
    }
    
    const actionsHtml = request.status === 'pending' ? `
        <div class="report-actions">
            <button class="report-fav-btn" data-action="reject" data-request-id="${request.id}" title="Reject">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M6 18L18 6M6 6l12 12"/>
                </svg>
            </button>
            <button class="report-fav-btn" data-action="approve" data-request-id="${request.id}" title="Approve" style="background: rgba(16, 185, 129, 0.12); border-color: rgba(16, 185, 129, 0.25); color: #10b981;">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M9 11l3 3L22 4"/>
                    <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>
                </svg>
            </button>
        </div>
    ` : '';
    
    return `
        <div class="report-card" data-request-id="${request.id}">
            <div class="report-icon" style="background: ${typeConfig.bgColor}; color: ${typeConfig.color};">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    ${typeConfig.iconPath}
                </svg>
            </div>
            <div class="report-meta">
                <div class="report-title-row">
                    <div>
                        <div class="report-title">${request.productName || 'Unknown Product'}</div>
                        <div class="report-desc">${request.productSku || 'N/A'} • ${typeConfig.label} • ${createdAt}</div>
                    </div>
                    <span class="badge" style="${badgeStyle}">${request.status.charAt(0).toUpperCase() + request.status.slice(1)}</span>
                </div>
                <div class="report-desc" style="margin-top: 8px;">Requested by ${request.requestedByEmail || 'Unknown'}</div>
            </div>
            ${actionsHtml}
        </div>
    `;
}

function raGetTypeConfig(type) {
    const configs = {
        'receive': {
            label: 'Receive',
            iconPath: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
            color: '#3b82f6',
            bgColor: 'rgba(59, 130, 246, 0.15)'
        },
        'adjustment': {
            label: 'Adjustment',
            iconPath: '<path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>',
            color: '#8b5cf6',
            bgColor: 'rgba(139, 92, 246, 0.15)'
        },
        'delete': {
            label: 'Delete',
            iconPath: '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
            color: '#ef4444',
            bgColor: 'rgba(239, 68, 68, 0.15)'
        },
        'edit': {
            label: 'Edit',
            iconPath: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>',
            color: '#f97316',
            bgColor: 'rgba(249, 115, 22, 0.15)'
        }
    };
    return configs[type] || {
        label: type || 'Unknown',
        iconPath: '<circle cx="12" cy="12" r="10"/>',
        color: '#6b7280',
        bgColor: 'rgba(107, 114, 128, 0.15)'
    };
}

function raGetStatusConfig(status) {
    const configs = {
        'pending': { color: '#f97316', bgColor: 'rgba(249, 115, 22, 0.12)' },
        'approved': { color: '#10b981', bgColor: 'rgba(16, 185, 129, 0.12)' },
        'rejected': { color: '#ef4444', bgColor: 'rgba(239, 68, 68, 0.12)' },
        'cancelled': { color: '#6b7280', bgColor: 'rgba(107, 114, 128, 0.12)' }
    };
    return configs[status] || { color: '#6b7280', bgColor: 'rgba(107, 114, 128, 0.12)' };
}

function raUpdateHeaderSubtitle() {
    const subtitleEl = document.getElementById('headerSubtitle');
    if (!subtitleEl) return;
    
    const pendingCount = raGetPendingRequests().length;
    if (pendingCount === 0) {
        if (raRequests.length === 0) {
            subtitleEl.textContent = 'No approvals yet. Requests will appear here for review.';
        } else {
            subtitleEl.textContent = 'All requests reviewed. Check history or wait for new submissions.';
        }
    } else {
        subtitleEl.textContent = `${pendingCount} request${pendingCount === 1 ? '' : 's'} awaiting your review.`;
    }
}

function raUpdateRequestsCount() {
    const countEl = document.getElementById('requestsCount');
    if (!countEl) return;
    
    const filtered = raGetFilteredRequests();
    const total = raRequests.length;
    
    if (filtered.length === total) {
        countEl.textContent = `${total} request${total === 1 ? '' : 's'} total`;
    } else {
        countEl.textContent = `${filtered.length} of ${total} request${total === 1 ? '' : 's'}`;
    }
}

async function raOpenDetailModal(request) {
    const modal = document.getElementById('requestDetailModal');
    const body = document.getElementById('detailModalBody');
    if (!modal || !body) return;
    
    const typeConfig = raGetTypeConfig(request.type);
    const statusConfig = raGetStatusConfig(request.status);
    const createdAt = request.createdAt ? raFormatDate(request.createdAt) : 'Unknown';
    const approvedAt = request.approvedAt ? raFormatDate(request.approvedAt) : null;
    
    // Fetch product data to get image
    let productImage = null;
    let productColor = null;
    let productSymbol = null;
    
    if (request.productId && raCompanyId && window.firestore) {
        try {
            const { doc, getDoc } = window.firestore;
            const productRef = doc(raDb, 'companies', raCompanyId, 'products', request.productId);
            const productSnap = await getDoc(productRef);
            
            if (productSnap.exists()) {
                const productData = productSnap.data();
                productImage = productData.imageBase64 || null;
                productColor = productData.color || null;
                productSymbol = productData.symbol || '📦';
            }
        } catch (e) {
            console.error('[Request Approvals] Error fetching product image:', e);
        }
    }
    
    // Generate image HTML
    let imageHtml = '';
    if (productImage) {
        imageHtml = `
            <div class="ra-detail-image-section">
                <div class="ra-detail-image-container">
                    <img src="data:image/png;base64,${productImage}" alt="${request.productName || 'Product'}" class="ra-detail-image">
                </div>
            </div>
        `;
    } else {
        imageHtml = `
            <div class="ra-detail-image-section">
                <div class="ra-detail-image-container ra-detail-image-placeholder" style="background: ${productColor ? `${productColor}20` : 'rgba(99, 102, 241, 0.1)'};">
                    <span class="ra-detail-image-symbol">${productSymbol}</span>
                </div>
            </div>
        `;
    }
    
    let payloadHtml = '';
    if (request.payload) {
        if (request.payload.before && request.payload.after) {
            // Edit type - show before/after comparison
            const before = request.payload.before;
            const after = request.payload.after;
            const changedFields = Object.keys(after).filter(key => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
            
            payloadHtml = `
                <div class="ra-detail-section">
                    <div class="ra-detail-section-title">Changes</div>
                    <div class="ra-detail-changes">
                        ${changedFields.map(field => `
                            <div class="ra-detail-change-row">
                                <div class="ra-detail-change-field">${field}</div>
                                <div class="ra-detail-change-values">
                                    <div class="ra-detail-change-old">${JSON.stringify(before[field] || 'N/A')}</div>
                                    <div class="ra-detail-change-arrow">→</div>
                                    <div class="ra-detail-change-new">${JSON.stringify(after[field] || 'N/A')}</div>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>
            `;
        } else {
            // Other types - show payload as key-value pairs
            payloadHtml = `
                <div class="ra-detail-section">
                    <div class="ra-detail-section-title">Details</div>
                    <div class="ra-detail-payload">
                        ${Object.entries(request.payload).map(([key, value]) => `
                            <div class="ra-detail-payload-item">
                                <div class="ra-detail-payload-key">${key}</div>
                                <div class="ra-detail-payload-value">${typeof value === 'object' ? JSON.stringify(value) : value}</div>
                            </div>
                        `).join('')}
                    </div>
                </div>
            `;
        }
    }
    
    body.innerHTML = `
        <div class="ra-detail-header-card">
            <div class="ra-detail-header-icon" style="background: ${typeConfig.bgColor}; color: ${typeConfig.color};">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    ${typeConfig.iconPath}
                </svg>
            </div>
            <div class="ra-detail-header-info">
                <div class="ra-detail-header-name">${request.productName || 'Unknown Product'}</div>
                <div class="ra-detail-header-sku">SKU: ${request.productSku || 'N/A'}</div>
            </div>
            <div class="ra-detail-header-status" style="background: ${statusConfig.bgColor}; color: ${statusConfig.color};">
                ${request.status.charAt(0).toUpperCase() + request.status.slice(1)}
            </div>
        </div>
        
        ${imageHtml}
        
        <div class="ra-detail-section">
            <div class="ra-detail-section-title">Requester Information</div>
            <div class="ra-detail-info-grid">
                <div class="ra-detail-info-item">
                    <div class="ra-detail-info-label">Email</div>
                    <div class="ra-detail-info-value">${request.requestedByEmail || 'N/A'}</div>
                </div>
                <div class="ra-detail-info-item">
                    <div class="ra-detail-info-label">Role</div>
                    <div class="ra-detail-info-value">${request.requestedByRole || 'N/A'}</div>
                </div>
            </div>
        </div>
        
        <div class="ra-detail-section">
            <div class="ra-detail-section-title">Request Information</div>
            <div class="ra-detail-info-grid">
                <div class="ra-detail-info-item">
                    <div class="ra-detail-info-label">Type</div>
                    <div class="ra-detail-info-value">${typeConfig.label}</div>
                </div>
                <div class="ra-detail-info-item">
                    <div class="ra-detail-info-label">Created At</div>
                    <div class="ra-detail-info-value">${createdAt}</div>
                </div>
            </div>
        </div>
        
        ${payloadHtml}
        
        ${request.status !== 'pending' ? `
            <div class="ra-detail-section">
                <div class="ra-detail-section-title">Decision Information</div>
                <div class="ra-detail-info-grid">
                    <div class="ra-detail-info-item">
                        <div class="ra-detail-info-label">Reviewed By</div>
                        <div class="ra-detail-info-value">${request.approvedByEmail || 'N/A'}</div>
                    </div>
                    <div class="ra-detail-info-item">
                        <div class="ra-detail-info-label">Decision Date</div>
                        <div class="ra-detail-info-value">${approvedAt || 'N/A'}</div>
                    </div>
                    ${request.decisionNotes ? `
                        <div class="ra-detail-info-item ra-detail-info-item-full">
                            <div class="ra-detail-info-label">Notes</div>
                            <div class="ra-detail-info-value">${request.decisionNotes}</div>
                        </div>
                    ` : ''}
                </div>
            </div>
        ` : ''}
    `;
    
    modal.classList.add('active');
}

async function raApproveRequest(request, notes) {
    if (!raCompanyId || !window.firestore) {
        raShowToast('Company is not set. Please reload.', true);
        return;
    }
    
    raShowLoading(true);
    try {
        const { doc, updateDoc, Timestamp, getDoc } = window.firestore;
        const requestRef = doc(raDb, 'companies', raCompanyId, 'inventoryApprovalRequests', request.id);
        
        // Update request status
        await updateDoc(requestRef, {
            status: 'approved',
            approvedByUserId: raCurrentUserId,
            approvedByEmail: raCurrentUserEmail,
            approvedAt: Timestamp.now(),
            decisionNotes: notes || null
        });
        
        // Process the approval - update product data if applicable
        await raProcessApprovedRequest(request);
        
        raShowToast('Request approved successfully.');
        RACacheManager.clearCache(); // Clear cache after approval
        await raLoadApprovalRequests();
    } catch (e) {
        console.error('[Request Approvals] Error approving request', e);
        raShowToast('Failed to approve request.', true);
    } finally {
        raShowLoading(false);
    }
}

async function raRejectRequest(request, notes) {
    if (!raCompanyId || !window.firestore) {
        raShowToast('Company is not set. Please reload.', true);
        return;
    }
    
    raShowLoading(true);
    try {
        const { doc, updateDoc, Timestamp } = window.firestore;
        const requestRef = doc(raDb, 'companies', raCompanyId, 'inventoryApprovalRequests', request.id);
        
        await updateDoc(requestRef, {
            status: 'rejected',
            approvedByUserId: raCurrentUserId,
            approvedByEmail: raCurrentUserEmail,
            approvedAt: Timestamp.now(),
            decisionNotes: notes || null
        });
        
        raShowToast('Request rejected.');
        RACacheManager.clearCache(); // Clear cache after rejection
        await raLoadApprovalRequests();
    } catch (e) {
        console.error('[Request Approvals] Error rejecting request', e);
        raShowToast('Failed to reject request.', true);
    } finally {
        raShowLoading(false);
    }
}

async function raProcessApprovedRequest(request) {
    if (!raCompanyId || !window.firestore) return;
    
    try {
        const { doc, updateDoc, getDoc, collection, addDoc, Timestamp, deleteDoc } = window.firestore;
        
        if (request.type === 'edit' && request.payload && request.payload.after) {
            // Update product with new values
            const productRef = doc(raDb, 'companies', raCompanyId, 'products', request.productId);
            const productSnap = await getDoc(productRef);
            
            if (productSnap.exists()) {
                const updates = { updatedAt: Timestamp.now() };
                const after = request.payload.after;
                
                // Update fields from payload
                Object.keys(after).forEach(key => {
                    updates[key] = after[key];
                });
                
                await updateDoc(productRef, updates);
            }
        } else if (request.type === 'adjustment' && request.payload) {
            // Update stock level
            const productRef = doc(raDb, 'companies', raCompanyId, 'products', request.productId);
            const productSnap = await getDoc(productRef);
            
            if (productSnap.exists()) {
                await updateDoc(productRef, {
                    currentStock: request.payload.newStock || 0,
                    updatedAt: Timestamp.now()
                });
                
                // Create inventory transaction
                const transactionsRef = collection(raDb, 'companies', raCompanyId, 'inventoryTransactions');
                await addDoc(transactionsRef, {
                    transactionType: 'adjustment',
                    productId: request.productId,
                    productName: request.productName,
                    productSku: request.productSku,
                    quantityChange: (request.payload.newStock || 0) - (request.payload.previousStock || 0),
                    previousStock: request.payload.previousStock || 0,
                    newStock: request.payload.newStock || 0,
                    reason: request.payload.reason || 'Stock adjustment',
                    performedBy: raCurrentUserEmail,
                    timestamp: Timestamp.now(),
                    createdAt: Timestamp.now()
                });
            }
        } else if (request.type === 'delete') {
            // Delete product
            const productRef = doc(raDb, 'companies', raCompanyId, 'products', request.productId);
            const productSnap = await getDoc(productRef);
            
            if (productSnap.exists()) {
                await deleteDoc(productRef);
            }
        } else if (request.type === 'receive' && request.payload) {
            // Process receiving (similar to inventory receive logic)
            const productRef = doc(raDb, 'companies', raCompanyId, 'products', request.productId);
            const productSnap = await getDoc(productRef);
            
            if (productSnap.exists()) {
                const productData = productSnap.data();
                const currentStock = productData.currentStock || 0;
                const receivedQty = request.payload.quantity || 0;
                const newStock = currentStock + receivedQty;
                
                await updateDoc(productRef, {
                    currentStock: newStock,
                    updatedAt: Timestamp.now()
                });
                
                // Create inventory transaction
                const transactionsRef = collection(raDb, 'companies', raCompanyId, 'inventoryTransactions');
                await addDoc(transactionsRef, {
                    transactionType: 'receive',
                    productId: request.productId,
                    productName: request.productName,
                    productSku: request.productSku,
                    quantity: receivedQty,
                    previousStock: currentStock,
                    newStock: newStock,
                    costPrice: request.payload.costPrice || null,
                    performedBy: raCurrentUserEmail,
                    timestamp: Timestamp.now(),
                    createdAt: Timestamp.now()
                });
            }
        }
    } catch (e) {
        console.error('[Request Approvals] Error processing approved request', e);
        throw e; // Re-throw to be caught by caller
    }
}

function raFormatDate(date) {
    if (!date) return 'Unknown';
    const d = date instanceof Date ? date : new Date(date);
    return d.toLocaleString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

function raShowToast(message, isError = false) {
    const el = document.getElementById('raToast');
    if (!el) return;
    el.textContent = message;
    el.classList.toggle('error', !!isError);
    el.classList.add('show');
    setTimeout(() => {
        el.classList.remove('show');
    }, 3000);
}

function raShowLoading(show) {
    const el = document.getElementById('raLoadingOverlay');
    if (!el) return;
    el.classList.toggle('active', !!show);
}

