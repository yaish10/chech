// Global variables
let currentUser = null;
let currentCompanyId = null;
let currentCurrency = 'MVR';
const USD_TO_MVR = 16.0;
let db = null;

// Product and sales data
let allProducts = [];
let allSales = [];
let topProducts = [];
let categories = new Set();

// DOM elements
const productsGrid = document.getElementById('productsGrid');
const categoryFilter = document.getElementById('categoryFilter');
const sortBy = document.getElementById('sortBy');
const currencySelect = document.getElementById('currencySelect');
const refreshButton = document.getElementById('refreshButton');
const totalProductsCount = document.getElementById('totalProductsCount');
const showingCount = document.getElementById('showingCount');
const loadingState = document.getElementById('loadingState');
const userAvatar = document.getElementById('userAvatar');
const userDropdown = document.getElementById('userDropdown');
const userName = document.getElementById('userName');
const userEmail = document.getElementById('userEmail');
const logoutButton = document.getElementById('logoutButton');

// Initialize page
document.addEventListener('DOMContentLoaded', async () => {
    try {
        await setupAuth();
        await loadData();
        setupEventListeners();
        displayProducts();
    } catch (error) {
        console.error('Error initializing page:', error);
        showError('Failed to initialize page. Please refresh.');
    }
});

// Setup authentication
async function setupAuth() {
    return new Promise((resolve, reject) => {
        if (!window.onAuthStateChanged || !window.firebaseAuth) {
            reject(new Error('Firebase Auth not initialized'));
            return;
        }

        // Set db reference
        if (window.firebaseFirestore) {
            db = window.firebaseFirestore;
        }

        window.onAuthStateChanged(window.firebaseAuth, async (user) => {
            if (user) {
                currentUser = user;
                await loadUserProfile();
                displayUserInfo();
                resolve();
            } else {
                window.location.href = 'index.html';
                reject(new Error('User not authenticated'));
            }
        });
    });
}

// Load user profile
async function loadUserProfile() {
    try {
        if (!currentUser || !window.firestore || !db) return;

        const userProfileRef = window.firestore.doc(db, 'users', currentUser.uid);
        const userProfileSnap = await window.firestore.getDoc(userProfileRef);

        if (userProfileSnap.exists()) {
            const profileData = userProfileSnap.data();
            currentCompanyId = profileData.companyId || null;
        } else {
            throw new Error('User profile not found');
        }
    } catch (error) {
        console.error('Error loading user profile:', error);
        throw error;
    }
}

// Display user info
function displayUserInfo() {
    if (currentUser) {
        const displayName = currentUser.displayName || currentUser.email?.split('@')[0] || 'User';
        const email = currentUser.email || 'No email';
        
        if (userName) userName.textContent = displayName;
        if (userEmail) userEmail.textContent = email;
        
        const avatarInitial = displayName.charAt(0).toUpperCase();
        const avatarCircle = userAvatar?.querySelector('.avatar-circle');
        if (avatarCircle) avatarCircle.textContent = avatarInitial;
    }
}

// Load all data
async function loadData() {
    showLoading(true);
    try {
        await Promise.all([
            loadProducts(),
            loadSales()
        ]);
        calculateTopProducts();
        updateCategoryFilter();
    } catch (error) {
        console.error('Error loading data:', error);
        showError('Failed to load data. Please try again.');
    } finally {
        showLoading(false);
    }
}

// Load products from Firestore
async function loadProducts() {
    try {
        if (!currentCompanyId || !window.firestore) {
            throw new Error('Company ID or Firestore not initialized');
        }

        const productsRef = window.firestore.collection(db, 'companies', currentCompanyId, 'products');
        const snapshot = await window.firestore.getDocs(productsRef);

        allProducts = [];
        categories.clear();

        snapshot.forEach((doc) => {
            const data = doc.data();
            const product = {
                id: doc.id,
                name: data.name || 'Unknown',
                price: data.price || 0,
                category: data.category || 'Uncategorized',
                sku: data.sku || '',
                imageBase64: data.imageBase64 || null
            };

            allProducts.push(product);
            categories.add(product.category);
        });

        console.log(`Loaded ${allProducts.length} products`);
    } catch (error) {
        console.error('Error loading products:', error);
        throw error;
    }
}

// Load sales from Firestore
async function loadSales() {
    try {
        if (!currentCompanyId || !window.firestore) {
            throw new Error('Company ID or Firestore not initialized');
        }

        const salesRef = window.firestore.collection(db, 'companies', currentCompanyId, 'sales');
        const q = window.firestore.query(
            salesRef, 
            window.firestore.orderBy('createdAt', 'desc'), 
            window.firestore.limit(5000)
        );
        const snapshot = await window.firestore.getDocs(q);

        allSales = [];

        snapshot.forEach((doc) => {
            const data = doc.data();
            const items = data.items || [];
            
            items.forEach(item => {
                allSales.push({
                    sku: item.sku || item.name || 'unknown',
                    name: item.name || 'Unknown Product',
                    quantity: item.qty || 0,
                    price: item.price || 0,
                    total: (item.qty || 0) * (item.price || 0)
                });
            });
        });

        console.log(`Loaded ${allSales.length} sales items`);
    } catch (error) {
        console.error('Error loading sales:', error);
        throw error;
    }
}

// Calculate top-selling products
function calculateTopProducts() {
    // Aggregate sales by SKU
    const salesMap = new Map();

    allSales.forEach(sale => {
        const key = sale.sku;
        if (salesMap.has(key)) {
            const existing = salesMap.get(key);
            existing.quantity += sale.quantity;
            existing.revenue += sale.total;
        } else {
            salesMap.set(key, {
                sku: key,
                name: sale.name,
                quantity: sale.quantity,
                revenue: sale.total,
                price: sale.price
            });
        }
    });

    // Merge with product data
    topProducts = Array.from(salesMap.values()).map(salesData => {
        const product = allProducts.find(p => p.sku === salesData.sku || p.name === salesData.name);
        
        return {
            ...salesData,
            id: product?.id || salesData.sku,
            category: product?.category || 'Uncategorized',
            imageBase64: product?.imageBase64 || null,
            price: product?.price || salesData.price
        };
    });

    // Sort by quantity by default
    sortProducts('quantity');
}

// Sort products
function sortProducts(sortType) {
    switch (sortType) {
        case 'quantity':
            topProducts.sort((a, b) => b.quantity - a.quantity);
            break;
        case 'revenue':
            topProducts.sort((a, b) => b.revenue - a.revenue);
            break;
        case 'name':
            topProducts.sort((a, b) => a.name.localeCompare(b.name));
            break;
    }
}

// Update category filter dropdown
function updateCategoryFilter() {
    if (!categoryFilter) return;

    const currentValue = categoryFilter.value;
    categoryFilter.innerHTML = '<option value="all">All Categories</option>';
    
    Array.from(categories).sort().forEach(category => {
        const option = document.createElement('option');
        option.value = category;
        option.textContent = category;
        categoryFilter.appendChild(option);
    });

    if (currentValue && Array.from(categories).includes(currentValue)) {
        categoryFilter.value = currentValue;
    }
}

// Filter and display products
function displayProducts() {
    if (!productsGrid) return;

    const selectedCategory = categoryFilter?.value || 'all';
    const sortType = sortBy?.value || 'quantity';
    
    // Sort products
    sortProducts(sortType);

    // Filter by category
    let filteredProducts = topProducts;
    if (selectedCategory !== 'all') {
        filteredProducts = topProducts.filter(p => p.category === selectedCategory);
    }

    // Update counts
    if (totalProductsCount) {
        totalProductsCount.textContent = topProducts.length;
    }
    if (showingCount) {
        showingCount.textContent = filteredProducts.length;
    }

    // Clear grid
    productsGrid.innerHTML = '';

    if (filteredProducts.length === 0) {
        productsGrid.innerHTML = `
            <div class="empty-state">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
                    <polyline points="3.27 6.96 12 12.01 20.73 6.96"/>
                    <line x1="12" y1="22.08" x2="12" y2="12"/>
                </svg>
                <h3>No Products Found</h3>
                <p>No products match your current filters.</p>
            </div>
        `;
        return;
    }

    // Display products
    filteredProducts.forEach((product, index) => {
        const productCard = createProductCard(product, index + 1);
        productsGrid.appendChild(productCard);
    });
}

// Create product card element
function createProductCard(product, rank) {
    const card = document.createElement('div');
    card.className = 'product-card';

    const imageSrc = product.imageBase64 
        ? `data:image/jpeg;base64,${product.imageBase64}` 
        : null;

    const revenue = currentCurrency === 'MVR' ? product.revenue * USD_TO_MVR : product.revenue;
    const price = currentCurrency === 'MVR' ? product.price * USD_TO_MVR : product.price;
    const currencySymbol = currentCurrency === 'MVR' ? 'Rf' : '$';

    card.innerHTML = `
        <div class="product-image-container">
            ${imageSrc 
                ? `<img src="${imageSrc}" alt="${product.name}" class="product-image" onerror="this.parentElement.innerHTML='<div class=\\'product-image-placeholder\\'>📦</div>'">`
                : '<div class="product-image-placeholder">📦</div>'
            }
            <div class="product-rank-badge">#${rank}</div>
        </div>
        <div class="product-content">
            <div class="product-header">
                <h3 class="product-name">${escapeHtml(product.name)}</h3>
                <span class="product-category">${escapeHtml(product.category)}</span>
            </div>
            <div class="product-stats">
                <div class="stat-box">
                    <div class="stat-label">Quantity Sold</div>
                    <div class="stat-value">${product.quantity.toLocaleString()}</div>
                </div>
                <div class="stat-box">
                    <div class="stat-label">Revenue</div>
                    <div class="stat-value currency">${currencySymbol} ${revenue.toFixed(2)}</div>
                </div>
            </div>
            <div class="product-footer">
                <div>
                    <div class="product-price">${currencySymbol} ${price.toFixed(2)}</div>
                    ${product.sku ? `<div class="product-sku">SKU: ${escapeHtml(product.sku)}</div>` : ''}
                </div>
            </div>
        </div>
    `;

    return card;
}

// Format currency
function formatCurrency(amount) {
    const converted = currentCurrency === 'MVR' ? amount * USD_TO_MVR : amount;
    const symbol = currentCurrency === 'MVR' ? 'Rf' : '$';
    return `${symbol} ${converted.toFixed(2)}`;
}

// Escape HTML
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Show loading state
function showLoading(show) {
    if (loadingState) {
        loadingState.style.display = show ? 'flex' : 'none';
    }
}

// Show error message
function showError(message) {
    if (productsGrid) {
        productsGrid.innerHTML = `
            <div class="empty-state">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <circle cx="12" cy="12" r="10"/>
                    <line x1="12" y1="8" x2="12" y2="12"/>
                    <line x1="12" y1="16" x2="12.01" y2="16"/>
                </svg>
                <h3>Error</h3>
                <p>${escapeHtml(message)}</p>
            </div>
        `;
    }
}

// Setup event listeners
function setupEventListeners() {
    // Category filter
    if (categoryFilter) {
        categoryFilter.addEventListener('change', () => {
            displayProducts();
        });
    }

    // Sort by
    if (sortBy) {
        sortBy.addEventListener('change', () => {
            displayProducts();
        });
    }

    // Currency selector
    if (currencySelect) {
        currencySelect.addEventListener('change', (e) => {
            currentCurrency = e.target.value;
            displayProducts();
        });
    }

    // Refresh button
    if (refreshButton) {
        refreshButton.addEventListener('click', async () => {
            await loadData();
            displayProducts();
        });
    }

    // User dropdown
    if (userAvatar) {
        userAvatar.addEventListener('click', (e) => {
            e.stopPropagation();
            if (userDropdown) {
                userDropdown.classList.toggle('show');
            }
        });
    }

    // Close dropdown when clicking outside
    document.addEventListener('click', (e) => {
        if (userDropdown && !userAvatar.contains(e.target) && !userDropdown.contains(e.target)) {
            userDropdown.classList.remove('show');
        }
    });

    // Logout button
    if (logoutButton) {
        logoutButton.addEventListener('click', async () => {
            try {
                if (window.signOut && window.firebaseAuth) {
                    await window.signOut(window.firebaseAuth);
                    window.location.href = 'index.html';
                }
            } catch (error) {
                console.error('Error signing out:', error);
            }
        });
    }
}

