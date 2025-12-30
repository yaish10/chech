// Inventory Hub page logic
// Relies on window.firebaseAuth, window.firebaseFirestore, window.onAuthStateChanged, window.firestore
// Costs & values are treated as MVR on this page

let invAuth, invDb;
let invCompanyId = null;
let invCurrentUser = null;

/** @type {Array<any>} */
let invProducts = [];
/** @type {Array<any>} */
let invCategories = [];

// Filters / state
let invSearchText = '';
let invSelectedCategory = 'All';
let invStockFilter = 'all'; // all | lowStock | zeroStock

// Currently selected product (for detail / receive)
let invSelectedProduct = null;

document.addEventListener('DOMContentLoaded', () => {
    // Wait for Firebase globals
    let attempts = 0;
    const maxAttempts = 50;

    const interval = setInterval(() => {
        attempts++;
        if (window.firebaseAuth && window.firebaseFirestore && window.onAuthStateChanged && window.firestore) {
            invAuth = window.firebaseAuth;
            invDb = window.firebaseFirestore;
            clearInterval(interval);
            initInventoryPage();
        } else if (attempts >= maxAttempts) {
            clearInterval(interval);
            invShowToast('Failed to initialize Firebase. Please refresh.', true);
        }
    }, 100);
});

function initInventoryPage() {
    window.onAuthStateChanged(invAuth, async (user) => {
        if (!user) {
            window.location.href = 'index.html';
            return;
        }
        invCurrentUser = user;
        invSetupUserInfo(user);
        invSetupEventListeners();
        await invLoadUserCompany(user.uid);
        if (!invCompanyId) return;
        await invRefreshProducts();
        await invLoadCategories();
    });
}

async function invLoadUserCompany(userId) {
    try {
        const { doc, getDoc } = window.firestore;
        const userRef = doc(invDb, 'users', userId);
        const snap = await getDoc(userRef);
        if (!snap.exists()) {
            invShowToast('User profile not found.', true);
            return;
        }
        const data = snap.data();
        invCompanyId = data.companyId || null;
        if (!invCompanyId) {
            invShowToast('Your profile is missing company information.', true);
        }
    } catch (e) {
        console.error('[Inventory] Error loading user company', e);
        invShowToast('Error loading profile. Please try again.', true);
    }
}

function invSetupUserInfo(user) {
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

function invSetupEventListeners() {
    const logoutBtn = document.getElementById('logoutButton');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', async () => {
            try {
                await window.signOut(invAuth);
                window.location.href = 'index.html';
            } catch (e) {
                console.error(e);
                invShowToast('Error signing out.', true);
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

    // Refresh
    const refreshBtn = document.getElementById('invRefreshButton');
    if (refreshBtn) {
        refreshBtn.addEventListener('click', async () => {
            await invRefreshProducts();
            await invLoadCategories();
        });
    }

    // Search
    const searchInput = document.getElementById('invSearchInput');
    const clearSearchBtn = document.getElementById('invClearSearch');
    if (searchInput) {
        searchInput.addEventListener('input', () => {
            invSearchText = searchInput.value.trim().toLowerCase();
            if (clearSearchBtn) {
                clearSearchBtn.style.display = invSearchText ? 'inline-block' : 'none';
            }
            invRenderProducts();
        });
    }
    if (clearSearchBtn && searchInput) {
        clearSearchBtn.addEventListener('click', () => {
            invSearchText = '';
            searchInput.value = '';
            clearSearchBtn.style.display = 'none';
            invRenderProducts();
        });
    }

    // Quick actions
    const receiveAction = document.getElementById('invActionReceive');
    if (receiveAction) {
        receiveAction.addEventListener('click', () => {
            if (!invSelectedProduct) {
                invShowToast('Select a product first by clicking on it.', true);
                return;
            }
            invOpenReceiveModal(invSelectedProduct);
        });
    }

    const scanAction = document.getElementById('invActionScanQR');
    if (scanAction) {
        scanAction.addEventListener('click', () => {
            invOpenQRScanner();
        });
    }

    const addProductAction = document.getElementById('invActionAddProduct');
    if (addProductAction) {
        addProductAction.addEventListener('click', () => {
            invOpenAddProductModal();
        });
    }

    const bulkPricesAction = document.getElementById('invActionBulkPrices');
    if (bulkPricesAction) {
        bulkPricesAction.addEventListener('click', () => {
            invOpenBulkPriceModal();
        });
    }

    const exportAction = document.getElementById('invActionExportCSV');
    if (exportAction) {
        exportAction.addEventListener('click', () => {
            invExportProductsCSV();
        });
    }

    const importPickerInput = document.getElementById('invImportPicker');
    const importAction = document.getElementById('invActionImportCSV');
    if (importAction && importPickerInput) {
        importAction.addEventListener('click', () => {
            importPickerInput.click();
        });
        importPickerInput.addEventListener('change', async (e) => {
            if (importPickerInput.files && importPickerInput.files[0]) {
                await invImportProductsCSV(importPickerInput.files[0]);
                importPickerInput.value = '';
            }
        });
    }

    const sampleTemplateAction = document.getElementById('invActionSampleTemplate');
    if (sampleTemplateAction) {
        sampleTemplateAction.addEventListener('click', () => {
            invExportBulkAddTemplate();
        });
    }

    const bulkAddPicker = document.getElementById('invBulkAddPicker');
    const bulkAddAction = document.getElementById('invActionBulkAdd');
    if (bulkAddAction && bulkAddPicker) {
        bulkAddAction.addEventListener('click', () => {
            bulkAddPicker.click();
        });
        bulkAddPicker.addEventListener('change', async (e) => {
            if (bulkAddPicker.files && bulkAddPicker.files[0]) {
                await invBulkAddProducts(bulkAddPicker.files[0]);
                bulkAddPicker.value = '';
            }
        });
    }

    const priceImportPicker = document.getElementById('invPriceImportPicker');
    const priceOnlyAction = document.getElementById('invActionPriceOnly');
    if (priceOnlyAction && priceImportPicker) {
        priceOnlyAction.addEventListener('click', () => {
            priceImportPicker.click();
        });
        priceImportPicker.addEventListener('change', async (e) => {
            if (priceImportPicker.files && priceImportPicker.files[0]) {
                await invImportPricesOnly(priceImportPicker.files[0]);
                priceImportPicker.value = '';
            }
        });
    }

    // Receive modal controls
    document.querySelectorAll('[data-close]').forEach(btn => {
        btn.addEventListener('click', () => {
            const targetId = btn.getAttribute('data-close');
            const backdrop = document.getElementById(targetId);
            if (backdrop) backdrop.classList.remove('active');
        });
    });

    const receiveConfirmBtn = document.getElementById('invReceiveConfirmBtn');
    if (receiveConfirmBtn) {
        receiveConfirmBtn.addEventListener('click', async () => {
            await invConfirmReceiveStock();
        });
    }

    const detailReceiveBtn = document.getElementById('invDetailReceiveBtn');
    if (detailReceiveBtn) {
        detailReceiveBtn.addEventListener('click', () => {
            if (!invSelectedProduct) {
                invShowToast('No product selected.', true);
                return;
            }
            invOpenReceiveModal(invSelectedProduct);
        });
    }

    const detailSaveBtn = document.getElementById('invDetailSaveBtn');
    if (detailSaveBtn) {
        detailSaveBtn.addEventListener('click', async () => {
            await invSaveProductDetails();
        });
    }

    // Auto-calculate USD when MVR price changes
    document.addEventListener('input', (e) => {
        if (e.target.id === 'invEditPriceMVR') {
            const mvrInput = e.target;
            const usdDisplay = document.getElementById('invPriceUSDDisplay');
            if (usdDisplay) {
                const mvrValue = parseFloat(mvrInput.value);
                if (!isNaN(mvrValue) && mvrValue >= 0) {
                    const usdValue = mvrValue / 16;
                    usdDisplay.textContent = `USD: $${usdValue.toFixed(2)}`;
                } else {
                    usdDisplay.textContent = 'USD: $0.00';
                }
            }
        }
    });

    // Add Product modal
    const addProductConfirmBtn = document.getElementById('invAddProductConfirmBtn');
    if (addProductConfirmBtn) {
        addProductConfirmBtn.addEventListener('click', async () => {
            await invConfirmAddProduct();
        });
    }

    // Bulk Price Update modal
    const bulkPriceFile = document.getElementById('invBulkPriceFile');
    const bulkPriceConfirmBtn = document.getElementById('invBulkPriceConfirmBtn');
    if (bulkPriceFile) {
        bulkPriceFile.addEventListener('change', async (e) => {
            if (e.target.files && e.target.files[0]) {
                await invPreviewBulkPriceCSV(e.target.files[0]);
            }
        });
    }
    if (bulkPriceConfirmBtn) {
        bulkPriceConfirmBtn.addEventListener('click', async () => {
            if (bulkPriceFile && bulkPriceFile.files && bulkPriceFile.files[0]) {
                await invConfirmBulkPriceUpdate(bulkPriceFile.files[0]);
            }
        });
    }

    // QR Scanner - set up event listener after DOM is ready
    setTimeout(() => {
        const qrStartBtn = document.getElementById('invQRStartBtn');
        if (qrStartBtn) {
            qrStartBtn.addEventListener('click', () => {
                invStartQRScanner();
            });
        }
    }, 100);

    // Image lightbox close handlers
    const imgLightbox = document.getElementById('invImageLightbox');
    const imgLightboxClose = document.getElementById('invImageLightboxClose');
    if (imgLightbox) {
        imgLightbox.addEventListener('click', (e) => {
            if (e.target === imgLightbox) {
                imgLightbox.classList.remove('active');
            }
        });
    }
    if (imgLightboxClose) {
        imgLightboxClose.addEventListener('click', () => {
            const backdrop = document.getElementById('invImageLightbox');
            if (backdrop) backdrop.classList.remove('active');
        });
    }
}

async function invRefreshProducts() {
    if (!invCompanyId || !window.firestore) return;
    try {
        const { collection, getDocs, where, query } = window.firestore;
        const productsRef = collection(invDb, 'companies', invCompanyId, 'products');
        // Only active products, like native app
        const q = query(productsRef, where('isActive', '==', true));
        const snap = await getDocs(q);

        invProducts = [];
        snap.forEach(docSnap => {
            const data = docSnap.data();
            invProducts.push({
                id: docSnap.id,
                name: data.name || 'Unnamed',
                price: data.price || 0,
                category: data.category || 'Uncategorized',
                sku: data.sku || '',
                symbol: data.symbol || '📦',
                color: data.color || '#6366f1',
                isActive: data.isActive !== false,
                currentStock: data.currentStock || 0,
                minStockLevel: data.minStockLevel || 0,
                maxStockLevel: data.maxStockLevel || null,
                costPrice: data.costPrice || null,
                supplier: data.supplier || null,
                imageBase64: data.imageBase64 || null,
                unitOfMeasure: data.unitOfMeasure || 'pcs',
                // Additional fields from database
                barcode: data.barcode || null,
                description: data.description || null,
                proposedPrice: data.proposedPrice || null,
                tax: data.tax || null,
                pricingType: data.pricingType || null,
                tags: data.tags || null,
                variants: data.variants || null,
                bundleProducts: data.bundleProducts || null,
                qrPayload: data.qrPayload || null,
                labelTemplate: data.labelTemplate || null,
                boxNumber: data.boxNumber || null,
                createdAt: data.createdAt || null,
                updatedAt: data.updatedAt || null
            });
        });

        invUpdateMetrics();
        invBuildStockFilterChips();
        invBuildCategoryChips();
        invRenderProducts();
    } catch (e) {
        console.error('[Inventory] Error loading products', e);
        invShowToast('Error loading products.', true);
    }
}

async function invLoadCategories() {
    if (!invCompanyId || !window.firestore) return;
    try {
        const { collection, getDocs } = window.firestore;
        const catRef = collection(invDb, 'companies', invCompanyId, 'categories');
        const snap = await getDocs(catRef);
        invCategories = [];
        snap.forEach(docSnap => {
            invCategories.push({
                id: docSnap.id,
                ...(docSnap.data() || {})
            });
        });
        invUpdateCategoryAndSupplierCounts();
    } catch (e) {
        console.error('[Inventory] Error loading categories', e);
    }
}

function invUpdateCategoryAndSupplierCounts() {
    const categoryCountEl = document.getElementById('invCategoryCount');
    const supplierCountEl = document.getElementById('invSupplierCount');

    const distinctCategories = new Set(invProducts.map(p => p.category).filter(Boolean));
    const distinctSuppliers = new Set(invProducts.map(p => p.supplier).filter(Boolean));

    if (categoryCountEl) categoryCountEl.textContent = String(distinctCategories.size);
    if (supplierCountEl) supplierCountEl.textContent = String(distinctSuppliers.size);
}

function invUpdateMetrics() {
    const totalCount = invProducts.length;
    const activeCount = invProducts.filter(p => p.isActive).length;
    const lowStockCount = invProducts.filter(p => {
        const current = p.currentStock || 0;
        const min = p.minStockLevel || 0;
        return current > 0 && current <= min;
    }).length;
    const totalUnits = invProducts.reduce((sum, p) => sum + (p.currentStock || 0), 0);
    const totalValue = invProducts.reduce((sum, p) => {
        const stock = p.currentStock || 0;
        const priceUSD = p.price || 0;
        // Convert USD to MVR: 1 USD = 16 MVR
        const priceMVR = priceUSD * 16;
        return sum + stock * priceMVR;
    }, 0);

    const totalProductsEl = document.getElementById('invTotalProducts');
    const activeProductsEl = document.getElementById('invActiveProducts');
    const lowStockEl = document.getElementById('invLowStockCount');
    const totalUnitsEl = document.getElementById('invTotalStockUnits');
    const valueEl = document.getElementById('invInventoryValue');

    if (totalProductsEl) totalProductsEl.textContent = String(totalCount);
    if (activeProductsEl) activeProductsEl.textContent = String(activeCount);
    if (lowStockEl) lowStockEl.textContent = String(lowStockCount);
    if (totalUnitsEl) totalUnitsEl.textContent = String(totalUnits);
    if (valueEl) valueEl.textContent = invFormatMVR(totalValue);

    invUpdateCategoryAndSupplierCounts();
}

function invBuildStockFilterChips() {
    const container = document.getElementById('invStockFilterChips');
    if (!container) return;

    const configs = [
        { key: 'all', label: 'All Stock' },
        { key: 'lowStock', label: 'Low Stock' },
        { key: 'zeroStock', label: 'Zero Stock' }
    ];

    container.innerHTML = '';
    configs.forEach(cfg => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'inv-chip-filter' + (invStockFilter === cfg.key ? ' active' : '');
        btn.textContent = cfg.label;
        btn.addEventListener('click', () => {
            invStockFilter = cfg.key;
            Array.from(container.children).forEach(child => child.classList.remove('active'));
            btn.classList.add('active');
            invRenderProducts();
        });
        container.appendChild(btn);
    });
}

function invBuildCategoryChips() {
    const container = document.getElementById('invCategoryChips');
    if (!container) return;

    const set = new Set(invProducts.map(p => p.category || 'Uncategorized'));
    const categories = ['All', ...Array.from(set).sort()];

    container.innerHTML = '';
    categories.forEach(cat => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'inv-chip-filter' + (invSelectedCategory === cat ? ' active' : '');
        btn.textContent = cat;
        btn.addEventListener('click', () => {
            invSelectedCategory = cat;
            Array.from(container.children).forEach(child => child.classList.remove('active'));
            btn.classList.add('active');
            invRenderProducts();
        });
        container.appendChild(btn);
    });
}

function invGetFilteredProducts() {
    let result = invProducts.slice();

    // Category filter
    if (invSelectedCategory !== 'All') {
        result = result.filter(p => (p.category || 'Uncategorized') === invSelectedCategory);
    }

    // Stock filter
    result = result.filter(p => {
        const current = p.currentStock || 0;
        const min = p.minStockLevel || 0;
        if (invStockFilter === 'lowStock') {
            return current > 0 && current <= min;
        }
        if (invStockFilter === 'zeroStock') {
            return current === 0;
        }
        return true;
    });

    // Search filter
    if (invSearchText) {
        result = result.filter(p => {
            const name = (p.name || '').toLowerCase();
            const sku = (p.sku || '').toLowerCase();
            return name.includes(invSearchText) || sku.includes(invSearchText);
        });
    }

    return result;
}

function invRenderProducts() {
    const grid = document.getElementById('invProductsGrid');
    if (!grid) return;

    const products = invGetFilteredProducts();
    if (!products.length) {
        grid.innerHTML = `
            <div class="inv-empty-state">
                <div class="inv-empty-state-icon">📦</div>
                <div class="inv-empty-state-text">No products match the current filters.</div>
            </div>
        `;
        return;
    }

    grid.innerHTML = '';
    products.forEach(product => {
        const card = document.createElement('div');
        card.className = 'inv-product-card';

        const priceMVR = ((product.price || 0) * 16).toFixed(2);
        const supplier = product.supplier || 'No supplier';

        card.innerHTML = `
            <div class="inv-product-image" style="background:${product.color || '#e5e7eb'}20;">
                ${product.imageBase64
                    ? `<img src="data:image/png;base64,${product.imageBase64}" alt="${product.name || 'Product'}">`
                    : `<span>${product.symbol || '📦'}</span>`
                }
            </div>
            <div class="inv-product-name" title="${product.name || ''}">${product.name || 'Unnamed'}</div>
            <div class="inv-product-price">Rf ${priceMVR}</div>
            <div class="inv-product-supplier">${supplier}</div>
        `;

        card.addEventListener('click', () => {
            invSelectedProduct = product;
            invOpenProductDetail(product);
        });

        grid.appendChild(card);
    });
}

function invOpenReceiveModal(product) {
    const backdrop = document.getElementById('invReceiveModal');
    const label = document.getElementById('invReceiveProductLabel');
    const qtyInput = document.getElementById('invReceiveQuantity');
    const costInput = document.getElementById('invReceiveCostPrice');

    if (!backdrop || !label || !qtyInput || !costInput) return;

    label.textContent = `${product.name || 'Unnamed'} (${product.sku || 'No SKU'})`;
    qtyInput.value = '1';
    costInput.value = '';
    backdrop.classList.add('active');
}

function invOpenProductDetail(product) {
    const backdrop = document.getElementById('invProductDetailModal');
    const title = document.getElementById('invDetailTitle');
    const sku = document.getElementById('invDetailSKU');
    const imageContainer = document.getElementById('invDetailImageContainer');
    const stockBadge = document.getElementById('invDetailStockBadge');
    const body = document.getElementById('invDetailBody');

    if (!backdrop || !title || !sku || !imageContainer || !stockBadge || !body) return;

    // Set title and SKU
    title.textContent = product.name || 'Product Details';
    sku.textContent = `SKU: ${product.sku || '—'}`;

    // Set image and click-to-zoom
    if (product.imageBase64) {
        imageContainer.innerHTML = `<img src="data:image/png;base64,${product.imageBase64}" alt="${product.name || 'Product'}">`;
    } else {
        imageContainer.innerHTML = `<span style="background:${product.color || '#6366f1'}20;padding:20px;border-radius:12px;">${product.symbol || '📦'}</span>`;
    }

    // Attach click handler to open fullscreen lightbox
    imageContainer.onclick = () => {
        invOpenImageLightbox(product);
    };

    // Calculate stock status
    const stock = product.currentStock || 0;
    const min = product.minStockLevel || 0;
    let statusClass = 'healthy';
    let statusText = 'In Stock';
    let statusIcon = '✅';

    if (stock === 0) {
        statusClass = 'zero';
        statusText = 'Out of Stock';
        statusIcon = '❌';
    } else if (stock > 0 && stock <= min) {
        statusClass = 'low';
        statusText = 'Low Stock';
        statusIcon = '⚠️';
    }

    stockBadge.innerHTML = `
        <div class="inv-stock-badge ${statusClass}">
            <span>${statusIcon}</span>
            <span>${statusText} • ${stock} ${product.unitOfMeasure || 'pcs'}</span>
        </div>
    `;

    // Build detail cards - show all fields from database
    const priceMVR = ((product.price || 0) * 16).toFixed(2);
    // costPrice is already stored in MVR in the database
    const costPriceMVR = product.costPrice != null ? (product.costPrice || 0).toFixed(2) : null;
    const proposedPriceMVR = product.proposedPrice != null ? ((product.proposedPrice || 0) * 16).toFixed(2) : null;
    const taxMVR = product.tax != null ? ((product.tax || 0) * 16).toFixed(2) : null;

    // Format date
    const formatDate = (timestamp) => {
        if (!timestamp) return '—';
        try {
            const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
            return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
        } catch (e) {
            return '—';
        }
    };

    // Format array
    const formatArray = (arr) => {
        if (!arr || !Array.isArray(arr) || arr.length === 0) return '—';
        return arr.join(', ');
    };

    body.innerHTML = `
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>📝</span>
                <span>Name</span>
            </div>
            <input id="invEditName" class="inv-detail-input" type="text" value="${product.name || ''}">
        </div>
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>🔢</span>
                <span>SKU</span>
            </div>
            <input id="invEditSKU" class="inv-detail-input" type="text" value="${product.sku || ''}">
        </div>
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>📦</span>
                <span>Category</span>
            </div>
            <input id="invEditCategory" class="inv-detail-input" type="text" value="${product.category || ''}">
        </div>
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>🏢</span>
                <span>Supplier</span>
            </div>
            <input id="invEditSupplier" class="inv-detail-input" type="text" value="${product.supplier || ''}">
        </div>
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>💰</span>
                <span>Selling Price (MVR)</span>
            </div>
            <input id="invEditPriceMVR" class="inv-detail-input" type="number" min="0" step="0.01" value="${priceMVR}" placeholder="Enter price in MVR">
            <div class="inv-detail-card-value muted" id="invPriceUSDDisplay">USD: $${(product.price || 0).toFixed(2)}</div>
        </div>
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>💵</span>
                <span>Cost Price (MVR)</span>
            </div>
            <input id="invEditCostMVR" class="inv-detail-input" type="number" min="0" step="0.01" value="${product.costPrice != null ? (product.costPrice || 0).toFixed(2) : ''}">
        </div>
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>💡</span>
                <span>Proposed Price (USD)</span>
            </div>
            <input id="invEditProposedUSD" class="inv-detail-input" type="number" min="0" step="0.01" value="${product.proposedPrice != null ? (product.proposedPrice || 0).toFixed(2) : ''}">
            <div class="inv-detail-card-value muted">MVR: ${product.proposedPrice != null ? `Rf ${proposedPriceMVR}` : '—'}</div>
        </div>
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>📊</span>
                <span>Current Stock</span>
            </div>
            <div class="inv-detail-card-value">${stock} ${product.unitOfMeasure || 'pcs'}</div>
        </div>
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>📉</span>
                <span>Min Stock Level</span>
            </div>
            <input id="invEditMinStock" class="inv-detail-input" type="number" min="0" step="1" value="${min}">
        </div>
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>📈</span>
                <span>Max Stock Level</span>
            </div>
            <div class="inv-detail-card-value ${!product.maxStockLevel ? 'muted' : ''}">${product.maxStockLevel != null ? `${product.maxStockLevel} ${product.unitOfMeasure || 'pcs'}` : 'Not set'}</div>
        </div>
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>📏</span>
                <span>Unit of Measure</span>
            </div>
            <input id="invEditUnit" class="inv-detail-input" type="text" value="${product.unitOfMeasure || 'pcs'}">
        </div>
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>🏷️</span>
                <span>Barcode</span>
            </div>
            <input id="invEditBarcode" class="inv-detail-input ${!product.barcode ? 'muted' : ''}" type="text" value="${product.barcode || ''}" placeholder="Not set">
        </div>
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>📝</span>
                <span>Description</span>
            </div>
            <textarea id="invEditDescription" class="inv-detail-textarea ${!product.description ? 'muted' : ''}" placeholder="No description">${product.description || ''}</textarea>
        </div>
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>💰</span>
                <span>Tax (USD)</span>
            </div>
            <input id="invEditTaxUSD" class="inv-detail-input ${!product.tax ? 'muted' : ''}" type="number" min="0" step="0.01" value="${product.tax != null ? (product.tax || 0).toFixed(2) : ''}" placeholder="0.00">
            <div class="inv-detail-card-value muted">MVR: ${product.tax != null ? `Rf ${taxMVR}` : '—'}</div>
        </div>
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>🏷️</span>
                <span>Pricing Type</span>
            </div>
            <input id="invEditPricingType" class="inv-detail-input ${!product.pricingType ? 'muted' : ''}" type="text" value="${product.pricingType || ''}" placeholder="Not set">
        </div>
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>🏷️</span>
                <span>Tags</span>
            </div>
            <input id="invEditTags" class="inv-detail-input ${!product.tags || product.tags.length === 0 ? 'muted' : ''}" type="text" value="${(product.tags || []).join(', ')}" placeholder="Comma separated">
        </div>
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>🔄</span>
                <span>Variants</span>
            </div>
            <input id="invEditVariants" class="inv-detail-input ${!product.variants || product.variants.length === 0 ? 'muted' : ''}" type="text" value="${(product.variants || []).join(', ')}" placeholder="Comma separated">
        </div>
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>📦</span>
                <span>Bundle Products</span>
            </div>
            <input id="invEditBundle" class="inv-detail-input ${!product.bundleProducts || product.bundleProducts.length === 0 ? 'muted' : ''}" type="text" value="${(product.bundleProducts || []).join(', ')}" placeholder="Comma separated product IDs">
        </div>
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>📱</span>
                <span>QR Payload</span>
            </div>
            <textarea id="invEditQrPayload" class="inv-detail-textarea ${!product.qrPayload ? 'muted' : ''}" placeholder="Not set" style="word-break: break-all;">${product.qrPayload || ''}</textarea>
        </div>
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>🏷️</span>
                <span>Label Template</span>
            </div>
            <input id="invEditLabelTemplate" class="inv-detail-input ${!product.labelTemplate ? 'muted' : ''}" type="text" value="${product.labelTemplate || ''}" placeholder="Not set">
        </div>
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>📦</span>
                <span>Box Number</span>
            </div>
            <input id="invEditBoxNumber" class="inv-detail-input ${!product.boxNumber ? 'muted' : ''}" type="text" value="${product.boxNumber || ''}" placeholder="Not set">
        </div>
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>✅</span>
                <span>Status</span>
            </div>
            <div class="inv-detail-card-value">
                <label style="display:inline-flex;align-items:center;gap:8px;font-size:13px;">
                    <input id="invEditIsActive" type="checkbox" ${product.isActive ? 'checked' : ''}>
                    <span>${product.isActive ? 'Active' : 'Inactive'}</span>
                </label>
            </div>
        </div>
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>📅</span>
                <span>Created At</span>
            </div>
            <div class="inv-detail-card-value ${!product.createdAt ? 'muted' : ''}">${formatDate(product.createdAt)}</div>
        </div>
        <div class="inv-detail-card">
            <div class="inv-detail-card-label">
                <span>🔄</span>
                <span>Updated At</span>
            </div>
            <div class="inv-detail-card-value ${!product.updatedAt ? 'muted' : ''}">${formatDate(product.updatedAt)}</div>
        </div>
    `;

    backdrop.classList.add('active');
}

async function invConfirmReceiveStock() {
    if (!invSelectedProduct) {
        invShowToast('No product selected.', true);
        return;
    }
    if (!invCompanyId) {
        invShowToast('Company is not set. Please reload.', true);
        return;
    }

    const qtyInput = document.getElementById('invReceiveQuantity');
    const costInput = document.getElementById('invReceiveCostPrice');
    if (!qtyInput || !costInput) return;

    let qty = parseInt(qtyInput.value, 10);
    if (isNaN(qty) || qty <= 0) {
        qty = 1;
    }

    const costValue = costInput.value.trim();
    let costPrice = null;
    if (costValue !== '') {
        const parsed = parseFloat(costValue);
        if (!isNaN(parsed) && parsed >= 0) {
            costPrice = parsed;
        }
    }

    invShowLoading(true);
    try {
        const { doc, updateDoc, collection, addDoc, Timestamp } = window.firestore;

        const productRef = doc(invDb, 'companies', invCompanyId, 'products', invSelectedProduct.id);

        const previousStock = invSelectedProduct.currentStock || 0;
        const newStock = previousStock + qty;

        const updateData = {
            currentStock: newStock,
            updatedAt: Timestamp.now()
        };
        if (costPrice != null) {
            updateData.costPrice = costPrice;
        }

        await updateDoc(productRef, updateData);

        // Log inventory transaction (simple receive)
        const txRef = collection(invDb, 'companies', invCompanyId, 'inventoryTransactions');
        await addDoc(txRef, {
            productId: invSelectedProduct.id,
            productName: invSelectedProduct.name || '',
            productSku: invSelectedProduct.sku || '',
            transactionType: 'receive',
            quantityChange: qty,
            previousStock,
            newStock,
            userId: invCurrentUser?.uid || '',
            userEmail: invCurrentUser?.email || '',
            referenceId: null,
            notes: costPrice != null ? `Cost: ${costPrice.toFixed(2)} MVR` : '',
            createdAt: Timestamp.now()
        });

        // Optional: log inventory activity
        const actRef = collection(invDb, 'companies', invCompanyId, 'inventoryActivities');
        await addDoc(actRef, {
            activityType: 'inventory_receive',
            productId: invSelectedProduct.id,
            productName: invSelectedProduct.name || '',
            productSku: invSelectedProduct.sku || '',
            timestamp: Timestamp.now(),
            performedBy: invCurrentUser?.displayName || (invCurrentUser?.email || ''),
            performedByEmail: invCurrentUser?.email || '',
            details: `Received ${qty} units`,
            metadata: {},
            createdAt: Timestamp.now()
        });

        invShowToast('Stock received successfully.');

        // Close modal
        const receiveBackdrop = document.getElementById('invReceiveModal');
        if (receiveBackdrop) receiveBackdrop.classList.remove('active');

        // Reload products to reflect new stock
        await invRefreshProducts();
    } catch (e) {
        console.error('[Inventory] Error receiving stock', e);
        invShowToast('Failed to receive stock.', true);
    } finally {
        invShowLoading(false);
    }
}

function invExportProductsCSV() {
    const products = invGetFilteredProducts();
    if (!products.length) {
        invShowToast('No products to export for current filters.', true);
        return;
    }

    const headers = [
        'id',
        'name',
        'sku',
        'category',
        'supplier',
        'currentStock',
        'minStockLevel',
        'maxStockLevel',
        'priceMVR',
        'costPriceMVR',
        'unitOfMeasure'
    ];

    const rows = products.map(p => [
        p.id,
        (p.name || '').replace(/"/g, '""'),
        (p.sku || '').replace(/"/g, '""'),
        (p.category || '').replace(/"/g, '""'),
        (p.supplier || '').replace(/"/g, '""'),
        p.currentStock || 0,
        p.minStockLevel || 0,
        p.maxStockLevel || '',
        p.price || 0,
        p.costPrice != null ? p.costPrice : '',
        p.unitOfMeasure || 'pcs'
    ]);

    let csv = headers.join(',') + '\n';
    rows.forEach(row => {
        const line = row.map(value => {
            if (typeof value === 'string') {
                return `"${value}"`;
            }
            return String(value);
        }).join(',');
        csv += line + '\n';
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'inventory-products.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    invShowToast('Exported products CSV.');
}

function invFormatMVR(amount) {
    const num = amount || 0;
    return `Rf ${num.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    })}`;
}

function invShowToast(message, isError = false) {
    const el = document.getElementById('invToast');
    if (!el) return;
    el.textContent = message;
    el.classList.toggle('error', !!isError);
    el.classList.add('show');
    setTimeout(() => {
        el.classList.remove('show');
    }, 3000);
}

function invShowLoading(show) {
    const el = document.getElementById('invLoadingOverlay');
    if (!el) return;
    el.classList.toggle('active', !!show);
}

// ===== Image Lightbox =====
function invOpenImageLightbox(product) {
    const backdrop = document.getElementById('invImageLightbox');
    const img = document.getElementById('invImageLightboxImg');
    if (!backdrop || !img) return;

    if (product.imageBase64) {
        img.src = `data:image/png;base64,${product.imageBase64}`;
    } else {
        // Fallback: simple placeholder color block with symbol text
        const canvas = document.createElement('canvas');
        canvas.width = 800;
        canvas.height = 800;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = product.color || '#111827';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.font = '200px system-ui';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#f9fafb';
        ctx.fillText(product.symbol || '📦', canvas.width / 2, canvas.height / 2);
        img.src = canvas.toDataURL('image/png');
    }

    backdrop.classList.add('active');
}

// ===== Save Product Details =====
async function invSaveProductDetails() {
    if (!invSelectedProduct) {
        invShowToast('No product selected.', true);
        return;
    }
    if (!invCompanyId) {
        invShowToast('Company is not set. Please reload.', true);
        return;
    }

    const getVal = (id) => {
        const el = document.getElementById(id);
        return el ? el.value.trim() : '';
    };

    const name = getVal('invEditName');
    const sku = getVal('invEditSKU');

    if (!name || !sku) {
        invShowToast('Name and SKU are required.', true);
        return;
    }

    // Basic fields
    const category = getVal('invEditCategory') || 'Uncategorized';
    const supplier = getVal('invEditSupplier') || null;
    const unit = getVal('invEditUnit') || 'pcs';
    const barcode = getVal('invEditBarcode') || null;
    const description = getVal('invEditDescription') || null;
    const pricingType = getVal('invEditPricingType') || null;
    const labelTemplate = getVal('invEditLabelTemplate') || null;
    const boxNumber = getVal('invEditBoxNumber') || null;

    // Numeric helpers
    const parseNum = (id) => {
        const v = getVal(id);
        if (v === '') return null;
        const n = parseFloat(v);
        return isNaN(n) ? null : n;
    };
    const parseIntNum = (id) => {
        const v = getVal(id);
        if (v === '') return null;
        const n = parseInt(v, 10);
        return isNaN(n) ? null : n;
    };

    // Price: user enters MVR, we convert to USD for storage (1 USD = 16 MVR)
    const priceMVR = parseNum('invEditPriceMVR');
    const priceUSD = priceMVR != null ? priceMVR / 16 : null;
    const costMVR = parseNum('invEditCostMVR');
    const proposedUSD = parseNum('invEditProposedUSD');
    const taxUSD = parseNum('invEditTaxUSD');
    const minStock = parseIntNum('invEditMinStock');
    const maxStock = parseIntNum('invEditMaxStock');

    // Arrays (comma separated)
    const toArray = (id) => {
        const v = getVal(id);
        if (!v) return [];
        return v.split(',').map(s => s.trim()).filter(Boolean);
    };
    const tags = toArray('invEditTags');
    const variants = toArray('invEditVariants');
    const bundleProducts = toArray('invEditBundle');

    const qrPayload = getVal('invEditQrPayload') || null;

    const isActiveEl = document.getElementById('invEditIsActive');
    const isActive = isActiveEl ? !!isActiveEl.checked : invSelectedProduct.isActive;

    invShowLoading(true);
    try {
        const { doc, updateDoc, Timestamp } = window.firestore;
        const productRef = doc(invDb, 'companies', invCompanyId, 'products', invSelectedProduct.id);

        const updateData = {
            name,
            sku,
            category,
            supplier,
            unitOfMeasure: unit,
            barcode,
            description,
            pricingType,
            labelTemplate,
            boxNumber,
            isActive,
            updatedAt: Timestamp.now()
        };

        if (priceUSD != null) updateData.price = priceUSD;
        if (costMVR != null) updateData.costPrice = costMVR;
        if (proposedUSD != null) updateData.proposedPrice = proposedUSD;
        if (taxUSD != null) updateData.tax = taxUSD;
        if (minStock != null) updateData.minStockLevel = minStock;
        if (maxStock != null) updateData.maxStockLevel = maxStock;

        updateData.tags = tags.length ? tags : [];
        updateData.variants = variants.length ? variants : [];
        updateData.bundleProducts = bundleProducts.length ? bundleProducts : [];
        updateData.qrPayload = qrPayload;

        await updateDoc(productRef, updateData);

        invShowToast('Product updated.');
        await invRefreshProducts();

        // Update selected product reference
        const updated = invProducts.find(p => p.id === invSelectedProduct.id);
        if (updated) {
            invSelectedProduct = updated;
        }
    } catch (e) {
        console.error('[Inventory] Error saving product details', e);
        invShowToast('Failed to save product.', true);
    } finally {
        invShowLoading(false);
    }
}

// ===== Add Product =====
function invOpenAddProductModal() {
    const modal = document.getElementById('invAddProductModal');
    if (!modal) return;
    
    // Reset form
    document.getElementById('invAddName').value = '';
    document.getElementById('invAddSKU').value = '';
    document.getElementById('invAddCategory').value = '';
    document.getElementById('invAddSupplier').value = '';
    document.getElementById('invAddPrice').value = '';
    document.getElementById('invAddCostPrice').value = '';
    document.getElementById('invAddStock').value = '0';
    document.getElementById('invAddMinStock').value = '0';
    
    modal.classList.add('active');
}

async function invConfirmAddProduct() {
    if (!invCompanyId) {
        invShowToast('Company is not set. Please reload.', true);
        return;
    }

    const name = document.getElementById('invAddName').value.trim();
    const sku = document.getElementById('invAddSKU').value.trim();
    const category = document.getElementById('invAddCategory').value.trim();
    const supplier = document.getElementById('invAddSupplier').value.trim();
    const price = parseFloat(document.getElementById('invAddPrice').value);
    const costPrice = document.getElementById('invAddCostPrice').value.trim();
    const stock = parseInt(document.getElementById('invAddStock').value, 10) || 0;
    const minStock = parseInt(document.getElementById('invAddMinStock').value, 10) || 0;

    if (!name || !sku || isNaN(price) || price < 0) {
        invShowToast('Please fill in required fields (Name, SKU, Price).', true);
        return;
    }

    // Check if SKU already exists
    const existing = invProducts.find(p => (p.sku || '').toLowerCase() === sku.toLowerCase());
    if (existing) {
        invShowToast('Product with this SKU already exists.', true);
        return;
    }

    invShowLoading(true);
    try {
        const { collection, addDoc, Timestamp } = window.firestore;
        const productsRef = collection(invDb, 'companies', invCompanyId, 'products');
        
        const productData = {
            name,
            sku,
            category: category || 'Uncategorized',
            supplier: supplier || null,
            price: price, // USD
            costPrice: costPrice ? parseFloat(costPrice) : null,
            currentStock: stock,
            minStockLevel: minStock,
            maxStockLevel: null,
            isActive: true,
            symbol: '📦',
            color: '#6366f1',
            unitOfMeasure: 'pcs',
            createdAt: Timestamp.now(),
            updatedAt: Timestamp.now()
        };

        await addDoc(productsRef, productData);
        invShowToast('Product added successfully.');
        
        const modal = document.getElementById('invAddProductModal');
        if (modal) modal.classList.remove('active');
        
        await invRefreshProducts();
    } catch (e) {
        console.error('[Inventory] Error adding product', e);
        invShowToast('Failed to add product.', true);
    } finally {
        invShowLoading(false);
    }
}

// ===== Bulk Price Update =====
function invOpenBulkPriceModal() {
    const modal = document.getElementById('invBulkPriceModal');
    if (!modal) return;
    
    document.getElementById('invBulkPriceFile').value = '';
    document.getElementById('invBulkPricePreview').style.display = 'none';
    document.getElementById('invBulkPriceConfirmBtn').disabled = true;
    
    modal.classList.add('active');
}

async function invPreviewBulkPriceCSV(file) {
    const previewDiv = document.getElementById('invBulkPricePreview');
    const previewContent = document.getElementById('invBulkPricePreviewContent');
    const confirmBtn = document.getElementById('invBulkPriceConfirmBtn');
    
    try {
        const text = await file.text();
        const lines = text.split('\n').filter(l => l.trim());
        if (lines.length < 2) {
            invShowToast('CSV file is empty or invalid.', true);
            return;
        }

        const headers = lines[0].split(',').map(h => h.trim().replace(/"/g, ''));
        const idIndex = headers.findIndex(h => h.toLowerCase() === 'id' || h.toLowerCase() === 'sku');
        const priceIndex = headers.findIndex(h => h.toLowerCase() === 'price');

        if (idIndex === -1 || priceIndex === -1) {
            invShowToast('CSV must have "id" or "sku" and "price" columns.', true);
            return;
        }

        const rows = lines.slice(1, Math.min(6, lines.length)).map(line => {
            const cols = line.split(',').map(c => c.trim().replace(/"/g, ''));
            return { id: cols[idIndex], price: cols[priceIndex] };
        });

        previewContent.innerHTML = rows.map(r => 
            `<div style="padding:4px;font-size:11px;">${r.id}: ${r.price}</div>`
        ).join('');
        previewDiv.style.display = 'block';
        confirmBtn.disabled = false;
    } catch (e) {
        console.error('[Inventory] Error previewing CSV', e);
        invShowToast('Error reading CSV file.', true);
    }
}

async function invConfirmBulkPriceUpdate(file) {
    if (!invCompanyId) {
        invShowToast('Company is not set.', true);
        return;
    }

    invShowLoading(true);
    try {
        const text = await file.text();
        const lines = text.split('\n').filter(l => l.trim());
        const headers = lines[0].split(',').map(h => h.trim().replace(/"/g, ''));
        const idIndex = headers.findIndex(h => h.toLowerCase() === 'id' || h.toLowerCase() === 'sku');
        const priceIndex = headers.findIndex(h => h.toLowerCase() === 'price');

        if (idIndex === -1 || priceIndex === -1) {
            invShowToast('Invalid CSV format.', true);
            return;
        }

        const { doc, updateDoc, Timestamp } = window.firestore;
        let success = 0;
        let errors = 0;

        for (let i = 1; i < lines.length; i++) {
            const cols = lines[i].split(',').map(c => c.trim().replace(/"/g, ''));
            const idOrSku = cols[idIndex];
            const priceStr = cols[priceIndex];
            const price = parseFloat(priceStr);

            if (!idOrSku || isNaN(price) || price < 0) continue;

            // Find product by ID or SKU
            let product = invProducts.find(p => p.id === idOrSku || (p.sku || '').toLowerCase() === idOrSku.toLowerCase());
            if (!product) continue;

            try {
                const productRef = doc(invDb, 'companies', invCompanyId, 'products', product.id);
                await updateDoc(productRef, {
                    price: price, // USD
                    updatedAt: Timestamp.now()
                });
                success++;
            } catch (e) {
                console.error(`[Inventory] Error updating product ${product.id}`, e);
                errors++;
            }
        }

        invShowToast(`Updated ${success} products.${errors > 0 ? ` ${errors} errors.` : ''}`);
        
        const modal = document.getElementById('invBulkPriceModal');
        if (modal) modal.classList.remove('active');
        
        await invRefreshProducts();
    } catch (e) {
        console.error('[Inventory] Error bulk updating prices', e);
        invShowToast('Failed to update prices.', true);
    } finally {
        invShowLoading(false);
    }
}

// ===== Import Products CSV =====
async function invImportProductsCSV(file) {
    if (!invCompanyId) {
        invShowToast('Company is not set.', true);
        return;
    }

    invShowLoading(true);
    try {
        const text = await file.text();
        const lines = text.split('\n').filter(l => l.trim());
        if (lines.length < 2) {
            invShowToast('CSV file is empty.', true);
            return;
        }

        const headers = lines[0].split(',').map(h => h.trim().replace(/"/g, ''));
        const idIndex = headers.findIndex(h => h.toLowerCase() === 'id');
        const skuIndex = headers.findIndex(h => h.toLowerCase() === 'sku');
        const nameIndex = headers.findIndex(h => h.toLowerCase() === 'name');
        const priceIndex = headers.findIndex(h => h.toLowerCase() === 'pricemvr' || h.toLowerCase() === 'price');

        if (idIndex === -1 && skuIndex === -1) {
            invShowToast('CSV must have "id" or "sku" column.', true);
            return;
        }

        const { doc, updateDoc, Timestamp } = window.firestore;
        let success = 0;
        let errors = 0;

        for (let i = 1; i < lines.length; i++) {
            const cols = lines[i].split(',').map(c => c.trim().replace(/"/g, ''));
            const id = idIndex >= 0 ? cols[idIndex] : null;
            const sku = skuIndex >= 0 ? cols[skuIndex] : null;

            if (!id && !sku) continue;

            let product = invProducts.find(p => 
                (id && p.id === id) || (sku && (p.sku || '').toLowerCase() === sku.toLowerCase())
            );
            if (!product) continue;

            const updateData = { updatedAt: Timestamp.now() };
            if (nameIndex >= 0 && cols[nameIndex]) updateData.name = cols[nameIndex];
            if (priceIndex >= 0 && cols[priceIndex]) {
                const price = parseFloat(cols[priceIndex]);
                // If price is in MVR, convert to USD
                updateData.price = price / 16;
            }

            try {
                const productRef = doc(invDb, 'companies', invCompanyId, 'products', product.id);
                await updateDoc(productRef, updateData);
                success++;
            } catch (e) {
                console.error(`[Inventory] Error updating product ${product.id}`, e);
                errors++;
            }
        }

        invShowToast(`Updated ${success} products.${errors > 0 ? ` ${errors} errors.` : ''}`);
        await invRefreshProducts();
    } catch (e) {
        console.error('[Inventory] Error importing CSV', e);
        invShowToast('Failed to import CSV.', true);
    } finally {
        invShowLoading(false);
    }
}

// ===== Export Bulk Add Template =====
function invExportBulkAddTemplate() {
    const headers = ['name', 'sku', 'category', 'supplier', 'priceUSD', 'costPriceMVR', 'currentStock', 'minStockLevel', 'unitOfMeasure'];
    const sampleRow = ['Sample Product', 'SKU001', 'Category', 'Supplier', '10.00', '128.00', '50', '10', 'pcs'];
    
    let csv = headers.join(',') + '\n';
    csv += sampleRow.map(v => `"${v}"`).join(',') + '\n';
    
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'bulk-add-template.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    
    invShowToast('Template downloaded.');
}

// ===== Bulk Add Products =====
async function invBulkAddProducts(file) {
    if (!invCompanyId) {
        invShowToast('Company is not set.', true);
        return;
    }

    invShowLoading(true);
    try {
        const text = await file.text();
        const lines = text.split('\n').filter(l => l.trim());
        if (lines.length < 2) {
            invShowToast('CSV file is empty.', true);
            return;
        }

        const headers = lines[0].split(',').map(h => h.trim().replace(/"/g, ''));
        const nameIndex = headers.findIndex(h => h.toLowerCase() === 'name');
        const skuIndex = headers.findIndex(h => h.toLowerCase() === 'sku');
        const categoryIndex = headers.findIndex(h => h.toLowerCase() === 'category');
        const supplierIndex = headers.findIndex(h => h.toLowerCase() === 'supplier');
        const priceIndex = headers.findIndex(h => h.toLowerCase() === 'priceusd' || h.toLowerCase() === 'price');
        // costPrice is stored in MVR
        const costPriceIndex = headers.findIndex(h => h.toLowerCase() === 'costpricemvr' || h.toLowerCase() === 'costprice');
        const stockIndex = headers.findIndex(h => h.toLowerCase() === 'currentstock' || h.toLowerCase() === 'stock');
        const minStockIndex = headers.findIndex(h => h.toLowerCase() === 'minstocklevel' || h.toLowerCase() === 'minstock');
        const unitIndex = headers.findIndex(h => h.toLowerCase() === 'unitofmeasure' || h.toLowerCase() === 'unit');

        if (nameIndex === -1 || skuIndex === -1 || priceIndex === -1) {
            invShowToast('CSV must have "name", "sku", and "priceUSD" columns.', true);
            return;
        }

        const { collection, addDoc, Timestamp } = window.firestore;
        const productsRef = collection(invDb, 'companies', invCompanyId, 'products');
        let success = 0;
        let errors = 0;
        const existingSkus = new Set(invProducts.map(p => (p.sku || '').toLowerCase()));

        for (let i = 1; i < lines.length; i++) {
            const cols = lines[i].split(',').map(c => c.trim().replace(/"/g, ''));
            const name = cols[nameIndex];
            const sku = cols[skuIndex];
            const price = parseFloat(cols[priceIndex]);

            if (!name || !sku || isNaN(price) || price < 0) {
                errors++;
                continue;
            }

            if (existingSkus.has(sku.toLowerCase())) {
                errors++;
                continue;
            }

            try {
                const productData = {
                    name,
                    sku,
                    category: categoryIndex >= 0 && cols[categoryIndex] ? cols[categoryIndex] : 'Uncategorized',
                    supplier: supplierIndex >= 0 && cols[supplierIndex] ? cols[supplierIndex] : null,
                    price: price, // USD
                    costPrice: costPriceIndex >= 0 && cols[costPriceIndex] ? parseFloat(cols[costPriceIndex]) : null,
                    currentStock: stockIndex >= 0 ? (parseInt(cols[stockIndex], 10) || 0) : 0,
                    minStockLevel: minStockIndex >= 0 ? (parseInt(cols[minStockIndex], 10) || 0) : 0,
                    maxStockLevel: null,
                    isActive: true,
                    symbol: '📦',
                    color: '#6366f1',
                    unitOfMeasure: unitIndex >= 0 && cols[unitIndex] ? cols[unitIndex] : 'pcs',
                    createdAt: Timestamp.now(),
                    updatedAt: Timestamp.now()
                };

                await addDoc(productsRef, productData);
                existingSkus.add(sku.toLowerCase());
                success++;
            } catch (e) {
                console.error(`[Inventory] Error adding product ${sku}`, e);
                errors++;
            }
        }

        invShowToast(`Added ${success} products.${errors > 0 ? ` ${errors} errors/skipped.` : ''}`);
        await invRefreshProducts();
    } catch (e) {
        console.error('[Inventory] Error bulk adding products', e);
        invShowToast('Failed to add products.', true);
    } finally {
        invShowLoading(false);
    }
}

// ===== Import Prices Only =====
async function invImportPricesOnly(file) {
    if (!invCompanyId) {
        invShowToast('Company is not set.', true);
        return;
    }

    invShowLoading(true);
    try {
        const text = await file.text();
        const lines = text.split('\n').filter(l => l.trim());
        if (lines.length < 2) {
            invShowToast('CSV file is empty.', true);
            return;
        }

        const headers = lines[0].split(',').map(h => h.trim().replace(/"/g, ''));
        const idIndex = headers.findIndex(h => h.toLowerCase() === 'id' || h.toLowerCase() === 'sku');
        const priceIndex = headers.findIndex(h => h.toLowerCase() === 'price' || h.toLowerCase() === 'priceusd');

        if (idIndex === -1 || priceIndex === -1) {
            invShowToast('CSV must have "id" or "sku" and "price" columns.', true);
            return;
        }

        const { doc, updateDoc, Timestamp } = window.firestore;
        let success = 0;
        let errors = 0;

        for (let i = 1; i < lines.length; i++) {
            const cols = lines[i].split(',').map(c => c.trim().replace(/"/g, ''));
            const idOrSku = cols[idIndex];
            const priceStr = cols[priceIndex];
            let price = parseFloat(priceStr);

            // If price looks like MVR (large number), convert to USD
            if (price > 100) price = price / 16;

            if (!idOrSku || isNaN(price) || price < 0) continue;

            let product = invProducts.find(p => 
                p.id === idOrSku || (p.sku || '').toLowerCase() === idOrSku.toLowerCase()
            );
            if (!product) continue;

            try {
                const productRef = doc(invDb, 'companies', invCompanyId, 'products', product.id);
                await updateDoc(productRef, {
                    price: price, // USD
                    updatedAt: Timestamp.now()
                });
                success++;
            } catch (e) {
                console.error(`[Inventory] Error updating price for ${product.id}`, e);
                errors++;
            }
        }

        invShowToast(`Updated ${success} prices.${errors > 0 ? ` ${errors} errors.` : ''}`);
        await invRefreshProducts();
    } catch (e) {
        console.error('[Inventory] Error importing prices', e);
        invShowToast('Failed to import prices.', true);
    } finally {
        invShowLoading(false);
    }
}

// ===== QR Scanner =====
let qrScanner = null;

function invOpenQRScanner() {
    const modal = document.getElementById('invQRScannerModal');
    if (!modal) return;
    
    document.getElementById('invQRResult').style.display = 'none';
    document.getElementById('invQRResultText').textContent = '';
    
    modal.classList.add('active');
}

async function invStartQRScanner() {
    const container = document.getElementById('invQRScannerContainer');
    const resultDiv = document.getElementById('invQRResult');
    const resultText = document.getElementById('invQRResultText');
    
    if (!container || !window.Html5Qrcode) {
        invShowToast('QR scanner library not loaded.', true);
        return;
    }

    try {
        // Clear container
        container.innerHTML = '';
        qrScanner = new window.Html5Qrcode('invQRScannerContainer');
        
        await qrScanner.start(
            { facingMode: 'environment' },
            {
                fps: 10,
                qrbox: { width: 250, height: 250 }
            },
            (decodedText) => {
                if (resultDiv) resultDiv.style.display = 'block';
                if (resultText) resultText.textContent = decodedText;
                invHandleQRScanned(decodedText);
            },
            (errorMessage) => {
                // Ignore scanning errors
            }
        );
        
        const startBtn = document.getElementById('invQRStartBtn');
        if (startBtn) startBtn.style.display = 'none';
    } catch (e) {
        console.error('[Inventory] Error starting QR scanner', e);
        invShowToast('Failed to start camera. Please check permissions.', true);
    }
}

async function invHandleQRScanned(code) {
    if (!code) return;
    
    // Stop scanner
    if (qrScanner) {
        try {
            await qrScanner.stop();
            qrScanner = null;
        } catch (e) {
            console.error('[Inventory] Error stopping scanner', e);
        }
    }

    // Try to match product by SKU or barcode
    let product = invProducts.find(p => 
        (p.sku || '').toLowerCase() === code.toLowerCase() ||
        (p.barcode || '').toLowerCase() === code.toLowerCase()
    );

    // Try URL patterns
    if (!product && code.includes('/')) {
        const urlMatch = code.match(/\/p\/([^\/\?]+)/);
        if (urlMatch) {
            const sku = urlMatch[1];
            product = invProducts.find(p => (p.sku || '').toLowerCase() === sku.toLowerCase());
        }
        
        if (!product && code.includes('sku=')) {
            const skuMatch = code.match(/sku=([^&]+)/);
            if (skuMatch) {
                const sku = decodeURIComponent(skuMatch[1]);
                product = invProducts.find(p => (p.sku || '').toLowerCase() === sku.toLowerCase());
            }
        }
    }

    if (product) {
        invSelectedProduct = product;
        const modal = document.getElementById('invQRScannerModal');
        if (modal) modal.classList.remove('active');
        invOpenReceiveModal(product);
        invShowToast(`Found product: ${product.name}`);
    } else {
        invShowToast('Product not found for scanned code.', true);
    }
}

// Clean up QR scanner when modal closes
setTimeout(() => {
    const qrModal = document.getElementById('invQRScannerModal');
    if (qrModal) {
        const closeBtns = qrModal.querySelectorAll('[data-close="invQRScannerModal"]');
        closeBtns.forEach(btn => {
            btn.addEventListener('click', async () => {
                if (qrScanner) {
                    try {
                        await qrScanner.stop();
                        qrScanner.clear();
                    } catch (e) {
                        console.error('[Inventory] Error stopping scanner', e);
                    }
                    qrScanner = null;
                }
                const container = document.getElementById('invQRScannerContainer');
                if (container) {
                    container.innerHTML = `
                        <div style="text-align:center;">
                            <div style="font-size:14px;margin-bottom:8px;color:#fff;">Click to start camera</div>
                            <button class="inv-btn inv-btn-primary" id="invQRStartBtn">Start Scanner</button>
                        </div>
                    `;
                    const newBtn = document.getElementById('invQRStartBtn');
                    if (newBtn) {
                        newBtn.addEventListener('click', invStartQRScanner);
                    }
                }
            });
        });
    }
}, 200);


