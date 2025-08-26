// Global variables
let currentSection = 'dashboard';
let currentCustomer = null;
let otpTimer = null;
let settings = {};

// API Base URL
const API_BASE = '/api';

// Initialize the application
document.addEventListener('DOMContentLoaded', function() {
    // Hide loading screen
    setTimeout(() => {
        document.getElementById('loading-screen').classList.add('hidden');
    }, 1000);
    
    // Initialize time display
    updateTime();
    setInterval(updateTime, 1000);
    
    // Initialize navigation
    initializeNavigation();
    
    // Initialize event listeners
    initializeEventListeners();
    
    // Load initial data
    loadDashboardData();
    loadSettings();
    checkSMSStatus();
    
    // Load first section
    switchSection('dashboard');
});

// Time functions
function updateTime() {
    const now = new Date();
    const timeString = now.toLocaleString('en-IN', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    });
    document.getElementById('time-display').textContent = timeString;
}

// SMS Status functions
async function checkSMSStatus() {
    try {
        const status = await apiCall('/sms/status');
        updateSMSStatusDisplay(status);
    } catch (error) {
        console.error('Failed to check SMS status:', error);
        updateSMSStatusDisplay({ active_service: 'Error' });
    }
}

function updateSMSStatusDisplay(status) {
    const statusDot = document.getElementById('sms-status-dot');
    const statusText = document.getElementById('sms-status-text');
    
    if (status.twilio && status.twilio.configured) {
        statusDot.className = 'status-dot active';
        statusText.textContent = `SMS: ${status.active_service}`;
    } else if (status.msg91 && status.msg91.configured) {
        statusDot.className = 'status-dot warning';
        statusText.textContent = `SMS: ${status.active_service}`;
    } else {
        statusDot.className = 'status-dot inactive';
        statusText.textContent = 'SMS: Dev Mode';
    }
}

// Navigation functions
function initializeNavigation() {
    const navItems = document.querySelectorAll('.nav-item');
    navItems.forEach(item => {
        item.addEventListener('click', () => {
            const section = item.dataset.section;
            switchSection(section);
        });
    });
}

function switchSection(sectionName) {
    // Update navigation
    document.querySelectorAll('.nav-item').forEach(item => {
        item.classList.remove('active');
    });
    document.querySelector(`[data-section="${sectionName}"]`).classList.add('active');
    
    // Update content
    document.querySelectorAll('.content-section').forEach(section => {
        section.classList.remove('active');
    });
    document.getElementById(`${sectionName}-section`).classList.add('active');
    
    currentSection = sectionName;
    
    // Load section-specific data
    loadSectionData(sectionName);
}

function loadSectionData(sectionName) {
    switch(sectionName) {
        case 'dashboard':
            loadDashboardData();
            break;
        case 'customers':
            loadCustomers();
            break;
        case 'transactions':
            loadTransactions();
            break;
        case 'reports':
            loadReports();
            break;
        case 'settings':
            loadSettings();
            break;
        case 'sms-logs':
            loadSMSLogs();
            break;
        default:
            break;
    }
}

// Event listeners
function initializeEventListeners() {
    // Customer search in billing with autocomplete
    document.getElementById('search-customer').addEventListener('click', searchCustomer);
    document.getElementById('customer-mobile').addEventListener('input', handleMobileInput);
    document.getElementById('customer-mobile').addEventListener('keypress', (e) => {
        if (e.key === 'Enter') searchCustomer();
    });
    
    // Customer creation
    document.getElementById('create-customer').addEventListener('click', createCustomerFromBilling);
    
    // Payment method change
    document.querySelectorAll('input[name="payment-method"]').forEach(radio => {
        radio.addEventListener('change', handlePaymentMethodChange);
    });
    
    // Transaction amount change
    document.getElementById('transaction-amount').addEventListener('input', updateTransactionSummary);
    document.getElementById('points-to-use').addEventListener('input', updateTransactionSummary);
    
    // Process transaction
    document.getElementById('process-transaction').addEventListener('click', processTransaction);
    
    // Customer search
    document.getElementById('customer-search').addEventListener('input', debounce(searchCustomers, 300));
    document.getElementById('clear-search').addEventListener('click', clearCustomerSearch);
    
    // Transaction filters
    document.getElementById('filter-mobile').addEventListener('input', debounce(applyTransactionFilters, 300));
    
    // Customer portal
    document.getElementById('check-balance').addEventListener('click', checkCustomerBalance);
    document.getElementById('portal-mobile').addEventListener('keypress', (e) => {
        if (e.key === 'Enter') checkCustomerBalance();
    });
    
    // OTP verification
    document.getElementById('verify-otp').addEventListener('click', verifyOTP);
    document.getElementById('resend-otp').addEventListener('click', resendOTP);
    
    // Add customer form
    document.getElementById('add-customer-form').addEventListener('submit', addCustomer);
    
    // Edit customer form
    document.getElementById('edit-customer-form').addEventListener('submit', editCustomer);
    
    // Settings save
    document.getElementById('admin-password').addEventListener('keypress', (e) => {
        if (e.key === 'Enter') saveSettings();
    });
}

// Mobile input handler with autocomplete
function handleMobileInput(e) {
    const mobile = e.target.value.trim();
    
    // Only show autocomplete if we have at least 1 digit
    if (mobile.length >= 1 && /^\d+$/.test(mobile)) {
        showMobileAutocomplete(mobile);
    } else {
        hideMobileAutocomplete();
    }
}

async function showMobileAutocomplete(mobile) {
    try {
        const customers = await apiCall(`/customers?search=${mobile}&autocomplete=true`);
        
        if (customers.length > 0) {
            displayMobileAutocomplete(customers);
        } else {
            hideMobileAutocomplete();
        }
    } catch (error) {
        hideMobileAutocomplete();
    }
}

function displayMobileAutocomplete(customers) {
    // Remove existing autocomplete
    hideMobileAutocomplete();
    
    const inputGroup = document.getElementById('customer-mobile').parentElement;
    const autocompleteDiv = document.createElement('div');
    autocompleteDiv.className = 'mobile-autocomplete';
    autocompleteDiv.id = 'mobile-autocomplete';
    
    autocompleteDiv.innerHTML = customers.map(customer => `
        <div class="autocomplete-item" onclick="selectCustomerFromAutocomplete('${customer.mobile}', '${customer.name}', ${customer.points})">
            <div class="autocomplete-mobile">${customer.mobile}</div>
            <div class="autocomplete-details">
                <span class="autocomplete-name">${customer.name}</span>
                <span class="autocomplete-points">${customer.points} points</span>
            </div>
        </div>
    `).join('');
    
    inputGroup.appendChild(autocompleteDiv);
}

function hideMobileAutocomplete() {
    const existing = document.getElementById('mobile-autocomplete');
    if (existing) {
        existing.remove();
    }
}

function selectCustomerFromAutocomplete(mobile, name, points) {
    document.getElementById('customer-mobile').value = mobile;
    hideMobileAutocomplete();
    
    // Automatically search for the customer
    searchCustomer();
}

// Utility functions
function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

function formatCurrency(amount) {
    return new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR'
    }).format(amount);
}

function formatDate(dateString) {
    return new Date(dateString).toLocaleDateString('en-IN', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

function showNotification(message, type = 'info') {
    const notification = document.createElement('div');
    notification.className = `notification ${type}`;
    notification.textContent = message;
    
    document.getElementById('notifications').appendChild(notification);
    
    setTimeout(() => {
        notification.remove();
    }, 5000);
}

// API functions
async function apiCall(endpoint, options = {}) {
    try {
        const response = await fetch(`${API_BASE}${endpoint}`, {
            headers: {
                'Content-Type': 'application/json',
                ...options.headers
            },
            ...options
        });
        
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        
        return await response.json();
    } catch (error) {
        console.error('API call failed:', error);
        showNotification('Network error. Please try again.', 'error');
        throw error;
    }
}

// Dashboard functions
async function loadDashboardData() {
    try {
        const data = await apiCall('/dashboard/stats');
        
        // Update stats
        document.getElementById('today-sales').textContent = formatCurrency(data.today_sales);
        document.getElementById('today-transactions').textContent = data.today_transactions;
        document.getElementById('total-customers').textContent = data.total_customers;
        document.getElementById('points-issued').textContent = data.points_issued;
        document.getElementById('points-redeemed').textContent = data.points_redeemed;
        
        // Update SMS stats
        if (data.sms_stats) {
            document.getElementById('sms-sent-today').textContent = data.sms_stats.total_sms;
            const successRate = data.sms_stats.total_sms > 0 
                ? Math.round((data.sms_stats.successful_sms / data.sms_stats.total_sms) * 100)
                : 100;
            document.getElementById('sms-success-rate').textContent = `${successRate}%`;
        }
        
        // Update recent transactions
        updateRecentTransactions(data.recent_transactions);
        
    } catch (error) {
        console.error('Failed to load dashboard data:', error);
    }
}

function updateRecentTransactions(transactions) {
    const container = document.getElementById('recent-transactions');
    
    if (transactions.length === 0) {
        container.innerHTML = '<p class="text-center text-gray-500">No transactions yet</p>';
        return;
    }
    
    container.innerHTML = transactions.map(transaction => `
        <div class="transaction-item">
            <div class="transaction-info">
                <div class="transaction-customer">${transaction.name}</div>
                <div class="transaction-details">
                    <span>${transaction.mobile}</span>
                    <span>${transaction.payment_method}</span>
                    <span>${formatDate(transaction.created_at)}</span>
                </div>
            </div>
            <div class="transaction-amount">${formatCurrency(transaction.amount)}</div>
        </div>
    `).join('');
}

function refreshDashboard() {
    loadDashboardData();
    checkSMSStatus();
    showNotification('Dashboard refreshed', 'success');
}

// Customer functions
async function searchCustomer() {
    const mobile = document.getElementById('customer-mobile').value.trim();
    
    if (!mobile) {
        showNotification('Please enter a mobile number', 'warning');
        return;
    }
    
    if (mobile.length !== 10) {
        showNotification('Mobile number must be 10 digits', 'warning');
        return;
    }
    
    // Hide autocomplete when searching
    hideMobileAutocomplete();
    
    try {
        const customer = await apiCall(`/customers?mobile=${mobile}`);
        displayCustomerInfo(customer);
    } catch (error) {
        // Customer not found, show registration form
        showNewCustomerForm(mobile);
    }
}

function displayCustomerInfo(customer) {
    currentCustomer = customer;
    
    document.getElementById('customer-name').textContent = customer.name;
    document.getElementById('customer-mobile-display').textContent = `Mobile: +91 ${customer.mobile}`;
    document.getElementById('customer-points').textContent = customer.points;
    
    document.getElementById('customer-info').style.display = 'block';
    document.getElementById('new-customer-form').style.display = 'none';
    
    updateTransactionSummary();
}

function showNewCustomerForm(mobile) {
    document.getElementById('new-customer-form').style.display = 'block';
    document.getElementById('customer-info').style.display = 'none';
    document.getElementById('new-customer-name').value = '';
    document.getElementById('new-customer-email').value = '';
    currentCustomer = null;
}

async function createCustomerFromBilling() {
    const mobile = document.getElementById('customer-mobile').value.trim();
    const name = document.getElementById('new-customer-name').value.trim();
    const email = document.getElementById('new-customer-email').value.trim();
    
    // Name is now optional - will use mobile number if not provided
    const customerData = {
        mobile,
        email
    };
    
    if (name) {
        customerData.name = name;
    }
    
    try {
        const customer = await apiCall('/customers', {
            method: 'POST',
            body: JSON.stringify(customerData)
        });
        
        displayCustomerInfo(customer);
        showNotification('Customer created successfully', 'success');
        
    } catch (error) {
        showNotification('Failed to create customer', 'error');
    }
}

async function loadCustomers(search = '') {
    try {
        const customers = await apiCall(`/customers?search=${search}`);
        displayCustomers(customers);
    } catch (error) {
        console.error('Failed to load customers:', error);
    }
}

function displayCustomers(customers) {
    const container = document.getElementById('customers-grid');
    
    if (customers.length === 0) {
        container.innerHTML = '<p class="text-center text-gray-500">No customers found</p>';
        return;
    }
    
    container.innerHTML = customers.map(customer => `
        <div class="customer-card">
            <div class="customer-card-header">
                <div class="customer-card-avatar">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
                        <circle cx="12" cy="7" r="4"/>
                    </svg>
                </div>
                <div class="customer-card-info">
                    <h4>${customer.name}</h4>
                    <p>+91 ${customer.mobile}</p>
                </div>
            </div>
            <div class="customer-card-body">
                <div class="customer-stats">
                    <div class="customer-stat">
                        <div class="customer-stat-value">${customer.points}</div>
                        <div class="customer-stat-label">Points</div>
                    </div>
                    <div class="customer-stat">
                        <div class="customer-stat-value">${customer.status}</div>
                        <div class="customer-stat-label">Status</div>
                    </div>
                </div>
                <div class="customer-actions">
                    <button class="btn btn-primary" onclick="editCustomer(${customer.id})">Edit</button>
                    <button class="btn btn-secondary" onclick="managePoints(${customer.id}, ${customer.points})">Points</button>
                </div>
            </div>
        </div>
    `).join('');
}

function searchCustomers() {
    const search = document.getElementById('customer-search').value.trim();
    loadCustomers(search);
}

function clearCustomerSearch() {
    document.getElementById('customer-search').value = '';
    loadCustomers();
}

// Payment and Transaction functions
function handlePaymentMethodChange(e) {
    const paymentMethod = e.target.value;
    const pointsSection = document.getElementById('points-section');
    
    if (paymentMethod === 'points') {
        pointsSection.style.display = 'block';
        document.getElementById('points-to-use').max = currentCustomer ? currentCustomer.points : 0;
    } else {
        pointsSection.style.display = 'none';
        document.getElementById('points-to-use').value = '';
    }
    
    updateTransactionSummary();
}

function updateTransactionSummary() {
    const amount = parseFloat(document.getElementById('transaction-amount').value) || 0;
    const pointsToUse = parseInt(document.getElementById('points-to-use').value) || 0;
    const paymentMethod = document.querySelector('input[name="payment-method"]:checked').value;
    
    let pointsEarned = 0;
    let finalAmount = amount;
    
    // Calculate points earned with new rules
    if (paymentMethod === 'cash' || paymentMethod === 'card') {
        const pointsPerRupee = parseFloat(settings.points_per_rupee) || 0.02;
        const minPurchase = parseFloat(settings.minimum_purchase_for_points) || 50;
        
        // Only earn points if amount >= minimum purchase
        if (amount >= minPurchase) {
            pointsEarned = Math.floor(amount * pointsPerRupee);
        }
    }
    
    // Calculate final amount after points redemption
    if (paymentMethod === 'points') {
        const rupeesPerPoint = parseFloat(settings.rupees_per_point) || 50;
        const pointValue = pointsToUse / rupeesPerPoint;
        finalAmount = Math.max(0, amount - pointValue);
    }
    
    // Update summary display
    document.getElementById('summary-amount').textContent = formatCurrency(amount);
    document.getElementById('summary-points-used').textContent = pointsToUse;
    document.getElementById('summary-points-earned').textContent = pointsEarned;
    document.getElementById('summary-final-amount').textContent = formatCurrency(finalAmount);
    
    // Show minimum purchase warning if applicable
    const minPurchase = parseFloat(settings.minimum_purchase_for_points) || 50;
    if (amount > 0 && amount < minPurchase && (paymentMethod === 'cash' || paymentMethod === 'card')) {
        showNotification(`Minimum purchase of ₹${minPurchase} required to earn points`, 'warning');
    }
}

async function processTransaction() {
    if (!currentCustomer) {
        showNotification('Please select a customer first', 'warning');
        return;
    }
    
    const amount = parseFloat(document.getElementById('transaction-amount').value);
    const pointsToUse = parseInt(document.getElementById('points-to-use').value) || 0;
    const paymentMethod = document.querySelector('input[name="payment-method"]:checked').value;
    const notes = document.getElementById('transaction-notes').value.trim();
    
    if (!amount || amount <= 0) {
        showNotification('Please enter a valid amount', 'warning');
        return;
    }
    
    if (paymentMethod === 'points' && pointsToUse > currentCustomer.points) {
        showNotification('Insufficient points', 'warning');
        return;
    }
    
    // If using points, require OTP verification
    if (paymentMethod === 'points' && pointsToUse > 0) {
        await sendOTP(currentCustomer.mobile);
        showOtpModal();
        return;
    }
    
    // Process transaction directly
    await submitTransaction(amount, pointsToUse, paymentMethod, notes);
}

async function submitTransaction(amount, pointsToUse, paymentMethod, notes) {
    try {
        const transaction = await apiCall('/transactions', {
            method: 'POST',
            body: JSON.stringify({
                customer_id: currentCustomer.id,
                amount,
                points_used: pointsToUse,
                payment_method: paymentMethod,
                notes
            })
        });
        
        showNotification('Transaction processed successfully', 'success');
        showReceipt(transaction);
        resetBillingForm();
        
    } catch (error) {
        showNotification('Failed to process transaction', 'error');
    }
}

function resetBillingForm() {
    document.getElementById('customer-mobile').value = '';
    document.getElementById('transaction-amount').value = '';
    document.getElementById('points-to-use').value = '';
    document.getElementById('transaction-notes').value = '';
    document.getElementById('customer-info').style.display = 'none';
    document.getElementById('new-customer-form').style.display = 'none';
    document.querySelector('input[name="payment-method"][value="cash"]').checked = true;
    document.getElementById('points-section').style.display = 'none';
    currentCustomer = null;
    hideMobileAutocomplete();
    updateTransactionSummary();
}

// OTP functions
async function sendOTP(mobile) {
    try {
        await apiCall('/otp/send', {
            method: 'POST',
            body: JSON.stringify({ mobile })
        });
        
        showNotification('OTP sent successfully', 'success');
        
    } catch (error) {
        showNotification('Failed to send OTP', 'error');
        throw error;
    }
}

async function verifyOTP() {
    const otp = document.getElementById('otp-input').value.trim();
    
    if (!otp || otp.length !== 6) {
        showNotification('Please enter a valid 6-digit OTP', 'warning');
        return;
    }
    
    try {
        await apiCall('/otp/verify', {
            method: 'POST',
            body: JSON.stringify({
                mobile: currentCustomer.mobile,
                otp
            })
        });
        
        closeOtpModal();
        
        // Process the transaction
        const amount = parseFloat(document.getElementById('transaction-amount').value);
        const pointsToUse = parseInt(document.getElementById('points-to-use').value) || 0;
        const paymentMethod = document.querySelector('input[name="payment-method"]:checked').value;
        const notes = document.getElementById('transaction-notes').value.trim();
        
        await submitTransaction(amount, pointsToUse, paymentMethod, notes);
        
    } catch (error) {
        showNotification('Invalid OTP', 'error');
    }
}

async function resendOTP() {
    try {
        await sendOTP(currentCustomer.mobile);
        startOtpTimer();
    } catch (error) {
        // Error already handled in sendOTP
    }
}

function showOtpModal() {
    document.getElementById('otp-modal').classList.add('active');
    document.getElementById('otp-input').value = '';
    startOtpTimer();
}

function closeOtpModal() {
    document.getElementById('otp-modal').classList.remove('active');
    stopOtpTimer();
}

function startOtpTimer() {
    let timeLeft = 120; // 2 minutes in seconds
    const timerElement = document.getElementById('otp-timer');
    
    stopOtpTimer(); // Clear any existing timer
    
    otpTimer = setInterval(() => {
        const minutes = Math.floor(timeLeft / 60);
        const seconds = timeLeft % 60;
        timerElement.textContent = `${minutes}:${seconds.toString().padStart(2, '0')}`;
        
        if (timeLeft <= 0) {
            stopOtpTimer();
            timerElement.textContent = 'Expired';
        }
        
        timeLeft--;
    }, 1000);
}

function stopOtpTimer() {
    if (otpTimer) {
        clearInterval(otpTimer);
        otpTimer = null;
    }
}

// Transaction History functions
async function loadTransactions() {
    try {
        const transactions = await apiCall('/transactions');
        displayTransactions(transactions);
    } catch (error) {
        console.error('Failed to load transactions:', error);
    }
}

function displayTransactions(transactions) {
    const tbody = document.getElementById('transactions-tbody');
    
    if (transactions.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" class="text-center text-gray-500">No transactions found</td></tr>';
        return;
    }
    
    tbody.innerHTML = transactions.map(transaction => `
        <tr>
            <td>#${transaction.id}</td>
            <td>
                <div><strong>${transaction.name}</strong></div>
                <div class="text-sm text-gray-500">+91 ${transaction.mobile}</div>
            </td>
            <td>${formatCurrency(transaction.amount)}</td>
            <td>
                <span class="payment-method ${transaction.payment_method}">
                    ${transaction.payment_method.charAt(0).toUpperCase() + transaction.payment_method.slice(1)}
                </span>
            </td>
            <td>${transaction.points_used}</td>
            <td>${transaction.points_earned}</td>
            <td>${formatDate(transaction.created_at)}</td>
            <td>
                <div class="transaction-actions">
                    <button class="btn btn-secondary" onclick="viewTransaction(${transaction.id})">View</button>
                </div>
            </td>
        </tr>
    `).join('');
}

async function applyTransactionFilters() {
    const mobile = document.getElementById('filter-mobile').value.trim();
    const startDate = document.getElementById('filter-start-date').value;
    const endDate = document.getElementById('filter-end-date').value;
    const paymentMethod = document.getElementById('filter-payment-method').value;
    
    const params = new URLSearchParams();
    if (mobile) params.append('mobile', mobile);
    if (startDate) params.append('start_date', startDate);
    if (endDate) params.append('end_date', endDate);
    if (paymentMethod) params.append('payment_method', paymentMethod);
    
    try {
        const transactions = await apiCall(`/transactions?${params}`);
        displayTransactions(transactions);
    } catch (error) {
        console.error('Failed to filter transactions:', error);
    }
}

function clearTransactionFilters() {
    document.getElementById('filter-mobile').value = '';
    document.getElementById('filter-start-date').value = '';
    document.getElementById('filter-end-date').value = '';
    document.getElementById('filter-payment-method').value = '';
    loadTransactions();
}

async function exportTransactions() {
    const startDate = document.getElementById('filter-start-date').value;
    const endDate = document.getElementById('filter-end-date').value;
    
    const params = new URLSearchParams();
    if (startDate) params.append('start_date', startDate);
    if (endDate) params.append('end_date', endDate);
    
    try {
        const response = await fetch(`${API_BASE}/export/transactions?${params}`);
        const blob = await response.blob();
        
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `transactions_${new Date().toISOString().split('T')[0]}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
        
        showNotification('Transactions exported successfully', 'success');
        
    } catch (error) {
        showNotification('Failed to export transactions', 'error');
    }
}

// Customer portal functions
async function checkCustomerBalance() {
    const mobile = document.getElementById('portal-mobile').value.trim();
    
    if (!mobile) {
        showNotification('Please enter a mobile number', 'warning');
        return;
    }
    
    if (mobile.length !== 10) {
        showNotification('Mobile number must be 10 digits', 'warning');
        return;
    }
    
    try {
        const customer = await apiCall(`/customers?mobile=${mobile}`);
        
        document.getElementById('portal-customer-name').textContent = customer.name;
        document.getElementById('portal-points-balance').textContent = customer.points;
        
        // Calculate points worth based on redemption rate
        const rupeesPerPoint = parseFloat(settings.rupees_per_point) || 50;
        const pointsWorth = customer.points / rupeesPerPoint;
        document.getElementById('portal-points-worth').textContent = pointsWorth.toFixed(2);
        
        document.getElementById('balance-result').style.display = 'block';
        
    } catch (error) {
        showNotification('Customer not found', 'error');
        document.getElementById('balance-result').style.display = 'none';
    }
}

// Settings functions
async function loadSettings() {
    try {
        settings = await apiCall('/settings');
        
        document.getElementById('points-per-rupee').value = settings.points_per_rupee || 0.02;
        document.getElementById('rupees-per-point').value = settings.rupees_per_point || 50;
        document.getElementById('otp-expiry').value = settings.otp_expiry_minutes || 2;
        document.getElementById('store-name').value = settings.store_name || '';
        document.getElementById('store-address').value = settings.store_address || '';
        document.getElementById('store-phone').value = settings.store_phone || '';
        
        // Add minimum purchase setting
        if (document.getElementById('minimum-purchase')) {
            document.getElementById('minimum-purchase').value = settings.minimum_purchase_for_points || 50;
        }
        
    } catch (error) {
        console.error('Failed to load settings:', error);
    }
}

async function saveSettings() {
    const adminPassword = document.getElementById('admin-password').value.trim();
    
    if (!adminPassword) {
        showNotification('Please enter admin password', 'warning');
        return;
    }
    
    const settingsData = {
        admin_password: adminPassword,
        points_per_rupee: document.getElementById('points-per-rupee').value,
        rupees_per_point: document.getElementById('rupees-per-point').value,
        otp_expiry_minutes: document.getElementById('otp-expiry').value,
        store_name: document.getElementById('store-name').value,
        store_address: document.getElementById('store-address').value,
        store_phone: document.getElementById('store-phone').value
    };
    
    // Add minimum purchase if field exists
    if (document.getElementById('minimum-purchase')) {
        settingsData.minimum_purchase_for_points = document.getElementById('minimum-purchase').value;
    }
    
    try {
        await apiCall('/settings', {
            method: 'POST',
            body: JSON.stringify(settingsData)
        });
        
        showNotification('Settings saved successfully', 'success');
        document.getElementById('admin-password').value = '';
        
        // Reload settings
        await loadSettings();
        
    } catch (error) {
        showNotification('Failed to save settings. Check admin password.', 'error');
    }
}

// SMS Testing function
async function testSMS() {
    const mobile = document.getElementById('test-mobile').value.trim();
    const adminPassword = document.getElementById('test-admin-password').value.trim();
    
    if (!mobile) {
        showNotification('Please enter a mobile number', 'warning');
        return;
    }
    
    if (!adminPassword) {
        showNotification('Please enter admin password', 'warning');
        return;
    }
    
    if (mobile.length !== 10) {
        showNotification('Mobile number must be 10 digits', 'warning');
        return;
    }
    
    try {
        const result = await apiCall('/test/sms', {
            method: 'POST',
            body: JSON.stringify({
                mobile,
                admin_password: adminPassword
            })
        });
        
        if (result.success) {
            showNotification(`Test SMS sent successfully to ${mobile}. OTP: ${result.otp}`, 'success');
        } else {
            showNotification('Failed to send test SMS', 'error');
        }
        
        // Clear form
        document.getElementById('test-mobile').value = '';
        document.getElementById('test-admin-password').value = '';
        
    } catch (error) {
        showNotification('Failed to send test SMS. Check admin password.', 'error');
    }
}

// SMS Logs functions
async function loadSMSLogs() {
    try {
        const logs = await apiCall('/sms/logs');
        displaySMSLogs(logs);
    } catch (error) {
        console.error('Failed to load SMS logs:', error);
    }
}

function displaySMSLogs(logs) {
    const tbody = document.getElementById('sms-logs-tbody');
    
    if (logs.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="text-center text-gray-500">No SMS logs found</td></tr>';
        return;
    }
    
    tbody.innerHTML = logs.map(log => `
        <tr>
            <td>${formatDate(log.created_at)}</td>
            <td>+91 ${log.mobile}</td>
            <td>
                <span class="service-badge ${log.service}">
                    ${log.service.toUpperCase()}
                </span>
            </td>
            <td>
                <span class="status-badge ${log.status}">
                    ${log.status.charAt(0).toUpperCase() + log.status.slice(1)}
                </span>
            </td>
            <td class="message-cell">${log.message.substring(0, 50)}${log.message.length > 50 ? '...' : ''}</td>
            <td class="response-cell">
                ${log.response_data ? `<pre>${JSON.stringify(JSON.parse(log.response_data), null, 2).substring(0, 100)}...</pre>` : '-'}
            </td>
        </tr>
    `).join('');
}

function refreshSMSLogs() {
    loadSMSLogs();
    showNotification('SMS logs refreshed', 'success');
}

// Reports functions
async function loadReports() {
    await generateSalesReport();
    await generateCustomerReport();
}

async function generateSalesReport() {
    const startDate = document.getElementById('sales-start-date').value;
    const endDate = document.getElementById('sales-end-date').value;
    
    const params = new URLSearchParams();
    if (startDate) params.append('start_date', startDate);
    if (endDate) params.append('end_date', endDate);
    
    try {
        const salesData = await apiCall(`/reports/sales?${params}`);
        displaySalesReport(salesData);
    } catch (error) {
        console.error('Failed to generate sales report:', error);
    }
}

function displaySalesReport(salesData) {
    let totalSales = 0;
    let totalTransactions = 0;
    
    salesData.forEach(day => {
        totalSales += day.total_sales;
        totalTransactions += day.transactions;
    });
    
    const avgTransaction = totalTransactions > 0 ? totalSales / totalTransactions : 0;
    
    document.getElementById('total-sales').textContent = formatCurrency(totalSales);
    document.getElementById('total-transactions').textContent = totalTransactions;
    document.getElementById('avg-transaction').textContent = formatCurrency(avgTransaction);
    
    // Here you would typically create a chart
    // For now, we'll just show the summary
}

async function generateCustomerReport() {
    try {
        const customerData = await apiCall('/reports/customers');
        displayCustomerReport(customerData);
    } catch (error) {
        console.error('Failed to generate customer report:', error);
    }
}

function displayCustomerReport(customerData) {
    // Top customers
    const topCustomersContainer = document.getElementById('top-customers');
    topCustomersContainer.innerHTML = customerData.top_customers.map(customer => `
        <div class="top-customer">
            <div class="top-customer-info">
                <strong>${customer.name}</strong><br>
                <small>+91 ${customer.mobile}</small>
            </div>
            <div class="top-customer-spent">${formatCurrency(customer.total_spent)}</div>
        </div>
    `).join('');
    
    // Status distribution
    const statusContainer = document.getElementById('status-distribution');
    statusContainer.innerHTML = customerData.status_distribution.map(status => `
        <div class="status-item">
            <span>${status.status}</span>
            <span class="status-badge ${status.status}">${status.count}</span>
        </div>
    `).join('');
}

// Modal functions
function showAddCustomerModal() {
    document.getElementById('add-customer-modal').classList.add('active');
}

function closeAddCustomerModal() {
    document.getElementById('add-customer-modal').classList.remove('active');
    document.getElementById('add-customer-form').reset();
}

async function addCustomer(e) {
    e.preventDefault();
    
    const customerData = {
        mobile: document.getElementById('modal-customer-mobile').value.trim(),
        email: document.getElementById('modal-customer-email').value.trim(),
        points: parseInt(document.getElementById('modal-customer-points').value) || 0
    };
    
    // Name is optional now
    const name = document.getElementById('modal-customer-name').value.trim();
    if (name) {
        customerData.name = name;
    }
    
    if (!customerData.mobile) {
        showNotification('Please enter mobile number', 'warning');
        return;
    }
    
    if (customerData.mobile.length !== 10) {
        showNotification('Mobile number must be 10 digits', 'warning');
        return;
    }
    
    try {
        await apiCall('/customers', {
            method: 'POST',
            body: JSON.stringify(customerData)
        });
        
        showNotification('Customer added successfully', 'success');
        closeAddCustomerModal();
        loadCustomers();
        
    } catch (error) {
        showNotification('Failed to add customer', 'error');
    }
}

function editCustomer(customerId) {
    // This would open the edit modal and populate with customer data
    // For now, we'll just show a placeholder
    showNotification('Edit customer functionality would be implemented here', 'info');
}

function managePoints(customerId, currentPoints) {
    // This would open the points management modal
    // For now, we'll just show a placeholder
    showNotification('Points management functionality would be implemented here', 'info');
}

// Receipt functions
function showReceipt(transaction) {
    const receiptContent = `
        <div class="receipt-header">
            <h2>${settings.store_name || 'SRI SAI MEDICALS'}</h2>
            <p>${settings.store_address || 'Your Address Here'}</p>
            <p>Phone: ${settings.store_phone || '9030108603'}</p>
        </div>
        
        <div class="receipt-details">
            <div class="receipt-row">
                <span>Transaction ID:</span>
                <span>#${transaction.id}</span>
            </div>
            <div class="receipt-row">
                <span>Customer:</span>
                <span>${transaction.name}</span>
            </div>
            <div class="receipt-row">
                <span>Mobile:</span>
                <span>+91 ${transaction.mobile}</span>
            </div>
            <div class="receipt-row">
                <span>Date:</span>
                <span>${formatDate(transaction.created_at)}</span>
            </div>
            <div class="receipt-row">
                <span>Payment Method:</span>
                <span>${transaction.payment_method.charAt(0).toUpperCase() + transaction.payment_method.slice(1)}</span>
            </div>
            <div class="receipt-row">
                <span>Amount:</span>
                <span>${formatCurrency(transaction.amount)}</span>
            </div>
            <div class="receipt-row">
                <span>Points Used:</span>
                <span>${transaction.points_used}</span>
            </div>
            <div class="receipt-row">
                <span>Points Earned:</span>
                <span>${transaction.points_earned}</span>
            </div>
            <div class="receipt-row total">
                <span>Total Paid:</span>
                <span>${formatCurrency(transaction.amount - (transaction.points_used / (parseFloat(settings.rupees_per_point) || 50)))}</span>
            </div>
        </div>
        
        <div class="receipt-footer">
            <p>Thank you for your visit!</p>
            <p>Points Balance: ${currentCustomer.points + transaction.points_earned - transaction.points_used}</p>
            <p>Earn points: ₹1 = ${settings.points_per_rupee || 0.02} points (Min. purchase: ₹${settings.minimum_purchase_for_points || 50})</p>
        </div>
    `;
    
    document.getElementById('receipt-content').innerHTML = receiptContent;
    document.getElementById('receipt-modal').classList.add('active');
}

function closeReceiptModal() {
    document.getElementById('receipt-modal').classList.remove('active');
}

function printReceipt() {
    window.print();
}

// Initialize date inputs with today's date
document.addEventListener('DOMContentLoaded', function() {
    const today = new Date().toISOString().split('T')[0];
    document.getElementById('sales-start-date').value = today;
    document.getElementById('sales-end-date').value = today;
});