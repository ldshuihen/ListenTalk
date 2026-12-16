mod local_db;

use std::path::PathBuf;

use listentalk_core::{
    dictation::{check_dictation, DictationCheckResult},
    fsrs::FsrsScheduleOutcome,
    models::{
        BatchImportWordsResult, DashboardStats, DocumentItem, DueWordCard, ImportWordInput,
        ListeningMaterial, PracticeMode, WordbookSummary, WordItem, WordMasteryEntry,
    },
};
use local_db::{
    LocalBackupSnapshot, LocalDb, LocalSyncStatus, PendingSyncPayload, RestoreBackupResult,
};
use tauri::{Manager, State};

struct ClientState {
    db: LocalDb,
}

#[tauri::command]
fn get_dashboard_stats(state: State<'_, ClientState>) -> Result<DashboardStats, String> {
    state.db.get_dashboard_stats().map_err(|e| e.to_string())
}

#[tauri::command]
fn list_words(state: State<'_, ClientState>) -> Result<Vec<WordItem>, String> {
    state.db.list_words().map_err(|e| e.to_string())
}

#[tauri::command]
fn list_mastery_entries(state: State<'_, ClientState>) -> Result<Vec<WordMasteryEntry>, String> {
    state.db.list_mastery_entries().map_err(|e| e.to_string())
}

#[tauri::command]
fn get_due_cards(
    state: State<'_, ClientState>,
    limit: Option<usize>,
    wordbook: Option<String>,
    include_future: Option<bool>,
) -> Result<Vec<DueWordCard>, String> {
    state
        .db
        .get_due_cards(
            limit.unwrap_or(20),
            wordbook.as_deref(),
            include_future.unwrap_or(false),
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_wordbooks(state: State<'_, ClientState>) -> Result<Vec<WordbookSummary>, String> {
    state.db.list_wordbooks().map_err(|e| e.to_string())
}

#[tauri::command]
fn create_wordbook(
    state: State<'_, ClientState>,
    name: String,
    description: String,
    category: String,
) -> Result<WordbookSummary, String> {
    state
        .db
        .create_wordbook(&name, &description, &category)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_wordbook(state: State<'_, ClientState>, name: String) -> Result<(), String> {
    state.db.delete_wordbook(&name).map_err(|e| e.to_string())
}

#[tauri::command]
fn submit_review(
    state: State<'_, ClientState>,
    word_id: String,
    rating: u8,
    mode: PracticeMode,
    duration_ms: u32,
) -> Result<FsrsScheduleOutcome, String> {
    state
        .db
        .submit_review(&word_id, rating, mode, duration_ms)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_word_from_segment(
    state: State<'_, ClientState>,
    lemma: String,
    meaning_zh: String,
    phonetic_us: String,
    segment_id: String,
    source_sentence: String,
) -> Result<WordItem, String> {
    state
        .db
        .save_word_from_segment(&lemma, &meaning_zh, &phonetic_us, &segment_id, &source_sentence)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_listening_materials(state: State<'_, ClientState>) -> Vec<ListeningMaterial> {
    state.db.list_listening_materials()
}

#[tauri::command]
fn check_dictation_local(expected_text: String, actual_text: String) -> DictationCheckResult {
    check_dictation(&expected_text, &actual_text)
}

#[tauri::command]
fn get_sync_status(state: State<'_, ClientState>) -> Result<LocalSyncStatus, String> {
    state.db.get_sync_status().map_err(|e| e.to_string())
}

#[tauri::command]
fn collect_pending_sync(state: State<'_, ClientState>) -> Result<PendingSyncPayload, String> {
    state.db.collect_pending_sync().map_err(|e| e.to_string())
}

#[tauri::command]
fn mark_synced(
    state: State<'_, ClientState>,
    server_seq: i64,
    synced_at: String,
) -> Result<(), String> {
    state
        .db
        .mark_synced(server_seq, &synced_at)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_documents(state: State<'_, ClientState>) -> Result<Vec<DocumentItem>, String> {
    state.db.list_documents().map_err(|e| e.to_string())
}

#[tauri::command]
fn save_document(
    state: State<'_, ClientState>,
    title: String,
    file_type: String,
    content: String,
) -> Result<DocumentItem, String> {
    state
        .db
        .save_document(&title, &file_type, &content)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_document(state: State<'_, ClientState>, id: String) -> Result<(), String> {
    state.db.delete_document(&id).map_err(|e| e.to_string())
}

#[tauri::command]
fn batch_import_words(
    state: State<'_, ClientState>,
    items: Vec<ImportWordInput>,
    wordbook: String,
) -> Result<BatchImportWordsResult, String> {
    state
        .db
        .batch_import_words(&items, &wordbook)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn export_full_backup(state: State<'_, ClientState>) -> Result<LocalBackupSnapshot, String> {
    state.db.export_full_backup().map_err(|e| e.to_string())
}

#[tauri::command]
fn restore_full_backup(
    state: State<'_, ClientState>,
    snapshot: LocalBackupSnapshot,
) -> Result<RestoreBackupResult, String> {
    state
        .db
        .restore_full_backup(snapshot)
        .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let db_path: PathBuf = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| PathBuf::from("."))
                .join("listentalk_local.db");
            let db = LocalDb::open(&db_path)?;
            app.manage(ClientState { db });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_dashboard_stats,
            list_words,
            list_mastery_entries,
            get_due_cards,
            submit_review,
            save_word_from_segment,
            list_listening_materials,
            check_dictation_local,
            get_sync_status,
            collect_pending_sync,
            mark_synced,
            list_documents,
            save_document,
            delete_document,
            batch_import_words,
            list_wordbooks,
            create_wordbook,
            delete_wordbook,
            export_full_backup,
            restore_full_backup,
        ])
        .run(tauri::generate_context!())
        .expect("error while running ListenTalk Tauri application");
}
