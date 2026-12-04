//! Per-user Windows shell registration for the "Open with" menu.
//! Writes only under HKEY_CURRENT_USER and never sets VEYRA as the default app.

use std::io;
use winreg::enums::{HKEY_CURRENT_USER, KEY_SET_VALUE};
use winreg::RegKey;

const PROG_ID: &str = "VEYRA.PDF";

fn classes(sub: &str) -> String {
    format!(r"Software\Classes\{sub}")
}

pub fn open_with_registered() -> bool {
    RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(classes(&format!(r"{PROG_ID}\shell\open\command")))
        .is_ok()
}

fn exe_name() -> String {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.file_name().map(|n| n.to_string_lossy().into_owned()))
        .unwrap_or_else(|| "VEYRA.exe".to_string())
}

pub fn set_open_with(enable: bool) -> io::Result<()> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let exe_name = exe_name();
    if enable {
        let exe = std::env::current_exe()?;
        let exe = exe.to_string_lossy().into_owned();

        let (prog, _) = hkcu.create_subkey(classes(PROG_ID))?;
        prog.set_value("", &"PDF Document")?;
        let (icon, _) = hkcu.create_subkey(classes(&format!(r"{PROG_ID}\DefaultIcon")))?;
        icon.set_value("", &format!("\"{exe}\",0"))?;
        let (cmd, _) = hkcu.create_subkey(classes(&format!(r"{PROG_ID}\shell\open\command")))?;
        cmd.set_value("", &format!("\"{exe}\" \"%1\""))?;

        let (open_with, _) = hkcu.create_subkey(classes(r".pdf\OpenWithProgids"))?;
        open_with.set_value(PROG_ID, &"")?;

        let (app, _) = hkcu.create_subkey(classes(&format!(r"Applications\{exe_name}")))?;
        app.set_value("FriendlyAppName", &"VEYRA")?;
        let (types, _) =
            hkcu.create_subkey(classes(&format!(r"Applications\{exe_name}\SupportedTypes")))?;
        types.set_value(".pdf", &"")?;
    } else {
        let _ = hkcu.delete_subkey_all(classes(PROG_ID));
        let _ = hkcu.delete_subkey_all(classes(&format!(r"Applications\{exe_name}")));
        if let Ok(key) = hkcu.open_subkey_with_flags(classes(r".pdf\OpenWithProgids"), KEY_SET_VALUE) {
            let _ = key.delete_value(PROG_ID);
        }
    }
    Ok(())
}

const LINK_SCHEME: &str = "veyra";

pub fn link_protocol_registered() -> bool {
    RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(classes(&format!(r"{LINK_SCHEME}\shell\open\command")))
        .is_ok()
}

/// Registers veyra:// links for the current user so other apps (e.g. Obsidian) can open them.
pub fn set_link_protocol(enable: bool) -> io::Result<()> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    if enable {
        let exe = std::env::current_exe()?;
        let exe = exe.to_string_lossy().into_owned();
        let (root, _) = hkcu.create_subkey(classes(LINK_SCHEME))?;
        root.set_value("", &"URL:VEYRA link")?;
        root.set_value("URL Protocol", &"")?;
        let (icon, _) = hkcu.create_subkey(classes(&format!(r"{LINK_SCHEME}\DefaultIcon")))?;
        icon.set_value("", &format!("\"{exe}\",0"))?;
        let (cmd, _) = hkcu.create_subkey(classes(&format!(r"{LINK_SCHEME}\shell\open\command")))?;
        cmd.set_value("", &format!("\"{exe}\" \"%1\""))?;
    } else {
        let _ = hkcu.delete_subkey_all(classes(LINK_SCHEME));
    }
    Ok(())
}
