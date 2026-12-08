//! Извлечение файлов из RPA-архива (ARCH §4).
//!
//! Файлы пишутся по путям из индекса относительно папки, в которой лежит архив
//! (аналог запуска `unrpa` с CWD = папка архива, как в legacy). Существующие файлы
//! пропускаются, если не задан `force`. После успешного извлечения создаётся маркер
//! `<имя-архива>.extracted_by_rpyedit` (совместимость с legacy 1:1).

use std::collections::BTreeMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Component, Path, PathBuf};

use crate::error::RpaError;
use crate::header;

/// Отчёт об извлечении одного архива.
#[derive(Debug, Default)]
pub struct ExtractReport {
    /// Записано файлов.
    pub extracted: usize,
    /// Пропущено (уже существуют, без force).
    pub skipped: usize,
    /// Ошибки по отдельным файлам (`"path: причина"`).
    pub errors: Vec<String>,
    /// Архив уже распакован ранее (маркер найден, force не задан).
    pub already_extracted: bool,
}

impl ExtractReport {
    pub fn is_ok(&self) -> bool {
        self.errors.is_empty()
    }
}

/// Маркер распаковки: `<archive>.rpa.extracted_by_rpyedit` рядом с архивом
/// (legacy: `rpa_path.with_suffix(rpa_path.suffix + '.extracted_by_rpyedit')`).
pub fn marker_path(archive: &Path) -> PathBuf {
    let mut name = archive
        .file_name()
        .map(|s| s.to_os_string())
        .unwrap_or_default();
    name.push(".extracted_by_rpyedit");
    match archive.parent() {
        Some(parent) => parent.join(name),
        None => PathBuf::from(name),
    }
}

/// Существует ли маркер распаковки архива.
pub fn is_extracted(archive: &Path) -> bool {
    marker_path(archive).is_file()
}

#[cold]
fn tracing_marker_warn(archive: &Path, e: &std::io::Error) {
    // rpy-rpa не зависит от tracing; предупреждение печатаем в stderr —
    // отсутствие маркера не делает распаковку неуспешной.
    eprintln!(
        "rpy-rpa: не удалось создать маркер {}: {e}",
        marker_path(archive).display()
    );
}

/// Нормализует путь из индекса в относительный путь ФС.
/// Отклоняет абсолютные пути и выхода за пределы корня (`..`).
fn normalize_entry_path(raw: &str) -> Result<PathBuf, RpaError> {
    let normalized = raw.replace('\\', "/");
    let mut out = PathBuf::new();
    let mut depth: i32 = 0;
    for part in normalized.split('/') {
        if part.is_empty() || part == "." {
            continue;
        }
        if part == ".." {
            depth -= 1;
            if depth < 0 {
                return Err(RpaError::Corrupt(format!(
                    "путь в индексе выходит за пределы архива: {raw:?}"
                )));
            }
            continue;
        }
        // Запрет абсолютных/дисковых путей внутри компонентов.
        if part.contains(':') {
            return Err(RpaError::Corrupt(format!(
                "недопустимый компонент пути в индексе: {raw:?}"
            )));
        }
        depth += 1;
        out.push(part);
    }
    if out.as_os_str().is_empty() {
        return Err(RpaError::Corrupt(format!("пустой путь в индексе: {raw:?}")));
    }
    // Финальная проверка: только Normal-компоненты.
    for c in out.components() {
        if !matches!(c, Component::Normal(_)) {
            return Err(RpaError::Corrupt(format!(
                "недопустимый путь в индексе: {raw:?}"
            )));
        }
    }
    Ok(out)
}

/// Извлекает архив в его собственную папку.
///
/// - `force = true` — перезаписывать существующие файлы и игнорировать маркер.
pub fn extract_archive(archive: &Path, force: bool) -> Result<ExtractReport, RpaError> {
    let dest = archive.parent().map(Path::to_path_buf).unwrap_or_default();
    let marker = marker_path(archive);
    extract_archive_impl(archive, &dest, &marker, None, force)
}

/// Извлекает архив в произвольную изолированную папку (например `<game_root>/.retr/cache/unpacked`),
/// не замусоривая исходную папку `game/`. Если задан `only_extensions` (в нижнем регистре без точки,
/// напр. `&["rpyc", "rpy"]`), извлекаются только файлы с указанными расширениями.
pub fn extract_archive_to(
    archive: &Path,
    dest_dir: &Path,
    marker_file: &Path,
    only_extensions: Option<&[&str]>,
    force: bool,
) -> Result<ExtractReport, RpaError> {
    extract_archive_impl(archive, dest_dir, marker_file, only_extensions, force)
}

fn extract_archive_impl(
    archive: &Path,
    dest_dir: &Path,
    marker_file: &Path,
    only_extensions: Option<&[&str]>,
    force: bool,
) -> Result<ExtractReport, RpaError> {
    if !force && marker_file.is_file() {
        return Ok(ExtractReport {
            already_extracted: true,
            ..Default::default()
        });
    }

    let mut file = File::open(archive)?;
    let header = header::open_archive(&mut file)?;

    let mut report = ExtractReport::default();
    // BTreeMap — детерминированный порядок извлечения.
    let entries: BTreeMap<&String, &header::RpaEntry> = header.index.iter().collect();

    for (raw_path, entry) in entries {
        let rel = match normalize_entry_path(raw_path) {
            Ok(rel) => rel,
            Err(e) => {
                report.errors.push(format!("{raw_path}: {e}"));
                continue;
            }
        };
        if let Some(exts) = only_extensions {
            let matches_ext = rel
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| exts.iter().any(|want| e.eq_ignore_ascii_case(want)));
            if !matches_ext {
                report.skipped += 1;
                continue;
            }
        }
        let target = dest_dir.join(&rel);
        if target.exists() && !force {
            report.skipped += 1;
            continue;
        }
        if let Err(e) = extract_entry(&mut file, entry, &target) {
            report.errors.push(format!("{raw_path}: {e}"));
            continue;
        }
        report.extracted += 1;
    }

    if report.is_ok() {
        if let Some(parent) = marker_file.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Err(e) = File::create(marker_file) {
            tracing_marker_warn(marker_file, &e);
        }
    }
    Ok(report)
}

fn extract_entry(file: &mut File, entry: &header::RpaEntry, target: &Path) -> Result<(), RpaError> {
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let mut out = File::create(target)?;
    // Файл = конкатенация сегментов: prefix_i + [offset_i .. offset_i+length_i].
    for segment in &entry.segments {
        if !segment.prefix.is_empty() {
            out.write_all(&segment.prefix)?;
        }
        file.seek(SeekFrom::Start(segment.offset))?;
        copy_exact(file, &mut out, segment.length)?;
    }
    out.flush()?;
    Ok(())
}

/// Копирует ровно `len` байт (ошибка при преждевременном EOF).
fn copy_exact<R: Read, W: Write>(r: &mut R, w: &mut W, len: u64) -> Result<(), RpaError> {
    let mut buf = vec![0u8; 64 * 1024];
    let mut remaining = len;
    while remaining > 0 {
        let want = buf.len().min(remaining as usize);
        let n = r.read(&mut buf[..want])?;
        if n == 0 {
            return Err(RpaError::Corrupt(format!(
                "неожиданный EOF: не хватает {} байт данных",
                remaining
            )));
        }
        w.write_all(&buf[..n])?;
        remaining -= n as u64;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn marker_path_matches_legacy() {
        let p = Path::new("/proj/game/archive.rpa");
        assert_eq!(
            marker_path(p),
            PathBuf::from("/proj/game/archive.rpa.extracted_by_rpyedit")
        );
    }

    #[test]
    fn normalize_rejects_escape_and_absolute() {
        assert!(normalize_entry_path("game/script.rpy").is_ok());
        assert!(normalize_entry_path("game\\tl\\ru.rpy").is_ok());
        assert!(normalize_entry_path("../evil.rpy").is_err());
        assert!(normalize_entry_path("game/../../evil.rpy").is_err());
        assert!(normalize_entry_path("C:/evil.rpy").is_err());
        assert!(normalize_entry_path("").is_err());
        assert!(normalize_entry_path("./a/./b.rpy").is_ok());
    }
}
