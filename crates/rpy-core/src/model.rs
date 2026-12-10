use std::collections::BTreeSet;
use std::path::PathBuf;

use serde::Serialize;

pub type DocId = u64;
pub type ItemId = u64;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    Direct,
    Translate,
}

/// Единый источник истины для типов строк (урок legacy №7).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ItemKind {
    Dialogue,
    Narration,
    Choice,
    ScreenButton,
    ScreenLabel,
    ScreenTextStatement,
    ScreenTextProperty,
    Variable,
    TranslateNew,
}

impl ItemKind {
    pub fn editable_in_direct(self) -> bool {
        !matches!(self, ItemKind::TranslateNew)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum VarKeyword {
    Dollar,
    Define,
    Default,
}

/// Позиция редактируемого текста в строке.
///
/// Инвариант: `line[start..end] == <текст-как-в-файле> + "\""`,
/// т.е. `end` — байтовый offset после закрывающей кавычки.
/// Реконструкция: `line[..start] + escaped + line[end - 1..]`
/// (работает и для `_("...")`: за кавычкой остаётся `)`).
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Span {
    pub line: usize,
    pub start: usize,
    pub end: usize,
    /// true: `"..."`, false: `_("...")`.
    pub quoted: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum OriginalVia {
    Comment,
    OldString,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct OriginalRef {
    pub line_idx: usize,
    pub text: String,
    pub via: OriginalVia,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct ContextInfo {
    pub label: Option<String>,
    pub screen: Option<String>,
    pub translate_lang: Option<String>,
    pub translate_id: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Item {
    pub id: ItemId,
    pub kind: ItemKind,
    pub line_idx: usize,
    pub text: String,
    pub initial_text: String,
    pub span: Span,
    pub char_tag: Option<String>,
    pub variable_name: Option<String>,
    pub var_keyword: Option<VarKeyword>,
    pub context: ContextInfo,
    pub original: Option<OriginalRef>,
    pub has_marker: bool,
    pub modified: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Eol {
    Lf,
    Crlf,
}

impl Eol {
    pub fn as_str(self) -> &'static str {
        match self {
            Eol::Lf => "\n",
            Eol::Crlf => "\r\n",
        }
    }
}

#[derive(Clone, Debug)]
pub struct Document {
    pub id: DocId,
    pub path: PathBuf,
    pub output_path: PathBuf,
    pub mode: Mode,
    /// Строки файла без маркеров и без EOL.
    pub lines: Vec<String>,
    /// Построчный EOL для точного lossless roundtrip смешанных LF/CRLF файлов.
    pub line_eols: Vec<Eol>,
    pub eol: Eol,
    pub has_bom: bool,
    pub trailing_newline: bool,
    pub items: Vec<Item>,
    /// Индексы строк с маркером `# rpyedit-breakpoint`.
    pub markers: BTreeSet<usize>,
    pub detected_lang: Option<String>,
    pub target_lang: Option<String>,
    pub source_lang: Option<String>,
    pub modified: bool,
    pub allow_empty_strings: bool,
    next_item_id: ItemId,
}

impl Document {
    pub fn new(mode: Mode) -> Self {
        Self {
            id: 0,
            path: PathBuf::new(),
            output_path: PathBuf::new(),
            mode,
            lines: Vec::new(),
            line_eols: Vec::new(),
            eol: Eol::Lf,
            has_bom: false,
            trailing_newline: true,
            items: Vec::new(),
            markers: BTreeSet::new(),
            detected_lang: None,
            target_lang: None,
            source_lang: None,
            modified: false,
            allow_empty_strings: true,
            next_item_id: 0,
        }
    }

    pub fn item(&self, id: ItemId) -> Option<&Item> {
        self.items.iter().find(|i| i.id == id)
    }

    pub fn item_mut(&mut self, id: ItemId) -> Option<&mut Item> {
        self.items.iter_mut().find(|i| i.id == id)
    }

    pub fn item_index(&self, id: ItemId) -> Option<usize> {
        self.items.iter().position(|i| i.id == id)
    }

    pub fn alloc_item_id(&mut self) -> ItemId {
        let id = self.next_item_id;
        self.next_item_id += 1;
        id
    }

    pub(crate) fn set_next_item_id(&mut self, id: ItemId) {
        self.next_item_id = id;
    }

    pub fn refresh_modified(&mut self) {
        self.modified = self.items.iter().any(|i| i.modified);
    }
}
