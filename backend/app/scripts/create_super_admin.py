"""Local CLI script to bootstrap the initial Platform Super Admin account."""

import argparse
from getpass import getpass
import sys

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.database import get_session_factory
from app.models import Role, RoleName, User, UserMembership
from app.scripts.seed_rbac import seed_defaults


class SuperAdminBootstrapError(ValueError):
    """Raised when Platform Super Admin CLI bootstrap validation fails."""


def create_platform_super_admin(
    db: Session,
    *,
    name: str,
    email: str,
    phone_number: str,
    password: str,
) -> User:
    """Create a Platform Super Admin user and membership inside a single transaction."""
    cleaned_name = name.strip()
    normalized_email = email.strip().lower()
    cleaned_phone = phone_number.strip()

    if not cleaned_name:
        raise SuperAdminBootstrapError("Name cannot be empty.")
    if "@" not in normalized_email or "." not in normalized_email.split("@")[-1]:
        raise SuperAdminBootstrapError("A valid email address is required.")
    if len(cleaned_phone) < 7:
        raise SuperAdminBootstrapError("A valid phone number is required.")
    if len(password) < 10:
        raise SuperAdminBootstrapError("Super Admin password must be at least 10 characters long.")

    # Ensure roles/permissions exist before assigning platform_super_admin membership.
    seed_defaults(db)

    super_role = db.scalar(select(Role).where(Role.name == RoleName.PLATFORM_SUPER_ADMIN))
    if super_role is None:
        raise SuperAdminBootstrapError("Role 'platform_super_admin' was not found after seeding.")

    existing_user = db.scalar(select(User).where(func.lower(User.email) == normalized_email))
    if existing_user is not None:
        existing_membership = db.scalar(
            select(UserMembership).where(
                UserMembership.user_id == existing_user.id,
                UserMembership.role_id == super_role.id,
                UserMembership.organization_id.is_(None),
            )
        )
        if existing_membership is not None:
            raise SuperAdminBootstrapError(
                f"A Platform Super Admin account for '{normalized_email}' already exists."
            )
        raise SuperAdminBootstrapError(
            f"A user with email '{normalized_email}' already exists. Use a dedicated email."
        )

    user = User(
        name=cleaned_name,
        email=normalized_email,
        phone_number=cleaned_phone,
        password_hash=hash_password(password),
        is_active=True,
    )
    db.add(user)
    db.flush()

    membership = UserMembership(
        user_id=user.id,
        role_id=super_role.id,
        organization_id=None,
        department_id=None,
        is_active=True,
    )
    db.add(membership)
    db.commit()
    db.refresh(user)
    return user


def main() -> None:
    """CLI entrypoint: `python -m app.scripts.create_super_admin`."""
    parser = argparse.ArgumentParser(description="Create the initial CivicPulse Platform Super Admin.")
    parser.add_argument("--name", default=None, help="Full name of the Platform Super Admin.")
    parser.add_argument("--email", default=None, help="Email address for login.")
    parser.add_argument("--phone", default=None, help="Contact phone number.")
    args = parser.parse_args()

    try:
        name = args.name if args.name is not None else input("Full Name: ")
        email = args.email if args.email is not None else input("Email Address: ")
        phone = args.phone if args.phone is not None else input("Phone Number: ")
        password = getpass("Enter Super Admin password (min 10 chars): ")
        confirm = getpass("Confirm Super Admin password: ")
    except (KeyboardInterrupt, EOFError):
        print("\nAborted.", file=sys.stderr)
        sys.exit(1)

    if password != confirm:
        print("Error: Passwords do not match.", file=sys.stderr)
        sys.exit(1)

    session_factory = get_session_factory()
    try:
        with session_factory() as db:
            user = create_platform_super_admin(
                db,
                name=name,
                email=email,
                phone_number=phone,
                password=password,
            )
        print(f"Platform Super Admin created successfully (id={user.id}, email={user.email}).")
    except SuperAdminBootstrapError as exc:
        print(f"Bootstrap error: {exc}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
