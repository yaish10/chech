// Toggle password visibility
const togglePassword = document.getElementById('togglePassword');
const passwordInput = document.getElementById('password');
const eyeIcon = togglePassword.querySelector('.eye-icon');
const eyeOffIcon = togglePassword.querySelector('.eye-off-icon');

togglePassword.addEventListener('click', () => {
    const type = passwordInput.getAttribute('type') === 'password' ? 'text' : 'password';
    passwordInput.setAttribute('type', type);
    
    // Toggle eye icons
    if (type === 'password') {
        eyeIcon.style.display = 'block';
        eyeOffIcon.style.display = 'none';
    } else {
        eyeIcon.style.display = 'none';
        eyeOffIcon.style.display = 'block';
    }
});

// Error and success message handlers
function showError(message) {
    const errorMessage = document.getElementById('errorMessage');
    const successMessage = document.getElementById('successMessage');
    
    successMessage.classList.remove('show');
    errorMessage.textContent = message;
    errorMessage.classList.add('show');
    
    // Auto-hide after 5 seconds
    setTimeout(() => {
        errorMessage.classList.remove('show');
    }, 5000);
}

function showSuccess(message) {
    const errorMessage = document.getElementById('errorMessage');
    const successMessage = document.getElementById('successMessage');
    
    errorMessage.classList.remove('show');
    successMessage.textContent = message;
    successMessage.classList.add('show');
    
    // Auto-hide after 3 seconds
    setTimeout(() => {
        successMessage.classList.remove('show');
    }, 3000);
}

// Wait for Firebase to be initialized
let auth, db;
const initFirebase = setInterval(() => {
    if (window.firebaseAuth && window.firebaseFirestore && window.signInWithEmailAndPassword) {
        auth = window.firebaseAuth;
        db = window.firebaseFirestore;
        clearInterval(initFirebase);
    }
}, 100);

// Form submission with Firebase authentication
const loginForm = document.getElementById('loginForm');
const loginButton = loginForm.querySelector('.login-button');

loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    
    // Clear previous messages
    document.getElementById('errorMessage').classList.remove('show');
    document.getElementById('successMessage').classList.remove('show');
    
    // Wait for Firebase to be ready
    if (!auth || !window.signInWithEmailAndPassword) {
        showErrorWithScroll('Firebase is still initializing. Please wait a moment and try again.');
        return;
    }
    
    // Get form values
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    const rememberMe = document.getElementById('rememberMe').checked;
    
    // Basic validation
    if (!email || !password) {
        showErrorWithScroll('Please fill in all fields.');
        return;
    }
    
    // Add loading state
    loginButton.classList.add('loading');
    loginButton.disabled = true;
    
    try {
        // Set persistence based on "Remember me" checkbox
        if (rememberMe) {
            await window.setPersistence(auth, window.browserLocalPersistence);
        } else {
            await window.setPersistence(auth, window.browserSessionPersistence);
        }
        
        // Sign in with email and password
        const userCredential = await window.signInWithEmailAndPassword(auth, email, password);
        const user = userCredential.user;
        
        // Show success message
        showSuccess('Login successful! Redirecting...');
        
        // Small delay to show success message
        await new Promise(resolve => setTimeout(resolve, 500));
        
        // Redirect to dashboard
        window.location.href = 'dashboard.html';
        
    } catch (error) {
        // Error handling
        loginButton.classList.remove('loading');
        loginButton.disabled = false;
        
        let errorMessage = 'An error occurred. Please try again.';
        
        switch (error.code) {
            case 'auth/user-not-found':
                errorMessage = 'No account found with this email address.';
                break;
            case 'auth/wrong-password':
                errorMessage = 'Incorrect password. Please try again.';
                break;
            case 'auth/invalid-email':
                errorMessage = 'Invalid email address format.';
                break;
            case 'auth/user-disabled':
                errorMessage = 'This account has been disabled.';
                break;
            case 'auth/too-many-requests':
                errorMessage = 'Too many failed attempts. Please try again later.';
                break;
            case 'auth/network-request-failed':
                errorMessage = 'Network error. Please check your connection.';
                break;
            case 'auth/invalid-credential':
                errorMessage = 'Invalid email or password. Please try again.';
                break;
            default:
                errorMessage = error.message || 'Invalid email or password. Please try again.';
        }
        
        showErrorWithScroll(errorMessage);
        
        // Add shake animation to form
        loginForm.style.animation = 'shake 0.5s';
        setTimeout(() => {
            loginForm.style.animation = '';
        }, 500);
    }
});

// Forgot password handler
const forgotPasswordLink = document.getElementById('forgotPasswordLink');
forgotPasswordLink.addEventListener('click', async (e) => {
    e.preventDefault();
    
    if (!auth || !window.sendPasswordResetEmail) {
        showErrorWithScroll('Firebase is still initializing. Please wait a moment and try again.');
        return;
    }
    
    const email = document.getElementById('email').value.trim();
    
    if (!email) {
        const emailInput = document.getElementById('email');
        emailInput.focus();
        showErrorWithScroll('Please enter your email address first.');
        return;
    }
    
    // Basic email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
        showErrorWithScroll('Please enter a valid email address.');
        return;
    }
    
    try {
        await window.sendPasswordResetEmail(auth, email);
        showSuccess('Password reset email sent! Please check your inbox.');
    } catch (error) {
        let errorMessage = 'Failed to send password reset email.';
        
        if (error.code === 'auth/user-not-found') {
            errorMessage = 'No account found with this email address.';
        } else if (error.code === 'auth/invalid-email') {
            errorMessage = 'Invalid email address format.';
        } else if (error.message) {
            errorMessage = error.message;
        }
        
        showErrorWithScroll(errorMessage);
    }
});

// Input focus enhancements
const inputs = document.querySelectorAll('.input-group input');
inputs.forEach(input => {
    input.addEventListener('focus', function() {
        this.parentElement.style.transform = 'scale(1.01)';
    });
    
    input.addEventListener('blur', function() {
        this.parentElement.style.transform = 'scale(1)';
    });
    
    // Real-time validation
    input.addEventListener('input', function() {
        if (this.type === 'email' && this.value) {
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (!emailRegex.test(this.value)) {
                this.style.borderColor = 'var(--danger-color)';
                } else {
                this.style.borderColor = 'var(--border-color)';
            }
        }
    });
});

// Add keyboard navigation enhancements
document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && document.activeElement.tagName !== 'BUTTON') {
        const focusedInput = document.activeElement;
        if (focusedInput.tagName === 'INPUT') {
            const nextInput = focusedInput.parentElement.nextElementSibling?.querySelector('input');
            if (nextInput) {
                nextInput.focus();
            } else {
                loginButton.click();
            }
        }
    }
});

// Handle pre-filled inputs on page load
window.addEventListener('load', () => {
    inputs.forEach(input => {
        if (input.value) {
            input.dispatchEvent(new Event('input'));
        }
    });
    
    // Focus first input if empty
    if (!inputs[0].value) {
        setTimeout(() => {
            inputs[0].focus();
        }, 300);
    }
});

// Add smooth scroll to error message
function scrollToError() {
    const errorMessage = document.getElementById('errorMessage');
    if (errorMessage.classList.contains('show')) {
        errorMessage.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
}

// Enhanced error display with scroll
function showErrorWithScroll(message) {
    showError(message);
    setTimeout(scrollToError, 100);
}
