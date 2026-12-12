//! Document layout & contact-sheet disk cache (Layer 1 text-block index + Layer 2 visual sheets).
//!
//! Files live under `<app_cache_dir>/doc-index/`, keyed by SHA-256 of `(path, file_len, mtime_nanos)`.
//! An edited original automatically hashes to a new key, so stale indexes or contact sheets are never served.

use crate::Shared;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU32, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager};

const CACHE_CAP: u64 = 128 * 1024 * 1024;
const PRUNE_EVERY: u32 = 24;
const MAX_INDEX_BYTES: usize = 4 * 1024 * 1024;
const MAX_SHEET_B64_BYTES: usize = 3 * 1024 * 1024;

pub struct DocIndexCache {
    dir: PathBuf,
    writes: AtomicU32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CachedSheet {
    pub base64: String,
    pub width: u32,
    pub height: u32,
}

pub fn cache_key(path: &str, len: u64, modified_nanos: u128) -> String {
    let mut hasher = Sha256::new();
    hasher.update(b"doc-index-v1\0");
    hasher.update(path.as_bytes());
    hasher.update(b"\0");
    hasher.update(len.to_le_bytes());
    hasher.update(modified_nanos.to_le_bytes());
    hasher.finalize()[..16].iter().map(|b| format!("{b:02x}")).collect()
}

fn file_key(path_id: &str, file: &Path) -> Result<String, String> {
    let meta = fs::metadata(file).map_err(|_| "Could not inspect document file.".to_string())?;
    if !meta.is_file() {
        return Err("Target is not a regular file.".to_string());
    }
    let nanos = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    Ok(cache_key(path_id, meta.len(), nanos))
}

pub(crate) fn resolve_authorized_file(app: &AppHandle, path: &str) -> Result<PathBuf, String> {
    let shared = app.state::<Shared>();
    let (planned, authorized) = {
        let store = shared.lock().map_err(|_| "Reading state is unavailable.".to_string())?;
        let planned = store.catalog.as_ref().and_then(|c| c.plan(&store.saved.library, path).ok());
        (planned, store.authorized_files.clone())
    };
    if let Some(resolved) = planned.and_then(|orig| orig.open().ok()) {
        return Ok(resolved);
    }
    let raw = PathBuf::from(path);
    if !authorized.contains(&raw) {
        return Err("This document has not been authorized on this machine.".into());
    }
    let canon = crate::catalog::canonical_file(&raw)?;
    if !authorized.contains(&canon) {
        return Err("This document has not been authorized on this machine.".into());
    }
    Ok(canon)
}

fn prune_plan(mut entries: Vec<(SystemTime, u64, PathBuf)>, cap: u64) -> Vec<PathBuf> {
    let mut total: u64 = entries.iter().map(|e| e.1).sum();
    if total <= cap {
        return Vec::new();
    }
    entries.sort_by_key(|e| e.0);
    let target = cap / 10 * 9;
    let mut doomed = Vec::new();
    for (_, len, path) in entries {
        if total <= target {
            break;
        }
        total -= len;
        doomed.push(path);
    }
    doomed
}

impl DocIndexCache {
    pub fn new(dir: PathBuf) -> Self {
        Self { dir, writes: AtomicU32::new(0) }
    }

    fn ensure_dir(&self) -> Result<(), String> {
        fs::create_dir_all(&self.dir).map_err(|_| "Could not create doc-index cache directory.".to_string())
    }

    fn index_path(&self, key: &str) -> PathBuf {
        self.dir.join(format!("{key}.json"))
    }

    fn sheet_path(&self, key: &str, start: u32, count: u32) -> PathBuf {
        self.dir.join(format!("{key}_s{start}_{count}.sheet.json"))
    }

    fn write_atomic(&self, dest: &Path, bytes: &[u8]) -> Result<(), String> {
        self.ensure_dir()?;
        let n = self.writes.fetch_add(1, Ordering::Relaxed);
        let tmp = self.dir.join(format!(".tmp-{}-{n}", std::process::id()));
        fs::write(&tmp, bytes).map_err(|_| "Could not write doc-index cache file.".to_string())?;
        if fs::rename(&tmp, dest).is_err() {
            let _ = fs::remove_file(&tmp);
            return Err("Could not commit doc-index cache file.".to_string());
        }
        if n % PRUNE_EVERY == 0 {
            self.prune();
        }
        Ok(())
    }

    fn prune(&self) {
        let Ok(read) = fs::read_dir(&self.dir) else { return };
        let mut entries = Vec::new();
        for entry in read.flatten() {
            let path = entry.path();
            let Ok(meta) = entry.metadata() else { continue };
            if !meta.is_file() {
                continue;
            }
            let mtime = meta.modified().unwrap_or(UNIX_EPOCH);
            entries.push((mtime, meta.len(), path));
        }
        for old in prune_plan(entries, CACHE_CAP) {
            let _ = fs::remove_file(old);
        }
    }

    pub fn read_index(&self, key: &str) -> Option<String> {
        fs::read_to_string(self.index_path(key)).ok()
    }

    pub fn write_index(&self, key: &str, json: &str) -> Result<(), String> {
        if json.len() > MAX_INDEX_BYTES {
            return Err("Document index exceeds size limit.".to_string());
        }
        let parsed: serde_json::Value = serde_json::from_str(json).map_err(|_| "Document index is not valid JSON.".to_string())?;
        if !parsed.is_object() {
            return Err("Document index must be a JSON object.".to_string());
        }
        self.write_atomic(&self.index_path(key), json.as_bytes())
    }

    pub fn read_sheet(&self, key: &str, start: u32, count: u32) -> Option<CachedSheet> {
        let text = fs::read_to_string(self.sheet_path(key, start, count)).ok()?;
        serde_json::from_str(&text).ok()
    }

    pub fn write_sheet(&self, key: &str, start: u32, count: u32, sheet: &CachedSheet) -> Result<(), String> {
        if sheet.base64.is_empty() || sheet.base64.len() > MAX_SHEET_B64_BYTES {
            return Err("Contact sheet image is empty or exceeds size limit.".to_string());
        }
        if sheet.width == 0 || sheet.height == 0 || sheet.width > 4096 || sheet.height > 4096 {
            return Err("Contact sheet dimensions are out of bounds.".to_string());
        }
        let bytes = serde_json::to_vec(sheet).map_err(|_| "Could not encode contact sheet cache.".to_string())?;
        self.write_atomic(&self.sheet_path(key, start, count), &bytes)
    }
}

#[tauri::command]
pub fn read_doc_index(app: AppHandle, path: String) -> Option<String> {
    let file = resolve_authorized_file(&app, &path).ok()?;
    let key = file_key(&path, &file).ok()?;
    app.state::<DocIndexCache>().read_index(&key)
}

#[tauri::command]
pub fn put_doc_index(app: AppHandle, path: String, json: String) -> Result<(), String> {
    let file = resolve_authorized_file(&app, &path)?;
    let key = file_key(&path, &file)?;
    app.state::<DocIndexCache>().write_index(&key, &json)
}

#[tauri::command]
pub fn read_doc_sheet(app: AppHandle, path: String, start: u32, count: u32) -> Option<CachedSheet> {
    if start == 0 || count < 2 || count > 12 {
        return None;
    }
    let file = resolve_authorized_file(&app, &path).ok()?;
    let key = file_key(&path, &file).ok()?;
    app.state::<DocIndexCache>().read_sheet(&key, start, count)
}

#[tauri::command]
pub fn put_doc_sheet(app: AppHandle, path: String, start: u32, count: u32, width: u32, height: u32, base64: String) -> Result<(), String> {
    if start == 0 || count < 2 || count > 12 {
        return Err("Invalid contact sheet page range.".to_string());
    }
    let file = resolve_authorized_file(&app, &path)?;
    let key = file_key(&path, &file)?;
    app.state::<DocIndexCache>().write_sheet(&key, start, count, &CachedSheet { base64, width, height })
}

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let val = |b: u8| -> Option<u8> {
        match b {
            b'A'..=b'Z' => Some(b - b'A'),
            b'a'..=b'z' => Some(b - b'a' + 26),
            b'0'..=b'9' => Some(b - b'0' + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    };
    let bytes: Vec<u8> = input.bytes().filter(|b| !b.is_ascii_whitespace()).collect();
    if bytes.is_empty() || bytes.len() % 4 != 0 {
        return Err("View image is not valid base64.".to_string());
    }
    let mut out = Vec::with_capacity(bytes.len() / 4 * 3);
    for chunk in bytes.chunks_exact(4) {
        let a = val(chunk[0]).ok_or_else(|| "View image is not valid base64.".to_string())?;
        let b = val(chunk[1]).ok_or_else(|| "View image is not valid base64.".to_string())?;
        out.push((a << 2) | (b >> 4));
        if chunk[2] != b'=' {
            let c = val(chunk[2]).ok_or_else(|| "View image is not valid base64.".to_string())?;
            out.push((b << 4) | (c >> 2));
            if chunk[3] != b'=' {
                let d = val(chunk[3]).ok_or_else(|| "View image is not valid base64.".to_string())?;
                out.push((c << 6) | d);
            }
        }
    }
    Ok(out)
}

/// Saves a rendered page or contact-sheet JPEG for an external CLI agent (`hmb view`) into
/// `<app_cache_dir>/doc-index/views/`, pruning to the newest 24 files, and returns its path.
#[tauri::command]
pub fn save_agent_view(app: AppHandle, base64: String) -> Result<String, String> {
    if base64.is_empty() || base64.len() > MAX_SHEET_B64_BYTES {
        return Err("View image is empty or exceeds size limit.".to_string());
    }
    let bytes = decode_base64(&base64)?;
    if !bytes.starts_with(&[0xff, 0xd8, 0xff]) && !bytes.starts_with(&[0x89, 0x50, 0x4e, 0x47]) {
        return Err("View image must be JPEG or PNG.".to_string());
    }
    let cache = app.state::<DocIndexCache>();
    let views_dir = cache.dir.join("views");
    fs::create_dir_all(&views_dir).map_err(|_| "Could not create views directory.".to_string())?;
    let ext = if bytes.starts_with(&[0x89, 0x50, 0x4e, 0x47]) { "png" } else { "jpg" };
    let seq = cache.writes.fetch_add(1, Ordering::Relaxed);
    let ts = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let dest = views_dir.join(format!("view-{ts}-{seq}.{ext}"));
    fs::write(&dest, &bytes).map_err(|_| "Could not write view image.".to_string())?;

    // Keep only the newest 24 agent view files
    if let Ok(read) = fs::read_dir(&views_dir) {
        let mut files: Vec<(SystemTime, PathBuf)> = read
            .flatten()
            .filter_map(|e| {
                let m = e.metadata().ok()?;
                m.is_file().then(|| (m.modified().unwrap_or(UNIX_EPOCH), e.path()))
            })
            .collect();
        if files.len() > 24 {
            files.sort_by_key(|(t, _)| *t);
            let excess = files.len() - 24;
            for (_, old) in files.into_iter().take(excess) {
                let _ = fs::remove_file(old);
            }
        }
    }
    Ok(dest.to_string_lossy().into_owned())
}

/// Fast-path for `hmb view --sheet START COUNT --path <id>`: serves a cached Layer 2 contact sheet
/// directly from Rust disk cache without any webview IPC or base64 round-trip.
pub fn try_serve_cached_sheet(app: &AppHandle, path: &str, pages: &[u32]) -> Option<serde_json::Value> {
    if pages.len() < 2 || pages.len() > 12 {
        return None;
    }
    let start = pages[0];
    if start == 0 || !pages.windows(2).all(|w| w[1] == w[0] + 1) {
        return None;
    }
    let count = pages.len() as u32;
    let file = resolve_authorized_file(app, path).ok()?;
    let key = file_key(path, &file).ok()?;
    let cache = app.state::<DocIndexCache>();
    let sheet = cache.read_sheet(&key, start, count)?;

    let views_dir = cache.dir.join("views");
    fs::create_dir_all(&views_dir).ok()?;
    let dest = views_dir.join(format!("sheet-{key}-s{start}-{count}.jpg"));
    if !dest.is_file() {
        let bytes = decode_base64(&sheet.base64).ok()?;
        let n = cache.writes.fetch_add(1, Ordering::Relaxed);
        let tmp = views_dir.join(format!(".tmp-sheet-{}-{n}", std::process::id()));
        fs::write(&tmp, &bytes).ok()?;
        if fs::rename(&tmp, &dest).is_err() {
            let _ = fs::remove_file(&tmp);
            return None;
        }
    }

    let title = app
        .state::<Shared>()
        .lock()
        .ok()
        .and_then(|store| store.saved.library.documents.iter().find(|d| d.path == path).map(|d| d.name.clone()))
        .or_else(|| file.file_name().map(|n| n.to_string_lossy().into_owned()))
        .unwrap_or_else(|| path.to_string());
    let end = start + count - 1;
    Some(serde_json::json!({
        "path": path,
        "title": title,
        "label": format!("Contact sheet · pages {start}–{end} ({count} pages)"),
        "image": dest.to_string_lossy().into_owned(),
        "width": sheet.width,
        "height": sheet.height,
        "pages": pages,
        "cached": true,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn cache_key_changes_with_path_length_and_mtime() {
        let a = cache_key("doc.pdf", 100, 1);
        let b = cache_key("doc.pdf", 101, 1);
        let c = cache_key("doc.pdf", 100, 2);
        let d = cache_key("other.pdf", 100, 1);
        assert_eq!(a.len(), 32);
        assert_ne!(a, b);
        assert_ne!(a, c);
        assert_ne!(a, d);
    }

    #[test]
    fn index_and_sheet_round_trip_and_validate() {
        let dir = std::env::temp_dir().join(format!("hmb-doc-index-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let cache = DocIndexCache::new(dir.clone());
        let key = cache_key("test.pdf", 42, 99);

        assert!(cache.read_index(&key).is_none());
        assert!(cache.write_index(&key, "not json").is_err());
        assert!(cache.write_index(&key, "[1,2]").is_err());
        cache.write_index(&key, r#"{"v":1,"numPages":3,"pages":[]}"#).unwrap();
        assert_eq!(cache.read_index(&key).as_deref(), Some(r#"{"v":1,"numPages":3,"pages":[]}"#));

        let sheet = CachedSheet { base64: "AAAA".to_string(), width: 800, height: 600 };
        assert!(cache.read_sheet(&key, 1, 9).is_none());
        cache.write_sheet(&key, 1, 9, &sheet).unwrap();
        assert_eq!(cache.read_sheet(&key, 1, 9), Some(sheet));

        let bad = CachedSheet { base64: "".to_string(), width: 800, height: 600 };
        assert!(cache.write_sheet(&key, 1, 9, &bad).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn prune_plan_drops_oldest_entries_first() {
        let t0 = UNIX_EPOCH + Duration::from_secs(10);
        let t1 = UNIX_EPOCH + Duration::from_secs(20);
        let t2 = UNIX_EPOCH + Duration::from_secs(30);
        let doomed = prune_plan(
            vec![
                (t2, 40, PathBuf::from("new")),
                (t0, 40, PathBuf::from("old")),
                (t1, 40, PathBuf::from("mid")),
            ],
            100,
        );
        assert_eq!(doomed, vec![PathBuf::from("old")]);
    }
}
