-- ListenTalk 生产环境 PostgreSQL 数据库初始化脚本（适用于阿里云 RDS PostgreSQL 15+）
-- 包含：用户与会员权益、词库与语境闭环、FSRS 复习状态与日志、听力素材、口语记录、AI 成本审计与商业订单

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    phone_or_email VARCHAR(128) NOT NULL UNIQUE,
    nickname VARCHAR(64) NOT NULL,
    password_hash TEXT NOT NULL,
    tier VARCHAR(16) NOT NULL DEFAULT 'free', -- free | vip | pro
    ai_credits INTEGER NOT NULL DEFAULT 50,
    speaking_minutes_remaining INTEGER NOT NULL DEFAULT 10,
    daily_goal_words INTEGER NOT NULL DEFAULT 20,
    streak_days INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wordbooks (
    id VARCHAR(64) PRIMARY KEY,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(64) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category VARCHAR(32) NOT NULL DEFAULT '自定义',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, name)
);

CREATE TABLE IF NOT EXISTS words (
    id VARCHAR(64) PRIMARY KEY,
    lemma VARCHAR(128) NOT NULL,
    phonetic_us VARCHAR(128) NOT NULL DEFAULT '',
    phonetic_uk VARCHAR(128) NOT NULL DEFAULT '',
    pos VARCHAR(64) NOT NULL DEFAULT '',
    meaning_zh TEXT NOT NULL,
    meaning_en TEXT NOT NULL DEFAULT '',
    example_en TEXT NOT NULL DEFAULT '',
    example_zh TEXT NOT NULL DEFAULT '',
    wordbook VARCHAR(64) NOT NULL DEFAULT '个人生词本',
    audio_us_url TEXT,
    source_segment_id VARCHAR(64),
    source_sentence TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_words_lemma ON words (LOWER(lemma));

CREATE TABLE IF NOT EXISTS fsrs_cards (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    word_id VARCHAR(64) NOT NULL REFERENCES words(id) ON DELETE CASCADE,
    stability DOUBLE PRECISION NOT NULL DEFAULT 0,
    difficulty DOUBLE PRECISION NOT NULL DEFAULT 0,
    elapsed_days DOUBLE PRECISION NOT NULL DEFAULT 0,
    scheduled_days DOUBLE PRECISION NOT NULL DEFAULT 0,
    reps INTEGER NOT NULL DEFAULT 0,
    lapses INTEGER NOT NULL DEFAULT 0,
    state SMALLINT NOT NULL DEFAULT 0,
    due_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_review_at TIMESTAMPTZ,
    sync_version BIGINT NOT NULL DEFAULT 1,
    PRIMARY KEY (user_id, word_id)
);
CREATE INDEX IF NOT EXISTS idx_fsrs_cards_due ON fsrs_cards (user_id, due_at);
CREATE INDEX IF NOT EXISTS idx_fsrs_cards_sync ON fsrs_cards (user_id, sync_version);

CREATE TABLE IF NOT EXISTS review_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    word_id VARCHAR(64) NOT NULL REFERENCES words(id) ON DELETE CASCADE,
    rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 4),
    mode VARCHAR(16) NOT NULL, -- read | spell | cloze | sentence
    duration_ms INTEGER NOT NULL DEFAULT 0,
    reviewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_review_logs_user_date ON review_logs (user_id, reviewed_at DESC);

CREATE TABLE IF NOT EXISTS media_assets (
    id VARCHAR(64) PRIMARY KEY,
    title VARCHAR(256) NOT NULL,
    subtitle TEXT NOT NULL DEFAULT '',
    category VARCHAR(64) NOT NULL,
    level VARCHAR(32) NOT NULL,
    accent VARCHAR(8) NOT NULL DEFAULT 'US',
    duration_sec INTEGER NOT NULL DEFAULT 0,
    audio_cdn_url TEXT,
    is_official BOOLEAN NOT NULL DEFAULT TRUE,
    owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS transcript_segments (
    id VARCHAR(64) PRIMARY KEY,
    media_id VARCHAR(64) NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
    seq_index INTEGER NOT NULL,
    start_ms BIGINT NOT NULL,
    end_ms BIGINT NOT NULL,
    en_text TEXT NOT NULL,
    zh_text TEXT NOT NULL DEFAULT '',
    key_words JSONB NOT NULL DEFAULT '[]'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_segments_media_seq ON transcript_segments (media_id, seq_index);

CREATE TABLE IF NOT EXISTS word_occurrences (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    word_id VARCHAR(64) NOT NULL REFERENCES words(id) ON DELETE CASCADE,
    segment_id VARCHAR(64) NOT NULL REFERENCES transcript_segments(id) ON DELETE CASCADE,
    saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, word_id, segment_id)
);

CREATE TABLE IF NOT EXISTS speaking_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    mode VARCHAR(24) NOT NULL, -- shadowing | roleplay | retell
    scenario_id VARCHAR(64) NOT NULL,
    provider VARCHAR(32) NOT NULL, -- iflytek | chivox | qwen-omni | deepseek
    pronunciation_score REAL,
    duration_sec INTEGER NOT NULL DEFAULT 0,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_speaking_user_created ON speaking_sessions (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ai_usage_logs (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    scene VARCHAR(32) NOT NULL, -- context_lookup | grade_sentence | roleplay | omni_realtime | ise_assess
    provider VARCHAR(32) NOT NULL,
    model VARCHAR(64) NOT NULL,
    prompt_tokens INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    credits_charged INTEGER NOT NULL DEFAULT 0,
    estimated_cost_cny NUMERIC(10, 6) NOT NULL DEFAULT 0,
    cached BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_usage_user_created ON ai_usage_logs (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS payment_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    out_trade_no VARCHAR(64) NOT NULL UNIQUE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plan_id VARCHAR(32) NOT NULL,
    channel VARCHAR(16) NOT NULL, -- wechat | alipay
    amount_fen INTEGER NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'pending', -- pending | paid | closed | refunded
    paid_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
