"""add index on models.upstream_name

Revision ID: 0002_models_upstream_idx
Revises: 0001_initial
Create Date: 2026-11-29 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op

revision: str = "0002_models_upstream_idx"
down_revision: Union[str, None] = "0001_initial"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_index("ix_models_upstream_name", "models", ["upstream_name"], if_not_exists=True)


def downgrade() -> None:
    op.drop_index("ix_models_upstream_name", table_name="models")
