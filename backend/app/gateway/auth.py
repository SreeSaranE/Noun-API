from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.crypto import hash_client_api_key
from app.db.base import utc_now
from app.db.models import Application, ApplicationKey
from app.db.session import get_db

_gateway_bearer = HTTPBearer(auto_error=False)


async def authenticate_application(
    credentials: HTTPAuthorizationCredentials | None = Depends(_gateway_bearer),
    db: AsyncSession = Depends(get_db),
) -> Application:
    """Authenticate a client application using its am_ API key."""
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error": {"message": "Missing API key", "type": "authentication_error"}},
        )

    raw_key = credentials.credentials.strip()
    if not raw_key.startswith("am_"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error": {"message": "Invalid API key format", "type": "authentication_error"}},
        )

    key_hash = hash_client_api_key(raw_key)
    stmt = (
        select(ApplicationKey, Application)
        .join(Application, ApplicationKey.application_id == Application.id)
        .where(ApplicationKey.key_hash == key_hash)
    )
    row = (await db.execute(stmt)).first()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error": {"message": "Invalid API key", "type": "authentication_error"}},
        )

    app_key, application = row
    if not app_key.is_active or app_key.revoked_at is not None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error": {"message": "API key has been revoked", "type": "authentication_error"}},
        )
    if not application.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"error": {"message": "Application is disabled", "type": "permission_error"}},
        )

    now = utc_now()
    app_key.last_used_at = now
    application.last_request_at = now
    await db.commit()
    return application
