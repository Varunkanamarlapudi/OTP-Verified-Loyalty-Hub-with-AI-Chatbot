import requests
import logging
from typing import Optional

logger = logging.getLogger(__name__)

class MSG91Client:
    def __init__(self, auth_key: str, template_id: str = None):
        self.auth_key = auth_key
        self.template_id = template_id
        self.base_url = "https://api.msg91.com/api"
        
        # Test the connection
        if not self._test_connection():
            logger.warning("MSG91 connection test failed")
    
    def _test_connection(self) -> bool:
        """Test MSG91 API connection"""
        try:
            # Test with a simple balance check
            url = f"{self.base_url}/balance.php"
            params = {
                'authkey': self.auth_key,
                'type': 4  # Transactional SMS
            }
            
            response = requests.get(url, params=params, timeout=5)
            if response.status_code == 200:
                logger.info("MSG91 connection test successful")
                return True
            else:
                logger.warning(f"MSG91 connection test failed: {response.status_code}")
                return False
                
        except Exception as e:
            logger.warning(f"MSG91 connection test error: {e}")
            return False
    
    def send_otp(self, mobile: str, otp: str) -> bool:
        """Send OTP via MSG91 SMS"""
        try:
            # Format mobile number (remove +91 if present)
            mobile = mobile.replace('+91', '').replace('+', '')
            
            # Ensure it's a 10-digit Indian number
            if len(mobile) != 10 or not mobile.isdigit():
                logger.error(f"Invalid mobile number format: {mobile}")
                return False
            
            # If template_id is provided, use template-based OTP
            if self.template_id:
                return self._send_template_otp(mobile, otp)
            else:
                return self._send_simple_sms(mobile, otp)
                
        except Exception as e:
            logger.error(f"Unexpected error sending OTP via MSG91: {e}")
            return False
    
    def _send_template_otp(self, mobile: str, otp: str) -> bool:
        """Send OTP using MSG91 template"""
        try:
            url = f"{self.base_url}/v5/otp"
            
            payload = {
                "template_id": self.template_id,
                "mobile": f"91{mobile}",
                "authkey": self.auth_key,
                "otp": otp,
                "otp_expiry": 2
            }
            
            headers = {'Content-Type': 'application/json'}
            
            response = requests.post(url, json=payload, headers=headers, timeout=10)
            
            if response.status_code == 200:
                result = response.json()
                if result.get('type') == 'success':
                    logger.info(f"Template OTP sent successfully to {mobile} via MSG91")
                    return True
                else:
                    logger.error(f"MSG91 template API error: {result}")
                    return False
            else:
                logger.error(f"MSG91 template HTTP error: {response.status_code} - {response.text}")
                return False
                
        except Exception as e:
            logger.error(f"Error sending template OTP via MSG91: {e}")
            return False
    
    def _send_simple_sms(self, mobile: str, otp: str) -> bool:
        """Send OTP using simple SMS API"""
        try:
            url = f"{self.base_url}/sendhttp.php"
            
            message = f"Your OTP for pharmacy transaction is: {otp}. Valid for 2 minutes. Do not share this code."
            
            params = {
                'authkey': self.auth_key,
                'mobiles': f"91{mobile}",
                'message': message,
                'sender': 'PHARMA',  # 6-character sender ID
                'route': 4,  # Transactional route
                'country': 91
            }
            
            response = requests.get(url, params=params, timeout=10)
            
            if response.status_code == 200:
                # MSG91 returns message ID on success
                result = response.text.strip()
                if result.isdigit():
                    logger.info(f"Simple SMS sent successfully to {mobile} via MSG91. Message ID: {result}")
                    return True
                else:
                    logger.error(f"MSG91 simple SMS error: {result}")
                    return False
            else:
                logger.error(f"MSG91 simple SMS HTTP error: {response.status_code} - {response.text}")
                return False
                
        except Exception as e:
            logger.error(f"Error sending simple SMS via MSG91: {e}")
            return False
    
    def verify_otp(self, mobile: str, otp: str) -> bool:
        """Verify OTP via MSG91 (optional - we handle verification locally)"""
        try:
            mobile = mobile.replace('+91', '').replace('+', '')
            
            url = f"{self.base_url}/v5/otp/verify"
            
            payload = {
                "authkey": self.auth_key,
                "mobile": f"91{mobile}",
                "otp": otp
            }
            
            response = requests.post(url, json=payload, timeout=10)
            
            if response.status_code == 200:
                result = response.json()
                return result.get('type') == 'success'
            
            return False
            
        except Exception as e:
            logger.error(f"Error verifying OTP via MSG91: {e}")
            return False