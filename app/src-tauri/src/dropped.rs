// Files dropped from a file manager: WebKitGTK gives the page only their file: URI. Only real images are read.
use std::{fs, path::PathBuf};

const MAX_BYTES: u64 = 50 * 1024 * 1024;

fn path_of(uri: &str) -> Result<PathBuf, String> {
  let rest = uri.strip_prefix("file://").ok_or("not a file URI")?;
  let rest = rest.strip_prefix("localhost").unwrap_or(rest);
  if !rest.starts_with('/') {
    return Err("remote file URI".into());
  }
  let decoded = percent_encoding::percent_decode_str(rest).decode_utf8().map_err(|e| e.to_string())?;
  // Windows: '/C:/dir' is written with a leading slash.
  let drive = decoded.as_bytes().get(2) == Some(&b':');
  Ok(PathBuf::from(if drive { &decoded[1..] } else { &decoded[..] }))
}

/// The content has to match the extension, so that other files cannot be read by naming them like images.
fn is_image(extension: &str, data: &[u8]) -> bool {
  match extension {
    "png" => data.starts_with(b"\x89PNG\r\n\x1a\n"),
    "jpg" | "jpeg" => data.starts_with(&[0xff, 0xd8, 0xff]),
    "gif" => data.starts_with(b"GIF87a") || data.starts_with(b"GIF89a"),
    "webp" => data.starts_with(b"RIFF") && data.get(8..12) == Some(b"WEBP"),
    "svg" => std::str::from_utf8(data).is_ok_and(|s| s.trim_start_matches('\u{feff}').trim_start().starts_with('<') && s.contains("<svg")),
    _ => false,
  }
}

fn read_image(uri: &str) -> Result<Vec<u8>, String> {
  let path = path_of(uri)?;
  let name = path.display().to_string();
  let extension = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
  if crate::doc_root::image_mime(&extension).is_none() {
    return Err(format!("not an image: {name}"));
  }
  let meta = fs::metadata(&path).map_err(|e| format!("{name}: {e}"))?;
  if !meta.is_file() || meta.len() > MAX_BYTES {
    return Err(format!("not a file or larger than 50 MB: {name}"));
  }
  let data = fs::read(&path).map_err(|e| format!("{name}: {e}"))?;
  if is_image(&extension, &data) { Ok(data) } else { Err(format!("not an image: {name}")) }
}

#[tauri::command]
pub async fn read_dropped_image(uri: String) -> Result<tauri::ipc::Response, String> {
  tauri::async_runtime::spawn_blocking(move || read_image(&uri).map(tauri::ipc::Response::new))
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn reads_only_real_images() {
    let dir = tempfile::tempdir().unwrap();
    let png = dir.path().join("a b.png");
    fs::write(&png, b"\x89PNG\r\n\x1a\nrest").unwrap();
    #[cfg(unix)]
    assert!(read_image(&format!("file://{}", png.display().to_string().replace(' ', "%20"))).is_ok());
    fs::write(dir.path().join("secret.png"), "password").unwrap();
    assert!(read_image(&format!("file://{}/secret.png", dir.path().display())).is_err());
    assert!(read_image("file:///etc/hostname").is_err());
    assert!(read_image("file://server/share/a.png").is_err());
    assert!(read_image("https://x.test/a.png").is_err());
  }
}
