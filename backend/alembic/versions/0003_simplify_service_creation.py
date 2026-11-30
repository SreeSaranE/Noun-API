"""simplify service creation: remove provider slug and model display_name

Revision ID: 0003_simplify_service
Revises: 0002_models_upstream_idx
Create Date: 2026-11-29 00:00:00.000000

"""
import json
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0003_simplify_service"
down_revision: Union[str, None] = "0002_models_upstream_idx"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

json_type = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")


def upgrade() -> None:
    conn = op.get_bind()

    # 1. Deduplicate provider names and map old slugs -> names for applications.allowed_providers
    prov_rows = conn.execute(
        sa.text("SELECT id, name, slug FROM providers ORDER BY created_at ASC")
    ).fetchall()
    seen_names: set[str] = set()
    slug_to_name: dict[str, str] = {}

    for row in prov_rows:
        prov_id, name, slug = row[0], row[1], row[2]
        final_name = name
        if final_name in seen_names:
            candidate = f"{name} ({slug})"
            if candidate in seen_names:
                candidate = f"{name} ({prov_id[:8]})"
            final_name = candidate
            conn.execute(
                sa.text("UPDATE providers SET name = :name WHERE id = :id"),
                {"name": final_name, "id": prov_id},
            )
        seen_names.add(final_name)
        if slug:
            slug_to_name[slug] = final_name

    # Update applications.allowed_providers entries from slug -> provider name
    if slug_to_name:
        app_rows = conn.execute(
            sa.text("SELECT id, allowed_providers FROM applications WHERE allowed_providers IS NOT NULL")
        ).fetchall()
        for app_id, allowed_raw in app_rows:
            if isinstance(allowed_raw, str):
                try:
                    allowed_list = json.loads(allowed_raw)
                except ValueError:
                    continue
            else:
                allowed_list = allowed_raw
            if not isinstance(allowed_list, list):
                continue
            updated_list = [slug_to_name.get(item, item) for item in allowed_list]
            if updated_list != allowed_list:
                conn.execute(
                    sa.text(
                        "UPDATE applications SET allowed_providers = :val WHERE id = :id"
                    ).bindparams(sa.bindparam("val", type_=json_type)),
                    {"val": updated_list, "id": app_id},
                )

    with op.batch_alter_table("providers") as batch_op:
        batch_op.drop_index("ix_providers_slug")
        batch_op.drop_column("slug")
        batch_op.create_index("ix_providers_name", ["name"], unique=True)

    # 2. Backfill empty model.alias from display_name when unique, then drop display_name
    model_rows = conn.execute(
        sa.text("SELECT id, alias, display_name FROM models ORDER BY created_at ASC")
    ).fetchall()
    used_aliases: set[str] = {r[1] for r in model_rows if r[1]}
    for model_id, alias, display_name in model_rows:
        if not alias and display_name and display_name not in used_aliases:
            used_aliases.add(display_name)
            conn.execute(
                sa.text("UPDATE models SET alias = :alias WHERE id = :id"),
                {"alias": display_name, "id": model_id},
            )

    with op.batch_alter_table("models") as batch_op:
        batch_op.drop_column("display_name")


def downgrade() -> None:
    with op.batch_alter_table("models") as batch_op:
        batch_op.add_column(
            sa.Column("display_name", sa.String(length=160), nullable=False, server_default="")
        )

    conn = op.get_bind()
    conn.execute(
        sa.text("UPDATE models SET display_name = COALESCE(alias, upstream_name)")
    )

    with op.batch_alter_table("providers") as batch_op:
        batch_op.drop_index("ix_providers_name")
        batch_op.add_column(
            sa.Column("slug", sa.String(length=64), nullable=False, server_default="")
        )

    prov_rows = conn.execute(sa.text("SELECT id, name FROM providers")).fetchall()
    for prov_id, name in prov_rows:
        slug = "".join(ch if ch.isalnum() else "-" for ch in name.lower()).strip("-") or prov_id[:8]
        conn.execute(
            sa.text("UPDATE providers SET slug = :slug WHERE id = :id"),
            {"slug": slug[:64], "id": prov_id},
        )

    with op.batch_alter_table("providers") as batch_op:
        batch_op.create_index("ix_providers_slug", ["slug"], unique=True)
