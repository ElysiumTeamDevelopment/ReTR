//! Google Translate: REST `translate_a/single` (client=gtx), ретраи;
//! список языков — статическая таблица (урок legacy №6: без сетевого вызова).

use std::future::Future;
use std::pin::Pin;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::http::shared_client;
use crate::provider::{
    classify_body_error, classify_response_error, classify_transport_error, looks_like_html,
    retry_after_headers, with_retries, AiError, TranslateProvider,
};

pub const DEFAULT_BASE_URL: &str = "https://translate.googleapis.com";
pub const AUTO_LANG: &str = "auto";

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Language {
    pub code: String,
    pub name_en: String,
    pub name_ru: String,
}

/// Статическая таблица языков Google Translate (коды gtx-эндпоинта).
pub const LANGUAGES: &[(&str, &str, &str)] = &[
    ("af", "Afrikaans", "Африкаанс"),
    ("sq", "Albanian", "Албанский"),
    ("am", "Amharic", "Амхарский"),
    ("ar", "Arabic", "Арабский"),
    ("hy", "Armenian", "Армянский"),
    ("az", "Azerbaijani", "Азербайджанский"),
    ("eu", "Basque", "Баскский"),
    ("be", "Belarusian", "Белорусский"),
    ("bn", "Bengali", "Бенгальский"),
    ("bs", "Bosnian", "Боснийский"),
    ("bg", "Bulgarian", "Болгарский"),
    ("ca", "Catalan", "Каталанский"),
    ("ceb", "Cebuano", "Себуанский"),
    ("zh-CN", "Chinese (Simplified)", "Китайский (упрощённый)"),
    ("zh-TW", "Chinese (Traditional)", "Китайский (традиционный)"),
    ("co", "Corsican", "Корсиканский"),
    ("hr", "Croatian", "Хорватский"),
    ("cs", "Czech", "Чешский"),
    ("da", "Danish", "Датский"),
    ("nl", "Dutch", "Нидерландский"),
    ("en", "English", "Английский"),
    ("eo", "Esperanto", "Эсперанто"),
    ("et", "Estonian", "Эстонский"),
    ("fi", "Finnish", "Финский"),
    ("fr", "French", "Французский"),
    ("fy", "Frisian", "Фризский"),
    ("gl", "Galician", "Галисийский"),
    ("ka", "Georgian", "Грузинский"),
    ("de", "German", "Немецкий"),
    ("el", "Greek", "Греческий"),
    ("gu", "Gujarati", "Гуджарати"),
    ("ht", "Haitian Creole", "Гаитянский креольский"),
    ("ha", "Hausa", "Хауса"),
    ("haw", "Hawaiian", "Гавайский"),
    ("iw", "Hebrew", "Иврит"),
    ("hi", "Hindi", "Хинди"),
    ("hmn", "Hmong", "Хмонг"),
    ("hu", "Hungarian", "Венгерский"),
    ("is", "Icelandic", "Исландский"),
    ("ig", "Igbo", "Игбо"),
    ("id", "Indonesian", "Индонезийский"),
    ("ga", "Irish", "Ирландский"),
    ("it", "Italian", "Итальянский"),
    ("ja", "Japanese", "Японский"),
    ("jw", "Javanese", "Яванский"),
    ("kn", "Kannada", "Каннада"),
    ("kk", "Kazakh", "Казахский"),
    ("km", "Khmer", "Кхмерский"),
    ("rw", "Kinyarwanda", "Киньяруанда"),
    ("ko", "Korean", "Корейский"),
    ("ku", "Kurdish", "Курдский"),
    ("ky", "Kyrgyz", "Киргизский"),
    ("lo", "Lao", "Лаосский"),
    ("la", "Latin", "Латинский"),
    ("lv", "Latvian", "Латышский"),
    ("lt", "Lithuanian", "Литовский"),
    ("lb", "Luxembourgish", "Люксембургский"),
    ("mk", "Macedonian", "Македонский"),
    ("mg", "Malagasy", "Малагасийский"),
    ("ms", "Malay", "Малайский"),
    ("ml", "Malayalam", "Малаялам"),
    ("mt", "Maltese", "Мальтийский"),
    ("mi", "Maori", "Маори"),
    ("mr", "Marathi", "Маратхи"),
    ("mn", "Mongolian", "Монгольский"),
    ("my", "Myanmar (Burmese)", "Бирманский"),
    ("ne", "Nepali", "Непальский"),
    ("no", "Norwegian", "Норвежский"),
    ("ny", "Nyanja (Chichewa)", "Ньянджа"),
    ("or", "Odia (Oriya)", "Ория"),
    ("ps", "Pashto", "Пушту"),
    ("fa", "Persian", "Персидский"),
    ("pl", "Polish", "Польский"),
    ("pt", "Portuguese", "Португальский"),
    ("pa", "Punjabi", "Панджаби"),
    ("ro", "Romanian", "Румынский"),
    ("ru", "Russian", "Русский"),
    ("sm", "Samoan", "Самоанский"),
    ("gd", "Scots Gaelic", "Шотландский (гэльский)"),
    ("sr", "Serbian", "Сербский"),
    ("st", "Sesotho", "Сесото"),
    ("sn", "Shona", "Шона"),
    ("sd", "Sindhi", "Синдхи"),
    ("si", "Sinhala (Sinhalese)", "Сингальский"),
    ("sk", "Slovak", "Словацкий"),
    ("sl", "Slovenian", "Словенский"),
    ("so", "Somali", "Сомалийский"),
    ("es", "Spanish", "Испанский"),
    ("su", "Sundanese", "Сунданский"),
    ("sw", "Swahili", "Суахили"),
    ("sv", "Swedish", "Шведский"),
    ("tl", "Tagalog (Filipino)", "Тагальский (филиппинский)"),
    ("tg", "Tajik", "Таджикский"),
    ("ta", "Tamil", "Тамильский"),
    ("tt", "Tatar", "Татарский"),
    ("te", "Telugu", "Телугу"),
    ("th", "Thai", "Тайский"),
    ("tr", "Turkish", "Турецкий"),
    ("tk", "Turkmen", "Туркменский"),
    ("uk", "Ukrainian", "Украинский"),
    ("ur", "Urdu", "Урду"),
    ("ug", "Uyghur", "Уйгурский"),
    ("uz", "Uzbek", "Узбекский"),
    ("vi", "Vietnamese", "Вьетнамский"),
    ("cy", "Welsh", "Валлийский"),
    ("xh", "Xhosa", "Коса"),
    ("yi", "Yiddish", "Идиш"),
    ("yo", "Yoruba", "Йоруба"),
    ("zu", "Zulu", "Зулу"),
];

pub fn languages() -> Vec<Language> {
    LANGUAGES
        .iter()
        .map(|(code, name_en, name_ru)| Language {
            code: (*code).to_string(),
            name_en: (*name_en).to_string(),
            name_ru: (*name_ru).to_string(),
        })
        .collect()
}

#[derive(Clone)]
pub struct GoogleTranslate {
    client: reqwest::Client,
    base_url: String,
    request_delay: Duration,
}

impl Default for GoogleTranslate {
    fn default() -> Self {
        Self::new()
    }
}

impl GoogleTranslate {
    pub fn new() -> Self {
        Self {
            client: shared_client().clone(),
            base_url: DEFAULT_BASE_URL.to_string(),
            request_delay: Duration::from_millis(100),
        }
    }

    pub fn with_request_delay(mut self, delay: Duration) -> Self {
        self.request_delay = delay;
        self
    }

    /// Переопределение base_url (тесты/прокси).
    pub fn with_base_url(mut self, base_url: impl Into<String>) -> Self {
        self.base_url = base_url.into();
        self
    }

    async fn translate_once(
        &self,
        text: &str,
        source: &str,
        target: &str,
    ) -> Result<String, AiError> {
        let sl = if source.trim().is_empty() {
            AUTO_LANG
        } else {
            source
        };
        let url = reqwest::Url::parse_with_params(
            &format!("{}/translate_a/single", self.base_url),
            [
                ("client", "gtx"),
                ("sl", sl),
                ("tl", target),
                ("dt", "t"),
                ("q", text),
            ],
        )
        .map_err(|e| AiError::Other(format!("invalid translate request: {e}")))?;
        let resp = self
            .client
            .get(url)
            .send()
            .await
            .map_err(classify_transport_error)?;
        let status = resp.status();
        let headers = resp.headers().clone();
        let body = resp.text().await.map_err(classify_body_error)?;
        if !status.is_success() {
            return Err(classify_response_error(
                Some(status.as_u16()),
                &headers,
                &body,
            ));
        }
        if looks_like_html(&body) {
            return Err(AiError::RateLimit(
                "Google Translate returned an HTML block page instead of JSON \
                 (rate limit or bot protection) — try again later"
                    .to_string(),
                retry_after_headers(&headers),
            ));
        }
        parse_gtx_response(&body)
    }
}

/// Ответ gtx: `[[["перевод","оригинал",...],["продолжение",...],...], ...]`.
/// Склеиваем все сегменты `[0][i][0]`.
fn parse_gtx_response(body: &str) -> Result<String, AiError> {
    let value: serde_json::Value = serde_json::from_str(body)
        .map_err(|e| AiError::Other(format!("invalid translate response: {e}")))?;
    let segments = value
        .get(0)
        .and_then(|v| v.as_array())
        .ok_or_else(|| AiError::Other("unexpected translate response shape".to_string()))?;
    let mut out = String::new();
    for seg in segments {
        if let Some(s) = seg.get(0).and_then(|v| v.as_str()) {
            out.push_str(s);
        }
    }
    if out.trim().is_empty() {
        return Err(AiError::Blocked("empty translation".to_string()));
    }
    Ok(out)
}

impl TranslateProvider for GoogleTranslate {
    fn translate<'a>(
        &'a self,
        text: &'a str,
        source: &'a str,
        target: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, AiError>> + Send + 'a>> {
        Box::pin(with_retries(self.request_delay, || {
            self.translate_once(text, source, target)
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_segmented_gtx_response() {
        let body =
            r#"[[["Привет, ","Hello, ",null,null,10],["мир!","world!",null,null,10]],null,"en"]"#;
        assert_eq!(parse_gtx_response(body).unwrap(), "Привет, мир!");
    }

    #[test]
    fn empty_translation_is_blocked() {
        let body = "[[[]],null,\"en\"]";
        assert!(matches!(parse_gtx_response(body), Err(AiError::Blocked(_))));
    }

    #[test]
    fn malformed_response_is_other() {
        assert!(matches!(
            parse_gtx_response("not json"),
            Err(AiError::Other(_))
        ));
        assert!(matches!(parse_gtx_response("{}"), Err(AiError::Other(_))));
    }

    #[test]
    fn language_table_basics() {
        let langs = languages();
        assert!(langs.len() > 90);
        let codes: Vec<&str> = langs.iter().map(|l| l.code.as_str()).collect();
        assert!(codes.contains(&"en"));
        assert!(codes.contains(&"ru"));
        assert!(codes.contains(&"zh-CN"));
        // коды уникальны
        let mut unique = codes.clone();
        unique.sort();
        unique.dedup();
        assert_eq!(unique.len(), codes.len());
        let ru = langs.iter().find(|l| l.code == "ru").unwrap();
        assert_eq!(ru.name_en, "Russian");
        assert_eq!(ru.name_ru, "Русский");
    }
}
