# Medicine Rewards Management System

A comprehensive full-stack application for managing pharmacy billing, customer rewards, and loyalty programs with SMS OTP verification.

## Features

- **Dashboard**: Real-time sales metrics and customer analytics
- **Billing System**: Customer search, payment processing, and OTP verification
- **Customer Management**: Add/edit customers with admin-protected points management
- **Transaction History**: Complete audit trail with filtering and CSV export
- **Reports & Analytics**: Sales reports and customer segmentation
- **Settings**: Reward program configuration and admin controls
- **Customer Portal**: Self-service balance checking

## Tech Stack

- **Frontend**: Pure HTML, CSS, JavaScript (2000+ lines)
- **Backend**: Python Flask REST API
- **Database**: SQLite
- **SMS**: Twilio for OTP verification
- **Design**: Responsive, modern UI with smooth animations

## Setup Instructions

### 1. Prerequisites

- Python 3.7+
- Twilio account (for SMS OTP)

### 2. Installation

```bash
# Clone the repository
git clone <repository-url>
cd medicine-rewards-system

# Install Python dependencies
pip install -r requirements.txt

# Create environment file
cp .env.example .env
```

### 3. Configure Twilio (Required for OTP)

1. Sign up at [Twilio Console](https://console.twilio.com/)
2. Get your Account SID and Auth Token
3. Purchase a phone number or use trial number
4. Update your `.env` file:

```env
TWILIO_ACCOUNT_SID=your_account_sid_here
TWILIO_AUTH_TOKEN=your_auth_token_here
TWILIO_PHONE_NUMBER=+1234567890
```

### 4. Run the Application

```bash
# Start the Flask server
python backend/app.py
```

The application will be available at `http://localhost:5000`

## Twilio Setup Guide

### Step 1: Create Twilio Account
1. Go to [Twilio](https://www.twilio.com/try-twilio)
2. Sign up for a free account
3. Verify your email and phone number

### Step 2: Get Credentials
1. Go to [Twilio Console](https://console.twilio.com/)
2. Find your **Account SID** and **Auth Token** on the dashboard
3. Copy these values to your `.env` file

### Step 3: Get Phone Number
1. In Twilio Console, go to **Phone Numbers** > **Manage** > **Buy a number**
2. Choose a number (free trial gives you one number)
3. Copy the number to your `.env` file (include country code, e.g., +1234567890)

### Step 4: Configure Messaging
1. Go to **Messaging** > **Settings** > **WhatsApp sandbox** (optional)
2. For SMS, no additional configuration needed
3. Note: Trial accounts can only send to verified numbers

## Troubleshooting OTP Issues

### 1. Check Twilio Configuration
```bash
# The app will log Twilio status on startup
# Look for these messages in the console:
# "Twilio client initialized successfully"
# "Twilio phone number: +1234567890"
```

### 2. Verify Phone Number Format
- Indian numbers: +919876543210
- US numbers: +11234567890
- The app automatically formats Indian 10-digit numbers

### 3. Check Twilio Account Status
- Ensure your Twilio account is active
- Check if you have sufficient credits
- Verify the phone number is not blocked

### 4. Development Mode
If Twilio is not configured, OTPs will be logged to the console:
```
🔐 OTP for 9876543210: 123456 (Twilio not configured)
```

## API Endpoints

### Authentication
- `POST /api/otp/send` - Send OTP to mobile number
- `POST /api/otp/verify` - Verify OTP code

### Customers
- `GET /api/customers` - Get all customers or search
- `POST /api/customers` - Create new customer
- `PUT /api/customers/{id}` - Update customer
- `POST /api/customers/{id}/points` - Modify customer points

### Transactions
- `GET /api/transactions` - Get transaction history
- `POST /api/transactions` - Create new transaction
- `GET /api/export/transactions` - Export transactions to CSV

### Reports
- `GET /api/dashboard/stats` - Dashboard statistics
- `GET /api/reports/sales` - Sales report
- `GET /api/reports/customers` - Customer analytics

### Settings
- `GET /api/settings` - Get system settings
- `POST /api/settings` - Update settings (admin protected)

## Admin Features

### Admin Password
Default admin password: `reddyAbhinav@143`

### Protected Operations
- Adding customer points
- Modifying system settings
- Accessing sensitive reports

## Database Schema

### Customers Table
- `id` - Primary key
- `mobile` - Unique mobile number
- `name` - Customer name
- `email` - Email address (optional)
- `points` - Current loyalty points
- `status` - Account status (active/inactive)
- `created_at` - Registration date
- `updated_at` - Last modification date

### Transactions Table
- `id` - Primary key
- `customer_id` - Foreign key to customers
- `transaction_type` - Type of transaction
- `amount` - Transaction amount
- `points_used` - Points redeemed
- `points_earned` - Points earned
- `payment_method` - Payment method (cash/card/points)
- `notes` - Additional notes
- `created_at` - Transaction date

### Settings Table
- `id` - Primary key
- `key` - Setting name
- `value` - Setting value
- `updated_at` - Last modification date

## Security Features

- Admin password protection for sensitive operations
- OTP verification for points redemption
- Input validation and sanitization
- SQL injection prevention
- CORS configuration for API security

## Production Deployment

### Environment Variables
```env
FLASK_ENV=production
FLASK_SECRET_KEY=your-production-secret-key
TWILIO_ACCOUNT_SID=your-production-account-sid
TWILIO_AUTH_TOKEN=your-production-auth-token
TWILIO_PHONE_NUMBER=your-production-phone-number
DATABASE_PATH=database/pharmacy.db
ADMIN_PASSWORD=your-secure-admin-password
```

### Recommended Production Setup
1. Use a production WSGI server (Gunicorn, uWSGI)
2. Set up reverse proxy (Nginx)
3. Use environment-specific database
4. Enable HTTPS
5. Set up monitoring and logging
6. Configure backup strategy

## License

This project is licensed under the MIT License.