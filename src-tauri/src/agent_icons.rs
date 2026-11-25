//! The Marker Kit recipe JSON files the user assigned to agent kinds (Settings › Agent control › Icons).
//! A recipe file is checked (`v: 1`, valid layer types, face layer present, <= 512 KB), then copied into
//! `agent-icons/` beside the state file under a name this module picks; `state.json` maps each kind to that name.
//! The page never names a file: it sends the text of a file it was handed and asks for the assignments back by kind.

use crate::state::{now, Store};
use serde::Serialize;
use serde_json::Value;
use std::{collections::HashMap, ffi::OsStr, fs, io::Write, path::{Path, PathBuf}, sync::{Arc, Mutex}};
use tauri::{AppHandle, Manager, State};

/// The most an icon recipe file may weigh. src/agent-appearance.ts (`ICON_MAX_BYTES`) says the same to the user.
pub const MAX_ICON_BYTES: u64 = 512 * 1024;
const KIND_LIMIT: usize = 64;
const LAYER_TYPES: [&str; 8] = ["palette", "motion", "card", "surface", "face", "symbol", "ring", "tails"];
const SINGLETON_LAYERS: [&str; 6] = ["face", "symbol", "palette", "motion", "card", "surface"];

fn too_big(bytes: u64) -> String {
    format!("The file is {} KB; an icon recipe may be at most {} KB.", bytes.div_ceil(1024), MAX_ICON_BYTES / 1024)
}

/// Why `text` cannot be an agent icon recipe, or `Ok`: at most 512 KB, valid JSON object with `v: 1`,
/// a `layers` array of known Marker Kit layer types, at least one `face` layer, and at most one of each singleton layer.
/// The page runs the full attribute schema check (`marker-kit/recipe.ts`); this is the gate in front of the disk.
pub fn check_icon(text: &str) -> Result<(), String> {
    if text.len() as u64 > MAX_ICON_BYTES {
        return Err(too_big(text.len() as u64));
    }
    let data: Value = serde_json::from_str(text).map_err(|_| "The file is not valid JSON.".to_string())?;
    let Some(obj) = data.as_object() else {
        return Err("The file is not a Marker Kit recipe (expected a JSON object with v: 1 and layers).".into());
    };
    let mut reasons: Vec<String> = Vec::new();
    if obj.get("v").and_then(Value::as_i64) != Some(1) {
        reasons.push("v: expected v: 1.".into());
    }
    if let Some(seed) = obj.get("seed") {
        if !seed.is_null() && !seed.is_object() {
            reasons.push("seed: expected an object.".into());
        }
    }
    match obj.get("layers").and_then(Value::as_array) {
        None => reasons.push("layers: expected an array.".into()),
        Some(layers) => {
            let mut counts: HashMap<&str, usize> = HashMap::new();
            for (index, layer) in layers.iter().enumerate() {
                let kind = layer.get("type").and_then(Value::as_str);
                match kind {
                    Some(t) if LAYER_TYPES.contains(&t) => {
                        *counts.entry(t).or_insert(0) += 1;
                    }
                    _ => reasons.push(format!("layers[{index}].type: expected one of {}.", LAYER_TYPES.join(", "))),
                }
            }
            for singleton in SINGLETON_LAYERS {
                if let Some(&count) = counts.get(singleton) {
                    if count > 1 {
                        reasons.push(format!("layers: at most one {singleton} layer (found {count})."));
                    }
                }
            }
            if !counts.contains_key("face") {
                reasons.push("layers: a marker needs a face layer.".into());
            }
        }
    }
    if reasons.is_empty() { Ok(()) } else { Err(reasons.join(" ")) }
}

fn clean_kind(kind: &str) -> Result<String, String> {
    let kind = kind.trim();
    if kind.is_empty() || kind.chars().count() > KIND_LIMIT || kind.chars().any(char::is_control) {
        return Err("That is not an agent kind.".into());
    }
    Ok(kind.to_string())
}

/// `dir/name` when `name` is a bare file name, else `None`. The names in `state.json` are ours, but the file is editable: a name
/// that reaches outside `dir` is never read or deleted.
fn icon_path(dir: &Path, name: &str) -> Option<PathBuf> {
    (Path::new(name).file_name() == Some(OsStr::new(name))).then(|| dir.join(name))
}

impl Store {
    fn agent_icon_dir(&self) -> Result<PathBuf, String> {
        Ok(self.file.parent().ok_or("Invalid application-data directory")?.join("agent-icons"))
    }

    /// Checks `text` and keeps it as the icon recipe of `kind`, replacing the one it had.
    pub fn set_agent_icon(&mut self, kind: &str, text: &str) -> Result<(), String> {
        let kind = clean_kind(kind)?;
        check_icon(text)?;
        if !self.writable {
            return Err(self.warning.clone().unwrap_or_else(|| "The icon could not be saved.".into()));
        }
        let dir = self.agent_icon_dir()?;
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let mut stamp = now();
        let name = loop {
            let name = format!("icon-{stamp}.json");
            if !dir.join(&name).exists() {
                break name;
            }
            stamp += 1;
        };
        let mut temporary = tempfile::NamedTempFile::new_in(&dir).map_err(|e| e.to_string())?;
        temporary.write_all(text.as_bytes()).and_then(|()| temporary.as_file().sync_all()).map_err(|e| e.to_string())?;
        temporary.persist(dir.join(&name)).map_err(|e| e.error.to_string())?;
        let old = self.saved.agent_icons.insert(kind, name);
        self.persist()?;
        if let Some(path) = old.and_then(|old| icon_path(&dir, &old)) {
            let _ = fs::remove_file(path);
        }
        Ok(())
    }

    /// Forgets the icon recipe of `kind` and deletes its file.
    pub fn reset_agent_icon(&mut self, kind: &str) -> Result<(), String> {
        let dir = self.agent_icon_dir()?;
        if let Some(old) = self.saved.agent_icons.remove(kind.trim()) {
            self.persist()?;
            if let Some(path) = icon_path(&dir, &old) {
                let _ = fs::remove_file(path);
            }
        }
        Ok(())
    }

    /// The text of every assigned icon recipe, by kind. A file that has gone missing, grown past the limit or is not text is left out.
    pub fn agent_icons(&self) -> HashMap<String, String> {
        let Ok(dir) = self.agent_icon_dir() else { return HashMap::new() };
        self.saved.agent_icons.iter().filter_map(|(kind, name)| {
            let path = icon_path(&dir, name)?;
            if fs::metadata(&path).ok()?.len() > MAX_ICON_BYTES {
                return None;
            }
            Some((kind.clone(), fs::read_to_string(path).ok()?))
        }).collect()
    }
}

#[derive(Serialize)]
pub struct ChosenIcon {
    pub name: String,
    pub text: String,
}

/// Asks for a Marker Kit recipe JSON file and reads it, refusing one over the limit before reading it. `None` when the dialog is cancelled.
#[tauri::command]
pub async fn choose_agent_icon(app: AppHandle) -> Result<Option<ChosenIcon>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = rfd::FileDialog::new().set_title("Choose an agent icon recipe").add_filter("Agent icon recipe (JSON)", &["json"]);
        if let Some(window) = app.get_webview_window("main") {
            dialog = dialog.set_parent(&window);
        }
        let Some(chosen) = dialog.pick_file() else { return Ok(None) };
        let name = chosen.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let metadata = fs::metadata(&chosen).map_err(|e| format!("Could not open {name}: {e}"))?;
        if !metadata.is_file() {
            return Err("Choose a Marker Kit recipe JSON file, not a folder.".into());
        }
        if metadata.len() > MAX_ICON_BYTES {
            return Err(too_big(metadata.len()));
        }
        let text = fs::read_to_string(&chosen).map_err(|_| "The file is not valid JSON.".to_string())?;
        Ok(Some(ChosenIcon { name, text }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn set_agent_icon(kind: String, text: String, state: State<'_, Arc<Mutex<Store>>>) -> Result<(), String> {
    state.lock().map_err(|_| "Reading state is unavailable")?.set_agent_icon(&kind, &text)
}

#[tauri::command]
pub fn reset_agent_icon(kind: String, state: State<'_, Arc<Mutex<Store>>>) -> Result<(), String> {
    state.lock().map_err(|_| "Reading state is unavailable")?.reset_agent_icon(&kind)
}

#[tauri::command]
pub fn agent_icons(state: State<'_, Arc<Mutex<Store>>>) -> Result<HashMap<String, String>, String> {
    Ok(state.lock().map_err(|_| "Reading state is unavailable")?.agent_icons())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn recipe() -> Value {
        json!({
            "v": 1,
            "name": "test-marker",
            "kind": "omp",
            "symbol": "π",
            "layers": [
                { "id": "palette", "type": "palette", "attrs": {} },
                { "id": "motion", "type": "motion", "attrs": { "preset": "r4" } },
                { "id": "ring-1", "type": "ring", "attrs": { "form": "rosewindow", "fold": 3 } },
                { "id": "ring-2", "type": "ring", "attrs": { "form": "braillerose", "fold": 5 } },
                { "id": "face", "type": "face", "attrs": { "shape": "squircle" } },
                { "id": "symbol", "type": "symbol", "attrs": { "render": "vector" } }
            ]
        })
    }
    fn refusal(value: &Value) -> String {
        check_icon(&value.to_string()).unwrap_err()
    }
    fn store(dir: &std::path::Path) -> Store {
        Store::load(dir.join("state.json"))
    }

    #[test]
    fn a_complete_recipe_passes_and_each_refusal_says_why() {
        assert!(check_icon(&recipe().to_string()).is_ok());
        assert!(check_icon(&" ".repeat(MAX_ICON_BYTES as usize + 1)).unwrap_err().contains("512 KB"));
        assert!(check_icon("{").unwrap_err().contains("not valid JSON"));
        assert!(check_icon("[]").unwrap_err().contains("not a Marker Kit recipe"));

        let mut wrong_v = recipe();
        wrong_v["v"] = json!(2);
        assert!(refusal(&wrong_v).contains("expected v: 1"));

        let mut no_face = recipe();
        no_face["layers"].as_array_mut().unwrap().retain(|l| l["type"] != "face");
        assert!(refusal(&no_face).contains("needs a face layer"));

        let mut dup_face = recipe();
        dup_face["layers"].as_array_mut().unwrap().push(json!({ "id": "face-2", "type": "face" }));
        assert!(refusal(&dup_face).contains("at most one face layer"));

        let mut bad_layer = recipe();
        bad_layer["layers"].as_array_mut().unwrap().push(json!({ "id": "bad", "type": "lottie" }));
        assert!(refusal(&bad_layer).contains("layers[6].type"));

        let mut bad_seed = recipe();
        bad_seed["seed"] = json!("not-an-object");
        assert!(refusal(&bad_seed).contains("seed: expected an object"));
    }

    #[test]
    fn a_recipe_is_kept_by_kind_replaced_and_reset_with_its_file() {
        let dir = tempfile::tempdir().unwrap();
        let mut one = store(dir.path());
        let first = recipe().to_string();
        one.set_agent_icon("claude", &first).unwrap();
        let mut second = recipe();
        second["name"] = json!("second");
        one.set_agent_icon("claude", &second.to_string()).unwrap();
        let files = |d: &std::path::Path| fs::read_dir(d.join("agent-icons")).unwrap().count();
        assert_eq!(files(dir.path()), 1, "the replaced file is deleted");
        assert!(one.agent_icons()["claude"].contains("second"));

        // It survives a restart, and a bad kind or file is refused without touching what is kept.
        let mut again = store(dir.path());
        assert!(again.agent_icons()["claude"].contains("second"));
        assert!(again.set_agent_icon("  ", &first).is_err());
        assert!(again.set_agent_icon("codex", "{}").is_err());
        assert_eq!(again.agent_icons().len(), 1);

        again.reset_agent_icon("claude").unwrap();
        assert!(again.agent_icons().is_empty());
        assert_eq!(files(dir.path()), 0);
        assert!(store(dir.path()).agent_icons().is_empty());
    }

    #[test]
    fn a_hand_edited_state_file_cannot_point_outside_the_icon_folder() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("secret.json"), recipe().to_string()).unwrap();
        let mut store = store(dir.path());
        store.saved.agent_icons.insert("omp".into(), "../secret.json".into());
        assert!(store.agent_icons().is_empty());

        // Choosing or resetting an icon never deletes what such an entry names.
        store.set_agent_icon("omp", &recipe().to_string()).unwrap();
        assert!(dir.path().join("secret.json").exists());
        store.saved.agent_icons.insert("codex".into(), "../secret.json".into());
        store.reset_agent_icon("codex").unwrap();
        assert!(dir.path().join("secret.json").exists());
        assert!(!store.saved.agent_icons.contains_key("codex"));
    }
}
