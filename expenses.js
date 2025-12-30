// Global variables
let currentUser = null;
let currentCompanyId = null;
let db = null;

// Debug System
const DEBUG = {
    enabled: true,
    logs: [],
    errors: [],
    performance: {},
    data: {},
    
    log(message, type = 'info', data = null) {
        const logEntry = {
            timestamp: new Date().toISOString(),
            message,
            type,
            data
        };
        
        this.logs.push(logEntry);
        
        if (this.logs.length > 100) {
            this.logs.shift();
        }
        
        const consoleMethod = type === 'error' ? 'error' : type === 'warning' ? 'warn' : 'log';
        console[consoleMethod](`[EXPENSES DEBUG ${type.toUpperCase()}]`, message, data || '');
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
        
        if (this.errors.length > 50) {
            this.errors.shift();
        }
        
        console.error('[EXPENSES DEBUG ERROR]', message, error);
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
        }
    },
    
    setData(key, value) {
        this.data[key] = value;
        this.log(`Data updated: ${key}`, 'info', value);
    }
};

// ViewModel state
const viewModel = {
    expenses: [],
    filteredExpenses: [],
    selectedCategory: 'All',
    loading: false
};

// Category definitions with colors and icons
const categories = {
    'Utilities': { color: 'utilities', icon: '⚡' },
    'Rent': { color: 'rent', icon: '🏢' },
    'Salaries': { color: 'salaries', icon: '💼' },
    'Supplies': { color: 'supplies', icon: '📦' },
    'Maintenance': { color: 'maintenance', icon: '🔧' },
    'Marketing': { color: 'marketing', icon: '📢' },
    'Transportation': { color: 'transportation', icon: '🚗' },
    'Other': { color: 'other', icon: '📋' }
};

// DOM elements - will be initialized after DOM loads
let addExpenseBtn;
let categoryChips;
let expensesList;
let loadingState;
let emptyState;
let emptyStateMessage;
let todayTotal;
let weekTotal;
let monthTotal;
let totalExpenses;
let addExpenseModal;
let closeAddModal;
let cancelAddExpense;
let addExpenseForm;
let expenseDescription;
let expenseAmount;
let expenseCategory;
let expenseDate;
let expenseNotes;
let userAvatar;
let userDropdown;
let userName;
let userEmail;
let logoutButton;

// Initialize page
document.addEventListener('DOMContentLoaded', async () => {
    DEBUG.performanceStart('page-initialization');
    DEBUG.log('Initializing Expenses page', 'info');
    
    try {
        // Initialize DOM elements
        DEBUG.performanceStart('dom-initialization');
        addExpenseBtn = document.getElementById('addExpenseBtn');
        categoryChips = document.getElementById('categoryChips');
        expensesList = document.getElementById('expensesList');
        loadingState = document.getElementById('loadingState');
        emptyState = document.getElementById('emptyState');
        emptyStateMessage = document.getElementById('emptyStateMessage');
        todayTotal = document.getElementById('todayTotal');
        weekTotal = document.getElementById('weekTotal');
        monthTotal = document.getElementById('monthTotal');
        totalExpenses = document.getElementById('totalExpenses');
        addExpenseModal = document.getElementById('addExpenseModal');
        closeAddModal = document.getElementById('closeAddModal');
        cancelAddExpense = document.getElementById('cancelAddExpense');
        addExpenseForm = document.getElementById('addExpenseForm');
        expenseDescription = document.getElementById('expenseDescription');
        expenseAmount = document.getElementById('expenseAmount');
        expenseCategory = document.getElementById('expenseCategory');
        expenseDate = document.getElementById('expenseDate');
        expenseNotes = document.getElementById('expenseNotes');
        userAvatar = document.getElementById('userAvatar');
        userDropdown = document.getElementById('userDropdown');
        userName = document.getElementById('userName');
        userEmail = document.getElementById('userEmail');
        logoutButton = document.getElementById('logoutButton');
        
        // Set default date to today
        if (expenseDate) {
            const today = new Date().toISOString().split('T')[0];
            expenseDate.value = today;
        }
        
        DEBUG.performanceEnd('dom-initialization');
        DEBUG.log('DOM elements initialized', 'success');
        
        await setupAuth();
        setupEventListeners();
        await loadExpenses();
        applyCategoryFilter();
        
        DEBUG.performanceEnd('page-initialization');
        DEBUG.log('Expenses page initialized successfully', 'success');
    } catch (error) {
        DEBUG.error('Error initializing page', error);
        console.error('Error initializing page:', error);
        showError('Failed to initialize page. Please refresh.');
    }
});

// Setup authentication
async function setupAuth() {
    DEBUG.performanceStart('auth-setup');
    DEBUG.log('Setting up authentication', 'info');
    
    return new Promise((resolve, reject) => {
        if (!window.onAuthStateChanged || !window.firebaseAuth) {
            const error = new Error('Firebase Auth not initialized');
            DEBUG.error('Firebase Auth not initialized', error);
            reject(error);
            return;
        }

        if (window.firebaseFirestore) {
            db = window.firebaseFirestore;
            DEBUG.log('Firestore database initialized', 'success');
        }

        window.onAuthStateChanged(window.firebaseAuth, async (user) => {
            if (user) {
                DEBUG.log('User authenticated', 'success', { uid: user.uid, email: user.email });
                currentUser = user;
                await loadUserProfile();
                displayUserInfo();
                DEBUG.performanceEnd('auth-setup');
                resolve();
            } else {
                DEBUG.log('User not authenticated, redirecting to login', 'warning');
                window.location.href = 'index.html';
                reject(new Error('User not authenticated'));
            }
        });
    });
}

// Load user profile
async function loadUserProfile() {
    DEBUG.performanceStart('load-user-profile');
    DEBUG.log('Loading user profile', 'info', { uid: currentUser?.uid });
    
    try {
        if (!currentUser || !window.firestore || !db) {
            DEBUG.error('Missing dependencies for loading user profile', new Error('currentUser, firestore, or db is missing'));
            return;
        }

        const userProfileRef = window.firestore.doc(db, 'users', currentUser.uid);
        const userProfileSnap = await window.firestore.getDoc(userProfileRef);

        if (userProfileSnap.exists()) {
            const profileData = userProfileSnap.data();
            currentCompanyId = profileData.companyId || null;
            DEBUG.log('User profile loaded', 'success', { 
                companyId: currentCompanyId,
                hasCompanyId: !!currentCompanyId 
            });
            DEBUG.setData('userProfile', profileData);
        } else {
            const error = new Error('User profile not found');
            DEBUG.error('User profile not found', error);
            throw error;
        }
    } catch (error) {
        DEBUG.error('Error loading user profile', error);
        console.error('Error loading user profile:', error);
        throw error;
    } finally {
        DEBUG.performanceEnd('load-user-profile');
    }
}

// Display user info
function displayUserInfo() {
    if (currentUser) {
        const displayName = currentUser.displayName || currentUser.email?.split('@')[0] || 'User';
        const email = currentUser.email || 'No email';
        
        if (userName) userName.textContent = displayName;
        if (userEmail) userEmail.textContent = email;
        
        const avatarCircle = document.querySelector('.avatar-circle');
        if (avatarCircle) {
            avatarCircle.textContent = displayName.charAt(0).toUpperCase();
        }
    }
}

// Setup event listeners
function setupEventListeners() {
    DEBUG.log('Setting up event listeners', 'info');
    
    // Add expense button
    if (addExpenseBtn) {
        addExpenseBtn.addEventListener('click', () => {
            DEBUG.log('Add expense button clicked', 'info');
            openAddExpenseModal();
        });
    }

    // Modal close buttons
    if (closeAddModal) {
        closeAddModal.addEventListener('click', closeAddExpenseModal);
    }
    if (cancelAddExpense) {
        cancelAddExpense.addEventListener('click', closeAddExpenseModal);
    }

    // Close modal on overlay click
    if (addExpenseModal) {
        addExpenseModal.addEventListener('click', (e) => {
            if (e.target === addExpenseModal) {
                closeAddExpenseModal();
            }
        });
    }

    // Form submission
    if (addExpenseForm) {
        addExpenseForm.addEventListener('submit', handleAddExpense);
    }

    // User dropdown
    if (userAvatar) {
        userAvatar.addEventListener('click', (e) => {
            e.stopPropagation();
            userDropdown.classList.toggle('show');
        });
    }

    // Close dropdown on outside click
    document.addEventListener('click', (e) => {
        if (userDropdown && !userDropdown.contains(e.target) && !userAvatar.contains(e.target)) {
            userDropdown.classList.remove('show');
        }
    });

    // Logout button
    if (logoutButton) {
        logoutButton.addEventListener('click', async () => {
            if (window.signOut && window.firebaseAuth) {
                try {
                    await window.signOut(window.firebaseAuth);
                    window.location.href = 'index.html';
                } catch (error) {
                    DEBUG.error('Error signing out', error);
                }
            }
        });
    }
}

// Load expenses from Firestore
async function loadExpenses() {
    DEBUG.performanceStart('load-expenses');
    DEBUG.log('Loading expenses from Firestore', 'info', { companyId: currentCompanyId });
    
    if (!currentCompanyId || !window.firestore || !db) {
        const error = new Error('Missing required dependencies for loading expenses');
        DEBUG.error('Missing required dependencies for loading expenses', error);
        console.error('Missing required dependencies for loading expenses');
        return;
    }

    viewModel.loading = true;
    updateLoadingState(true);

    try {
        const { collection, query, orderBy, getDocs } = window.firestore;
        const expensesRef = collection(db, 'companies', currentCompanyId, 'expenses');
        const q = query(expensesRef, orderBy('date', 'desc'));
        
        DEBUG.log('Executing Firestore query', 'info', { 
            collection: 'companies/' + currentCompanyId + '/expenses'
        });
        
        const snapshot = await getDocs(q);
        DEBUG.log('Firestore query completed', 'success', { count: snapshot.size });

        const expenses = [];
        snapshot.forEach((doc) => {
            const data = doc.data();
            
            // Get date timestamp
            let date = data.date;
            if (date && date.toDate) {
                date = date.toDate();
            } else if (date && typeof date === 'string') {
                date = new Date(date);
            } else if (date && date.seconds) {
                date = new Date(date.seconds * 1000);
            } else {
                date = new Date();
            }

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

            expenses.push({
                id: doc.id,
                description: data.description || '',
                amount: data.amount || 0,
                category: data.category || 'Other',
                date: date,
                notes: data.notes || null,
                createdAt: createdAt,
                createdBy: data.createdBy || ''
            });
        });

        viewModel.expenses = expenses;
        DEBUG.log('Expenses loaded successfully', 'success', { 
            totalExpenses: expenses.length,
            byCategory: expenses.reduce((acc, exp) => {
                acc[exp.category] = (acc[exp.category] || 0) + 1;
                return acc;
            }, {})
        });
        DEBUG.setData('expenses', expenses);
        DEBUG.performanceEnd('load-expenses');
        updateLoadingState(false);
    } catch (error) {
        DEBUG.error('Error loading expenses', error);
        console.error('Error loading expenses:', error);
        showError('Failed to load expenses. Please try again.');
        updateLoadingState(false);
    }
}

// Apply category filter
function applyCategoryFilter() {
    DEBUG.log('Applying category filter', 'info', { selectedCategory: viewModel.selectedCategory });
    
    if (viewModel.selectedCategory === 'All') {
        viewModel.filteredExpenses = [...viewModel.expenses].sort((a, b) => b.date - a.date);
    } else {
        viewModel.filteredExpenses = viewModel.expenses
            .filter(exp => exp.category === viewModel.selectedCategory)
            .sort((a, b) => b.date - a.date);
    }
    
    DEBUG.log('Category filter applied', 'success', { 
        filteredCount: viewModel.filteredExpenses.length,
        originalCount: viewModel.expenses.length
    });
    DEBUG.setData('filteredExpenses', viewModel.filteredExpenses);
    updateUI();
}

// Update UI
function updateUI() {
    DEBUG.performanceStart('update-ui');
    
    // Update summary cards
    updateSummaryCards();
    
    // Update category chips
    updateCategoryChips();
    
    // Display expenses
    displayExpenses();
    
    // Show/hide empty state
    if (emptyState) {
        if (viewModel.filteredExpenses.length === 0) {
            emptyState.style.display = 'flex';
            if (emptyStateMessage) {
                if (viewModel.selectedCategory !== 'All') {
                    emptyStateMessage.textContent = `No expenses found in the "${viewModel.selectedCategory}" category.`;
                } else {
                    emptyStateMessage.textContent = 'Start tracking your expenses by adding your first expense.';
                }
            }
        } else {
            emptyState.style.display = 'none';
        }
    }
    
    DEBUG.performanceEnd('update-ui');
}

// Update summary cards
function updateSummaryCards() {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);
    const monthAgo = new Date(now.getFullYear(), now.getMonth() - 1, now.getDate());

    let todayTotalAmount = 0;
    let weekTotalAmount = 0;
    let monthTotalAmount = 0;
    let totalAmount = 0;

    viewModel.expenses.forEach(expense => {
        const expenseDate = new Date(expense.date);
        const amount = expense.amount || 0;
        
        totalAmount += amount;
        
        if (expenseDate >= today) {
            todayTotalAmount += amount;
        }
        
        if (expenseDate >= weekAgo) {
            weekTotalAmount += amount;
        }
        
        if (expenseDate >= monthAgo) {
            monthTotalAmount += amount;
        }
    });

    if (todayTotal) {
        todayTotal.textContent = formatCurrency(todayTotalAmount);
    }
    if (weekTotal) {
        weekTotal.textContent = formatCurrency(weekTotalAmount);
    }
    if (monthTotal) {
        monthTotal.textContent = formatCurrency(monthTotalAmount);
    }
    if (totalExpenses) {
        totalExpenses.textContent = formatCurrency(totalAmount);
    }

    DEBUG.log('Summary cards updated', 'info', {
        today: todayTotalAmount,
        week: weekTotalAmount,
        month: monthTotalAmount,
        total: totalAmount
    });
}

// Update category chips
function updateCategoryChips() {
    if (!categoryChips) return;

    // Get unique categories from expenses
    const uniqueCategories = ['All', ...new Set(viewModel.expenses.map(exp => exp.category))];
    
    categoryChips.innerHTML = uniqueCategories.map(category => {
        const isActive = category === viewModel.selectedCategory;
        return `
            <button class="filter-chip ${isActive ? 'active' : ''}" data-category="${category}">
                ${category}
            </button>
        `;
    }).join('');

    // Add event listeners to chips
    categoryChips.querySelectorAll('.filter-chip').forEach(chip => {
        chip.addEventListener('click', () => {
            const category = chip.dataset.category;
            viewModel.selectedCategory = category;
            applyCategoryFilter();
        });
    });

    DEBUG.log('Category chips updated', 'info', { categories: uniqueCategories });
}

// Display expenses
function displayExpenses() {
    DEBUG.performanceStart('display-expenses');
    
    if (!expensesList) {
        DEBUG.log('Expenses list element not found', 'warning');
        return;
    }

    if (viewModel.filteredExpenses.length === 0) {
        expensesList.innerHTML = '';
        DEBUG.log('No expenses to display', 'info');
        DEBUG.performanceEnd('display-expenses');
        return;
    }

    DEBUG.log('Rendering expenses', 'info', { count: viewModel.filteredExpenses.length });
    
    expensesList.innerHTML = viewModel.filteredExpenses.map(expense => {
        const categoryInfo = categories[expense.category] || categories['Other'];
        const formattedDate = formatDate(expense.date);
        
        return `
            <div class="expense-card">
                <div class="expense-icon ${categoryInfo.color}">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <circle cx="12" cy="12" r="10"/>
                        <line x1="12" y1="8" x2="12" y2="12"/>
                        <line x1="12" y1="16" x2="12.01" y2="16"/>
                    </svg>
                </div>
                <div class="expense-info">
                    <div class="expense-description">${expense.description}</div>
                    <div class="expense-meta">
                        <span class="expense-category ${categoryInfo.color}">${expense.category}</span>
                        <span class="expense-date">${formattedDate}</span>
                    </div>
                    ${expense.notes ? `<div class="expense-notes">${expense.notes}</div>` : ''}
                </div>
                <div class="expense-amount">Rf ${expense.amount.toFixed(2)}</div>
                <div class="expense-actions">
                    <button class="delete-btn" onclick="deleteExpense('${expense.id}')" title="Delete expense">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <polyline points="3 6 5 6 21 6"/>
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                        </svg>
                    </button>
                </div>
            </div>
        `;
    }).join('');
    
    DEBUG.log('Expenses rendered successfully', 'success', { count: viewModel.filteredExpenses.length });
    DEBUG.performanceEnd('display-expenses');
}

// Format currency
function formatCurrency(amount) {
    return `Rf ${amount.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    })}`;
}

// Format date
function formatDate(date) {
    const d = new Date(date);
    return d.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric'
    });
}

// Open add expense modal
function openAddExpenseModal() {
    if (addExpenseModal) {
        addExpenseModal.classList.add('active');
        // Reset form
        if (addExpenseForm) {
            addExpenseForm.reset();
            // Set default date to today
            if (expenseDate) {
                const today = new Date().toISOString().split('T')[0];
                expenseDate.value = today;
            }
        }
        DEBUG.log('Add expense modal opened', 'info');
    }
}

// Close add expense modal
function closeAddExpenseModal() {
    if (addExpenseModal) {
        addExpenseModal.classList.remove('active');
        if (addExpenseForm) {
            addExpenseForm.reset();
        }
        DEBUG.log('Add expense modal closed', 'info');
    }
}

// Handle add expense form submission
async function handleAddExpense(e) {
    e.preventDefault();
    DEBUG.log('Add expense form submitted', 'info');
    
    if (!currentCompanyId || !window.firestore || !db) {
        DEBUG.error('Missing required dependencies', new Error('Company ID, Firestore, or DB is missing'));
        showError('Unable to add expense. Please refresh the page.');
        return;
    }

    const description = expenseDescription?.value.trim();
    const amount = parseFloat(expenseAmount?.value);
    const category = expenseCategory?.value;
    const date = expenseDate?.value;
    const notes = expenseNotes?.value.trim() || null;

    // Validation
    if (!description || !amount || amount <= 0 || !category || !date) {
        DEBUG.log('Form validation failed', 'warning', { description, amount, category, date });
        showError('Please fill in all required fields with valid values.');
        return;
    }

    try {
        DEBUG.performanceStart('add-expense');
        const { collection, addDoc, Timestamp } = window.firestore;
        const expensesRef = collection(db, 'companies', currentCompanyId, 'expenses');
        
        // Convert date string to Date object, then to Timestamp
        const expenseDateObj = new Date(date);
        const expenseTimestamp = Timestamp.fromDate(expenseDateObj);
        const createdAtTimestamp = Timestamp.now();

        const expenseData = {
            description: description,
            amount: amount,
            category: category,
            date: expenseTimestamp,
            notes: notes,
            createdAt: createdAtTimestamp,
            createdBy: currentUser.email || ''
        };

        DEBUG.log('Adding expense to Firestore', 'info', expenseData);
        await addDoc(expensesRef, expenseData);
        
        DEBUG.log('Expense added successfully', 'success');
        DEBUG.performanceEnd('add-expense');
        
        closeAddExpenseModal();
        await loadExpenses();
        applyCategoryFilter();
    } catch (error) {
        DEBUG.error('Error adding expense', error);
        console.error('Error adding expense:', error);
        showError('Failed to add expense. Please try again.');
    }
}

// Delete expense
async function deleteExpense(expenseId) {
    DEBUG.log('Delete expense requested', 'info', { expenseId });
    
    if (!confirm('Are you sure you want to delete this expense? This action cannot be undone.')) {
        DEBUG.log('Delete expense cancelled by user', 'info');
        return;
    }

    if (!currentCompanyId || !window.firestore || !db) {
        DEBUG.error('Missing required dependencies', new Error('Company ID, Firestore, or DB is missing'));
        showError('Unable to delete expense. Please refresh the page.');
        return;
    }

    try {
        DEBUG.performanceStart('delete-expense');
        const { doc, deleteDoc } = window.firestore;
        const expenseRef = doc(db, 'companies', currentCompanyId, 'expenses', expenseId);
        
        DEBUG.log('Deleting expense from Firestore', 'info', { expenseId });
        await deleteDoc(expenseRef);
        
        DEBUG.log('Expense deleted successfully', 'success');
        DEBUG.performanceEnd('delete-expense');
        
        await loadExpenses();
        applyCategoryFilter();
    } catch (error) {
        DEBUG.error('Error deleting expense', error);
        console.error('Error deleting expense:', error);
        showError('Failed to delete expense. Please try again.');
    }
}

// Update loading state
function updateLoadingState(loading) {
    if (loadingState) {
        loadingState.style.display = loading ? 'flex' : 'none';
    }
    if (expensesList) {
        expensesList.style.display = loading ? 'none' : 'block';
    }
}

// Show error
function showError(message) {
    alert(message);
}

// Make deleteExpense available globally
window.deleteExpense = deleteExpense;

// Make DEBUG available globally
window.DEBUG = DEBUG;

