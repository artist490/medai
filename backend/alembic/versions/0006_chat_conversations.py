"""Диалоги чата, метаданные ответов и подтверждаемые действия агента.

Старая переписка переносится в один диалог «Ранее» на пользователя.
"""

import sqlalchemy as sa

from alembic import op

revision = '0006'
down_revision = '0005'
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    op.execute(
        """CREATE TABLE IF NOT EXISTS chat_conversations (
            id         INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            title      TEXT NOT NULL DEFAULT 'Новый диалог',
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        )"""
    )
    columns = {c['name'] for c in inspector.get_columns('chat_messages')}
    if 'conversation_id' not in columns:
        op.execute("ALTER TABLE chat_messages ADD COLUMN conversation_id INTEGER "
                   "REFERENCES chat_conversations(id) ON DELETE CASCADE")
    if 'meta' not in columns:
        op.execute("ALTER TABLE chat_messages ADD COLUMN meta TEXT")
    op.execute(
        """CREATE TABLE IF NOT EXISTS chat_actions (
            id              INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            conversation_id INTEGER REFERENCES chat_conversations(id) ON DELETE CASCADE,
            kind            TEXT NOT NULL CHECK (kind IN ('symptom_note', 'measurement')),
            payload         TEXT NOT NULL,
            status          TEXT NOT NULL DEFAULT 'pending'
                            CHECK (status IN ('pending', 'confirmed', 'cancelled', 'expired')),
            result_id       INTEGER,
            created_at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            expires_at      TEXT NOT NULL
        )"""
    )
    op.execute("CREATE INDEX IF NOT EXISTS idx_chat_conversation ON chat_messages (conversation_id, id)")
    op.execute("CREATE INDEX IF NOT EXISTS idx_chat_conv_user ON chat_conversations (user_id, updated_at DESC)")
    op.execute("CREATE INDEX IF NOT EXISTS idx_chat_actions_user ON chat_actions (user_id, id)")
    orphans = bind.execute(sa.text(
        "SELECT DISTINCT user_id FROM chat_messages WHERE conversation_id IS NULL")).fetchall()
    for (user_id,) in orphans:
        bind.execute(sa.text(
            "INSERT INTO chat_conversations (user_id, title) VALUES (:uid, 'Ранее')"), {"uid": user_id})
        conv_id = bind.execute(sa.text("SELECT last_insert_rowid()")).scalar()
        bind.execute(sa.text(
            "UPDATE chat_messages SET conversation_id = :cid "
            "WHERE user_id = :uid AND conversation_id IS NULL"), {"cid": conv_id, "uid": user_id})


def downgrade() -> None:
    # Диалоги и переписку не удаляем: откат схемы не должен терять данные пользователей.
    pass
