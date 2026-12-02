import time
from collections import defaultdict, deque

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import (
    create_access_token,
    get_current_admin,
    hash_password,
    verify_password,
)
from app.db.models import User
from app.db.session import get_db

router = APIRouter(prefix="/api/admin/auth", tags=["admin-auth"])


class _AuthRateLimiter:
    """Sliding-window rate limiter for admin auth endpoints."""

    def __init__(self, max_attempts: int = 10, window_seconds: float = 60.0) -> None:
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self._attempts: dict[str, deque[float]] = defaultdict(deque)

    def _client_key(self, request: Request, suffix: str = "") -> str:
        forwarded = request.headers.get("x-forwarded-for", "")
        ip = forwarded.split(",")[0].strip() if forwarded else ""
        if not ip:
            ip = request.client.host if request.client else "unknown"
        return f"{ip}:{suffix}" if suffix else ip

    def check_and_record(self, request: Request, suffix: str = "") -> None:
        key = self._client_key(request, suffix)
        now = time.monotonic()
        cutoff = now - self.window_seconds
        if len(self._attempts) > 1000:
            stale_keys = [
                k for k, dq in self._attempts.items() if not dq or dq[-1] < cutoff
            ]
            for stale_key in stale_keys:
                self._attempts.pop(stale_key, None)
        window = self._attempts[key]
        while window and window[0] < cutoff:
            window.popleft()
        if len(window) >= self.max_attempts:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many authentication attempts. Please try again later.",
            )
        window.append(now)

    def reset(self, request: Request, suffix: str = "") -> None:
        self._attempts.pop(self._client_key(request, suffix), None)

    def clear(self) -> None:
        self._attempts.clear()


auth_rate_limiter = _AuthRateLimiter()


class AuthSetupRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class AuthLoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class AdminUserResponse(BaseModel):
    id: str
    email: str
    role: str
    is_active: bool


class AuthTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: AdminUserResponse


class AuthStatusResponse(BaseModel):
    setup_required: bool


@router.get("/status", response_model=AuthStatusResponse)
async def auth_status(db: AsyncSession = Depends(get_db)) -> AuthStatusResponse:
    """Check whether initial admin account setup is required."""
    count = await db.scalar(select(func.count()).select_from(User))
    return AuthStatusResponse(setup_required=(count or 0) == 0)


@router.post("/setup", response_model=AuthTokenResponse, status_code=status.HTTP_201_CREATED)
async def setup_admin(
    body: AuthSetupRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> AuthTokenResponse:
    """Create the initial admin account. Disabled once any user exists."""
    auth_rate_limiter.check_and_record(request, "setup")
    count = await db.scalar(select(func.count()).select_from(User))
    if (count or 0) > 0:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Initial setup already completed",
        )

    user = User(
        email=body.email.lower(),
        password_hash=hash_password(body.password),
        role="admin",
        is_active=True,
    )
    db.add(user)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Initial setup already completed",
        ) from exc
    await db.refresh(user)

    token = create_access_token(user.id, user.email, user.role)
    return AuthTokenResponse(
        access_token=token,
        user=AdminUserResponse(
            id=user.id,
            email=user.email,
            role=user.role,
            is_active=user.is_active,
        ),
    )


@router.post("/login", response_model=AuthTokenResponse)
async def login_admin(
    body: AuthLoginRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> AuthTokenResponse:
    """Authenticate an admin user and return a JWT access token."""
    email_norm = body.email.lower()
    auth_rate_limiter.check_and_record(request, f"login:{email_norm}")
    auth_rate_limiter.check_and_record(request, "login")

    result = await db.execute(select(User).where(User.email == email_norm))
    user = result.scalar_one_or_none()
    if user is None or not verify_password(body.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is disabled",
        )

    auth_rate_limiter.reset(request, f"login:{email_norm}")
    token = create_access_token(user.id, user.email, user.role)
    return AuthTokenResponse(
        access_token=token,
        user=AdminUserResponse(
            id=user.id,
            email=user.email,
            role=user.role,
            is_active=user.is_active,
        ),
    )


@router.get("/me", response_model=AdminUserResponse)
async def get_me(current_admin: User = Depends(get_current_admin)) -> AdminUserResponse:
    """Return the currently authenticated admin user."""
    return AdminUserResponse(
        id=current_admin.id,
        email=current_admin.email,
        role=current_admin.role,
        is_active=current_admin.is_active,
    )
