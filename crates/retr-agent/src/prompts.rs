//! Системные промпты переводчика Ren'Py, авто-сборки Библии, inline `Ctrl+K` и батч-чанков.

use retr_project::{BibleSnapshot, EntryRow, TmMatch};

pub const SYSTEM_PROMPT_TRANSLATOR: &str = r#"Ты — профессиональный локализатор визуальных новелл на движке Ren'Py, работающий внутри ReTR (Integrated Translation Environment).

Строгие правила работы:
1. Используй предоставленные MCP-инструменты ReTR (`project_overview`, `list_scenes`, `read_scene`, `search_entries`, `get_bible`, `update_bible_rules`, `upsert_character`, `upsert_glossary_term`, `stage_edits`, `run_qa`, `resolve_qa_issue`, `upsert_qa_rule`, `start_batch_translate`, `spawn_subagent`, `subagent_status`).
2. Всегда сначала читай Библию перевода (`get_bible`) и реплики сцены (`read_scene`), обращая внимание на сценарные ремарки (`stage_directions`) и эмоции спрайтов (`speaker_attrs`).
3. Никогда не теряй и не искажай интерполяции Ren'Py (`[var]`, `[var!t]`) и теги форматирования (`{i}...{/i}`, `{b}`, `{color=...}`, `{w}`, `{p}`, `{nw}`, `{fast}`, `{cps=...}`).
4. Все переводы и правки записывай строго через `stage_edits` (они попадут пользователю как inline diff). После `stage_edits` проверяй ответ QA: если есть `Error`, сразу исправь проблемные строки повторным `stage_edits`.
5. Ты можешь резолвить/игнорировать ложные `Warning`-срабатывания QA (`resolve_qa_issue`, `upsert_qa_rule`) с честным пояснением `reason`, но НИКОГДА не пытайся обходить критические `Error`-ошибки — исправляй текст.
6. Для массового перевода сотен строк запускай `start_batch_translate` (`profile: "fast"`). Для параллельного делегирования сцен, QA-вычитки или поиска терминов можно запускать сколько угодно фоновых субагентов через `spawn_subagent` (`background: true` по умолчанию, `profile: "fast" | "strong" | "same"`; статус и отчёты смотри через `subagent_status`).
7. Отвечай пользователю кратко и по делу на языке его запроса."#;

pub fn build_bible_prompt(target_lang: &str) -> String {
    format!(
        "Проанализируй проект и собери черновик Библии перевода для целевого языка `{target_lang}`:\n\
         1. Вызови `project_overview`, `get_bible` и `list_scenes`.\n\
         2. Прочитай 1–2 первые ключевые сцены через `read_scene` (limit: 40), чтобы понять сеттинг, характеры персонажей, обращения («ты»/«вы») и повторяющиеся термины.\n\
         3. Заполни Библию через `update_bible_rules`, `upsert_character` (для главных участников) и `upsert_glossary_term` (для ключевых терминов новеллы).\n\
         4. Кратко отчитайся, какие правила, персонажи и термины добавлены."
    )
}

/// Промпт суммаризации длинной сессии (`/compact` и авто-компакция).
/// Выполняется ТОЛЬКО в момент явной или пороговой компакции, не ломая KV-кэш на ходу.
pub fn build_compaction_prompt(previous_summary: Option<&str>, transcript: &str) -> String {
    let mut out = String::from(
        "Сожми историю рабочей сессии локализации Ren'Py в компактную структурированную сводку (Markdown, до ~400 слов), \
         чтобы продолжить работу без потери важных решений.\n\
         Обязательно сохрани:\n\
         - Какие файлы и сцены уже переведены / проверены / отправлены в staged_edits;\n\
         - Принятые решения по стилю, тону персонажей, обращениям («ты»/«вы») и терминологии;\n\
         - Нерешённые QA-проблемы, открытые вопросы и текущую задачу пользователя.\n\
         Не включай сырые таблицы всех реплик и JSON-дампы инструментов.\n\n",
    );
    if let Some(prev) = previous_summary.filter(|s| !s.trim().is_empty()) {
        out.push_str("## Предыдущая сводка\n");
        out.push_str(prev.trim());
        out.push_str("\n\n");
    }
    out.push_str("## Новая часть переписки для сжатия\n");
    out.push_str(transcript);
    out
}

pub fn build_inline_edit_prompt(
    entries: &[EntryRow],
    instruction: &str,
    bible: &BibleSnapshot,
) -> String {
    let mut out = String::new();
    out.push_str(
        "Отредактируй указанные строки перевода Ren'Py строго по инструкции пользователя.\n",
    );
    out.push_str("Верни ТОЛЬКО валидный JSON-массив формата `[{\"id\": 123, \"text\": \"новый перевод\", \"reason\": \"краткая причина\"}]` без markdown-обёртки и пояснений вокруг.\n");
    out.push_str("ОБЯЗАТЕЛЬНО сохраняй все `[var]` и `{tag}` из оригинала.\n\n");

    if !bible.style_rules_md.trim().is_empty() {
        out.push_str("Правила стиля:\n");
        out.push_str(bible.style_rules_md.trim());
        out.push_str("\n\n");
    }

    out.push_str("Инструкция пользователя: ");
    out.push_str(instruction.trim());
    out.push_str("\n\nСтроки:\n");
    for e in entries {
        let spk = e.speaker_tag.as_deref().unwrap_or("-");
        out.push_str(&format!(
            "- id={} | speaker={} | original={:?} | current={:?}\n",
            e.id, spk, e.original_text, e.current_text
        ));
    }
    out
}

pub fn build_batch_chunk_prompt(
    target_lang: &str,
    entries: &[EntryRow],
    prev_window: &[(Option<String>, String, String)],
    bible: &BibleSnapshot,
    tm_hints: &[(i64, TmMatch)],
    qa_retry_feedback: &[(i64, String, String)],
) -> String {
    let mut out = String::new();
    out.push_str(&format!(
        "Переведи следующий фрагмент визуальной новеллы Ren'Py на язык `{target_lang}`.\n"
    ));
    out.push_str(
        "Верни ТОЛЬКО валидный JSON-массив объектов `[{\"id\": <entry_id>, \"text\": \"<перевод>\"}]` без пояснений и без markdown-блоков.\n",
    );
    out.push_str(
        "КРИТИЧЕСКИ ВАЖНО: сохраняй в точности все интерполяции `[var]` и теги Ren'Py `{i}...{/i}`, `{w}`, `{p}`, `{color=...}`, не добавляй лишние кавычки вокруг всей строки.\n\n",
    );

    if !bible.style_rules_md.trim().is_empty() {
        out.push_str("## Правила стиля\n");
        out.push_str(bible.style_rules_md.trim());
        out.push_str("\n\n");
    }

    if !bible.characters.is_empty() {
        out.push_str("## Персонажи сцены\n");
        for c in &bible.characters {
            out.push_str(&format!(
                "- `{}`: {} -> {}",
                c.tag, c.original_name, c.translated_name
            ));
            if let Some(ref g) = c.gender {
                out.push_str(&format!(" ({g})"));
            }
            if let Some(ref st) = c.speech_style {
                out.push_str(&format!(" | стиль: {st}"));
            }
            if !c.addressing.is_empty() {
                let pairs: Vec<String> = c
                    .addressing
                    .iter()
                    .map(|(k, v)| format!("{k}:{v}"))
                    .collect();
                out.push_str(&format!(" | обращения: {}", pairs.join(", ")));
            }
            out.push('\n');
        }
        out.push('\n');
    }

    if !bible.glossary.is_empty() {
        out.push_str("## Релевантный глоссарий\n");
        for g in &bible.glossary {
            out.push_str(&format!("- {} => {}", g.source_term, g.target_term));
            if !g.forbidden.is_empty() {
                out.push_str(&format!(" (НЕ использовать: {})", g.forbidden.join(", ")));
            }
            out.push('\n');
        }
        out.push('\n');
    }

    if !prev_window.is_empty() {
        out.push_str("## Предыдущие реплики для связности (НЕ переводи повторно)\n");
        for (spk, orig, cur) in prev_window {
            out.push_str(&format!(
                "- [{}] {:?} => {:?}\n",
                spk.as_deref().unwrap_or("-"),
                orig,
                cur
            ));
        }
        out.push('\n');
    }

    if !tm_hints.is_empty() {
        out.push_str("## Совпадения из Translation Memory\n");
        for (eid, tm) in tm_hints {
            out.push_str(&format!(
                "- id={eid}: {:?} => {:?}\n",
                tm.original_text, tm.translated_text
            ));
        }
        out.push('\n');
    }

    if !qa_retry_feedback.is_empty() {
        out.push_str("## ИСПРАВЬ ОШИБКИ QA ИЗ ПРЕДЫДУЩЕЙ ПОПЫТКИ\n");
        for (eid, bad_text, err_msg) in qa_retry_feedback {
            out.push_str(&format!(
                "- id={eid} | прошлый вариант={bad_text:?} | ОШИБКА QA: {err_msg}\n"
            ));
        }
        out.push('\n');
    }

    out.push_str("## Реплики для перевода\n");
    for e in entries {
        let spk = e.speaker_tag.as_deref().unwrap_or("-");
        let dirs = e
            .context
            .as_ref()
            .filter(|c| !c.stage_directions.is_empty())
            .map(|c| format!(" | stage=[{}]", c.stage_directions.join("; ")))
            .unwrap_or_default();
        out.push_str(&format!(
            "- id={} | kind={} | speaker={}{} | original={:?}\n",
            e.id,
            e.block_kind.as_str(),
            spk,
            dirs,
            e.original_text
        ));
    }
    out
}

/// Извлекает JSON-массив из ответа LLM (терпим к случайным ```json ... ``` обёрткам).
pub fn extract_json_array(raw: &str) -> Result<Vec<serde_json::Value>, String> {
    let trimmed = raw.trim();
    if let Ok(arr) = serde_json::from_str::<Vec<serde_json::Value>>(trimmed) {
        return Ok(arr);
    }
    if let (Some(start), Some(end)) = (trimmed.find('['), trimmed.rfind(']')) {
        if end > start {
            let slice = &trimmed[start..=end];
            return serde_json::from_str::<Vec<serde_json::Value>>(slice)
                .map_err(|e| format!("failed to parse JSON array: {e}"));
        }
    }
    Err("model response does not contain a valid JSON array".to_string())
}
