use std::path::{Path, PathBuf};
use tokio::fs;

use crate::error::AppResult;

/// Manages local disk directories for media, proxies, thumbnails, and exports.
#[derive(Clone)]
pub struct StorageService {
    pub root: PathBuf,
}

impl StorageService {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }

    pub async fn ensure_dirs(&self) -> AppResult<()> {
        for sub in ["media", "proxies", "thumbnails", "exports"] {
            fs::create_dir_all(self.root.join(sub)).await?;
        }
        Ok(())
    }

    pub fn media_path(&self, filename: &str) -> PathBuf {
        self.root.join("media").join(filename)
    }

    pub fn proxy_path(&self, filename: &str) -> PathBuf {
        self.root.join("proxies").join(filename)
    }

    pub fn thumbnail_path(&self, filename: &str) -> PathBuf {
        self.root.join("thumbnails").join(filename)
    }

    pub fn export_path(&self, filename: &str) -> PathBuf {
        self.root.join("exports").join(filename)
    }

    pub fn resolve_relative(&self, rel: &str) -> PathBuf {
        let clean = rel.trim_start_matches('/');
        self.root.join(clean)
    }

    pub async fn remove_if_exists(&self, path: &Path) {
        if path.exists() {
            let _ = fs::remove_file(path).await;
        }
    }
}
