"""
Administrative Account Provisioning Utility for OmniSight AI Surveillance System.
Allows system administrators to safely create admin accounts via CLI or environment variables.
Never accessible through public frontend registration.
"""

import sys
import os
import getpass

# Add current directory to path
sys.path.insert(0, os.path.dirname(__file__))

from auth import create_user, init_auth_db, get_db

def provision_admin(full_name: str, email: str, username: str, password: str):
    init_auth_db()
    user_data, error = create_user(
        full_name=full_name,
        email=email,
        username=username,
        password=password,
        role="admin"  # Strictly backend-only flag
    )
    if error:
        print(f"\n[ERROR] Failed to create admin: {error}")
        return False
    else:
        print(f"\n[SUCCESS] Administrator account successfully created!")
        print(f"  Name:     {user_data['full_name']}")
        print(f"  Username: {user_data['username']}")
        print(f"  Email:    {user_data['email']}")
        print(f"  Role:     {user_data['role']}")
        print(f"\nYou can now sign in at http://localhost:3000/admin/login")
        return True

def main():
    print("=" * 65)
    print("OmniSight AI Surveillance - Secure Admin Provisioning Tool")
    print("=" * 65)

    # Check if arguments provided via CLI
    if len(sys.argv) >= 5:
        full_name = sys.argv[1]
        email = sys.argv[2]
        username = sys.argv[3]
        password = sys.argv[4]
    else:
        # Check environment variables
        env_user = os.environ.get("ADMIN_USERNAME")
        env_email = os.environ.get("ADMIN_EMAIL")
        env_pass = os.environ.get("ADMIN_PASSWORD")
        env_name = os.environ.get("ADMIN_NAME", "Administrator")

        if env_user and env_email and env_pass:
            print("[INFO] Creating admin from environment variables...")
            full_name = env_name
            email = env_email
            username = env_user
            password = env_pass
        else:
            print("\nEnter details for the new administrator:")
            try:
                full_name = input("Full Name (e.g. Master Admin): ").strip()
                email = input("Admin Email (e.g. admin@omnisight.local): ").strip()
                username = input("Admin Username (e.g. admin): ").strip()
                password = getpass.getpass("Admin Password (min 8 characters): ").strip()
                confirm = getpass.getpass("Confirm Password: ").strip()
            except (KeyboardInterrupt, EOFError):
                print("\n[ABORTED] Cancelled by user.")
                sys.exit(1)

            if password != confirm:
                print("\n[ERROR] Passwords do not match.")
                sys.exit(1)

    if not full_name or not email or not username or not password:
        print("\n[ERROR] All fields are required.")
        sys.exit(1)

    if len(password) < 8:
        print("\n[ERROR] Password must be at least 8 characters long.")
        sys.exit(1)

    success = provision_admin(full_name, email, username, password)
    sys.exit(0 if success else 1)

if __name__ == "__main__":
    main()
