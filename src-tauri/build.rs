fn main() {
    stub_sidecar();
    watch_icon_resources();
    tauri_build::build();
    embed_test_manifest();
}

/// Cargo не отслеживает входные файлы, на которые ссылается сгенерированный
/// `resource.rc` (в частности `icons/icon.ico`), из-за чего `resource.lib` может
/// остаться со старым значком EXE. Явно подписываемся на ресурсы из `tauri.conf.json`.
fn watch_icon_resources() {
    for path in [
        "icons/icon.ico",
        "icons/icon.png",
        "icons/32x32.png",
        "icons/128x128.png",
        "icons/128x128@2x.png",
        "icons/icon.icns",
    ] {
        println!("cargo:rerun-if-changed={path}");
    }
}

/// `tauri-build` требует наличия externalBin-файлов уже на этапе сборки. Реальный
/// sidecar (PyInstaller) собирается отдельно скриптами `sidecar/build/`; пока его
/// нет (dev/CI без Python-сборки), создаём текстовую заглушку. `sidecar.rs`
/// распознаёт её по маркеру и считает декомпилятор недоступным. Перед `tauri build`
/// реальный бинарник заменяет заглушку (см. sidecar/build/build.ps1|build.sh).
fn stub_sidecar() {
    let Some(triple) = std::env::var("TARGET").ok().filter(|t| !t.is_empty()) else {
        return;
    };
    let ext = if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        ".exe"
    } else {
        ""
    };
    let path = std::path::Path::new("sidecar").join(format!("retr-unrpyc-{triple}{ext}"));
    if !path.exists() {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let _ = std::fs::write(
            &path,
            "retr sidecar stub — build the real binary via sidecar/build scripts\n",
        );
        println!("cargo:warning=sidecar stub created at {}", path.display());
    }
    println!("cargo:rerun-if-changed=sidecar");
}

/// Интеграционные тесты линкуют оконный код tauri (`tauri::test`), который
/// импортирует `TaskDialogIndirect` из comctl32 v6. Без application manifest
/// (common-controls) процесс падает на старте с STATUS_ENTRYPOINT_NOT_FOUND,
/// поэтому манифест встраивается и в тестовые бинарники.
#[cfg(windows)]
fn embed_test_manifest() {
    const MANIFEST: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <dependency>
    <dependentAssembly>
      <assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="*" publicKeyToken="6595b64144ccf1df" language="*"/>
    </dependentAssembly>
  </dependency>
</assembly>
"#;
    let out_dir = std::env::var("OUT_DIR").expect("OUT_DIR set by cargo");
    let manifest = std::path::Path::new(&out_dir).join("test-app-manifest.xml");
    std::fs::write(&manifest, MANIFEST).expect("write test manifest");
    println!("cargo:rustc-link-arg-tests=/MANIFEST:EMBED");
    println!(
        "cargo:rustc-link-arg-tests=/MANIFESTINPUT:{}",
        manifest.display()
    );
}

#[cfg(not(windows))]
fn embed_test_manifest() {}
