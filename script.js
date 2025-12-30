// Toggle password visibility
const togglePassword = document.getElementById('togglePassword');
const passwordInput = document.getElementById('password');

togglePassword.addEventListener('click', () => {
    const type = passwordInput.getAttribute('type') === 'password' ? 'text' : 'password';
    passwordInput.setAttribute('type', type);
    
    // Toggle eye icon
    togglePassword.textContent = type === 'password' ? '👁' : '🙈';
});

// Wait for Firebase to be initialized
let auth, database;
const initFirebase = setInterval(() => {
    if (window.firebaseAuth && window.firebaseDatabase && window.signInWithEmailAndPassword) {
        auth = window.firebaseAuth;
        database = window.firebaseDatabase;
        clearInterval(initFirebase);
    }
}, 100);

// Form submission with Firebase authentication
const loginForm = document.getElementById('loginForm');
const loginButton = loginForm.querySelector('.login-button');

loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    
    // Wait for Firebase to be ready
    if (!auth || !window.signInWithEmailAndPassword) {
        alert('Firebase is still initializing. Please wait a moment and try again.');
        return;
    }
    
    // Get form values
    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;
    const rememberMe = document.getElementById('rememberMe').checked;
    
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
        
        // Save user data to database
        if (window.ref && window.set) {
            const userRef = window.ref(database, 'users/' + user.uid);
            await window.set(userRef, {
                email: user.email,
                lastLogin: new Date().toISOString(),
                displayName: user.displayName || email
            });
        }
        
        loginButton.style.background = 'linear-gradient(135deg, #2E8B57, #20B2AA)';
        loginButton.classList.add('success');
        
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
                errorMessage = 'Invalid email address.';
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
            default:
                errorMessage = error.message || 'Invalid email or password. Please try again.';
        }
        
        alert(errorMessage);
    }
});

// Forgot password handler
const forgotPasswordLink = document.querySelector('.forgot-password');
forgotPasswordLink.addEventListener('click', async (e) => {
    e.preventDefault();
    
    if (!auth || !window.sendPasswordResetEmail) {
        alert('Firebase is still initializing. Please wait a moment and try again.');
        return;
    }
    
    const email = document.getElementById('email').value;
    
    if (!email) {
        const emailInput = document.getElementById('email');
        emailInput.focus();
        alert('Please enter your email address first.');
        return;
    }
    
    try {
        await window.sendPasswordResetEmail(auth, email);
        alert('Password reset email sent! Please check your inbox.');
    } catch (error) {
        let errorMessage = 'Failed to send password reset email.';
        
        if (error.code === 'auth/user-not-found') {
            errorMessage = 'No account found with this email address.';
        } else if (error.code === 'auth/invalid-email') {
            errorMessage = 'Invalid email address.';
        } else if (error.message) {
            errorMessage = error.message;
        }
        
        alert(errorMessage);
    }
});

// Input focus handlers
const inputs = document.querySelectorAll('.input-group input');

// Social login button handlers
const socialButtons = document.querySelectorAll('.social-button');
socialButtons.forEach(button => {
    button.addEventListener('click', async () => {
        if (!auth || !window.signInWithPopup || !window.GoogleAuthProvider) {
            alert('Firebase is still initializing. Please wait a moment and try again.');
            return;
        }
        
        if (button.classList.contains('google')) {
            try {
                const provider = new window.GoogleAuthProvider();
                const rememberMe = document.getElementById('rememberMe').checked;
                
                // Set persistence
                if (rememberMe) {
                    await window.setPersistence(auth, window.browserLocalPersistence);
                } else {
                    await window.setPersistence(auth, window.browserSessionPersistence);
                }
                
                const result = await window.signInWithPopup(auth, provider);
                const user = result.user;
                
                // Save user data to database
                if (window.ref && window.set) {
                    const userRef = window.ref(database, 'users/' + user.uid);
                    await window.set(userRef, {
                        email: user.email,
                        displayName: user.displayName,
                        photoURL: user.photoURL,
                        lastLogin: new Date().toISOString(),
                        provider: 'google'
                    });
                }
                
                // Redirect to dashboard
                window.location.href = 'dashboard.html';
                
            } catch (error) {
                let errorMessage = 'Google sign-in failed. Please try again.';
                
                if (error.code === 'auth/popup-closed-by-user') {
                    errorMessage = 'Sign-in popup was closed.';
                } else if (error.code === 'auth/popup-blocked') {
                    errorMessage = 'Popup was blocked by your browser. Please allow popups and try again.';
                } else if (error.message) {
                    errorMessage = error.message;
                }
                
                alert(errorMessage);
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
});

