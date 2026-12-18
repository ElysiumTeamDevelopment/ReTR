//! Программный рендер значка окна ReTR на основе геометрии последней R из Wordmark.
//! Единая геометрия с `RetrLogo.tsx`, `favicon.svg` и `scripts/gen-icon.mjs`.

use tauri::Manager;

use crate::settings::Settings;

/// Три официальных варианта значка ReTR плюс авто-вариант темы Elysium.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum IconVariant {
    Carbon,
    Index,
    Obsidian,
    Elysium,
}

#[derive(Clone, Copy, Debug)]
struct IconPalette {
    bg: [u8; 4],
    border: [u8; 4],
    letter: [u8; 4],
    leg: [u8; 4],
}

impl IconVariant {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Carbon => "carbon",
            Self::Index => "index",
            Self::Obsidian => "obsidian",
            Self::Elysium => "elysium",
        }
    }

    fn palette(self) -> IconPalette {
        match self {
            // Carbon: #151618 / #f5f5f3 / #ff6026
            Self::Carbon => IconPalette {
                bg: [0x15, 0x16, 0x18, 0xff],
                border: [0x43, 0x46, 0x4f, 0xff],
                letter: [0xf5, 0xf5, 0xf3, 0xff],
                leg: [0xff, 0x60, 0x26, 0xff],
            },
            // Index: #f5f5f1 / #12131c / #233ef1
            Self::Index => IconPalette {
                bg: [0xf5, 0xf5, 0xf1, 0xff],
                border: [0xa6, 0xaa, 0xb5, 0xff],
                letter: [0x12, 0x13, 0x1c, 0xff],
                leg: [0x23, 0x3e, 0xf1, 0xff],
            },
            // Obsidian: #12151a / #c8cdd6 / #7f9cc0
            Self::Obsidian => IconPalette {
                bg: [0x12, 0x15, 0x1a, 0xff],
                border: [0x3c, 0x48, 0x5c, 0xff],
                letter: [0xc8, 0xcd, 0xd6, 0xff],
                leg: [0x7f, 0x9c, 0xc0, 0xff],
            },
            // Elysium: #0e0e17 / #ffffff / #f75049
            Self::Elysium => IconPalette {
                bg: [0x0e, 0x0e, 0x17, 0xff],
                border: [0x3e, 0x3e, 0x45, 0xff],
                letter: [0xff, 0xff, 0xff, 0xff],
                leg: [0xf7, 0x50, 0x49, 0xff],
            },
        }
    }
}

/// Явно заданный пользователем вариант значка (`carbon`, `index`, `obsidian`, `elysium`).
/// Старые значения `d1`..`d6`, `auto` и пустые строки считаются автоматическим подбором.
pub fn parse_explicit_variant(raw: &str) -> Option<IconVariant> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "carbon" => Some(IconVariant::Carbon),
        "index" => Some(IconVariant::Index),
        "obsidian" => Some(IconVariant::Obsidian),
        "elysium" => Some(IconVariant::Elysium),
        _ => None,
    }
}

/// Разрешает итоговый вариант значка из `logo_variant`, `theme` и системной темы ОС.
pub fn resolve_icon_variant(logo_variant: &str, theme: &str, system_is_light: bool) -> IconVariant {
    if let Some(explicit) = parse_explicit_variant(logo_variant) {
        return explicit;
    }
    match theme.trim().to_ascii_lowercase().as_str() {
        "index" | "light" => IconVariant::Index,
        "obsidian" | "dark" => IconVariant::Obsidian,
        "elysium" => IconVariant::Elysium,
        "system" => {
            if system_is_light {
                IconVariant::Index
            } else {
                IconVariant::Carbon
            }
        }
        _ => IconVariant::Carbon,
    }
}

/// Исходные вершины основного штриха последней R из `Wordmark.tsx`:
/// `M316 2H394L415 23V60L394 81H359V58H386V26H345V114H316Z`
const WORDMARK_R_MAIN: [(f64, f64); 12] = [
    (316.0, 2.0),
    (394.0, 2.0),
    (415.0, 23.0),
    (415.0, 60.0),
    (394.0, 81.0),
    (359.0, 81.0),
    (359.0, 58.0),
    (386.0, 58.0),
    (386.0, 26.0),
    (345.0, 26.0),
    (345.0, 114.0),
    (316.0, 114.0),
];

/// Исходные вершины отделённой ножки последней R из `Wordmark.tsx`:
/// `M359 88H396L421 114H383Z`
const WORDMARK_R_LEG: [(f64, f64); 4] =
    [(359.0, 88.0), (396.0, 88.0), (421.0, 114.0), (383.0, 114.0)];

const VIEWBOX: f64 = 64.0;
const CORNER_RADIUS: f64 = 6.0;
const BORDER_WIDTH: f64 = 3.0;
const GLYPH_PAD_Y: f64 = 9.0; // ~14.06% от 64
const GLYPH_SCALE: f64 = (VIEWBOX - 2.0 * GLYPH_PAD_Y) / 112.0;
const GLYPH_OFFSET_X: f64 = (VIEWBOX - 105.0 * GLYPH_SCALE) / 2.0;

fn map_wordmark_pt((x, y): (f64, f64)) -> (f64, f64) {
    (
        GLYPH_OFFSET_X + (x - 316.0) * GLYPH_SCALE,
        GLYPH_PAD_Y + (y - 2.0) * GLYPH_SCALE,
    )
}

fn rounded_rect_sdf(x: f64, y: f64, half: f64, radius: f64) -> f64 {
    let cx = (x - VIEWBOX * 0.5).abs() - (half - radius);
    let cy = (y - VIEWBOX * 0.5).abs() - (half - radius);
    let ox = cx.max(0.0);
    let oy = cy.max(0.0);
    (ox * ox + oy * oy).sqrt() + cx.max(cy).min(0.0) - radius
}

fn point_in_poly(px: f64, py: f64, poly: &[(f64, f64)]) -> bool {
    let mut inside = false;
    let n = poly.len();
    let mut j = n - 1;
    for i in 0..n {
        let (xi, yi) = poly[i];
        let (xj, yj) = poly[j];
        let crosses = (yi > py) != (yj > py);
        if crosses {
            let x_intersect = (xj - xi) * (py - yi) / (yj - yi) + xi;
            if px < x_intersect {
                inside = !inside;
            }
        }
        j = i;
    }
    inside
}

/// Рендерит RGBA-буфер (`size * size * 4`) значка ReTR с 4×4 суперсэмплингом.
pub fn render_icon_rgba(variant: IconVariant, size: u32) -> Vec<u8> {
    let palette = variant.palette();
    let main_poly: Vec<(f64, f64)> = WORDMARK_R_MAIN
        .iter()
        .copied()
        .map(map_wordmark_pt)
        .collect();
    let leg_poly: Vec<(f64, f64)> = WORDMARK_R_LEG
        .iter()
        .copied()
        .map(map_wordmark_pt)
        .collect();

    let s = size.max(1) as usize;
    let mut out = vec![0u8; s * s * 4];
    const SS: usize = 4;
    let ss_f = SS as f64;
    let inv_total = 1.0 / ((SS * SS) as f64);
    let scale = VIEWBOX / (s as f64);

    for py in 0..s {
        for px in 0..s {
            let mut r_acc = 0.0;
            let mut g_acc = 0.0;
            let mut b_acc = 0.0;
            let mut a_acc = 0.0;

            for sy in 0..SS {
                let vy = ((py as f64) + (sy as f64 + 0.5) / ss_f) * scale;
                for sx in 0..SS {
                    let vx = ((px as f64) + (sx as f64 + 0.5) / ss_f) * scale;
                    let d = rounded_rect_sdf(vx, vy, VIEWBOX * 0.5, CORNER_RADIUS);
                    if d > 0.0 {
                        continue;
                    }
                    let color = if d > -BORDER_WIDTH {
                        palette.border
                    } else if point_in_poly(vx, vy, &main_poly) {
                        palette.letter
                    } else if point_in_poly(vx, vy, &leg_poly) {
                        palette.leg
                    } else {
                        palette.bg
                    };
                    let a = (color[3] as f64) / 255.0;
                    r_acc += (color[0] as f64) * a;
                    g_acc += (color[1] as f64) * a;
                    b_acc += (color[2] as f64) * a;
                    a_acc += a;
                }
            }

            let idx = (py * s + px) * 4;
            let alpha = a_acc * inv_total;
            if alpha > 0.0 {
                let inv_a = 1.0 / a_acc;
                out[idx] = (r_acc * inv_a).round().clamp(0.0, 255.0) as u8;
                out[idx + 1] = (g_acc * inv_a).round().clamp(0.0, 255.0) as u8;
                out[idx + 2] = (b_acc * inv_a).round().clamp(0.0, 255.0) as u8;
                out[idx + 3] = (alpha * 255.0).round().clamp(0.0, 255.0) as u8;
            }
        }
    }
    out
}

pub fn apply_window_icon_variant<R: tauri::Runtime>(
    window: &tauri::WebviewWindow<R>,
    variant: IconVariant,
) {
    let rgba = render_icon_rgba(variant, 64);
    let image = tauri::image::Image::new_owned(rgba, 64, 64);
    if let Err(e) = window.set_icon(image) {
        tracing::warn!(variant = variant.as_str(), "failed to set window icon: {e}");
    }
}

pub fn apply_window_icon_from_settings<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    settings: &Settings,
) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let system_is_light = matches!(window.theme(), Ok(tauri::Theme::Light));
    let variant = resolve_icon_variant(&settings.logo_variant, &settings.theme, system_is_light);
    apply_window_icon_variant(&window, variant);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_explicit_and_legacy_logo_variants() {
        // Старые d1..d6, auto и пустая строка следуют за темой
        for legacy in ["", "auto", "d1", "d2", "d3", "d4", "d5", "d6"] {
            assert_eq!(
                resolve_icon_variant(legacy, "carbon", false),
                IconVariant::Carbon
            );
            assert_eq!(
                resolve_icon_variant(legacy, "index", false),
                IconVariant::Index
            );
            assert_eq!(
                resolve_icon_variant(legacy, "obsidian", false),
                IconVariant::Obsidian
            );
            assert_eq!(
                resolve_icon_variant(legacy, "light", false),
                IconVariant::Index
            );
            assert_eq!(
                resolve_icon_variant(legacy, "dark", false),
                IconVariant::Obsidian
            );
            assert_eq!(
                resolve_icon_variant(legacy, "system", false),
                IconVariant::Carbon
            );
            assert_eq!(
                resolve_icon_variant(legacy, "system", true),
                IconVariant::Index
            );
        }

        // Явный выбор не зависит от темы
        assert_eq!(
            resolve_icon_variant("index", "carbon", false),
            IconVariant::Index
        );
        assert_eq!(
            resolve_icon_variant("carbon", "index", true),
            IconVariant::Carbon
        );
        assert_eq!(
            resolve_icon_variant("obsidian", "system", true),
            IconVariant::Obsidian
        );
    }

    #[test]
    fn renders_exact_palette_regions_even_at_16px() {
        for (variant, expected_bg, expected_letter, expected_leg) in [
            (
                IconVariant::Carbon,
                [0x15, 0x16, 0x18],
                [0xf5, 0xf5, 0xf3],
                [0xff, 0x60, 0x26],
            ),
            (
                IconVariant::Index,
                [0xf5, 0xf5, 0xf1],
                [0x12, 0x13, 0x1c],
                [0x23, 0x3e, 0xf1],
            ),
            (
                IconVariant::Obsidian,
                [0x12, 0x15, 0x1a],
                [0xc8, 0xcd, 0xd6],
                [0x7f, 0x9c, 0xc0],
            ),
        ] {
            let buf = render_icon_rgba(variant, 64);
            assert_eq!(buf.len(), 64 * 64 * 4);
            // Центр вертикального штриха R (~x=16, y=32) -> цвет буквы
            let stem_idx = (32 * 64 + 16) * 4;
            assert_eq!(&buf[stem_idx..stem_idx + 3], &expected_letter);
            assert_eq!(buf[stem_idx + 3], 255);

            // Центр просвета (counter) внутри петли R (~x=31, y=25) -> цвет фона
            let hole_idx = (25 * 64 + 31) * 4;
            assert_eq!(&buf[hole_idx..hole_idx + 3], &expected_bg);
            assert_eq!(buf[hole_idx + 3], 255);

            // Центр отделённой цветной ножки R (~x=44, y=50) -> цвет ножки
            let leg_idx = (50 * 64 + 44) * 4;
            assert_eq!(&buf[leg_idx..leg_idx + 3], &expected_leg);
            assert_eq!(buf[leg_idx + 3], 255);

            // Просвет между петлёй и ножкой (~x=38, y=42) -> цвет фона
            let gap_idx = (42 * 64 + 38) * 4;
            assert_eq!(&buf[gap_idx..gap_idx + 3], &expected_bg);

            // В 16×16 присутствуют пиксели буквы и цветной ножки
            let small = render_icon_rgba(variant, 16);
            assert_eq!(small.len(), 16 * 16 * 4);
            let has_letter = small.chunks_exact(4).any(|px| {
                px[3] > 200
                    && px[0].abs_diff(expected_letter[0]) < 20
                    && px[1].abs_diff(expected_letter[1]) < 20
                    && px[2].abs_diff(expected_letter[2]) < 20
            });
            let has_leg = small.chunks_exact(4).any(|px| {
                px[3] > 200
                    && px[0].abs_diff(expected_leg[0]) < 25
                    && px[1].abs_diff(expected_leg[1]) < 25
                    && px[2].abs_diff(expected_leg[2]) < 25
            });
            assert!(
                has_letter,
                "{variant:?} missing readable main stroke at 16x16"
            );
            assert!(has_leg, "{variant:?} missing readable colored leg at 16x16");
        }
    }
}
