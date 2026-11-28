from fastapi import APIRouter, Depends, HTTPException, status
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
    db: AsyncSession = Depends(get_db),
) -> AuthTokenResponse:
    """Create the initial admin account. Disabled once any user exists."""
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
    db: AsyncSession = Depends(get_db),
) -> AuthTokenResponse:
    """Authenticate an admin user and return a JWT access token."""
    result = await db.execute(select(User).where(User.email == body.email.lower()))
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
