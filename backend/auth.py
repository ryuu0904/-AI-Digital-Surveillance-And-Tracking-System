import os
import sqlite3
import hashlib
import hmac
import base64
import json
import time
import secrets
import re
import threading
from typing import Optional, Dict, Any, List, Tuple
from fastapi import Request, HTTPException, status, Depends
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials

# Database path is shared with surveillance.db
DB_PATH = os.path.join(os.path.dirname(__file__), "surveillance.db")
db_auth_lock = threading.Lock()

# Secret key for JWT signing - reads from environment or uses persisted fallback
JWT_SECRET_KEY = os.environ.get("JWT_SECRET_KEY", "omnisight-surveillance-secure-jwt-key-2026-v1")
JWT_ALGORITHM = "HS256"
DEFAULT_TOKEN_EXPIRY = 24 * 3600  # 24 hours
REMEMBER_ME_EXPIRY = 7 * 24 * 3600  # 7 days

security_scheme = HTTPBearer(auto_error=False)

# ==============================================================================
# 1. DATABASE SCHEMA & INITIALIZATION
# ==============================================================================

def get_db():
    return sqlite3.connect(DB_PATH, check_same_thread=False, timeout=10)

def init_auth_db():
    """Initializes the users table in surveillance.db without touching existing tables."""
    with db_auth_lock:
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute('''
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            full_name TEXT NOT NULL,
            email TEXT UNIQUE NOT NULL,
            username TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'user',
            created_at TEXT NOT NULL,
            last_login TEXT
        )
        ''')
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_users_email ON users(email)")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_users_username ON users(username)")
        conn.commit()
        conn.close()

# Initialize immediately on import
init_auth_db()

# ==============================================================================
# 2. CRYPTOGRAPHIC PASSWORD HASHING (PBKDF2-HMAC-SHA256, 100,000 Iterations)
# NIST & OWASP Approved - Zero External C-Library Dependencies
# ==============================================================================

def hash_password(password: str) -> str:
    """Hashes a password using PBKDF2-HMAC-SHA256 with 100,000 iterations and a 32-byte salt."""
    salt = secrets.token_bytes(32)
    iterations = 100000
    derived = hashlib.pbkdf2_hmac('sha256', password.encode('utf-8'), salt, iterations, dklen=32)
    salt_b64 = base64.b64encode(salt).decode('ascii')
    hash_b64 = base64.b64encode(derived).decode('ascii')
    return f"pbkdf2_sha256${iterations}${salt_b64}${hash_b64}"

def verify_password(password: str, stored_hash: str) -> bool:
    """Constant-time verification of password against stored PBKDF2 hash."""
    try:
        parts = stored_hash.split('$')
        if len(parts) != 4 or parts[0] != "pbkdf2_sha256":
            return False
        iterations = int(parts[1])
        salt = base64.b64decode(parts[2].encode('ascii'))
        expected_hash = base64.b64decode(parts[3].encode('ascii'))
        
        derived = hashlib.pbkdf2_hmac('sha256', password.encode('utf-8'), salt, iterations, dklen=32)
        return secrets.compare_digest(derived, expected_hash)
    except Exception:
        return False

# ==============================================================================
# 3. SECURE JSON WEB TOKEN (JWT / HS256) ENGINE
# ==============================================================================

def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode('utf-8').rstrip('=')

def _b64url_decode(data: str) -> bytes:
    padding = '=' * (4 - (len(data) % 4)) if len(data) % 4 != 0 else ''
    return base64.urlsafe_b64decode((data + padding).encode('utf-8'))

def create_access_token(payload: Dict[str, Any], expires_in_seconds: int = DEFAULT_TOKEN_EXPIRY) -> str:
    """Generates an RFC 7519 compliant HMAC-SHA256 JWT token."""
    header = {"alg": JWT_ALGORITHM, "typ": "JWT"}
    now = int(time.time())
    
    token_payload = dict(payload)
    token_payload["iat"] = now
    token_payload["exp"] = now + expires_in_seconds

    header_b64 = _b64url_encode(json.dumps(header, separators=(',', ':')).encode('utf-8'))
    payload_b64 = _b64url_encode(json.dumps(token_payload, separators=(',', ':')).encode('utf-8'))
    
    signing_input = f"{header_b64}.{payload_b64}".encode('utf-8')
    signature = hmac.new(JWT_SECRET_KEY.encode('utf-8'), signing_input, hashlib.sha256).digest()
    sig_b64 = _b64url_encode(signature)
    
    return f"{header_b64}.{payload_b64}.{sig_b64}"

def verify_access_token(token: str) -> Optional[Dict[str, Any]]:
    """Verifies signature, format, and expiration of JWT. Returns payload dict or None."""
    try:
        parts = token.strip().split('.')
        if len(parts) != 3:
            return None
        
        header_b64, payload_b64, sig_b64 = parts
        signing_input = f"{header_b64}.{payload_b64}".encode('utf-8')
        expected_sig = hmac.new(JWT_SECRET_KEY.encode('utf-8'), signing_input, hashlib.sha256).digest()
        actual_sig = _b64url_decode(sig_b64)
        
        if not secrets.compare_digest(expected_sig, actual_sig):
            return None
        
        payload = json.loads(_b64url_decode(payload_b64).decode('utf-8'))
        
        # Check expiration
        exp = payload.get("exp")
        if exp and int(time.time()) > int(exp):
            return None
            
        return payload
    except Exception:
        return None

# ==============================================================================
# 4. USER REPOSITORY & VALIDATION
# ==============================================================================

EMAIL_REGEX = re.compile(r'^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+$')
USERNAME_REGEX = re.compile(r'^[a-zA-Z0-9_-]{3,30}$')

def validate_registration_input(full_name: str, email: str, username: str, password: str, confirm_password: str) -> Tuple[bool, str]:
    if not full_name or not full_name.strip():
        return False, "Full name is required."
    if len(full_name.strip()) < 2:
        return False, "Full name must be at least 2 characters."
        
    if not email or not email.strip():
        return False, "Email address is required."
    if not EMAIL_REGEX.match(email.strip()):
        return False, "Please enter a valid email address (e.g. name@domain.com)."

    if not username or not username.strip():
        return False, "Username is required."
    if not USERNAME_REGEX.match(username.strip()):
        return False, "Username must be 3-30 characters and contain only letters, numbers, underscores, or hyphens."

    if not password:
        return False, "Password is required."
    if len(password) < 8:
        return False, "Password must be at least 8 characters long."
    if not any(c.isalpha() for c in password) or not any(c.isdigit() for c in password):
        return False, "Password must contain at least one letter and one number."

    if password != confirm_password:
        return False, "Passwords do not match."

    return True, "Valid"

def create_user(full_name: str, email: str, username: str, password: str, role: str = "user") -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    """
    Creates a new user record.
    SECURITY ENFORCEMENT:
    - Normal registration MUST only create accounts with role="user".
    - Role is strictly sanitized: anything other than 'admin' becomes 'user'.
    """
    clean_email = email.strip().lower()
    clean_username = username.strip()
    clean_name = full_name.strip()
    sanitized_role = "admin" if role == "admin" else "user"
    
    with db_auth_lock:
        conn = get_db()
        cursor = conn.cursor()
        
        # Check duplicate email
        cursor.execute("SELECT id FROM users WHERE lower(email) = ?", (clean_email,))
        if cursor.fetchone():
            conn.close()
            return None, "An account with this email address already exists."

        # Check duplicate username
        cursor.execute("SELECT id FROM users WHERE lower(username) = ?", (clean_username.lower(),))
        if cursor.fetchone():
            conn.close()
            return None, "This username is already taken. Please choose another."

        user_id = secrets.token_hex(16)
        pw_hash = hash_password(password)
        created_at = time.strftime("%Y-%m-%d %H:%M:%S")

        cursor.execute(
            "INSERT INTO users (id, full_name, email, username, password_hash, role, created_at, last_login) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (user_id, clean_name, clean_email, clean_username, pw_hash, sanitized_role, created_at, None)
        )
        conn.commit()
        conn.close()

    user_data = {
        "id": user_id,
        "full_name": clean_name,
        "email": clean_email,
        "username": clean_username,
        "role": sanitized_role,
        "created_at": created_at
    }
    return user_data, None

def authenticate_user(username_or_email: str, password: str, required_role: Optional[str] = None) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    """
    Authenticates against email or username.
    If required_role is specified (e.g. 'admin'), verifies the user holds that role.
    """
    identifier = username_or_email.strip().lower()
    
    with db_auth_lock:
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute(
            "SELECT id, full_name, email, username, password_hash, role, created_at FROM users WHERE lower(email) = ? OR lower(username) = ?",
            (identifier, identifier)
        )
        row = cursor.fetchone()
        
        if not row:
            conn.close()
            return None, "Invalid username or password."
            
        user_id, full_name, email, username, pw_hash, role, created_at = row
        
        if not verify_password(password, pw_hash):
            conn.close()
            return None, "Invalid username or password."
            
        if required_role and role != required_role:
            conn.close()
            return None, f"Access denied: {required_role.capitalize()} privileges required."

        # Update last_login
        now = time.strftime("%Y-%m-%d %H:%M:%S")
        cursor.execute("UPDATE users SET last_login = ? WHERE id = ?", (now, user_id))
        conn.commit()
        conn.close()

    return {
        "id": user_id,
        "full_name": full_name,
        "email": email,
        "username": username,
        "role": role,
        "created_at": created_at,
        "last_login": now
    }, None

def get_user_by_id(user_id: str) -> Optional[Dict[str, Any]]:
    with db_auth_lock:
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("SELECT id, full_name, email, username, role, created_at, last_login FROM users WHERE id = ?", (user_id,))
        row = cursor.fetchone()
        conn.close()
        if not row:
            return None
        return {
            "id": row[0],
            "full_name": row[1],
            "email": row[2],
            "username": row[3],
            "role": row[4],
            "created_at": row[5],
            "last_login": row[6]
        }

def get_user_by_username(username_or_email: str) -> Optional[Dict[str, Any]]:
    """Look up a user profile by username or email."""
    identifier = username_or_email.strip().lower()
    with db_auth_lock:
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute(
            "SELECT id, full_name, email, username, role, created_at, last_login FROM users WHERE lower(email) = ? OR lower(username) = ?",
            (identifier, identifier)
        )
        row = cursor.fetchone()
        conn.close()
        if not row:
            return None
        return {
            "id": row[0],
            "full_name": row[1],
            "email": row[2],
            "username": row[3],
            "role": row[4],
            "created_at": row[5],
            "last_login": row[6]
        }

def get_all_users() -> List[Dict[str, Any]]:
    with db_auth_lock:
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("SELECT id, full_name, email, username, role, created_at, last_login FROM users ORDER BY created_at DESC")
        rows = cursor.fetchall()
        conn.close()
        
    return [
        {
            "id": r[0],
            "full_name": r[1],
            "email": r[2],
            "username": r[3],
            "role": r[4],
            "created_at": r[5],
            "last_login": r[6]
        }
        for r in rows
    ]

def delete_user(user_id: str) -> bool:
    with db_auth_lock:
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("DELETE FROM users WHERE id = ?", (user_id,))
        affected = cursor.rowcount
        conn.commit()
        conn.close()
    return affected > 0

def ensure_initial_admin() -> Dict[str, Any]:
    """Ensures at least one administrator account exists in the database."""
    admin_user = os.environ.get("ADMIN_USERNAME", "admin").strip()
    admin_email = os.environ.get("ADMIN_EMAIL", "admin@omnisight.local").strip().lower()
    admin_pass = os.environ.get("ADMIN_PASSWORD", "Admin@123456").strip()
    admin_name = os.environ.get("ADMIN_NAME", "System Administrator").strip()

    with db_auth_lock:
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute("SELECT id, username, email FROM users WHERE role = 'admin'")
        existing = cursor.fetchone()
        conn.close()

    if existing:
        return {"created": False, "username": existing[1], "email": existing[2]}

    # Create initial admin
    user_data, err = create_user(admin_name, admin_email, admin_user, admin_pass, role="admin")
    if user_data:
        print(f"[AUTH] Initial administrator account provisioned: '{admin_user}' ({admin_email})")
        return {"created": True, "username": admin_user, "email": admin_email}
    else:
        print(f"[AUTH] Note on admin provisioning: {err}")
        return {"created": False, "error": err}

# ==============================================================================
# 5. FASTAPI DEPENDENCIES & ROLE-BASED ACCESS CONTROL
# ==============================================================================

async def get_current_user(creds: Optional[HTTPAuthorizationCredentials] = Depends(security_scheme)) -> Dict[str, Any]:
    """Extracts and validates JWT Bearer token from request header."""
    if not creds or not creds.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please log in.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    
    payload = verify_access_token(creds.credentials)
    if not payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired or invalid token. Please log in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    
    user_id = payload.get("sub")
    if not user_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Malformed token payload.")
        
    user = get_user_by_id(user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User account no longer exists.")
        
    return user

async def require_admin(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    """Strict server-side role gate for administrator privileges."""
    if user.get("role") != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: Administrator privileges required."
        )
    return user