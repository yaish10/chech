// Purchase Order page logic
// Relies on window.firebaseAuth, window.firebaseFirestore, window.onAuthStateChanged, window.firestore
// Note: All costs are stored in MVR (Maldivian Rufiyaa)

let auth, db;
let currentCompanyId = null;
let currentUserEmail = null;
let currentUserId = null;

/** @type {Array<any>} */
let allProducts = [];
/** @type {Set<string>} */
const selectedProductIds = new Set();
/** @type {{[id: string]: number}} */
const productQuantities = {};

let stockFilter = 'all'; // all | lowStock | zeroStock
let selectedCategory = 'All';
let selectedSupplier = 'All';
let searchText = '';

document.addEventListener('DOMContentLoaded', () => {
    console.log('[PO] DOMContentLoaded - Starting initialization');
    // Wait for Firebase globals to be ready
    let attempts = 0;
    const maxAttempts = 50;

    const interval = setInterval(() => {
        attempts++;
        if (window.firebaseAuth && window.firebaseFirestore && window.onAuthStateChanged && window.firestore) {
            console.log('[PO] Firebase globals ready');
            auth = window.firebaseAuth;
            db = window.firebaseFirestore;
            clearInterval(interval);
            initPurchaseOrderPage();
        } else if (attempts >= maxAttempts) {
            clearInterval(interval);
            console.error('[PO] Firebase initialization timeout');
            showToast('Failed to initialize Firebase. Please refresh.', true);
        }
    }, 100);
});

function initPurchaseOrderPage() {
    console.log('[PO] Initializing purchase order page');
    // Auth state
    window.onAuthStateChanged(auth, async (user) => {
        if (!user) {
            console.log('[PO] No user, redirecting to login');
            window.location.href = 'index.html';
            return;
        }
        console.log('[PO] User authenticated:', user.email);
        currentUserEmail = user.email || '';
        currentUserId = user.uid || '';
        await loadUserCompany(user.uid);
        setupUserInfo(user);
        setupEventListeners();
        await loadProductsForPO();
        await loadPurchaseOrderHistory();
    });
}

async function loadUserCompany(userId) {
    try {
        const { doc, getDoc } = window.firestore;
        const userDocRef = doc(db, 'users', userId);
        const snap = await getDoc(userDocRef);
        if (!snap.exists()) {
            showToast('Your user profile was not found.', true);
            return;
        }
        const data = snap.data();
        currentCompanyId = data.companyId;
        if (!currentCompanyId) {
            showToast('Your profile is missing company information.', true);
        }
    } catch (e) {
        console.error('Error loading user company', e);
        showToast('Error loading profile. Please try again.', true);
    }
}

function setupUserInfo(user) {
    const userName = document.getElementById('userName');
    const userEmail = document.getElementById('userEmail');
    const userAvatar = document.getElementById('userAvatar');
    const avatarCircle = userAvatar?.querySelector('.avatar-circle') || userAvatar?.querySelector('.dropdown-avatar');

    if (userName) {
        userName.textContent = user.displayName || (user.email ? user.email.split('@')[0] : 'User');
    }
    if (userEmail) {
        userEmail.textContent = user.email || '';
    }
    if (avatarCircle) {
        const displayName = user.displayName || (user.email ? user.email.split('@')[0] : 'U');
        avatarCircle.textContent = displayName.charAt(0).toUpperCase();
    } else if (userAvatar) {
        const displayName = user.displayName || (user.email ? user.email.split('@')[0] : 'U');
        userAvatar.textContent = displayName.charAt(0).toUpperCase();
    }
}

function setupEventListeners() {
    const logoutBtn = document.getElementById('logoutButton');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', async () => {
            try {
                await window.signOut(auth);
                window.location.href = 'index.html';
            } catch (e) {
                console.error(e);
                showToast('Error signing out.', true);
            }
        });
    }

    const searchInput = document.getElementById('poSearchInput');
    if (searchInput) {
        searchInput.addEventListener('input', () => {
            searchText = searchInput.value.toLowerCase();
            renderProductsGrid();
        });
    }

    const stockFilterEl = document.getElementById('poStockFilter');
    if (stockFilterEl) {
        stockFilterEl.addEventListener('change', () => {
            stockFilter = stockFilterEl.value;
            // When stock filter changes, prune selections that no longer match
            pruneSelections();
            renderProductsGrid();
        });
    }

    const selectAllBtn = document.getElementById('poSelectAllBtn');
    if (selectAllBtn) {
        selectAllBtn.addEventListener('click', () => {
            const filtered = getFilteredProducts();
            filtered.forEach(p => {
                selectedProductIds.add(p.id);
                if (!productQuantities[p.id]) productQuantities[p.id] = 1;
            });
            renderProductsGrid();
        });
    }

    const deselectAllBtn = document.getElementById('poDeselectAllBtn');
    if (deselectAllBtn) {
        deselectAllBtn.addEventListener('click', () => {
            selectedProductIds.clear();
            Object.keys(productQuantities).forEach(k => delete productQuantities[k]);
            renderProductsGrid();
        });
    }

    const saveBtn = document.getElementById('poSaveBtn');
    if (saveBtn) {
        saveBtn.addEventListener('click', async () => {
            await handleSavePO();
        });
    }

    const generateBtn = document.getElementById('poGenerateBtn');
    if (generateBtn) {
        generateBtn.addEventListener('click', async () => {
            await handleGeneratePDF();
        });
    }

    // User dropdown (matching dashboard)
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

    // History
    const historyBtn = document.getElementById('poHistoryButton');
    const historyPanel = document.getElementById('poHistoryPanel');
    const historyClose = document.getElementById('poHistoryClose');
    if (historyBtn && historyPanel) {
        historyBtn.addEventListener('click', () => {
            historyPanel.classList.add('active');
        });
    }
    if (historyClose && historyPanel) {
        historyClose.addEventListener('click', () => {
            historyPanel.classList.remove('active');
        });
    }
    // Close panel when clicking outside (on the panel background)
    if (historyPanel) {
        historyPanel.addEventListener('click', (e) => {
            // Only close if clicking directly on the panel (not on content)
            if (e.target === historyPanel) {
                historyPanel.classList.remove('active');
            }
        });
    }
    
    // Close panel with Escape key
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && historyPanel && historyPanel.classList.contains('active')) {
            historyPanel.classList.remove('active');
        }
    });
}

async function loadProductsForPO() {
    console.log('[PO] loadProductsForPO called, companyId:', currentCompanyId);
    if (!currentCompanyId || !window.firestore) {
        console.warn('[PO] Missing companyId or firestore, cannot load products');
        return;
    }

    showLoading(true);
    try {
        const { collection, getDocs } = window.firestore;
        const productsRef = collection(db, 'companies', currentCompanyId, 'products');
        console.log('[PO] Fetching products from Firestore...');
        const snap = await getDocs(productsRef);

        allProducts = [];
        let lowCount = 0;
        let zeroCount = 0;

        snap.forEach(docSnap => {
            const data = docSnap.data();
            const currentStock = data.currentStock || 0;
            const minStockLevel = data.minStockLevel || 0;
            const product = {
                id: docSnap.id,
                name: data.name || 'Unnamed',
                price: data.price || 0,
                category: data.category || 'Uncategorized',
                sku: data.sku || '',
                symbol: data.symbol || '📦',
                color: data.color || '#6366f1',
                isActive: data.isActive !== false,
                currentStock,
                minStockLevel,
                costPrice: data.costPrice || null,
                supplier: data.supplier || null,
                imageBase64: data.imageBase64 || null
            };
            allProducts.push(product);

            if (currentStock === 0) zeroCount++;
            if (currentStock > 0 && currentStock <= minStockLevel) lowCount++;
        });

        console.log(`[PO] Loaded ${allProducts.length} products, ${lowCount} low stock, ${zeroCount} zero stock`);
        updateSummaryCounts(lowCount, zeroCount);
        buildCategoryChips();
        buildSupplierChips();
        renderProductsGrid();
    } catch (e) {
        console.error('[PO] Error loading products for PO', e);
        showToast('Error loading products.', true);
    } finally {
        showLoading(false);
    }
}

function updateSummaryCounts(lowCount, zeroCount) {
    const lowEl = document.getElementById('poLowStockCount');
    const zeroEl = document.getElementById('poZeroStockCount');
    if (lowEl) lowEl.textContent = lowCount.toString();
    if (zeroEl) zeroEl.textContent = zeroCount.toString();
}

function buildCategoryChips() {
    const container = document.getElementById('poCategoryChips');
    if (!container) return;

    const set = new Set();
    allProducts.forEach(p => {
        // Only from reorder candidates
        if (p.currentStock <= p.minStockLevel && p.category) {
            set.add(p.category);
        }
    });

    const categories = ['All', ...Array.from(set).sort()];
    container.innerHTML = '';
    categories.forEach(cat => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'po-chip' + (cat === selectedCategory ? ' active' : '');
        btn.textContent = cat;
        btn.addEventListener('click', () => {
            selectedCategory = cat;
            Array.from(container.children).forEach(child => child.classList.remove('active'));
            btn.classList.add('active');
            renderProductsGrid();
        });
        container.appendChild(btn);
    });
}

function buildSupplierChips() {
    const container = document.getElementById('poSupplierChips');
    if (!container) return;

    // Use a Map to normalize supplier names (trim, case-insensitive) and store original
    const supplierMap = new Map();
    allProducts.forEach(p => {
        // Only from reorder candidates
        if (p.currentStock <= p.minStockLevel && p.supplier) {
            // Normalize supplier name: trim whitespace
            const normalized = p.supplier.trim();
            if (normalized) {
                // Use lowercase as key for case-insensitive comparison
                const key = normalized.toLowerCase();
                // Store the first occurrence (with original casing) as the value
                if (!supplierMap.has(key)) {
                    supplierMap.set(key, normalized);
                }
            }
        }
    });

    // Get unique suppliers, sorted alphabetically
    const uniqueSuppliers = Array.from(supplierMap.values()).sort();
    const suppliers = ['All', ...uniqueSuppliers];
    
    container.innerHTML = '';
    suppliers.forEach(supp => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'po-chip' + (supp === selectedSupplier ? ' active' : '');
        btn.textContent = supp;
        btn.addEventListener('click', () => {
            selectedSupplier = supp;
            Array.from(container.children).forEach(child => child.classList.remove('active'));
            btn.classList.add('active');
            renderProductsGrid();
        });
        container.appendChild(btn);
    });
}

function getReorderCandidates() {
    return allProducts.filter(p => p.currentStock <= p.minStockLevel);
}

function getStockFilteredProducts() {
    const base = getReorderCandidates();
    return base.filter(p => {
        if (stockFilter === 'lowStock') {
            return p.currentStock > 0 && p.currentStock <= p.minStockLevel;
        } else if (stockFilter === 'zeroStock') {
            return p.currentStock === 0;
        }
        return true; // all critical
    });
}

function getFilteredProducts() {
    let base = getStockFilteredProducts();

    if (selectedCategory !== 'All') {
        base = base.filter(p => p.category === selectedCategory);
    }

    if (selectedSupplier !== 'All') {
        base = base.filter(p => {
            if (!p.supplier) return false;
            // Normalize both for comparison (trim and case-insensitive)
            return p.supplier.trim().toLowerCase() === selectedSupplier.trim().toLowerCase();
        });
    }

    if (searchText) {
        base = base.filter(p =>
            p.name.toLowerCase().includes(searchText) ||
            (p.sku || '').toLowerCase().includes(searchText)
        );
    }

    return base;
}

function pruneSelections() {
    const stillValid = new Set(getStockFilteredProducts().map(p => p.id));
    Array.from(selectedProductIds).forEach(id => {
        if (!stillValid.has(id)) {
            selectedProductIds.delete(id);
            delete productQuantities[id];
        }
    });
}

function renderProductsGrid() {
    const grid = document.getElementById('poProductsGrid');
    if (!grid) return;

    const products = getFilteredProducts();
    if (products.length === 0) {
        grid.innerHTML = `
            <div class="po-empty">
                <div class="po-empty-icon">📦</div>
                <div class="po-empty-text">No products match the current filters.</div>
            </div>
        `;
        updateSelectionSummary();
        return;
    }

    grid.innerHTML = '';
    products.forEach(product => {
        const isSelected = selectedProductIds.has(product.id);
        const qty = productQuantities[product.id] || 1;
        const unitCost = product.costPrice || 0;
        const lineTotal = unitCost * qty;

        const card = document.createElement('div');
        card.className = 'po-product-card' + (isSelected ? ' selected' : '');

        card.innerHTML = `
            <div class="po-product-header">
                <button class="po-product-checkbox ${isSelected ? 'selected' : ''}" data-id="${product.id}" aria-label="Select product">
                    ${isSelected ? '✓' : ''}
                </button>
                <div class="po-product-image" style="background:${product.color || '#e5e7eb'}20;">
                    ${product.imageBase64
                        ? `<img src="data:image/png;base64,${product.imageBase64}" alt="${product.name}">`
                        : `<span style="font-size:22px;">${product.symbol || '📦'}</span>`
                    }
                </div>
                <div class="po-product-main">
                    <div class="po-product-name" title="${product.name}">${product.name}</div>
                    <div class="po-product-sku">${product.sku || 'No SKU'} • Stock: ${product.currentStock}</div>
                </div>
            </div>
            <div class="po-product-footer">
                <div class="po-qty-control" data-id="${product.id}">
                    <button class="po-qty-btn po-qty-minus" type="button">-</button>
                    <input type="number" class="po-qty-input" value="${qty}" min="1" data-id="${product.id}" />
                    <button class="po-qty-btn po-qty-plus" type="button">+</button>
                </div>
                <div class="po-price-line">
                    Unit: <span>${formatMVR(unitCost)}</span> • Line: <span>${formatMVR(lineTotal)}</span>
                </div>
            </div>
        `;

        // Checkbox
        const checkbox = card.querySelector('.po-product-checkbox');
        if (checkbox) {
            checkbox.addEventListener('click', () => {
                toggleProductSelection(product.id);
            });
        }

        // Quantity controls
        const qtyControl = card.querySelector('.po-qty-control');
        if (qtyControl) {
            const minusBtn = qtyControl.querySelector('.po-qty-minus');
            const plusBtn = qtyControl.querySelector('.po-qty-plus');
            const qtyInput = qtyControl.querySelector('.po-qty-input');
            
            // Minus button
            if (minusBtn) {
                minusBtn.addEventListener('click', () => {
                    const current = productQuantities[product.id] || 1;
                    const next = Math.max(1, current - 1);
                    productQuantities[product.id] = next;
                    if (!selectedProductIds.has(product.id)) {
                        selectedProductIds.add(product.id);
                    }
                    renderProductsGrid();
                });
            }
            
            // Plus button
            if (plusBtn) {
                plusBtn.addEventListener('click', () => {
                    const current = productQuantities[product.id] || 1;
                    const next = current + 1;
                    productQuantities[product.id] = next;
                    if (!selectedProductIds.has(product.id)) {
                        selectedProductIds.add(product.id);
                    }
                    renderProductsGrid();
                });
            }
            
            // Manual input
            if (qtyInput) {
                qtyInput.addEventListener('change', (e) => {
                    let value = parseInt(e.target.value, 10);
                    if (isNaN(value) || value < 1) {
                        value = 1;
                    }
                    productQuantities[product.id] = value;
                    if (!selectedProductIds.has(product.id)) {
                        selectedProductIds.add(product.id);
                    }
                    renderProductsGrid();
                });
                
                qtyInput.addEventListener('blur', (e) => {
                    let value = parseInt(e.target.value, 10);
                    if (isNaN(value) || value < 1) {
                        value = 1;
                        e.target.value = value;
                    }
                    productQuantities[product.id] = value;
                    renderProductsGrid();
                });
                
                // Allow Enter key to update
                qtyInput.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') {
                        e.target.blur();
                    }
                });
            }
        }

        grid.appendChild(card);
    });

    updateSelectionSummary();
}

function toggleProductSelection(productId) {
    if (selectedProductIds.has(productId)) {
        selectedProductIds.delete(productId);
        delete productQuantities[productId];
    } else {
        selectedProductIds.add(productId);
        if (!productQuantities[productId]) {
            productQuantities[productId] = 1;
        }
    }
    renderProductsGrid();
}

function getSelectedProducts() {
    // Get ALL selected products from allProducts, not just filtered ones
    // This ensures we save all selected products even if filters change
    const set = new Set(selectedProductIds);
    const selected = allProducts.filter(p => set.has(p.id));
    
    // Verify we found all selected products
    const missingIds = Array.from(selectedProductIds).filter(id => !selected.find(p => p.id === id));
    if (missingIds.length > 0) {
        console.warn('[PO] WARNING: Some selected product IDs were not found in allProducts:', missingIds);
    }
    
    console.log('[PO] getSelectedProducts:', {
        selectedProductIdsCount: selectedProductIds.size,
        foundProductsCount: selected.length,
        missingIds: missingIds.length > 0 ? missingIds : 'none'
    });
    
    return selected;
}

function computeTotalCostMVR() {
    let total = 0;
    selectedProductIds.forEach(id => {
        const product = allProducts.find(p => p.id === id);
        if (!product) return;
        const qty = productQuantities[id] || 1;
        const cost = product.costPrice || 0; // Already in MVR
        total += cost * qty;
    });
    return total;
}

function updateSelectionSummary() {
    const selected = selectedProductIds.size;
    const selectedEl = document.getElementById('poSelectedCount');
    if (selectedEl) selectedEl.textContent = selected.toString();

    const totalCostMVR = computeTotalCostMVR();
    const totalEl = document.getElementById('poTotalCost');
    if (totalEl) {
        totalEl.textContent = `Rf ${totalCostMVR.toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        })}`;
    }

    const saveBtn = document.getElementById('poSaveBtn');
    const generateBtn = document.getElementById('poGenerateBtn');
    const isDisabled = selected === 0 || !currentCompanyId;
    
    if (saveBtn) {
        saveBtn.disabled = isDisabled;
    }
    if (generateBtn) {
        generateBtn.disabled = isDisabled;
    }
}

function formatMVR(amount) {
    return `Rf ${(amount || 0).toFixed(2)}`;
}

function showToast(message, isError = false) {
    const el = document.getElementById('poToast');
    if (!el) return;
    el.textContent = message;
    el.classList.toggle('error', !!isError);
    el.classList.add('show');
    setTimeout(() => {
        el.classList.remove('show');
    }, 3000);
}

function showLoading(show) {
    // Loading overlay removed - no longer blocking user interaction
    // const overlay = document.getElementById('poLoadingOverlay');
    // if (!overlay) return;
    // overlay.classList.toggle('active', !!show);
}

// Store the last saved PO number for PDF generation
let lastSavedPONumber = null;
let lastSavedPOData = null;

async function handleSavePO() {
    if (selectedProductIds.size === 0) {
        showToast('Please select at least one product.', true);
        return;
    }
    if (!currentCompanyId) {
        showToast('Company is not set. Please reload the page.', true);
        return;
    }

    showLoading(true);
    try {
        // Verify selection state before saving
        console.log('[PO] Pre-save state:', {
            selectedProductIdsSize: selectedProductIds.size,
            selectedProductIds: Array.from(selectedProductIds),
            productQuantitiesKeys: Object.keys(productQuantities).length,
            allProductsCount: allProducts.length
        });
        
        // Get ALL selected products from allProducts (not filtered)
        const selected = getSelectedProducts();
        console.log('[PO] Saving PO with products:', selected.length, selected.map(p => p.name));
        
        if (selected.length === 0) {
            showToast('No products found. Please refresh and try again.', true);
            showLoading(false);
            return;
        }

        // Verify we're saving the expected number of products
        if (selected.length !== selectedProductIds.size) {
            console.error('[PO] MISMATCH: selected.length =', selected.length, 'but selectedProductIds.size =', selectedProductIds.size);
            showToast(`Warning: Expected ${selectedProductIds.size} products but found ${selected.length}. Some products may be missing.`, true);
        }

        const companyName = await fetchCompanyName(currentCompanyId);
        const poNumber = `PO-${Date.now()}`;
        const quantitiesCopy = {};
        selected.forEach(p => {
            quantitiesCopy[p.id] = productQuantities[p.id] || 1;
        });

        // Verify all selected products have quantities
        const missingQty = selected.filter(p => !quantitiesCopy[p.id]);
        if (missingQty.length > 0) {
            console.warn('[PO] Some products missing quantities, setting to 1:', missingQty.map(p => p.name));
            missingQty.forEach(p => {
                quantitiesCopy[p.id] = 1;
            });
        }

        console.log('[PO] Quantities:', quantitiesCopy);
        console.log('[PO] Products to save:', selected.map(p => ({ id: p.id, name: p.name, qty: quantitiesCopy[p.id] })));
        console.log('[PO] Total products to save:', selected.length);

        // Save to Firestore
        // Ensure createdBy is never empty (required by Firestore rules)
        const createdBy = currentUserEmail || currentUserId || 'system';
        const orderId = await savePurchaseOrder(
            currentCompanyId,
            poNumber,
            companyName,
            selected,
            quantitiesCopy,
            createdBy
        );
        
        console.log('[PO] PO saved with ID:', orderId);

        // Store for PDF generation
        lastSavedPONumber = poNumber;
        lastSavedPOData = {
            products: selected,
            quantities: quantitiesCopy,
            companyName,
            companyId: currentCompanyId,
            poNumber
        };

        showToast('Purchase order saved successfully!');
        await loadPurchaseOrderHistory();
    } catch (e) {
        console.error('Error saving PO', e);
        showToast('Error saving purchase order.', true);
    } finally {
        showLoading(false);
    }
}

async function handleGeneratePDF() {
    const selected = getSelectedProducts();
    if (selected.length === 0) {
        showToast('Please select at least one product.', true);
        return;
    }
    if (!currentCompanyId) {
        showToast('Company is not set. Please reload the page.', true);
        return;
    }

    showLoading(true);
    try {
        const companyName = await fetchCompanyName(currentCompanyId);
        const poNumber = lastSavedPONumber || `PO-${Date.now()}`;
        const quantitiesCopy = {};
        selected.forEach(p => {
            quantitiesCopy[p.id] = productQuantities[p.id] || 1;
        });

        // Use last saved data if available, otherwise use current selection
        const pdfData = lastSavedPOData || {
            products: selected,
            quantities: quantitiesCopy,
            companyName,
            companyId: currentCompanyId,
            poNumber
        };

        // Generate PDF
        const blob = generatePurchaseOrderPDF(pdfData);

        // Download PDF with better error handling
        try {
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `${poNumber}.pdf`;
            link.style.display = 'none';
            document.body.appendChild(link);
            
            // Use setTimeout to ensure the link is ready
            setTimeout(() => {
                try {
                    link.click();
                    // Clean up after a delay
                    setTimeout(() => {
                        document.body.removeChild(link);
                        URL.revokeObjectURL(url);
                    }, 100);
                } catch (downloadError) {
                    console.warn('Download click failed, trying alternative method:', downloadError);
                    document.body.removeChild(link);
                    URL.revokeObjectURL(url);
                    // Fallback: open in new tab
                    window.open(url, '_blank');
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                }
            }, 10);
        } catch (downloadErr) {
            console.error('Error triggering download:', downloadErr);
            showToast('PDF generated but download failed. Check your browser settings.', true);
        }

        showToast('PDF generated and downloaded.');
    } catch (e) {
        console.error('Error generating PDF', e);
        showToast('Error generating PDF.', true);
    } finally {
        showLoading(false);
    }
}

async function fetchCompanyName(companyId) {
    try {
        const { doc, getDoc } = window.firestore;
        const companyRef = doc(db, 'companies', companyId);
        const snap = await getDoc(companyRef);
        if (snap.exists()) {
            const data = snap.data();
            return data.name || 'Company';
        }
    } catch (e) {
        console.error('Error fetching company name', e);
    }
    return 'Company';
}

async function savePurchaseOrder(companyId, poNumber, companyName, products, quantities, createdBy) {
    console.log('[PO] savePurchaseOrder called with:', {
        companyId,
        poNumber,
        productsCount: products.length,
        quantitiesCount: Object.keys(quantities).length,
        productIds: products.map(p => p.id),
        quantityKeys: Object.keys(quantities)
    });

    // Validate that all products have corresponding quantities
    const missingQuantities = products.filter(p => !quantities[p.id]);
    if (missingQuantities.length > 0) {
        console.warn('[PO] Some products missing quantities, setting to 1:', missingQuantities.map(p => p.id));
        missingQuantities.forEach(p => {
            quantities[p.id] = 1;
        });
    }

    // Validate that all quantity keys have corresponding products
    const orphanQuantities = Object.keys(quantities).filter(id => !products.find(p => p.id === id));
    if (orphanQuantities.length > 0) {
        console.warn('[PO] Removing orphan quantities:', orphanQuantities);
        orphanQuantities.forEach(id => delete quantities[id]);
    }

    // Ensure products and quantities arrays match exactly
    const validProductIds = new Set(products.map(p => p.id));
    const validQuantities = {};
    products.forEach(p => {
        validQuantities[p.id] = quantities[p.id] || 1;
    });

    // Calculate total cost in MVR (costPrice is already in MVR)
    const totalCost = products.reduce((total, product) => {
        const qty = validQuantities[product.id] || 1;
        const costPrice = product.costPrice || 0; // Already in MVR
        return total + costPrice * qty;
    }, 0);

    // Don't store imageBase64 in Firestore - it makes documents too large (>1MB limit)
    // We'll fetch images from products collection when regenerating PDFs
    const items = products.map(p => ({
        productId: p.id,
        name: p.name || 'Unnamed Product',
        sku: p.sku || '',
        costPrice: p.costPrice != null ? p.costPrice : null,
        supplier: p.supplier || null
        // imageBase64 removed to keep document size under 1MB limit
    }));

    console.log('[PO] Items array length:', items.length);
    console.log('[PO] Valid quantities object keys:', Object.keys(validQuantities).length);
    console.log('[PO] All items:', items.map(i => ({ productId: i.productId, name: i.name })));
    console.log('[PO] All quantities:', validQuantities);

    // Verify data integrity before saving
    if (items.length !== Object.keys(validQuantities).length) {
        console.error('[PO] MISMATCH: items.length =', items.length, 'but quantities.length =', Object.keys(validQuantities).length);
        throw new Error(`Data integrity error: ${items.length} products but ${Object.keys(validQuantities).length} quantities`);
    }

    const { collection, addDoc, Timestamp, doc, getDoc } = window.firestore;
    const poRef = collection(db, 'companies', companyId, 'purchaseOrders');
    
    const poData = {
        poNumber,
        companyName,
        companyId,
        products: items,
        quantities: validQuantities,
        totalCost,
        createdAt: Timestamp.now(),
        createdBy: createdBy || ''
    };
    
    // Estimate document size (rough calculation)
    const estimatedSize = JSON.stringify(poData).length;
    console.log('[PO] Estimated document size:', estimatedSize, 'bytes');
    if (estimatedSize > 900000) { // Warn if approaching 1MB limit
        console.warn('[PO] WARNING: Document size is approaching Firestore 1MB limit!');
    }
    
    console.log('[PO] Saving PO data:', {
        poNumber,
        productsCount: poData.products.length,
        quantitiesKeys: Object.keys(poData.quantities).length,
        estimatedSize: estimatedSize + ' bytes'
    });
    
    const docRef = await addDoc(poRef, poData);
    console.log('[PO] PO saved successfully with ID:', docRef.id);
    
    // Verify the saved data by reading it back
    try {
        const savedDoc = await getDoc(doc(db, 'companies', companyId, 'purchaseOrders', docRef.id));
        if (savedDoc.exists()) {
            const savedData = savedDoc.data();
            const savedProductsCount = (savedData.products || []).length;
            const savedQuantitiesCount = Object.keys(savedData.quantities || {}).length;
            console.log('[PO] Verification - Saved document has:', {
                productsCount: savedProductsCount,
                quantitiesCount: savedQuantitiesCount
            });
            
            if (savedProductsCount !== items.length) {
                console.error('[PO] ERROR: Saved products count mismatch! Expected:', items.length, 'Got:', savedProductsCount);
                throw new Error(`Only ${savedProductsCount} products were saved instead of ${items.length}. This may be due to Firestore document size limits or security rules.`);
            }
            
            if (savedQuantitiesCount !== Object.keys(validQuantities).length) {
                console.error('[PO] ERROR: Saved quantities count mismatch! Expected:', Object.keys(validQuantities).length, 'Got:', savedQuantitiesCount);
            }
        }
    } catch (verifyError) {
        console.error('[PO] Error verifying saved document:', verifyError);
        // Don't throw - the document was saved, just verification failed
    }
    
    return docRef.id;
}

async function loadPurchaseOrderHistory() {
    if (!currentCompanyId || !window.firestore) return;
    const listEl = document.getElementById('poHistoryList');
    if (!listEl) return;

    listEl.innerHTML = '<div style="padding:8px 4px;font-size:13px;color:var(--text-secondary);">Loading...</div>';

    try {
        const orders = await fetchPurchaseOrders(currentCompanyId, 30);
        if (!orders.length) {
            listEl.innerHTML = '<div style="padding:16px 4px;font-size:13px;color:var(--text-secondary);">No purchase orders yet.</div>';
            return;
        }

        listEl.innerHTML = '';
        orders.forEach(order => {
            const card = document.createElement('div');
            card.className = 'po-history-card';

            const dateStr = order.createdAt.toLocaleString();
            const itemCount = order.products.length;

            card.innerHTML = `
                <div class="po-history-title">${order.poNumber}</div>
                <div class="po-history-meta">
                    <div class="po-history-meta-row">
                        <span>📅 ${dateStr}</span>
                        <span class="po-history-cost">${formatMVR(order.totalCost)}</span>
                    </div>
                    <div class="po-history-meta-row">
                        <span>📦 ${itemCount} ${itemCount === 1 ? 'item' : 'items'}</span>
                        ${order.createdBy ? `<span>👤 ${order.createdBy}</span>` : ''}
                    </div>
                </div>
                <div class="po-history-actions">
                    <button class="po-btn po-btn-outline" data-action="pdf" style="padding: 8px 16px; border-radius: 8px; font-size: 13px; font-weight: 600;">
                        📄 Generate PDF
                    </button>
                    <button class="po-btn po-btn-outline" data-action="delete" style="padding: 8px 16px; border-radius: 8px; font-size: 13px; font-weight: 600; color: #dc2626; border-color: #dc2626;">
                        🗑️ Delete
                    </button>
                </div>
            `;

            const pdfBtn = card.querySelector('[data-action="pdf"]');
            const deleteBtn = card.querySelector('[data-action="delete"]');

            if (pdfBtn) {
                pdfBtn.addEventListener('click', async () => {
                    await regeneratePdfFromOrder(order);
                });
            }
            if (deleteBtn) {
                deleteBtn.addEventListener('click', async () => {
                    const confirmed = window.confirm('Delete this purchase order?');
                    if (!confirmed) return;
                    await deletePurchaseOrder(currentCompanyId, order.id);
                    await loadPurchaseOrderHistory();
                });
            }

            listEl.appendChild(card);
        });
    } catch (e) {
        console.error('Error loading PO history', e);
        listEl.innerHTML = '<div style="padding:16px 4px;font-size:13px;color:var(--text-secondary);">Failed to load history.</div>';
    }
}

async function fetchPurchaseOrders(companyId, limitCount) {
    const { collection, query, orderBy, limit, getDocs } = window.firestore;
    const poRef = collection(db, 'companies', companyId, 'purchaseOrders');
    const q = query(poRef, orderBy('createdAt', 'desc'), limit(limitCount || 100));
    const snap = await getDocs(q);
    return snap.docs.map(docSnap => {
        const data = docSnap.data();
        return {
            id: docSnap.id,
            poNumber: data.poNumber,
            companyName: data.companyName,
            companyId: data.companyId,
            products: (data.products || []).map(item => ({
                productId: item.productId,
                name: item.name,
                sku: item.sku,
                costPrice: item.costPrice || 0,
                supplier: item.supplier || null,
                imageBase64: null // Images not stored in PO documents to keep size under 1MB
            })),
            quantities: data.quantities || {},
            totalCost: data.totalCost || 0,
            createdAt: data.createdAt && data.createdAt.toDate ? data.createdAt.toDate() : new Date(),
            createdBy: data.createdBy || ''
        };
    });
}

async function deletePurchaseOrder(companyId, orderId) {
    const { doc, deleteDoc } = window.firestore;
    await deleteDoc(doc(db, 'companies', companyId, 'purchaseOrders', orderId));
    showToast('Purchase order deleted.');
}

async function regeneratePdfFromOrder(order) {
    showLoading(true);
    try {
        // Fetch product images from products collection to avoid storing them in PO documents
        const productsWithImages = await Promise.all(
            order.products.map(async (item) => {
                let imageBase64 = null;
                try {
                    const { doc, getDoc } = window.firestore;
                    const productRef = doc(db, 'companies', order.companyId, 'products', item.productId);
                    const productSnap = await getDoc(productRef);
                    if (productSnap.exists()) {
                        const productData = productSnap.data();
                        imageBase64 = productData.imageBase64 || null;
                    }
                } catch (e) {
                    console.warn('Could not fetch product image:', e);
                }
                return {
                    id: item.productId,
                    name: item.name,
                    sku: item.sku,
                    costPrice: item.costPrice || 0,
                    supplier: item.supplier || null,
                    imageBase64: imageBase64,
                    currentStock: 0,
                    minStockLevel: 0,
                    price: 0,
                    category: '',
                    symbol: '📦',
                    color: '#6366f1',
                    isActive: true
                };
            })
        );
        
        const quantities = order.quantities || {};
        const blob = generatePurchaseOrderPDF({
            products: productsWithImages,
            quantities,
            companyName: order.companyName,
            companyId: order.companyId,
            poNumber: order.poNumber
        });
        
        // Download PDF with better error handling
        try {
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `${order.poNumber}.pdf`;
            link.style.display = 'none';
            document.body.appendChild(link);
            
            // Use setTimeout to ensure the link is ready
            setTimeout(() => {
                try {
                    link.click();
                    // Clean up after a delay
                    setTimeout(() => {
                        document.body.removeChild(link);
                        URL.revokeObjectURL(url);
                    }, 100);
                } catch (downloadError) {
                    console.warn('Download click failed, trying alternative method:', downloadError);
                    document.body.removeChild(link);
                    URL.revokeObjectURL(url);
                    // Fallback: open in new tab
                    window.open(url, '_blank');
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                }
            }, 10);
        } catch (downloadErr) {
            console.error('Error triggering download:', downloadErr);
            showToast('PDF generated but download failed. Check your browser settings.', true);
        }
        
        showToast('PDF generated from history.');
    } catch (e) {
        console.error('Error regenerating PDF', e);
        showToast('Failed to generate PDF.', true);
    } finally {
        showLoading(false);
    }
}

// PDF generation using jsPDF
function generatePurchaseOrderPDF(params) {
    const { jsPDF } = window.jspdf || {};
    if (!jsPDF) {
        throw new Error('jsPDF not loaded');
    }

    const { products, quantities, companyName, poNumber } = params;

    const doc = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
    });

    const pageWidth = 210;
    const pageHeight = 297;
    const margin = 10;
    let y = 20;

    y = drawTopHeader(doc, y, pageWidth, companyName, poNumber);
    y += 5;
    // Extract supplier name from products (use first supplier if all products have same supplier)
    const suppliers = new Set(products.map(p => p.supplier).filter(s => s));
    const supplierName = suppliers.size === 1 ? Array.from(suppliers)[0] : null;
    
    y = drawVendorAndShipTo(doc, y, pageWidth, companyName, supplierName);
    y += 5;
    y = drawLogisticsSection(doc, y, pageWidth);
    y += 5;
    y = drawTableHeader(doc, y, pageWidth, margin);
    y += 2;

    let itemNumber = 1;
    const minRowHeight = 10;
    const spacing = 1;

    products.forEach((product, idx) => {
        const quantity = quantities[product.id] || 1;
        const isLast = idx === products.length - 1;
        // Estimate space needed (will be adjusted by actual row height)
        const estimatedSpace = isLast ? 60 : minRowHeight + spacing;

        if (y + estimatedSpace > pageHeight - 20) {
            doc.addPage();
            y = 20;
            y = drawTableHeader(doc, y, pageWidth, margin);
            y += 2;
        }

        const rowStartY = y;
        y = drawProductRow(doc, product, quantity, itemNumber, y, pageWidth, margin);
        const actualRowHeight = y - rowStartY;
        itemNumber++;
        y += spacing;
    });

    if (y + 50 > pageHeight - 20) {
        doc.addPage();
        y = pageHeight - 50;
    }
    drawBottomSections(doc, y, pageWidth, margin, products, quantities);

    return doc.output('blob');
}

function drawTopHeader(doc, y, pageWidth, companyName, poNumberOverride) {
    const margin = 10;
    const logoSize = 25;
    const leftX = margin;
    const logoX = leftX;
    const textStartX = leftX + logoSize + 5;
    const rightX = pageWidth - margin;

    // Try to load and add logo (using relative path for web compatibility)
    try {
        // Try to get logo as data URL if available in the page
        const logoElement = document.querySelector('img[src*="logo"]') || 
                           document.querySelector('img[src="logo.png"]');
        
        if (logoElement && logoElement.complete && logoElement.naturalHeight !== 0) {
            // Logo is already loaded in the page
            try {
                doc.addImage(logoElement.src, 'PNG', logoX, y, logoSize, logoSize);
            } catch (e) {
                console.warn('Could not add logo from page element:', e);
            }
        } else {
            // Try to load logo directly
            const logoImg = new Image();
            logoImg.crossOrigin = 'anonymous';
            logoImg.src = 'logo.png';
            // If image is already cached/loaded, add it immediately
            if (logoImg.complete && logoImg.naturalHeight !== 0) {
                try {
                    doc.addImage(logoImg.src, 'PNG', logoX, y, logoSize, logoSize);
                } catch (e) {
                    console.warn('Could not add cached logo:', e);
                }
            }
            // Note: If logo isn't cached, it won't be available in this sync function
            // The logo will be missing but the PDF will still generate
        }
    } catch (e) {
        console.warn('Could not load logo:', e);
    }

    // Company name - "BODUMAGU" style (large, bold, uppercase)
    doc.setFontSize(18);
    doc.setTextColor(0, 0, 0);
    doc.setFont(undefined, 'bold');
    const companyDisplayName = companyName.toUpperCase();
    doc.text(companyDisplayName, textStartX, y + 4);

    // Contact details below company name
    doc.setFontSize(9);
    doc.setFont(undefined, 'normal');
    doc.setTextColor(0, 0, 0);
    let currentY = y + 8;
    
    // Location/Name line
    doc.text('K. THULUSDHOO', textStartX, currentY);
    currentY += 4;
    
    // Phone
    doc.text('Phone: +960 926 7563', textStartX, currentY);
    currentY += 4;
    
    // Email
    doc.text('Email: trinketsisle@icloud.com', textStartX, currentY);

    // Right side - "PURCHASE ORDER" title (very large, bold, black)
    doc.setFontSize(32);
    doc.setTextColor(0, 0, 0);
    doc.setFont(undefined, 'bold');
    doc.text('PURCHASE ORDER', rightX, y, { align: 'right' });

    const now = new Date();
    const dateStr = now.toLocaleDateString('en-US', { 
        year: 'numeric', 
        month: 'long', 
        day: 'numeric' 
    });
    const poNumber = poNumberOverride || `PO-${Date.now()}`;

    // Date and PO Number below the title
    const infoY = y + 14;
    
    // Date
    doc.setFontSize(9);
    doc.setTextColor(0, 0, 0);
    doc.setFont(undefined, 'normal');
    doc.text('Date:', rightX - 2, infoY, { align: 'right' });
    doc.setFont(undefined, 'bold');
    doc.text(dateStr, rightX - 2, infoY + 1, { align: 'right' });

    // PO Number (in blue)
    doc.setFontSize(9);
    doc.setFont(undefined, 'normal');
    doc.text('PO Number:', rightX - 2, infoY + 6, { align: 'right' });
    doc.setFontSize(9);
    doc.setTextColor(0, 76, 153);
    doc.setFont(undefined, 'bold');
    doc.text(poNumber, rightX - 2, infoY + 7, { align: 'right' });

    // Divider line (thin gray)
    doc.setDrawColor(200, 200, 200);
    doc.setLineWidth(0.3);
    doc.line(margin, y + 28, pageWidth - margin, y + 28);

    return y + 32;
}

function drawVendorAndShipTo(doc, y, pageWidth, companyName, supplierName = null) {
    const margin = 10;
    const colWidth = (pageWidth - margin * 2) / 2 - 2;

    // Enhanced headers with rounded corners
    doc.setFillColor(0, 76, 153);
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(10);
    doc.setFont(undefined, 'bold');

    // Vendor header
    doc.roundedRect(margin, y, colWidth, 8, 1, 1, 'F');
    doc.text('VENDOR', margin + 3, y + 5);

    // Ship To header
    const rightX = margin + colWidth + 4;
    doc.roundedRect(rightX, y, colWidth, 8, 1, 1, 'F');
    doc.text('SHIP TO', rightX + 3, y + 5);

    doc.setFontSize(9);
    doc.setTextColor(0, 0, 0);
    doc.setFont(undefined, 'normal');

    const textY = y + 13;
    // Show supplier name if available, otherwise show company name
    const vendorName = supplierName || companyName;
    doc.setFontSize(10);
    doc.setFont(undefined, 'bold');
    doc.setTextColor(0, 76, 153);
    doc.text(vendorName, margin + 3, textY);
    
    doc.setFontSize(8);
    doc.setFont(undefined, 'normal');
    doc.setTextColor(60, 60, 60);
    doc.text('[Vendor Address Line 1]', margin + 3, textY + 5);
    doc.text('[Vendor Address Line 2]', margin + 3, textY + 9);
    doc.text('Phone: [Phone Number]', margin + 3, textY + 13);
    doc.text('Email: [Email Address]', margin + 3, textY + 17);
    
    if (supplierName) {
        doc.setFontSize(7);
        doc.setTextColor(100, 100, 100);
        doc.setFont(undefined, 'italic');
        doc.text(`Supplier: ${supplierName}`, margin + 3, textY + 21);
    }

    doc.setFontSize(10);
    doc.setFont(undefined, 'bold');
    doc.setTextColor(0, 76, 153);
    doc.text(companyName, rightX + 3, textY);
    
    doc.setFontSize(8);
    doc.setFont(undefined, 'normal');
    doc.setTextColor(60, 60, 60);
    doc.text('[Ship To Address Line 1]', rightX + 3, textY + 5);
    doc.text('[Ship To Address Line 2]', rightX + 3, textY + 9);
    doc.text('Phone: [Phone Number]', rightX + 3, textY + 13);
    doc.text('Email: [Email Address]', rightX + 3, textY + 17);

    return y + (supplierName ? 32 : 28);
}

function drawLogisticsSection(doc, y, pageWidth) {
    const margin = 10;
    const colWidth = (pageWidth - margin * 2) / 4;
    const labels = ['REQUISITIONER', 'SHIP VIA', 'F.O.B.', 'SHIPPING TERMS'];

    doc.setFontSize(8);
    doc.setTextColor(0, 0, 0);
    doc.setFont(undefined, 'bold');

    labels.forEach((label, i) => {
        const x = margin + i * colWidth;
        doc.text(label, x + 2, y);
        // Enhanced input boxes with rounded corners
        doc.setDrawColor(200, 200, 200);
        doc.setLineWidth(0.3);
        doc.roundedRect(x, y + 1.5, colWidth - 2, 7, 1, 1);
    });

    return y + 12;
}

function drawTableHeader(doc, y, pageWidth, margin) {
    const itemNumWidth = 18;
    const descWidth = 85;
    const qtyWidth = 18;
    const unitPriceWidth = 28;
    const totalWidth = pageWidth - margin * 2 - itemNumWidth - descWidth - qtyWidth - unitPriceWidth;

    // Enhanced header with rounded corners
    doc.setFillColor(0, 76, 153);
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(9);
    doc.setFont(undefined, 'bold');

    doc.roundedRect(margin, y, pageWidth - margin * 2, 8, 1, 1, 'F');

    let x = margin + 3;
    doc.text('ITEM #', x, y + 5);
    x += itemNumWidth;
    doc.text('DESCRIPTION', x, y + 5);
    x += descWidth;
    doc.text('QTY', x + qtyWidth / 2, y + 5, { align: 'center' });
    x += qtyWidth;
    doc.text('UNIT PRICE', x + unitPriceWidth / 2, y + 5, { align: 'center' });
    x += unitPriceWidth;
    doc.text('TOTAL', x + totalWidth / 2, y + 5, { align: 'center' });

    return y + 10;
}

function drawProductRow(doc, product, quantity, itemNumber, y, pageWidth, margin) {
    const itemNumWidth = 18;
    const descWidth = 85;
    const qtyWidth = 18;
    const unitPriceWidth = 28;
    const totalWidth = pageWidth - margin * 2 - itemNumWidth - descWidth - qtyWidth - unitPriceWidth;
    
    const imageSize = 12;
    const imagePadding = 2;
    const lineHeight = 4;
    const minRowHeight = 10;
    const startY = y;
    let currentY = y + 4;

    let x = margin + 3;

    // Item number
    doc.setFontSize(9);
    doc.setTextColor(0, 0, 0);
    doc.setFont(undefined, 'normal');
    doc.text(String(itemNumber), x, currentY);
    x += itemNumWidth;

    // Product image
    const imageX = x;
    const imageY = y + 1;
    if (product.imageBase64) {
        try {
            doc.addImage(
                product.imageBase64,
                'PNG',
                imageX,
                imageY,
                imageSize,
                imageSize
            );
        } catch (e) {
            // ignore image errors
        }
    }

    // Product name and SKU with text wrapping
    const textX = x + (product.imageBase64 ? imageSize + imagePadding : 0);
    const textWidth = descWidth - (product.imageBase64 ? imageSize + imagePadding : 0) - 4;
    
    // Product name with wrapping
    const productName = product.name || 'Product';
    doc.setFontSize(9);
    doc.setFont(undefined, 'bold');
    doc.setTextColor(0, 0, 0);
    
    // Split text to fit within available width
    const nameLines = doc.splitTextToSize(productName, textWidth);
    nameLines.forEach((line, idx) => {
        doc.text(line, textX, currentY);
        if (idx < nameLines.length - 1) {
            currentY += lineHeight;
        }
    });
    
    // SKU on next line
    if (product.sku) {
        currentY += lineHeight;
        doc.setFontSize(7);
        doc.setFont(undefined, 'normal');
        doc.setTextColor(100, 100, 100);
        doc.text(`SKU: ${product.sku}`, textX, currentY);
    }
    
    // Calculate actual row height based on content
    const contentHeight = Math.max(currentY - startY + 4, minRowHeight);
    const rowHeight = Math.max(contentHeight, imageSize + 2);
    
    // Center vertically for quantity, price, and total
    const centerY = startY + rowHeight / 2;
    
    x += descWidth;

    // Quantity
    doc.setFontSize(9);
    doc.setFont(undefined, 'normal');
    doc.setTextColor(0, 0, 0);
    doc.text(String(quantity), x + qtyWidth / 2, centerY, { align: 'center' });
    x += qtyWidth;

    // Unit price
    const unitPrice = product.costPrice || 0; // Already in MVR
    doc.text(`Rf ${unitPrice.toFixed(2)}`, x + unitPriceWidth / 2, centerY, { align: 'center' });
    x += unitPriceWidth;

    // Line total
    const lineTotal = unitPrice * quantity; // Already in MVR
    doc.setFont(undefined, 'bold');
    doc.text(`Rf ${lineTotal.toFixed(2)}`, x + totalWidth / 2, centerY, { align: 'center' });

    // Row border with subtle styling
    doc.setDrawColor(220, 220, 220);
    doc.setLineWidth(0.2);
    doc.rect(margin, startY, pageWidth - margin * 2, rowHeight);

    return startY + rowHeight;
}

function drawBottomSections(doc, y, pageWidth, margin, products, quantities) {
    const commentsWidth = 95;
    const summaryWidth = 65;

    // Calculate total in MVR (costPrice is already in MVR)
    const totalMVR = products.reduce((sum, product) => {
        const qty = quantities[product.id] || 1;
        const cost = product.costPrice || 0; // Already in MVR
        return sum + cost * qty;
    }, 0);

    // Comments section with enhanced styling
    doc.setFillColor(245, 245, 245);
    doc.roundedRect(margin, y, commentsWidth, 12, 1, 1, 'F');
    doc.setFontSize(9);
    doc.setFont(undefined, 'bold');
    doc.setTextColor(0, 0, 0);
    doc.text('Comments or Special Instructions', margin + 3, y + 5);

    doc.setFontSize(8);
    doc.setFont(undefined, 'normal');
    doc.setTextColor(100, 100, 100);
    doc.text('Thank you for your business.', margin + 3, y + 9);

    // Summary section with enhanced styling
    const summaryX = pageWidth - margin - summaryWidth;
    doc.setFillColor(0, 76, 153);
    doc.roundedRect(summaryX, y, summaryWidth, 14, 1, 1, 'F');
    
    doc.setFontSize(9);
    doc.setFont(undefined, 'bold');
    doc.setTextColor(255, 255, 255);
    doc.text('SUBTOTAL:', summaryX + 3, y + 5);
    doc.text(`Rf ${totalMVR.toFixed(2)}`, summaryX + summaryWidth - 3, y + 5, { align: 'right' });
    
    // Divider line
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(0.3);
    doc.line(summaryX + 2, y + 7, summaryX + summaryWidth - 2, y + 7);
    
    // Total
    doc.setFontSize(11);
    doc.text('TOTAL:', summaryX + 3, y + 11);
    doc.text(`Rf ${totalMVR.toFixed(2)}`, summaryX + summaryWidth - 3, y + 11, { align: 'right' });
}


