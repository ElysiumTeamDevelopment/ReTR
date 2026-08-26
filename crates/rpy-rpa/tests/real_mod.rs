//! Тесты на реальных архивах из мода RoseBonds (RPA-3.0 с XOR-ключом):
//! `test-rpy/testmod/RoseBonds-1-Renpy7Mod/game/`.
//! Закрывают пробел «нет образцов .rpa из реальных игр» (TODO Фаза 3).
//! Если фикстур нет в рабочей копии (крупные файлы могут не коммититься),
//! тесты пропускаются с сообщением.

use std::path::{Path, PathBuf};

use rpy_rpa::{extract_archive, is_extracted, open_archive, RpaVersion};

fn repo_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .canonicalize()
        .unwrap()
}

fn game_dir() -> PathBuf {
    repo_root().join("test-rpy/testmod/RoseBonds-1-Renpy7Mod/game")
}

fn scripts_rpa() -> PathBuf {
    game_dir().join("scripts.rpa")
}

fn mod_assets_rpa() -> PathBuf {
    game_dir().join("mod_assets.rpa")
}

/// Путь к фикстуре или `None` (тест пропускается).
fn fixture(path: &Path) -> Option<PathBuf> {
    if path.is_file() {
        Some(path.to_path_buf())
    } else {
        eprintln!("фикстура {} отсутствует — тест пропущен", path.display());
        None
    }
}

fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "rpy-rpa-real-{name}-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn real_rpa3_index_is_readable() {
    let Some(rpa) = fixture(&scripts_rpa()) else {
        return;
    };
    let mut file = std::fs::File::open(rpa).unwrap();
    let header = open_archive(&mut file).expect("заголовок реального RPA-3.0 должен читаться");
    assert_eq!(header.version, RpaVersion::Rpa3);
    assert_ne!(header.key, 0, "у RPA-3.0 ключ не нулевой");
    assert_eq!(header.index.len(), 55);

    let mut names: Vec<&String> = header.index.keys().collect();
    names.sort();
    // Печатается при `cargo test -- --nocapture` для инспекции содержимого.
    for name in &names {
        let e = &header.index[*name];
        println!(
            "{name}: segments={} total_len={}",
            e.segments.len(),
            e.total_len()
        );
    }
    // В архиве мода лежат скомпилированные скрипты (.rpyc) и ресурсы.
    assert!(
        names.iter().any(|n| n.ends_with(".rpyc")),
        "в scripts.rpa ожидаются .rpyc"
    );
    assert!(
        names
            .iter()
            .all(|n| n.ends_with(".rpyc") || n.ends_with(".chr") || n.ends_with(".txt")),
        "неожиданный состав архива: {names:?}"
    );
}

#[test]
fn real_rpa3_extracts_and_skips_on_rerun() {
    let Some(rpa) = fixture(&scripts_rpa()) else {
        return;
    };
    let tmp = temp_dir("extract");
    let archive = tmp.join("scripts.rpa");
    std::fs::copy(&rpa, &archive).unwrap();

    let report = extract_archive(&archive, false).expect("извлечение реального RPA-3.0");
    assert!(report.is_ok(), "ошибки: {:?}", report.errors);
    assert!(!report.already_extracted);
    assert!(is_extracted(&archive));
    // 50 .rpyc + 4 .chr + 1 .txt в индексе реального архива.
    assert_eq!(report.extracted, 55, "отчёт: {:?}", report);

    // Извлечённые .rpyc непустые, все файлы на месте.
    let mut rpyc_found = 0usize;
    let stack = &mut vec![tmp.clone()];
    while let Some(dir) = stack.pop() {
        for entry in std::fs::read_dir(&dir).unwrap().flatten() {
            let path = entry.path();
            if path.is_dir() {
                stack.push(path);
            } else if path.extension().is_some_and(|e| e == "rpyc") {
                rpyc_found += 1;
                let data = std::fs::read(&path).unwrap();
                assert!(!data.is_empty(), "пустой извлечённый файл {path:?}");
            }
        }
    }
    assert_eq!(rpyc_found, 50, "из архива не все .rpyc появились");

    // Повторный запуск — пропуск по маркеру.
    let second = extract_archive(&archive, false).unwrap();
    assert!(second.already_extracted);
    // force — переизвлечение.
    let forced = extract_archive(&archive, true).unwrap();
    assert!(forced.is_ok(), "ошибки: {:?}", forced.errors);
    assert!(!forced.already_extracted);

    std::fs::remove_dir_all(&tmp).ok();
}

/// Золотая проверка: часть записей архива дублируется свободными файлами в
/// `game/` мода — извлечённые байты должны совпасть с ними 1:1 (XOR/prefix/
/// сегменты интерпретированы верно).
#[test]
fn extracted_files_match_loose_copies() {
    let Some(rpa) = fixture(&scripts_rpa()) else {
        return;
    };
    let tmp = temp_dir("golden");
    let archive = tmp.join("scripts.rpa");
    std::fs::copy(&rpa, &archive).unwrap();
    let report = extract_archive(&archive, true).unwrap();
    assert!(report.is_ok(), "ошибки: {:?}", report.errors);

    let mut checked = 0usize;
    let stack = &mut vec![tmp.clone()];
    while let Some(dir) = stack.pop() {
        for entry in std::fs::read_dir(&dir).unwrap().flatten() {
            let path = entry.path();
            if path.is_dir() {
                stack.push(path);
                continue;
            }
            if path.file_name().is_some_and(|n| n == "scripts.rpa")
                || path
                    .file_name()
                    .is_some_and(|n| n.to_string_lossy().contains("extracted_by_rpyedit"))
            {
                continue;
            }
            let rel = path.strip_prefix(&tmp).unwrap();
            let loose = game_dir().join(rel);
            if !loose.is_file() {
                continue;
            }
            checked += 1;
            let a = std::fs::read(&path).unwrap();
            let b = std::fs::read(&loose).unwrap();
            assert_eq!(a, b, "извлечённый {rel:?} отличается от свободного");
        }
    }
    assert!(checked >= 20, "слишком мало пересечений: {checked}");
    std::fs::remove_dir_all(&tmp).ok();
}

/// Большой архив ресурсов (RPA-3.0, ~260 МБ, 866 записей): индекс и полное
/// извлечение. Тяжёлый по I/O — только при наличии фикстуры.
#[test]
fn real_rpa3_large_assets_archive() {
    let Some(rpa) = fixture(&mod_assets_rpa()) else {
        return;
    };
    let mut file = std::fs::File::open(&rpa).unwrap();
    let header = open_archive(&mut file).expect("заголовок mod_assets.rpa");
    assert_eq!(header.version, RpaVersion::Rpa3);
    assert_ne!(header.key, 0);
    assert_eq!(header.index.len(), 866);
    // Внутри есть настоящие .rpy (исходники мода).
    assert!(header.index.keys().any(|n| n.ends_with(".rpy")));

    let tmp = temp_dir("assets");
    let archive = tmp.join("mod_assets.rpa");
    std::fs::copy(&rpa, &archive).unwrap();
    let report = extract_archive(&archive, false).expect("извлечение mod_assets.rpa");
    assert!(report.is_ok(), "ошибки: {:?}", report.errors);
    assert_eq!(report.extracted, 866);
    assert!(is_extracted(&archive));

    // Spot-check: маленький текстовый файл и извлечённый PNG с сигнатурой формата.
    let credits = tmp.join("mod_assets/MPT/dadsuki/credits.txt");
    let txt = std::fs::read_to_string(&credits).unwrap();
    assert!(!txt.is_empty());
    let any_png = header
        .index
        .keys()
        .find(|n| n.ends_with(".png"))
        .expect("в архиве есть png");
    let png_path = tmp.join(any_png.replace('\\', "/"));
    let png_bytes = std::fs::read(&png_path).unwrap();
    assert!(
        png_bytes.starts_with(b"\x89PNG"),
        "сигнатура PNG не найдена"
    );

    std::fs::remove_dir_all(&tmp).ok();
}
