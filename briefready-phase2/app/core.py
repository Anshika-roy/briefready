"""Domain rules with no web or database imports, so they can be tested alone."""
import hashlib
import hmac
import os

ROLES = ["Client", "Project Manager", "Admin", "Partner"]

PERMISSION_META = {
    "create": ("Create projects", "Create and save new project briefs"),
    "view": ("View projects", "View authorised projects and briefs"),
    "edit": ("Edit project details", "Edit project metadata, requirements, and clarifications"),
    "upload": ("Upload documents", "Upload supporting files and reference materials"),
    "review": ("Review projects", "Review assigned briefs, post notes, and track execution"),
    "decide": ("Approve or decline", "Accept, decline, or request revisions on submitted projects"),
    "assign": ("Assign project managers", "Assign/reassign project managers and link partners"),
    "reports": ("View reports & logs", "Access platform analytics and activity audit logs"),
    "users": ("Manage users & roles", "Create/edit accounts, toggle access, and edit role permissions"),
}

ALL_PERMS = set(PERMISSION_META.keys())

PERMS = {
    "Client": {"create", "view", "edit", "upload"},
    "Partner": {"create", "view", "edit", "upload"},
    "Project Manager": {"view", "review", "decide", "upload"},
    "Admin": set(ALL_PERMS),
}

STATUSES = [
    "Draft",
    "AI Analysis Pending",
    "Clarification Required",
    "Ready for Review",
    "Under Project Manager Review",
    "Revision Requested",
    "Approved",
    "Declined",
    "In Progress",
    "Completed",
]

EDITABLE = {"Draft", "AI Analysis Pending", "Clarification Required", "Revision Requested"}

MOVES = {
    "accept": ("Under Project Manager Review", "Approved", "decide"),
    "decline": ("Under Project Manager Review", "Declined", "decide"),
    "revise": ("Under Project Manager Review", "Revision Requested", "decide"),
    "start": ("Approved", "In Progress", "review"),
    "done": ("In Progress", "Completed", "review"),
}

ACTIVE_WORKLOAD_EXCLUDED = {"Completed", "Declined", "Draft"}


def hash_password(pw: str, salt: bytes | None = None) -> str:
    salt = salt or os.urandom(16)
    return salt.hex() + ":" + hashlib.scrypt(pw.encode(), salt=salt, n=2**14, r=8, p=1).hex()


def check_password(pw: str, stored: str) -> bool:
    try:
        salt_hex = stored.split(":", 1)[0]
        return hmac.compare_digest(hash_password(pw, bytes.fromhex(salt_hex)), stored)
    except (ValueError, IndexError):
        return False


def can_view(role: str, uid: int, p, extra_partner_ids: set[int] | None = None) -> bool:
    if role == "Admin":
        return True
    if role == "Client":
        return p.owner_id == uid
    if role == "Partner":
        linked = uid in (p.owner_id, p.partner_id)
        if extra_partner_ids:
            linked = linked or (uid in extra_partner_ids)
        return linked
    if role == "Project Manager":
        return p.pm_id == uid and p.status != "Draft"
    return False


def next_status(
    action: str,
    role: str,
    uid: int,
    p,
    reason: str = "",
    perms: set[str] | None = None,
    extra_partner_ids: set[int] | None = None,
) -> str:
    """Return the new status, or raise PermissionError / ValueError."""
    effective_perms = perms if perms is not None else PERMS.get(role, set())
    if not can_view(role, uid, p, extra_partner_ids):
        raise PermissionError("Not found")
    if action == "submit":
        if p.owner_id != uid or "edit" not in effective_perms:
            raise PermissionError("Only the owner can submit")
        if p.status not in EDITABLE:
            raise ValueError("Project can't be submitted now")
        return "Under Project Manager Review" if p.pm_id else "Ready for Review"
    if action not in MOVES:
        raise ValueError("Unknown action")
    source, target, perm = MOVES[action]
    if p.pm_id != uid or perm not in effective_perms:
        raise PermissionError("Only the assigned manager can do this")
    if p.status != source:
        raise ValueError(f"Status must be {source}")
    if action in ("decline", "revise") and not reason.strip():
        raise ValueError("A reason is required")
    return target
