//! Batch-движок перевода (scope 0.99 — только Google Translate; batch AI через
//! LLM — Фаза 6). Ядро без Tauri-рантайма (тестируемо, как `prepare.rs`):
//! sequential-запросы с задержкой, cancel-токен, отчёт. Порт семантики legacy
//! `BatchTranslateWorker` (один worker — урок legacy №2, одна проверка
//! переменных — урок №3).

use std::future::Future;
use std::time::Duration;

use serde::Serialize;
use tokio_util::sync::CancellationToken;

use crate::provider::AiError;
use crate::sanitize;

const MAX_DETAILS: usize = 100;

#[derive(Clone, Debug)]
pub struct BatchItem {
    pub id: u64,
    pub text: String,
    /// Текст для сравнения `[переменных]` (в translate-режиме — оригинал,
    /// иначе текущий текст).
    pub vars_source: Option<String>,
}

#[derive(Clone, Debug)]
pub struct BatchOptions {
    pub delay_ms: u64,
}

#[derive(Clone, Debug, Serialize)]
pub struct BatchDetail {
    pub item_id: u64,
    pub error: Option<String>,
    pub warning: Option<String>,
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct BatchReport {
    pub total: usize,
    pub processed: usize,
    pub success: usize,
    pub errors: usize,
    pub warnings: usize,
    pub made_changes: bool,
    pub cancelled: bool,
    /// Ошибки/предупреждения по строкам (≤ 100 записей).
    pub details: Vec<BatchDetail>,
}

impl BatchReport {
    fn push_detail(&mut self, detail: BatchDetail) {
        if self.details.len() < MAX_DETAILS {
            self.details.push(detail);
        }
    }
}

/// Последовательный перевод пачки строк.
///
/// - `translate` — запрос перевода одного текста;
/// - `on_progress(done, total)` — после каждой строки;
/// - `on_item(id, new_text)` — успешный перевод, отличающийся от исходного.
pub async fn run_batch<F, Fut, P, I>(
    items: Vec<BatchItem>,
    options: &BatchOptions,
    cancel: CancellationToken,
    mut translate: F,
    mut on_progress: P,
    mut on_item: I,
) -> BatchReport
where
    F: FnMut(String) -> Fut,
    Fut: Future<Output = Result<String, AiError>>,
    P: FnMut(usize, usize),
    I: FnMut(u64, String),
{
    let total = items.len();
    let delay = Duration::from_millis(options.delay_ms);
    let mut report = BatchReport {
        total,
        ..Default::default()
    };
    let mut done = 0usize;
    on_progress(0, total);
    for item in items {
        if cancel.is_cancelled() {
            report.cancelled = true;
            break;
        }
        let outcome = translate(item.text.clone()).await;
        if cancel.is_cancelled() {
            report.cancelled = true;
            break;
        }
        done += 1;
        let mut errored = false;
        match outcome {
            Ok(translated) => {
                report.processed += 1;
                if !translated.trim().is_empty() && translated != item.text {
                    let vars_source = item.vars_source.as_deref().unwrap_or(&item.text);
                    let warning = sanitize::validate_vars(vars_source, &translated);
                    if warning.is_some() {
                        report.warnings += 1;
                        report.push_detail(BatchDetail {
                            item_id: item.id,
                            error: None,
                            warning,
                        });
                    }
                    on_item(item.id, translated);
                    report.success += 1;
                    report.made_changes = true;
                } else if translated.trim().is_empty() {
                    report.errors += 1;
                    report.push_detail(BatchDetail {
                        item_id: item.id,
                        error: Some("empty translation".to_string()),
                        warning: None,
                    });
                }
            }
            Err(e) => {
                errored = true;
                report.errors += 1;
                report.push_detail(BatchDetail {
                    item_id: item.id,
                    error: Some(format!("translation error: {e}")),
                    warning: None,
                });
            }
        }
        on_progress(done, total);
        // legacy: после ошибки-исключения — удвоенная задержка.
        let pause = if errored { delay * 2 } else { delay };
        tokio::time::sleep(pause).await;
    }
    report
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    fn item(id: u64, text: &str) -> BatchItem {
        BatchItem {
            id,
            text: text.to_string(),
            vars_source: None,
        }
    }

    #[tokio::test]
    async fn translates_all_items_and_reports() {
        let updated: Arc<Mutex<Vec<(u64, String)>>> = Arc::default();
        let updated_cb = updated.clone();
        let report = run_batch(
            vec![item(1, "Hello"), item(2, "World")],
            &BatchOptions { delay_ms: 0 },
            CancellationToken::new(),
            |text| async move { Ok(format!("{text}!")) },
            |_, _| {},
            move |id, t| updated_cb.lock().unwrap().push((id, t)),
        )
        .await;
        assert_eq!(report.total, 2);
        assert_eq!(report.processed, 2);
        assert_eq!(report.success, 2);
        assert_eq!(report.errors, 0);
        assert!(report.made_changes);
        assert!(!report.cancelled);
        assert_eq!(
            *updated.lock().unwrap(),
            vec![(1, "Hello!".to_string()), (2, "World!".to_string())]
        );
    }

    #[tokio::test]
    async fn identical_translation_is_not_applied() {
        let updated: Arc<Mutex<Vec<u64>>> = Arc::default();
        let updated_cb = updated.clone();
        let report = run_batch(
            vec![item(1, "Same")],
            &BatchOptions { delay_ms: 0 },
            CancellationToken::new(),
            |text| async move { Ok(text) },
            |_, _| {},
            move |id, _| updated_cb.lock().unwrap().push(id),
        )
        .await;
        assert_eq!(report.success, 0);
        assert_eq!(report.errors, 0);
        assert!(!report.made_changes);
        assert!(updated.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn empty_translation_is_error() {
        let report = run_batch(
            vec![item(1, "Hello")],
            &BatchOptions { delay_ms: 0 },
            CancellationToken::new(),
            |_| async { Ok("   ".to_string()) },
            |_, _| {},
            |_, _| {},
        )
        .await;
        assert_eq!(report.errors, 1);
        assert_eq!(report.success, 0);
        assert!(report.details[0].error.as_deref() == Some("empty translation"));
    }

    #[tokio::test]
    async fn translate_error_continues_with_next_item() {
        let report = run_batch(
            vec![item(1, "a"), item(2, "b")],
            &BatchOptions { delay_ms: 0 },
            CancellationToken::new(),
            |text| async move {
                if text == "a" {
                    Err(AiError::Network("boom".into()))
                } else {
                    Ok("b-translated".into())
                }
            },
            |_, _| {},
            |_, _| {},
        )
        .await;
        assert_eq!(report.errors, 1);
        assert_eq!(report.success, 1);
        assert_eq!(report.processed, 1);
        assert!(report.details[0].error.as_deref().unwrap().contains("boom"));
    }

    #[tokio::test]
    async fn cancel_stops_before_next_item() {
        let token = CancellationToken::new();
        let token_for_cb = token.clone();
        let report = run_batch(
            vec![item(1, "a"), item(2, "b"), item(3, "c")],
            &BatchOptions { delay_ms: 0 },
            token,
            |text| async move { Ok(format!("{text}+")) },
            |_, _| {},
            move |id, _| {
                if id == 1 {
                    token_for_cb.cancel();
                }
            },
        )
        .await;
        assert!(report.cancelled);
        assert_eq!(report.processed, 1);
        assert_eq!(report.success, 1);
    }

    #[tokio::test]
    async fn cancel_during_translate_discards_result() {
        let token = CancellationToken::new();
        let token_for_cb = token.clone();
        let report = run_batch(
            vec![item(1, "a"), item(2, "b")],
            &BatchOptions { delay_ms: 0 },
            token,
            move |text| {
                let t = token_for_cb.clone();
                async move {
                    t.cancel();
                    Ok(format!("{text}+"))
                }
            },
            |_, _| {},
            |_, _| {},
        )
        .await;
        // результат перевода, завершившегося вместе с отменой, не применяется.
        assert!(report.cancelled);
        assert_eq!(report.processed, 0);
        assert_eq!(report.success, 0);
    }

    #[tokio::test]
    async fn variable_mismatch_is_warning_not_error() {
        let items = vec![BatchItem {
            id: 1,
            text: "Hello [name]".into(),
            vars_source: None,
        }];
        let report = run_batch(
            items,
            &BatchOptions { delay_ms: 0 },
            CancellationToken::new(),
            |_| async { Ok("Привет".to_string()) },
            |_, _| {},
            |_, _| {},
        )
        .await;
        assert_eq!(report.success, 1);
        assert_eq!(report.warnings, 1);
        assert!(report.details[0]
            .warning
            .as_deref()
            .unwrap()
            .contains("[name]"));
    }

    #[tokio::test]
    async fn vars_compared_against_vars_source_in_translate_mode() {
        let items = vec![BatchItem {
            id: 1,
            text: "Старый перевод без переменной".into(),
            vars_source: Some("Hello [name]".into()),
        }];
        let report = run_batch(
            items,
            &BatchOptions { delay_ms: 0 },
            CancellationToken::new(),
            |_| async { Ok("Привет [name]".to_string()) },
            |_, _| {},
            |_, _| {},
        )
        .await;
        // переменная сохранена относительно оригинала — без предупреждения.
        assert_eq!(report.warnings, 0);
        assert_eq!(report.success, 1);
    }

    #[tokio::test]
    async fn progress_called_with_running_counts() {
        let calls: Arc<Mutex<Vec<(usize, usize)>>> = Arc::default();
        let calls_cb = calls.clone();
        run_batch(
            vec![item(1, "a"), item(2, "b")],
            &BatchOptions { delay_ms: 0 },
            CancellationToken::new(),
            |t| async move { Ok(t + "!") },
            move |done, total| calls_cb.lock().unwrap().push((done, total)),
            |_, _| {},
        )
        .await;
        let c = calls.lock().unwrap();
        assert_eq!(c.first().copied(), Some((0, 2)));
        assert_eq!(c.last().copied(), Some((2, 2)));
    }

    #[tokio::test]
    async fn details_capped_at_100() {
        let items: Vec<BatchItem> = (0..150).map(|i| item(i, "x")).collect();
        let report = run_batch(
            items,
            &BatchOptions { delay_ms: 0 },
            CancellationToken::new(),
            |_| async { Ok(String::new()) },
            |_, _| {},
            |_, _| {},
        )
        .await;
        assert_eq!(report.errors, 150);
        assert_eq!(report.details.len(), 100);
    }
}
