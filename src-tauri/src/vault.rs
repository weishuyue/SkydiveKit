//! Current user's generic Windows credential. No registry, .env or argv values.
#[cfg(windows)]
mod windows {
    use std::ffi::c_void;
    use std::ptr::null_mut;
    const TARGET: &str = "SkydiveKit/DeepSeek/Flash";
    #[repr(C)]
    struct Credential {
        flags: u32,
        kind: u32,
        target: *mut u16,
        comment: *mut u16,
        last_written: [u32; 2],
        length: u32,
        blob: *mut u8,
        persist: u32,
        attributes_count: u32,
        attributes: *mut c_void,
        alias: *mut u16,
        user: *mut u16,
    }
    #[link(name = "advapi32")]
    extern "system" {
        fn CredReadW(name: *const u16, kind: u32, flags: u32, out: *mut *mut Credential) -> i32;
        fn CredFree(ptr: *mut c_void);
        fn CredWriteW(item: *const Credential, flags: u32) -> i32;
        fn CredDeleteW(name: *const u16, kind: u32, flags: u32) -> i32;
    }
    fn wide(text: &str) -> Vec<u16> {
        text.encode_utf16().chain([0]).collect()
    }
    pub fn load() -> Option<String> {
        let mut ptr = null_mut();
        unsafe {
            if CredReadW(wide(TARGET).as_ptr(), 1, 0, &mut ptr) == 0 || ptr.is_null() {
                return None;
            }
            let c = &*ptr;
            let result = if !c.blob.is_null() && (2..=1024).contains(&c.length) && c.length % 2 == 0
            {
                let bytes = std::slice::from_raw_parts(c.blob, c.length as usize);
                String::from_utf16(
                    &bytes
                        .chunks_exact(2)
                        .map(|x| u16::from_le_bytes([x[0], x[1]]))
                        .collect::<Vec<_>>(),
                )
                .ok()
            } else {
                None
            };
            CredFree(ptr.cast());
            result.filter(|s| valid(s))
        }
    }
    fn valid(key: &str) -> bool {
        (16..=256).contains(&key.len())
            && key.starts_with("sk-")
            && key
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
    }
    pub fn save(key: &str) -> bool {
        if !valid(key) {
            return false;
        }
        let mut name = wide(TARGET);
        let mut user = wide("deepseek-flash");
        let mut blob: Vec<_> = key.encode_utf16().collect();
        let value = Credential {
            flags: 0,
            kind: 1,
            target: name.as_mut_ptr(),
            comment: null_mut(),
            last_written: [0; 2],
            length: (blob.len() * 2) as u32,
            blob: blob.as_mut_ptr().cast(),
            persist: 2,
            attributes_count: 0,
            attributes: null_mut(),
            alias: null_mut(),
            user: user.as_mut_ptr(),
        };
        // CredWrite replaces the same generic credential in place. Never delete
        // a working entry before validating and writing its replacement.
        let saved = unsafe { CredWriteW(&value, 0) != 0 };
        blob.fill(0);
        saved && load().as_deref() == Some(key)
    }
    pub fn delete() -> bool {
        const ERROR_NOT_FOUND: i32 = 1168;
        let name = wide(TARGET);
        // Treat only an explicitly absent entry as already deleted. Read errors
        // (or a malformed stored value) do not imply that the vault is empty.
        let removed = unsafe { CredDeleteW(name.as_ptr(), 1, 0) };
        removed != 0 || std::io::Error::last_os_error().raw_os_error() == Some(ERROR_NOT_FOUND)
    }

    #[test]
    fn replacement_validation_is_local() {
        assert!(valid("sk-0123456789abcdef"));
        for key in [
            "",
            "sk-short",
            "not-a-deepseek-key",
            "sk-0123456789abcdef\n",
        ] {
            assert!(!valid(key));
        }
        assert!(!valid(&format!("sk-{}", "x".repeat(254))));
    }
}
#[cfg(windows)]
pub use windows::{delete, load, save};
#[cfg(not(windows))]
pub fn load() -> Option<String> {
    None
}
#[cfg(not(windows))]
pub fn save(_: &str) -> bool {
    false
}
#[cfg(not(windows))]
pub fn delete() -> bool {
    false
}
