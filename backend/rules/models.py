# backend/rules/models.py
import uuid
from sqlalchemy import Column, Integer, String, DateTime, ForeignKey, Text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from sql_database import Base


def generate_uuid() -> str:
    return str(uuid.uuid4())


class GLRRegistry(Base):
    __tablename__ = "glr_registries"

    id = Column(String(64), primary_key=True)
    guideline_id = Column(String(255), nullable=False, index=True)
    guideline_name = Column(String(500), nullable=False)
    version_label = Column(String(255), nullable=True)
    lender = Column(String(255), nullable=True)
    prompt_version = Column(String(64), nullable=True)
    registry_json = Column(Text, nullable=False)
    rejected_json = Column(Text, nullable=True)
    log_json = Column(Text, nullable=True)
    created_by = Column(String(255), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    reviews = relationship("GLRRuleReview", back_populates="registry", cascade="all, delete-orphan")
    runs = relationship("GLRRun", back_populates="registry", cascade="all, delete-orphan")


class GLRRuleReview(Base):
    __tablename__ = "glr_rule_reviews"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    registry_id = Column(String(64), ForeignKey("glr_registries.id", ondelete="CASCADE"), nullable=False)
    rule_id = Column(String(128), nullable=False)
    from_status = Column(String(64), nullable=True)
    to_status = Column(String(64), nullable=False)
    changed_by = Column(String(255), nullable=False)
    changed_at = Column(DateTime(timezone=True), server_default=func.now())
    comment = Column(Text, nullable=True)

    registry = relationship("GLRRegistry", back_populates="reviews")


class GLRRun(Base):
    __tablename__ = "glr_runs"

    id = Column(String(64), primary_key=True)
    registry_id = Column(String(64), ForeignKey("glr_registries.id", ondelete="CASCADE"), nullable=False, index=True)
    tape_filename = Column(String(500), nullable=False)
    started_by = Column(String(255), nullable=True)
    started_at = Column(DateTime(timezone=True), server_default=func.now())
    status = Column(String(64), nullable=False, default="completed")
    summary_json = Column(Text, nullable=False)
    loan_list_json = Column(Text, nullable=False)
    loan_list_xlsx_path = Column(String(1000), nullable=True)

    registry = relationship("GLRRegistry", back_populates="runs")
    loans = relationship("GLRRunLoan", back_populates="run", cascade="all, delete-orphan")


class GLRRunLoan(Base):
    __tablename__ = "glr_run_loans"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    run_id = Column(String(64), ForeignKey("glr_runs.id", ondelete="CASCADE"), nullable=False, index=True)
    loan_ref = Column(String(128), nullable=False)
    outcome = Column(String(32), nullable=False)
    fail_count = Column(Integer, nullable=False, default=0)
    review_count = Column(Integer, nullable=False, default=0)
    pass_count = Column(Integer, nullable=False, default=0)
    data_missing_count = Column(Integer, nullable=False, default=0)
    detail_json = Column(Text, nullable=False)
    pdf_path = Column(String(1000), nullable=True)

    run = relationship("GLRRun", back_populates="loans")
