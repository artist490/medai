"""Сохранённый признак срочности из движка правил."""

import sqlalchemy as sa

from alembic import op

revision = '0005'
down_revision = '0004'
branch_labels = None
depends_on = None


def upgrade() -> None:
    columns = {c['name'] for c in sa.inspect(op.get_bind()).get_columns('analyses')}
    if 'urgent' not in columns:
        op.execute('ALTER TABLE analyses ADD COLUMN urgent INTEGER CHECK (urgent IN (0, 1))')


def downgrade() -> None:
    # Сохранённый признак срочности не удаляем.
    pass
