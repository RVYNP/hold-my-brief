#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod agent_icons;
mod assistant;
mod control;
mod doc_index;
mod ocr;
mod onboarding;
mod state;
mod windows;
mod catalog;
mod folder_index;
mod thumbnails;
mod prefetch;

use serde::Serialize;
use serde_json::Value;
use crate::state::{Library, LibraryChange, LibraryDocument, Progress, ReadingState, Recent, Store, TabSession, WindowState};
use std::{
    collections::HashMap,
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::{Mutex, Arc},
    time::Duration,
};
use tauri::{window::Color, AppHandle, Emitter, Manager, State};

type Shared = Arc<Mutex<Store>>;
const MAX_DOCUMENT: u64 = 300 * 1024 * 1024;

/// Sends raw bytes over IPC instead of a JSON number array.
type RawBytes = tauri::ipc::Response;
const MAX_IMAGE: u64 = 20 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenedFile {
    id: String,
    path: String,
    name: String,
    format: String,
    previous_state: Option<ReadingState>,
    warning: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StateView {
    recents: Vec<Recent>,
    window: WindowState,
    tabs: TabSession,
    onboarding_completed: bool,
    warning: Option<String>,
}

fn document_format(path: &Path) -> Result<&'static str, String> {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "pdf" => Ok("pdf"),
        "epub" => Ok("epub"),
        "md" | "markdown" => Ok("md"),
        "txt" => Ok("txt"),
        "png" => Ok("png"),
        "jpg" => Ok("jpg"),
        "jpeg" => Ok("jpeg"),
        "webp" => Ok("webp"),
        "gif" => Ok("gif"),
        "avif" => Ok("avif"),
        "bmp" => Ok("bmp"),
        "svg" => Ok("svg"),
        _ => Err("Unsupported file type. Choose a PDF, EPUB, Markdown, text, or supported image file.".into()),
    }
}

fn read_bounded(path: &Path, limit: u64) -> Result<Vec<u8>, String> {
    let file = fs::File::open(path).map_err(|e| format!("Could not open {}: {e}. If it is stored in the cloud, make it available offline first.", path.display()))?;
    let metadata = file.metadata().map_err(|e| e.to_string())?;
    if !metadata.is_file() {
        return Err("Choose a document file, not a folder.".into());
    }
    if metadata.len() > limit {
        return Err(format!(
            "This prototype supports files up to {} MiB.",
            limit / 1024 / 1024
        ));
    }
    let mut bytes = Vec::with_capacity(metadata.len() as usize);
    file.take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("Could not finish reading the file: {e}"))?;
    if bytes.len() as u64 > limit {
        return Err("File grew beyond the supported size while being read.".into());
    }
    Ok(bytes)
}

#[tauri::command]
async fn open_file(app: AppHandle, path: Option<String>) -> Result<Option<OpenedFile>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let shared = app.state::<Shared>();
        let candidate = if let Some(path) = path {
            let store = shared.lock().map_err(|_| "Reading state is unavailable")?;
            store.authorized_file(&path)?
        } else {
            let mut dialog = rfd::FileDialog::new().set_title("Open a document or image").add_filter("Documents and images", &["pdf", "epub", "md", "markdown", "txt", "png", "jpg", "jpeg", "webp", "gif", "avif", "bmp", "svg"]);
            if let Some(window) = app.get_webview_window("main") { dialog = dialog.set_parent(&window); }
            let Some(chosen) = dialog.pick_file() else { return Ok(None); };
            let canonical = crate::catalog::canonical_file(&chosen)?;
            shared.lock().map_err(|_| "Reading state is unavailable")?.authorized_files.insert(canonical.clone());
            canonical
        };
        let path = candidate.to_string_lossy().into_owned();
        opened_document(&shared, &candidate, &path).map(Some)
    }).await.map_err(|e| e.to_string())?
}

fn opened_document(shared: &Shared, resolved: &Path, path: &str) -> Result<OpenedFile, String> {
    let name = resolved
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned();
    if !resolved.is_file() {
        return Err("The original is not a regular file.".into());
    }
    let format = document_format(resolved)?;
    let mut store = shared.lock().map_err(|_| "Reading state is unavailable")?;
    let previous_state = store.saved.documents.get(path).cloned();
    if previous_state.is_none() {
        store.saved.path_ids.insert(path.to_string(), path.to_string());
    }
    let recent = Recent {
        id: path.to_string(),
        path: path.to_string(),
        name: name.clone(),
        format: format.to_string(),
        last_opened: crate::state::now(),
    };
    store.opened.insert(recent.id.clone(), recent.clone());
    store.opened_aliases.insert((recent.id.clone(), recent.path.clone()), recent);
    drop(store);
    Ok(OpenedFile {
        id: path.to_string(),
        path: path.to_string(),
        name,
        format: format.to_string(),
        previous_state,
        warning: None,
    })
}

/// Resolves the real file for a document that was opened previously: library
/// overrides and source roots first, then dialog/CLI paths already authorized.
fn resolve_readable(store: &Store, path: &str) -> Result<PathBuf, String> {
    if let Some(catalog) = store.catalog.as_ref() {
        match catalog.resolve(&store.saved.library, path) {
            Ok(resolved) => return Ok(resolved),
            Err(_) => {}
        }
    }
    store.authorized_file(path)
}

/// Streams a document's bytes as a raw IPC response instead of JSON numbers.
#[tauri::command]
async fn read_document_bytes(path: String, app: AppHandle) -> Result<RawBytes, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let shared = app.state::<Shared>();
        let store = shared.lock().map_err(|_| "Reading state is unavailable")?;
        let resolved = resolve_readable(&store, &path)?;
        drop(store);
        let bytes = read_bounded(&resolved, MAX_DOCUMENT)?;
        Ok(RawBytes::new(bytes))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// How `prefetch_documents` finds a file: exactly as `read_document_bytes` does, asked just before the file is read.
fn prefetch_resolver(shared: Shared) -> impl Fn(&str) -> Result<PathBuf, String> + Send + 'static {
    move |path| {
        let store = shared.lock().map_err(|_| "Reading state is unavailable")?;
        resolve_readable(&store, path)
    }
}

/// Warms the OS file cache for documents the reader is likely to open next. Returns at once; one background thread reads
/// the files in order and drops the bytes. A document the reader may not open, or that is missing, is skipped without an error.
/// A new call replaces the queue that has not started yet.
#[tauri::command]
fn prefetch_documents(paths: Vec<String>, app: AppHandle) {
    app.state::<Arc<prefetch::Prefetch>>().submit(paths, prefetch_resolver(app.state::<Shared>().inner().clone()), MAX_DOCUMENT);
}

fn resolve_original(store: &Store, library_path: &str) -> Result<PathBuf, String> {
    if let Some(catalog) = store.catalog.as_ref() {
        if let Ok(resolved) = catalog.resolve(&store.saved.library, library_path) {
            return Ok(resolved);
        }
    }
    let document = store
        .saved
        .library
        .documents
        .iter()
        .find(|d| d.path == library_path)
        .ok_or("Item is no longer in the library.")?;
    store.authorized_file(&document.path)
}

#[tauri::command]
async fn choose_source_root(id: String, app: AppHandle) -> Result<Library, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = rfd::FileDialog::new().set_title("Choose the storage folder for this source");
        if let Some(window) = app.get_webview_window("main") {
            dialog = dialog.set_parent(&window);
        }
        let chosen = dialog.pick_folder();
        let Some(chosen) = chosen else {
            let shared = app.state::<Shared>();
            return shared.lock().map_err(|_| "Reading state is unavailable")?.library();
        };
        let shared = app.state::<Shared>();
        let mut store = shared.lock().map_err(|_| "Reading state is unavailable")?;
        let mut library = store.saved.library.clone();
        let root = library.roots.iter_mut().find(|root| root.id == id).ok_or("Source root is no longer in the library.")?;
        let canonical = fs::canonicalize(&chosen).map_err(|e| format!("Could not access this folder: {e}"))?;
        root.path = Some(canonical.to_string_lossy().into_owned());
        store.authorized_folders.insert(canonical);
        drop(store);
        let mut store = shared.lock().map_err(|_| "Reading state is unavailable")?;
        store.commit_library(library, None)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn locate_library_document(path: String, app: AppHandle) -> Result<Library, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = rfd::FileDialog::new()
            .set_title("Locate the original file")
            .add_filter("Original file", &["pdf", "epub", "md", "markdown", "txt", "png", "jpg", "jpeg", "webp", "gif", "avif", "bmp", "svg"]);
        if let Some(window) = app.get_webview_window("main") {
            dialog = dialog.set_parent(&window);
        }
        let chosen = dialog.pick_file();
        let Some(chosen) = chosen else {
            let shared = app.state::<Shared>();
            return shared.lock().map_err(|_| "Reading state is unavailable")?.library();
        };
        let canonical = crate::catalog::canonical_file(&chosen)?;
        let shared = app.state::<Shared>();
        let mut store = shared.lock().map_err(|_| "Reading state is unavailable")?;
        let library = store.saved.library.clone();
        {
            let catalog = store.catalog.as_mut().ok_or("Library database is unavailable.")?;
            catalog.locate(&library, &path, &canonical)?;
        }
        store.authorized_files.insert(canonical);
        store.commit_library(library, None)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn open_library_document(path: String, app: AppHandle) -> Result<OpenedFile, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let shared = app.state::<Shared>();
        let store = shared.lock().map_err(|_| "Reading state is unavailable")?;
        let resolved = resolve_original(&store, &path)?;
        drop(store);
        opened_document(&shared, &resolved, &path)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Indexes the PDFs below a user-chosen folder. Cancelling leaves the library unchanged.
#[tauri::command]
async fn index_folder(app: AppHandle) -> Result<Library, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let shared = app.state::<Shared>();
        let mut dialog = rfd::FileDialog::new().set_title("Choose a folder of documents to index");
        if let Some(window) = app.get_webview_window("main") {
            dialog = dialog.set_parent(&window);
        }
        let Some(chosen) = dialog.pick_folder() else {
            return shared.lock().map_err(|_| "Reading state is unavailable")?.library();
        };
        // Walk without holding the store lock; the merge below starts from the latest library.
        let index = folder_index::index_folder(&chosen)?;
        let mut store = shared.lock().map_err(|_| "Reading state is unavailable")?;
        let merged = folder_index::merge(&store.library()?, &index)?;
        let library = store.commit_library(merged, None)?;
        store.authorized_folders.insert(index.root);
        Ok(library)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn file_stamp(app: AppHandle, path: String) -> Option<String> {
    let resolved = doc_index::resolve_authorized_file(&app, &path).ok()?;
    let meta = fs::metadata(&resolved).ok()?;
    let mtime = meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis();
    Some(format!("{mtime}:{}", meta.len()))
}

#[tauri::command]
fn get_state(state: State<'_, Shared>) -> Result<StateView, String> {
    let store = state.lock().map_err(|_| "Reading state is unavailable")?;
    Ok(StateView {
        recents: store.saved.recents.clone(),
        window: store.saved.window.clone(),
        tabs: store.saved.tabs.clone(),
        onboarding_completed: store.saved.onboarding_completed,
        warning: store.warning.clone(),
    })
}

#[tauri::command]
fn set_onboarding_completed(completed: bool, state: State<'_, Shared>) -> Result<(), String> {
    let mut store = state.lock().map_err(|_| "Reading state is unavailable")?;
    store.saved.onboarding_completed = completed;
    store.persist()
}

#[tauri::command]
fn save_tabs(session: TabSession, state: State<'_, Shared>) -> Result<(), String> {
    state.lock().map_err(|_| "Reading state is unavailable")?.save_tabs(session)
}

#[tauri::command]
fn get_library(state: State<'_, Shared>) -> Result<Library, String> {
    state.lock().map_err(|_| "Reading state is unavailable")?.library()
}

/// How far into each document the saved position is, keyed by library path; one call for the whole library.
#[tauri::command]
fn reading_progress(state: State<'_, Shared>) -> Result<HashMap<String, Progress>, String> {
    Ok(state.lock().map_err(|_| "Reading state is unavailable")?.progress_by_path())
}

#[tauri::command]
fn edit_library(change: LibraryChange, state: State<'_, Shared>) -> Result<Library, String> {
    state.lock().map_err(|_| "Reading state is unavailable")?.edit_library(change)
}

#[tauri::command]
async fn add_documents(app: AppHandle, collection_id: Option<String>) -> Result<Library, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let shared = app.state::<Shared>();
        shared.lock().map_err(|_| "Reading state is unavailable")?
            .saved.library.validate_local_collection(collection_id.as_deref())?;
        let mut dialog = rfd::FileDialog::new()
            .set_title("Add documents to library")
            .add_filter("Documents and images", &["pdf", "epub", "md", "markdown", "txt", "png", "jpg", "jpeg", "webp", "gif", "avif", "bmp", "svg"]);
        if let Some(window) = app.get_webview_window("main") {
            dialog = dialog.set_parent(&window);
        }
        let Some(chosen) = dialog.pick_files() else {
            return shared.lock().map_err(|_| "Reading state is unavailable")?.library();
        };
        // Validate the entire selection before changing state. Opening a handle checks
        // readability; adding does not decode, hash, or read document contents.
        let mut documents = Vec::with_capacity(chosen.len());
        let mut paths = Vec::with_capacity(chosen.len());
        for chosen in chosen {
            let path = fs::canonicalize(&chosen)
                .map_err(|e| format!("Could not access {}: {e}", chosen.display()))?;
            let format = document_format(&path)?.to_string();
            let file = fs::File::open(&path)
                .map_err(|e| format!("Could not open {}: {e}. Make cloud files available offline first.", path.display()))?;
            let metadata = file.metadata().map_err(|e| e.to_string())?;
            if !metadata.is_file() {
                return Err(format!("{} is not a document file.", path.display()));
            }
            if metadata.len() > MAX_DOCUMENT {
                return Err(format!("{} exceeds the 300 MiB file limit.", path.display()));
            }
            documents.push(LibraryDocument {
                path: path.to_string_lossy().into_owned(),
                name: path.file_name().unwrap_or_default().to_string_lossy().into_owned(),
                format,
                last_opened: 0,
                ..LibraryDocument::default()
            });
            paths.push(path);
        }
        let mut store = shared.lock().map_err(|_| "Reading state is unavailable")?;
        let library = store.add_documents(documents, collection_id.as_deref())?;
        store.authorized_files.extend(paths);
        Ok(library)
    }).await.map_err(|e| e.to_string())?
}

/// Files that arrived before the page was listening (a launch with a file, or an Apple Event while the webview loads), in order.
#[tauri::command]
fn pending_open(state: State<'_, Shared>) -> Result<Vec<String>, String> {
    let mut store = state.lock().map_err(|_| "Reading state is unavailable")?;
    store.pending_taken = true;
    Ok(std::mem::take(&mut store.pending))
}

#[tauri::command]
fn confirm_open(id: String, path: Option<String>, state: State<'_, Shared>) -> Result<(), String> {
    let mut store = state.lock().map_err(|_| "Reading state is unavailable")?;
    if let Some(path) = path {
        let recent = store
            .opened_aliases
            .get(&(id.clone(), path))
            .cloned()
            .ok_or("Document has not been opened")?;
        store.opened.insert(id.clone(), recent);
    }
    store.promote(&id)
}

#[tauri::command]
fn save_position(
    id: String,
    path: String,
    name: String,
    format: String,
    locator: Value,
    options: Value,
    progress: Option<Progress>,
    state: State<'_, Shared>,
) -> Result<(), String> {
    if serde_json::to_vec(&locator)
        .map_err(|e| e.to_string())?
        .len()
        + serde_json::to_vec(&options)
            .map_err(|e| e.to_string())?
            .len()
        > 65536
    {
        return Err("Saved position is too large.".into());
    }
    let mut store = state.lock().map_err(|_| "Reading state is unavailable")?;
    let opened = store
        .opened_aliases
        .get(&(id.clone(), path.clone()))
        .ok_or("Document has not been opened")?;
    if opened.path != path || opened.name != name || opened.format != format {
        return Err("Document identity does not match the opened file.".into());
    }
    store.save_position(id, path, ReadingState { locator, options, progress })
}

#[tauri::command]
fn retry_save(state: State<'_, Shared>) -> Result<(), String> {
    state
        .lock()
        .map_err(|_| "Reading state is unavailable")?
        .persist()
}

#[tauri::command]
fn clear_recents(state: State<'_, Shared>) -> Result<(), String> {
    let mut store = state.lock().map_err(|_| "Reading state is unavailable")?;
    store.clear_recents()
}

#[tauri::command]
fn remove_recent(path: String, state: State<'_, Shared>) -> Result<(), String> {
    let mut store = state.lock().map_err(|_| "Reading state is unavailable")?;
    store.remove_recent(&path)
}

#[tauri::command]
fn clear_reading_data(state: State<'_, Shared>) -> Result<(), String> {
    let mut store = state.lock().map_err(|_| "Reading state is unavailable")?;
    store.saved.documents.clear();
    store.saved.path_ids.clear();
    store.persist()
}

#[derive(Serialize)]
struct ImageData {
    bytes: Vec<u8>,
    mime: &'static str,
}

/// A relative image path is a path of plain names only: `..`, `.`, a root or a prefix is refused before the path is joined
/// to anything or looked up, so nothing on disk is touched for a path that cannot be right.
fn image_path(document: &Path, relative: &str) -> Result<PathBuf, String> {
    let normalized = crate::catalog::normal_relative(relative).map_err(|_| "Only relative local images are supported.".to_string())?;
    if normalized.split('/').any(|part| part == "." || part == "..") {
        return Err("Only relative local images are supported.".into());
    }
    let root = document
        .parent()
        .ok_or("Document directory is unavailable")?;
    let candidate =
        fs::canonicalize(root.join(&normalized)).map_err(|_| "Image is missing or unavailable")?;
    if !candidate.starts_with(root) {
        return Err("Image is outside the authorized document directory.".into());
    }
    Ok(candidate)
}

#[tauri::command]
async fn read_relative_image(
    path: String,
    relative: String,
    app: AppHandle,
) -> Result<ImageData, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let document = if path.starts_with(control::BRIEF_PREFIX) {
            let bridge = app.state::<Arc<control::ControlBridge>>();
            control::brief_image_base(&bridge, &path)
                .ok_or("This brief has no local image folder configured.")?
        } else {
            let shared = app.state::<Shared>();
            let store = shared.lock().map_err(|_| "Reading state is unavailable")?;
            if !store
                .opened_aliases
                .values()
                .any(|r| r.path == path && r.format == "md")
            {
                return Err("Image access requires an open Markdown document.".into());
            }
            if store.saved.library.documents.iter().any(|d| d.path == path) {
                store.catalog.as_ref().ok_or("Library database is unavailable")?.resolve(&store.saved.library, &path)?
            } else {
                store.authorized_file(&path).map_err(|_| "Document is not authorized.".to_string())?
            }
        };
        let candidate = image_path(&document, &relative)?;
        let mime = match candidate
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase()
            .as_str()
        {
            "png" => "image/png",
            "jpg" | "jpeg" => "image/jpeg",
            "gif" => "image/gif",
            "webp" => "image/webp",
            "avif" => "image/avif",
            "bmp" => "image/bmp",
            "svg" => "image/svg+xml",
            _ => {
                return Err(
                    "Unsupported image type. Use PNG, JPEG, GIF, WebP, AVIF, BMP, or SVG.".into(),
                )
            }
        };
        Ok(ImageData {
            bytes: read_bounded(&candidate, MAX_IMAGE)?,
            mime,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn open_external(url: String) -> Result<(), String> {
    let parsed = tauri::Url::parse(&url).map_err(|_| "Invalid web link")?;
    if !matches!(parsed.scheme(), "https" | "http")
        || parsed.host_str().is_none()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return Err("Only ordinary http and https links are supported.".into());
    }
    webbrowser::open(parsed.as_str()).map_err(|e| e.to_string())
}

/// Files named before the reading state exists (see `route_open`), in order.
struct EarlyOpens(Mutex<Vec<PathBuf>>);

/// The files a list of URLs names. macOS delivers `open -a`, Finder's Open With and a drop on the Dock icon as `file://` URLs;
/// no other system sends open events, so elsewhere this is only exercised by its test.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn paths_from_urls(urls: &[tauri::Url]) -> Vec<PathBuf> {
    urls.iter()
        .filter(|url| url.scheme() == "file")
        .filter_map(|url| url.to_file_path().ok())
        .collect()
}

/// Authorizes the supported documents among `paths` (the OS named them, so this is the authorization boundary) and returns
/// their canonical paths in order, with the names of those that cannot be opened.
fn authorize_paths(store: &mut Store, paths: Vec<PathBuf>) -> (Vec<String>, Vec<String>) {
    let (mut opened, mut unsupported) = (Vec::new(), Vec::new());
    for path in paths {
        // The real file decides, not the name it came under: a `brief.pdf` that points at a key file is not a document.
        match crate::catalog::canonical_file(&path) {
            Ok(canonical) => {
                opened.push(canonical.to_string_lossy().into_owned());
                // The spelling the OS used is authorized too: `Store::authorized_file` compares the path as given first, and
                // a caller that kept the OS spelling (on Windows the canonical path is `\\?\`-prefixed) must still be accepted.
                store.authorized_files.insert(path.clone());
                store.authorized_files.insert(canonical);
            }
            Err(_) => unsupported.push(path.file_name().unwrap_or_default().to_string_lossy().into_owned()),
        }
    }
    (opened, unsupported)
}

/// Asks the page to open `paths`, each in a new tab, in this order: the command line, a second instance and the macOS open events
/// all come here. The paths are also queued for a page that is not listening yet (see `pending_open`).
fn route_open(app: &AppHandle, paths: Vec<PathBuf>) {
    let Some(shared) = app.try_state::<Shared>() else {
        // The state is created in `setup`, which an Apple Event can beat at a cold launch: keep the files until it exists.
        if let Ok(mut early) = app.state::<EarlyOpens>().0.lock() {
            early.extend(paths);
        }
        return;
    };
    let (opened, unsupported) = match shared.lock() {
        Ok(mut store) => {
            let (opened, unsupported) = authorize_paths(&mut store, paths);
            if !store.pending_taken {
                store.pending.extend(opened.iter().cloned());
            }
            (opened, unsupported)
        }
        Err(_) => return,
    };
    if !unsupported.is_empty() {
        let _ = app.emit("reader-warning", "Unsupported file type. Choose a document or supported image.");
    }
    if !opened.is_empty() {
        let _ = app.emit("open-request", opened);
    }
}

fn argument_file(args: impl IntoIterator<Item = String>, cwd: &Path) -> Option<PathBuf> {
    args.into_iter()
        .skip(1)
        .filter(|arg| !arg.starts_with('-'))
        .map(PathBuf::from)
        .find(|p| document_format(p).is_ok())
        .map(|p| if p.is_absolute() { p } else { cwd.join(p) })
}

/// The tab a native menu item stands for: "select-tab-1" … "select-tab-9", where 9 is the last tab (as in browsers).
fn tab_number_from_menu_id(id: &str) -> Option<u8> {
    id.strip_prefix("select-tab-")?.parse::<u8>().ok().filter(|number| (1..=9).contains(number))
}

/// Title of the native item for tab `number`, as the Window menu shows it.
fn tab_menu_title(number: u8) -> String {
    if number == 9 { "Show Last Tab".into() } else { format!("Show Tab {number}") }
}

/// macOS takes a menu accelerator before the webview sees the key, so ⌘W and ⌘1…⌘9 never reach the page's key handler while the
/// default menu owns them. ⌘W: the default "Close Window" item becomes "Close Tab" and tells the page, which closes the window
/// itself when no tab is open. ⌘1…⌘9: "Show Tab 1" … "Show Last Tab" are added to the Window menu and tell the page the number.
/// (Windows and Linux have no such menu; Alt+digit reaches the page directly there.)
#[cfg(target_os = "macos")]
fn install_menu(app: &tauri::App) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem, MenuItemKind, PredefinedMenuItem};
    let menu = Menu::default(app.handle())?;
    for item in menu.items()? {
        let MenuItemKind::Submenu(submenu) = item else { continue };
        let entries = submenu.items()?;
        if let Some(index) = entries.iter().position(|entry| matches!(entry, MenuItemKind::Predefined(predefined) if predefined.text().is_ok_and(|text| text.starts_with("Close")))) {
            submenu.remove(&entries[index])?;
            submenu.insert(&MenuItem::with_id(app, "close-tab", "Close Tab", true, Some("CmdOrCtrl+W"))?, index)?;
        }
        if submenu.text()? == "Window" {
            submenu.append(&PredefinedMenuItem::separator(app)?)?;
            for number in 1..=9u8 {
                submenu.append(&MenuItem::with_id(app, format!("select-tab-{number}"), tab_menu_title(number), true, Some(format!("CmdOrCtrl+{number}")))?)?;
            }
        }
    }
    app.set_menu(menu)?;
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .manage(EarlyOpens(Mutex::new(Vec::new())))
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            if let Some(path) = argument_file(args, Path::new(&cwd)) {
                route_open(app, vec![path]);
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .invoke_handler(tauri::generate_handler![
            open_file,
            file_stamp,
            get_state,
            set_onboarding_completed,
            onboarding::onboarding_agent_status,
            onboarding::onboarding_install_cli,
            onboarding::onboarding_install_skill,
            save_tabs,
            get_library,
            reading_progress,
            edit_library,
            add_documents,
            choose_source_root,
            locate_library_document,
            open_library_document,
            read_document_bytes,
            prefetch_documents,
            thumbnails::read_library_thumbnail,
            thumbnails::put_library_thumbnail,
            thumbnails::library_thumbnail_index,
            thumbnails::put_library_colours,
            thumbnails::read_library_range,
            doc_index::read_doc_index,
            doc_index::put_doc_index,
            doc_index::read_doc_sheet,
            doc_index::put_doc_sheet,
            doc_index::save_agent_view,
            ocr::ocr_pdf_page,
            index_folder,
            pending_open,
            confirm_open,
            save_position,
            retry_save,
            clear_recents,
            remove_recent,
            clear_reading_data,
            read_relative_image,
            open_external,
            assistant::assistant_status,
            assistant::assistant_set_key,
            assistant::assistant_forget_key,
            assistant::assistant_models,
            assistant::assistant_send,
            control::control_ready,
            control::control_reply,
            control::control_status,
            control::control_event,
            control::control_area,
            control::set_control_enabled,
            control::read_brief,
            control::save_brief_as,
            control::unwatch_file,
            agent_icons::choose_agent_icon,
            agent_icons::set_agent_icon,
            agent_icons::reset_agent_icon,
            agent_icons::agent_icons,
            windows::set_pin,
            windows::set_lock,
            windows::set_preset,
            windows::reapply_window_chrome
        ])
        .setup(|app| {
            // Before anything can read a key: the assistant's keychain items belong to this bundle identifier.
            assistant::set_service(&app.config().identifier);
            let directory = app.path().app_local_data_dir()?;
            let store = Store::load(directory.join("state.json"));
            let control_enabled = store.saved.control_enabled;
            let shared = Arc::new(Mutex::new(store));
            app.manage(Arc::new(prefetch::Prefetch::default()));
            app.manage(shared.clone());
            let bridge = control::ControlBridge::new(app.handle(), &directory);
            app.manage(bridge.clone());
            if control_enabled {
                if let Err(error) = bridge.start(app.handle().clone()) {
                    eprintln!("Hold My Brief control bridge could not start: {error}");
                }
            }
            // Files the OS named before this point.
            let early = std::mem::take(&mut *app.state::<EarlyOpens>().0.lock().map_err(|_| "Early open queue is unavailable")?);
            if !early.is_empty() {
                route_open(app.handle(), early);
            }
            app.manage(thumbnails::ThumbnailCache::new(app.path().app_cache_dir()?.join("thumbs")));
            app.manage(doc_index::DocIndexCache::new(app.path().app_cache_dir()?.join("doc-index")));
            let _ = std::thread::Builder::new().name("hmb-ocr-warmup".into()).spawn(|| {
                ocr::warmup();
            });
            #[cfg(target_os = "macos")]
            install_menu(app)?;
            let window = app
                .get_webview_window("main")
                .ok_or("Main window is missing")?;
            windows::restore(&window)?;
            // Paint the default theme's chrome before the page loads so a dark system never
            // flashes white; the page then applies the saved appearance (src/theme.ts).
            let chrome = match window.theme() {
                Ok(tauri::Theme::Dark) => Color(0x17, 0x16, 0x1c, 255),
                _ => Color(0xe4, 0xe2, 0xe9, 255),
            };
            window.set_background_color(Some(chrome))?;
            window.show()?;
            if let Some(path) = argument_file(
                std::env::args(),
                &std::env::current_dir().unwrap_or_default(),
            ) {
                route_open(app.handle(), vec![path]);
            }
            // A single writer serializes geometry with reading-position saves.
            let handle = app.handle().clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(Duration::from_millis(750));
                if let Ok(mut store) = shared.lock() {
                    if store.dirty {
                        let old_warning = store.warning.clone();
                        let _ = store.persist();
                        if old_warning != store.warning {
                            let _ = handle.emit("reader-warning", store.warning.clone());
                        }
                    }
                }
            });
            Ok(())
        })
        .on_webview_event(|webview, event| {
            // The page receives the drop itself (the webview's drag-drop events, see src/main.ts) and decides what to open and where.
            // The native event stays the authorization boundary: only files the user actually dropped become openable without a dialog.
            if let tauri::WebviewEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                if let Ok(mut store) = webview.app_handle().state::<Shared>().lock() {
                    authorize_paths(&mut store, paths.clone());
                }
            }
        })
        .on_menu_event(|app, event| {
            if event.id() == "close-tab" {
                let _ = app.emit("close-tab-request", ());
            } else if let Some(number) = tab_number_from_menu_id(&event.id().0) {
                let _ = app.emit("select-tab-request", number);
            }
        })
        .on_window_event(|window, event| {
            windows::handle_event(window, event);
        })
        .build(tauri::generate_context!())
        .expect("Could not start Hold My Brief")
        .run(|app, event| {
            // Finder's Open With, `open -a "Hold My Brief" file.pdf` and files dropped on the Dock icon reach a running app as an
            // Apple Event, not as a command line, so the single-instance plugin never sees them.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = &event {
                route_open(app, paths_from_urls(urls));
            }
            if matches!(event, tauri::RunEvent::Exit) {
                if let Some(bridge) = app.try_state::<Arc<control::ControlBridge>>() {
                    bridge.stop();
                    bridge.watcher.stop();
                }
                if let Some(shared) = app.try_state::<Shared>() {
                    if let Ok(mut store) = shared.lock() {
                        if store.dirty {
                            let _ = store.persist();
                        }
                    }
                }
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tab_menu_ids_name_the_tab_they_select() {
        assert_eq!(tab_number_from_menu_id("select-tab-1"), Some(1));
        assert_eq!(tab_number_from_menu_id("select-tab-8"), Some(8));
        assert_eq!(tab_number_from_menu_id("select-tab-9"), Some(9));
        for id in ["select-tab-0", "select-tab-10", "select-tab-", "select-tab-x", "select-tab--1", "close-tab", "tab-1"] {
            assert_eq!(tab_number_from_menu_id(id), None, "{id}");
        }
        assert_eq!(tab_menu_title(1), "Show Tab 1");
        assert_eq!(tab_menu_title(8), "Show Tab 8");
        assert_eq!(tab_menu_title(9), "Show Last Tab");
    }

    #[test]
    fn images_cannot_escape_document_directory() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("book")).unwrap();
        fs::write(dir.path().join("outside.png"), b"x").unwrap();
        fs::write(dir.path().join("book").join("inside.png"), b"x").unwrap();
        let document = fs::canonicalize(dir.path().join("book"))
            .unwrap()
            .join("a.md");
        assert!(image_path(&document, "inside.png").is_ok());
        assert!(image_path(&document, "../outside.png").is_err());
        assert!(image_path(&document, "C:\\outside.png").is_err());
        assert!(image_path(&document, "https://example.com/x.png").is_err());
    }
    #[test]
    fn authorizing_keeps_supported_files_in_order_and_names_the_rest() {
        let dir = tempfile::tempdir().unwrap();
        let book = dir.path().join("book.epub");
        let note = dir.path().join("note.txt");
        let archive = dir.path().join("archive.zip");
        for path in [&book, &note, &archive] {
            fs::write(path, b"x").unwrap();
        }
        let mut store = Store::load(dir.path().join("state.json"));
        let (opened, unsupported) = authorize_paths(&mut store, vec![note.clone(), archive.clone(), book.clone()]);
        let text = |path: &PathBuf| fs::canonicalize(path).unwrap().to_string_lossy().into_owned();
        assert_eq!(opened, vec![text(&note), text(&book)]);
        assert_eq!(unsupported, vec!["archive.zip"]);
        assert!(store.authorized_files.contains(&fs::canonicalize(&book).unwrap()));
        assert!(store.authorized_files.contains(&fs::canonicalize(&note).unwrap()));
        assert!(!store.authorized_files.contains(&fs::canonicalize(&archive).unwrap()));
        assert!(store.authorized_files.contains(&note) && store.authorized_files.contains(&book) && !store.authorized_files.contains(&archive));
        // Authorizing queues nothing: only `route_open` does.
        assert!(store.pending.is_empty());
    }

    #[test]
    fn opened_files_are_queued_only_until_the_page_has_taken_the_queue() {
        let dir = tempfile::tempdir().unwrap();
        let mut store = Store::load(dir.path().join("state.json"));
        store.pending.push("/a.pdf".into());
        // What `pending_open` does: hand the queue over once, for good.
        store.pending_taken = true;
        let first = std::mem::take(&mut store.pending);
        assert_eq!(first, vec!["/a.pdf".to_string()]);
        // Later files are announced live only, so a page reload finds nothing to replay.
        assert!(store.pending_taken && store.pending.is_empty());
    }

    // `file:///Users/...` is a path only where paths start with a slash; Windows reads that as a missing drive.
    #[cfg(unix)]
    #[test]
    fn macos_open_events_become_paths_in_order() {
        let urls: Vec<tauri::Url> = ["file:///Users/me/Books/Dune.epub", "file:///Users/me/My%20Docs/a%20b.pdf", "https://example.com/x.pdf", "file:///tmp/c.txt"]
            .iter()
            .map(|url| tauri::Url::parse(url).unwrap())
            .collect();
        let paths = paths_from_urls(&urls);
        // Only file URLs are files; spaces and other escapes are decoded.
        assert_eq!(paths, vec![PathBuf::from("/Users/me/Books/Dune.epub"), PathBuf::from("/Users/me/My Docs/a b.pdf"), PathBuf::from("/tmp/c.txt")]);
        assert_eq!(paths.len(), 3);
        assert!(paths_from_urls(&[]).is_empty());
    }

    #[test]
    fn file_reads_are_bounded() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.txt");
        fs::write(&path, b"12345").unwrap();
        assert!(read_bounded(&path, 4).is_err());
        assert_eq!(read_bounded(&path, 5).unwrap(), b"12345");
    }

    fn recent_at(path: &Path) -> Recent {
        let path = path.to_string_lossy().into_owned();
        Recent { id: path.clone(), path, name: "book.pdf".into(), format: "pdf".into(), last_opened: 1 }
    }

    #[cfg(unix)]
    #[test]
    fn a_pdf_named_symlink_to_a_file_that_is_not_a_document_is_not_authorized_or_readable() {
        let dir = tempfile::tempdir().unwrap();
        let key = dir.path().join("id_rsa");
        let link = dir.path().join("brief.pdf");
        fs::write(&key, b"secret").unwrap();
        std::os::unix::fs::symlink(&key, &link).unwrap();
        let mut store = Store::load(dir.path().join("state.json"));
        let (opened, unsupported) = authorize_paths(&mut store, vec![link.clone()]);
        assert!(opened.is_empty());
        assert_eq!(unsupported, vec!["brief.pdf"]);
        assert!(store.authorized_files.is_empty());
        assert!(resolve_readable(&store, &link.to_string_lossy()).is_err());
        // Even a stored spelling of the link (a library entry or recent) never makes the key file readable.
        store.authorized_files.insert(link.clone());
        store.authorized_files.insert(fs::canonicalize(&key).unwrap());
        assert!(resolve_readable(&store, &link.to_string_lossy()).is_err());
        assert!(resolve_readable(&store, &fs::canonicalize(&key).unwrap().to_string_lossy()).is_err());
        store.saved.recents.push(recent_at(&link));
        store.rebuild_authorized();
        assert!(store.authorized_files.is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn a_pdf_named_symlink_to_a_real_pdf_still_opens() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("real.pdf");
        let link = dir.path().join("brief.pdf");
        fs::write(&target, b"%PDF-1.4").unwrap();
        std::os::unix::fs::symlink(&target, &link).unwrap();
        let mut store = Store::load(dir.path().join("state.json"));
        let (opened, unsupported) = authorize_paths(&mut store, vec![link.clone()]);
        let real = fs::canonicalize(&target).unwrap();
        assert_eq!(opened, vec![real.to_string_lossy().into_owned()]);
        assert!(unsupported.is_empty());
        assert_eq!(resolve_readable(&store, &opened[0]).unwrap(), real);
        // The spelling the OS named is accepted as given as well (the native smoke test reads the path it launched with).
        assert_eq!(resolve_readable(&store, &link.to_string_lossy()).unwrap(), real);
        assert_eq!(read_bounded(&real, MAX_DOCUMENT).unwrap(), b"%PDF-1.4");
        // A recent that was stored as the link keeps working after a restart.
        store.saved.recents.push(recent_at(&link));
        store.rebuild_authorized();
        assert_eq!(resolve_readable(&store, &link.to_string_lossy()).unwrap(), real);
        let shared: Shared = Arc::new(Mutex::new(store));
        assert!(opened_document(&shared, &real, &opened[0]).is_ok());
    }

    #[test]
    fn a_path_that_does_not_exist_is_dropped_and_never_resolved() {
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("missing.pdf");
        let mut store = Store::load(dir.path().join("state.json"));
        let (opened, unsupported) = authorize_paths(&mut store, vec![missing.clone()]);
        assert!(opened.is_empty());
        assert_eq!(unsupported, vec!["missing.pdf"]);
        assert!(store.authorized_files.is_empty() && store.authorized_folders.is_empty());
        // Refused as unauthorized, not as unavailable: the file system was never asked.
        assert_eq!(resolve_readable(&store, &missing.to_string_lossy()), Err(crate::state::NOT_AUTHORIZED.to_string()));
    }

    #[test]
    fn a_folder_named_like_a_document_cannot_be_opened_as_one() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("x.md");
        fs::create_dir(&folder).unwrap();
        let mut store = Store::load(dir.path().join("state.json"));
        let (opened, unsupported) = authorize_paths(&mut store, vec![folder.clone()]);
        assert!(opened.is_empty());
        assert_eq!(unsupported, vec!["x.md"]);
        assert!(store.authorized_files.is_empty());
        let real = fs::canonicalize(&folder).unwrap();
        store.authorized_files.insert(real.clone());
        assert!(resolve_readable(&store, &real.to_string_lossy()).is_err());
        let shared: Shared = Arc::new(Mutex::new(store));
        assert!(opened_document(&shared, &real, &real.to_string_lossy()).is_err());
        assert!(shared.lock().unwrap().opened.is_empty());
    }

    #[test]
    fn image_paths_with_dot_components_are_refused_before_the_file_system_is_asked() {
        // Neither the document nor its directory exists: a lookup would say "missing", so the refusal came first.
        let document = Path::new("/no/such/directory/a.md");
        let refused = Err("Only relative local images are supported.".to_string());
        for relative in ["a/../b.png", "./b.png", "a/./b.png", "../b.png", "a/..", "/b.png", "C:\\b.png", "\\\\host\\share\\b.png"] {
            assert_eq!(image_path(document, relative), refused, "{relative}");
        }
        assert_eq!(image_path(document, "b.png"), Err("Image is missing or unavailable".to_string()));
    }

    #[test]
    fn removing_a_recent_that_is_not_in_the_library_revokes_it_in_the_same_session() {
        let dir = tempfile::tempdir().unwrap();
        let kept = dir.path().join("kept.pdf");
        let loose = dir.path().join("loose.pdf");
        let other = dir.path().join("other.pdf");
        for path in [&kept, &loose, &other] {
            fs::write(path, b"%PDF-1.4").unwrap();
        }
        let (kept, loose, other) = (fs::canonicalize(kept).unwrap(), fs::canonicalize(loose).unwrap(), fs::canonicalize(other).unwrap());
        let mut store = Store::load(dir.path().join("state.json"));
        store.add_documents(vec![LibraryDocument { path: kept.to_string_lossy().into_owned(), name: "kept.pdf".into(), format: "pdf".into(), ..LibraryDocument::default() }], None).unwrap();
        store.saved.recents = vec![recent_at(&kept), recent_at(&loose), recent_at(&other)];
        store.rebuild_authorized();
        let readable = |store: &Store, path: &Path| resolve_readable(store, &path.to_string_lossy()).is_ok();
        assert!(readable(&store, &kept) && readable(&store, &loose) && readable(&store, &other));
        store.remove_recent(&loose.to_string_lossy()).unwrap();
        assert!(!readable(&store, &loose), "no longer in the library or recents");
        assert!(readable(&store, &kept) && readable(&store, &other));
        store.remove_recent(&kept.to_string_lossy()).unwrap();
        assert!(readable(&store, &kept), "still in the library");
        store.clear_recents().unwrap();
        assert!(!readable(&store, &other));
        assert!(readable(&store, &kept));
        // Removing the library document revokes it too.
        store.edit_library(crate::state::LibraryChange::RemoveDocument { path: kept.to_string_lossy().into_owned() }).unwrap();
        assert!(!readable(&store, &kept));
    }

    #[cfg(windows)]
    #[test]
    fn a_unc_path_that_was_never_authorized_is_refused_without_asking_the_file_system() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::load(dir.path().join("state.json"));
        // An unreachable host would answer "Original is unavailable" only after a network lookup.
        for path in [r"\\host\share\x.pdf", r"\\?\UNC\host\share\x.pdf"] {
            assert_eq!(resolve_readable(&store, path), Err(crate::state::NOT_AUTHORIZED.to_string()), "{path}");
            assert_eq!(store.authorized_file(path), Err(crate::state::NOT_AUTHORIZED.to_string()), "{path}");
        }
    }

    #[test]
    fn read_ahead_reads_what_read_document_bytes_would_serve_and_nothing_else() {
        let dir = tempfile::tempdir().unwrap();
        let known = dir.path().join("known.pdf");
        let stranger = dir.path().join("stranger.pdf");
        let missing = dir.path().join("missing.pdf");
        fs::write(&known, vec![1u8; 4096]).unwrap();
        fs::write(&stranger, vec![2u8; 8192]).unwrap();
        let known = fs::canonicalize(&known).unwrap();
        let stranger = fs::canonicalize(&stranger).unwrap();
        let mut store = Store::load(dir.path().join("state.json"));
        store.saved.recents = vec![recent_at(&known)];
        store.rebuild_authorized();
        let name = |path: &Path| path.to_string_lossy().into_owned();
        // The two commands agree on every path.
        assert!(resolve_readable(&store, &name(&known)).is_ok());
        assert!(resolve_readable(&store, &name(&stranger)).is_err());
        let shared: Shared = Arc::new(Mutex::new(store));
        let prefetch = prefetch::Prefetch::default();
        assert!(prefetch.enqueue(vec![name(&stranger), name(&missing), name(&known)]));
        prefetch.drain(prefetch_resolver(shared.clone()), MAX_DOCUMENT);
        assert_eq!(prefetch.bytes_read(), 4096, "only the authorized document was read");
        // Access taken away after the call is honoured when the file's turn comes.
        shared.lock().unwrap().remove_recent(&name(&known)).unwrap();
        let again = prefetch::Prefetch::default();
        assert!(again.enqueue(vec![name(&known)]));
        again.drain(prefetch_resolver(shared), MAX_DOCUMENT);
        assert_eq!(again.bytes_read(), 0);
    }
}
