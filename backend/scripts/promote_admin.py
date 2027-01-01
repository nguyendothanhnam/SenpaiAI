"""Promote a pre-verified existing account. Run only from the server operator shell."""

import argparse
from getpass import getuser
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi import HTTPException
from app.core.config import settings
from app.core.database import SessionLocal
from app.services.admin_access import change_access


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    selector = parser.add_mutually_exclusive_group(required=True)
    selector.add_argument("--email", help="Email of an existing account whose ownership you verified")
    selector.add_argument("--from-env", action="store_true", help="Use explicit AI_ADMIN_EMAILS list")
    parser.add_argument("--confirm-ownership", action="store_true", required=True,
                        help="Confirm you verified ownership of every selected account")
    args = parser.parse_args()
    emails = [args.email] if args.email else settings.ai_admin_emails.split(",")
    emails = list(dict.fromkeys(email.strip().lower() for email in emails if email.strip()))
    if not emails:
        parser.error("No email was supplied. AI_ADMIN_EMAILS defaults to empty.")
    try:
        with SessionLocal.begin() as db:
            ids = [change_access(db, email, role="admin", ai_locked=False, actor_label=getuser()[:128]) for email in emails]
    except HTTPException as exc:
        parser.exit(1, f"Promotion stopped: {exc.detail}\n")
    print("Verified administrator account IDs:", ", ".join(map(str, ids)))


if __name__ == "__main__":
    main()
