//! Статическая таблица языков перевода (без сетевых запросов).

use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Language {
    pub code: String,
    pub name_en: String,
    pub name_ru: String,
}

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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn languages_table_contains_core_entries() {
        let langs = languages();
        assert!(langs.len() >= 100);
        assert!(langs
            .iter()
            .any(|l| l.code == "en" && l.name_en == "English"));
        assert!(langs
            .iter()
            .any(|l| l.code == "ru" && l.name_ru == "Русский"));
        assert!(langs.iter().any(|l| l.code == "ja"));
    }
}
