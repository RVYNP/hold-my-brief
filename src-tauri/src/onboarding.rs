//! Onboarding helpers: detects the `hmb` CLI and installed coding agents (Claude Code,
//! Codex / omp, T3 Code, Cursor), installs the bundled `hmb` binary onto PATH (`~/.local/bin`),
//! and links/writes the bundled `skills/hold-my-brief/SKILL.md` skill file on request.

use serde::Serialize;
use std::{
    env,
    fs,
    path::{Path, PathBuf},
};

const SKILL_MD: &str = include_str!("../../skills/hold-my-brief/SKILL.md");

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentEntry {
    pub id: String,
    pub name: String,
    pub detail: String,
    pub detected: bool,
    /// One of `"linked"`, `"ready"`, `"installable"`, `"mcp"`.
    pub status: String,
    pub action_label: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentSetupStatus {
    pub cli_installed: bool,
    pub cli_on_path: bool,
    pub cli_path: Option<String>,
    pub bundled_cli_path: Option<String>,
    pub can_install_cli: bool,
    pub mcp_json: String,
    pub agents: Vec<AgentEntry>,
}

fn home_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        env::var_os("USERPROFILE").map(PathBuf::from)
    }
    #[cfg(not(windows))]
    {
        env::var_os("HOME").map(PathBuf::from)
    }
}

fn cli_binary_name() -> &'static str {
    #[cfg(windows)]
    {
        "hmb.exe"
    }
    #[cfg(not(windows))]
    {
        "hmb"
    }
}

fn path_entries() -> Vec<PathBuf> {
    env::var_os("PATH")
        .map(|raw| env::split_paths(&raw).collect())
        .unwrap_or_default()
}

fn find_on_path(binary: &str, dirs: &[PathBuf]) -> Option<PathBuf> {
    for dir in dirs {
        let candidate = dir.join(binary);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

fn bundled_cli_beside_exe() -> Option<PathBuf> {
    let exe = env::current_exe().ok()?;
    let parent = exe.parent()?;
    let candidate = parent.join(cli_binary_name());
    candidate.is_file().then_some(candidate)
}

fn default_user_bin_dir(home: &Path) -> PathBuf {
    #[cfg(windows)]
    {
        env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join("AppData").join("Local"))
            .join("Programs")
            .join("Hold My Brief")
    }
    #[cfg(not(windows))]
    {
        home.join(".local").join("bin")
    }
}

pub fn mcp_config_json(cli_command: &str) -> String {
    serde_json::to_string_pretty(&serde_json::json!({
        "mcpServers": {
            "hold-my-brief": {
                "command": cli_command,
                "args": ["mcp"]
            }
        }
    }))
    .unwrap_or_else(|_| r#"{"mcpServers":{"hold-my-brief":{"command":"hmb","args":["mcp"]}}}"#.to_string())
}

fn display_home_path(home: &Path, path: &Path) -> String {
    if let Ok(rel) = path.strip_prefix(home) {
        #[cfg(windows)]
        {
            return format!(r"%USERPROFILE%\{}", rel.display());
        }
        #[cfg(not(windows))]
        {
            return format!("~/{}", rel.display());
        }
    }
    path.display().to_string()
}

pub fn inspect_agent_setup(
    home: &Path,
    user_bin_dir: &Path,
    path_dirs: &[PathBuf],
    bundled_cli: Option<&Path>,
) -> AgentSetupStatus {
    let bin = cli_binary_name();
    let user_bin = user_bin_dir.join(bin);
    let path_cli = find_on_path(bin, path_dirs);
    let cli_on_path = path_cli.is_some();
    let installed_cli = path_cli.or_else(|| user_bin.is_file().then_some(user_bin));
    let cli_installed = installed_cli.is_some();
    let bundled_cli_path = bundled_cli
        .filter(|p| p.is_file())
        .map(|p| p.to_string_lossy().into_owned());
    let can_install_cli = bundled_cli_path.is_some();

    let claude_dir = home.join(".claude");
    let claude_skill = claude_dir.join("skills").join("hold-my-brief").join("SKILL.md");
    let claude_detected = claude_dir.is_dir() || find_on_path("claude", path_dirs).is_some();
    let claude_linked = claude_skill.is_file();

    let agents_dir = home.join(".agents");
    let codex_skill = agents_dir.join("skills").join("hold-my-brief").join("SKILL.md");
    let codex_detected = agents_dir.is_dir()
        || home.join(".codex").is_dir()
        || home.join(".omp").is_dir()
        || find_on_path("codex", path_dirs).is_some()
        || find_on_path("omp", path_dirs).is_some();
    let codex_linked = codex_skill.is_file();

    let t3_detected = home.join(".t3").is_dir()
        || Path::new("/Applications/T3 Code.app").exists()
        || Path::new("/Applications/T3 Code (Beta).app").exists();

    let cursor_detected = home.join(".cursor").is_dir()
        || Path::new("/Applications/Cursor.app").exists()
        || find_on_path("cursor", path_dirs).is_some();

    let agents = vec![
        AgentEntry {
            id: "claude-code".into(),
            name: "Claude Code".into(),
            detail: display_home_path(home, &claude_dir.join("skills")),
            detected: claude_detected,
            status: if claude_linked { "linked" } else { "installable" }.into(),
            action_label: if claude_linked { "Skill linked" } else { "Install skill" }.into(),
        },
        AgentEntry {
            id: "codex-omp".into(),
            name: "Codex / omp".into(),
            detail: display_home_path(home, &agents_dir.join("skills")),
            detected: codex_detected,
            status: if codex_linked { "linked" } else { "installable" }.into(),
            action_label: if codex_linked { "Skill linked" } else { "Install skill" }.into(),
        },
        AgentEntry {
            id: "t3-code".into(),
            name: "T3 Code".into(),
            detail: if cli_on_path {
                "hmb on PATH".into()
            } else if cli_installed {
                format!("Installed to {} — add it to PATH", display_home_path(home, user_bin_dir))
            } else {
                "Needs hmb on PATH".into()
            },
            detected: t3_detected,
            status: if cli_on_path { "ready" } else { "mcp" }.into(),
            action_label: if cli_on_path { "Ready" } else { "Copy MCP JSON" }.into(),
        },
        AgentEntry {
            id: "cursor".into(),
            name: "Cursor / MCP".into(),
            detail: "hmb mcp (7 tools)".into(),
            detected: cursor_detected,
            status: "mcp".into(),
            action_label: "Copy MCP JSON".into(),
        },
    ];

    let mcp_command = if cli_on_path {
        "hmb".to_string()
    } else if let Some(installed) = &installed_cli {
        installed.to_string_lossy().into_owned()
    } else if let Some(bundled) = &bundled_cli_path {
        bundled.clone()
    } else {
        "hmb".to_string()
    };

    AgentSetupStatus {
        cli_installed,
        cli_on_path,
        cli_path: installed_cli.map(|p| display_home_path(home, &p)),
        bundled_cli_path,
        can_install_cli,
        mcp_json: mcp_config_json(&mcp_command),
        agents,
    }
}

pub fn install_cli_into(bin_dir: &Path, bundled_cli: &Path) -> Result<PathBuf, String> {
    if !bundled_cli.is_file() {
        return Err("The bundled hmb binary was not found beside the app.".into());
    }
    fs::create_dir_all(bin_dir)
        .map_err(|e| format!("Could not create {}: {e}", bin_dir.display()))?;
    let target = bin_dir.join(cli_binary_name());
    if target.exists() || target.symlink_metadata().is_ok() {
        let meta = fs::symlink_metadata(&target)
            .map_err(|e| format!("Could not inspect {}: {e}", target.display()))?;
        if meta.file_type().is_symlink() {
            fs::remove_file(&target)
                .map_err(|e| format!("Could not replace existing symlink {}: {e}", target.display()))?;
        } else {
            return Err(format!("Refusing to overwrite existing file at {}", target.display()));
        }
    }
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(bundled_cli, &target)
            .map_err(|e| format!("Could not link {} to {}: {e}", bundled_cli.display(), target.display()))?;
    }
    #[cfg(windows)]
    {
        fs::copy(bundled_cli, &target)
            .map_err(|e| format!("Could not copy {} to {}: {e}", bundled_cli.display(), target.display()))?;
    }
    Ok(target)
}

pub fn install_skill_for(home: &Path, agent_id: &str) -> Result<PathBuf, String> {
    let skill_dir = match agent_id {
        "claude-code" => home.join(".claude").join("skills").join("hold-my-brief"),
        "codex-omp" => home.join(".agents").join("skills").join("hold-my-brief"),
        _ => return Err(format!("Unsupported skill target: {agent_id}")),
    };
    fs::create_dir_all(&skill_dir)
        .map_err(|e| format!("Could not create {}: {e}", skill_dir.display()))?;
    let skill_file = skill_dir.join("SKILL.md");
    fs::write(&skill_file, SKILL_MD)
        .map_err(|e| format!("Could not write {}: {e}", skill_file.display()))?;
    Ok(skill_file)
}

#[tauri::command]
pub fn onboarding_agent_status() -> Result<AgentSetupStatus, String> {
    let home = home_dir().ok_or("Could not determine home directory.")?;
    let bin_dir = default_user_bin_dir(&home);
    let bundled = bundled_cli_beside_exe();
    Ok(inspect_agent_setup(&home, &bin_dir, &path_entries(), bundled.as_deref()))
}

#[tauri::command]
pub fn onboarding_install_cli() -> Result<AgentSetupStatus, String> {
    let home = home_dir().ok_or("Could not determine home directory.")?;
    let bundled = bundled_cli_beside_exe()
        .ok_or("The bundled hmb binary was not found. Build it with `cargo build --release --bin hmb`.")?;
    let bin_dir = default_user_bin_dir(&home);
    install_cli_into(&bin_dir, &bundled)?;
    Ok(inspect_agent_setup(&home, &bin_dir, &path_entries(), Some(&bundled)))
}

#[tauri::command]
pub fn onboarding_install_skill(agent: String) -> Result<AgentSetupStatus, String> {
    let home = home_dir().ok_or("Could not determine home directory.")?;
    let bin_dir = default_user_bin_dir(&home);
    install_skill_for(&home, &agent)?;
    let bundled = bundled_cli_beside_exe();
    Ok(inspect_agent_setup(&home, &bin_dir, &path_entries(), bundled.as_deref()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_agents_and_installs_cli_and_skills_into_temp_home() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("home");
        let bin = home.join(".local").join("bin");
        let bundled = dir.path().join(cli_binary_name());
        fs::create_dir_all(home.join(".claude")).unwrap();
        fs::create_dir_all(home.join(".agents")).unwrap();
        fs::write(&bundled, b"#!/bin/sh\necho ok\n").unwrap();

        let before = inspect_agent_setup(&home, &bin, &[], Some(&bundled));
        assert!(!before.cli_installed);
        assert!(before.can_install_cli);
        let claude = before.agents.iter().find(|a| a.id == "claude-code").unwrap();
        assert!(claude.detected);
        assert_eq!(claude.status, "installable");

        let installed_target = install_cli_into(&bin, &bundled).unwrap();
        install_skill_for(&home, "claude-code").unwrap();
        install_skill_for(&home, "codex-omp").unwrap();

        // Installed in user bin dir, but NOT on PATH: MCP JSON must use the absolute path and T3 is not "ready".
        let off_path = inspect_agent_setup(&home, &bin, &[], Some(&bundled));
        assert!(off_path.cli_installed);
        assert!(!off_path.cli_on_path);
        assert!(off_path.mcp_json.contains(&installed_target.to_string_lossy().replace('\\', "\\\\")));
        assert_ne!(off_path.agents.iter().find(|a| a.id == "t3-code").unwrap().status, "ready");

        // On PATH: MCP JSON uses "hmb" and T3 is "ready".
        let after = inspect_agent_setup(&home, &bin, &[bin.clone()], Some(&bundled));
        assert!(after.cli_installed);
        assert!(after.cli_on_path);
        assert!(after.mcp_json.contains("\"hmb\""));
        assert_eq!(after.agents.iter().find(|a| a.id == "claude-code").unwrap().status, "linked");
        assert_eq!(after.agents.iter().find(|a| a.id == "codex-omp").unwrap().status, "linked");
        assert_eq!(after.agents.iter().find(|a| a.id == "t3-code").unwrap().status, "ready");
        assert!(home.join(".claude/skills/hold-my-brief/SKILL.md").is_file());
        assert!(home.join(".agents/skills/hold-my-brief/SKILL.md").is_file());
    }

    #[test]
    fn refuses_to_overwrite_existing_regular_file() {
        let dir = tempfile::tempdir().unwrap();
        let bin = dir.path().join("bin");
        let bundled = dir.path().join(cli_binary_name());
        fs::create_dir_all(&bin).unwrap();
        fs::write(&bundled, b"new").unwrap();
        fs::write(bin.join(cli_binary_name()), b"existing").unwrap();
        assert!(install_cli_into(&bin, &bundled).is_err());
    }

    #[test]
    fn refuses_unknown_skill_target() {
        let dir = tempfile::tempdir().unwrap();
        assert!(install_skill_for(dir.path(), "unknown-agent").is_err());
    }
}
