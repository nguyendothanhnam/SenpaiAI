"""Administrative AI package routes. All policy changes are transactional."""

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import AwareDatetime
from typing import Literal
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..core.ai_package_presets import LIMITS
from ..core.auth import require_admin_session
from ..core.database import get_db
from ..models import database as m
from ..models.ai_package import (
    LIMIT_KINDS, Activation, Assignment, Code, Confirmed, Draft, DraftChange, LimitKind, LockChange,
    NewPackage, OverrideChange, PackageChange, Reason, RemoveOverride, Retirement,
)
from ..services import ai_packages as plans, plan_pricing as pricing
from ..services.admin_access import lock_access_changes
from .admin_ai import limit_admin_reads

class PackageRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def handle(request):
            try:
                response = await handler(request)
            except RequestValidationError:
                raise HTTPException(422, "invalid_ai_package_request") from None
            response.headers["Cache-Control"] = "no-store"
            return response

        return handle


router = APIRouter(prefix="/api/admin/ai", tags=["admin-ai-packages"], include_in_schema=False,
                   dependencies=[Depends(limit_admin_reads)], route_class=PackageRoute)


def editor(session=Depends(require_admin_session), db: Session = Depends(get_db)):
    user, sid = session
    actor = user.id
    lock_access_changes(db)
    if not db.scalar(select(m.AuthSession.id).where(m.AuthSession.id == sid, m.AuthSession.user_id == actor,
                                                    m.AuthSession.revoked.is_(False))):
        raise HTTPException(401, "session_expired")
    if db.scalar(select(m.User.id).where(m.User.id == actor, m.User.role == "admin",
                                        m.User.is_active.is_(True))) is None:
        raise HTTPException(403, "forbidden")
    return plans.PackageAdmin(db, actor)


def saved(admin, response):
    admin.db.commit()
    return response


def comparison(db, catalog, counts, default):
    result = []
    items = {row.code: row for row in db.scalars(select(m.AiPackage).where(m.AiPackage.code.in_(LIMITS)))}
    for code in LIMITS:
        if code not in items:
            continue
        item = items[code]
        active = catalog.latest.get(code)
        version = active[1] if active else None
        config = version.published_policy if version else {}
        offer = plans.version_view(version)["offer"] if version else None
        result.append({**plans.package_view(item), "is_default": code == default,
                       "active_version": version.number if version else None,
                       "users_using": counts.get(code, 0),
                       "limits": {key: config.get(key) for key in LIMIT_KINDS},
                       "features": config.get("allowed_features", []) if version else [],
                       "custom_models": any(value for key, value in config.items() if key.startswith("models_")),
                       "offer": offer, "trial_price": pricing.trial(version),
                       "preserved": db.scalar(select(func.count()).select_from(m.AiFreePolicySnapshot))
                       if code == "default" and version and version.number == 1 and version.initial_defaults else 0})
    return result


@router.get("/packages")
def packages(limit: int = Query(30, ge=1, le=100), offset: int = Query(0, ge=0, le=10_000),
             db: Session = Depends(get_db), compare: bool = False):
    counts = plans.effective_counts(db)
    default = plans.default_code(db)
    rows = db.scalars(select(m.AiPackage).order_by(m.AiPackage.code).offset(offset).limit(limit + 1)).all()
    package_counts = {}
    for (code, _), count in counts.items():
        package_counts[code] = package_counts.get(code, 0) + count
    codes = {row.code for row in rows}
    if compare:
        codes.update(LIMITS)
    catalog = plans.EffectiveVersions(db, plans.utc_now(), codes)
    return {**({"comparison": comparison(db, catalog, package_counts, default)} if compare else {}),
            "items": [{**plans.package_view(row), "is_default": row.code == default,
                       "active_version": catalog.latest[row.code][1].number if row.code in catalog.latest else None,
                       "users_using": package_counts.get(row.code, 0)} for row in rows[:limit]],
            "has_more": len(rows) > limit}


@router.post("/packages", status_code=201)
def create_package(body: NewPackage, admin: plans.PackageAdmin = Depends(editor)):
    return saved(admin, admin.create(body))


@router.patch("/packages/{code}")
def change_package(code: Code, body: PackageChange, admin: plans.PackageAdmin = Depends(editor)):
    return saved(admin, admin.change(code, body))


@router.put("/packages/{code}/default")
def set_default(code: Code, body: Confirmed, admin: plans.PackageAdmin = Depends(editor)):
    return saved(admin, admin.set_default(code))


@router.get("/packages/{code}/versions")
def versions(code: Code, limit: int = Query(30, ge=1, le=100), offset: int = Query(0, ge=0, le=10_000),
             db: Session = Depends(get_db)):
    package = plans.get_package(db, code)
    counts = plans.effective_counts(db)
    catalog = plans.EffectiveVersions(db, plans.utc_now(), {code})
    rows = db.scalars(select(m.AiPackageVersion).where(m.AiPackageVersion.package_code == code)
                      .order_by(m.AiPackageVersion.number.desc()).offset(offset).limit(limit + 1)).all()
    return {"package": {**plans.package_view(package), "is_default": plans.default_code(db) == code,
                        "active_version": catalog.latest[code][1].number if code in catalog.latest else None,
                        "users_using": sum(count for (item, _), count in counts.items() if item == code)},
            "items": [{**plans.version_view(row), "users_using": counts.get((code, row.number), 0)}
                      for row in rows[:limit]], "has_more": len(rows) > limit}


@router.get("/packages/{code}/compare")
def compare(code: Code, left: int = Query(..., ge=1, le=2_147_483_647), right: int = Query(..., ge=1, le=2_147_483_647),
            db: Session = Depends(get_db)):
    first, second = plans.get_version(db, code, left), plans.get_version(db, code, right)
    return {"left": plans.version_view(first), "right": plans.version_view(second),
            "differences": plans.compare_versions(first, second)}


@router.post("/packages/{code}/versions", status_code=201)
def create_draft(code: Code, body: Draft, admin: plans.PackageAdmin = Depends(editor)):
    return saved(admin, admin.new_draft(code, body))


@router.patch("/packages/{code}/versions/{number}")
def edit_version(code: Code, body: DraftChange, number: int = Path(ge=1, le=2_147_483_647),
                 admin: plans.PackageAdmin = Depends(editor)):
    return saved(admin, admin.edit_draft(code, number, body))


@router.post("/packages/{code}/versions/{number}/activate")
def activate(code: Code, body: Activation, number: int = Path(ge=1, le=2_147_483_647),
             admin: plans.PackageAdmin = Depends(editor)):
    return saved(admin, admin.activate(code, number, body))


@router.get("/packages/{code}/versions/{number}/impact")
def impact(code: Code, number: int = Path(ge=1, le=2_147_483_647),
           effective_at: AwareDatetime | None = None, db: Session = Depends(get_db)):
    return plans.activation_impact(db, code, number, effective_at)


@router.post("/packages/{code}/versions/{number}/retire")
def retire(code: Code, body: Retirement, number: int = Path(ge=1, le=2_147_483_647),
           admin: plans.PackageAdmin = Depends(editor)):
    return saved(admin, admin.retire(code, number, body.reason))


@router.post("/package-assignments")
def assign(body: Assignment, admin: plans.PackageAdmin = Depends(editor)):
    return saved(admin, {"items": admin.assign(body)})


@router.put("/users/{user_id}/ai-overrides/{kind}")
def set_override(kind: LimitKind, body: OverrideChange, user_id: int = Path(ge=1, le=2_147_483_647),
                 admin: plans.PackageAdmin = Depends(editor)):
    return saved(admin, admin.override(user_id, kind, body))


@router.post("/users/{user_id}/ai-overrides/{kind}/remove")
def remove_override(kind: LimitKind, body: RemoveOverride, user_id: int = Path(ge=1, le=2_147_483_647),
                    admin: plans.PackageAdmin = Depends(editor)):
    return saved(admin, admin.remove_override(user_id, kind, body.reason))


@router.put("/users/{user_id}/ai-lock")
def ai_lock(body: LockChange, user_id: int = Path(ge=1, le=2_147_483_647),
            admin: plans.PackageAdmin = Depends(editor)):
    return saved(admin, admin.lock(user_id, body))


class RoleChange(Confirmed):
    role: Literal["user", "admin"]
    reason: Reason


@router.put("/users/{user_id}/role")
def role(body: RoleChange, user_id: int = Path(ge=1, le=2_147_483_647),
         admin: plans.PackageAdmin = Depends(editor)):
    return saved(admin, admin.change_role(user_id, body))

@router.get("/packages/{code}/pricing")
def pricing_preview(code: Code, db: Session = Depends(get_db), session=Depends(require_admin_session)):
    row = plans.current_row(db, code)
    if not row or not row.for_sale or not row.price_vnd:
        return None
    return {"source": row.number, "trial": pricing.trial(row), "price_vnd": row.price_vnd,
            "days": row.term_count if row.term_unit == "day" else None,
            "minimum": pricing.MIN_VND, "maximum": pricing.MAX_VND,
            "users": plans.effective_counts(db).get((code, row.number), 0),
            "pending": pricing.pending(db, row)}


@router.post("/packages/{code}/pricing")
def publish_price(code: Code, body: pricing.Publication, admin: plans.PackageAdmin = Depends(editor)):
    return saved(admin, pricing.publish(admin, code, body))
