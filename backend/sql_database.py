# backend/sql_database.py
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import declarative_base

from config import DATABASE_URL
from utils.logger import setup_logger

logger = setup_logger(__name__)

# Global DB connection status (mirrors True-Data-QC connection.py)
db_status = {"connected": False, "error": None}

engine = None
AsyncSessionLocal = None

if DATABASE_URL:
    try:
        engine = create_async_engine(
            DATABASE_URL,
            echo=False,
            pool_size=20,
            max_overflow=30,
            pool_pre_ping=True,
            pool_recycle=3600,
        )
        AsyncSessionLocal = async_sessionmaker(
            bind=engine,
            class_=AsyncSession,
            expire_on_commit=False,
            autoflush=False,
        )
    except Exception as e:
        db_status["error"] = str(e)
        logger.error(f"Failed to create database engine: {e}")

# Base class for models
Base = declarative_base()


async def get_db():
    """
    Dependency to get a database session.
    Yields an AsyncSession.
    """
    if AsyncSessionLocal is None:
        raise RuntimeError(
            db_status.get("error") or "DATABASE_URL environment variable is missing or invalid"
        )

    async with AsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception as e:
            await session.rollback()
            logger.error(f"Database session error: {e}")
            raise
        finally:
            await session.close()


async def init_db():
    """
    Verify database connectivity on application startup (connection-only, no DDL).
    Database and table creation are handled separately by create_db.py and create_tables.py.
    """
    global db_status
    logger.info("Testing connection to database...")

    if engine:
        try:
            async with engine.connect() as conn:
                await conn.execute(text("SELECT 1"))
            db_status["connected"] = True
            db_status["error"] = None
            logger.info("Successfully connected to the database!")
        except Exception as e:
            db_status["connected"] = False
            db_status["error"] = str(e)
            logger.error(f"Database connection failed: {e}")
    else:
        db_status["connected"] = False
        if not db_status["error"]:
            db_status["error"] = "DATABASE_URL environment variable is missing or invalid"
        logger.error(db_status["error"])


async def close_db():
    """
    Close database connection.
    """
    if engine:
        await engine.dispose()
        logger.info("SQL Server connection closed.")
