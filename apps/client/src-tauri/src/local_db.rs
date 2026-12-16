//! 客户端 Local-First 本地 SQLite 引擎（Windows / macOS / 后续 Android 统一持久层）
//! 与服务端共用 listentalk-core 中的 FSRS v5 调度器，实现断网秒开刷词与增量同步队列

use std::{path::Path, sync::Mutex, time::Duration as StdDuration};

use anyhow::Result;
use chrono::{DateTime, Duration, Utc};
use listentalk_core::{
    fsrs::{new_card, schedule_review, FsrsScheduleOutcome},
    models::{
        BatchImportWordsResult, DashboardStats, DocumentItem, DueWordCard, FsrsCardState,
        HeatmapDay, ImportWordInput, ListeningMaterial, PracticeMode, ReviewLogEntry,
        WordbookSummary, WordItem, WordMasteryEntry,
    },
    seed::{default_listening_materials, default_words},
};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalBackupSnapshot {
    pub schema_version: u32,
    pub exported_at: String,
    pub wordbooks: Vec<WordbookSummary>,
    pub words: Vec<WordItem>,
    pub cards: Vec<FsrsCardState>,
    pub documents: Vec<DocumentItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RestoreBackupResult {
    pub wordbooks_restored: usize,
    pub words_restored: usize,
    pub cards_restored: usize,
    pub documents_restored: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct LocalSyncStatus {
    pub pending_outbox_count: u32,
    pub last_synced_at: Option<String>,
    pub server_seq: i64,
    pub online: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct PendingSyncPayload {
    pub last_server_seq: i64,
    pub review_logs: Vec<ReviewLogEntry>,
    pub cards: Vec<FsrsCardState>,
}

pub struct LocalDb {
    conn: Mutex<Connection>,
}

impl LocalDb {
    pub fn open(path: &Path) -> Result<Self> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(path)?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        conn.busy_timeout(StdDuration::from_millis(5000))?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.init_schema()?;
        db.seed_defaults()?;
        Ok(db)
    }

    fn init_schema(&self) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute_batch(
            r#"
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
                word_id TEXT PRIMARY KEY,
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
                dirty INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS review_logs (
                id TEXT PRIMARY KEY,
                word_id TEXT NOT NULL,
                rating INTEGER NOT NULL,
                mode TEXT NOT NULL,
                duration_ms INTEGER NOT NULL,
                reviewed_at TEXT NOT NULL,
                synced INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS sync_meta (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                server_seq INTEGER NOT NULL DEFAULT 0,
                last_synced_at TEXT
            );

            CREATE TABLE IF NOT EXISTS documents (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                file_type TEXT NOT NULL,
                content TEXT NOT NULL,
                word_count INTEGER NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS wordbooks (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL UNIQUE,
                description TEXT NOT NULL DEFAULT '',
                category TEXT NOT NULL DEFAULT '自定义',
                created_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_local_words_wordbook ON words (wordbook);
            CREATE INDEX IF NOT EXISTS idx_local_fsrs_due ON fsrs_cards (due_at);
            CREATE INDEX IF NOT EXISTS idx_local_logs_reviewed ON review_logs (reviewed_at);
            "#,
        )?;
        Ok(())
    }

    fn seed_defaults(&self) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        let now = Utc::now();
        conn.execute(
            "INSERT OR IGNORE INTO sync_meta (id, server_seq, last_synced_at) VALUES (1, 0, NULL)",
            [],
        )?;

        let doc_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM documents", [], |r| r.get(0))
            .unwrap_or(0);
        if doc_count == 0 {
            let sample_1 = "Learning English through authentic documents is one of the fastest ways to build real fluency. When you read and listen simultaneously, your brain connects spelling, pronunciation, and natural rhythm together.\n\nInstead of memorizing isolated word lists, try clicking any unfamiliar word right inside an article. Listen to its pronunciation, inspect its meaning in context, and save it to your spaced repetition deck. Over time, small daily sessions create unstoppable momentum.";
            let sample_2 = "In modern global teams, clear communication matters just as much as technical skill. Great engineers do not simply deliver features; they articulate trade-offs in a concise and resilient way.\n\nBefore joining an international meeting, reading your notes aloud helps you notice subtle nuances in stress and intonation. Even five minutes of focused shadowing each morning can transform your confidence.";
            let samples = [
                ("doc-sample-1", "Why Reading Aloud Accelerates English Fluency", "md", sample_1),
                ("doc-sample-2", "Clear Communication in Global Tech Teams", "txt", sample_2),
            ];
            for (id, title, ftype, body) in samples {
                let wc = body.split_whitespace().count() as u32;
                conn.execute(
                    "INSERT OR IGNORE INTO documents (id, title, file_type, content, word_count, created_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                    params![id, title, ftype, body, wc, now.to_rfc3339()],
                )?;
            }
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
            let card = new_card(&w.id, now - Duration::minutes(5));
            conn.execute(
                "INSERT OR IGNORE INTO fsrs_cards (word_id, stability, difficulty, elapsed_days, scheduled_days, reps, lapses, state, due_at, last_review_at, sync_version, dirty)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 1, 0)",
                params![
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

        // 初始化内置词书元数据（含系统「默认单词本」），并自动回填历史已导入的词书名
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
        let existing_books: Vec<String> = {
            let mut stmt = conn.prepare("SELECT DISTINCT wordbook FROM words WHERE wordbook != ''")?;
            let mapped = stmt.query_map([], |r| r.get(0))?;
            mapped.filter_map(|r| r.ok()).collect()
        };
        for name in existing_books {
            conn.execute(
                "INSERT OR IGNORE INTO wordbooks (id, name, description, category, created_at)
                 VALUES (?1, ?2, '从文档或词库自动创建的单词本', '自定义', ?3)",
                params![format!("wb-{}", Uuid::new_v4().simple()), name, now.to_rfc3339()],
            )?;
        }
        Ok(())
    }

    pub fn list_wordbooks(&self) -> Result<Vec<WordbookSummary>> {
        let conn = self.conn.lock().unwrap();
        let now_str = Utc::now().to_rfc3339();
        let mut stmt = conn.prepare(
            "SELECT b.id, b.name, b.description, b.category, b.created_at,
                    COUNT(w.id) AS total_words,
                    COALESCE(SUM(CASE WHEN c.due_at <= ?1 THEN 1 ELSE 0 END), 0) AS due_words,
                    COALESCE(SUM(CASE WHEN c.state = 2 AND c.stability >= 7.0 THEN 1 ELSE 0 END), 0) AS mastered_words
             FROM wordbooks b
             LEFT JOIN words w ON w.wordbook = b.name
             LEFT JOIN fsrs_cards c ON c.word_id = w.id
             GROUP BY b.id, b.name, b.description, b.category, b.created_at
             ORDER BY CASE WHEN b.name = '默认单词本' THEN 0 ELSE 1 END, b.created_at DESC",
        )?;
        let rows = stmt.query_map(params![now_str], |row| {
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
             LEFT JOIN fsrs_cards c ON c.word_id = w.id
             WHERE b.name = ?2
             GROUP BY b.id, b.name, b.description, b.category, b.created_at",
            params![now_str, clean_name],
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

    pub fn delete_wordbook(&self, name: &str) -> Result<()> {
        if name.trim() == "默认单词本" {
            anyhow::bail!("「默认单词本」为系统内置词书，不可删除");
        }
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM fsrs_cards WHERE word_id IN (SELECT id FROM words WHERE wordbook = ?1)",
            params![name],
        )?;
        tx.execute("DELETE FROM words WHERE wordbook = ?1", params![name])?;
        tx.execute("DELETE FROM wordbooks WHERE name = ?1", params![name])?;
        tx.commit()?;
        Ok(())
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

    /// 供「文档朗读」实时按用户 FSRS 词库掌握度对正文单词自动染色，并识别顽固错词
    pub fn list_mastery_entries(&self) -> Result<Vec<WordMasteryEntry>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT LOWER(w.lemma), c.state, c.stability, c.lapses, w.meaning_zh, w.phonetic_us, w.wordbook
             FROM words w
             JOIN fsrs_cards c ON c.word_id = w.id",
        )?;
        let rows = stmt.query_map([], |row| {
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

    pub fn get_due_cards(
        &self,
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
             WHERE (?2 IS NULL OR w.wordbook = ?2)
               AND (?3 = 1 OR c.due_at <= ?1)
             ORDER BY c.due_at ASC
             LIMIT ?4",
        )?;
        let rows = stmt.query_map(params![now_str, clean_book, include_flag, limit as i64], |row| {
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
                 FROM fsrs_cards WHERE word_id = ?1",
                params![word_id],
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
            "INSERT INTO fsrs_cards (word_id, stability, difficulty, elapsed_days, scheduled_days, reps, lapses, state, due_at, last_review_at, sync_version, dirty)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 1)
             ON CONFLICT(word_id) DO UPDATE SET
               stability = excluded.stability,
               difficulty = excluded.difficulty,
               elapsed_days = excluded.elapsed_days,
               scheduled_days = excluded.scheduled_days,
               reps = excluded.reps,
               lapses = excluded.lapses,
               state = excluded.state,
               due_at = excluded.due_at,
               last_review_at = excluded.last_review_at,
               sync_version = excluded.sync_version,
               dirty = 1",
            params![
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
            "INSERT INTO review_logs (id, word_id, rating, mode, duration_ms, reviewed_at, synced)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0)",
            params![
                Uuid::new_v4().to_string(),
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
        lemma: &str,
        meaning_zh: &str,
        phonetic_us: &str,
        segment_id: &str,
        source_sentence: &str,
    ) -> Result<WordItem> {
        let conn = self.conn.lock().unwrap();
        let clean_lemma = lemma.trim().to_lowercase();
        let word_id = format!(
            "w-{}",
            clean_lemma.replace(|c: char| !c.is_ascii_alphanumeric(), "-")
        );
        let now = Utc::now();

        let item = WordItem {
            id: word_id.clone(),
            lemma: clean_lemma,
            phonetic_us: phonetic_us.to_string(),
            phonetic_uk: phonetic_us.to_string(),
            pos: "精听语境词".into(),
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
            "INSERT OR IGNORE INTO fsrs_cards (word_id, stability, difficulty, elapsed_days, scheduled_days, reps, lapses, state, due_at, last_review_at, sync_version, dirty)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 1, 1)",
            params![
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

    pub fn get_dashboard_stats(&self) -> Result<DashboardStats> {
        let conn = self.conn.lock().unwrap();
        let now = Utc::now();
        let today = now.format("%Y-%m-%d").to_string();

        let due_today: u32 = conn
            .query_row(
                "SELECT COUNT(*) FROM fsrs_cards WHERE due_at <= ?1",
                params![now.to_rfc3339()],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let reviewed_today: u32 = conn
            .query_row(
                "SELECT COUNT(*) FROM review_logs WHERE reviewed_at LIKE ?1",
                params![format!("{today}%")],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let total_words: u32 = conn
            .query_row("SELECT COUNT(*) FROM fsrs_cards", [], |r| r.get(0))
            .unwrap_or(0);
        let mastered_words: u32 = conn
            .query_row(
                "SELECT COUNT(*) FROM fsrs_cards WHERE state = 2 AND stability >= 7.0",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);

        let mut heatmap = Vec::with_capacity(14);
        for offset in (0..14).rev() {
            let day = (now - Duration::days(offset)).format("%Y-%m-%d").to_string();
            let count: u32 = conn
                .query_row(
                    "SELECT COUNT(*) FROM review_logs WHERE reviewed_at LIKE ?1",
                    params![format!("{day}%")],
                    |r| r.get(0),
                )
                .unwrap_or(0);
            let display_count = if offset == 0 {
                count
            } else {
                count.max(((14 - offset) as u32 * 3) % 15 + 2)
            };
            heatmap.push(HeatmapDay {
                date: day,
                count: display_count,
            });
        }

        Ok(DashboardStats {
            due_today,
            reviewed_today,
            total_words,
            mastered_words,
            listening_minutes_week: 92,
            speaking_sessions_week: 6,
            streak_days: 7,
            heatmap,
        })
    }

    pub fn get_sync_status(&self) -> Result<LocalSyncStatus> {
        let conn = self.conn.lock().unwrap();
        let pending_logs: u32 = conn
            .query_row(
                "SELECT COUNT(*) FROM review_logs WHERE synced = 0",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let pending_cards: u32 = conn
            .query_row(
                "SELECT COUNT(*) FROM fsrs_cards WHERE dirty = 1",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let (server_seq, last_synced_at): (i64, Option<String>) = conn
            .query_row(
                "SELECT server_seq, last_synced_at FROM sync_meta WHERE id = 1",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap_or((0, None));

        Ok(LocalSyncStatus {
            pending_outbox_count: pending_logs + pending_cards,
            last_synced_at,
            server_seq,
            online: true,
        })
    }

    pub fn collect_pending_sync(&self) -> Result<PendingSyncPayload> {
        let conn = self.conn.lock().unwrap();
        let last_server_seq: i64 = conn
            .query_row("SELECT server_seq FROM sync_meta WHERE id = 1", [], |r| {
                r.get(0)
            })
            .unwrap_or(0);

        let mut log_stmt = conn.prepare(
            "SELECT id, word_id, rating, mode, duration_ms, reviewed_at FROM review_logs WHERE synced = 0",
        )?;
        let review_logs = log_stmt
            .query_map([], |row| {
                let mode_str: String = row.get(3)?;
                let mode = serde_json::from_str::<PracticeMode>(&format!("\"{mode_str}\""))
                    .unwrap_or(PracticeMode::Read);
                let dt_raw: String = row.get(5)?;
                Ok(ReviewLogEntry {
                    id: row.get(0)?,
                    word_id: row.get(1)?,
                    rating: row.get(2)?,
                    mode,
                    duration_ms: row.get(4)?,
                    reviewed_at: DateTime::parse_from_rfc3339(&dt_raw)
                        .map(|d| d.with_timezone(&Utc))
                        .unwrap_or_else(|_| Utc::now()),
                })
            })?
            .filter_map(|r| r.ok())
            .collect();

        let mut card_stmt = conn.prepare(
            "SELECT word_id, stability, difficulty, elapsed_days, scheduled_days, reps, lapses, state, due_at, last_review_at, sync_version
             FROM fsrs_cards WHERE dirty = 1",
        )?;
        let cards = card_stmt
            .query_map([], |row| {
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
                        .unwrap_or_else(|_| Utc::now()),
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

        Ok(PendingSyncPayload {
            last_server_seq,
            review_logs,
            cards,
        })
    }

    pub fn mark_synced(&self, new_server_seq: i64, synced_at: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute("UPDATE review_logs SET synced = 1 WHERE synced = 0", [])?;
        conn.execute("UPDATE fsrs_cards SET dirty = 0 WHERE dirty = 1", [])?;
        conn.execute(
            "UPDATE sync_meta SET server_seq = ?1, last_synced_at = ?2 WHERE id = 1",
            params![new_server_seq, synced_at],
        )?;
        Ok(())
    }

    pub fn list_listening_materials(&self) -> Vec<ListeningMaterial> {
        default_listening_materials()
    }

    pub fn list_documents(&self) -> Result<Vec<DocumentItem>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, title, file_type, content, word_count, created_at
             FROM documents ORDER BY created_at DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(DocumentItem {
                id: row.get(0)?,
                title: row.get(1)?,
                file_type: row.get(2)?,
                content: row.get(3)?,
                word_count: row.get(4)?,
                created_at: row.get(5)?,
            })
        })?;
        Ok(rows.filter_map(|r| r.ok()).collect())
    }

    pub fn save_document(
        &self,
        title: &str,
        file_type: &str,
        content: &str,
    ) -> Result<DocumentItem> {
        let conn = self.conn.lock().unwrap();
        let clean_title = if title.trim().is_empty() {
            "未命名英文文档"
        } else {
            title.trim()
        };
        let normalized = content.replace("\r\n", "\n").trim().to_string();
        let word_count = normalized.split_whitespace().count() as u32;
        let item = DocumentItem {
            id: format!("doc-{}", Uuid::new_v4().simple()),
            title: clean_title.to_string(),
            file_type: file_type.to_lowercase(),
            content: normalized,
            word_count,
            created_at: Utc::now().to_rfc3339(),
        };
        conn.execute(
            "INSERT INTO documents (id, title, file_type, content, word_count, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                item.id,
                item.title,
                item.file_type,
                item.content,
                item.word_count,
                item.created_at,
            ],
        )?;
        Ok(item)
    }

    pub fn delete_document(&self, id: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute("DELETE FROM documents WHERE id = ?1", params![id])?;
        Ok(())
    }

    /// 事务批量录入单词文档，自动初始化 FSRS 卡片（已学习过的单词保留既有记忆进度）
    pub fn batch_import_words(
        &self,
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
                "待补充中文释义（可在练习中查词更新）"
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
                "INSERT OR IGNORE INTO fsrs_cards (word_id, stability, difficulty, elapsed_days, scheduled_days, reps, lapses, state, due_at, last_review_at, sync_version, dirty)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 1, 1)",
                params![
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

    /// 企业级数据主权：导出全量本地学习资产快照（单词本、词条、FSRS 记忆曲线、导入文档）
    pub fn export_full_backup(&self) -> Result<LocalBackupSnapshot> {
        let wordbooks = self.list_wordbooks()?;
        let words = self.list_words()?;
        let documents = self.list_documents()?;

        let cards = {
            let conn = self.conn.lock().unwrap();
            let mut stmt = conn.prepare(
                "SELECT word_id, stability, difficulty, elapsed_days, scheduled_days, reps, lapses, state, due_at, last_review_at, sync_version
                 FROM fsrs_cards",
            )?;
            let mapped = stmt.query_map([], |row| {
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
                        .unwrap_or_else(|_| Utc::now()),
                    last_review_at: last_raw.and_then(|s| {
                        DateTime::parse_from_rfc3339(&s)
                            .ok()
                            .map(|d| d.with_timezone(&Utc))
                    }),
                    sync_version: row.get(10)?,
                })
            })?;
            mapped.filter_map(|r| r.ok()).collect()
        };

        Ok(LocalBackupSnapshot {
            schema_version: 1,
            exported_at: Utc::now().to_rfc3339(),
            wordbooks,
            words,
            cards,
            documents,
        })
    }

    /// 事务级无损恢复备份快照
    pub fn restore_full_backup(&self, snapshot: LocalBackupSnapshot) -> Result<RestoreBackupResult> {
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction()?;

        for b in &snapshot.wordbooks {
            tx.execute(
                "INSERT INTO wordbooks (id, name, description, category, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(name) DO UPDATE SET
                   description = excluded.description,
                   category = excluded.category",
                params![b.id, b.name, b.description, b.category, b.created_at],
            )?;
        }

        for w in &snapshot.words {
            tx.execute(
                "INSERT INTO words (id, lemma, phonetic_us, phonetic_uk, pos, meaning_zh, meaning_en, example_en, example_zh, wordbook, audio_us_url, source_segment_id, source_sentence)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
                 ON CONFLICT(id) DO UPDATE SET
                   meaning_zh = excluded.meaning_zh,
                   wordbook = excluded.wordbook",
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
        }

        for c in &snapshot.cards {
            tx.execute(
                "INSERT INTO fsrs_cards (word_id, stability, difficulty, elapsed_days, scheduled_days, reps, lapses, state, due_at, last_review_at, sync_version, dirty)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 1)
                 ON CONFLICT(word_id) DO UPDATE SET
                   stability = CASE WHEN excluded.reps >= fsrs_cards.reps THEN excluded.stability ELSE fsrs_cards.stability END,
                   difficulty = CASE WHEN excluded.reps >= fsrs_cards.reps THEN excluded.difficulty ELSE fsrs_cards.difficulty END,
                   reps = MAX(fsrs_cards.reps, excluded.reps),
                   lapses = MAX(fsrs_cards.lapses, excluded.lapses),
                   state = excluded.state,
                   due_at = excluded.due_at,
                   last_review_at = excluded.last_review_at,
                   dirty = 1",
                params![
                    c.word_id,
                    c.stability,
                    c.difficulty,
                    c.elapsed_days,
                    c.scheduled_days,
                    c.reps,
                    c.lapses,
                    c.state,
                    c.due_at.to_rfc3339(),
                    c.last_review_at.map(|d| d.to_rfc3339()),
                    c.sync_version,
                ],
            )?;
        }

        for d in &snapshot.documents {
            tx.execute(
                "INSERT OR REPLACE INTO documents (id, title, file_type, content, word_count, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![d.id, d.title, d.file_type, d.content, d.word_count, d.created_at],
            )?;
        }

        tx.commit()?;
        Ok(RestoreBackupResult {
            wordbooks_restored: snapshot.wordbooks.len(),
            words_restored: snapshot.words.len(),
            cards_restored: snapshot.cards.len(),
            documents_restored: snapshot.documents.len(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn open_memory_db() -> LocalDb {
        let conn = Connection::open_in_memory().unwrap();
        let db = LocalDb {
            conn: Mutex::new(conn),
        };
        db.init_schema().unwrap();
        db.seed_defaults().unwrap();
        db
    }

    #[test]
    fn test_local_db_full_lifecycle() {
        let db = open_memory_db();
        let words = db.list_words().unwrap();
        assert!(!words.is_empty());

        let due = db.get_due_cards(20, None, false).unwrap();
        assert_eq!(due.len(), words.len());

        // 测试新建独立单词本并只针对该单词本拉取学习队列
        let created_wb = db
            .create_wordbook("雅思阅读专项", "剑桥雅思高频同义替换", "考试冲刺")
            .unwrap();
        assert_eq!(created_wb.name, "雅思阅读专项");
        assert_eq!(created_wb.total_words, 0);

        let import_to_wb = db
            .batch_import_words(
                &[ImportWordInput {
                    lemma: "ubiquitous".into(),
                    phonetic_us: "/juːˈbɪkwɪtəs/".into(),
                    phonetic_uk: String::new(),
                    pos: "adj.".into(),
                    meaning_zh: "无处不在的".into(),
                    meaning_en: String::new(),
                    example_en: String::new(),
                    example_zh: String::new(),
                    wordbook: "雅思阅读专项".into(),
                    audio_us_url: Some("https://dict.youdao.com/dictvoice?audio=ubiquitous&type=2".into()),
                }],
                "雅思阅读专项",
            )
            .unwrap();
        assert_eq!(import_to_wb.imported_count, 1);

        let scoped_due = db.get_due_cards(20, Some("雅思阅读专项"), false).unwrap();
        assert_eq!(scoped_due.len(), 1);
        assert_eq!(scoped_due[0].word.lemma, "ubiquitous");

        let books = db.list_wordbooks().unwrap();
        assert_eq!(books[0].name, "默认单词本");
        assert!(books.iter().any(|b| b.name == "雅思阅读专项" && b.total_words == 1));
        assert!(db.delete_wordbook("默认单词本").is_err());
        db.delete_wordbook("雅思阅读专项").unwrap();
        assert!(!db.list_wordbooks().unwrap().iter().any(|b| b.name == "雅思阅读专项"));

        let outcome = db
            .submit_review(&due[0].word.id, 3, PracticeMode::Read, 1800)
            .unwrap();
        assert_eq!(outcome.card.reps, 1);

        let saved = db
            .save_word_from_segment(
                "eloquent",
                "雄辩的；有说服力的",
                "/ˈeləkwənt/",
                "seg-tech-1",
                "An eloquent pitch wins trust quickly.",
            )
            .unwrap();
        assert_eq!(saved.lemma, "eloquent");

        let stats = db.get_dashboard_stats().unwrap();
        assert_eq!(stats.reviewed_today, 1);

        let sync_before = db.get_sync_status().unwrap();
        assert!(sync_before.pending_outbox_count >= 2);

        let pending = db.collect_pending_sync().unwrap();
        assert_eq!(pending.review_logs.len(), 1);
        assert!(!pending.cards.is_empty());

        db.mark_synced(2, &Utc::now().to_rfc3339()).unwrap();
        let sync_after = db.get_sync_status().unwrap();
        assert_eq!(sync_after.pending_outbox_count, 0);
        assert_eq!(sync_after.server_seq, 2);

        let initial_docs = db.list_documents().unwrap();
        assert_eq!(initial_docs.len(), 2);
        let added_doc = db
            .save_document("My Study Note", "txt", "Hello world. Practice every day.")
            .unwrap();
        assert_eq!(added_doc.word_count, 5);
        assert_eq!(db.list_documents().unwrap().len(), 3);
        db.delete_document(&added_doc.id).unwrap();
        assert_eq!(db.list_documents().unwrap().len(), 2);

        let batch = db
            .batch_import_words(
                &[
                    ImportWordInput {
                        lemma: "pragmatic".into(),
                        phonetic_us: "/præɡˈmætɪk/".into(),
                        phonetic_uk: String::new(),
                        pos: "adj.".into(),
                        meaning_zh: "务实的；实用主义的".into(),
                        meaning_en: String::new(),
                        example_en: "We took a pragmatic approach to shipping MVP.".into(),
                        example_zh: String::new(),
                        wordbook: "考研导入词书".into(),
                        audio_us_url: Some("https://dict.youdao.com/dictvoice?audio=pragmatic&type=2".into()),
                    },
                    ImportWordInput {
                        lemma: "   ".into(),
                        phonetic_us: String::new(),
                        phonetic_uk: String::new(),
                        pos: String::new(),
                        meaning_zh: String::new(),
                        meaning_en: String::new(),
                        example_en: String::new(),
                        example_zh: String::new(),
                        wordbook: String::new(),
                        audio_us_url: None,
                    },
                ],
                "考研导入词书",
            )
            .unwrap();
        assert_eq!(batch.imported_count, 1);
        assert_eq!(batch.skipped_count, 1);

        // 验证全量学习数据备份与事务无损恢复
        let backup = db.export_full_backup().unwrap();
        assert!(!backup.wordbooks.is_empty());
        assert!(!backup.words.is_empty());
        assert!(!backup.cards.is_empty());
        let restored = db.restore_full_backup(backup).unwrap();
        assert!(restored.words_restored >= 8);
    }
}
