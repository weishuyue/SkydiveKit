//! Explicit, local settings commands. A synthetic probe never touches a window.
use super::Lab;
use skydivekit::{vault, vision};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::State;

// Acquired under the lab lock. Drop the lab lock before waiting for the API
// so Stop and status remain available, even across a slow or cancelled probe.
static BUSY: AtomicBool = AtomicBool::new(false);
pub(super) fn busy() -> bool {
    BUSY.load(Ordering::Acquire)
}

struct KeyOperation;
impl KeyOperation {
    fn begin(live: bool, consent: bool) -> Result<Self, &'static str> {
        if !consent {
            return Err("consent");
        }
        if live || BUSY.swap(true, Ordering::AcqRel) {
            return Err("busy");
        }
        Ok(Self)
    }
}
impl Drop for KeyOperation {
    fn drop(&mut self) {
        BUSY.store(false, Ordering::Release);
    }
}

#[tauri::command]
pub fn mission_save_key(lab: State<'_, Lab>, key: String) -> bool {
    let Ok(_guard) = KeyOperation::begin(lab.lock().state.live(), true) else {
        return false;
    };
    vault::save(key.trim())
}

#[tauri::command]
pub fn mission_delete_key(lab: State<'_, Lab>, confirm: bool) -> bool {
    let Ok(_guard) = KeyOperation::begin(lab.lock().state.live(), confirm) else {
        return false;
    };
    vault::delete()
}

#[tauri::command]
pub async fn mission_test_key(lab: State<'_, Lab>, consent: bool) -> Result<u64, String> {
    let _guard = KeyOperation::begin(lab.lock().state.live(), consent)?;
    let key = vault::load().ok_or("missing")?;
    vision::test_deepseek_key(&key).await.map_err(String::from)
}

#[test]
fn operations_require_consent_and_exclude_live_or_overlapping_requests() {
    assert_eq!(KeyOperation::begin(false, false).err(), Some("consent"));
    assert_eq!(KeyOperation::begin(true, true).err(), Some("busy"));
    assert!(!busy());
    let guard = KeyOperation::begin(false, true).unwrap();
    assert!(busy());
    assert_eq!(KeyOperation::begin(false, true).err(), Some("busy"));
    assert!(busy());
    drop(guard);
    assert!(!busy());
}
