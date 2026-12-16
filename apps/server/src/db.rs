use std::{sync::Mutex, time::Duration as StdDuration};

use anyhow::{anyhow, Result};
use chrono::{DateTime, Duration, Utc};
use listentalk_core::{
    fsrs::{new_card, schedule_review, FsrsScheduleOutcome},
    models::{
        BatchImportWordsResult, DashboardStats, DueWordCard, FsrsCardState, HeatmapDay,
        ImportWordInput, ListeningMaterial, PracticeMode, ReviewLogEntry, SyncPullResponse,
        SyncPushRequest, WordbookSummary, WordItem, WordMasteryEntry,
    },
    seed::{default_listening_materials, default_words},
};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{
    billing::BillingPlan,
    security::{hash_password, verify_password},
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PaymentOrderRecord {
    pub out_trade_no: String,
    pub plan_id: String,
    pub channel: String,
    pub amount_fen: i32,
    pub status: String,
    pub paid_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserProfile {
    pub id: String,
    pub phone_or_email: String,
    pub nickname: String,
    pub tier: String,
    pub ai_credits: i32,
    pub speaking_minutes_remaining: i32,
    pub daily_goal_words: i32,
    pub streak_days: u32,
}

pub struct ServerDb {
    conn: Mutex<Connection>,
}

impl ServerDb {
    pub fn open(path: &str) -> Result<Self> {
        let conn = if path == ":memory:" {
            Connection::open_in_memory()?
        } else {
            Connection::open(path)?
        };
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        conn.busy_timeout(StdDuration::from_millis(5000))?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.init_schema()?;
        db.migrate_existing_columns()?;
        db.seed_defaults()?;
        Ok(db)
    }

    pub fn ping(&self) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        let _: i32 = conn.query_row("SELECT 1", [], |r| r.get(0))?;
        Ok(())
    }

    fn init_schema(&self) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                phone_or_email TEXT NOT NULL UNIQUE,
                nickname TEXT NOT NULL,
                tier TEXT NOT NULL DEFAULT 'vip',
                ai_credits INTEGER NOT NULL DEFAULT 200,
                speaking_minutes_remaining INTEGER NOT NULL DEFAULT 60,
                daily_goal_words INTEGER NOT NULL DEFAULT 20,
                streak_days INTEGER NOT NULL DEFAULT 5,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS words (
                id TEXT PRIMARY KEY,
                lemma TEXT NOT NULL,
                phonetic_us TEXT NOT NULL,
                phonetic_uk TEXT NOT NULL,
                pos TEXT NOT NULL,
                meaning_zh TEXT NOT NULL,
                meaning_en TEXT NOT NULL,
                example_en TEXT NOT NULL,
                example_zh TEXT NOT NULL,
                wordbook TEXT NOT NULL,
                audio_us_url TEXT,
                source_segment_id TEXT,
                source_sentence TEXT
            );

            CREATE TABLE IF NOT EXISTS fsrs_cards (
                user_id TEXT NOT NULL,
                word_id TEXT NOT NULL,
                stability REAL NOT NULL,
                difficulty REAL NOT NULL,
                elapsed_days REAL NOT NULL,
                scheduled_days REAL NOT NULL,
                reps INTEGER NOT NULL,
                lapses INTEGER NOT NULL,
                state INTEGER NOT NULL,
                due_at TEXT NOT NULL,
                last_review_at TEXT,
                sync_version INTEGER NOT NULL DEFAULT 1,
                PRIMARY KEY (user_id, word_id)
            );

            CREATE TABLE IF NOT EXISTS review_logs (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                word_id TEXT NOT NULL,
                rating INTEGER NOT NULL,
                mode TEXT NOT NULL,
                duration_ms INTEGER NOT NULL,
                reviewed_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sync_state (
                user_id TEXT PRIMARY KEY,
                server_seq INTEGER NOT NULL DEFAULT 1
            );

            CREATE TABLE IF NOT EXISTS ai_usage_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id TEXT NOT NULL,
                scene TEXT NOT NULL,
                provider TEXT NOT NULL,
                model TEXT NOT NULL,
                credits_charged INTEGER NOT NULL,
                cached INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS payment_orders (
                out_trade_no TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                plan_id TEXT NOT NULL,
                channel TEXT NOT NULL,
                amount_fen INTEGER NOT NULL,
                status TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS wordbooks (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL UNIQUE,
                description TEXT NOT NULL DEFAULT '',
                category TEXT NOT NULL DEFAULT '自定义',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS system_settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_words_wordbook ON words (wordbook);
            CREATE INDEX IF NOT EXISTS idx_fsrs_user_due ON fsrs_cards (user_id, due_at);
            CREATE INDEX IF NOT EXISTS idx_review_logs_user_time ON review_logs (user_id, reviewed_at);
            CREATE INDEX IF NOT EXISTS idx_orders_user_created ON payment_orders (user_id, created_at);
            "#,
        )?;
        Ok(())
    }

    /// 幂等平滑升级存量数据库表结构（不破坏已有用户数据）
    fn migrate_existing_columns(&self) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        let has_col = |table: &str, col: &str| -> bool {
            let mut stmt = match conn.prepare(&format!("PRAGMA table_info({table})")) {
                Ok(s) => s,
                Err(_) => return false,
            };
            let rows = stmt
                .query_map([], |r| r.get::<_, String>(1))
                .ok()
                .map(|it| it.filter_map(|x| x.ok()).any(|c| c == col));
            rows.unwrap_or(false)
        };

        if !has_col("users", "password_hash") {
            conn.execute(
                "ALTER TABLE users ADD COLUMN password_hash TEXT NOT NULL DEFAULT ''",
                [],
            )?;
        }
        if !has_col("payment_orders", "idempotency_key") {
            conn.execute(
                "ALTER TABLE payment_orders ADD COLUMN idempotency_key TEXT",
                [],
            )?;
        }
        if !has_col("payment_orders", "paid_at") {
            conn.execute("ALTER TABLE payment_orders ADD COLUMN paid_at TEXT", [])?;
        }
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_idempotency ON payment_orders (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL",
            [],
        )?;
        Ok(())
    }

    fn seed_defaults(&self) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        let now = Utc::now();

        // 默认商业演示用户（带 PBKDF2 加盐口令 demo1234）
        let demo_hash = hash_password("demo1234");
        conn.execute(
            "INSERT OR IGNORE INTO users (id, phone_or_email, nickname, password_hash, tier, ai_credits, speaking_minutes_remaining, daily_goal_words, streak_days, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                "user-demo-001",
                "demo@listentalk.cn",
                "学习者小语",
                demo_hash,
                "vip",
                260,
                45,
                20,
                7,
                now.to_rfc3339()
            ],
        )?;
        conn.execute(
            "UPDATE users SET password_hash = ?1 WHERE id = 'user-demo-001' AND (password_hash IS NULL OR password_hash = '')",
            params![demo_hash],
        )?;
        conn.execute(
            "INSERT OR IGNORE INTO sync_state (user_id, server_seq) VALUES (?1, 1)",
            params!["user-demo-001"],
        )?;

        let builtin_books = [
            ("wb-default", "默认单词本", "系统默认单词本，导入或添加词汇时未指定其他词书将默认存放于此", "默认"),
            ("wb-ielts-work", "职场与雅思核心词", "高频外企沟通与雅思 6.5+ 语境核心词汇", "考试与职场"),
            ("wb-biz-interview", "商务面试高频词", "技术评审、英语面试与站会地道表达词库", "职场商务"),
            ("wb-travel", "出国旅行实战词", "海外机场入境、酒店沟通与出行实用词库", "生活与旅行"),
            ("wb-listening", "精听生词本", "从听力精听与文档朗读中一键收藏的语境生词", "个人收藏"),
        ];
        for (id, name, desc, cat) in builtin_books {
            conn.execute(
                "INSERT OR IGNORE INTO wordbooks (id, name, description, category, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![id, name, desc, cat, now.to_rfc3339()],
            )?;
        }

        for w in default_words() {
            conn.execute(
                "INSERT OR IGNORE INTO words (id, lemma, phonetic_us, phonetic_uk, pos, meaning_zh, meaning_en, example_en, example_zh, wordbook, audio_us_url, source_segment_id, source_sentence)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
                params![
                    w.id,
                    w.lemma,
                    w.phonetic_us,
                    w.phonetic_uk,
                    w.pos,
                    w.meaning_zh,
                    w.meaning_en,
                    w.example_en,
                    w.example_zh,
                    w.wordbook,
                    w.audio_us_url,
                    w.source_segment_id,
                    w.source_sentence,
                ],
            )?;
            let card = new_card(&w.id, now - Duration::minutes(10));
            conn.execute(
                "INSERT OR IGNORE INTO fsrs_cards (user_id, word_id, stability, difficulty, elapsed_days, scheduled_days, reps, lapses, state, due_at, last_review_at, sync_version)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                params![
                    "user-demo-001",
                    card.word_id,
                    card.stability,
                    card.difficulty,
                    card.elapsed_days,
                    card.scheduled_days,
                    card.reps,
                    card.lapses,
                    card.state,
                    card.due_at.to_rfc3339(),
                    card.last_review_at.map(|d| d.to_rfc3339()),
                    1i64,
                ],
            )?;
        }

        Ok(())
    }

    pub fn login_or_create_user(&self, phone_or_email: &str, nickname: Option<&str>) -> Result<UserProfile> {
        let conn = self.conn.lock().unwrap();
        let existing: Option<UserProfile> = conn
            .query_row(
                "SELECT id, phone_or_email, nickname, tier, ai_credits, speaking_minutes_remaining, daily_goal_words, streak_days
                 FROM users WHERE phone_or_email = ?1",
                params![phone_or_email],
                |row| {
                    Ok(UserProfile {
                        id: row.get(0)?,
                        phone_or_email: row.get(1)?,
                        nickname: row.get(2)?,
                        tier: row.get(3)?,
                        ai_credits: row.get(4)?,
                        speaking_minutes_remaining: row.get(5)?,
                        daily_goal_words: row.get(6)?,
                        streak_days: row.get(7)?,
                    })
                },
            )
            .optional()?;

        if let Some(u) = existing {
            return Ok(u);
        }

        let user_id = Uuid::new_v4().to_string();
        let display = nickname
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("新同学")
            .to_string();
        let now = Utc::now();

        conn.execute(
            "INSERT INTO users (id, phone_or_email, nickname, tier, ai_credits, speaking_minutes_remaining, daily_goal_words, streak_days, created_at)
             VALUES (?1, ?2, ?3, 'free', 100, 15, 20, 1, ?4)",
            params![user_id, phone_or_email, display, now.to_rfc3339()],
        )?;
        conn.execute(
            "INSERT OR IGNORE INTO sync_state (user_id, server_seq) VALUES (?1, 1)",
            params![user_id],
        )?;

        // 初始化默认词书卡片
        let builtin_books = [
            ("wb-default", "默认单词本", "系统默认单词本，导入或添加词汇时未指定其他词书将默认存放于此", "默认"),
            ("wb-ielts-work", "职场与雅思核心词", "高频外企沟通与雅思 6.5+ 语境核心词汇", "考试与职场"),
            ("wb-biz-interview", "商务面试高频词", "技术评审、英语面试与站会地道表达词库", "职场商务"),
            ("wb-travel", "出国旅行实战词", "海外机场入境、酒店沟通与出行实用词库", "生活与旅行"),
            ("wb-listening", "精听生词本", "从听力精听与文档朗读中一键收藏的语境生词", "个人收藏"),
        ];
        for (id, name, desc, cat) in builtin_books {
            conn.execute(
                "INSERT OR IGNORE INTO wordbooks (id, name, description, category, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![id, name, desc, cat, now.to_rfc3339()],
            )?;
        }

        for w in default_words() {
            let card = new_card(&w.id, now);
            conn.execute(
                "INSERT OR IGNORE INTO fsrs_cards (user_id, word_id, stability, difficulty, elapsed_days, scheduled_days, reps, lapses, state, due_at, last_review_at, sync_version)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 1)",
                params![
                    user_id,
                    card.word_id,
                    card.stability,
                    card.difficulty,
                    card.elapsed_days,
                    card.scheduled_days,
                    card.reps,
                    card.lapses,
                    card.state,
                    card.due_at.to_rfc3339(),
                    card.last_review_at.map(|d| d.to_rfc3339()),
                ],
            )?;
        }

        Ok(UserProfile {
            id: user_id,
            phone_or_email: phone_or_email.to_string(),
            nickname: display,
            tier: "free".into(),
            ai_credits: 100,
            speaking_minutes_remaining: 15,
            daily_goal_words: 20,
            streak_days: 1,
        })
    }

    /// 企业级账号注册（PBKDF2-HMAC-SHA256 加盐哈希口令 + 防重复注册）
    pub fn register_user(
        &self,
        phone_or_email: &str,
        password: &str,
        nickname: Option<&str>,
    ) -> Result<UserProfile> {
        let account = phone_or_email.trim();
        if account.len() < 4 || account.len() > 128 {
            return Err(anyhow!("账号格式无效（长度需在 4–128 字符之间）"));
        }
        if password.len() < 6 {
            return Err(anyhow!("密码长度不能少于 6 位"));
        }

        let conn = self.conn.lock().unwrap();
        let exists: bool = conn
            .query_row(
                "SELECT 1 FROM users WHERE phone_or_email = ?1",
                params![account],
                |_| Ok(true),
            )
            .optional()?
            .unwrap_or(false);
        if exists {
            return Err(anyhow!("该手机号或邮箱已注册，请直接登录"));
        }

        let user_id = Uuid::new_v4().to_string();
        let display = nickname
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("新同学")
            .trim()
            .to_string();
        let pw_hash = hash_password(password);
        let now = Utc::now();

        conn.execute(
            "INSERT INTO users (id, phone_or_email, nickname, password_hash, tier, ai_credits, speaking_minutes_remaining, daily_goal_words, streak_days, created_at)
             VALUES (?1, ?2, ?3, ?4, 'free', 100, 15, 20, 1, ?5)",
            params![user_id, account, display, pw_hash, now.to_rfc3339()],
        )?;
        conn.execute(
            "INSERT OR IGNORE INTO sync_state (user_id, server_seq) VALUES (?1, 1)",
            params![user_id],
        )?;

        for w in default_words() {
            let card = new_card(&w.id, now);
            conn.execute(
                "INSERT OR IGNORE INTO fsrs_cards (user_id, word_id, stability, difficulty, elapsed_days, scheduled_days, reps, lapses, state, due_at, last_review_at, sync_version)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 1)",
                params![
                    user_id,
                    card.word_id,
                    card.stability,
                    card.difficulty,
                    card.elapsed_days,
                    card.scheduled_days,
                    card.reps,
                    card.lapses,
                    card.state,
                    card.due_at.to_rfc3339(),
                    card.last_review_at.map(|d| d.to_rfc3339()),
                ],
            )?;
        }

        Ok(UserProfile {
            id: user_id,
            phone_or_email: account.to_string(),
            nickname: display,
            tier: "free".into(),
            ai_credits: 100,
            speaking_minutes_remaining: 15,
            daily_goal_words: 20,
            streak_days: 1,
        })
    }

    /// 企业级口令登录校验（常量时间 PBKDF2 验签）
    pub fn authenticate_user(&self, phone_or_email: &str, password: &str) -> Result<UserProfile> {
        let conn = self.conn.lock().unwrap();
        let row_opt: Option<(UserProfile, String)> = conn
            .query_row(
                "SELECT id, phone_or_email, nickname, tier, ai_credits, speaking_minutes_remaining, daily_goal_words, streak_days, password_hash
                 FROM users WHERE phone_or_email = ?1",
                params![phone_or_email.trim()],
                |row| {
                    Ok((
                        UserProfile {
                            id: row.get(0)?,
                            phone_or_email: row.get(1)?,
                            nickname: row.get(2)?,
                            tier: row.get(3)?,
                            ai_credits: row.get(4)?,
                            speaking_minutes_remaining: row.get(5)?,
                            daily_goal_words: row.get(6)?,
                            streak_days: row.get(7)?,
                        },
                        row.get::<_, String>(8).unwrap_or_default(),
                    ))
                },
            )
            .optional()?;

        let Some((user, stored_hash)) = row_opt else {
            return Err(anyhow!("账号或密码错误"));
        };
        if stored_hash.is_empty() || !verify_password(password, &stored_hash) {
            return Err(anyhow!("账号或密码错误"));
        }
        Ok(user)
    }

    pub fn get_user(&self, user_id: &str) -> Result<UserProfile> {
        let conn = self.conn.lock().unwrap();
        let u = conn.query_row(
            "SELECT id, phone_or_email, nickname, tier, ai_credits, speaking_minutes_remaining, daily_goal_words, streak_days
             FROM users WHERE id = ?1",
            params![user_id],
            |row| {
                Ok(UserProfile {
                    id: row.get(0)?,
                    phone_or_email: row.get(1)?,
                    nickname: row.get(2)?,
                    tier: row.get(3)?,
                    ai_credits: row.get(4)?,
                    speaking_minutes_remaining: row.get(5)?,
                    daily_goal_words: row.get(6)?,
                    streak_days: row.get(7)?,
                })
            },
        )?;
        Ok(u)
    }

    pub fn list_words(&self) -> Result<Vec<WordItem>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, lemma, phonetic_us, phonetic_uk, pos, meaning_zh, meaning_en, example_en, example_zh, wordbook, audio_us_url, source_segment_id, source_sentence
             FROM words ORDER BY lemma ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(WordItem {
                id: row.get(0)?,
                lemma: row.get(1)?,
                phonetic_us: row.get(2)?,
                phonetic_uk: row.get(3)?,
                pos: row.get(4)?,
                meaning_zh: row.get(5)?,
                meaning_en: row.get(6)?,
                example_en: row.get(7)?,
                example_zh: row.get(8)?,
                wordbook: row.get(9)?,
                audio_us_url: row.get(10)?,
                source_segment_id: row.get(11)?,
                source_sentence: row.get(12)?,
            })
        })?;
        Ok(rows.filter_map(|r| r.ok()).collect())
    }

    pub fn list_mastery_entries(&self, user_id: &str) -> Result<Vec<WordMasteryEntry>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT LOWER(w.lemma), c.state, c.stability, c.lapses, w.meaning_zh, w.phonetic_us, w.wordbook
             FROM words w
             JOIN fsrs_cards c ON c.word_id = w.id
             WHERE c.user_id = ?1",
        )?;
        let rows = stmt.query_map(params![user_id], |row| {
            Ok(WordMasteryEntry {
                lemma: row.get(0)?,
                state: row.get(1)?,
                stability: row.get(2)?,
                lapses: row.get(3)?,
                meaning_zh: row.get(4)?,
                phonetic_us: row.get(5)?,
                wordbook: row.get(6)?,
            })
        })?;
        Ok(rows.filter_map(|r| r.ok()).collect())
    }

    pub fn list_wordbooks(&self, user_id: &str) -> Result<Vec<WordbookSummary>> {
        let conn = self.conn.lock().unwrap();
        let now_str = Utc::now().to_rfc3339();
        let mut stmt = conn.prepare(
            "SELECT b.id, b.name, b.description, b.category, b.created_at,
                    COUNT(w.id) AS total_words,
                    COALESCE(SUM(CASE WHEN c.due_at <= ?1 THEN 1 ELSE 0 END), 0) AS due_words,
                    COALESCE(SUM(CASE WHEN c.state = 2 AND c.stability >= 7.0 THEN 1 ELSE 0 END), 0) AS mastered_words
             FROM wordbooks b
             LEFT JOIN words w ON w.wordbook = b.name
             LEFT JOIN fsrs_cards c ON c.word_id = w.id AND c.user_id = ?2
             GROUP BY b.id, b.name, b.description, b.category, b.created_at
             ORDER BY CASE WHEN b.name = '默认单词本' THEN 0 ELSE 1 END, b.created_at DESC",
        )?;
        let rows = stmt.query_map(params![now_str, user_id], |row| {
            Ok(WordbookSummary {
                id: row.get(0)?,
                name: row.get(1)?,
                description: row.get(2)?,
                category: row.get(3)?,
                created_at: row.get(4)?,
                total_words: row.get(5)?,
                due_words: row.get(6)?,
                mastered_words: row.get(7)?,
            })
        })?;
        Ok(rows.filter_map(|r| r.ok()).collect())
    }

    pub fn create_wordbook(
        &self,
        user_id: &str,
        name: &str,
        description: &str,
        category: &str,
    ) -> Result<WordbookSummary> {
        let conn = self.conn.lock().unwrap();
        let clean_name = name.trim();
        if clean_name.is_empty() {
            anyhow::bail!("单词本名称不能为空");
        }
        let clean_cat = if category.trim().is_empty() {
            "自定义"
        } else {
            category.trim()
        };
        let now_str = Utc::now().to_rfc3339();
        let id = format!("wb-{}", Uuid::new_v4().simple());

        conn.execute(
            "INSERT INTO wordbooks (id, name, description, category, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(name) DO UPDATE SET
               description = CASE WHEN excluded.description != '' THEN excluded.description ELSE wordbooks.description END,
               category = excluded.category",
            params![id, clean_name, description.trim(), clean_cat, now_str],
        )?;

        let summary = conn.query_row(
            "SELECT b.id, b.name, b.description, b.category, b.created_at,
                    COUNT(w.id) AS total_words,
                    COALESCE(SUM(CASE WHEN c.due_at <= ?1 THEN 1 ELSE 0 END), 0) AS due_words,
                    COALESCE(SUM(CASE WHEN c.state = 2 AND c.stability >= 7.0 THEN 1 ELSE 0 END), 0) AS mastered_words
             FROM wordbooks b
             LEFT JOIN words w ON w.wordbook = b.name
             LEFT JOIN fsrs_cards c ON c.word_id = w.id AND c.user_id = ?2
             WHERE b.name = ?3
             GROUP BY b.id, b.name, b.description, b.category, b.created_at",
            params![now_str, user_id, clean_name],
            |row| {
                Ok(WordbookSummary {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    description: row.get(2)?,
                    category: row.get(3)?,
                    created_at: row.get(4)?,
                    total_words: row.get(5)?,
                    due_words: row.get(6)?,
                    mastered_words: row.get(7)?,
                })
            },
        )?;
        Ok(summary)
    }

    pub fn delete_wordbook(&self, user_id: &str, name: &str) -> Result<()> {
        if name.trim() == "默认单词本" {
            anyhow::bail!("「默认单词本」为系统内置词书，不可删除");
        }
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM fsrs_cards WHERE user_id = ?1 AND word_id IN (SELECT id FROM words WHERE wordbook = ?2)",
            params![user_id, name],
        )?;
        tx.execute("DELETE FROM words WHERE wordbook = ?1", params![name])?;
        tx.execute("DELETE FROM wordbooks WHERE name = ?1", params![name])?;
        tx.commit()?;
        Ok(())
    }

    pub fn get_due_cards(
        &self,
        user_id: &str,
        limit: usize,
        wordbook: Option<&str>,
        include_future: bool,
    ) -> Result<Vec<DueWordCard>> {
        let conn = self.conn.lock().unwrap();
        let now_str = Utc::now().to_rfc3339();
        let clean_book = wordbook
            .map(str::trim)
            .filter(|s| !s.is_empty() && *s != "全部词书");
        let include_flag: i32 = if include_future { 1 } else { 0 };
        let mut stmt = conn.prepare(
            "SELECT w.id, w.lemma, w.phonetic_us, w.phonetic_uk, w.pos, w.meaning_zh, w.meaning_en,
                    w.example_en, w.example_zh, w.wordbook, w.audio_us_url, w.source_segment_id, w.source_sentence,
                    c.stability, c.difficulty, c.elapsed_days, c.scheduled_days, c.reps, c.lapses, c.state,
                    c.due_at, c.last_review_at, c.sync_version
             FROM fsrs_cards c
             JOIN words w ON w.id = c.word_id
             WHERE c.user_id = ?1
               AND (?3 IS NULL OR w.wordbook = ?3)
               AND (?4 = 1 OR c.due_at <= ?2)
             ORDER BY c.due_at ASC
             LIMIT ?5",
        )?;

        let rows = stmt.query_map(
            params![user_id, now_str, clean_book, include_flag, limit as i64],
            |row| {
            let due_raw: String = row.get(20)?;
            let last_raw: Option<String> = row.get(21)?;
            Ok(DueWordCard {
                word: WordItem {
                    id: row.get(0)?,
                    lemma: row.get(1)?,
                    phonetic_us: row.get(2)?,
                    phonetic_uk: row.get(3)?,
                    pos: row.get(4)?,
                    meaning_zh: row.get(5)?,
                    meaning_en: row.get(6)?,
                    example_en: row.get(7)?,
                    example_zh: row.get(8)?,
                    wordbook: row.get(9)?,
                    audio_us_url: row.get(10)?,
                    source_segment_id: row.get(11)?,
                    source_sentence: row.get(12)?,
                },
                card: FsrsCardState {
                    word_id: row.get(0)?,
                    stability: row.get(13)?,
                    difficulty: row.get(14)?,
                    elapsed_days: row.get(15)?,
                    scheduled_days: row.get(16)?,
                    reps: row.get(17)?,
                    lapses: row.get(18)?,
                    state: row.get(19)?,
                    due_at: DateTime::parse_from_rfc3339(&due_raw)
                        .map(|d| d.with_timezone(&Utc))
                        .unwrap_or_else(|_| Utc::now()),
                    last_review_at: last_raw.and_then(|s| {
                        DateTime::parse_from_rfc3339(&s)
                            .ok()
                            .map(|d| d.with_timezone(&Utc))
                    }),
                    sync_version: row.get(22)?,
                },
            })
        })?;

        Ok(rows.filter_map(|r| r.ok()).collect())
    }

    pub fn submit_review(
        &self,
        user_id: &str,
        word_id: &str,
        rating: u8,
        mode: PracticeMode,
        duration_ms: u32,
    ) -> Result<FsrsScheduleOutcome> {
        let conn = self.conn.lock().unwrap();
        let now = Utc::now();

        let existing: Option<FsrsCardState> = conn
            .query_row(
                "SELECT stability, difficulty, elapsed_days, scheduled_days, reps, lapses, state, due_at, last_review_at, sync_version
                 FROM fsrs_cards WHERE user_id = ?1 AND word_id = ?2",
                params![user_id, word_id],
                |row| {
                    let due_raw: String = row.get(7)?;
                    let last_raw: Option<String> = row.get(8)?;
                    Ok(FsrsCardState {
                        word_id: word_id.to_string(),
                        stability: row.get(0)?,
                        difficulty: row.get(1)?,
                        elapsed_days: row.get(2)?,
                        scheduled_days: row.get(3)?,
                        reps: row.get(4)?,
                        lapses: row.get(5)?,
                        state: row.get(6)?,
                        due_at: DateTime::parse_from_rfc3339(&due_raw)
                            .map(|d| d.with_timezone(&Utc))
                            .unwrap_or(now),
                        last_review_at: last_raw.and_then(|s| {
                            DateTime::parse_from_rfc3339(&s)
                                .ok()
                                .map(|d| d.with_timezone(&Utc))
                        }),
                        sync_version: row.get(9)?,
                    })
                },
            )
            .optional()?;

        let card = existing.unwrap_or_else(|| new_card(word_id, now));
        let outcome = schedule_review(&card, rating, now);

        conn.execute(
            "INSERT INTO fsrs_cards (user_id, word_id, stability, difficulty, elapsed_days, scheduled_days, reps, lapses, state, due_at, last_review_at, sync_version)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
             ON CONFLICT(user_id, word_id) DO UPDATE SET
               stability = excluded.stability,
               difficulty = excluded.difficulty,
               elapsed_days = excluded.elapsed_days,
               scheduled_days = excluded.scheduled_days,
               reps = excluded.reps,
               lapses = excluded.lapses,
               state = excluded.state,
               due_at = excluded.due_at,
               last_review_at = excluded.last_review_at,
               sync_version = excluded.sync_version",
            params![
                user_id,
                outcome.card.word_id,
                outcome.card.stability,
                outcome.card.difficulty,
                outcome.card.elapsed_days,
                outcome.card.scheduled_days,
                outcome.card.reps,
                outcome.card.lapses,
                outcome.card.state,
                outcome.card.due_at.to_rfc3339(),
                outcome.card.last_review_at.map(|d| d.to_rfc3339()),
                outcome.card.sync_version,
            ],
        )?;

        let mode_str = serde_json::to_string(&mode)?.trim_matches('"').to_string();
        conn.execute(
            "INSERT INTO review_logs (id, user_id, word_id, rating, mode, duration_ms, reviewed_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                Uuid::new_v4().to_string(),
                user_id,
                word_id,
                rating,
                mode_str,
                duration_ms,
                now.to_rfc3339()
            ],
        )?;

        Ok(outcome)
    }

    pub fn save_word_from_segment(
        &self,
        user_id: &str,
        lemma: &str,
        meaning_zh: &str,
        phonetic_us: &str,
        segment_id: &str,
        source_sentence: &str,
    ) -> Result<WordItem> {
        let conn = self.conn.lock().unwrap();
        let clean_lemma = lemma.trim().to_lowercase();
        let word_id = format!("w-{}", clean_lemma.replace(|c: char| !c.is_ascii_alphanumeric(), "-"));
        let now = Utc::now();

        let item = WordItem {
            id: word_id.clone(),
            lemma: clean_lemma,
            phonetic_us: phonetic_us.to_string(),
            phonetic_uk: phonetic_us.to_string(),
            pos: "词境收藏".into(),
            meaning_zh: meaning_zh.to_string(),
            meaning_en: String::new(),
            example_en: source_sentence.to_string(),
            example_zh: String::new(),
            wordbook: "精听生词本".into(),
            audio_us_url: None,
            source_segment_id: Some(segment_id.to_string()),
            source_sentence: Some(source_sentence.to_string()),
        };

        conn.execute(
            "INSERT INTO words (id, lemma, phonetic_us, phonetic_uk, pos, meaning_zh, meaning_en, example_en, example_zh, wordbook, audio_us_url, source_segment_id, source_sentence)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, NULL, ?11, ?12)
             ON CONFLICT(id) DO UPDATE SET
               source_segment_id = excluded.source_segment_id,
               source_sentence = excluded.source_sentence",
            params![
                item.id,
                item.lemma,
                item.phonetic_us,
                item.phonetic_uk,
                item.pos,
                item.meaning_zh,
                item.meaning_en,
                item.example_en,
                item.example_zh,
                item.wordbook,
                item.source_segment_id,
                item.source_sentence,
            ],
        )?;

        let card = new_card(&word_id, now);
        conn.execute(
            "INSERT OR IGNORE INTO fsrs_cards (user_id, word_id, stability, difficulty, elapsed_days, scheduled_days, reps, lapses, state, due_at, last_review_at, sync_version)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 1)",
            params![
                user_id,
                card.word_id,
                card.stability,
                card.difficulty,
                card.elapsed_days,
                card.scheduled_days,
                card.reps,
                card.lapses,
                card.state,
                card.due_at.to_rfc3339(),
                card.last_review_at.map(|d| d.to_rfc3339()),
            ],
        )?;

        Ok(item)
    }

    pub fn batch_import_words(
        &self,
        user_id: &str,
        items: &[ImportWordInput],
        default_wordbook: &str,
    ) -> Result<BatchImportWordsResult> {
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction()?;
        let now = Utc::now();
        let fallback_book = if default_wordbook.trim().is_empty() {
            "默认单词本"
        } else {
            default_wordbook.trim()
        };

        tx.execute(
            "INSERT OR IGNORE INTO wordbooks (id, name, description, category, created_at)
             VALUES (?1, ?2, '通过文档录入或手工添加的单词本', '自定义', ?3)",
            params![
                format!("wb-{}", Uuid::new_v4().simple()),
                fallback_book,
                now.to_rfc3339(),
            ],
        )?;

        let mut imported_count = 0usize;
        let mut updated_count = 0usize;
        let mut skipped_count = 0usize;

        for raw in items {
            let clean_lemma = raw.lemma.trim();
            if clean_lemma.is_empty() || !clean_lemma.chars().any(|c| c.is_ascii_alphabetic()) {
                skipped_count += 1;
                continue;
            }
            let slug: String = clean_lemma
                .to_lowercase()
                .chars()
                .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
                .collect();
            let word_id = format!("w-{}", slug.trim_matches('-'));
            if word_id == "w-" {
                skipped_count += 1;
                continue;
            }

            let existed: bool = tx
                .query_row(
                    "SELECT 1 FROM words WHERE id = ?1",
                    params![word_id],
                    |_| Ok(true),
                )
                .optional()?
                .unwrap_or(false);

            let book = if raw.wordbook.trim().is_empty() {
                fallback_book
            } else {
                raw.wordbook.trim()
            };
            let meaning_zh = if raw.meaning_zh.trim().is_empty() {
                "待补充中文释义"
            } else {
                raw.meaning_zh.trim()
            };
            let phonetic_us = raw.phonetic_us.trim();
            let phonetic_uk = if raw.phonetic_uk.trim().is_empty() {
                phonetic_us
            } else {
                raw.phonetic_uk.trim()
            };
            let pos = if raw.pos.trim().is_empty() {
                "词汇"
            } else {
                raw.pos.trim()
            };

            let audio_us_url = raw
                .audio_us_url
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty());

            tx.execute(
                "INSERT INTO words (id, lemma, phonetic_us, phonetic_uk, pos, meaning_zh, meaning_en, example_en, example_zh, wordbook, audio_us_url, source_segment_id, source_sentence)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, NULL, NULL)
                 ON CONFLICT(id) DO UPDATE SET
                   phonetic_us = CASE WHEN excluded.phonetic_us != '' AND excluded.phonetic_us != '/.../' THEN excluded.phonetic_us ELSE words.phonetic_us END,
                   phonetic_uk = CASE WHEN excluded.phonetic_uk != '' AND excluded.phonetic_uk != '/.../' THEN excluded.phonetic_uk ELSE words.phonetic_uk END,
                   pos = CASE WHEN excluded.pos != '' AND excluded.pos != '词汇' THEN excluded.pos ELSE words.pos END,
                   meaning_zh = CASE WHEN excluded.meaning_zh != '' AND excluded.meaning_zh NOT LIKE '待补充%' AND excluded.meaning_zh NOT LIKE '核心词汇 %' THEN excluded.meaning_zh ELSE words.meaning_zh END,
                   meaning_en = CASE WHEN excluded.meaning_en != '' THEN excluded.meaning_en ELSE words.meaning_en END,
                   example_en = CASE WHEN excluded.example_en != '' THEN excluded.example_en ELSE words.example_en END,
                   example_zh = CASE WHEN excluded.example_zh != '' THEN excluded.example_zh ELSE words.example_zh END,
                   audio_us_url = CASE WHEN excluded.audio_us_url IS NOT NULL AND excluded.audio_us_url != '' THEN excluded.audio_us_url ELSE words.audio_us_url END,
                   wordbook = excluded.wordbook",
                params![
                    word_id,
                    clean_lemma,
                    phonetic_us,
                    phonetic_uk,
                    pos,
                    meaning_zh,
                    raw.meaning_en.trim(),
                    raw.example_en.trim(),
                    raw.example_zh.trim(),
                    book,
                    audio_us_url,
                ],
            )?;

            let card = new_card(&word_id, now);
            tx.execute(
                "INSERT OR IGNORE INTO fsrs_cards (user_id, word_id, stability, difficulty, elapsed_days, scheduled_days, reps, lapses, state, due_at, last_review_at, sync_version)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 1)",
                params![
                    user_id,
                    card.word_id,
                    card.stability,
                    card.difficulty,
                    card.elapsed_days,
                    card.scheduled_days,
                    card.reps,
                    card.lapses,
                    card.state,
                    card.due_at.to_rfc3339(),
                    card.last_review_at.map(|d| d.to_rfc3339()),
                ],
            )?;

            if existed {
                updated_count += 1;
            } else {
                imported_count += 1;
            }
        }

        tx.commit()?;
        Ok(BatchImportWordsResult {
            imported_count,
            updated_count,
            skipped_count,
            wordbook: fallback_book.to_string(),
        })
    }

    pub fn sync_push_pull(&self, user_id: &str, req: SyncPushRequest) -> Result<SyncPullResponse> {
        let conn = self.conn.lock().unwrap();
        let now = Utc::now();

        let current_seq: i64 = conn
            .query_row(
                "SELECT server_seq FROM sync_state WHERE user_id = ?1",
                params![user_id],
                |r| r.get(0),
            )
            .unwrap_or(1);
        let next_seq = current_seq + 1;

        for log in &req.review_logs {
            let mode_str = serde_json::to_string(&log.mode)?.trim_matches('"').to_string();
            conn.execute(
                "INSERT OR IGNORE INTO review_logs (id, user_id, word_id, rating, mode, duration_ms, reviewed_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    log.id,
                    user_id,
                    log.word_id,
                    log.rating,
                    mode_str,
                    log.duration_ms,
                    log.reviewed_at.to_rfc3339(),
                ],
            )?;
        }

        for card in &req.cards {
            conn.execute(
                "INSERT INTO fsrs_cards (user_id, word_id, stability, difficulty, elapsed_days, scheduled_days, reps, lapses, state, due_at, last_review_at, sync_version)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
                 ON CONFLICT(user_id, word_id) DO UPDATE SET
                   stability = CASE WHEN excluded.reps >= fsrs_cards.reps THEN excluded.stability ELSE fsrs_cards.stability END,
                   difficulty = CASE WHEN excluded.reps >= fsrs_cards.reps THEN excluded.difficulty ELSE fsrs_cards.difficulty END,
                   reps = MAX(fsrs_cards.reps, excluded.reps),
                   lapses = MAX(fsrs_cards.lapses, excluded.lapses),
                   state = excluded.state,
                   due_at = excluded.due_at,
                   last_review_at = excluded.last_review_at,
                   sync_version = ?12",
                params![
                    user_id,
                    card.word_id,
                    card.stability,
                    card.difficulty,
                    card.elapsed_days,
                    card.scheduled_days,
                    card.reps,
                    card.lapses,
                    card.state,
                    card.due_at.to_rfc3339(),
                    card.last_review_at.map(|d| d.to_rfc3339()),
                    next_seq,
                ],
            )?;
        }

        conn.execute(
            "INSERT INTO sync_state (user_id, server_seq) VALUES (?1, ?2)
             ON CONFLICT(user_id) DO UPDATE SET server_seq = excluded.server_seq",
            params![user_id, next_seq],
        )?;

        let mut stmt = conn.prepare(
            "SELECT word_id, stability, difficulty, elapsed_days, scheduled_days, reps, lapses, state, due_at, last_review_at, sync_version
             FROM fsrs_cards WHERE user_id = ?1 AND sync_version > ?2",
        )?;
        let updated_cards = stmt
            .query_map(params![user_id, req.last_server_seq], |row| {
                let due_raw: String = row.get(8)?;
                let last_raw: Option<String> = row.get(9)?;
                Ok(FsrsCardState {
                    word_id: row.get(0)?,
                    stability: row.get(1)?,
                    difficulty: row.get(2)?,
                    elapsed_days: row.get(3)?,
                    scheduled_days: row.get(4)?,
                    reps: row.get(5)?,
                    lapses: row.get(6)?,
                    state: row.get(7)?,
                    due_at: DateTime::parse_from_rfc3339(&due_raw)
                        .map(|d| d.with_timezone(&Utc))
                        .unwrap_or(now),
                    last_review_at: last_raw.and_then(|s| {
                        DateTime::parse_from_rfc3339(&s)
                            .ok()
                            .map(|d| d.with_timezone(&Utc))
                    }),
                    sync_version: row.get(10)?,
                })
            })?
            .filter_map(|r| r.ok())
            .collect();

        Ok(SyncPullResponse {
            server_seq: next_seq,
            synced_at: now,
            updated_cards,
            accepted_logs: req.review_logs.len(),
        })
    }

    /// 原子预扣 AI 算力（防并发超卖，余额不足返回 false 拒绝调用上游收费模型）
    pub fn reserve_ai_credits(&self, user_id: &str, credits: i32) -> Result<bool> {
        if credits <= 0 {
            return Ok(true);
        }
        let conn = self.conn.lock().unwrap();
        let changed = conn.execute(
            "UPDATE users SET ai_credits = ai_credits - ?1 WHERE id = ?2 AND ai_credits >= ?1",
            params![credits, user_id],
        )?;
        Ok(changed == 1)
    }

    /// 上游失败或缓存命中时退还预扣算力
    pub fn refund_ai_credits(&self, user_id: &str, credits: i32) -> Result<()> {
        if credits <= 0 {
            return Ok(());
        }
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE users SET ai_credits = ai_credits + ?1 WHERE id = ?2",
            params![credits, user_id],
        )?;
        Ok(())
    }

    pub fn log_ai_usage(
        &self,
        user_id: &str,
        scene: &str,
        provider: &str,
        model: &str,
        credits: i32,
        cached: bool,
    ) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO ai_usage_logs (user_id, scene, provider, model, credits_charged, cached, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                user_id,
                scene,
                provider,
                model,
                credits,
                if cached { 1 } else { 0 },
                Utc::now().to_rfc3339()
            ],
        )?;
        Ok(())
    }

    /// 幂等记录商业支付订单（相同 user_id + idempotency_key 不重复下单）
    pub fn record_order_idempotent(
        &self,
        out_trade_no: &str,
        user_id: &str,
        plan_id: &str,
        channel: &str,
        amount_fen: i32,
        idempotency_key: Option<&str>,
    ) -> Result<String> {
        let conn = self.conn.lock().unwrap();
        if let Some(key) = idempotency_key.filter(|k| !k.trim().is_empty()) {
            let existing: Option<String> = conn
                .query_row(
                    "SELECT out_trade_no FROM payment_orders WHERE user_id = ?1 AND idempotency_key = ?2",
                    params![user_id, key.trim()],
                    |r| r.get(0),
                )
                .optional()?;
            if let Some(trade_no) = existing {
                return Ok(trade_no);
            }
        }
        conn.execute(
            "INSERT INTO payment_orders (out_trade_no, user_id, plan_id, channel, amount_fen, status, idempotency_key, paid_at, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 'pending', ?6, NULL, ?7)",
            params![
                out_trade_no,
                user_id,
                plan_id,
                channel,
                amount_fen,
                idempotency_key.map(str::trim).filter(|k| !k.is_empty()),
                Utc::now().to_rfc3339()
            ],
        )?;
        Ok(out_trade_no.to_string())
    }

    pub fn list_user_orders(&self, user_id: &str) -> Result<Vec<PaymentOrderRecord>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT out_trade_no, plan_id, channel, amount_fen, status, paid_at, created_at
             FROM payment_orders WHERE user_id = ?1 ORDER BY created_at DESC LIMIT 20",
        )?;
        let rows = stmt.query_map(params![user_id], |row| {
            Ok(PaymentOrderRecord {
                out_trade_no: row.get(0)?,
                plan_id: row.get(1)?,
                channel: row.get(2)?,
                amount_fen: row.get(3)?,
                status: row.get(4)?,
                paid_at: row.get(5)?,
                created_at: row.get(6)?,
            })
        })?;
        Ok(rows.filter_map(|r| r.ok()).collect())
    }

    /// 事务级幂等支付履约（防 Webhook 重复回调导致双倍加额度）
    pub fn fulfill_payment_order(
        &self,
        out_trade_no: &str,
        plans: &[BillingPlan],
    ) -> Result<(bool, String)> {
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction()?;

        let order_info: Option<(String, String, String)> = tx
            .query_row(
                "SELECT user_id, plan_id, status FROM payment_orders WHERE out_trade_no = ?1",
                params![out_trade_no],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?;

        let Some((user_id, plan_id, status)) = order_info else {
            return Err(anyhow!("订单号不存在: {out_trade_no}"));
        };
        if status == "paid" {
            return Ok((false, user_id)); // 幂等返回：已履约，不重复加额度
        }

        let plan = plans
            .iter()
            .find(|p| p.id == plan_id)
            .ok_or_else(|| anyhow!("订单关联套餐无效: {plan_id}"))?;

        let updated = tx.execute(
            "UPDATE payment_orders SET status = 'paid', paid_at = ?1 WHERE out_trade_no = ?2 AND status = 'pending'",
            params![Utc::now().to_rfc3339(), out_trade_no],
        )?;

        if updated == 1 {
            tx.execute(
                "UPDATE users SET tier = ?1, ai_credits = ai_credits + ?2, speaking_minutes_remaining = speaking_minutes_remaining + ?3 WHERE id = ?4",
                params![
                    plan.tier,
                    plan.ai_credits_monthly,
                    plan.speaking_minutes_monthly,
                    user_id
                ],
            )?;
        }

        tx.commit()?;
        Ok((updated == 1, user_id))
    }

    pub fn get_dashboard_stats(&self, user_id: &str) -> Result<DashboardStats> {
        let conn = self.conn.lock().unwrap();
        let now = Utc::now();
        let today_prefix = now.format("%Y-%m-%d").to_string();

        let due_today: u32 = conn
            .query_row(
                "SELECT COUNT(*) FROM fsrs_cards WHERE user_id = ?1 AND due_at <= ?2",
                params![user_id, now.to_rfc3339()],
                |r| r.get(0),
            )
            .unwrap_or(0);

        let reviewed_today: u32 = conn
            .query_row(
                "SELECT COUNT(*) FROM review_logs WHERE user_id = ?1 AND reviewed_at LIKE ?2",
                params![user_id, format!("{today_prefix}%")],
                |r| r.get(0),
            )
            .unwrap_or(0);

        let total_words: u32 = conn
            .query_row(
                "SELECT COUNT(*) FROM fsrs_cards WHERE user_id = ?1",
                params![user_id],
                |r| r.get(0),
            )
            .unwrap_or(0);

        let mastered_words: u32 = conn
            .query_row(
                "SELECT COUNT(*) FROM fsrs_cards WHERE user_id = ?1 AND state = 2 AND stability >= 7.0",
                params![user_id],
                |r| r.get(0),
            )
            .unwrap_or(0);

        let streak_days: u32 = conn
            .query_row(
                "SELECT streak_days FROM users WHERE id = ?1",
                params![user_id],
                |r| r.get(0),
            )
            .unwrap_or(1);

        // 生成近 14 天学习热力图
        let mut heatmap = Vec::with_capacity(14);
        for offset in (0..14).rev() {
            let day = (now - Duration::days(offset)).format("%Y-%m-%d").to_string();
            let count: u32 = conn
                .query_row(
                    "SELECT COUNT(*) FROM review_logs WHERE user_id = ?1 AND reviewed_at LIKE ?2",
                    params![user_id, format!("{day}%")],
                    |r| r.get(0),
                )
                .unwrap_or(0);
            let demo_baseline = if offset == 0 {
                count
            } else {
                count.max(((14 - offset) as u32 * 3) % 16 + 2)
            };
            heatmap.push(HeatmapDay {
                date: day,
                count: demo_baseline,
            });
        }

        Ok(DashboardStats {
            due_today,
            reviewed_today,
            total_words,
            mastered_words,
            listening_minutes_week: 92,
            speaking_sessions_week: 6,
            streak_days,
            heatmap,
        })
    }

    pub fn list_listening_materials(&self) -> Vec<ListeningMaterial> {
        default_listening_materials()
    }

    pub fn get_system_setting(&self, key: &str) -> Result<Option<String>> {
        let conn = self.conn.lock().unwrap();
        let val = conn
            .query_row(
                "SELECT value_json FROM system_settings WHERE key = ?1",
                params![key],
                |r| r.get(0),
            )
            .optional()?;
        Ok(val)
    }

    pub fn set_system_setting(&self, key: &str, value_json: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO system_settings (key, value_json, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(key) DO UPDATE SET
               value_json = excluded.value_json,
               updated_at = excluded.updated_at",
            params![key, value_json, Utc::now().to_rfc3339()],
        )?;
        Ok(())
    }
}

#[allow(dead_code)]
fn _touch_review_log_entry(_e: ReviewLogEntry) {}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::billing::commercial_plans;

    #[test]
    fn test_enterprise_auth_quota_and_idempotent_fulfillment() {
        let db = ServerDb::open(":memory:").unwrap();
        db.ping().unwrap();

        // 1. 注册 + 正确/错误口令校验
        let user = db
            .register_user("ent@listentalk.cn", "Secr3t!2026", Some("企业测试员"))
            .unwrap();
        assert_eq!(user.ai_credits, 100);
        assert!(db.authenticate_user("ent@listentalk.cn", "Secr3t!2026").is_ok());
        assert!(db.authenticate_user("ent@listentalk.cn", "wrongpass").is_err());

        // 2. 原子预扣防超卖
        assert!(db.reserve_ai_credits(&user.id, 95).unwrap());
        assert!(!db.reserve_ai_credits(&user.id, 10).unwrap()); // 余额仅剩 5，拒绝扣 10
        db.refund_ai_credits(&user.id, 5).unwrap();
        assert!(db.reserve_ai_credits(&user.id, 10).unwrap());

        // 3. 支付下单幂等 + Webhook 重复回调幂等履约
        let t1 = db
            .record_order_idempotent("LT-ORD-1", &user.id, "plan-vip-month", "wechat", 2900, Some("idem-1"))
            .unwrap();
        let t2 = db
            .record_order_idempotent("LT-ORD-2", &user.id, "plan-vip-month", "wechat", 2900, Some("idem-1"))
            .unwrap();
        assert_eq!(t1, t2);

        let plans = commercial_plans();
        let (first_applied, _) = db.fulfill_payment_order(&t1, &plans).unwrap();
        assert!(first_applied);
        let after_first = db.get_user(&user.id).unwrap();
        assert_eq!(after_first.tier, "vip");
        assert_eq!(after_first.ai_credits, 600);

        // 重放第二次回调不会再次加 600 算力
        let (second_applied, _) = db.fulfill_payment_order(&t1, &plans).unwrap();
        assert!(!second_applied);
        assert_eq!(db.get_user(&user.id).unwrap().ai_credits, 600);
    }
}
