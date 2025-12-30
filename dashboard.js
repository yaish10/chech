// Currency conversion rate
const USD_TO_MVR = 16;
// EUR cash is converted directly to MVR using ×16.
const EUR_TO_MVR = 16;
let currentCurrency = 'MVR';
let salesChart = null;
let revenueChart = null;
let ordersChart = null;
let performanceChart = null;

// Data cache
let dashboardData = {
    registerReceipts: [],
    expenses: [],
    products: [],
    ownerWithdrawals: [],
    completedPayrollTransfers: [],
    sales: [],
    registers: [],
    inventoryApprovalRequests: [],
    salesApprovalRequests: [],
    // Optional fast KPI summaries (used when full reads time out)
    registerReceiptsSummary: null,
    expensesSummary: null
};

// Cache Manager
const CacheManager = {
    CACHE_PREFIX: 'dashboard_cache_',
    CACHE_TIMESTAMP_PREFIX: 'dashboard_timestamp_',
    CACHE_DURATION: 5 * 60 * 1000, // 5 minutes cache duration
    
    // Get cache key for a collection (includes companyId to avoid conflicts)
    getCacheKey(collectionName) {
        const companyId = currentCompanyId || 'default';
        return `${this.CACHE_PREFIX}${companyId}_${collectionName}`;
    },
    
    // Get timestamp key for a collection (includes companyId to avoid conflicts)
    getTimestampKey(collectionName) {
        const companyId = currentCompanyId || 'default';
        return `${this.CACHE_TIMESTAMP_PREFIX}${companyId}_${collectionName}`;
    },
    
    // Save data to cache
    saveToCache(collectionName, data) {
        const cacheKey = this.getCacheKey(collectionName);
        const timestampKey = this.getTimestampKey(collectionName);
        const timestamp = Date.now();

        const tryWrite = () => {
            const json = JSON.stringify(data);
            localStorage.setItem(cacheKey, json);
            localStorage.setItem(timestampKey, timestamp.toString());
            return json.length;
        };

        try {
            const bytes = tryWrite();
            if (DEBUG.verbose) {
                DEBUG.log(`Cached ${collectionName}`, 'info', {
                    itemCount: Array.isArray(data) ? data.length : 'object',
                    approxBytes: bytes,
                    timestamp: new Date(timestamp).toISOString()
                });
            }
        } catch (error) {
            // Storage quota exceeded is common when caching large collections (e.g. sales with items).
            // Strategy: clear existing dashboard cache and retry once; if still failing, skip caching.
            const isQuota =
                error?.name === 'QuotaExceededError' ||
                (typeof error?.message === 'string' && error.message.toLowerCase().includes('quota'));

            if (isQuota) {
                try {
                    this.clearAllCache();
                    tryWrite();
                    if (DEBUG.verbose) {
                        DEBUG.log(`Cache recovered after eviction for ${collectionName}`, 'warning');
                    }
                    return;
                } catch (retryError) {
                    DEBUG.log(`Skipping cache for ${collectionName} (still too large)`, 'warning', {
                        error: retryError?.message || String(retryError)
                    });
                    return;
                }
            }

            DEBUG.error(`Error saving cache for ${collectionName}`, error);
        }
    },
    
    // Get cache info (timestamp + age + expiry) without parsing the data
    getCacheInfo(collectionName) {
        try {
            const timestampKey = this.getTimestampKey(collectionName);
            const cachedTimestamp = localStorage.getItem(timestampKey);
            if (!cachedTimestamp) return null;
            const timestamp = parseInt(cachedTimestamp);
            const ageMs = Date.now() - timestamp;
            return {
                timestamp,
                ageMs,
                isExpired: ageMs > this.CACHE_DURATION
            };
        } catch (e) {
            return null;
        }
    },

    // Get data from cache
    // options:
    // - allowStale: if true, return cached data even if cache is older than CACHE_DURATION
    getFromCache(collectionName, { allowStale = false } = {}) {
        try {
            const cacheKey = this.getCacheKey(collectionName);
            const timestampKey = this.getTimestampKey(collectionName);
            
            const cachedData = localStorage.getItem(cacheKey);
            const cachedTimestamp = localStorage.getItem(timestampKey);
            
            if (!cachedData || !cachedTimestamp) {
                return null;
            }
            
            const timestamp = parseInt(cachedTimestamp);
            const age = Date.now() - timestamp;
            
            // Check if cache is too old
            if (age > this.CACHE_DURATION && !allowStale) {
                if (DEBUG.verbose) {
                    DEBUG.log(`Cache expired for ${collectionName}`, 'info', { 
                        age: Math.round(age / 1000) + 's',
                        maxAge: Math.round(this.CACHE_DURATION / 1000) + 's'
                    });
                }
                return null;
            }
            
            const data = JSON.parse(cachedData);
            if (DEBUG.verbose) {
                DEBUG.log(`Using cached ${collectionName}${age > this.CACHE_DURATION ? ' (stale)' : ''}`, 'info', { 
                    itemCount: Array.isArray(data) ? data.length : 'object',
                    age: Math.round(age / 1000) + 's'
                });
            }
            return data;
        } catch (error) {
            DEBUG.error(`Error reading cache for ${collectionName}`, error);
            return null;
        }
    },
    
    // Get cache timestamp
    getCacheTimestamp(collectionName) {
        try {
            const timestampKey = this.getTimestampKey(collectionName);
            const timestamp = localStorage.getItem(timestampKey);
            return timestamp ? parseInt(timestamp) : null;
        } catch (error) {
            return null;
        }
    },
    
    // Check if collection has changes in database
    async hasChanges(collectionName, collectionPath, queryFn = null) {
        try {
            const cachedTimestamp = this.getCacheTimestamp(collectionName);
            
            if (!cachedTimestamp) {
                // No cache, so we need to load
                return true;
            }
            
            if (!window.firestore || !db || !currentCompanyId) {
                return true;
            }
            
            const { collection, query, where, orderBy, limit, getDocs, Timestamp } = window.firestore;
            
            // Check for documents modified after cache timestamp
            const cacheDate = new Date(cachedTimestamp);
            const cacheTimestamp = Timestamp.fromDate(cacheDate);
            
            // Build query to check for changes
            let changeQuery;
            if (queryFn) {
                // Use custom query function if provided
                changeQuery = queryFn(collection(db, 'companies', currentCompanyId, collectionPath), cacheTimestamp);
            } else {
                // Default: check createdAt field
                const colRef = collection(db, 'companies', currentCompanyId, collectionPath);
                changeQuery = query(
                    colRef,
                    where('createdAt', '>', cacheTimestamp),
                    limit(1)
                );
            }
            
            const snapshot = await getDocs(changeQuery);
            const hasChanges = !snapshot.empty;
            
            if (DEBUG.verbose) {
                DEBUG.log(`Checked changes for ${collectionName}`, 'info', { 
                    hasChanges,
                    cachedTimestamp: new Date(cachedTimestamp).toISOString()
                });
            }
            
            return hasChanges;
        } catch (error) {
            DEBUG.error(`Error checking changes for ${collectionName}`, error);
            // On error, assume there are changes to be safe
            return true;
        }
    },
    
    // Clear cache for a specific collection
    clearCache(collectionName) {
        try {
            const cacheKey = this.getCacheKey(collectionName);
            const timestampKey = this.getTimestampKey(collectionName);
            localStorage.removeItem(cacheKey);
            localStorage.removeItem(timestampKey);
            if (DEBUG.verbose) {
                DEBUG.log(`Cleared cache for ${collectionName}`, 'info');
            }
        } catch (error) {
            DEBUG.error(`Error clearing cache for ${collectionName}`, error);
        }
    },
    
    // Clear all cache
    clearAllCache() {
        try {
            const keys = Object.keys(localStorage);
            keys.forEach(key => {
                if (key.startsWith(this.CACHE_PREFIX) || key.startsWith(this.CACHE_TIMESTAMP_PREFIX)) {
                    localStorage.removeItem(key);
                }
            });
            if (DEBUG.verbose) {
                DEBUG.log('Cleared all dashboard cache', 'info');
            }
        } catch (error) {
            DEBUG.error('Error clearing all cache', error);
        }
    }
};

// Debug markers to confirm dashboard.js is actually loaded (check in Chrome Console)
window.__dashboardJsLoadedAt = new Date().toISOString();
window.__dashboardDebug = window.__dashboardDebug || {};
window.__dashboardNoCacheClearedOnce = window.__dashboardNoCacheClearedOnce || false;

// In-memory memoization for salesData to avoid repeated Firestore reads during one dashboard render
let __salesDataMemo = {
    promise: null,
    value: null,
    fetchedAt: 0
};

// Debug System
const DEBUG = {
    enabled: false,
    verbose: false, // Set to true for detailed logging
    logs: [],
    errors: [],
    performance: {},
    data: {},
    
    log(message, type = 'info', data = null, forceLog = false) {
        // Only log to console if verbose mode is enabled, or if it's an error/warning, or if forced
        // SUCCESS logs are now also hidden unless verbose mode is on
        const shouldLog = this.verbose || forceLog || type === 'error' || type === 'warning';
        
        const logEntry = {
            timestamp: new Date().toISOString(),
            message,
            type,
            data
        };
        
        this.logs.push(logEntry);
        
        // Keep only last 100 logs
        if (this.logs.length > 100) {
            this.logs.shift();
        }
        
        // Console logging (only if shouldLog is true)
        if (shouldLog) {
            const consoleMethod = type === 'error' ? 'error' : type === 'warning' ? 'warn' : 'log';
            console[consoleMethod](`[DEBUG ${type.toUpperCase()}]`, message, data || '');
        }
        
        // Update debug panel if enabled
        if (this.enabled) {
            this.updateLogsPanel();
        }
    },
    
    error(message, error) {
        const errorEntry = {
            timestamp: new Date().toISOString(),
            message,
            error: error?.message || error,
            stack: error?.stack,
            details: error
        };
        
        this.errors.push(errorEntry);
        
        // Keep only last 50 errors
        if (this.errors.length > 50) {
            this.errors.shift();
        }
        
        console.error('[DEBUG ERROR]', message, error);
        
        if (this.enabled) {
            this.updateErrorsPanel();
        }
    },
    
    performanceStart(label) {
        this.performance[label] = {
            start: performance.now(),
            label
        };
    },
    
    performanceEnd(label) {
        if (this.performance[label]) {
            const duration = performance.now() - this.performance[label].start;
            this.performance[label].duration = duration;
            this.log(`Performance: ${label} took ${duration.toFixed(2)}ms`, 'info');
            
            if (this.enabled) {
                this.updatePerformancePanel();
            }
        }
    },
    
    setData(key, value) {
        this.data[key] = value;
        this.log(`Data updated: ${key}`, 'info', value);
        
        if (this.enabled) {
            this.updateDataPanel();
        }
    },
    
    updateLogsPanel() {
        const container = document.getElementById('debugLogsContainer');
        if (!container) return;
        
        container.innerHTML = this.logs.slice(-50).reverse().map(log => `
            <div class="debug-log-entry ${log.type}">
                <span class="debug-log-time">${new Date(log.timestamp).toLocaleTimeString()}</span>
                <strong>[${log.type.toUpperCase()}]</strong> ${log.message}
                ${log.data ? `<pre style="margin-top: 4px; font-size: 10px;">${JSON.stringify(log.data, null, 2)}</pre>` : ''}
            </div>
        `).join('');
        
        container.scrollTop = container.scrollHeight;
    },
    
    updateDataPanel() {
        const container = document.getElementById('debugDataContainer');
        if (!container) return;
        
        container.innerHTML = Object.entries(this.data).map(([key, value]) => `
            <div class="debug-data-section">
                <h4>${key}</h4>
                <div class="debug-data-json">${JSON.stringify(value, null, 2)}</div>
            </div>
        `).join('');
    },
    
    updatePerformancePanel() {
        const container = document.getElementById('debugPerformanceContainer');
        if (!container) return;
        
        const items = Object.values(this.performance)
            .filter(p => p.duration !== undefined)
            .sort((a, b) => b.duration - a.duration);
        
        container.innerHTML = items.map(item => `
            <div class="debug-performance-item">
                <span class="debug-performance-label">${item.label}</span>
                <span class="debug-performance-value">${item.duration.toFixed(2)}ms</span>
            </div>
        `).join('');
    },
    
    updateErrorsPanel() {
        const container = document.getElementById('debugErrorsContainer');
        if (!container) return;
        
        container.innerHTML = this.errors.slice(-20).reverse().map(err => `
            <div class="debug-error-entry">
                <div class="debug-error-message">${err.message}</div>
                <div style="font-size: 11px; color: var(--text-secondary); margin-top: 4px;">
                    ${new Date(err.timestamp).toLocaleString()}
                </div>
                ${err.error ? `<div style="margin-top: 8px; color: var(--text-secondary);">${err.error}</div>` : ''}
                ${err.stack ? `<div class="debug-error-stack">${err.stack}</div>` : ''}
            </div>
        `).join('');
    },
    
    clear() {
        this.logs = [];
        this.errors = [];
        this.performance = {};
        this.log('Debug logs cleared', 'info');
        this.updateLogsPanel();
        this.updateErrorsPanel();
    },
    
    export() {
        const exportData = {
            timestamp: new Date().toISOString(),
            logs: this.logs,
            errors: this.errors,
            performance: this.performance,
            data: this.data
        };
        
        const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `debug-export-${Date.now()}.json`;
        a.click();
        URL.revokeObjectURL(url);
        
        this.log('Debug data exported', 'success');
    }
};

// Wait for Firebase to be initialized
let auth, db, currentCompanyId = null;
const initFirebase = setInterval(() => {
    if (window.firebaseAuth && window.firebaseFirestore && window.onAuthStateChanged) {
        auth = window.firebaseAuth;
        db = window.firebaseFirestore;
        clearInterval(initFirebase);
        setupDashboard();
    }
}, 100);

function setupDashboard() {
    if (DEBUG.verbose) {
        DEBUG.log('Setting up dashboard', 'info');
    }
    DEBUG.performanceStart('dashboard-setup');
    
    // Setup debug panel
    setupDebugPanel();
    
    // Check authentication state
    window.onAuthStateChanged(auth, async (user) => {
        if (user) {
            if (DEBUG.verbose) {
                DEBUG.log('User authenticated', 'success', { uid: user.uid, email: user.email });
            }
            
            // Fetch user profile from Firestore to get companyId
            try {
                const { collection, doc, getDoc } = window.firestore;
                const userDocRef = doc(db, 'users', user.uid);
                const userDocSnap = await getDoc(userDocRef);
                
                if (userDocSnap.exists()) {
                    const userData = userDocSnap.data();
                    currentCompanyId = userData.companyId;
                    
                    if (DEBUG.verbose) {
                        DEBUG.log('User profile loaded', 'success', {
                            companyId: currentCompanyId,
                            role: userData.role,
                            email: userData.email
                        });
                    }
                    
                    if (!currentCompanyId) {
                        DEBUG.error('User profile missing companyId', new Error('User profile does not have companyId field'));
                        alert('Error: Your user profile is missing company information. Please contact an administrator.');
                        return;
                    }
                } else {
                    DEBUG.error('User profile not found', new Error('User document does not exist in Firestore'));
                    alert('Error: Your user profile was not found. Please contact an administrator.');
                    return;
                }
            } catch (error) {
                DEBUG.error('Error loading user profile', error);
                console.error('Error loading user profile:', error);
                alert('Error loading user profile. Please try again.');
                return;
            }
            
            displayUserInfo(user);
            await initializeDashboard();
        } else {
            DEBUG.log('User not authenticated, redirecting to login', 'warning');
            window.location.href = 'index.html';
        }
    });
    
    DEBUG.performanceEnd('dashboard-setup');
    
    // Logout button handler
    const logoutButton = document.getElementById('logoutButton');
    if (logoutButton) {
        logoutButton.addEventListener('click', async () => {
            try {
                await window.signOut(auth);
                window.location.href = 'index.html';
            } catch (error) {
                DEBUG.error('Error signing out', error);
                alert('Error signing out. Please try again.');
            }
        });
    }

    // Currency selector
    const currencySelect = document.getElementById('currencySelect');
    if (currencySelect) {
        currencySelect.addEventListener('change', (e) => {
            currentCurrency = e.target.value;
            updateAllCurrency();
            // Update all charts when currency changes
            const activePeriod = document.querySelector('.chart-btn.active')?.dataset.period || 'daily';
            updateChart(activePeriod);
            updateRevenueChart();
            updateOrdersChart();
            updatePerformanceChart();
        });
    }

    // Refresh button with loading state
    const refreshButton = document.getElementById('refreshButton');
    if (refreshButton) {
        refreshButton.addEventListener('click', async () => {
            refreshButton.disabled = true;
            refreshButton.style.opacity = '0.5';
            refreshButton.style.transform = 'rotate(180deg)';
            
            await initializeDashboard();
            
            setTimeout(() => {
                refreshButton.disabled = false;
                refreshButton.style.opacity = '1';
                refreshButton.style.transform = 'rotate(0deg)';
            }, 500);
        });
    }

    // Export Actual Revenue PDF button
    const exportActualRevenuePdfBtn = document.getElementById('exportActualRevenuePdfBtn');
    if (exportActualRevenuePdfBtn) {
        exportActualRevenuePdfBtn.addEventListener('click', async (e) => {
            e.preventDefault();
            e.stopPropagation();
            console.log('Export PDF button clicked');
            try {
                // Wait a bit to ensure ReportExport is loaded
                if (!window.ReportExport) {
                    console.log('Waiting for ReportExport to load...');
                    await new Promise(resolve => setTimeout(resolve, 200));
                }
                
                if (!window.ReportExport) {
                    console.error('ReportExport still not available');
                    alert('Export functionality not loaded. Please refresh the page.');
                    return;
                }
                
                console.log('ReportExport found, calling exportActualRevenuePDF');
                if (typeof exportActualRevenuePDF === 'function') {
                    exportActualRevenuePDF();
                } else {
                    console.error('exportActualRevenuePDF function not found');
                    alert('Export function not available. Please refresh the page.');
                }
            } catch (error) {
                console.error('Error exporting PDF:', error);
                alert('Error exporting PDF: ' + error.message);
            }
        });
    } else {
        console.warn('Export PDF button not found in DOM');
    }

    // Chart period buttons
    document.querySelectorAll('.chart-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.chart-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            const period = btn.dataset.period;
            updateChart(period);
        });
    });

    // User dropdown toggle
    setupUserDropdown();

    // Notification button
    setupNotificationButton();

    // Sidebar navigation
    setupSidebarNavigation();

    // Mobile sidebar toggle (if needed)
    setupMobileSidebar();

    // Keyboard shortcuts
    setupKeyboardShortcuts();

    // Window resize handler
    setupResizeHandler();
}

// Setup keyboard shortcuts
function setupKeyboardShortcuts() {
    document.addEventListener('keydown', (e) => {
        // Ctrl/Cmd + R: Refresh (prevent default and use our refresh)
        if ((e.ctrlKey || e.metaKey) && e.key === 'r') {
            e.preventDefault();
            const refreshButton = document.getElementById('refreshButton');
            if (refreshButton) {
                refreshButton.click();
            }
        }

        // Ctrl/Cmd + Shift + D: Toggle debug panel
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'D') {
            e.preventDefault();
            const debugToggle = document.getElementById('debugToggle');
            if (debugToggle) {
                debugToggle.click();
            }
        }

        // Escape: Close modals/dropdowns
        if (e.key === 'Escape') {
            const userDropdown = document.getElementById('userDropdown');
            if (userDropdown && userDropdown.style.visibility === 'visible') {
                userDropdown.style.opacity = '0';
                userDropdown.style.visibility = 'hidden';
                userDropdown.style.transform = 'translateY(-10px)';
            }
        }
    });
}

// Setup window resize handler
function setupResizeHandler() {
    let resizeTimeout;
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimeout);
        resizeTimeout = setTimeout(() => {
            // Recalculate chart sizes on resize
            if (salesChart) {
                salesChart.resize();
            }
            if (revenueChart) {
                revenueChart.resize();
            }
            if (ordersChart) {
                ordersChart.resize();
            }
            if (performanceChart) {
                performanceChart.resize();
            }
        }, 250);
    });
}

// Setup user dropdown functionality
function setupUserDropdown() {
    const userAvatar = document.getElementById('userAvatar');
    const userDropdown = document.getElementById('userDropdown');
    const userMenu = document.querySelector('.user-menu');

    if (userAvatar && userDropdown) {
        let isOpen = false;

        // Toggle dropdown on avatar click
        userAvatar.addEventListener('click', (e) => {
            e.stopPropagation();
            isOpen = !isOpen;
            if (isOpen) {
                userDropdown.classList.add('show');
            } else {
                userDropdown.classList.remove('show');
            }
        });

        // Close dropdown when clicking outside
        document.addEventListener('click', (e) => {
            if (isOpen && userMenu && !userMenu.contains(e.target)) {
                isOpen = false;
                userDropdown.classList.remove('show');
            }
        });

        // Prevent dropdown from closing when clicking inside it
        if (userDropdown) {
            userDropdown.addEventListener('click', (e) => {
                e.stopPropagation();
            });
        }
    }
}

// Setup notification button
function setupNotificationButton() {
    const notificationButton = document.getElementById('notificationButton');
    
    if (notificationButton) {
        notificationButton.addEventListener('click', () => {
            // Show notification dropdown or modal
            showNotifications();
        });
    }
}

// Show notifications (placeholder - can be enhanced)
function showNotifications() {
    DEBUG.log('Notifications clicked', 'info');
    // TODO: Implement notification system
    // For now, just show an alert
    alert('Notifications feature coming soon!');
}

// Setup sidebar navigation
function setupSidebarNavigation() {
    const navLinks = document.querySelectorAll('.nav-link');
    const currentPath = window.location.pathname;
    const currentPage = currentPath.split('/').pop() || 'dashboard.html';

    navLinks.forEach(link => {
        const href = link.getAttribute('href');
        
        // Remove active class from all links
        link.classList.remove('active');
        
        // Add active class to current page
        if (href === currentPage || (currentPage === '' && href === 'dashboard.html')) {
            link.classList.add('active');
        }

        // Add click handler for smooth navigation
        link.addEventListener('click', (e) => {
            // If it's a hash link (#), prevent default and handle it
            if (href === '#') {
                e.preventDefault();
                DEBUG.log('Navigation link clicked (not implemented)', 'info', { href });
                return;
            }

            // Update active state
            navLinks.forEach(l => l.classList.remove('active'));
            link.classList.add('active');
        });
    });
}

// Setup mobile sidebar toggle
function setupMobileSidebar() {
    // Add mobile menu button if needed (for responsive design)
    const sidebar = document.querySelector('.sidebar');
    const mainContent = document.querySelector('.main-content');
    
    // Create mobile menu button if on mobile
    if (window.innerWidth <= 768 && sidebar) {
        // Mobile sidebar toggle can be added here if needed
        // For now, the sidebar is always visible on desktop
    }
}

async function displayUserInfo(user) {
    const userName = document.getElementById('userName');
    const userEmail = document.getElementById('userEmail');
    const userAvatar = document.getElementById('userAvatar');

    const displayName = user.displayName || user.email.split('@')[0];
    userName.textContent = displayName;
    userEmail.textContent = user.email;

    // Try to get additional user info from Firestore
    try {
        if (window.firestore && db) {
            const { doc, getDoc } = window.firestore;
            const userDocRef = doc(db, 'users', user.uid);
            const userDocSnap = await getDoc(userDocRef);
            
            if (userDocSnap.exists()) {
                const userData = userDocSnap.data();
                // Display role if available
                if (userData.role) {
                    userName.textContent = `${displayName} (${userData.role})`;
                }
                DEBUG.setData('userProfile', userData);
            }
        }
    } catch (error) {
        DEBUG.log('Could not load additional user info', 'warning', error);
    }

    if (user.photoURL) {
        userAvatar.style.backgroundImage = `url(${user.photoURL})`;
        userAvatar.style.backgroundSize = 'cover';
        userAvatar.style.backgroundPosition = 'center';
        userAvatar.textContent = '';
    } else {
        userAvatar.textContent = displayName.charAt(0).toUpperCase();
    }
}

async function initializeDashboard() {
    // Prevent re-entrant initializations (can happen with realtime listeners)
    if (window.__dashboardInitializing) {
        if (DEBUG.verbose) {
            DEBUG.log('initializeDashboard skipped (already running)', 'warning', null, true);
        }
        return;
    }
    window.__dashboardInitializing = true;

    DEBUG.performanceStart('dashboard-initialize');
    if (DEBUG.verbose) {
        DEBUG.log('Initializing dashboard', 'info');
    }
    
    try {
        // Load all dashboard data sources
        DEBUG.performanceStart('load-all-data');
        const loadedData = await loadAllDashboardData();
        DEBUG.performanceEnd('load-all-data');
        
        if (!loadedData) {
            DEBUG.error('loadAllDashboardData returned undefined', new Error('Data loading failed'));
            // Initialize empty data structure
            dashboardData = {
                registerReceipts: [],
                expenses: [],
                products: [],
                ownerWithdrawals: [],
                completedPayrollTransfers: [],
                sales: [],
                registers: [],
                inventoryApprovalRequests: [],
                salesApprovalRequests: []
            };
        } else {
            dashboardData = loadedData;
        }

        // Expose latest register receipts for manual debugging from Chrome Console
        window.__dashboardLastRegisterReceipts = dashboardData.registerReceipts || [];
        
        if (DEBUG.verbose) {
            DEBUG.log('Dashboard data ready for calculations', 'info', {
                hasData: !!dashboardData,
                registerReceipts: dashboardData.registerReceipts?.length || 0,
                expenses: dashboardData.expenses?.length || 0,
                sales: dashboardData.sales?.length || 0
            });
        }
        
        // Also load sales data for charts (legacy format)
        DEBUG.performanceStart('load-sales-data');
        // Avoid redundant Firestore reads: loadSalesData can reuse already-loaded dashboardData.sales
        const salesData = await loadSalesData(false, dashboardData.sales);
        DEBUG.performanceEnd('load-sales-data');
        DEBUG.setData('salesData', salesData);
        // Expose latest salesData for manual debugging from Chrome Console
        window.__dashboardLastSalesData = salesData;

        // Optional deep debug: fetch and print RAW registerReceipts docs directly from Firestore
        // Use:
        // - ?debugreceipts=2 (table + raw docs)
        // - ?debugreceipts=3 (full per-receipt dump uses these raw docs when available)
        // - ?debugreceiptid=<receiptId> (fetch single doc and dump it)
        try {
            const params = new URLSearchParams(window.location.search || '');
            const dbg = params.get('debugreceipts');
            const debugReceiptId = params.get('debugreceiptid');

            if (debugReceiptId && window.firestore && currentCompanyId) {
                const { doc, getDoc } = window.firestore;
                try {
                    const ref = doc(db, 'companies', currentCompanyId, 'registerReceipts', debugReceiptId);
                    const snap = await getDoc(ref);
                    if (snap.exists()) {
                        window.__dashboardRawRegisterReceiptById = { id: snap.id, ...snap.data() };
                        // IMPORTANT: do not use groupCollapsed here; user needs to see the content in copy/paste logs.
                        console.log(`[RegisterReceipts RAW Single] id=${snap.id}`, window.__dashboardRawRegisterReceiptById);
                        // Also store in the debug object for easy export/viewing
                        window.__dashboardDebug = window.__dashboardDebug || {};
                        window.__dashboardDebug.rawRegisterReceiptById = window.__dashboardRawRegisterReceiptById;
                    } else {
                        console.warn(`[RegisterReceipts RAW Single] Not found: ${debugReceiptId}`);
                    }
                } catch (e) {
                    console.error('[RegisterReceipts RAW Single] Failed to fetch receipt', e);
                }
            }

            if ((dbg === '2' || dbg === '3') && window.firestore && currentCompanyId) {
                const { collection, query, orderBy, limit, getDocs } = window.firestore;
                const receiptsCol = collection(db, 'companies', currentCompanyId, 'registerReceipts');
                let snap;
                try {
                    snap = await getDocs(query(receiptsCol, orderBy('createdAt', 'desc'), limit(5000)));
                } catch (e) {
                    snap = await getDocs(query(receiptsCol, limit(5000)));
                }
                const raw = [];
                snap.forEach((doc) => raw.push({ id: doc.id, ...doc.data() }));
                // Save for later use (actual revenue dump, etc.)
                window.__dashboardRawRegisterReceipts = raw;
                window.__dashboardRawRegisterReceiptsFetchedAt = new Date().toISOString();

                console.groupCollapsed(`[RegisterReceipts RAW] count=${raw.length}`);
                console.table(raw.map((r) => ({
                    id: r.id,
                    registerId: r.registerId,
                    createdAt: r.createdAt?.toDate ? r.createdAt.toDate().toISOString() : r.createdAt,
                    receivedAt: r.receivedAt?.toDate ? r.receivedAt.toDate().toISOString() : r.receivedAt,
                    receivedMVRCash: r.receivedMVRCash ?? 0,
                    receivedBankTransferMVR: r.receivedBankTransferMVR ?? 0,
                    receivedUSDCash: r.receivedUSDCash ?? 0,
                    receivedBankTransferUSD: r.receivedBankTransferUSD ?? 0,
                    receivedCardUSD: r.receivedCardUSD ?? 0,
                    receivedEURCash: r.receivedEURCash ?? 0,
                    receivedMVR: r.receivedMVR ?? 0,
                    receivedUSD: r.receivedUSD ?? 0,
                    expectedMVR: r.expectedMVR ?? null,
                    expectedUSD: r.expectedUSD ?? null,
                    isFullyReceived: r.isFullyReceived ?? null,
                    receivedBy: r.receivedBy ?? null
                })));
                if (dbg === '2') {
                    console.log('RAW docs:', raw);
                } else {
                    console.log('RAW docs saved to window.__dashboardRawRegisterReceipts (not printed for debugreceipts=3)');
                }
                console.groupEnd();
            }
        } catch (e) {
            // ignore debug failures
        }
        
        // Keep other calculations removed, but calculate Actual Revenue from Register Receipts
        const totalExpensesMVR = 0;
        const totalCostMVR = 0;
        const totalOrders = 0;
        const totalSalesMVR = 0;
        const receiptsActualRevenueExclBankMVR = calculateActualRevenueMVRFromRegisterReceiptsExclBankTransferMVR();
        const bankTransferSalesMVR = 0;
        const actualRevenueMVR = receiptsActualRevenueExclBankMVR;

        // Store latest debug snapshot for the in-page debug panel (no Console needed)
        window.__dashboardDebug.latestMetrics = {
            actualRevenueMVR,
            receiptsActualRevenueExclBankMVR,
            bankTransferSalesMVR,
            totalSalesMVR,
            totalOrders,
            totalCostMVR,
            totalExpensesMVR
        };
        if (DEBUG.enabled) {
            DEBUG.setData('debugTotals', window.__dashboardDebug);
        }
        
        // Update overview cards (Actual Revenue is computed; others are zero)
        updateOverviewCards({ 
            totalExpensesMVR: 0, 
            totalCostMVR: 0, 
            totalOrders: 0, 
            totalSalesMVR: 0, 
            actualRevenueMVR
        });
        
        // Initialize chart with real data
        DEBUG.performanceStart('initialize-chart');
        initializeChart();
        DEBUG.performanceEnd('initialize-chart');
        
        // All chart calculations removed - charts will show empty/zero data
        // const activePeriod = document.querySelector('.chart-btn.active')?.dataset.period || 'daily';
        // await updateChart(activePeriod, salesData);
        // await updateRevenueChart(salesData);
        // await updateOrdersChart(salesData);
        // await updatePerformanceChart(salesData);
        
        // Update top products - disabled
        // DEBUG.performanceStart('update-products');
        // updateTopProducts(salesData);
        // DEBUG.performanceEnd('update-products');
        
        // Set up real-time listeners for data updates (only once)
        setupRealtimeListeners();
        
        DEBUG.performanceEnd('dashboard-initialize');
        if (DEBUG.verbose) {
            DEBUG.log('Dashboard initialized successfully', 'success');
        }
    } catch (error) {
        DEBUG.error('Error initializing dashboard', error);
        console.error('Error initializing dashboard:', error);
    } finally {
        window.__dashboardInitializing = false;
    }
}

// Debounce function to prevent excessive refreshes
let refreshTimeout = null;
function debouncedRefresh() {
    if (refreshTimeout) {
        clearTimeout(refreshTimeout);
    }
    refreshTimeout = setTimeout(() => {
        // Skip refresh if init is currently running; next snapshot will schedule another refresh anyway
        if (!window.__dashboardInitializing) {
            initializeDashboard();
        }
    }, 2000); // Wait 2 seconds before refreshing to prevent excessive updates
}

function setupRealtimeListeners() {
    try {
        if (!currentCompanyId || !window.firestore) {
            DEBUG.log('Cannot setup real-time listeners: missing companyId or Firestore', 'warning');
            return;
        }

        // Avoid registering listeners multiple times (this causes continuous refresh loops)
        if (window.__dashboardRealtimeListenersSetup) {
            return;
        }
        window.__dashboardRealtimeListenersSetup = true;
        
        // Clean up any previous listeners just in case
        if (typeof window.firestoreUnsubscribe === 'function') {
            try { window.firestoreUnsubscribe(); } catch (e) {}
        }
        
        const { collection, query, orderBy, limit, onSnapshot } = window.firestore;
        let initialSalesSnapshot = true;
        let initialReceiptsSnapshot = true;
        let initialExpensesSnapshot = true;
        
        // Listen for sales updates in real-time
        const salesRef = collection(db, 'companies', currentCompanyId, 'sales');
        const salesQuery = query(salesRef, orderBy('createdAt', 'desc'), limit(500));
        
        const unsubscribeSales = onSnapshot(salesQuery, (querySnapshot) => {
            if (initialSalesSnapshot) {
                initialSalesSnapshot = false;
                if (DEBUG.verbose) {
                    DEBUG.log('Real-time initial snapshot: sales', 'info', { recordCount: querySnapshot.size });
                }
                return;
            }
            if (DEBUG.verbose) {
                DEBUG.log('Real-time update: sales', 'info', { recordCount: querySnapshot.size });
            }
            // Invalidate caches so next refresh uses fresh data without slow change-checks
            try {
                CacheManager.clearCache('sales');
                __salesDataMemo = { promise: null, value: null, fetchedAt: 0 };
            } catch (e) {}
            debouncedRefresh();
        }, (error) => {
            DEBUG.error('Error in Firestore real-time listener (sales)', error);
        });
        
        // Listen for register receipts updates
        const receiptsRef = collection(db, 'companies', currentCompanyId, 'registerReceipts');
        const unsubscribeReceipts = onSnapshot(receiptsRef, () => {
            if (initialReceiptsSnapshot) {
                initialReceiptsSnapshot = false;
                if (DEBUG.verbose) {
                    DEBUG.log('Real-time initial snapshot: receipts', 'info');
                }
                return;
            }
            if (DEBUG.verbose) {
                DEBUG.log('Real-time update: receipts', 'info');
            }
            try { CacheManager.clearCache('registerReceipts'); } catch (e) {}
            debouncedRefresh();
        }, (error) => {
            DEBUG.error('Error in Firestore real-time listener (receipts)', error);
        });
        
        // Listen for expenses updates
        const expensesRef = collection(db, 'companies', currentCompanyId, 'expenses');
        const unsubscribeExpenses = onSnapshot(expensesRef, () => {
            if (initialExpensesSnapshot) {
                initialExpensesSnapshot = false;
                if (DEBUG.verbose) {
                    DEBUG.log('Real-time initial snapshot: expenses', 'info');
                }
                return;
            }
            if (DEBUG.verbose) {
                DEBUG.log('Real-time update: expenses', 'info');
            }
            try { CacheManager.clearCache('expenses'); } catch (e) {}
            debouncedRefresh();
        }, (error) => {
            DEBUG.error('Error in Firestore real-time listener (expenses)', error);
        });
        
        // Store unsubscribe functions for cleanup if needed
        window.firestoreUnsubscribe = () => {
            unsubscribeSales();
            unsubscribeReceipts();
            unsubscribeExpenses();
            if (refreshTimeout) {
                clearTimeout(refreshTimeout);
            }
            window.__dashboardRealtimeListenersSetup = false;
        };
    } catch (error) {
        DEBUG.error('Error setting up real-time listeners', error);
        console.error('Error setting up real-time listeners:', error);
        window.__dashboardRealtimeListenersSetup = false;
    }
}

// Setup Debug Panel
function setupDebugPanel() {
    const debugToggle = document.getElementById('debugToggle');
    const debugPanel = document.getElementById('debugPanel');
    const closeDebugPanel = document.getElementById('closeDebugPanel');
    const clearDebugLogs = document.getElementById('clearDebugLogs');
    const exportDebugData = document.getElementById('exportDebugData');
    const testFirebase = document.getElementById('testFirebase');
    const debugTabs = document.querySelectorAll('.debug-tab');
    
    // Toggle function
    const toggleDebugPanel = () => {
        DEBUG.enabled = !DEBUG.enabled;
        if (DEBUG.enabled) {
            debugPanel.classList.add('active');
            DEBUG.updateLogsPanel();
            DEBUG.updateDataPanel();
            DEBUG.updatePerformancePanel();
            DEBUG.updateErrorsPanel();
            DEBUG.log('Debug panel opened', 'info');
        } else {
            debugPanel.classList.remove('active');
        }
    };

    // Auto-open debug panel when URL has ?debug=1 (no Console needed)
    try {
        const params = new URLSearchParams(window.location.search || '');
        const shouldAutoDebug = params.get('debug') === '1';
        if (shouldAutoDebug && debugPanel) {
            DEBUG.enabled = true;
            DEBUG.verbose = true; // enable detailed logs while debugging
            debugPanel.classList.add('active');
            DEBUG.updateLogsPanel();
            DEBUG.updateDataPanel();
            DEBUG.updatePerformancePanel();
            DEBUG.updateErrorsPanel();
            DEBUG.log('Debug panel auto-opened (?debug=1)', 'info', null, true);
        }
    } catch (e) {
        // ignore
    }
    
    // Toggle debug panel
    if (debugToggle) {
        debugToggle.addEventListener('click', toggleDebugPanel);
    }
    
    // Keyboard shortcut: Ctrl+Shift+D or Cmd+Shift+D
    document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'D') {
            e.preventDefault();
            toggleDebugPanel();
        }
    });
    
    // Close debug panel
    if (closeDebugPanel) {
        closeDebugPanel.addEventListener('click', () => {
            DEBUG.enabled = false;
            debugPanel.classList.remove('active');
        });
    }
    
    // Clear logs
    if (clearDebugLogs) {
        clearDebugLogs.addEventListener('click', () => {
            DEBUG.clear();
        });
    }
    
    // Export debug data
    if (exportDebugData) {
        exportDebugData.addEventListener('click', () => {
            DEBUG.export();
        });
    }
    
            // Test Firestore connection
            if (testFirebase) {
                testFirebase.addEventListener('click', async () => {
                    DEBUG.log('Testing Firestore connection...', 'info');
                    try {
                        if (!currentCompanyId) {
                            DEBUG.error('Company ID not set', new Error('Company ID required'));
                            return;
                        }
                        
                        const { collection, query, limit, getDocs } = window.firestore;
                        const testRef = collection(db, 'companies', currentCompanyId, 'sales');
                        const testQuery = query(testRef, limit(1));
                        const snapshot = await getDocs(testQuery);
                        
                        DEBUG.log('Firestore connection test successful', 'success', {
                            companyId: currentCompanyId,
                            canRead: true,
                            recordCount: snapshot.size
                        });
                    } catch (error) {
                        DEBUG.error('Firestore connection test failed', error);
                    }
                });
            }
    
    // Tab switching
    debugTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            const tabName = tab.dataset.tab;
            
            // Update tab buttons
            debugTabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            
            // Update tab content
            document.querySelectorAll('.debug-tab-content').forEach(content => {
                content.classList.remove('active');
            });
            document.getElementById(`debug${tabName.charAt(0).toUpperCase() + tabName.slice(1)}`).classList.add('active');
        });
    });
}

// Expose helper functions globally for use in other parts of the app
window.dashboardHelpers = {
    addSale: addSaleToFirestore,
    refreshDashboard: initializeDashboard,
    loadSalesData: loadSalesData,
    getCompanyId: () => currentCompanyId,
    setCompanyId: (id) => {
        // Clear cache when company changes
        CacheManager.clearAllCache();
        currentCompanyId = id;
        DEBUG.log('Company ID updated', 'info', { companyId: id });
    },
    clearCache: () => CacheManager.clearAllCache(),
    cacheManager: CacheManager,
    updateCharts: () => {
        const activePeriod = document.querySelector('.chart-btn.active')?.dataset.period || 'daily';
        updateChart(activePeriod);
        updateRevenueChart();
        updateOrdersChart();
        updatePerformanceChart();
    },
    formatCurrency: formatCurrency,
    getCurrentCurrency: () => currentCurrency,
    setCurrency: (currency) => {
        if (currency === 'MVR' || currency === 'USD') {
            currentCurrency = currency;
            const currencySelect = document.getElementById('currencySelect');
            if (currencySelect) {
                currencySelect.value = currency;
            }
            updateAllCurrency();
            window.dashboardHelpers.updateCharts();
        }
    },
    // Manual debug helpers (use in Chrome Console)
    debugTotalSalesNow: () => {
        // All calculations removed - return zero
        console.log('[Dashboard Debug] totalSales - calculations removed, returning 0');
        return 0;
    },
    debugActualRevenueNow: () => {
        const result = calculateActualRevenueMVRFromRegisterReceiptsExclBankTransferMVR();
        console.log('[Dashboard Debug] actualRevenue (MVR, excluding bank transfers)', result);
        return result;
    },
    debug: DEBUG
};

// Export Actual Revenue PDF with full calculation breakdown
function exportActualRevenuePDF() {
    try {
        if (!window.ReportExport) {
            console.error('ReportExport not found on window object');
            alert('Export functionality not available. Please refresh the page.');
            return;
        }
        
        if (!window.ReportExport.printElementAsPDF) {
            console.error('ReportExport.printElementAsPDF not found');
            alert('Export functionality not available. Please refresh the page.');
            return;
        }

        // Get current calculation data
        const salesData = window.__dashboardLastSalesData || window.DEBUG?.data?.salesData;
        
        console.log('Exporting Actual Revenue PDF (excluding bank transfers)...');
        console.log('Sales data available:', !!salesData);
        console.log('Register receipts available:', !!(dashboardData?.registerReceipts || dashboardData?.registerReceiptsSummary));
        
        // Actual Revenue is computed only from Register Receipts (received amounts), excluding bank transfers
        const receiptsActualRevenueExclBankMVR = calculateActualRevenueMVRFromRegisterReceiptsExclBankTransferMVR();
        const bankTransferSalesMVR = 0;
        const actualRevenueMVR = receiptsActualRevenueExclBankMVR;
        
        console.log('Computed values:', {
            receiptsActualRevenueExclBankMVR,
            bankTransferSalesMVR,
            actualRevenueMVR,
            fx: { USD_TO_MVR, EUR_TO_MVR }
        });

        // Detailed debug logs to explain the total (per receipt)
        try {
            const breakdown = buildActualRevenueExclBankTransferBreakdown();
            const expectedFromWindow = Number(window.__expectedActualRevenueMVR);
            const expectedFromQuery = (() => {
                try {
                    const v = new URLSearchParams(window.location.search || '').get('expectedActualRevenueMVR');
                    return v != null ? Number(v) : NaN;
                } catch (e) { return NaN; }
            })();
            const expected = Number.isFinite(expectedFromWindow) && expectedFromWindow > 0
                ? expectedFromWindow
                : (Number.isFinite(expectedFromQuery) && expectedFromQuery > 0 ? expectedFromQuery : null);

            console.groupCollapsed(
                `[Actual Revenue Debug] total=${breakdown?.totals?.totalMVR} MVR (excl bank). ` +
                `excluded bank: ${breakdown?.totals?.excludedBankMVR} MVR + ${breakdown?.totals?.excludedBankUSD} USD (${breakdown?.totals?.excludedBankUSD_MVR} MVR)`
            );
            console.log('fx', breakdown.fx);
            console.log('breakdownSource', breakdown.source, 'computedAt', breakdown.computedAt || null);
            console.log('totals', breakdown.totals);
            if (expected != null) {
                console.log('expectedActualRevenueMVR', expected, 'diff(expected - computed)', Number((expected - (breakdown?.totals?.totalMVR || 0)).toFixed(2)));
            } else {
                console.log('Tip: to compare with an expected number, set `window.__expectedActualRevenueMVR = 70906.14` or add `?expectedActualRevenueMVR=70906.14`');
            }

            const rows = Array.isArray(breakdown.rows) ? breakdown.rows.slice() : [];
            // Show top contributors first
            rows.sort((a, b) => (Number(b.includedMVR) || 0) - (Number(a.includedMVR) || 0));

            if (rows.length) {
                console.table(rows.slice(0, 50));
                if (rows.length > 50) {
                    console.log(`(table truncated: showing 50 of ${rows.length} receipts)`);
                }
                // Also show receipts that had bank transfers excluded
                const withExcluded = rows.filter(r => (Number(r.excludedBankTransferMVR) || 0) !== 0 || (Number(r.excludedBankTransferUSD) || 0) !== 0);
                if (withExcluded.length) {
                    withExcluded.sort((a, b) => ((Number(b.excludedBankTransferMVR) || 0) + (Number(b.excludedBankUSD_MVR) || 0)) - ((Number(a.excludedBankTransferMVR) || 0) + (Number(a.excludedBankUSD_MVR) || 0)));
                    console.log('Receipts with excluded bank transfers (top 25 by excluded amount):');
                    console.table(withExcluded.slice(0, 25));
                }
            } else {
                console.log('No per-receipt rows available (aggregate summary mode).');
            }
            console.groupEnd();
        } catch (e) {
            console.warn('[Actual Revenue Debug] failed to build breakdown', e);
        }

        // Get debug breakdown data
        const receiptsDebug = window.__dashboardDebug?.actualRevenueExclBank || {};
        const bankTransferDebug = window.__dashboardDebug?.bankTransferSales || {};

        // Build detailed breakdown HTML
        const formatCurrency = (amount) => {
            return new Intl.NumberFormat('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
            }).format(amount || 0);
        };

        const formatNumber = (num) => {
            return new Intl.NumberFormat('en-US').format(num || 0);
        };

        let breakdownHTML = `
        <div style="font-family: Inter, system-ui, -apple-system, sans-serif; max-width: 800px; margin: 0 auto; padding: 20px;">
            <h2 style="color: #0f172a; font-size: 24px; font-weight: 800; margin-bottom: 8px; border-bottom: 2px solid #3b82f6; padding-bottom: 12px;">
                Actual Revenue Calculation Breakdown
            </h2>
            
            <div style="margin-top: 24px;">
                <h3 style="color: #1e293b; font-size: 18px; font-weight: 700; margin-bottom: 12px; padding: 8px 12px; background: #f1f5f9; border-left: 4px solid #3b82f6;">
                    1. Register Receipts (Excluding Bank Transfers)
                </h3>
                <div style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin-bottom: 16px;">
        `;

        // Register Receipts breakdown
        if (receiptsDebug.source === 'aggregate' && receiptsDebug.totals) {
            const {
                receivedMVR,
                receivedUSD,
                receivedEURCash,
                excludedBankMVR,
                excludedBankUSD,
                totalMVR
            } = receiptsDebug.totals;
            breakdownHTML += `
                    <table style="width: 100%; border-collapse: collapse; margin-bottom: 12px;">
                        <tr>
                            <td style="padding: 8px; color: #475569; font-weight: 500;">Mode:</td>
                            <td style="padding: 8px; text-align: right; font-weight: 700; color: #16a34a;">FULL DB (Aggregate)</td>
                        </tr>
                        <tr>
                            <td style="padding: 8px; color: #475569; font-weight: 500;">Marked Received MVR (receivedMVR):</td>
                            <td style="padding: 8px; text-align: right; font-weight: 600; color: #0f172a;">${formatCurrency(receivedMVR || 0)} MVR</td>
                        </tr>
                        <tr>
                            <td style="padding: 8px; color: #475569; font-weight: 500;">Marked Received USD (receivedUSD):</td>
                            <td style="padding: 8px; text-align: right; font-weight: 600; color: #0f172a;">${formatCurrency(receivedUSD || 0)} USD</td>
                        </tr>
                        <tr>
                            <td style="padding: 8px; color: #475569; font-weight: 500;">USD to MVR Conversion (×${USD_TO_MVR}):</td>
                            <td style="padding: 8px; text-align: right; color: #64748b;">${formatCurrency((receivedUSD || 0) * USD_TO_MVR)} MVR</td>
                        </tr>
                        <tr>
                            <td style="padding: 8px; color: #475569; font-weight: 500;">Received EUR Cash (receivedEURCash):</td>
                            <td style="padding: 8px; text-align: right; font-weight: 600; color: #0f172a;">${formatCurrency(receivedEURCash || 0)} EUR</td>
                        </tr>
                        <tr>
                            <td style="padding: 8px; color: #475569; font-weight: 500;">EUR to MVR Conversion (×${EUR_TO_MVR}):</td>
                            <td style="padding: 8px; text-align: right; color: #64748b;">${formatCurrency((receivedEURCash || 0) * EUR_TO_MVR)} MVR</td>
                        </tr>
                        <tr>
                            <td style="padding: 8px; color: #475569; font-weight: 500;">Excluded Bank Transfer MVR:</td>
                            <td style="padding: 8px; text-align: right; color: #dc2626;">-${formatCurrency(excludedBankMVR || 0)} MVR</td>
                        </tr>
                        <tr>
                            <td style="padding: 8px; color: #475569; font-weight: 500;">Excluded Bank Transfer USD:</td>
                            <td style="padding: 8px; text-align: right; color: #dc2626;">-${formatCurrency(excludedBankUSD || 0)} USD</td>
                        </tr>
                        <tr>
                            <td style="padding: 8px; color: #475569; font-weight: 500;">Excluded Bank Transfer USD → MVR (×${USD_TO_MVR}):</td>
                            <td style="padding: 8px; text-align: right; color: #dc2626;">-${formatCurrency((excludedBankUSD || 0) * USD_TO_MVR)} MVR</td>
                        </tr>
                        <tr style="border-top: 2px solid #e2e8f0; margin-top: 8px;">
                            <td style="padding: 12px 8px; color: #0f172a; font-weight: 700; font-size: 16px;">Subtotal (Excl Bank Transfers):</td>
                            <td style="padding: 12px 8px; text-align: right; color: #0f172a; font-weight: 700; font-size: 16px;">${formatCurrency(totalMVR)} MVR</td>
                        </tr>
                    </table>
            `;
        } else if (receiptsDebug.source === 'docs' && receiptsDebug.totals) {
            const { totalMVR, excludedBankMVR, excludedBankUSD } = receiptsDebug.totals;
            const { usedTotalsCount, usedBreakdownFallbackCount, receiptsCount } = receiptsDebug.counts || {};
            breakdownHTML += `
                    <table style="width: 100%; border-collapse: collapse; margin-bottom: 12px;">
                        <tr>
                            <td style="padding: 8px; color: #475569; font-weight: 500;">Mode:</td>
                            <td style="padding: 8px; text-align: right; font-weight: 700; color: #f97316;">LOADED DOCS (May be Limited)</td>
                        </tr>
                        <tr>
                            <td style="padding: 8px; color: #475569; font-weight: 500;">Total Receipts Processed:</td>
                            <td style="padding: 8px; text-align: right; color: #0f172a;">${formatNumber(receiptsCount || 0)}</td>
                        </tr>
                        <tr>
                            <td style="padding: 8px; color: #475569; font-weight: 500;">Using Totals (receivedMVR/receivedUSD):</td>
                            <td style="padding: 8px; text-align: right; color: #0f172a;">${formatNumber(usedTotalsCount || 0)}</td>
                        </tr>
                        <tr>
                            <td style="padding: 8px; color: #475569; font-weight: 500;">Fallback to Breakdown:</td>
                            <td style="padding: 8px; text-align: right; color: #0f172a;">${formatNumber(usedBreakdownFallbackCount || 0)}</td>
                        </tr>
                        <tr>
                            <td style="padding: 8px; color: #475569; font-weight: 500;">Excluded Bank Transfer MVR:</td>
                            <td style="padding: 8px; text-align: right; color: #dc2626;">-${formatCurrency(excludedBankMVR || 0)} MVR</td>
                        </tr>
                        <tr>
                            <td style="padding: 8px; color: #475569; font-weight: 500;">Excluded Bank Transfer USD:</td>
                            <td style="padding: 8px; text-align: right; color: #dc2626;">-${formatCurrency(excludedBankUSD || 0)} USD</td>
                        </tr>
                        <tr>
                            <td style="padding: 8px; color: #475569; font-weight: 500;">Excluded Bank Transfer USD → MVR (×${USD_TO_MVR}):</td>
                            <td style="padding: 8px; text-align: right; color: #dc2626;">-${formatCurrency((excludedBankUSD || 0) * USD_TO_MVR)} MVR</td>
                        </tr>
                        <tr style="border-top: 2px solid #e2e8f0; margin-top: 8px;">
                            <td style="padding: 12px 8px; color: #0f172a; font-weight: 700; font-size: 16px;">Subtotal (Excl Bank MVR):</td>
                            <td style="padding: 12px 8px; text-align: right; color: #0f172a; font-weight: 700; font-size: 16px;">${formatCurrency(totalMVR || 0)} MVR</td>
                        </tr>
                    </table>
            `;
        } else {
            breakdownHTML += `
                    <p style="color: #64748b; padding: 8px;">${formatCurrency(receiptsActualRevenueExclBankMVR)} MVR</p>
            `;
        }

        breakdownHTML += `
                </div>
            </div>

            <div style="margin-top: 24px;">
                <h3 style="color: #1e293b; font-size: 18px; font-weight: 700; margin-bottom: 12px; padding: 8px 12px; background: #f1f5f9; border-left: 4px solid #10b981;">
                    2. Bill History - Bank Transfer Payments
                </h3>
                <div style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin-bottom: 16px;">
        `;

        // Bill History Bank Transfers breakdown
        if (bankTransferDebug.totals) {
            const { totalUSD, totalMVR } = bankTransferDebug.totals;
            const { totalBillsFound, includedBillsCount } = bankTransferDebug;
            const excluded = bankTransferDebug.excluded || {};
            breakdownHTML += `
                    <table style="width: 100%; border-collapse: collapse; margin-bottom: 12px;">
                        <tr>
                            <td style="padding: 8px; color: #475569; font-weight: 500;">Total Bills Found:</td>
                            <td style="padding: 8px; text-align: right; color: #0f172a;">${formatNumber(totalBillsFound || 0)}</td>
                        </tr>
                        <tr>
                            <td style="padding: 8px; color: #475569; font-weight: 500;">Included (Bank Transfer, Non-FOC, Non-Refunded):</td>
                            <td style="padding: 8px; text-align: right; color: #10b981; font-weight: 600;">${formatNumber(includedBillsCount || 0)}</td>
                        </tr>
                        <tr>
                            <td style="padding: 8px; color: #475569; font-weight: 500;">Excluded (FOC):</td>
                            <td style="padding: 8px; text-align: right; color: #64748b;">${formatNumber(excluded.excludedByFOC || 0)}</td>
                        </tr>
                        <tr>
                            <td style="padding: 8px; color: #475569; font-weight: 500;">Excluded (Refunded/Cancelled):</td>
                            <td style="padding: 8px; text-align: right; color: #64748b;">${formatNumber(excluded.excludedByStatus || 0)}</td>
                        </tr>
                        <tr>
                            <td style="padding: 8px; color: #475569; font-weight: 500;">Excluded (Other Payment Methods):</td>
                            <td style="padding: 8px; text-align: right; color: #64748b;">${formatNumber(excluded.excludedByMethod || 0)}</td>
                        </tr>
                        <tr style="border-top: 1px solid #e2e8f0; margin-top: 8px;">
                            <td style="padding: 8px; color: #475569; font-weight: 500;">Bank Transfer Total (USD):</td>
                            <td style="padding: 8px; text-align: right; font-weight: 600; color: #0f172a;">${formatCurrency(totalUSD || 0)} USD</td>
                        </tr>
                        <tr>
                            <td style="padding: 8px; color: #475569; font-weight: 500;">USD to MVR Conversion (×${USD_TO_MVR}):</td>
                            <td style="padding: 8px; text-align: right; color: #64748b;">${formatCurrency((totalUSD || 0) * USD_TO_MVR)} MVR</td>
                        </tr>
                        <tr style="border-top: 2px solid #e2e8f0; margin-top: 8px;">
                            <td style="padding: 12px 8px; color: #0f172a; font-weight: 700; font-size: 16px;">Subtotal:</td>
                            <td style="padding: 12px 8px; text-align: right; color: #0f172a; font-weight: 700; font-size: 16px;">${formatCurrency(totalMVR || 0)} MVR</td>
                        </tr>
                    </table>
            `;
        } else {
            breakdownHTML += `
                    <p style="color: #64748b; padding: 8px;">${formatCurrency(bankTransferSalesMVR)} MVR</p>
            `;
        }

        breakdownHTML += `
                </div>
            </div>

            <div style="margin-top: 32px; padding: 20px; background: linear-gradient(135deg, #3b82f6 0%, #1e40af 100%); border-radius: 12px; box-shadow: 0 4px 6px rgba(0,0,0,0.1);">
                <table style="width: 100%; border-collapse: collapse;">
                    <tr>
                        <td style="padding: 12px; color: #ffffff; font-weight: 600; font-size: 18px;">Register Receipts (Excl Bank MVR):</td>
                        <td style="padding: 12px; text-align: right; color: #ffffff; font-weight: 600; font-size: 18px;">${formatCurrency(receiptsActualRevenueExclBankMVR)} MVR</td>
                    </tr>
                    <tr>
                        <td style="padding: 12px; color: #ffffff; font-weight: 600; font-size: 18px;">Bill History Bank Transfers:</td>
                        <td style="padding: 12px; text-align: right; color: #ffffff; font-weight: 600; font-size: 18px;">${formatCurrency(bankTransferSalesMVR)} MVR</td>
                    </tr>
                    <tr style="border-top: 3px solid rgba(255,255,255,0.3); margin-top: 8px;">
                        <td style="padding: 16px 12px; color: #ffffff; font-weight: 800; font-size: 24px;">TOTAL ACTUAL REVENUE:</td>
                        <td style="padding: 16px 12px; text-align: right; color: #ffffff; font-weight: 800; font-size: 24px;">${formatCurrency(actualRevenueMVR)} MVR</td>
                    </tr>
                </table>
            </div>

            <div style="margin-top: 24px; padding: 16px; background: #f8fafc; border-radius: 8px; border-left: 4px solid #64748b;">
                <p style="margin: 0; color: #475569; font-size: 13px; line-height: 1.6;">
                    <strong>Calculation Formula:</strong><br>
                    Actual Revenue (MVR) = [Register Receipts (Excl Bank MVR)] + [Bill History Bank Transfers]<br>
                    <br>
                    <strong>Currency Conversion Rates:</strong><br>
                    • 1 USD = ${USD_TO_MVR} MVR<br>
                    • 1 EUR = ${EUR_TO_MVR} MVR
                </p>
            </div>

            <div style="margin-top: 20px; padding-top: 16px; border-top: 1px solid #e2e8f0; text-align: center; color: #64748b; font-size: 12px;">
                Generated on ${new Date().toLocaleString()}
            </div>
        </div>
        `;

        // Create a temporary container element
        const container = document.createElement('div');
        container.innerHTML = breakdownHTML;
        const contentElement = container.firstElementChild;

        if (!contentElement) {
            console.error('Failed to create content element from HTML');
            alert('Error: Failed to generate PDF content. Please try again.');
            return;
        }

        console.log('Content element created, showing print modal...');
        console.log('Content element HTML length:', contentElement.outerHTML.length);
        console.log('Content element tag:', contentElement.tagName);

        // Show modal directly (no popup window)
        showPrintModal(contentElement, 'Actual Revenue Calculation Breakdown');
    } catch (error) {
        console.error('Error in exportActualRevenuePDF:', error);
        alert('Error generating PDF: ' + (error.message || 'Unknown error'));
    }
}

// Fallback modal for printing when popup is blocked
function showPrintModal(contentElement, title) {
    // Remove existing modal if any
    const existingModal = document.getElementById('printModal');
    if (existingModal) {
        existingModal.remove();
    }

    // Create modal overlay
    const modal = document.createElement('div');
    modal.id = 'printModal';
    modal.style.cssText = `
        position: fixed;
        inset: 0;
        background: rgba(15, 23, 42, 0.75);
        z-index: 10000;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
        backdrop-filter: blur(4px);
    `;

    // Create modal content
    const modalContent = document.createElement('div');
    modalContent.style.cssText = `
        background: #ffffff;
        border-radius: 16px;
        max-width: 900px;
        max-height: 90vh;
        width: 100%;
        display: flex;
        flex-direction: column;
        box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.25);
        overflow: hidden;
    `;

    // Create header
    const header = document.createElement('div');
    header.style.cssText = `
        padding: 20px 24px;
        border-bottom: 1px solid rgba(148, 163, 184, 0.2);
        display: flex;
        align-items: center;
        justify-content: space-between;
        background: #ffffff;
    `;
    header.innerHTML = `
        <div>
            <h2 style="margin: 0; font-size: 20px; font-weight: 700; color: #0f172a;">${title}</h2>
            <p style="margin: 4px 0 0 0; font-size: 12px; color: #64748b;">Click Print to save as PDF</p>
        </div>
        <div style="display: flex; gap: 8px;">
            <button id="printModalPrintBtn" style="
                padding: 8px 16px;
                background: #3b82f6;
                color: white;
                border: none;
                border-radius: 8px;
                font-weight: 600;
                font-size: 14px;
                cursor: pointer;
                display: flex;
                align-items: center;
                gap: 6px;
            ">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <polyline points="6 9 6 2 18 2 18 9"></polyline>
                    <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path>
                    <rect x="6" y="14" width="12" height="8"></rect>
                </svg>
                Print
            </button>
            <button id="printModalCloseBtn" style="
                padding: 8px 16px;
                background: #f1f5f9;
                color: #475569;
                border: none;
                border-radius: 8px;
                font-weight: 600;
                font-size: 14px;
                cursor: pointer;
            ">Close</button>
        </div>
    `;

    // Create scrollable body
    const body = document.createElement('div');
    body.style.cssText = `
        padding: 24px;
        overflow-y: auto;
        flex: 1;
        background: #ffffff;
    `;
    body.appendChild(contentElement.cloneNode(true));

    // Assemble modal
    modalContent.appendChild(header);
    modalContent.appendChild(body);
    modal.appendChild(modalContent);
    document.body.appendChild(modal);

    // Add event listeners
    const printBtn = document.getElementById('printModalPrintBtn');
    const closeBtn = document.getElementById('printModalCloseBtn');

    printBtn.addEventListener('click', () => {
        // Create print stylesheet
        const printStyle = document.createElement('style');
        printStyle.textContent = `
            @media print {
                body * {
                    visibility: hidden;
                }
                #printModal, #printModal * {
                    visibility: visible;
                }
                #printModal {
                    position: absolute;
                    left: 0;
                    top: 0;
                    width: 100%;
                    height: 100%;
                    background: white;
                    padding: 0;
                    margin: 0;
                }
                #printModal button {
                    display: none !important;
                }
                #printModal .printModalHeader {
                    border-bottom: 1px solid #e2e8f0;
                    margin-bottom: 20px;
                    padding-bottom: 12px;
                }
            }
        `;
        document.head.appendChild(printStyle);
        window.print();
        document.head.removeChild(printStyle);
    });

    closeBtn.addEventListener('click', () => {
        modal.remove();
    });

    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            modal.remove();
        }
    });

    // Escape key to close
    const escapeHandler = (e) => {
        if (e.key === 'Escape') {
            modal.remove();
            document.removeEventListener('keydown', escapeHandler);
        }
    };
    document.addEventListener('keydown', escapeHandler);
}

// Make DEBUG available globally
window.DEBUG = DEBUG;

async function loadSalesData(forceServer = false, salesDocsOverride = null) {
    // Build "salesData" from an already-loaded array of sales docs (minimal fields).
    // This avoids an extra Firestore read (important when quota/backoff happens).
    const buildFromSalesDocs = (docs) => {
        const safeDate = (v) => {
            if (!v) return new Date();
            if (v instanceof Date) return v;
            if (typeof v === 'string') return new Date(v);
            if (v?.toDate) return v.toDate();
            if (v?.seconds) return new Date(v.seconds * 1000);
            return new Date();
        };

        const sales = [];
        const dailySalesMap = new Map();
        const monthlySalesMap = new Map();
        const yearlySalesMap = new Map();

        docs.forEach((saleData) => {
            const createdAt = safeDate(saleData.createdAt);
            const total = Number.isFinite(Number(saleData.total)) ? Number(saleData.total) : 0;
            const refundAmount = Number.isFinite(Number(saleData.refundAmount)) ? Number(saleData.refundAmount) : 0;
            const netTotal = Number.isFinite(Number(saleData.netTotal))
                ? Number(saleData.netTotal)
                : (total - refundAmount);

            const sale = {
                id: saleData.id,
                createdAt,
                items: Array.isArray(saleData.items) ? saleData.items : [],
                subtotal: Number.isFinite(Number(saleData.subtotal)) ? Number(saleData.subtotal) : 0,
                discountAmount: Number.isFinite(Number(saleData.discountAmount)) ? Number(saleData.discountAmount) : 0,
                tax: Number.isFinite(Number(saleData.tax)) ? Number(saleData.tax) : 0,
                total,
                refundAmount,
                netTotal,
                paymentCurrency: saleData.paymentCurrency || 'USD',
                paymentMethod: saleData.paymentMethod || 'unknown',
                status: saleData.status || 'completed',
                isFOC: !!saleData.isFOC,
                date: createdAt.toISOString().split('T')[0],
                month: createdAt.toISOString().substring(0, 7),
                year: createdAt.getFullYear().toString()
            };

            sales.push(sale);
            dailySalesMap.set(sale.date, (dailySalesMap.get(sale.date) || 0) + sale.netTotal);
            monthlySalesMap.set(sale.month, (monthlySalesMap.get(sale.month) || 0) + sale.netTotal);
            yearlySalesMap.set(sale.year, (yearlySalesMap.get(sale.year) || 0) + sale.netTotal);
        });

        const daily = Array.from(dailySalesMap.entries())
            .map(([date, sales]) => ({ date, sales }))
            .sort((a, b) => new Date(a.date) - new Date(b.date));

        const monthly = Array.from(monthlySalesMap.entries())
            .map(([month, sales]) => ({ month, sales }))
            .sort((a, b) => a.month.localeCompare(b.month));

        const yearly = Array.from(yearlySalesMap.entries())
            .map(([year, sales]) => ({ year, sales }))
            .sort((a, b) => a.year.localeCompare(b.year));

        return {
            daily,
            monthly,
            yearly,
            orders: sales,
            products: [],
            inventory: { value: 0, items: 0 }
        };
    };

    // Memoization: if a fetch is already in-flight, reuse it
    // Also reuse recently computed value unless forceServer is true
    const MEMO_TTL_MS = 30 * 1000; // 30s is enough to cover one dashboard init + chart updates
    if (!forceServer) {
        if (__salesDataMemo.value && (Date.now() - __salesDataMemo.fetchedAt) < MEMO_TTL_MS) {
            if (DEBUG.verbose) DEBUG.log('Using memoized salesData (memory cache)', 'info');
            return __salesDataMemo.value;
        }
        if (__salesDataMemo.promise) {
            if (DEBUG.verbose) DEBUG.log('Awaiting in-flight salesData fetch', 'info');
            return __salesDataMemo.promise;
        }
    }

    // Prefer caller-provided docs (or already loaded dashboardData.sales) to avoid extra Firestore reads.
    if (!forceServer) {
        const docs =
            (Array.isArray(salesDocsOverride) && salesDocsOverride.length ? salesDocsOverride : null) ||
            (Array.isArray(dashboardData?.sales) && dashboardData.sales.length ? dashboardData.sales : null);
        if (docs) {
            const computed = buildFromSalesDocs(docs);
            __salesDataMemo.value = computed;
            __salesDataMemo.fetchedAt = Date.now();
            __salesDataMemo.promise = null;
            if (DEBUG.verbose) {
                DEBUG.log('Built salesData from cached docs (no Firestore query)', 'success', {
                    ordersCount: computed.orders.length,
                    dailyCount: computed.daily.length
                });
            }
            return computed;
        }
    }

    if (DEBUG.verbose) {
        DEBUG.log('Loading sales data from Firestore', 'info', { companyId: currentCompanyId, forceServer });
    }
    DEBUG.performanceStart('load-sales-firestore');
    
    try {
        if (!currentCompanyId) {
            DEBUG.error('Company ID not set', new Error('Company ID is required'));
            return getEmptySalesData();
        }
        
        if (!window.firestore) {
            DEBUG.error('Firestore not initialized', new Error('Firestore SDK not loaded'));
            return getEmptySalesData();
        }
        
        const { collection, query, orderBy, limit, getDocs } = window.firestore;
        
        // Query Firestore: companies/{companyId}/sales
        // Ordered by createdAt descending, limited to 500 records for charts
        if (DEBUG.verbose) {
            DEBUG.log('Querying Firestore collection: companies/' + currentCompanyId + '/sales', 'info');
        }
        
        const salesRef = collection(db, 'companies', currentCompanyId, 'sales');
        const q = query(salesRef, orderBy('createdAt', 'desc'), limit(500));
        
        const fetchPromise = getDocs(q);
        if (!forceServer) {
            __salesDataMemo.promise = fetchPromise;
        }
        let querySnapshot;
        try {
            querySnapshot = await fetchPromise;
        } catch (error) {
            __salesDataMemo.promise = null;
            const code = error?.code || '';
            const msg = (error?.message || '').toLowerCase();
            const quota = code === 'resource-exhausted' || msg.includes('quota exceeded');
            if (quota && !forceServer) {
                const fallbackDocs = Array.isArray(dashboardData?.sales) ? dashboardData.sales : [];
                if (fallbackDocs.length) {
                    if (DEBUG.verbose) {
                        DEBUG.log('Firestore quota exceeded while loading sales; using cached dashboardData.sales fallback', 'warning', {
                            fallbackCount: fallbackDocs.length
                        });
                    }
                    const computed = buildFromSalesDocs(fallbackDocs);
                    __salesDataMemo.value = computed;
                    __salesDataMemo.fetchedAt = Date.now();
                    return computed;
                }
            }
            throw error;
        }
        
        if (DEBUG.verbose) {
            DEBUG.log('Firestore query completed', 'success', {
                recordCount: querySnapshot.size,
                empty: querySnapshot.empty
            });
        }

            // Process Firestore documents
            const sales = [];
            const productsMap = new Map(); // Track product sales
            const dailySalesMap = new Map(); // Track daily sales
            const monthlySalesMap = new Map(); // Track monthly sales
            const yearlySalesMap = new Map(); // Track yearly sales
            
            querySnapshot.forEach((doc) => {
                const saleData = doc.data();
                const saleId = doc.id;
                
                // Get createdAt timestamp
                let createdAt = saleData.createdAt;
                if (createdAt && createdAt.toDate) {
                    createdAt = createdAt.toDate();
                } else if (createdAt && typeof createdAt === 'string') {
                    createdAt = new Date(createdAt);
                } else if (createdAt && createdAt.seconds) {
                    createdAt = new Date(createdAt.seconds * 1000);
                } else {
                    createdAt = new Date();
                }
                
                // Get sale totals (all stored in USD in Firestore)
                const subtotal = saleData.subtotal || 0;
                const discountAmount = saleData.discountAmount || 0;
                const tax = saleData.tax || 0;
                const total = saleData.total || 0;
                const refundAmount = saleData.refundAmount || 0;
                const paymentCurrency = saleData.paymentCurrency || 'USD';
                
                // Calculate net total (total - refundAmount) - all in USD
                const netTotal = total - refundAmount;
                
                // Calculate total amount from items if not available
                let totalAmount = netTotal;
                if (totalAmount === 0 && saleData.items) {
                    saleData.items.forEach(item => {
                        const itemTotal = (item.price || 0) * (item.qty || 0);
                        totalAmount += itemTotal;
                    });
                }
                
                const items = saleData.items || [];
                
                // Track product sales (all in USD)
                items.forEach(item => {
                    const itemPrice = item.price || 0;
                    const itemQty = item.qty || 0;
                    const itemTotal = itemPrice * itemQty;
                    
                    // Track product sales
                    const sku = item.sku || item.name || 'unknown';
                    const productName = item.name || 'Unknown Product';
                    
                    if (productsMap.has(sku)) {
                        const existing = productsMap.get(sku);
                        existing.sales += itemTotal;
                        existing.quantity += itemQty;
                    } else {
                        productsMap.set(sku, {
                            id: sku,
                            name: productName,
                            sales: itemTotal,
                            quantity: itemQty,
                            price: itemPrice
                        });
                    }
                });
                
                // Create sale object (all values in USD)
                const sale = {
                    id: saleId,
                    createdAt: createdAt,
                    items: items,
                    subtotal: subtotal,
                    discountAmount: discountAmount,
                    tax: tax,
                    total: total,
                    refundAmount: refundAmount,
                    netTotal: netTotal, // total - refundAmount
                    paymentCurrency: paymentCurrency,
                    paymentMethod: saleData.paymentMethod || 'unknown',
                    date: createdAt.toISOString().split('T')[0],
                    month: createdAt.toISOString().substring(0, 7),
                    year: createdAt.getFullYear().toString()
                };
                
                sales.push(sale);
                
                // Aggregate daily sales (use netTotal in USD)
                const dateKey = sale.date;
                dailySalesMap.set(dateKey, (dailySalesMap.get(dateKey) || 0) + sale.netTotal);
                
                // Aggregate monthly sales (use netTotal in USD)
                const monthKey = sale.month;
                monthlySalesMap.set(monthKey, (monthlySalesMap.get(monthKey) || 0) + sale.netTotal);
                
                // Aggregate yearly sales (use netTotal in USD)
                const yearKey = sale.year;
                yearlySalesMap.set(yearKey, (yearlySalesMap.get(yearKey) || 0) + sale.netTotal);
            });
            
            // Convert maps to arrays
            const daily = Array.from(dailySalesMap.entries())
                .map(([date, sales]) => ({ date, sales }))
                .sort((a, b) => new Date(a.date) - new Date(b.date));
            
            const monthly = Array.from(monthlySalesMap.entries())
                .map(([month, sales]) => ({ month, sales }))
                .sort((a, b) => a.month.localeCompare(b.month));
            
            const yearly = Array.from(yearlySalesMap.entries())
                .map(([year, sales]) => ({ year, sales }))
                .sort((a, b) => a.year.localeCompare(b.year));
            
            const products = Array.from(productsMap.values())
                .sort((a, b) => b.sales - a.sales);
            
            // Calculate inventory value (sum of all product values in USD)
            // Products are stored with price in USD, quantity is stock count
            const inventoryValue = products.reduce((sum, p) => sum + (p.price * p.quantity), 0);
            const inventoryItems = products.reduce((sum, p) => sum + p.quantity, 0);
            
            const salesData = {
                daily,
                monthly,
                yearly,
                orders: sales, // Sales documents as orders
                products,
                inventory: {
                    value: inventoryValue,
                    items: inventoryItems
                }
            };
            
            DEBUG.performanceEnd('load-sales-firestore');
            if (DEBUG.verbose) {
                DEBUG.log('Sales data processed successfully', 'success', {
                    dailyCount: salesData.daily.length,
                    monthlyCount: salesData.monthly.length,
                    yearlyCount: salesData.yearly.length,
                    ordersCount: salesData.orders.length,
                    productsCount: salesData.products.length,
                    totalSales: sales.reduce((sum, s) => sum + (s.netTotal || 0), 0)
                });
            }
            
            __salesDataMemo.value = salesData;
            __salesDataMemo.fetchedAt = Date.now();
            __salesDataMemo.promise = null;
            return salesData;
    } catch (error) {
        __salesDataMemo.promise = null;
        DEBUG.error('Error loading sales data from Firestore', error);
        console.error('Error loading sales data:', error);
        return getEmptySalesData();
    }
}

function getEmptySalesData() {
    return {
        daily: [],
        monthly: [],
        yearly: [],
        orders: [],
        products: [],
        inventory: {
            value: 0,
            items: 0
        }
    };
}

// Load all required data sources for dashboard calculations with caching
async function loadAllDashboardData() {
    if (DEBUG.verbose) {
        DEBUG.log('Loading all dashboard data sources', 'info');
    }
    DEBUG.performanceStart('load-all-dashboard-data');
    
    try {
        if (!currentCompanyId || !window.firestore) {
            DEBUG.error('Company ID or Firestore not initialized', new Error('Company ID is required'));
            return;
        }

        // Force refresh (skip cache) if URL has ?nocache=1
        try {
            const params = new URLSearchParams(window.location.search || '');
            if (params.get('nocache') === '1') {
                // Clear only once per page load to avoid infinite refresh loops from real-time listeners
                if (!window.__dashboardNoCacheClearedOnce) {
                    CacheManager.clearAllCache();
                    // also clear in-memory memo
                    __salesDataMemo = { promise: null, value: null, fetchedAt: 0 };
                    window.__dashboardNoCacheClearedOnce = true;
                    if (DEBUG.verbose) {
                        DEBUG.log('Cache bypass enabled (?nocache=1) — cleared dashboard caches (once)', 'warning', null, true);
                    }
                }
            }
        } catch (e) {
            // ignore
        }
        
        const { collection, query, orderBy, limit, getDocs, where, Timestamp } = window.firestore;

        // Fast-load strategy:
        // - Prefer cached data (even stale) for instant first paint
        // - Skip "hasChanges" network checks during initial load (they cause multiple extra reads)
        // - Fetch from Firestore only for critical collections (or when cache is missing)
        const urlParams = (() => {
            try { return new URLSearchParams(window.location.search || ''); } catch (e) { return new URLSearchParams(); }
        })();
        const fastLoadEnabled = urlParams.get('fastload') !== '0'; // default ON
        const forceServerAll = urlParams.get('forceserver') === '1';
        const criticalCollections = new Set(['registerReceipts', 'expenses', 'sales', 'products']);

        const withTimeout = (promise, ms, label) => {
            if (!ms || ms <= 0) return promise;
            return new Promise((resolve, reject) => {
                const t = setTimeout(() => {
                    const err = new Error(`Timeout after ${ms}ms${label ? ` (${label})` : ''}`);
                    err.code = 'deadline-exceeded';
                    reject(err);
                }, ms);
                promise.then(
                    (v) => { clearTimeout(t); resolve(v); },
                    (e) => { clearTimeout(t); reject(e); }
                );
            });
        };

        const toNum = (v) => {
            // Accept Firestore numbers and also tolerate stringified numbers like "1,234.50" or "Rf 1,234.50"
            if (v === null || v === undefined) return 0;
            if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
            if (typeof v === 'string') {
                const cleaned = v.trim().replace(/[^0-9.+-]/g, ''); // keep digits, dot, +/-
                if (!cleaned) return 0;
                const n = Number(cleaned);
                return Number.isFinite(n) ? n : 0;
            }
            const n = Number(v);
            return Number.isFinite(n) ? n : 0;
        };

        const isTransientFirestoreError = (err) => {
            const code = err?.code || '';
            const msg = (err?.message || '').toLowerCase();
            return (
                code === 'unavailable' ||
                code === 'deadline-exceeded' ||
                code === 'resource-exhausted' ||
                msg.includes('timed out') ||
                msg.includes('temporarily unavailable') ||
                msg.includes('deadline exceeded')
            );
        };

        const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

        const getDocsWithRetry = async (fn, { retries = 2, baseDelayMs = 800 } = {}) => {
            let lastErr = null;
            for (let attempt = 0; attempt <= retries; attempt++) {
                try {
                    return await fn();
                } catch (err) {
                    lastErr = err;
                    if (!isTransientFirestoreError(err) || attempt === retries) {
                        throw err;
                    }
                    const delay = baseDelayMs * Math.pow(2, attempt);
                    if (DEBUG.verbose) {
                        DEBUG.log('Transient Firestore error; retrying', 'warning', {
                            attempt: attempt + 1,
                            retries,
                            delayMs: delay,
                            code: err?.code,
                            message: err?.message
                        });
                    }
                    await sleep(delay);
                }
            }
            throw lastErr;
        };
        
        // Helper function to load collection with cache
        const loadCollectionWithCache = async (collectionName, collectionPath, queryBuilder, changeCheckField = 'createdAt') => {
            // Try to get from cache first
            const cachedData = CacheManager.getFromCache(collectionName);
            if (cachedData) {
                // Check if there are changes in database
                const hasChanges = await CacheManager.hasChanges(collectionName, collectionPath, (colRef, cacheTimestamp) => {
                    return query(colRef, where(changeCheckField, '>', cacheTimestamp), limit(1));
                });
                
                if (!hasChanges) {
                    DEBUG.log(`Using cached ${collectionName} (no changes detected)`, 'info');
                    return cachedData;
                } else {
                    DEBUG.log(`Cache invalid for ${collectionName} (changes detected)`, 'info');
                }
            }
            
            // Load from database
            const queryObj = queryBuilder(collection(db, 'companies', currentCompanyId, collectionPath));
            const snapshot = await getDocs(queryObj);
            
            // Process snapshot into array
            const data = [];
            snapshot.forEach((doc) => {
                data.push({ id: doc.id, ...doc.data() });
            });
            
            // Save to cache
            CacheManager.saveToCache(collectionName, data);
            
            return data;
        };
        
        // Helper to load a collection with cache checking
        const loadCachedCollection = async (
            collectionName,
            collectionPath,
            buildQuery,
            processData,
            changeCheckField = 'createdAt',
            options = {}
        ) => {
            const {
                allowStaleCache = true,
                skipChangeCheck = fastLoadEnabled, // key perf win
                forceServer = forceServerAll,
                fetchIfNoCache = (!fastLoadEnabled || criticalCollections.has(collectionName)),
                timeoutMs = (criticalCollections.has(collectionName) ? 12000 : 6000)
            } = options;

            // Check cache first (allow stale for instant render)
            const cached = (!forceServer) ? CacheManager.getFromCache(collectionName, { allowStale: allowStaleCache }) : null;
            const cacheInfo = (!forceServer) ? CacheManager.getCacheInfo(collectionName) : null;
            const hasValidFreshCache = !!(cached && cacheInfo && !cacheInfo.isExpired);

            if (cached) {
                // Fast path: if cache is still within duration, do not run "hasChanges" network checks.
                if (skipChangeCheck && hasValidFreshCache) {
                    return processData ? processData(cached) : cached;
                }

                // If cache exists but may be stale/expired, we still prefer returning it quickly in fast-load mode.
                // We'll attempt a refresh, but if it times out we keep the cached data.
            } else if (!fetchIfNoCache) {
                // Fast-load: skip non-critical collection fetches when no cache exists.
                return [];
            }

            // If we have cache and fast-load is enabled, attempt change-check only when not skipping it.
            if (cached && !skipChangeCheck) {
                try {
                    const hasChanges = await withTimeout(
                        CacheManager.hasChanges(collectionName, collectionPath, (colRef, cacheTimestamp) => {
                            return query(colRef, where(changeCheckField, '>', cacheTimestamp), limit(1));
                        }),
                        2500,
                        `hasChanges:${collectionName}`
                    );
                    if (!hasChanges) {
                        return processData ? processData(cached) : cached;
                    }
                } catch (e) {
                    // If change-check fails/times out, keep cached data (don't block the dashboard)
                    if (DEBUG.verbose) {
                        DEBUG.log(`Change check skipped/failed for ${collectionName}; using cached`, 'warning', {
                            error: e?.message || String(e)
                        });
                    }
                    return processData ? processData(cached) : cached;
                }
            }
            
            // Load from database
            const colRef = collection(db, 'companies', currentCompanyId, collectionPath);
            const queryObj = buildQuery(colRef);
            let snapshot;
            try {
                snapshot = await withTimeout(
                    getDocsWithRetry(() => getDocs(queryObj), { retries: 2, baseDelayMs: 800 }),
                    timeoutMs,
                    `getDocs:${collectionName}`
                );
            } catch (err) {
                // Some collections may contain docs missing the orderBy field (Firestore will exclude them),
                // or may require an index; don't let one query blank the whole dashboard.
                const fallbackLimitByCollection = {
                    registerReceipts: 5000,
                    expenses: 5000,
                    products: 5000,
                    ownerWithdrawals: 2000,
                    completedPayrollTransfers: 2000,
                    sales: 1000,
                    registers: 2000,
                    inventoryApprovalRequests: 500,
                    salesApprovalRequests: 500
                };
                const fallbackLimit = fallbackLimitByCollection[collectionName] || 2000;
                DEBUG.error(`${collectionName} query failed; falling back to non-orderBy query`, err);
                try {
                    snapshot = await withTimeout(
                        getDocsWithRetry(
                            () => getDocs(query(colRef, limit(fallbackLimit))),
                            { retries: 2, baseDelayMs: 800 }
                        ),
                        timeoutMs,
                        `fallbackGetDocs:${collectionName}`
                    );
                } catch (fallbackErr) {
                    // Still fail: return empty array so Promise.allSettled can continue.
                    DEBUG.error(`${collectionName} fallback query also failed`, fallbackErr);
                    // If we had cached data, keep it rather than dropping to empty.
                    if (cached) return processData ? processData(cached) : cached;
                    return [];
                }
            }
            
            // Process raw documents
            const rawData = [];
            snapshot.forEach((doc) => {
                rawData.push({ id: doc.id, ...doc.data() });
            });
            
            // Process data if processor provided
            const processedData = processData ? processData(rawData) : rawData;
            
            // Cache the processed data
            CacheManager.saveToCache(collectionName, processedData);
            
            return processedData;
        };
        
        // Process functions for each collection type
        const processRegisterReceipts = (rawData) => {
            return rawData.map(item => {
                let receivedAt = item.receivedAt;
                if (receivedAt && receivedAt.toDate) {
                    receivedAt = receivedAt.toDate();
                } else if (receivedAt && typeof receivedAt === 'string') {
                    receivedAt = new Date(receivedAt);
                } else {
                    receivedAt = new Date();
                }

                // Keep extra fields for accurate debugging (receipts are small; safe to cache)
                let createdAt = item.createdAt;
                if (createdAt && createdAt.toDate) {
                    createdAt = createdAt.toDate();
                } else if (createdAt && typeof createdAt === 'string') {
                    createdAt = new Date(createdAt);
                } else {
                    createdAt = null;
                }

                return {
                    id: item.id,
                    registerId: item.registerId || '',
                    expectedMVR: toNum(item.expectedMVR),
                    expectedUSD: toNum(item.expectedUSD),
                    isFullyReceived: !!item.isFullyReceived,
                    notes: item.notes ?? null,
                    receivedBy: item.receivedBy ?? null,
                    createdAt: createdAt,
                    receivedMVRCash: toNum(item.receivedMVRCash),
                    receivedUSDCash: toNum(item.receivedUSDCash),
                    receivedEURCash: toNum(item.receivedEURCash),
                    receivedBankTransferMVR: toNum(item.receivedBankTransferMVR),
                    receivedBankTransferUSD: toNum(item.receivedBankTransferUSD),
                    receivedCardUSD: toNum(item.receivedCardUSD),
                    receivedMVR: toNum(item.receivedMVR),
                    receivedUSD: toNum(item.receivedUSD),
                    receivedAt: receivedAt
                };
            });
        };
        
        const processExpenses = (rawData) => {
            return rawData.map(item => {
                let createdAt = item.createdAt;
                if (createdAt && createdAt.toDate) {
                    createdAt = createdAt.toDate();
                } else if (createdAt && typeof createdAt === 'string') {
                    createdAt = new Date(createdAt);
                } else {
                    createdAt = new Date();
                }
                return {
                    id: item.id,
                    amount: toNum(item.amount),
                    createdAt: createdAt
                };
            });
        };
        
        const processProducts = (rawData) => {
            return rawData.map(item => ({
                id: item.id,
                costPrice: toNum(item.costPrice),
                currentStock: toNum(item.currentStock)
            }));
        };

        // Keep cached collections small (avoid localStorage quota issues)
        const toDateSafe = (value) => {
            if (!value) return null;
            if (value instanceof Date) return value;
            if (value?.toDate) return value.toDate();
            if (typeof value === 'number') return new Date(value);
            if (typeof value === 'string') return new Date(value);
            if (value?.seconds) return new Date(value.seconds * 1000);
            return null;
        };

        const processOwnerWithdrawals = (rawData) => {
            return rawData.map(item => ({
                id: item.id,
                amount: item.amount || 0,
                createdAt: toDateSafe(item.createdAt)?.toISOString() || null
            }));
        };

        const processCompletedPayrollTransfers = (rawData) => {
            return rawData.map(item => ({
                id: item.id,
                netAmount: item.netAmount || 0,
                status: item.status || '',
                createdAt: toDateSafe(item.createdAt)?.toISOString() || null
            }));
        };

        const processSalesForCache = (rawData) => {
            // IMPORTANT: do not store sale.items in localStorage (can be huge)
            return rawData.map(item => ({
                id: item.id,
                total: item.total || 0,
                refundAmount: item.refundAmount || 0,
                paymentCurrency: item.paymentCurrency || 'USD',
                paymentMethod: item.paymentMethod || 'unknown',
                status: item.status || 'completed',
                isFOC: item.isFOC || false,
                createdAt: toDateSafe(item.createdAt)?.toISOString() || null
            }));
        };

        const processRegistersForCache = (rawData) => {
            // Keep the small set of numeric fields needed for revenue reconciliation / debugging.
            return rawData.map(item => ({
                id: item.id,
                isOpen: item.isOpen || false,
                openedAt: toDateSafe(item.openedAt)?.toISOString() || null,
                closedAt: toDateSafe(item.closedAt)?.toISOString() || null,
                openingBalanceMVR: toNum(item.openingBalanceMVR),
                openingBalanceUSD: toNum(item.openingBalanceUSD),
                totalCashSalesMVR: toNum(item.totalCashSalesMVR),
                totalCashSalesUSD: toNum(item.totalCashSalesUSD),
                // Some register docs may store expected totals directly
                expectedMVR: toNum(item.expectedMVR),
                expectedUSD: toNum(item.expectedUSD)
            }));
        };

        const processInventoryApprovalRequestsForCache = (rawData) => {
            // Keep only fields we display/use
            return rawData.map(item => ({
                id: item.id,
                status: item.status || 'pending',
                productName: item.productName || 'Unknown',
                createdAt: toDateSafe(item.createdAt)?.toISOString() || null
            }));
        };

        const processSalesApprovalRequestsForCache = (rawData) => {
            return rawData.map(item => ({
                id: item.id,
                status: item.status || 'pending',
                createdAt: toDateSafe(item.createdAt)?.toISOString() || null
            }));
        };
        
        // Load all collections with caching
        const results = await Promise.allSettled([
            // IMPORTANT: use receivedAt for cache-change detection (it will update on edits and is required in the schema)
            loadCachedCollection('registerReceipts', 'registerReceipts', 
                // Do NOT orderBy(receivedAt): docs missing receivedAt will be excluded from the results.
                // Prefer createdAt for stable ordering and completeness.
                (colRef) => query(colRef, orderBy('createdAt', 'desc'), limit(5000)),
                processRegisterReceipts, 'receivedAt'),
            loadCachedCollection('expenses', 'expenses',
                // Avoid unbounded reads (expenses can grow large)
                (colRef) => query(colRef, orderBy('date', 'desc'), limit(5000)),
                processExpenses, 'date'),
            loadCachedCollection('products', 'products',
                // Avoid unbounded reads; products can grow large and slow down the dashboard
                (colRef) => query(colRef, limit(5000)),
                processProducts, 'createdAt'),
            loadCachedCollection('ownerWithdrawals', 'ownerWithdrawals',
                (colRef) => query(colRef, orderBy('createdAt', 'desc'), limit(2000)),
                processOwnerWithdrawals, 'createdAt'),
            loadCachedCollection('completedPayrollTransfers', 'payrollTransfers',
                (colRef) => query(colRef, where('status', '==', 'completed'), limit(2000)),
                processCompletedPayrollTransfers, 'createdAt'),
            loadCachedCollection('sales', 'sales',
                (colRef) => query(colRef, orderBy('createdAt', 'desc'), limit(1000)),
                processSalesForCache, 'createdAt'),
            loadCachedCollection('registers', 'registers',
                (colRef) => query(colRef, orderBy('openedAt', 'desc'), limit(500)),
                processRegistersForCache, 'openedAt'),
            loadCachedCollection('inventoryApprovalRequests', 'inventoryApprovalRequests',
                (colRef) => query(colRef, orderBy('createdAt', 'desc'), limit(200)),
                processInventoryApprovalRequestsForCache, 'createdAt'),
            loadCachedCollection('salesApprovalRequests', 'salesApprovalRequests',
                (colRef) => query(colRef, orderBy('createdAt', 'desc'), limit(200)),
                processSalesApprovalRequestsForCache, 'createdAt')
        ]);

        const unwrapSettled = (idx, name) => {
            const r = results[idx];
            if (r?.status === 'fulfilled') return r.value || [];
            // Always log these: they explain "why everything is zero"
            console.error(`[Dashboard] Failed loading ${name}:`, r?.reason);
            DEBUG.error(`Failed loading ${name}`, r?.reason || new Error('Unknown error'));
            return [];
        };

        const registerReceiptsData = unwrapSettled(0, 'registerReceipts');
        const expensesData = unwrapSettled(1, 'expenses');
        const productsData = unwrapSettled(2, 'products');
        const ownerWithdrawalsData = unwrapSettled(3, 'ownerWithdrawals');
        const completedPayrollTransfersData = unwrapSettled(4, 'completedPayrollTransfers');
        const salesData = unwrapSettled(5, 'sales');
        const registersData = unwrapSettled(6, 'registers');
        const inventoryApprovalRequestsData = unwrapSettled(7, 'inventoryApprovalRequests');
        const salesApprovalRequestsData = unwrapSettled(8, 'salesApprovalRequests');
        
        // Assign to dashboardData
        dashboardData.registerReceipts = registerReceiptsData || [];
        dashboardData.expenses = expensesData || [];
        dashboardData.products = productsData || [];
        // These collections are already compacted for caching; just normalize date fields for runtime.
        dashboardData.ownerWithdrawals = (ownerWithdrawalsData || []).map(item => ({
            id: item.id,
            amount: item.amount || 0,
            createdAt: toDateSafe(item.createdAt) || new Date()
        }));

        dashboardData.completedPayrollTransfers = (completedPayrollTransfersData || []).map(item => ({
            id: item.id,
            netAmount: item.netAmount || 0,
            createdAt: toDateSafe(item.createdAt) || new Date()
        }));

        dashboardData.sales = (salesData || []).map(item => {
            const createdAt = toDateSafe(item.createdAt) || new Date();
            const total = item.total || 0;
            const refundAmount = item.refundAmount || 0;
            return {
                id: item.id,
                netTotal: total - refundAmount,
                total: total,
                paymentCurrency: item.paymentCurrency || 'USD',
                paymentMethod: item.paymentMethod || 'unknown',
                status: item.status || 'completed',
                isFOC: item.isFOC || false,
                createdAt: createdAt
            };
        });

        dashboardData.registers = (registersData || []).map(item => {
            const openedAt = toDateSafe(item.openedAt) || new Date();
            const closedAt = toDateSafe(item.closedAt);

            // Compute expected totals if not present
            const openingBalanceMVR = toNum(item.openingBalanceMVR);
            const openingBalanceUSD = toNum(item.openingBalanceUSD);
            const totalCashSalesMVR = toNum(item.totalCashSalesMVR);
            const totalCashSalesUSD = toNum(item.totalCashSalesUSD);
            const expectedMVR = toNum(item.expectedMVR) || (openingBalanceMVR + totalCashSalesMVR);
            const expectedUSD = toNum(item.expectedUSD) || (openingBalanceUSD + totalCashSalesUSD);

            return {
                id: item.id,
                isOpen: item.isOpen || false,
                openedAt,
                closedAt,
                openingBalanceMVR,
                openingBalanceUSD,
                totalCashSalesMVR,
                totalCashSalesUSD,
                expectedMVR,
                expectedUSD
            };
        });

        dashboardData.inventoryApprovalRequests = (inventoryApprovalRequestsData || []).map(item => ({
            id: item.id,
            status: item.status || 'pending',
            productName: item.productName || 'Unknown',
            createdAt: toDateSafe(item.createdAt) || new Date()
        }));

        dashboardData.salesApprovalRequests = (salesApprovalRequestsData || []).map(item => ({
            id: item.id,
            status: item.status || 'pending',
            createdAt: toDateSafe(item.createdAt) || new Date()
        }));

        // KPI aggregates (no limits): compute full-collection sums from the server.
        // This avoids being wrong when UI reads are capped (e.g. limit(5000)).
        try {
            const canAgg = !!(window.firestore?.getAggregateFromServer && window.firestore?.sum);
            if (DEBUG.verbose) {
                DEBUG.log('Aggregate availability', 'info', { canAgg });
            }
            const expensesRejected = results?.[1]?.status === 'rejected';

            if (canAgg) {
                const { collection, query, getAggregateFromServer, sum } = window.firestore;
                const receiptsCol = collection(db, 'companies', currentCompanyId, 'registerReceipts');
                const agg = await getAggregateFromServer(query(receiptsCol), {
                    // Breakdown fields
                    sum_receivedMVRCash: sum('receivedMVRCash'),
                    sum_receivedBankTransferMVR: sum('receivedBankTransferMVR'),
                    sum_receivedUSDCash: sum('receivedUSDCash'),
                    sum_receivedBankTransferUSD: sum('receivedBankTransferUSD'),
                    sum_receivedCardUSD: sum('receivedCardUSD'),
                    sum_receivedEURCash: sum('receivedEURCash'),
                    // Legacy fields
                    sum_receivedMVR: sum('receivedMVR'),
                    sum_receivedUSD: sum('receivedUSD'),
                    // Expected fields (optional)
                    sum_expectedMVR: sum('expectedMVR'),
                    sum_expectedUSD: sum('expectedUSD')
                });

                const d = agg.data();
                dashboardData.registerReceiptsSummary = {
                    source: 'aggregate',
                    sums: {
                        receivedMVRCash: d.sum_receivedMVRCash || 0,
                        receivedBankTransferMVR: d.sum_receivedBankTransferMVR || 0,
                        receivedUSDCash: d.sum_receivedUSDCash || 0,
                        receivedBankTransferUSD: d.sum_receivedBankTransferUSD || 0,
                        receivedCardUSD: d.sum_receivedCardUSD || 0,
                        receivedEURCash: d.sum_receivedEURCash || 0,
                        receivedMVR: d.sum_receivedMVR || 0,
                        receivedUSD: d.sum_receivedUSD || 0,
                        expectedMVR: d.sum_expectedMVR || 0,
                        expectedUSD: d.sum_expectedUSD || 0
                    },
                    computedAt: new Date().toISOString()
                };

                if (DEBUG.verbose) {
                    DEBUG.log('Register receipts aggregate summary loaded (full collection)', 'info', dashboardData.registerReceiptsSummary, true);
                }
            }

            if (canAgg && expensesRejected && (!dashboardData.expenses || dashboardData.expenses.length === 0)) {
                const { collection, query, getAggregateFromServer, sum } = window.firestore;
                const expensesCol = collection(db, 'companies', currentCompanyId, 'expenses');
                const agg = await getAggregateFromServer(query(expensesCol), {
                    sum_amount: sum('amount')
                });
                const d = agg.data();
                dashboardData.expensesSummary = {
                    source: 'aggregate',
                    totalAmountMVR: d.sum_amount || 0,
                    computedAt: new Date().toISOString()
                };
                if (DEBUG.verbose) {
                    DEBUG.log('Expenses aggregate summary loaded (fallback)', 'warning', dashboardData.expensesSummary, true);
                }
            }
        } catch (e) {
            // If aggregates fail, keep going with whatever we have.
            console.error('[Dashboard] Aggregate KPI computation failed:', e);
            DEBUG.error('Aggregate KPI fallback failed', e);
        }

        // Finish + debug summary
        DEBUG.performanceEnd('load-all-dashboard-data');

        if (DEBUG.verbose) {
            DEBUG.log('All dashboard data loaded successfully (cached loader)', 'success', {
                registerReceipts: dashboardData.registerReceipts.length,
                expenses: dashboardData.expenses.length,
                products: dashboardData.products.length,
                ownerWithdrawals: dashboardData.ownerWithdrawals.length,
                completedPayrollTransfers: dashboardData.completedPayrollTransfers.length,
                sales: dashboardData.sales.length,
                registers: dashboardData.registers.length,
                inventoryApprovalRequests: dashboardData.inventoryApprovalRequests.length,
                salesApprovalRequests: dashboardData.salesApprovalRequests.length
            });
        }

        DEBUG.setData('dashboardData', dashboardData);
        return dashboardData;
    } catch (error) {
        DEBUG.error('Error loading dashboard data', error);
        console.error('Error loading dashboard data:', error);
        console.error('Error stack:', error.stack);
        // Return empty data structure instead of throwing
        return {
            registerReceipts: [],
            expenses: [],
            products: [],
            ownerWithdrawals: [],
            completedPayrollTransfers: [],
            sales: [],
            registers: [],
            inventoryApprovalRequests: [],
            salesApprovalRequests: [],
            registerReceiptsSummary: null,
            expensesSummary: null
        };
    }
}

// No need to initialize empty data in Firestore - it's calculated from actual sales

// Helper function to add a new sale to Firestore
async function addSaleToFirestore(saleData) {
    DEBUG.log('Adding sale to Firestore', 'info', saleData);
    DEBUG.performanceStart('add-sale');
    
    try {
        if (!currentCompanyId || !window.firestore) {
            throw new Error('Company ID or Firestore not initialized');
        }
        
        const { collection, addDoc, Timestamp } = window.firestore;
        
        // Prepare sale document
        const saleDoc = {
            items: saleData.items || [],
            createdAt: saleData.createdAt ? Timestamp.fromDate(new Date(saleData.createdAt)) : Timestamp.now(),
            ...saleData
        };
        
        // Remove id if present (Firestore will generate it)
        delete saleDoc.id;
        
        const salesRef = collection(db, 'companies', currentCompanyId, 'sales');
        const docRef = await addDoc(salesRef, saleDoc);
        
        DEBUG.log(`Sale added successfully with ID: ${docRef.id}`, 'success');
        DEBUG.performanceEnd('add-sale');
        
        return docRef.id;
    } catch (error) {
        DEBUG.error('Error adding sale to Firestore', error);
        console.error('Error adding sale to Firestore:', error);
        throw error;
    }
}

// Note: Product sales and inventory are calculated from sales data in Firestore
// No separate update functions needed as they're derived from the sales collection

// Calculate Total Expenses
// Based on expenses.js logic: sum all expense amounts
// Expenses are stored in MVR, so no conversion needed
function calculateTotalExpenses() {
    let totalExpensesMVR = 0;
    
    if (!dashboardData.expenses || dashboardData.expenses.length === 0) {
        // Fallback when Firestore reads time out: use aggregate summary if available
        if (dashboardData?.expensesSummary?.totalAmountMVR != null) {
            return Number(dashboardData.expensesSummary.totalAmountMVR) || 0;
        }
        return 0;
    }
    
    dashboardData.expenses.forEach(expense => {
        const amount = expense.amount || 0;
        totalExpensesMVR += amount;
    });
    
    return totalExpensesMVR;
}

// Calculate Total Cost (Inventory cost) in MVR
// Based on inventory.js: costPrice is stored in MVR, so NO conversion is needed.
// Total Cost = Σ (currentStock × costPrice)
function calculateTotalCost() {
    if (!dashboardData.products || dashboardData.products.length === 0) {
        return 0;
    }

    return dashboardData.products.reduce((sum, product) => {
        const stock = product.currentStock || 0;
        const costPriceMVR = product.costPrice || 0; // already MVR
        return sum + (stock * costPriceMVR);
    }, 0);
}

// Calculate Total Orders (Bills count)
// Based on bill-history.js: bills are loaded from companies/{companyId}/sales ordered by createdAt desc (limit 500)
// Total Orders = number of sales documents loaded (includes FOC bills too)
function calculateTotalOrders(salesData) {
    return salesData?.orders?.length || 0;
}

// Calculate Total Sales (MVR) based on Bill History rules
// - All amounts stored in Firestore are USD
// - Exclude FOC bills
// - Exclude refunds by subtracting refundAmount (netTotal = total - refundAmount)
// - Display in MVR on dashboard: USD × 16
function calculateTotalSalesMVRFromBills(salesData) {
    const orders = salesData?.orders || [];
    if (!orders.length) {
        if (DEBUG.verbose) {
            DEBUG.log(
                'Total Sales debug (Bill History rules)',
                'info',
                {
                    totalBillsFound: 0,
                    includedBillsCount: 0,
                    excluded: { focCount: 0, refundedStatusCount: 0, cancelledStatusCount: 0 },
                    refunds: { billsWithRefundAmount: 0 },
                    totals: { totalUSD: 0, totalMVR: 0 }
                },
                true
            );
        }
        window.__dashboardDebug.totalSales = {
            totalBillsFound: 0,
            includedBillsCount: 0,
            excluded: { focCount: 0, refundedStatusCount: 0, cancelledStatusCount: 0 },
            refunds: { billsWithRefundAmount: 0 },
            totals: { totalUSD: 0, totalMVR: 0 }
        };
        return 0;
    }

    let totalUSD = 0;

    // Debug counters (bill-history style)
    const totalBillsFound = orders.length;
    let focCount = 0;
    let refundedStatusCount = 0;
    let cancelledStatusCount = 0;
    let billsWithRefundAmount = 0; // informational (can be partial refunds)
    let includedBillsCount = 0;

    orders.forEach((bill) => {
        const isFOC = !!bill?.isFOC;
        if (isFOC) {
            focCount++;
            return;
        }

        const status = String(bill?.status || '').toLowerCase();
        if (status === 'refunded') {
            refundedStatusCount++;
            return;
        }
        if (status === 'cancelled') {
            cancelledStatusCount++;
            return;
        }

        const refundAmount = bill?.refundAmount || 0;
        if (refundAmount > 0) {
            billsWithRefundAmount++;
        }

        const netUSD = (bill?.netTotal ?? ((bill?.total || 0) - refundAmount)) || 0;
        const safeNetUSD = Math.max(0, netUSD);
        totalUSD += safeNetUSD;
        includedBillsCount++;
    });

    if (DEBUG.verbose) {
        DEBUG.log(
            'Total Sales debug (Bill History rules)',
            'info',
            {
                totalBillsFound,
                includedBillsCount,
                excluded: {
                    focCount,
                    refundedStatusCount,
                    cancelledStatusCount
                },
                refunds: {
                    billsWithRefundAmount
                },
                totals: {
                    totalUSD,
                    totalMVR: totalUSD * USD_TO_MVR
                }
            },
            true
        );
    }

    window.__dashboardDebug.totalSales = {
        totalBillsFound,
        includedBillsCount,
        excluded: {
            focCount,
            refundedStatusCount,
            cancelledStatusCount
        },
        refunds: {
            billsWithRefundAmount
        },
        totals: {
            totalUSD,
            totalMVR: totalUSD * USD_TO_MVR
        }
    };

    return totalUSD * USD_TO_MVR;
}

// Bank transfer sales total (MVR) based on Bill History rules
// - Uses the same exclusions as Total Sales (exclude FOC, refunded status, cancelled status)
// - Uses netTotal (or total - refundAmount) in USD and converts to MVR (USD × 16)
// - Includes only paymentMethod that indicates bank transfer
function calculateBankTransferSalesMVRFromBills(salesData) {
    const orders = salesData?.orders || [];
    if (!orders.length) {
        window.__dashboardDebug = window.__dashboardDebug || {};
        window.__dashboardDebug.bankTransferSales = { totalBillsFound: 0, includedBillsCount: 0, totalUSD: 0, totalMVR: 0 };
        return 0;
    }

    const totalBillsFound = orders.length;
    let includedBillsCount = 0;
    let excludedByStatus = 0;
    let excludedByFOC = 0;
    let excludedByMethod = 0;
    let totalUSD = 0;

    const isBankTransfer = (method) => {
        const m = String(method || '').trim().toLowerCase();
        if (!m) return false;
        // common variants seen in UIs / legacy data
        return (
            m === 'bank' ||
            m === 'bank transfer' ||
            m === 'bank_transfer' ||
            m === 'banktransfer' ||
            m === 'transfer' ||
            m === 'banktransferusd' ||
            m.includes('bank')
        );
    };

    orders.forEach((bill) => {
        const isFOC = !!bill?.isFOC;
        if (isFOC) {
            excludedByFOC++;
            return;
        }

        const status = String(bill?.status || '').toLowerCase();
        if (status === 'refunded' || status === 'cancelled') {
            excludedByStatus++;
            return;
        }

        if (!isBankTransfer(bill?.paymentMethod)) {
            excludedByMethod++;
            return;
        }

        const refundAmount = bill?.refundAmount || 0;
        const netUSD = (bill?.netTotal ?? ((bill?.total || 0) - refundAmount)) || 0;
        const safeNetUSD = Math.max(0, netUSD);
        totalUSD += safeNetUSD;
        includedBillsCount++;
    });

    window.__dashboardDebug = window.__dashboardDebug || {};
    window.__dashboardDebug.bankTransferSales = {
        totalBillsFound,
        includedBillsCount,
        excluded: {
            excludedByFOC,
            excludedByStatus,
            excludedByMethod
        },
        totals: {
            totalUSD,
            totalMVR: totalUSD * USD_TO_MVR
        }
    };

    return totalUSD * USD_TO_MVR;
}

// Register Receipts "Received Total (Excluding Bank Transfers)" in MVR
// Matches register-receipts.js summary card behavior:
// - Convert USD fields to MVR using ×16
// - EUR cash converted directly to MVR using ×16
// - Exclude bank transfer amounts (both MVR and USD)
// - Source of truth: use "marked as received" totals (receivedMVR/receivedUSD) when present
//   and exclude bank transfer components from those totals.
// - Fallback: if totals are missing, use breakdown fields.
function calculateActualRevenueMVRFromRegisterReceiptsExclBankTransferMVR() {
    const receipts = dashboardData.registerReceipts || [];

    // Preferred: use Firestore aggregate summary if available (covers full collection; no client-side limits)
    // This avoids being wrong when the UI loader caps reads (e.g. limit(5000)).
    const agg = dashboardData?.registerReceiptsSummary;
    if (agg?.source === 'aggregate' && agg?.sums) {
        const s = agg.sums;
        const totalMVR = Math.max(
            0,
            (Number(s.receivedMVR) || 0) -
                (Number(s.receivedBankTransferMVR) || 0) +
                ((Math.max(0, (Number(s.receivedUSD) || 0) - (Number(s.receivedBankTransferUSD) || 0))) * USD_TO_MVR) +
                ((Number(s.receivedEURCash) || 0) * EUR_TO_MVR)
        );

        // Keep debug in a consistent shape
        window.__dashboardDebug = window.__dashboardDebug || {};
        window.__dashboardDebug.actualRevenueExclBank = {
            source: 'aggregate',
            totals: {
                receivedMVR: Number(s.receivedMVR) || 0,
                receivedUSD: Number(s.receivedUSD) || 0,
                receivedEURCash: Number(s.receivedEURCash) || 0,
                excludedBankMVR: Number(s.receivedBankTransferMVR) || 0,
                excludedBankUSD: Number(s.receivedBankTransferUSD) || 0,
                totalMVR: Number(totalMVR.toFixed(2))
            },
            computedAt: agg.computedAt || null
        };

        return totalMVR;
    }

    // Fast path: if receipts not loaded, use aggregate summary if available
    if (!receipts.length) {
        const s = dashboardData?.registerReceiptsSummary?.sums;
        if (!s) return 0;

        const mvrCash = Number(s.receivedMVRCash) || 0;
        const usdTotal = (Number(s.receivedUSDCash) || 0) + (Number(s.receivedCardUSD) || 0);
        const eurTotalMVR = (Number(s.receivedEURCash) || 0) * EUR_TO_MVR;

        // Exclude bank transfers by omitting them from the MVR and USD components
        const totalMVR = mvrCash + (usdTotal * USD_TO_MVR) + eurTotalMVR;

        window.__dashboardDebug = window.__dashboardDebug || {};
        window.__dashboardDebug.actualRevenueExclBank = {
            source: 'aggregate',
            totals: {
                mvrCash,
                usdTotal,
                eurCash: Number(s.receivedEURCash) || 0,
                totalMVR,
                excludedBankMVR: Number(s.receivedBankTransferMVR) || 0,
                excludedBankUSD: Number(s.receivedBankTransferUSD) || 0
            }
        };

        return totalMVR;
    }

    if (DEBUG.verbose) {
        DEBUG.log(
            'Actual Revenue using loaded registerReceipts docs (may be limited). Aggregate summary not available.',
            'warning',
            { loadedReceipts: receipts.length, summarySource: dashboardData?.registerReceiptsSummary?.source || null }
        );
    }

    let totalMVR = 0;
    let excludedBankMVR = 0;
    let excludedBankUSD = 0;
    let usedTotalsCount = 0;
    let usedBreakdownFallbackCount = 0;

    receipts.forEach((r) => {
        const mvrCash = Number(r.receivedMVRCash || 0);
        const mvrBank = Number(r.receivedBankTransferMVR || 0);

        const usdCash = Number(r.receivedUSDCash || 0);
        const usdBank = Number(r.receivedBankTransferUSD || 0);
        const usdCard = Number(r.receivedCardUSD || 0);
        const eurCash = Number(r.receivedEURCash || 0);

        const hasTotalsFields = ('receivedMVR' in r) || ('receivedUSD' in r);
        const receivedMVRTotal = Number(r.receivedMVR || 0);
        const receivedUSDTotal = Number(r.receivedUSD || 0);

        // Prefer totals (what was "marked as received"), exclude bank transfer components.
        if (hasTotalsFields) {
            const adjustedMVR = Math.max(0, receivedMVRTotal - mvrBank);
            const adjustedUSD = Math.max(0, receivedUSDTotal - usdBank);
            const eurTotalMVR = eurCash * EUR_TO_MVR; // EUR is separate in schema
            totalMVR += adjustedMVR + (adjustedUSD * USD_TO_MVR) + eurTotalMVR;
            excludedBankMVR += mvrBank;
            excludedBankUSD += usdBank;
            usedTotalsCount++;
            return;
        }

        // Fallback to breakdown if totals are missing.
        const hasAnyBreakdown =
            mvrCash !== 0 ||
            mvrBank !== 0 ||
            usdCash !== 0 ||
            usdBank !== 0 ||
            usdCard !== 0 ||
            eurCash !== 0;

        if (hasAnyBreakdown) {
            const usdTotal = usdCash + usdCard; // exclude bank transfer USD
            const eurTotalMVR = eurCash * EUR_TO_MVR;
            totalMVR += mvrCash + (usdTotal * USD_TO_MVR) + eurTotalMVR;
            excludedBankMVR += mvrBank;
            excludedBankUSD += usdBank;
            usedBreakdownFallbackCount++;
        }
    });

    window.__dashboardDebug = window.__dashboardDebug || {};
    window.__dashboardDebug.actualRevenueExclBank = {
        source: 'docs',
        totals: {
            totalMVR: Number(totalMVR.toFixed(2)),
            excludedBankMVR: Number(excludedBankMVR.toFixed(2)),
            excludedBankUSD: Number(excludedBankUSD.toFixed(2))
        },
        counts: { usedTotalsCount, usedBreakdownFallbackCount, receiptsCount: receipts.length }
    };

    return totalMVR;
}

// Detailed breakdown for debugging "Actual Revenue (Excluding Bank Transfers)" calculations.
// Returns per-receipt rows that explain how the total was formed.
function buildActualRevenueExclBankTransferBreakdown() {
    const receipts = dashboardData.registerReceipts || [];
    const rows = [];

    // If we have aggregate sums, expose them (this represents the full collection with no client-side limits).
    const agg = dashboardData?.registerReceiptsSummary;
    if (agg?.source === 'aggregate' && agg?.sums) {
        const s = agg.sums;
        const includedMVR =
            Math.max(0, (Number(s.receivedMVR) || 0) - (Number(s.receivedBankTransferMVR) || 0)) +
            (Math.max(0, (Number(s.receivedUSD) || 0) - (Number(s.receivedBankTransferUSD) || 0)) * USD_TO_MVR) +
            ((Number(s.receivedEURCash) || 0) * EUR_TO_MVR);

        const excludedBankMVR = Number(s.receivedBankTransferMVR) || 0;
        const excludedBankUSD = Number(s.receivedBankTransferUSD) || 0;
        const excludedBankUSD_MVR = excludedBankUSD * USD_TO_MVR;

        return {
            source: 'aggregate',
            fx: { USD_TO_MVR, EUR_TO_MVR },
            totals: {
                includedMVR: Number(includedMVR.toFixed(2)),
                excludedBankMVR: Number(excludedBankMVR.toFixed(2)),
                excludedBankUSD: Number(excludedBankUSD.toFixed(2)),
                excludedBankUSD_MVR: Number(excludedBankUSD_MVR.toFixed(2)),
                totalMVR: Number(includedMVR.toFixed(2)),
                totalIfIncludeBankTransfersMVR: Number((includedMVR + excludedBankMVR + excludedBankUSD_MVR).toFixed(2))
            },
            rows: [],
            computedAt: agg.computedAt || null
        };
    }

    // If no docs loaded, expose aggregate-based totals (if available)
    if (!receipts.length) {
        const s = dashboardData?.registerReceiptsSummary?.sums;
        if (!s) {
            return {
                source: 'none',
                fx: { USD_TO_MVR, EUR_TO_MVR },
                totals: {
                    includedMVR: 0,
                    excludedBankMVR: 0,
                    excludedBankUSD: 0,
                    excludedBankUSD_MVR: 0,
                    totalMVR: 0,
                    totalIfIncludeBankTransfersMVR: 0
                },
                rows: []
            };
        }

        const includedMVR =
            (Number(s.receivedMVRCash) || 0) +
            ((Number(s.receivedUSDCash) || 0) * USD_TO_MVR) +
            ((Number(s.receivedCardUSD) || 0) * USD_TO_MVR) +
            ((Number(s.receivedEURCash) || 0) * EUR_TO_MVR);

        const excludedBankMVR = Number(s.receivedBankTransferMVR) || 0;
        const excludedBankUSD = Number(s.receivedBankTransferUSD) || 0;
        const excludedBankUSD_MVR = excludedBankUSD * USD_TO_MVR;
        const totalMVR = includedMVR;

        return {
            source: 'aggregate',
            fx: { USD_TO_MVR, EUR_TO_MVR },
            totals: {
                includedMVR: Number(includedMVR.toFixed(2)),
                excludedBankMVR: Number(excludedBankMVR.toFixed(2)),
                excludedBankUSD: Number(excludedBankUSD.toFixed(2)),
                excludedBankUSD_MVR: Number(excludedBankUSD_MVR.toFixed(2)),
                totalMVR: Number(totalMVR.toFixed(2)),
                totalIfIncludeBankTransfersMVR: Number((includedMVR + excludedBankMVR + excludedBankUSD_MVR).toFixed(2))
            },
            rows: []
        };
    }

    let includedMVR = 0;
    let excludedBankMVR = 0;
    let excludedBankUSD = 0;

    receipts.forEach((r) => {
        const id = r.id || r.receiptId || r.receiptID || r._id || '';
        const registerId = r.registerId || r.registerID || '';
        const receivedAt =
            r.receivedAt?.toDate ? r.receivedAt.toDate().toISOString() :
            (typeof r.receivedAt === 'string' ? r.receivedAt : (r.receivedAt || ''));

        const mvrCash = Number(r.receivedMVRCash || 0);
        const mvrBank = Number(r.receivedBankTransferMVR || 0);
        const usdCash = Number(r.receivedUSDCash || 0);
        const usdBank = Number(r.receivedBankTransferUSD || 0);
        const usdCard = Number(r.receivedCardUSD || 0);
        const eurCash = Number(r.receivedEURCash || 0);

        const legacyMVR = Number(r.receivedMVR || 0);
        const legacyUSD = Number(r.receivedUSD || 0);

        const hasAnyBreakdown =
            mvrCash !== 0 ||
            mvrBank !== 0 ||
            usdCash !== 0 ||
            usdBank !== 0 ||
            usdCard !== 0 ||
            eurCash !== 0;

        const hasTotalsFields = ('receivedMVR' in r) || ('receivedUSD' in r);

        // Compute both ways for reconciliation
        const breakdownIncludedMVR =
            mvrCash +
            ((usdCash + usdCard) * USD_TO_MVR) +
            (eurCash * EUR_TO_MVR);

        const totalsIncludedMVR =
            Math.max(0, legacyMVR - mvrBank) +
            (Math.max(0, legacyUSD - usdBank) * USD_TO_MVR) +
            (eurCash * EUR_TO_MVR);

        // Source of truth: totals when present; otherwise breakdown
        const mode = hasTotalsFields ? 'totals' : (hasAnyBreakdown ? 'breakdown' : 'empty');
        const contributionMVR =
            mode === 'totals' ? totalsIncludedMVR :
            mode === 'breakdown' ? breakdownIncludedMVR :
            0;

        includedMVR += contributionMVR;
        excludedBankMVR += mvrBank;
        excludedBankUSD += usdBank;

        rows.push({
            id,
            registerId,
            receivedAt,
            mode,
            // Included pieces (as stored)
            receivedMVRCash: mvrCash,
            receivedUSDCash: usdCash,
            receivedCardUSD: usdCard,
            receivedEURCash: eurCash,
            // Excluded pieces (as stored)
            excludedBankTransferMVR: mvrBank,
            excludedBankTransferUSD: usdBank,
            // Legacy totals (for comparison / reconciliation)
            legacy_receivedMVR: legacyMVR,
            legacy_receivedUSD: legacyUSD,
            // Computed
            includedMVR: Number(contributionMVR.toFixed(2)),
            totalsIncludedMVR: Number(totalsIncludedMVR.toFixed(2)),
            breakdownIncludedMVR: Number(breakdownIncludedMVR.toFixed(2)),
            diff_totals_minus_breakdown_MVR: Number((totalsIncludedMVR - breakdownIncludedMVR).toFixed(2)),
            excludedBankUSD_MVR: Number((usdBank * USD_TO_MVR).toFixed(2)),
            totalIfIncludeBankTransfersMVR: Number((contributionMVR + mvrBank + (usdBank * USD_TO_MVR)).toFixed(2))
        });
    });

    const excludedBankUSD_MVR = excludedBankUSD * USD_TO_MVR;
    const totalMVR = includedMVR;

    return {
        source: 'docs',
        fx: { USD_TO_MVR, EUR_TO_MVR },
        totals: {
            includedMVR: Number(includedMVR.toFixed(2)),
            excludedBankMVR: Number(excludedBankMVR.toFixed(2)),
            excludedBankUSD: Number(excludedBankUSD.toFixed(2)),
            excludedBankUSD_MVR: Number(excludedBankUSD_MVR.toFixed(2)),
            totalMVR: Number(totalMVR.toFixed(2)),
            totalIfIncludeBankTransfersMVR: Number((includedMVR + excludedBankMVR + excludedBankUSD_MVR).toFixed(2))
        },
        rows
    };
}

// Calculate Actual Revenue (MVR) from Register Receipts
// Based on register-receipts.js:
// - Each receipt has receivedMVR (MVR) and receivedUSD (USD) totals (legacy totals)
// - Actual Revenue = Σ(receivedMVR + receivedUSD * 16)
function calculateActualRevenueMVRFromRegisterReceipts() {
    const receipts = dashboardData.registerReceipts || [];
    const params = (() => {
        try { return new URLSearchParams(window.location.search || ''); } catch (e) { return new URLSearchParams(); }
    })();
    const debugReceiptsMode = params.get('debugreceipts') || '';
    const deepDebugReceipts = debugReceiptsMode === '1' || debugReceiptsMode === '2';
    const deepDebugReceiptsWithRaw = params.get('debugreceipts') === '2';
    const fullDebugReceiptsDump = debugReceiptsMode === '3';
    // Default to "received" to match register-receipts.js "Total Received" (breakdown-based with fallback).
    // "best" is still available for comparison, but shouldn't be the default because it can over-select legacy totals.
    const actualRevenueMode = (params.get('actualrevenue') || params.get('revenuemode') || 'received').toLowerCase();
    const debugReceiptId = params.get('debugreceiptid');
    const debugRevenueSummary = (params.get('debugrevenue') || params.get('debugrevenuesummary') || '') === '1';

    let totalReceiptsFound = receipts.length;
    // Breakdown-based (preferred): uses explicit fields + register-receipts.js conversion rule
    // USD fields: ×16 to MVR
    // EUR cash: ×16 directly to MVR
    let breakdownSumMVR = 0;
    let breakdownSumUSD = 0;
    let breakdownSumEUR = 0;
    let usedBreakdownCount = 0;

    // Legacy-based (for comparison): receivedMVR + receivedUSD*16
    let legacySumMVR = 0;
    let legacySumUSD = 0;
    let usedLegacyTotalsCount = 0;

    // Expected-based (for comparison / to match some app implementations): expectedMVR + expectedUSD*16
    let expectedSumMVR = 0;
    let expectedSumUSD = 0;
    let usedExpectedTotalsCount = 0;

    // Per-receipt reconciliation
    let bestOfTotalMVR = 0;
    const topMismatches = []; // keep biggest abs(breakdown-legacy)

    // If no receipts loaded, fall back to aggregate summary (if available) so KPI still works.
    if (!totalReceiptsFound) {
        const s = dashboardData?.registerReceiptsSummary?.sums;
        if (s) {
            const breakdownMVR = (Number(s.receivedMVRCash) || 0) + (Number(s.receivedBankTransferMVR) || 0);
            const breakdownUSD =
                (Number(s.receivedUSDCash) || 0) +
                (Number(s.receivedBankTransferUSD) || 0) +
                (Number(s.receivedCardUSD) || 0);
            const eurTotalMVR = (Number(s.receivedEURCash) || 0) * EUR_TO_MVR;
            const breakdownTotalMVR = breakdownMVR + (breakdownUSD * USD_TO_MVR) + eurTotalMVR;

            const legacyTotalMVR = (Number(s.receivedMVR) || 0) + ((Number(s.receivedUSD) || 0) * USD_TO_MVR);
            const expectedTotalMVR = (Number(s.expectedMVR) || 0) + ((Number(s.expectedUSD) || 0) * USD_TO_MVR);

            let selectedTotalMVR = breakdownTotalMVR;
            if (actualRevenueMode === 'expected') selectedTotalMVR = expectedTotalMVR;
            else if (actualRevenueMode === 'legacy') selectedTotalMVR = legacyTotalMVR;
            else if (actualRevenueMode === 'best') selectedTotalMVR = Math.max(breakdownTotalMVR, legacyTotalMVR);

            window.__dashboardDebug.actualRevenue = {
                totalReceiptsFound: 0,
                usedLegacyTotalsCount: 0,
                usedBreakdownCount: 0,
                usedExpectedTotalsCount: 0,
                source: 'aggregate',
                breakdown: { sumMVR: breakdownMVR, sumUSD: breakdownUSD, sumEUR: Number(s.receivedEURCash) || 0, totalMVR: breakdownTotalMVR },
                legacy: { sumMVR: Number(s.receivedMVR) || 0, sumUSD: Number(s.receivedUSD) || 0, totalMVR: legacyTotalMVR },
                expected: { sumMVR: Number(s.expectedMVR) || 0, sumUSD: Number(s.expectedUSD) || 0, totalMVR: expectedTotalMVR },
                mode: actualRevenueMode,
                selectedTotalMVR: Number(selectedTotalMVR.toFixed(2))
            };

            if (DEBUG.verbose) {
                console.log(
                    `[Actual Revenue Aggregate] received=${breakdownTotalMVR.toFixed(2)} MVR | legacy=${legacyTotalMVR.toFixed(2)} MVR | expected=${expectedTotalMVR.toFixed(2)} MVR | mode=${actualRevenueMode} | selected=${selectedTotalMVR.toFixed(2)} MVR`
                );
            }

            return selectedTotalMVR;
        }

        // No aggregate fallback either
        window.__dashboardDebug.actualRevenue = {
            totalReceiptsFound: 0,
            usedLegacyTotalsCount: 0,
            usedBreakdownCount: 0,
            breakdown: { sumMVR: 0, sumUSD: 0, sumEUR: 0, totalMVR: 0 },
            legacy: { sumMVR: 0, sumUSD: 0, totalMVR: 0 }
        };
        if (DEBUG.verbose) {
            DEBUG.log(
                'Actual Revenue debug (Register Receipts)',
                'info',
                {
                    totalReceiptsFound: 0,
                    breakdown: { sumMVR: 0, sumUSD: 0, sumEUR: 0, totalMVR: 0 },
                    legacy: { sumMVR: 0, sumUSD: 0, totalMVR: 0 }
                },
                true
            );
        }
        return 0;
    }

    receipts.forEach((r) => {
        // Always compute legacy totals for comparison
        const legacyMVR = r.receivedMVR ?? 0;
        const legacyUSD = r.receivedUSD ?? 0;
        if (legacyMVR !== 0 || legacyUSD !== 0) {
            legacySumMVR += legacyMVR;
            legacySumUSD += legacyUSD;
            usedLegacyTotalsCount++;
        }

        // Expected totals (if present)
        const expMVR = r.expectedMVR ?? 0;
        const expUSD = r.expectedUSD ?? 0;
        if (expMVR !== 0 || expUSD !== 0) {
            expectedSumMVR += expMVR;
            expectedSumUSD += expUSD;
            usedExpectedTotalsCount++;
        }

        // Preferred: compute from explicit breakdown fields
        // MVR fields: no conversion
        // USD fields: ×16
        // EUR cash: ×16 directly to MVR
        const mvrCash = r.receivedMVRCash ?? 0;
        const mvrBank = r.receivedBankTransferMVR ?? 0;

        const usdCash = r.receivedUSDCash ?? 0;
        const usdBank = r.receivedBankTransferUSD ?? 0;
        const usdCard = r.receivedCardUSD ?? 0;
        const eurCash = r.receivedEURCash ?? 0;

        const hasAnyBreakdown =
            mvrCash !== 0 ||
            mvrBank !== 0 ||
            usdCash !== 0 ||
            usdBank !== 0 ||
            usdCard !== 0 ||
            eurCash !== 0;

        if (hasAnyBreakdown) {
            breakdownSumMVR += (mvrCash + mvrBank);
            breakdownSumUSD += (usdCash + usdBank + usdCard);
            breakdownSumEUR += eurCash;
            usedBreakdownCount++;
        } else {
            // If breakdown isn't stored on this doc, fall back to legacy so we don't lose data
            breakdownSumMVR += legacyMVR;
            breakdownSumUSD += legacyUSD;
        }

        // Per-receipt totals
        const breakdownContributionMVR =
            (hasAnyBreakdown ? (mvrCash + mvrBank) : legacyMVR) +
            (hasAnyBreakdown ? (usdCash + usdBank + usdCard) : legacyUSD) * USD_TO_MVR +
            (hasAnyBreakdown ? (eurCash * EUR_TO_MVR) : 0);

        const legacyContributionMVR = legacyMVR + (legacyUSD * USD_TO_MVR);
        bestOfTotalMVR += Math.max(breakdownContributionMVR, legacyContributionMVR);

        const delta = breakdownContributionMVR - legacyContributionMVR;
        const absDelta = Math.abs(delta);
        if (absDelta > 0.01) {
            topMismatches.push({
                id: r.id,
                registerId: r.registerId,
                receivedAt: r.receivedAt ? (new Date(r.receivedAt).toISOString?.() ?? String(r.receivedAt)) : null,
                hasAnyBreakdown,
                breakdownContributionMVR: Number(breakdownContributionMVR.toFixed(2)),
                legacyContributionMVR: Number(legacyContributionMVR.toFixed(2)),
                deltaMVR: Number(delta.toFixed(2)),
                // key fields (helps spot missing bankUSD/cardUSD/etc)
                receivedMVRCash: mvrCash,
                receivedBankTransferMVR: mvrBank,
                receivedUSDCash: usdCash,
                receivedBankTransferUSD: usdBank,
                receivedCardUSD: usdCard,
                receivedEURCash: eurCash,
                receivedMVR: legacyMVR,
                receivedUSD: legacyUSD
            });
        }
    });

    const breakdownTotalMVR =
        breakdownSumMVR + (breakdownSumUSD * USD_TO_MVR) + (breakdownSumEUR * EUR_TO_MVR);
    const legacyTotalMVR = legacySumMVR + (legacySumUSD * USD_TO_MVR);
    const expectedTotalMVR = expectedSumMVR + (expectedSumUSD * USD_TO_MVR);
    const bestTotalMVR = bestOfTotalMVR;

    if (debugRevenueSummary) {
        // Print a concise reconciliation summary and top mismatching receipts.
        const sorted = topMismatches.sort((a, b) => Math.abs(b.deltaMVR) - Math.abs(a.deltaMVR)).slice(0, 15);
        console.log('[Actual Revenue Summary]', {
            receipts: totalReceiptsFound,
            received_breakdown_totalMVR: Number(breakdownTotalMVR.toFixed(2)),
            legacy_totalMVR: Number(legacyTotalMVR.toFixed(2)),
            expected_totalMVR: Number(expectedTotalMVR.toFixed(2)),
            bestOf_totalMVR: Number(bestTotalMVR.toFixed(2)),
            mismatchingReceiptsCount: topMismatches.length
        });
        if (sorted.length) {
            console.table(sorted);
        } else {
            console.log('[Actual Revenue Summary] No per-receipt mismatch between breakdown and legacy totals.');
        }
    }

    if (debugReceiptId) {
        try {
            const processed = receipts.find(r => r?.id === debugReceiptId);
            const rawOne = window.__dashboardRawRegisterReceiptById && window.__dashboardRawRegisterReceiptById.id === debugReceiptId
                ? window.__dashboardRawRegisterReceiptById
                : null;

            const src = rawOne || processed;
            if (!src) {
                console.warn(`[Actual Revenue Receipt Debug] Receipt not found in loaded data: ${debugReceiptId}`);
            } else {
                const get = (obj, key) => (obj && Object.prototype.hasOwnProperty.call(obj, key)) ? obj[key] : undefined;
                const n = (v) => {
                    if (v === null || v === undefined) return 0;
                    if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
                    if (typeof v === 'string') {
                        const cleaned = v.trim().replace(/[^0-9.+-]/g, '');
                        if (!cleaned) return 0;
                        const x = Number(cleaned);
                        return Number.isFinite(x) ? x : 0;
                    }
                    const x = Number(v);
                    return Number.isFinite(x) ? x : 0;
                };
                const v = (key) => get(src, key);
                const val = (key) => n(v(key));

                const mvrCash = val('receivedMVRCash');
                const mvrBank = val('receivedBankTransferMVR');
                const usdCash = val('receivedUSDCash');
                const usdBank = val('receivedBankTransferUSD');
                const usdCard = val('receivedCardUSD');
                const eurCash = val('receivedEURCash');
                const legacyMVR = val('receivedMVR');
                const legacyUSD = val('receivedUSD');
                const expMVR = val('expectedMVR');
                const expUSD = val('expectedUSD');

                const receivedTotal =
                    (mvrCash + mvrBank) +
                    ((usdCash + usdBank + usdCard) * USD_TO_MVR) +
                    (eurCash * EUR_TO_MVR);
                const legacyTotal = legacyMVR + (legacyUSD * USD_TO_MVR);
                const expectedTotal = expMVR + (expUSD * USD_TO_MVR);

                const fieldsRaw = {
                    receivedMVRCash: v('receivedMVRCash'),
                    receivedBankTransferMVR: v('receivedBankTransferMVR'),
                    receivedUSDCash: v('receivedUSDCash'),
                    receivedBankTransferUSD: v('receivedBankTransferUSD'),
                    receivedCardUSD: v('receivedCardUSD'),
                    receivedEURCash: v('receivedEURCash'),
                    receivedMVR: v('receivedMVR'),
                    receivedUSD: v('receivedUSD'),
                    expectedMVR: v('expectedMVR'),
                    expectedUSD: v('expectedUSD')
                };

                const totals = {
                    receivedTotal: Number(receivedTotal.toFixed(2)),
                    legacyTotal: Number(legacyTotal.toFixed(2)),
                    expectedTotal: Number(expectedTotal.toFixed(2))
                };

                // IMPORTANT: don't hide this inside collapsed groups; user needs to see it in copy/paste logs.
                console.log(`[Actual Revenue Receipt Debug] id=${debugReceiptId}`);
                console.log('Processed receipt (from dashboardData):', processed || null);
                console.log('Raw receipt (single getDoc):', rawOne || null);
                console.log('Fields (raw values):', fieldsRaw);
                console.log('Computed totals (MVR):', totals);

                // Store in debug object for export
                window.__dashboardDebug = window.__dashboardDebug || {};
                window.__dashboardDebug.receiptDebug = {
                    id: debugReceiptId,
                    fieldsRaw,
                    totals,
                    processed: processed || null,
                    raw: rawOne || null
                };
            }
        } catch (e) {
            console.error('[Actual Revenue Receipt Debug] Failed', e);
        }
    }

    if (fullDebugReceiptsDump) {
        // Run the heavy per-receipt dump only once per page-load to avoid console spam on real-time refreshes.
        try {
            const raw = Array.isArray(window.__dashboardRawRegisterReceipts) ? window.__dashboardRawRegisterReceipts : null;
            const dumpSource = raw ? 'raw-firestore' : 'dashboardData';
            const list = (raw || receipts).slice();

            const dumpStateKey = `${currentCompanyId || 'default'}::${dumpSource}::${list.length}::${window.__dashboardRawRegisterReceiptsFetchedAt || 'no-raw'}`;
            window.__dashboardActualRevenueDumpedKeys = window.__dashboardActualRevenueDumpedKeys || {};
            if (!window.__dashboardActualRevenueDumpedKeys[dumpStateKey]) {
                window.__dashboardActualRevenueDumpedKeys[dumpStateKey] = true;

                const tsToISO = (v) => {
                    if (!v) return null;
                    if (v instanceof Date) return v.toISOString();
                    if (typeof v === 'string') {
                        const d = new Date(v);
                        return isNaN(d.getTime()) ? v : d.toISOString();
                    }
                    if (v?.toDate) return v.toDate().toISOString();
                    return String(v);
                };

                const getField = (obj, field) => {
                    const has = obj && Object.prototype.hasOwnProperty.call(obj, field);
                    return { has, raw: has ? obj[field] : undefined };
                };

                const numField = (obj, field) => {
                    const { has, raw } = getField(obj, field);
                    const isNil = raw === null || raw === undefined;
                    return { has, raw, value: toNum(raw), isNil };
                };

                // Sort newest first (match your app logs)
                list.sort((a, b) => {
                    const da = tsToISO(a?.receivedAt) ? new Date(tsToISO(a.receivedAt)).getTime() : 0;
                    const db = tsToISO(b?.receivedAt) ? new Date(tsToISO(b.receivedAt)).getTime() : 0;
                    return db - da;
                });

                let sumReceiptTotals = 0;
                let sumLegacyTotals = 0;
                let sumExpectedTotals = 0;
                let sumDiffTotals = 0;

                console.groupCollapsed(
                    `🔍 [Dashboard] ACTUAL REVENUE FULL DEBUG (mode=3) | receipts=${list.length} | breakdownTotal=${breakdownTotalMVR.toFixed(2)} | legacyTotal=${legacyTotalMVR.toFixed(2)} | source=${dumpSource}`
                );
                console.log('Tip: search console for "[Receipt #" to jump between receipts.');
                console.log('Raw docs available at window.__dashboardRawRegisterReceipts:', !!raw);

                list.forEach((r, idx) => {
                    const id = r?.id || '(missing-id)';
                    const registerId = r?.registerId || null;

                    const expectedMVR = numField(r, 'expectedMVR');
                    const expectedUSD = numField(r, 'expectedUSD');

                    const receivedMVRCash = numField(r, 'receivedMVRCash');
                    const receivedUSDCash = numField(r, 'receivedUSDCash');
                    const receivedEURCash = numField(r, 'receivedEURCash');
                    const receivedBankTransferMVR = numField(r, 'receivedBankTransferMVR');
                    const receivedBankTransferUSD = numField(r, 'receivedBankTransferUSD');
                    const receivedCardUSD = numField(r, 'receivedCardUSD');
                    const receivedMVR = numField(r, 'receivedMVR');
                    const receivedUSD = numField(r, 'receivedUSD');

                    const receivedAtISO = tsToISO(r?.receivedAt);
                    const createdAtISO = tsToISO(r?.createdAt);

                    const expectedTotalMVR = expectedMVR.value + (expectedUSD.value * USD_TO_MVR);
                    const receiptTotalMVR =
                        (receivedMVRCash.value + receivedBankTransferMVR.value) +
                        ((receivedUSDCash.value +
                            receivedBankTransferUSD.value +
                            receivedCardUSD.value) * USD_TO_MVR) +
                        (receivedEURCash.value * EUR_TO_MVR);
                    const legacyTotalMVRForDoc = receivedMVR.value + (receivedUSD.value * USD_TO_MVR);
                    const diff = receiptTotalMVR - expectedTotalMVR;

                    sumReceiptTotals += receiptTotalMVR;
                    sumLegacyTotals += legacyTotalMVRForDoc;
                    sumExpectedTotals += expectedTotalMVR;
                    sumDiffTotals += diff;

                    const missingFields = [
                        ['expectedMVR', expectedMVR],
                        ['expectedUSD', expectedUSD],
                        ['receivedMVRCash', receivedMVRCash],
                        ['receivedUSDCash', receivedUSDCash],
                        ['receivedEURCash', receivedEURCash],
                        ['receivedBankTransferMVR', receivedBankTransferMVR],
                        ['receivedBankTransferUSD', receivedBankTransferUSD],
                        ['receivedCardUSD', receivedCardUSD],
                        ['receivedMVR (legacy)', receivedMVR],
                        ['receivedUSD (legacy)', receivedUSD]
                    ]
                        .filter(([, f]) => !f.has || f.isNil)
                        .map(([name]) => name);

                    console.groupCollapsed(
                        `📄 [Receipt #${idx + 1}] id=${id} | total=${receiptTotalMVR.toFixed(2)} MVR | expected=${expectedTotalMVR.toFixed(2)} MVR | diff=${diff.toFixed(2)}`
                    );
                    console.log('Meta:', {
                        id,
                        registerId,
                        receivedAt: receivedAtISO,
                        createdAt: createdAtISO,
                        receivedBy: r?.receivedBy ?? null,
                        isFullyReceived: r?.isFullyReceived ?? null,
                        notes: r?.notes ?? null
                    });

                    console.log('PAYMENT TYPE FIELDS (Raw Values):', {
                        expectedMVR: expectedMVR.raw,
                        expectedUSD: expectedUSD.raw,
                        receivedMVRCash: receivedMVRCash.raw,
                        receivedUSDCash: receivedUSDCash.raw,
                        receivedEURCash: receivedEURCash.raw,
                        receivedBankTransferMVR: receivedBankTransferMVR.raw,
                        receivedBankTransferUSD: receivedBankTransferUSD.raw,
                        receivedCardUSD: receivedCardUSD.raw,
                        receivedMVR: receivedMVR.raw,
                        receivedUSD: receivedUSD.raw
                    });

                    console.log('PROCESSED VALUES (nil/undefined → 0):', {
                        expectedMVR: expectedMVR.value,
                        expectedUSD: expectedUSD.value,
                        mvrCash: receivedMVRCash.value,
                        usdCash: receivedUSDCash.value,
                        eurCash: receivedEURCash.value,
                        bankMVR: receivedBankTransferMVR.value,
                        bankUSD: receivedBankTransferUSD.value,
                        cardUSD: receivedCardUSD.value,
                        receivedMVR_legacy: receivedMVR.value,
                        receivedUSD_legacy: receivedUSD.value
                    });

                    console.log('CALCULATION BREAKDOWN:', {
                        mvrCash_noConversion: receivedMVRCash.value,
                        bankTransferMVR_noConversion: receivedBankTransferMVR.value,
                        usdCash_x16: receivedUSDCash.value * USD_TO_MVR,
                        bankTransferUSD_x16: receivedBankTransferUSD.value * USD_TO_MVR,
                        cardUSD_x16: receivedCardUSD.value * USD_TO_MVR,
                        eurCash_x16: receivedEURCash.value * EUR_TO_MVR,
                        receiptTotalMVR: Number(receiptTotalMVR.toFixed(2)),
                        expectedTotalMVR: Number(expectedTotalMVR.toFixed(2)),
                        differenceMVR: Number(diff.toFixed(2)),
                        legacyTotalMVR: Number(legacyTotalMVRForDoc.toFixed(2))
                    });

                    if (missingFields.length) {
                        console.warn('Missing / nil fields:', missingFields);
                    }
                    if (Math.abs(diff) > 0.01) {
                        console.warn(`⚠️ Receipt total differs from expected by ${diff.toFixed(2)} MVR`);
                    }

                    // "Include documents and all"
                    console.log('FULL DOC OBJECT:', r);
                    console.groupEnd();
                });

                console.log('TOTALS CROSS-CHECK:', {
                    website_breakdownTotalMVR: Number(breakdownTotalMVR.toFixed(2)),
                    sum_of_doc_receiptTotals: Number(sumReceiptTotals.toFixed(2)),
                    website_legacyTotalMVR: Number(legacyTotalMVR.toFixed(2)),
                    sum_of_doc_legacyTotals: Number(sumLegacyTotals.toFixed(2)),
                    sum_of_doc_expectedTotals: Number(sumExpectedTotals.toFixed(2)),
                    sum_of_doc_diffs: Number(sumDiffTotals.toFixed(2))
                });
                console.groupEnd();
            }
        } catch (e) {
            console.error('[Dashboard] Failed to produce full receipts dump (debugreceipts=3):', e);
        }
    }

    if (deepDebugReceipts) {
        const sorted = [...receipts].sort((a, b) => {
            const da = a?.receivedAt ? new Date(a.receivedAt).getTime() : 0;
            const db = b?.receivedAt ? new Date(b.receivedAt).getTime() : 0;
            return db - da;
        });

        const rows = sorted.map((r) => {
            const legacyMVR = r.receivedMVR ?? 0;
            const legacyUSD = r.receivedUSD ?? 0;

            const mvrCash = r.receivedMVRCash ?? 0;
            const mvrBank = r.receivedBankTransferMVR ?? 0;
            const usdCash = r.receivedUSDCash ?? 0;
            const usdBank = r.receivedBankTransferUSD ?? 0;
            const usdCard = r.receivedCardUSD ?? 0;
            const eurCash = r.receivedEURCash ?? 0;

            const hasAnyBreakdown =
                mvrCash !== 0 ||
                mvrBank !== 0 ||
                usdCash !== 0 ||
                usdBank !== 0 ||
                usdCard !== 0 ||
                eurCash !== 0;

            const breakdownContributionMVR =
                (hasAnyBreakdown ? (mvrCash + mvrBank) : legacyMVR) +
                (hasAnyBreakdown ? (usdCash + usdBank + usdCard) : legacyUSD) * USD_TO_MVR +
                (hasAnyBreakdown ? (eurCash * EUR_TO_MVR) : 0);

            const legacyContributionMVR = legacyMVR + (legacyUSD * USD_TO_MVR);

            return {
                id: r.id,
                registerId: r.registerId,
                receivedAt: r.receivedAt ? new Date(r.receivedAt).toISOString?.() ?? String(r.receivedAt) : null,
                hasAnyBreakdown,
                // Breakdown fields
                receivedMVRCash: mvrCash,
                receivedBankTransferMVR: mvrBank,
                receivedUSDCash: usdCash,
                receivedBankTransferUSD: usdBank,
                receivedCardUSD: usdCard,
                receivedEURCash: eurCash,
                // Legacy fields
                receivedMVR: legacyMVR,
                receivedUSD: legacyUSD,
                // Contributions
                breakdownContributionMVR: Number(breakdownContributionMVR.toFixed(2)),
                legacyContributionMVR: Number(legacyContributionMVR.toFixed(2))
            };
        });

        const sumBreakdown = rows.reduce((s, x) => s + (x.breakdownContributionMVR || 0), 0);
        const sumLegacy = rows.reduce((s, x) => s + (x.legacyContributionMVR || 0), 0);

        console.groupCollapsed(
            `[Actual Revenue Deep Debug] receipts=${rows.length} | breakdown=${breakdownTotalMVR.toFixed(2)} | legacy=${legacyTotalMVR.toFixed(2)}`
        );
        console.log('Sums cross-check:', {
            breakdownTotalMVR,
            sumBreakdown: Number(sumBreakdown.toFixed(2)),
            legacyTotalMVR,
            sumLegacy: Number(sumLegacy.toFixed(2))
        });
        console.table(rows);
        if (deepDebugReceiptsWithRaw) {
            rows.forEach((row, idx) => {
                const raw = sorted[idx];
                console.log(`[Raw Receipt] ${row.id}`, raw);
            });
        }
        console.groupEnd();
    }

    if (DEBUG.verbose) {
        DEBUG.log(
            'Actual Revenue debug (Register Receipts)',
            'info',
            {
                totalReceiptsFound,
                usedLegacyTotalsCount,
                usedBreakdownCount,
                usedExpectedTotalsCount,
                breakdown: {
                    sumMVR: breakdownSumMVR,
                    sumUSD: breakdownSumUSD,
                    sumEUR: breakdownSumEUR,
                    totalMVR: breakdownTotalMVR
                },
                legacy: {
                    sumMVR: legacySumMVR,
                    sumUSD: legacySumUSD,
                    totalMVR: legacyTotalMVR
                },
                expected: {
                    sumMVR: expectedSumMVR,
                    sumUSD: expectedSumUSD,
                    totalMVR: expectedTotalMVR
                }
            },
            true
        );

        // Print numbers plainly so you don't need to expand objects in console
        console.log(
            `[Actual Revenue] receipts=${totalReceiptsFound} | received(breakdown)=${breakdownTotalMVR.toFixed(2)} MVR | legacy=${legacyTotalMVR.toFixed(2)} MVR | expected=${expectedTotalMVR.toFixed(2)} MVR | mode=${actualRevenueMode}`
        );
    }

    window.__dashboardDebug.actualRevenue = {
        totalReceiptsFound,
        usedLegacyTotalsCount,
        usedBreakdownCount,
        usedExpectedTotalsCount,
        breakdown: { sumMVR: breakdownSumMVR, sumUSD: breakdownSumUSD, sumEUR: breakdownSumEUR, totalMVR: breakdownTotalMVR },
        legacy: { sumMVR: legacySumMVR, sumUSD: legacySumUSD, totalMVR: legacyTotalMVR },
        expected: { sumMVR: expectedSumMVR, sumUSD: expectedSumUSD, totalMVR: expectedTotalMVR },
        bestOf: { totalMVR: Number(bestTotalMVR.toFixed(2)) },
        mode: actualRevenueMode
    };

    // Decide which total is returned (and shown on the KPI card)
    let selectedTotalMVR = breakdownTotalMVR; // "received" / breakdown-based
    if (actualRevenueMode === 'expected') selectedTotalMVR = expectedTotalMVR;
    else if (actualRevenueMode === 'legacy') selectedTotalMVR = legacyTotalMVR;
    else if (actualRevenueMode === 'best') selectedTotalMVR = bestTotalMVR;

    // Store selected total for debugging/UI verification
    window.__dashboardDebug.actualRevenue.selectedTotalMVR = Number(selectedTotalMVR.toFixed(2));

    if (DEBUG.verbose) {
        console.log(
            `[Actual Revenue Selected] mode=${actualRevenueMode} | selected=${selectedTotalMVR.toFixed(2)} MVR`
        );
    }

    return selectedTotalMVR;
}

// Legacy function for backward compatibility - All calculations removed
function calculateMetrics(salesData) {
    // All calculations removed - return zeros
    return {
        monthlySales: 0,
        totalSales: 0,
        totalOrders: 0,
        avgOrderValue: 0,
        activeCustomers: 0,
        inventoryValue: 0,
        inventoryItems: 0
    };
}

// Convert USD to display currency based on paymentCurrency
function convertAmount(amount, paymentCurrency = 'USD') {
    // If payment was in MVR, convert from stored USD to MVR for display
    if (paymentCurrency === 'MVR') {
        return amount * USD_TO_MVR;
    }
    // If payment was in USD, return as is
    return amount;
}

function formatCurrency(amount, paymentCurrency = 'USD') {
    // Determine if we should convert based on current currency selector
    // amount is expected to be in USD base
    let displayAmount = amount;
    
    if (currentCurrency === 'MVR') {
        // Convert USD to MVR for display
        displayAmount = amount * USD_TO_MVR;
    } else {
        // Display in USD
        displayAmount = amount;
    }
    
    const formatted = displayAmount.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
    
    const symbol = currentCurrency === 'MVR' ? 'Rf' : '$';
    return `${symbol} ${formatted}`;
}

function formatMVR(amountMVR) {
    // Format an amount that's already in MVR
    let displayAmount = amountMVR;
    
    if (currentCurrency === 'USD') {
        // Convert MVR to USD for display
        displayAmount = amountMVR / USD_TO_MVR;
    }
    
    const formatted = displayAmount.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
    
    const symbol = currentCurrency === 'MVR' ? 'Rf' : '$';
    return `${symbol} ${formatted}`;
}

// Always format an amount that's already in MVR as MVR (ignores currency selector)
function formatMVRAlways(amountMVR) {
    const displayAmount = Number(amountMVR) || 0;
    const formatted = displayAmount.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
    return `Rf ${formatted}`;
}

function animateValue(element, start, end, duration, isCurrency = false, customFormatter = null) {
    const startTime = performance.now();
    const currency = currentCurrency;
    
    function update(currentTime) {
        const elapsed = currentTime - startTime;
        const progress = Math.min(elapsed / duration, 1);
        
        // Easing function for smooth animation
        const easeOutQuart = 1 - Math.pow(1 - progress, 4);
        const current = start + (end - start) * easeOutQuart;
        
        if (customFormatter) {
            element.textContent = customFormatter(current);
        } else if (isCurrency) {
            const converted = currency === 'MVR' ? current * USD_TO_MVR : current;
            element.textContent = formatCurrency(converted);
        } else {
            element.textContent = Math.floor(current).toLocaleString();
        }
        
        if (progress < 1) {
            requestAnimationFrame(update);
        } else {
            if (customFormatter) {
                element.textContent = customFormatter(end);
            } else if (isCurrency) {
                const finalConverted = currency === 'MVR' ? end * USD_TO_MVR : end;
                element.textContent = formatCurrency(finalConverted);
            } else {
                element.textContent = Math.floor(end).toLocaleString();
            }
        }
    }
    
    requestAnimationFrame(update);
}

function updateOverviewCards(metrics = {}) {
    // Update Actual Revenue (MVR) card
    const actualRevenueEl = document.getElementById('actualRevenue');
    if (actualRevenueEl && metrics.actualRevenueMVR !== undefined) {
        const prevValueMVR = parseFloat(actualRevenueEl.dataset.value || '0');
        const newValueMVR = metrics.actualRevenueMVR || 0;
        animateValue(
            actualRevenueEl,
            prevValueMVR,
            newValueMVR,
            1000,
            false,
            (value) => formatMVRAlways(value)
        );
        actualRevenueEl.dataset.value = newValueMVR;
    }

    // Update Total Orders (count of bills)
    const totalOrdersEl = document.getElementById('totalOrders');
    if (totalOrdersEl && metrics.totalOrders !== undefined) {
        const prevValue = parseInt(totalOrdersEl.dataset.value || '0', 10) || 0;
        const newValue = metrics.totalOrders || 0;
        animateValue(totalOrdersEl, prevValue, newValue, 800, false);
        totalOrdersEl.dataset.value = String(newValue);
    }

    // Update Total Sales (MVR) card
    const totalSalesEl = document.getElementById('totalSales');
    if (totalSalesEl && metrics.totalSalesMVR !== undefined) {
        const prevValueMVR = parseFloat(totalSalesEl.dataset.value || '0');
        const newValueMVR = metrics.totalSalesMVR || 0;
        animateValue(
            totalSalesEl,
            prevValueMVR,
            newValueMVR,
            1000,
            false,
            (value) => formatMVR(value)
        );
        totalSalesEl.dataset.value = newValueMVR;
    }

    // Update Total Cost card
    const totalCostEl = document.getElementById('totalCost');
    if (totalCostEl && metrics.totalCostMVR !== undefined) {
        const prevValueMVR = parseFloat(totalCostEl.dataset.value || '0');
        const newValueMVR = metrics.totalCostMVR || 0;

        animateValue(
            totalCostEl,
            prevValueMVR,
            newValueMVR,
            1000,
            false,
            (value) => formatMVR(value)
        );
        totalCostEl.dataset.value = newValueMVR;
    }

    // Update Total Expenses card
    const totalExpensesEl = document.getElementById('totalExpenses');
    if (totalExpensesEl && metrics.totalExpensesMVR !== undefined) {
        // Expenses are stored in MVR, so we need to use formatMVR
        // Get previous value (stored in MVR)
        const prevValueMVR = parseFloat(totalExpensesEl.dataset.value || '0');
        const newValueMVR = metrics.totalExpensesMVR || 0;
        
        // Use custom formatter to format MVR values correctly
        animateValue(
            totalExpensesEl, 
            prevValueMVR, 
            newValueMVR, 
            1000, 
            false, // Not using isCurrency since we have custom formatter
            (value) => formatMVR(value) // Custom formatter for MVR values
        );
        totalExpensesEl.dataset.value = newValueMVR;
    }
}

function updateAllCurrency() {
    // Reload and recalculate to update all currency displays
    initializeDashboard();
}

function initializeChart() {
    // Sales Chart
    const salesCtx = document.getElementById('salesChart');
    if (salesCtx) {
        const ctx = salesCtx.getContext('2d');
        
        if (salesChart) {
            salesChart.destroy();
        }
        
        const gradient = ctx.createLinearGradient(0, 0, 0, 400);
        gradient.addColorStop(0, 'rgba(99, 102, 241, 0.4)');
        gradient.addColorStop(1, 'rgba(99, 102, 241, 0.05)');
        
        salesChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: [],
                datasets: [{
                    label: `Sales (${currentCurrency})`,
                    data: [],
                    borderColor: '#6366f1',
                    backgroundColor: gradient,
                    borderWidth: 3,
                    fill: true,
                    tension: 0.5,
                    pointRadius: 0,
                    pointHoverRadius: 6,
                    pointHoverBackgroundColor: '#6366f1',
                    pointHoverBorderColor: '#ffffff',
                    pointHoverBorderWidth: 2
                }]
            },
            options: getDarkChartOptions()
        });
    }
    
    // Revenue Chart
    const revenueCtx = document.getElementById('revenueChart');
    if (revenueCtx) {
        const ctx = revenueCtx.getContext('2d');
        
        if (revenueChart) {
            revenueChart.destroy();
        }
        
        const gradient = ctx.createLinearGradient(0, 0, 0, 400);
        gradient.addColorStop(0, 'rgba(236, 72, 153, 0.4)');
        gradient.addColorStop(1, 'rgba(236, 72, 153, 0.05)');
        
        revenueChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: [],
                datasets: [{
                    label: `Revenue (${currentCurrency})`,
                    data: [],
                    borderColor: '#ec4899',
                    backgroundColor: gradient,
                    borderWidth: 3,
                    fill: true,
                    tension: 0.5,
                    pointRadius: 0,
                    pointHoverRadius: 6
                }]
            },
            options: getDarkChartOptions()
        });
    }
    
    // Orders Chart
    const ordersCtx = document.getElementById('ordersChart');
    if (ordersCtx) {
        const ctx = ordersCtx.getContext('2d');
        
        if (ordersChart) {
            ordersChart.destroy();
        }
        
        ordersChart = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: [],
                datasets: [{
                    label: 'Orders',
                    data: [],
                    backgroundColor: '#6366f1',
                    borderColor: '#4f46e5',
                    borderWidth: 1,
                    borderRadius: 8
                }]
            },
            options: getDarkChartOptions()
        });
    }
    
    // Performance Chart
    const performanceCtx = document.getElementById('performanceChart');
    if (performanceCtx) {
        const ctx = performanceCtx.getContext('2d');
        
        if (performanceChart) {
            performanceChart.destroy();
        }
        
        performanceChart = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: ['Sales', 'Orders', 'Revenue'],
                datasets: [{
                    data: [0, 0, 0],
                    backgroundColor: [
                        'rgba(99, 102, 241, 0.8)',
                        'rgba(236, 72, 153, 0.8)',
                        'rgba(16, 185, 129, 0.8)'
                    ],
                    borderColor: [
                        '#6366f1',
                        '#ec4899',
                        '#10b981'
                    ],
                    borderWidth: 2
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        display: true,
                        position: 'bottom',
                        labels: {
                            color: '#94a3b8',
                            font: {
                                size: 12,
                                weight: '600'
                            },
                            padding: 15
                        }
                    },
                    tooltip: {
                        backgroundColor: 'rgba(30, 40, 56, 0.95)',
                        padding: 12,
                        titleFont: {
                            size: 13,
                            weight: '600'
                        },
                        bodyFont: {
                            size: 13
                        },
                        borderColor: '#6366f1',
                        borderWidth: 1,
                        cornerRadius: 8,
                        displayColors: true
                    }
                }
            }
        });
    }
}

function getDarkChartOptions() {
    return {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
            intersect: false,
            mode: 'index'
        },
        plugins: {
            legend: {
                display: true,
                position: 'top',
                labels: {
                    usePointStyle: true,
                    padding: 15,
                    color: '#94a3b8',
                    font: {
                        size: 12,
                        weight: '600'
                    }
                }
            },
            tooltip: {
                mode: 'index',
                intersect: false,
                backgroundColor: 'rgba(30, 40, 56, 0.95)',
                padding: 12,
                titleFont: {
                    size: 13,
                    weight: '600'
                },
                bodyFont: {
                    size: 13
                },
                borderColor: '#6366f1',
                borderWidth: 1,
                cornerRadius: 8,
                displayColors: true,
                titleColor: '#ffffff',
                bodyColor: '#94a3b8',
                callbacks: {
                    label: function(context) {
                        if (context.dataset.label && context.dataset.label.includes('Currency')) {
                            return context.dataset.label + ': ' + formatCurrency(context.parsed.y);
                        }
                        return context.dataset.label + ': ' + context.parsed.y;
                    }
                }
            }
        },
        scales: {
            x: {
                grid: {
                    display: false
                },
                ticks: {
                    font: {
                        size: 11
                    },
                    color: '#64748b'
                },
                border: {
                    color: 'rgba(255, 255, 255, 0.1)'
                }
            },
            y: {
                beginAtZero: true,
                grid: {
                    color: 'rgba(255, 255, 255, 0.05)',
                    drawBorder: false
                },
                ticks: {
                    font: {
                        size: 11
                    },
                    color: '#64748b',
                    callback: function(value) {
                        try {
                            // Check if this is a currency chart by looking at the dataset label
                            if (this.chart && this.chart.data && this.chart.data.datasets && 
                                this.chart.data.datasets[0] && this.chart.data.datasets[0].label && 
                                (this.chart.data.datasets[0].label.includes('Currency') || 
                                 this.chart.data.datasets[0].label.includes('Sales') ||
                                 this.chart.data.datasets[0].label.includes('Revenue'))) {
                                const formatted = value.toLocaleString('en-US', {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2
                                });
                                const symbol = currentCurrency === 'MVR' ? 'Rf' : '$';
                                return `${symbol} ${formatted}`;
                            }
                        } catch (e) {
                            // Fallback if there's any error
                            console.warn('Chart tick callback error:', e);
                        }
                        return value;
                    }
                },
                border: {
                    color: 'rgba(255, 255, 255, 0.1)'
                }
            }
        }
    };
}

async function updateRevenueChart(salesDataOverride = null) {
    if (!revenueChart) return;
    
    const salesData = salesDataOverride || await loadSalesData();
    const labels = salesData.monthly.map(m => {
        const date = new Date(m.month + '-01');
        return date.toLocaleDateString('en-US', { month: 'short' });
    });
    const data = salesData.monthly.map(m => {
        return currentCurrency === 'MVR' ? m.sales * USD_TO_MVR : m.sales;
    });
    
    revenueChart.data.labels = labels;
    revenueChart.data.datasets[0].data = data;
    revenueChart.data.datasets[0].label = `Revenue (${currentCurrency})`;
    revenueChart.update();
}

async function updateOrdersChart(salesDataOverride = null) {
    if (!ordersChart) return;
    
    const salesData = salesDataOverride || await loadSalesData();
    const ordersByMonth = {};
    
    salesData.orders.forEach(order => {
        const month = order.month;
        ordersByMonth[month] = (ordersByMonth[month] || 0) + 1;
    });
    
    const labels = Object.keys(ordersByMonth).sort().map(m => {
        const date = new Date(m + '-01');
        return date.toLocaleDateString('en-US', { month: 'short' });
    });
    const data = Object.keys(ordersByMonth).sort().map(m => ordersByMonth[m]);
    
    ordersChart.data.labels = labels;
    ordersChart.data.datasets[0].data = data;
    ordersChart.update();
}

async function updatePerformanceChart(salesDataOverride = null) {
    if (!performanceChart) return;
    
    const salesData = salesDataOverride || await loadSalesData();
    const totalSales = salesData.orders.reduce((sum, o) => sum + (o.netTotal || 0), 0);
    const totalOrders = salesData.orders.length;
    const avgOrderValue = totalOrders > 0 ? totalSales / totalOrders : 0;
    
    // Normalize values for display
    const maxValue = Math.max(totalSales, totalOrders * 100, avgOrderValue);
    const normalizedSales = (totalSales / maxValue) * 100;
    const normalizedOrders = (totalOrders / maxValue) * 100;
    const normalizedRevenue = (avgOrderValue / maxValue) * 100;
    
    performanceChart.data.datasets[0].data = [
        normalizedSales,
        normalizedOrders,
        normalizedRevenue
    ];
    performanceChart.update();
}

async function updateChart(period, salesDataOverride = null) {
    const salesData = salesDataOverride || await loadSalesData();
    let labels = [];
    let data = [];
    
    // All sales data is in USD, convert to display currency
    if (period === 'daily') {
        labels = salesData.daily.map(d => {
            const date = new Date(d.date);
            return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        });
        data = salesData.daily.map(d => {
            // d.sales is in USD, convert if displaying in MVR
            const value = currentCurrency === 'MVR' ? d.sales * USD_TO_MVR : d.sales;
            return value;
        });
    } else if (period === 'monthly') {
        labels = salesData.monthly.map(m => {
            const date = new Date(m.month + '-01');
            return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
        });
        data = salesData.monthly.map(m => {
            // m.sales is in USD, convert if displaying in MVR
            const value = currentCurrency === 'MVR' ? m.sales * USD_TO_MVR : m.sales;
            return value;
        });
    } else if (period === 'yearly') {
        labels = salesData.yearly.map(y => y.year);
        data = salesData.yearly.map(y => {
            // y.sales is in USD, convert if displaying in MVR
            const value = currentCurrency === 'MVR' ? y.sales * USD_TO_MVR : y.sales;
            return value;
        });
    }
    
    if (salesChart) {
        salesChart.data.labels = labels;
        salesChart.data.datasets[0].data = data;
        salesChart.data.datasets[0].label = `Sales (${currentCurrency})`;
        
        // Update chart options for currency formatting
        salesChart.options.scales.y.ticks.callback = function(value) {
            // value is already in the display currency, just format it
            const formatted = value.toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
            });
            const symbol = currentCurrency === 'MVR' ? 'Rf' : '$';
            return `${symbol} ${formatted}`;
        };
        
        salesChart.update();
    }
}

function updateTopProducts(salesData) {
    const productsList = document.getElementById('topProducts');
    if (!productsList) return;
    
    productsList.innerHTML = '';
    
    if (!salesData.products || salesData.products.length === 0) {
        productsList.innerHTML = '<div style="padding: 20px; text-align: center; color: #94a3b8; font-size: 14px;">No products data available</div>';
        return;
    }
    
    salesData.products
        .sort((a, b) => (b.sales || 0) - (a.sales || 0))
        .slice(0, 5)
        .forEach((product, index) => {
            const item = document.createElement('div');
            item.className = 'product-item';
            const salesValue = currentCurrency === 'MVR' ? (product.sales || 0) * USD_TO_MVR : (product.sales || 0);
            const quantity = product.quantity || 0;
            
            item.innerHTML = `
                <div class="product-info">
                    <div class="product-name">${index + 1}. ${product.name || 'Unknown Product'}</div>
                    <div class="product-sales">${quantity} units sold</div>
                </div>
                <div class="product-value">${formatCurrency(salesValue)}</div>
            `;
            productsList.appendChild(item);
        });
}

function updateRecentActivityDisplay(recentActivity) {
    const activityList = document.getElementById('recentActivity');
    if (!activityList) return;
    
    activityList.innerHTML = '';
    
    if (!recentActivity || recentActivity.length === 0) {
        activityList.innerHTML = '<div style="padding: 20px; text-align: center; color: #94a3b8; font-size: 14px;">No recent activity</div>';
        return;
    }
    
    recentActivity.forEach(activity => {
        const item = document.createElement('div');
        item.className = 'activity-item';
        
        item.innerHTML = `
            <div class="activity-info">
                <div class="activity-text">${activity.text}</div>
                <div class="activity-time">${activity.timeAgo || 'Just now'}</div>
            </div>
        `;
        activityList.appendChild(item);
    });
}

function updateRecentActivity(salesData) {
    // Legacy function for backward compatibility
    const activityList = document.getElementById('recentActivity');
    if (!activityList) return;
    
    activityList.innerHTML = '';
    
    if (!salesData.orders || salesData.orders.length === 0) {
        activityList.innerHTML = '<div style="padding: 20px; text-align: center; color: #94a3b8; font-size: 14px;">No recent activity</div>';
        return;
    }
    
    // Orders are already sorted by createdAt descending from Firestore query
    salesData.orders
        .slice(0, 5)
        .forEach(sale => {
            const item = document.createElement('div');
            item.className = 'activity-item';
            const date = sale.createdAt instanceof Date ? sale.createdAt : new Date(sale.createdAt || sale.date || new Date());
            // Use netTotal (total - refundAmount) in USD, convert for display
            const netTotalUSD = sale.netTotal || 0;
            const saleId = sale.id || 'N/A';
            const itemCount = sale.items ? sale.items.length : 0;
            const displayValue = currentCurrency === 'MVR' ? netTotalUSD * USD_TO_MVR : netTotalUSD;
            
            item.innerHTML = `
                <div class="activity-info">
                    <div class="activity-text">Sale ${saleId.substring(0, 8)}... - ${formatCurrency(displayValue)} (${itemCount} items)</div>
                    <div class="activity-time">${date.toLocaleDateString('en-US', { 
                        month: 'short', 
                        day: 'numeric', 
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit'
                    })}</div>
                </div>
            `;
            activityList.appendChild(item);
        });
}
