"""Add soft-delete timestamps and canonical model_id attribution on requests.

Revision ID: 0004_soft_delete_model_attr
Revises: 0003_simplify_service
Create Date: 2026-12-03 00:00:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004_soft_delete_model_attr"
down_revision: str | None = "0003_simplify_service"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    conn = op.get_bind()
    dialect = conn.dialect.name

    # 1. Add deleted_at to providers, provider_keys, applications, models
    for table in ("providers", "provider_keys", "applications", "models"):
        with op.batch_alter_table(table) as batch_op:
            batch_op.add_column(sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))
            batch_op.create_index(f"ix_{table}_deleted_at", ["deleted_at"])

    # 2. Replace full unique indexes/constraints with partial unique indexes (WHERE deleted_at IS NULL)
    if dialect == "postgresql":
        op.execute("DROP INDEX IF EXISTS ix_providers_name")
        op.execute("ALTER TABLE providers DROP CONSTRAINT IF EXISTS providers_name_key")
        op.create_index("ix_providers_name", "providers", ["name"], unique=False)
        op.create_index(
            "uq_providers_name_active",
            "providers",
            ["name"],
            unique=True,
            postgresql_where=sa.text("deleted_at IS NULL"),
        )

        op.execute("ALTER TABLE applications DROP CONSTRAINT IF EXISTS applications_name_key")
        op.execute("DROP INDEX IF EXISTS ix_applications_name")
        op.create_index(
            "uq_applications_name_active",
            "applications",
            ["name"],
            unique=True,
            postgresql_where=sa.text("deleted_at IS NULL"),
        )

        op.execute("DROP INDEX IF EXISTS ix_models_alias")
        op.execute("ALTER TABLE models DROP CONSTRAINT IF EXISTS models_alias_key")
        op.create_index("ix_models_alias", "models", ["alias"], unique=False)
        op.create_index(
            "uq_models_alias_active",
            "models",
            ["alias"],
            unique=True,
            postgresql_where=sa.text("deleted_at IS NULL AND alias IS NOT NULL"),
        )
    else:
        with op.batch_alter_table("providers") as batch_op:
            batch_op.drop_index("ix_providers_name")
            batch_op.create_index("ix_providers_name", ["name"], unique=False)
        op.create_index(
            "uq_providers_name_active",
            "providers",
            ["name"],
            unique=True,
            sqlite_where=sa.text("deleted_at IS NULL"),
        )
        op.create_index(
            "uq_applications_name_active",
            "applications",
            ["name"],
            unique=True,
            sqlite_where=sa.text("deleted_at IS NULL"),
        )
        with op.batch_alter_table("models") as batch_op:
            batch_op.drop_index("ix_models_alias")
            batch_op.create_index("ix_models_alias", ["alias"], unique=False)
        op.create_index(
            "uq_models_alias_active",
            "models",
            ["alias"],
            unique=True,
            sqlite_where=sa.text("deleted_at IS NULL AND alias IS NOT NULL"),
        )

    # 3. Add canonical model_id FK to requests
    with op.batch_alter_table("requests") as batch_op:
        batch_op.add_column(
            sa.Column(
                "model_id",
                sa.String(length=36),
                sa.ForeignKey("models.id", ondelete="SET NULL"),
                nullable=True,
            )
        )
        batch_op.create_index("ix_requests_model_id", ["model_id"])

    # 4. Best-effort backfill of requests.model_id for existing rows
    conn.execute(
        sa.text(
            """
            UPDATE requests
            SET model_id = (
                SELECT m.id
                FROM models m
                WHERE m.alias = requests.model_requested
                  AND m.deleted_at IS NULL
                LIMIT 1
            )
            WHERE requests.model_id IS NULL
            """
        )
    )
    conn.execute(
        sa.text(
            """
            UPDATE requests
            SET model_id = (
                SELECT m.id
                FROM models m
                WHERE m.provider_id = requests.provider_id
                  AND m.upstream_name = COALESCE(requests.model_resolved, requests.model_requested)
                  AND m.deleted_at IS NULL
                ORDER BY m.created_at ASC
                LIMIT 1
            )
            WHERE requests.model_id IS NULL
              AND requests.provider_id IS NOT NULL
            """
        )
    )


def downgrade() -> None:
    with op.batch_alter_table("requests") as batch_op:
        batch_op.drop_index("ix_requests_model_id")
        batch_op.drop_column("model_id")

    op.drop_index("uq_models_alias_active", table_name="models")
    op.drop_index("uq_applications_name_active", table_name="applications")
    op.drop_index("uq_providers_name_active", table_name="providers")

    for table in ("models", "applications", "provider_keys", "providers"):
        with op.batch_alter_table(table) as batch_op:
            batch_op.drop_index(f"ix_{table}_deleted_at")
            batch_op.drop_column("deleted_at")
