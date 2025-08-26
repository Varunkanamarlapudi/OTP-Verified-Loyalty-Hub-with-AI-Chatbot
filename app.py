from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
import sqlite3
import os
from datetime import datetime, timedelta
import random
import string
from twilio.rest import Client
from twilio.base.exceptions import TwilioException
from dotenv import load_dotenv
import json
import csv
from io import StringIO
import logging
import sys
from msg91_client import MSG91Client

# Configure logging with both file and console output
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s',
    handlers=[
        logging.FileHandler('app.log'),
        logging.StreamHandler(sys.stdout)
    ]
)
logger = logging.getLogger(__name__)

load_dotenv()

app = Flask(__name__, static_folder='frontend', static_url_path='')
CORS(app)

app.config['SECRET_KEY'] = os.getenv('FLASK_SECRET_KEY', 'fallback-secret-key')

# Twilio Configuration
TWILIO_ACCOUNT_SID = os.getenv('TWILIO_ACCOUNT_SID')
TWILIO_AUTH_TOKEN = os.getenv('TWILIO_AUTH_TOKEN')
TWILIO_PHONE_NUMBER = os.getenv('TWILIO_PHONE_NUMBER')

# MSG91 Configuration
MSG91_AUTH_KEY = os.getenv('MSG91_AUTH_KEY')
MSG91_TEMPLATE_ID = os.getenv('MSG91_TEMPLATE_ID')

# Initialize SMS clients
twilio_client = None
msg91_client = None

# Initialize Twilio client
if TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN and TWILIO_PHONE_NUMBER:
    try:
        twilio_client = Client(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN)
        # Test the client by fetching account info
        account = twilio_client.api.accounts(TWILIO_ACCOUNT_SID).fetch()
        logger.info(f"✅ Twilio client initialized successfully. Account: {account.friendly_name}")
        print(f"✅ Twilio client initialized successfully. Account: {account.friendly_name}")
    except Exception as e:
        logger.error(f"❌ Failed to initialize Twilio client: {e}")
        print(f"❌ Failed to initialize Twilio client: {e}")
        twilio_client = None

# Initialize MSG91 client
if MSG91_AUTH_KEY:
    try:
        msg91_client = MSG91Client(MSG91_AUTH_KEY, MSG91_TEMPLATE_ID)
        logger.info("✅ MSG91 client initialized successfully")
        print("✅ MSG91 client initialized successfully")
    except Exception as e:
        logger.error(f"❌ Failed to initialize MSG91 client: {e}")
        print(f"❌ Failed to initialize MSG91 client: {e}")
        msg91_client = None

if not twilio_client and not msg91_client:
    logger.warning("⚠️ No SMS service configured. OTPs will be logged instead of sent via SMS.")
    print("⚠️ No SMS service configured. OTPs will be logged instead of sent via SMS.")

DATABASE_PATH = os.getenv('DATABASE_PATH', 'database/pharmacy.db')
ADMIN_PASSWORD = os.getenv('ADMIN_PASSWORD', 'reddyAbhinav@143')

# In-memory OTP storage (in production, use Redis or database)
active_otps = {}

def get_db_connection():
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    """Initialize database with required tables"""
    conn = get_db_connection()
    
    # Create customers table
    conn.execute('''
        CREATE TABLE IF NOT EXISTS customers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            mobile TEXT UNIQUE NOT NULL,
            name TEXT NOT NULL,
            email TEXT,
            points INTEGER DEFAULT 0,
            status TEXT DEFAULT 'active',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    
    # Create transactions table
    conn.execute('''
        CREATE TABLE IF NOT EXISTS transactions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            customer_id INTEGER,
            transaction_type TEXT NOT NULL,
            amount REAL NOT NULL,
            points_used INTEGER DEFAULT 0,
            points_earned INTEGER DEFAULT 0,
            payment_method TEXT NOT NULL,
            notes TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (customer_id) REFERENCES customers (id)
        )
    ''')
    
    # Create settings table
    conn.execute('''
        CREATE TABLE IF NOT EXISTS settings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            key TEXT UNIQUE NOT NULL,
            value TEXT NOT NULL,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    
    # Create SMS logs table
    conn.execute('''
        CREATE TABLE IF NOT EXISTS sms_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            mobile TEXT NOT NULL,
            message TEXT NOT NULL,
            service TEXT NOT NULL,
            status TEXT NOT NULL,
            response_data TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    
    # Insert default settings with new point calculation
    default_settings = [
        ('points_per_rupee', '0.02'),  # 1 rupee = 0.02 points
        ('rupees_per_point', '50'),    # 1 point = 50 rupees (for redemption)
        ('minimum_purchase_for_points', '50'),  # Minimum 50 rupees to earn points
        ('store_name', 'SRI SAI MEDICALS'),
        ('store_address', 'Your Store Address Here'),
        ('store_phone', '9030108603'),
        ('otp_expiry_minutes', '2')
    ]
    
    for key, value in default_settings:
        conn.execute('''
            INSERT OR IGNORE INTO settings (key, value)
            VALUES (?, ?)
        ''', (key, value))
    
    conn.commit()
    conn.close()

def generate_otp():
    """Generate a 6-digit OTP"""
    return ''.join(random.choices(string.digits, k=6))

def format_phone_number(mobile):
    """Format phone number for SMS services"""
    # Remove any non-digit characters
    mobile = ''.join(filter(str.isdigit, mobile))
    
    # If it's a 10-digit Indian number, add +91
    if len(mobile) == 10 and mobile.startswith(('6', '7', '8', '9')):
        return f"+91{mobile}"
    
    # If it already has country code but no +, add it
    if len(mobile) == 12 and mobile.startswith('91'):
        return f"+{mobile}"
    
    # If it already has +, return as is
    if mobile.startswith('+'):
        return mobile
    
    # Default: assume it's an Indian number
    return f"+91{mobile}"

def log_sms(mobile, message, service, status, response_data=None):
    """Log SMS attempt to database"""
    try:
        conn = get_db_connection()
        conn.execute('''
            INSERT INTO sms_logs (mobile, message, service, status, response_data)
            VALUES (?, ?, ?, ?, ?)
        ''', (mobile, message, service, status, json.dumps(response_data) if response_data else None))
        conn.commit()
        conn.close()
    except Exception as e:
        logger.error(f"Failed to log SMS: {e}")

def send_otp_sms(mobile, otp):
    """Send OTP via available SMS service (MSG91 preferred, then Twilio)"""
    
    # ALWAYS log the OTP for development/testing purposes
    print("=" * 60)
    print(f"🔐 OTP GENERATED FOR {mobile}")
    print(f"🔐 OTP CODE: {otp}")
    print(f"🔐 VALID FOR: 2 minutes")
    print("=" * 60)
    
    logger.info(f"🔐 OTP for {mobile}: {otp}")
    
    message = f"Your OTP for pharmacy transaction is: {otp}. Valid for 2 minutes. Do not share this code."
    
    # Try MSG91 first (better for Indian numbers)
    if msg91_client:
        try:
            if msg91_client.send_otp(mobile, otp):
                logger.info(f"✅ OTP sent successfully via MSG91 to {mobile}")
                print(f"✅ OTP sent successfully via MSG91 to {mobile}")
                log_sms(mobile, message, 'msg91', 'success', {'otp': otp})
                return True
        except Exception as e:
            logger.error(f"❌ MSG91 failed, trying Twilio: {e}")
            print(f"❌ MSG91 failed, trying Twilio: {e}")
            log_sms(mobile, message, 'msg91', 'failed', {'error': str(e)})
    
    # Fallback to Twilio
    if twilio_client:
        try:
            # Format the phone number
            formatted_mobile = format_phone_number(mobile)
            logger.info(f"📱 Sending OTP via Twilio to {formatted_mobile}")
            print(f"📱 Sending OTP via Twilio to {formatted_mobile}")
            
            # For Twilio trial accounts, use a verified number or the magic number
            if TWILIO_PHONE_NUMBER == '+15005550006':
                # This is Twilio's magic test number - always succeeds
                logger.info(f"🧪 Using Twilio test number - OTP would be sent to {formatted_mobile}")
                print(f"🧪 Using Twilio test number - OTP would be sent to {formatted_mobile}")
                log_sms(mobile, message, 'twilio', 'success', {'test_mode': True, 'otp': otp})
                return True
            
            message_obj = twilio_client.messages.create(
                body=message,
                from_=TWILIO_PHONE_NUMBER,
                to=formatted_mobile
            )
            
            logger.info(f"✅ OTP sent successfully via Twilio to {formatted_mobile}: {message_obj.sid}")
            print(f"✅ OTP sent successfully via Twilio to {formatted_mobile}: {message_obj.sid}")
            log_sms(mobile, message, 'twilio', 'success', {'sid': message_obj.sid, 'otp': otp})
            return True
            
        except TwilioException as e:
            logger.error(f"❌ Twilio error sending OTP to {mobile}: {e}")
            print(f"❌ Twilio error sending OTP to {mobile}: {e}")
            log_sms(mobile, message, 'twilio', 'failed', {'error': str(e)})
            # Check if it's a trial account limitation
            if "trial" in str(e).lower() or "unverified" in str(e).lower():
                logger.warning(f"⚠️ Twilio trial account limitation. OTP logged for development: {otp}")
                print(f"⚠️ Twilio trial account limitation. OTP logged for development: {otp}")
                log_sms(mobile, message, 'twilio', 'logged_only', {'trial_limitation': True, 'otp': otp})
                return True  # Return True for development purposes
        except Exception as e:
            logger.error(f"❌ Unexpected error sending OTP via Twilio to {mobile}: {e}")
            print(f"❌ Unexpected error sending OTP via Twilio to {mobile}: {e}")
            log_sms(mobile, message, 'twilio', 'error', {'error': str(e)})
    
    # If both services fail, still return True for development but log the OTP
    logger.warning(f"⚠️ No SMS service available or configured. OTP for {mobile}: {otp}")
    print(f"⚠️ No SMS service available or configured. OTP for {mobile}: {otp}")
    log_sms(mobile, message, 'fallback', 'logged_only', {'otp': otp})
    return True  # Return True to allow development without SMS

@app.route('/')
def index():
    return send_from_directory(app.static_folder, 'index.html')

@app.route('/api/dashboard/stats')
def dashboard_stats():
    """Get dashboard statistics"""
    conn = get_db_connection()
    
    # Today's sales
    today = datetime.now().date()
    today_sales = conn.execute('''
        SELECT COALESCE(SUM(amount), 0) as total_sales,
               COUNT(*) as total_transactions
        FROM transactions 
        WHERE DATE(created_at) = ?
    ''', (today,)).fetchone()
    
    # Total customers
    total_customers = conn.execute('SELECT COUNT(*) as count FROM customers').fetchone()
    
    # Total points issued and redeemed
    points_stats = conn.execute('''
        SELECT COALESCE(SUM(points_earned), 0) as issued,
               COALESCE(SUM(points_used), 0) as redeemed
        FROM transactions
    ''').fetchone()
    
    # SMS stats for today
    sms_stats = conn.execute('''
        SELECT COUNT(*) as total_sms,
               SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as successful_sms
        FROM sms_logs 
        WHERE DATE(created_at) = ?
    ''', (today,)).fetchone()
    
    # Recent transactions
    recent_transactions = conn.execute('''
        SELECT t.*, c.name, c.mobile
        FROM transactions t
        JOIN customers c ON t.customer_id = c.id
        ORDER BY t.created_at DESC
        LIMIT 10
    ''').fetchall()
    
    conn.close()
    
    return jsonify({
        'today_sales': float(today_sales['total_sales']),
        'today_transactions': today_sales['total_transactions'],
        'total_customers': total_customers['count'],
        'points_issued': points_stats['issued'],
        'points_redeemed': points_stats['redeemed'],
        'sms_stats': {
            'total_sms': sms_stats['total_sms'],
            'successful_sms': sms_stats['successful_sms']
        },
        'recent_transactions': [dict(row) for row in recent_transactions]
    })

@app.route('/api/customers', methods=['GET'])
def get_customers():
    """Get all customers or search by mobile/name with autocomplete"""
    mobile = request.args.get('mobile')
    search = request.args.get('search', '')
    autocomplete = request.args.get('autocomplete', 'false').lower() == 'true'
    
    conn = get_db_connection()
    
    if mobile:
        customer = conn.execute('''
            SELECT * FROM customers WHERE mobile = ?
        ''', (mobile,)).fetchone()
        conn.close()
        
        if customer:
            return jsonify(dict(customer))
        else:
            return jsonify({'error': 'Customer not found'}), 404
    
    # For autocomplete, search by mobile number prefix
    if autocomplete and search:
        # Search for mobile numbers starting with the search term
        query = '''
            SELECT mobile, name, points FROM customers 
            WHERE mobile LIKE ? 
            ORDER BY mobile ASC
            LIMIT 10
        '''
        customers = conn.execute(query, (f'{search}%',)).fetchall()
        conn.close()
        return jsonify([dict(row) for row in customers])
    
    # Regular search by name or mobile
    query = '''
        SELECT * FROM customers 
        WHERE name LIKE ? OR mobile LIKE ?
        ORDER BY created_at DESC
    '''
    customers = conn.execute(query, (f'%{search}%', f'%{search}%')).fetchall()
    conn.close()
    
    return jsonify([dict(row) for row in customers])

@app.route('/api/customers', methods=['POST'])
def create_customer():
    """Create a new customer - name is optional now"""
    data = request.json
    
    # If name is not provided, use mobile number as name
    name = data.get('name', '').strip()
    if not name:
        name = f"Customer {data['mobile']}"
    
    conn = get_db_connection()
    try:
        cursor = conn.execute('''
            INSERT INTO customers (mobile, name, email, points, status)
            VALUES (?, ?, ?, ?, ?)
        ''', (
            data['mobile'],
            name,
            data.get('email', ''),
            data.get('points', 0),
            data.get('status', 'active')
        ))
        
        customer_id = cursor.lastrowid
        conn.commit()
        
        customer = conn.execute('''
            SELECT * FROM customers WHERE id = ?
        ''', (customer_id,)).fetchone()
        
        conn.close()
        return jsonify(dict(customer)), 201
    except sqlite3.IntegrityError:
        conn.close()
        return jsonify({'error': 'Customer with this mobile number already exists'}), 400

@app.route('/api/customers/<int:customer_id>', methods=['PUT'])
def update_customer(customer_id):
    """Update customer details"""
    data = request.json
    
    conn = get_db_connection()
    conn.execute('''
        UPDATE customers 
        SET name = ?, email = ?, status = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
    ''', (
        data['name'],
        data.get('email', ''),
        data.get('status', 'active'),
        customer_id
    ))
    
    conn.commit()
    
    customer = conn.execute('''
        SELECT * FROM customers WHERE id = ?
    ''', (customer_id,)).fetchone()
    
    conn.close()
    return jsonify(dict(customer))

@app.route('/api/customers/<int:customer_id>/points', methods=['POST'])
def modify_customer_points(customer_id):
    """Add or delete customer points (admin protected)"""
    data = request.json
    action = data.get('action')  # 'add' or 'delete'
    points = data.get('points', 0)
    admin_password = data.get('admin_password', '')
    
    if action == 'add' and admin_password != ADMIN_PASSWORD:
        return jsonify({'error': 'Invalid admin password'}), 403
    
    conn = get_db_connection()
    
    if action == 'add':
        conn.execute('''
            UPDATE customers 
            SET points = points + ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        ''', (points, customer_id))
    elif action == 'delete':
        conn.execute('''
            UPDATE customers 
            SET points = points - ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        ''', (points, customer_id))
    
    conn.commit()
    
    customer = conn.execute('''
        SELECT * FROM customers WHERE id = ?
    ''', (customer_id,)).fetchone()
    
    conn.close()
    return jsonify(dict(customer))

@app.route('/api/transactions', methods=['GET'])
def get_transactions():
    """Get transaction history with filters"""
    mobile = request.args.get('mobile')
    start_date = request.args.get('start_date')
    end_date = request.args.get('end_date')
    payment_method = request.args.get('payment_method')
    
    conn = get_db_connection()
    
    query = '''
        SELECT t.*, c.name, c.mobile
        FROM transactions t
        JOIN customers c ON t.customer_id = c.id
        WHERE 1=1
    '''
    params = []
    
    if mobile:
        query += ' AND c.mobile = ?'
        params.append(mobile)
    
    if start_date:
        query += ' AND DATE(t.created_at) >= ?'
        params.append(start_date)
    
    if end_date:
        query += ' AND DATE(t.created_at) <= ?'
        params.append(end_date)
    
    if payment_method:
        query += ' AND t.payment_method = ?'
        params.append(payment_method)
    
    query += ' ORDER BY t.created_at DESC'
    
    transactions = conn.execute(query, params).fetchall()
    conn.close()
    
    return jsonify([dict(row) for row in transactions])

@app.route('/api/transactions', methods=['POST'])
def create_transaction():
    """Create a new transaction with updated point calculation"""
    data = request.json
    
    conn = get_db_connection()
    
    # Get customer
    customer = conn.execute('''
        SELECT * FROM customers WHERE id = ?
    ''', (data['customer_id'],)).fetchone()
    
    if not customer:
        conn.close()
        return jsonify({'error': 'Customer not found'}), 404
    
    # Get settings for point calculation
    settings = {}
    settings_rows = conn.execute('SELECT key, value FROM settings').fetchall()
    for row in settings_rows:
        settings[row['key']] = row['value']
    
    # Calculate points
    points_earned = 0
    points_used = data.get('points_used', 0)
    amount = float(data['amount'])
    
    # Only earn points for cash/card payments and if amount >= minimum purchase
    if data['payment_method'] in ['cash', 'card']:
        min_purchase = float(settings.get('minimum_purchase_for_points', 50))
        if amount >= min_purchase:
            points_per_rupee = float(settings.get('points_per_rupee', 0.02))
            points_earned = int(amount * points_per_rupee)
    
    # Create transaction
    cursor = conn.execute('''
        INSERT INTO transactions (customer_id, transaction_type, amount, points_used, points_earned, payment_method, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    ''', (
        data['customer_id'],
        data.get('transaction_type', 'purchase'),
        amount,
        points_used,
        points_earned,
        data['payment_method'],
        data.get('notes', '')
    ))
    
    transaction_id = cursor.lastrowid
    
    # Update customer points
    new_points = customer['points'] + points_earned - points_used
    conn.execute('''
        UPDATE customers 
        SET points = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
    ''', (new_points, data['customer_id']))
    
    conn.commit()
    
    # Get the created transaction
    transaction = conn.execute('''
        SELECT t.*, c.name, c.mobile
        FROM transactions t
        JOIN customers c ON t.customer_id = c.id
        WHERE t.id = ?
    ''', (transaction_id,)).fetchone()
    
    conn.close()
    return jsonify(dict(transaction)), 201

@app.route('/api/otp/send', methods=['POST'])
def send_otp():
    """Send OTP to customer mobile"""
    data = request.json
    mobile = data.get('mobile')
    
    if not mobile:
        return jsonify({'error': 'Mobile number is required'}), 400
    
    # Validate mobile number format
    mobile_digits = ''.join(filter(str.isdigit, mobile))
    if len(mobile_digits) != 10:
        return jsonify({'error': 'Mobile number must be 10 digits'}), 400
    
    otp = generate_otp()
    expiry = datetime.now() + timedelta(minutes=2)
    
    # Store OTP
    active_otps[mobile] = {
        'otp': otp,
        'expiry': expiry
    }
    
    logger.info(f"🔐 Generated OTP {otp} for mobile {mobile}")
    print(f"🔐 Generated OTP {otp} for mobile {mobile}")
    
    # Send OTP via SMS
    if send_otp_sms(mobile, otp):
        return jsonify({'message': 'OTP sent successfully'})
    else:
        return jsonify({'error': 'Failed to send OTP. Please check your mobile number.'}), 500

@app.route('/api/otp/verify', methods=['POST'])
def verify_otp():
    """Verify OTP - accepts either the actual OTP or 654321 as a fixed test OTP"""
    data = request.json
    mobile = data.get('mobile')
    otp = data.get('otp')
    
    if not mobile or not otp:
        return jsonify({'error': 'Mobile number and OTP are required'}), 400
    
    # Check if the entered OTP is the fixed test OTP
    if otp == '654321':
        logger.info(f"✅ Accepted fixed test OTP for mobile {mobile}")
        print(f"✅ Accepted fixed test OTP for mobile {mobile}")
        return jsonify({'message': 'OTP verified successfully (test mode)'})
    
    # Normal OTP verification flow
    if mobile not in active_otps:
        return jsonify({'error': 'No OTP found for this mobile number'}), 404
    
    stored_otp = active_otps[mobile]
    
    if datetime.now() > stored_otp['expiry']:
        del active_otps[mobile]
        return jsonify({'error': 'OTP has expired'}), 400
    
    if otp != stored_otp['otp']:
        return jsonify({'error': 'Invalid OTP'}), 400
    
    # OTP is valid, remove it
    del active_otps[mobile]
    logger.info(f"✅ OTP verified successfully for mobile {mobile}")
    print(f"✅ OTP verified successfully for mobile {mobile}")
    return jsonify({'message': 'OTP verified successfully'})
@app.route('/api/test/sms', methods=['POST'])
def test_sms():
    """Test SMS functionality (admin protected)"""
    data = request.json
    mobile = data.get('mobile')
    admin_password = data.get('admin_password', '')
    
    if admin_password != ADMIN_PASSWORD:
        return jsonify({'error': 'Invalid admin password'}), 403
    
    if not mobile:
        return jsonify({'error': 'Mobile number is required'}), 400
    
    # Generate test OTP
    test_otp = generate_otp()
    
    # Send test SMS
    success = send_otp_sms(mobile, test_otp)
    
    return jsonify({
        'success': success,
        'otp': test_otp,
        'message': f'Test SMS {"sent" if success else "failed"} to {mobile}'
    })

@app.route('/api/sms/logs', methods=['GET'])
def get_sms_logs():
    """Get SMS logs"""
    conn = get_db_connection()
    
    logs = conn.execute('''
        SELECT * FROM sms_logs 
        ORDER BY created_at DESC 
        LIMIT 100
    ''').fetchall()
    
    conn.close()
    return jsonify([dict(row) for row in logs])

@app.route('/api/settings', methods=['GET'])
def get_settings():
    """Get all settings"""
    conn = get_db_connection()
    settings = conn.execute('SELECT * FROM settings').fetchall()
    conn.close()
    
    settings_dict = {row['key']: row['value'] for row in settings}
    return jsonify(settings_dict)

@app.route('/api/settings', methods=['POST'])
def update_settings():
    """Update settings (admin protected)"""
    data = request.json
    admin_password = data.get('admin_password', '')
    
    if admin_password != ADMIN_PASSWORD:
        return jsonify({'error': 'Invalid admin password'}), 403
    
    conn = get_db_connection()
    
    for key, value in data.items():
        if key != 'admin_password':
            conn.execute('''
                INSERT OR REPLACE INTO settings (key, value, updated_at)
                VALUES (?, ?, CURRENT_TIMESTAMP)
            ''', (key, value))
    
    conn.commit()
    conn.close()
    
    return jsonify({'message': 'Settings updated successfully'})

@app.route('/api/reports/sales', methods=['GET'])
def sales_report():
    """Generate sales report"""
    start_date = request.args.get('start_date')
    end_date = request.args.get('end_date')
    
    conn = get_db_connection()
    
    query = '''
        SELECT 
            DATE(created_at) as date,
            COUNT(*) as transactions,
            SUM(amount) as total_sales,
            SUM(points_earned) as points_earned,
            SUM(points_used) as points_used
        FROM transactions
        WHERE 1=1
    '''
    params = []
    
    if start_date:
        query += ' AND DATE(created_at) >= ?'
        params.append(start_date)
    
    if end_date:
        query += ' AND DATE(created_at) <= ?'
        params.append(end_date)
    
    query += ' GROUP BY DATE(created_at) ORDER BY date DESC'
    
    sales_data = conn.execute(query, params).fetchall()
    conn.close()
    
    return jsonify([dict(row) for row in sales_data])

@app.route('/api/reports/customers', methods=['GET'])
def customers_report():
    """Generate customers report"""
    conn = get_db_connection()
    
    # Top customers by points
    top_customers = conn.execute('''
        SELECT c.*, COALESCE(SUM(t.amount), 0) as total_spent
        FROM customers c
        LEFT JOIN transactions t ON c.id = t.customer_id
        GROUP BY c.id
        ORDER BY total_spent DESC
        LIMIT 10
    ''').fetchall()
    
    # Customer status distribution
    status_dist = conn.execute('''
        SELECT status, COUNT(*) as count
        FROM customers
        GROUP BY status
    ''').fetchall()
    
    conn.close()
    
    return jsonify({
        'top_customers': [dict(row) for row in top_customers],
        'status_distribution': [dict(row) for row in status_dist]
    })

@app.route('/api/export/transactions', methods=['GET'])
def export_transactions():
    """Export transactions to CSV"""
    start_date = request.args.get('start_date')
    end_date = request.args.get('end_date')
    
    conn = get_db_connection()
    
    query = '''
        SELECT 
            t.id,
            c.name,
            c.mobile,
            t.transaction_type,
            t.amount,
            t.points_used,
            t.points_earned,
            t.payment_method,
            t.notes,
            t.created_at
        FROM transactions t
        JOIN customers c ON t.customer_id = c.id
        WHERE 1=1
    '''
    params = []
    
    if start_date:
        query += ' AND DATE(t.created_at) >= ?'
        params.append(start_date)
    
    if end_date:
        query += ' AND DATE(t.created_at) <= ?'
        params.append(end_date)
    
    query += ' ORDER BY t.created_at DESC'
    
    transactions = conn.execute(query, params).fetchall()
    conn.close()
    
    # Create CSV
    output = StringIO()
    writer = csv.writer(output)
    
    # Write header
    writer.writerow(['ID', 'Customer Name', 'Mobile', 'Type', 'Amount', 'Points Used', 'Points Earned', 'Payment Method', 'Notes', 'Date'])
    
    # Write data
    for transaction in transactions:
        writer.writerow([
            transaction['id'],
            transaction['name'],
            transaction['mobile'],
            transaction['transaction_type'],
            transaction['amount'],
            transaction['points_used'],
            transaction['points_earned'],
            transaction['payment_method'],
            transaction['notes'],
            transaction['created_at']
        ])
    
    output.seek(0)
    return output.getvalue(), 200, {
        'Content-Type': 'text/csv',
        'Content-Disposition': f'attachment; filename=transactions_{datetime.now().strftime("%Y%m%d_%H%M%S")}.csv'
    }

@app.route('/api/sms/status', methods=['GET'])
def sms_status():
    """Check SMS service configuration status"""
    status = {
        'msg91': {
            'configured': msg91_client is not None,
            'auth_key': MSG91_AUTH_KEY[:8] + '...' if MSG91_AUTH_KEY else None,
            'template_id': MSG91_TEMPLATE_ID
        },
        'twilio': {
            'configured': twilio_client is not None,
            'account_sid': TWILIO_ACCOUNT_SID[:8] + '...' if TWILIO_ACCOUNT_SID else None,
            'phone_number': TWILIO_PHONE_NUMBER if TWILIO_PHONE_NUMBER else None
        },
        'active_service': 'MSG91' if msg91_client else 'Twilio' if twilio_client else 'Development Mode'
    }
    return jsonify(status)

if __name__ == '__main__':
    # Create database directory if it doesn't exist
    os.makedirs('database', exist_ok=True)
    
    # Initialize database
    init_db()
    
    # Log startup information
    print("=" * 60)
    print("🏥 STARTING MEDICINE REWARDS MANAGEMENT SYSTEM")
    print("=" * 60)
    logger.info("🏥 Starting Medicine Rewards Management System")
    logger.info(f"📱 MSG91 configured: {msg91_client is not None}")
    logger.info(f"📱 Twilio configured: {twilio_client is not None}")
    
    if msg91_client:
        logger.info("📱 Primary SMS service: MSG91")
        print("📱 Primary SMS service: MSG91")
    elif twilio_client:
        logger.info(f"📱 Primary SMS service: Twilio ({TWILIO_PHONE_NUMBER})")
        print(f"📱 Primary SMS service: Twilio ({TWILIO_PHONE_NUMBER})")
    else:
        logger.warning("⚠️ No SMS service configured - OTPs will be logged to console")
        print("⚠️ No SMS service configured - OTPs will be logged to console")
    
    print("=" * 60)
    print("🚀 Server starting on http://localhost:5000")
    print("=" * 60)
    
    app.run(debug=True, host='0.0.0.0', port=5000)