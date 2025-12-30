// Currency conversion rate
const USD_TO_MVR = 16.0;
let currentCurrency = 'MVR';
let currentCompanyId = null;
let auth, db;

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    // Wait for Firebase to be initialized (with timeout)
    let attempts = 0;
    const maxAttempts = 50; // 5 seconds max wait
    
    const initFirebase = setInterval(() => {
        attempts++;
        
        if (window.firebaseAuth && window.firebaseFirestore && window.onAuthStateChanged) {
            auth = window.firebaseAuth;
            db = window.firebaseFirestore;
            clearInterval(initFirebase);
            setupAnalytics();
        } else if (attempts >= maxAttempts) {
            clearInterval(initFirebase);
            console.error('Firebase initialization timeout. Please refresh the page.');
            alert('Failed to initialize Firebase. Please refresh the page.');
        }
    }, 100);
});

function setupAnalytics() {
    // Check authentication state
    window.onAuthStateChanged(auth, async (user) => {
        if (user) {
            // Fetch user profile to get companyId
            try {
                const { doc, getDoc } = window.firestore;
                const userDocRef = doc(db, 'users', user.uid);
                const userDocSnap = await getDoc(userDocRef);
                
                if (userDocSnap.exists()) {
                    const userData = userDocSnap.data();
                    currentCompanyId = userData.companyId;
                    
                    if (!currentCompanyId) {
                        alert('Error: Your user profile is missing company information.');
                        return;
                    }
                } else {
                    alert('Error: Your user profile was not found.');
                    return;
                }
            } catch (error) {
                console.error('Error loading user profile:', error);
                alert('Error loading user profile.');
                return;
            }
            
            displayUserInfo(user);
            await loadAnalytics();
        } else {
            window.location.href = 'index.html';
        }
    });

    // Logout button
    const logoutButton = document.getElementById('logoutButton');
    if (logoutButton) {
        logoutButton.addEventListener('click', async () => {
            try {
                await window.signOut(auth);
                window.location.href = 'index.html';
            } catch (error) {
                console.error('Error signing out:', error);
            }
        });
    }

    // Currency selector
    const currencySelect = document.getElementById('currencySelect');
    if (currencySelect) {
        currencySelect.addEventListener('change', (e) => {
            currentCurrency = e.target.value;
            loadAnalytics();
        });
    }

    // Refresh button
    const refreshButton = document.getElementById('refreshButton');
    if (refreshButton) {
        refreshButton.addEventListener('click', () => {
            loadAnalytics();
        });
    }
}

function displayUserInfo(user) {
    const userName = document.getElementById('userName');
    const userEmail = document.getElementById('userEmail');
    const userAvatar = document.getElementById('userAvatar');

    const displayName = user.displayName || user.email.split('@')[0];
    userName.textContent = displayName;
    userEmail.textContent = user.email;

    if (user.photoURL) {
        userAvatar.style.backgroundImage = `url(${user.photoURL})`;
        userAvatar.style.backgroundSize = 'cover';
        userAvatar.style.backgroundPosition = 'center';
        userAvatar.textContent = '';
    } else {
        userAvatar.textContent = displayName.charAt(0).toUpperCase();
    }
}

// Convert USD to display currency
function usdToMvr(usd) {
    return usd * USD_TO_MVR;
}

function formatCurrency(amount) {
    const converted = currentCurrency === 'MVR' ? usdToMvr(amount) : amount;
    const formatted = converted.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
    const symbol = currentCurrency === 'MVR' ? 'Rf' : '$';
    return `${symbol} ${formatted}`;
}

async function loadAnalytics() {
    try {
        // Load products and sales in parallel
        const [products, sales] = await Promise.all([
            loadProducts(),
            loadSales()
        ]);

        // Calculate and display metrics
        calculateAndDisplayMetrics(products, sales);
        displayTopProducts(products, sales);
        displayPaymentBreakdown(sales);
    } catch (error) {
        console.error('Error loading analytics:', error);
    }
}

async function loadProducts() {
    if (!currentCompanyId || !window.firestore) return [];

    const { collection, getDocs } = window.firestore;
    const productsRef = collection(db, 'companies', currentCompanyId, 'products');
    const snapshot = await getDocs(productsRef);

    const products = [];
    snapshot.forEach((doc) => {
        const data = doc.data();
        products.push({
            id: doc.id,
            name: data.name || 'Unknown',
            price: data.price || 0,
            costPrice: data.costPrice || null,
            proposedPrice: data.proposedPrice || null,
            category: data.category || 'Uncategorized',
            sku: data.sku || '',
            currentStock: data.currentStock || 0,
            minStockLevel: data.minStockLevel || 0,
            maxStockLevel: data.maxStockLevel || 0,
            isActive: data.isActive !== false,
            imageBase64: data.imageBase64 || null
        });
    });

    return products;
}

async function loadSales() {
    if (!currentCompanyId || !window.firestore) return [];

    const { collection, query, orderBy, limit, getDocs } = window.firestore;
    const salesRef = collection(db, 'companies', currentCompanyId, 'sales');
    const q = query(salesRef, orderBy('createdAt', 'desc'), limit(5000));
    const snapshot = await getDocs(q);

    const sales = [];
    snapshot.forEach((doc) => {
        const data = doc.data();
        
        // Get createdAt timestamp
        let createdAt = data.createdAt;
        if (createdAt && createdAt.toDate) {
            createdAt = createdAt.toDate();
        } else if (createdAt && typeof createdAt === 'string') {
            createdAt = new Date(createdAt);
        } else if (createdAt && createdAt.seconds) {
            createdAt = new Date(createdAt.seconds * 1000);
        } else {
            createdAt = new Date();
        }

        const total = data.total || 0;
        const refundAmount = data.refundAmount || 0;
        const netTotal = total - refundAmount;

        sales.push({
            id: doc.id,
            items: data.items || [],
            subtotal: data.subtotal || 0,
            discountAmount: data.discountAmount || 0,
            tax: data.tax || 0,
            total: total,
            refundAmount: refundAmount,
            netTotal: netTotal,
            paymentMethod: data.paymentMethod || 'unknown',
            paymentCurrency: data.paymentCurrency || 'USD',
            isFOC: data.isFOC || false,
            status: data.status || 'completed',
            createdAt: createdAt
        });
    });

    return sales;
}

function calculateAndDisplayMetrics(products, sales) {
    // Inventory Value (in USD, convert for display)
    const inventoryValueUSD = products.reduce((sum, p) => {
        return sum + (p.price * p.currentStock);
    }, 0);

    // Cost Basis (in USD, convert for display)
    const costBasisUSD = products.reduce((sum, p) => {
        const cost = p.costPrice || 0;
        return sum + (cost * p.currentStock);
    }, 0);

    // Proposed Value (in USD, convert for display)
    const proposedValueUSD = products.reduce((sum, p) => {
        const proposedPrice = p.proposedPrice || p.price;
        return sum + (proposedPrice * p.currentStock);
    }, 0);

    // Sales Revenue (in USD, convert for display)
    const salesRevenueUSD = sales.reduce((sum, s) => sum + s.netTotal, 0);

    // Product counts
    const totalProducts = products.length;
    const activeProducts = products.filter(p => p.isActive).length;
    const categories = new Set(products.map(p => p.category)).size;
    const totalStockUnits = products.reduce((sum, p) => sum + p.currentStock, 0);
    const lowStockCount = products.filter(p => p.currentStock <= p.minStockLevel && p.currentStock > 0).length;
    const outOfStockCount = products.filter(p => p.currentStock === 0).length;

    // Sales metrics
    const totalOrders = sales.length;
    const avgOrderValue = totalOrders > 0 ? salesRevenueUSD / totalOrders : 0;

    // Display metrics
    document.getElementById('inventoryValue').textContent = formatCurrency(inventoryValueUSD);
    document.getElementById('costBasis').textContent = formatCurrency(costBasisUSD);
    document.getElementById('proposedValue').textContent = formatCurrency(proposedValueUSD);
    document.getElementById('salesRevenue').textContent = formatCurrency(salesRevenueUSD);
    document.getElementById('totalProducts').textContent = totalProducts.toLocaleString();
    document.getElementById('activeProductsSubtitle').textContent = `${activeProducts} active products`;
    document.getElementById('totalStockUnits').textContent = totalStockUnits.toLocaleString();
    document.getElementById('stockSubtitle').textContent = `${lowStockCount} low stock, ${outOfStockCount} out of stock`;
    document.getElementById('totalOrders').textContent = totalOrders.toLocaleString();
    document.getElementById('avgOrderSubtitle').textContent = `Average: ${formatCurrency(avgOrderValue)}`;
    document.getElementById('categoriesCount').textContent = categories.toLocaleString();
}

function displayTopProducts(products, sales) {
    // Aggregate product sales by SKU
    const productSalesMap = new Map();

    sales.forEach(sale => {
        sale.items.forEach(item => {
            const sku = item.sku || item.name || 'unknown';
            const name = item.name || 'Unknown Product';
            const price = item.price || 0;
            const qty = item.qty || 0;
            const revenue = price * qty; // In USD

            if (productSalesMap.has(sku)) {
                const existing = productSalesMap.get(sku);
                existing.quantity += qty;
                existing.revenue += revenue;
            } else {
                // Find product image
                const product = products.find(p => p.sku === sku);
                productSalesMap.set(sku, {
                    sku: sku,
                    name: name,
                    quantity: qty,
                    revenue: revenue,
                    imageBase64: product?.imageBase64 || null
                });
            }
        });
    });

    // Convert to array, sort by revenue, take top 10
    const topProducts = Array.from(productSalesMap.values())
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 10);

    const container = document.getElementById('topProductsList');
    container.innerHTML = '';

    if (topProducts.length === 0) {
        container.innerHTML = '<div style="padding: 20px; text-align: center; color: var(--text-secondary);">No product sales data available</div>';
        return;
    }

    topProducts.forEach((product, index) => {
        const rank = index + 1;
        const rankClass = rank === 1 ? 'rank-1' : rank === 2 ? 'rank-2' : rank === 3 ? 'rank-3' : 'rank-other';
        const rankLabel = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : rank;

        const item = document.createElement('div');
        item.className = 'top-product-item';
        
        const revenueDisplay = formatCurrency(product.revenue);
        
        item.innerHTML = `
            <div class="product-rank ${rankClass}">${rankLabel}</div>
            ${product.imageBase64 ? `<img src="data:image/png;base64,${product.imageBase64}" style="width: 50px; height: 50px; border-radius: 8px; object-fit: cover;" alt="${product.name}">` : ''}
            <div class="product-info">
                <div class="product-name">${product.name}</div>
                <div class="product-stats">SKU: ${product.sku} • ${product.quantity} units sold</div>
            </div>
            <div class="product-revenue">${revenueDisplay}</div>
        `;
        container.appendChild(item);
    });
}

function displayPaymentBreakdown(sales) {
    // Aggregate by payment method
    const paymentMap = new Map();

    sales.forEach(sale => {
        const method = sale.paymentMethod || 'unknown';
        const currency = sale.paymentCurrency || 'USD';
        const netTotal = sale.netTotal || 0; // In USD

        if (paymentMap.has(method)) {
            const existing = paymentMap.get(method);
            existing.count += 1;
            existing.total += netTotal;
        } else {
            paymentMap.set(method, {
                method: method,
                count: 1,
                total: netTotal,
                currency: currency
            });
        }
    });

    // Convert to array and sort by total
    const paymentMethods = Array.from(paymentMap.values())
        .sort((a, b) => b.total - a.total);

    const container = document.getElementById('paymentBreakdown');
    container.innerHTML = '';

    if (paymentMethods.length === 0) {
        container.innerHTML = '<div style="padding: 20px; text-align: center; color: var(--text-secondary);">No payment data available</div>';
        return;
    }

    const methodIcons = {
        'cash': '💵',
        'card': '💳',
        'bank': '🏦',
        'transfer': '🏦',
        'foc': '🎁',
        'free': '🎁'
    };

    const methodColors = {
        'cash': '#10b981',
        'card': '#8b5cf6',
        'bank': '#3b82f6',
        'transfer': '#3b82f6',
        'foc': '#ec4899',
        'free': '#ec4899'
    };

    paymentMethods.forEach(payment => {
        const methodKey = payment.method.toLowerCase();
        const icon = methodIcons[methodKey] || '💰';
        const color = methodColors[methodKey] || '#6366f1';

        const item = document.createElement('div');
        item.className = 'payment-item';
        
        item.innerHTML = `
            <div class="payment-method">
                <div class="payment-icon" style="background: ${color}20; color: ${color};">
                    ${icon}
                </div>
                <div class="payment-details">
                    <div class="payment-name">${payment.method.charAt(0).toUpperCase() + payment.method.slice(1)}</div>
                    <div class="payment-count">${payment.count} transactions</div>
                </div>
            </div>
            <div class="payment-amount">${formatCurrency(payment.total)}</div>
        `;
        container.appendChild(item);
    });
}


