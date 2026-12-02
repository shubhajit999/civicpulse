"""CivicPulse FastAPI application entrypoint."""

from fastapi import FastAPI, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.v1 import api_router
from app.core.config import get_settings
from app.database import verify_database_connection


def create_app() -> FastAPI:
    """Create and configure the local CivicPulse FastAPI application."""
    settings = get_settings()

    application = FastAPI(
        title=settings.APP_NAME,
        version="0.1.0",
        debug=settings.DEBUG,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @application.get("/health", tags=["Health"])
    def health_check() -> JSONResponse:
        """Report local API and PostgreSQL health without exposing credentials."""
        db_ok, _ = verify_database_connection()
        if db_ok:
            return JSONResponse(
                status_code=status.HTTP_200_OK,
                content={"status": "ok", "database": "connected"},
            )
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"status": "degraded", "database": "unavailable"},
        )

    application.include_router(api_router, prefix="/api/v1")
    return application


app = create_app()
