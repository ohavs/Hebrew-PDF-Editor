//! Hebrew-first text layout.
//!
//! PDFium paints glyphs in the order it is handed them and knows nothing about
//! direction, so bidi ordering, shaping and line breaking all happen here.

use std::ops::Range;

use rustybuzz::{ttf_parser::Tag, BufferClusterLevel, Direction as RunDirection, Face, UnicodeBuffer, Variation};
use serde::{Deserialize, Serialize};
use unicode_bidi::{BidiInfo, Level};

use crate::Error;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FontFamily {
    #[default]
    Heebo,
    /// The one to use for vowel points: Heebo does not position them.
    NotoSansHebrew,
}

impl FontFamily {
    pub fn name(self) -> &'static str {
        match self {
            Self::Heebo => "Heebo",
            Self::NotoSansHebrew => "NotoSansHebrew",
        }
    }

    pub fn data(self) -> &'static [u8] {
        match self {
            Self::Heebo => include_bytes!("../fonts/Heebo.ttf"),
            Self::NotoSansHebrew => include_bytes!("../fonts/NotoSansHebrew.ttf"),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Direction {
    /// Follow the first strong character, falling back to right-to-left.
    #[default]
    Auto,
    Rtl,
    Ltr,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Align {
    /// The side reading starts from: right for Hebrew, left for English.
    #[default]
    Start,
    Center,
    End,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextStyle {
    #[serde(default)]
    pub family: FontFamily,
    pub size: f32,
    #[serde(default)]
    pub bold: bool,
    #[serde(default)]
    pub color: [u8; 3],
    #[serde(default)]
    pub direction: Direction,
    #[serde(default)]
    pub align: Align,
    #[serde(default = "default_line_height")]
    pub line_height: f32,
}

fn default_line_height() -> f32 {
    1.4
}

impl TextStyle {
    pub fn new(size: f32) -> Self {
        Self {
            family: FontFamily::default(),
            size,
            bold: false,
            color: [0; 3],
            direction: Direction::Auto,
            align: Align::Start,
            line_height: default_line_height(),
        }
    }

    pub(crate) fn weight(&self) -> f32 {
        if self.bold { 700.0 } else { 400.0 }
    }
}

/// One glyph, positioned in points inside its text box (y grows downwards).
#[derive(Debug, Clone, PartialEq)]
pub struct Glyph {
    pub id: u16,
    pub x: f32,
    pub y: f32,
    /// The font's own advance, which is how far a PDF viewer moves on after it.
    pub advance: f32,
    /// What copying this glyph should yield.
    pub text: String,
}

#[derive(Debug, Clone, Default)]
pub struct Layout {
    pub glyphs: Vec<Glyph>,
    pub lines: usize,
    pub height: f32,
    /// Characters the font cannot draw.
    pub missing: Vec<char>,
}

pub fn face(style: &TextStyle) -> Result<Face<'static>, Error> {
    let mut face = Face::from_slice(style.family.data(), 0).ok_or(Error::Font("unreadable font"))?;
    face.set_variations(&[Variation { tag: Tag::from_bytes(b"wght"), value: style.weight() }]);
    Ok(face)
}

/// Lay `text` out in a box `width` points wide.
pub fn layout(text: &str, style: &TextStyle, width: f32) -> Result<Layout, Error> {
    let face = face(style)?;
    let scale = style.size / face.units_per_em() as f32;
    let ascent = face.ascender() as f32 * scale;
    let descent = -face.descender() as f32 * scale;
    let step = style.size * style.line_height;
    // Extra leading is split above and below the line, as CSS does, so the
    // on-screen editor and the saved page agree.
    let first_baseline = (step - (ascent + descent)) / 2.0 + ascent;

    let forced = match style.direction {
        Direction::Auto => None,
        Direction::Rtl => Some(Level::rtl()),
        Direction::Ltr => Some(Level::ltr()),
    };
    let text = text.replace("\r\n", "\n").replace('\t', "    ");
    let mut out = Layout::default();

    for paragraph in text.split('\n') {
        let base = forced.unwrap_or_else(|| base_level(paragraph));
        let bidi = BidiInfo::new(paragraph, Some(base));
        let mut ranges = Vec::new();
        if let Some(info) = bidi.paragraphs.first() {
            break_lines(&face, &bidi, info, paragraph, scale, width, &mut ranges);
        }
        if ranges.is_empty() {
            ranges.push(0..0);
        }
        for range in ranges {
            let baseline = first_baseline + out.lines as f32 * step;
            out.lines += 1;
            if range.is_empty() {
                continue;
            }
            let start = out.glyphs.len();
            let advance = shape_line(
                &face, &bidi, &bidi.paragraphs[0], paragraph, range, scale, &mut out.missing, Some(&mut out.glyphs),
            );
            let slack = width - advance;
            let x = match (style.align, base.is_rtl()) {
                (Align::Center, _) => slack / 2.0,
                (Align::Start, true) | (Align::End, false) => slack,
                _ => 0.0,
            };
            for glyph in &mut out.glyphs[start..] {
                glyph.x += x;
                glyph.y += baseline;
            }
        }
    }
    out.height = out.lines as f32 * step;
    out.missing.sort_unstable();
    out.missing.dedup();
    Ok(out)
}

fn base_level(paragraph: &str) -> Level {
    use unicode_bidi::BidiClass::{AL, L, R};
    for c in paragraph.chars() {
        match unicode_bidi::bidi_class(c) {
            L => return Level::ltr(),
            R | AL => return Level::rtl(),
            _ => {}
        }
    }
    Level::rtl()
}

fn break_lines(
    face: &Face, bidi: &BidiInfo, info: &unicode_bidi::ParagraphInfo, text: &str, scale: f32, width: f32,
    out: &mut Vec<Range<usize>>,
) {
    let measure = |range: Range<usize>| {
        let end = range.start + text[range.clone()].trim_end().len();
        shape_line(face, bidi, info, text, range.start..end, scale, &mut Vec::new(), None)
    };
    let mut start = 0;
    let mut end = 0;
    // A little slack, or rounding would wrap text that was measured to fit.
    let limit = width + 0.05;
    for word in text.split_inclusive(' ') {
        let next = end + word.len();
        if end > start && measure(start..next) > limit {
            out.push(start..end);
            start = end;
        }
        end = next;
        // A single word wider than the box has to break somewhere.
        while measure(start..end) > limit {
            let mut cut = start;
            for (i, c) in text[start..end].char_indices() {
                let after = start + i + c.len_utf8();
                if cut > start && measure(start..after) > limit {
                    break;
                }
                cut = after;
            }
            if cut >= end {
                break;
            }
            out.push(start..cut);
            start = cut;
        }
    }
    if start < end {
        out.push(start..end);
    }
}

/// Shape one line and return its width. Glyphs come out left to right.
#[allow(clippy::too_many_arguments)]
fn shape_line(
    face: &Face, bidi: &BidiInfo, info: &unicode_bidi::ParagraphInfo, text: &str, line: Range<usize>, scale: f32,
    missing: &mut Vec<char>, mut out: Option<&mut Vec<Glyph>>,
) -> f32 {
    let line = line.start..line.start + text[line.clone()].trim_end().len();
    if line.is_empty() {
        return 0.0;
    }
    let (levels, runs) = bidi.visual_runs(info, line);
    let mut pen = 0.0;
    for run in runs {
        let rtl = levels[run.start].is_rtl();
        let source = &text[run];
        let mut buffer = UnicodeBuffer::new();
        buffer.push_str(source);
        buffer.set_cluster_level(BufferClusterLevel::Characters);
        buffer.guess_segment_properties();
        buffer.set_direction(if rtl { RunDirection::RightToLeft } else { RunDirection::LeftToRight });
        let shaped = rustybuzz::shape(face, &[], buffer);

        let mut starts: Vec<usize> = shaped.glyph_infos().iter().map(|g| g.cluster as usize).collect();
        starts.sort_unstable();
        starts.dedup();

        let mut last_cluster = usize::MAX;
        for (glyph, pos) in shaped.glyph_infos().iter().zip(shaped.glyph_positions()) {
            let cluster = glyph.cluster as usize;
            let end = starts.iter().copied().find(|&s| s > cluster).unwrap_or(source.len());
            if let Some(glyphs) = out.as_deref_mut() {
                let chars = &source[cluster..end];
                if glyph.glyph_id == 0 {
                    missing.extend(chars.chars());
                }
                let id = glyph.glyph_id as u16;
                glyphs.push(Glyph {
                    id,
                    x: pen + pos.x_offset as f32 * scale,
                    y: -pos.y_offset as f32 * scale,
                    advance: face.glyph_hor_advance(rustybuzz::ttf_parser::GlyphId(id)).unwrap_or(0) as f32 * scale,
                    // When one cluster becomes several glyphs, only one carries the text.
                    text: if cluster == last_cluster {
                        String::new()
                    } else if rtl {
                        chars.chars().map(mirror).collect()
                    } else {
                        chars.to_owned()
                    },
                });
                last_cluster = cluster;
            }
            pen += pos.x_advance as f32 * scale;
        }
    }
    pen
}

/// The character a glyph *looks like* in a right-to-left run. Readers mirror it
/// back when they restore logical order.
fn mirror(c: char) -> char {
    match c {
        '(' => ')',
        ')' => '(',
        '[' => ']',
        ']' => '[',
        '{' => '}',
        '}' => '{',
        '<' => '>',
        '>' => '<',
        '«' => '»',
        '»' => '«',
        c => c,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What the eye sees, left to right, one string per line.
    fn seen(text: &str, style: &TextStyle, width: f32) -> Vec<String> {
        let l = layout(text, style, width).unwrap();
        let mut lines: Vec<(f32, String)> = Vec::new();
        for g in l.glyphs {
            match lines.last_mut() {
                Some((y, s)) if (*y - g.y).abs() < 0.01 => s.push_str(&g.text),
                _ => lines.push((g.y, g.text)),
            }
        }
        lines.into_iter().map(|l| l.1).collect()
    }

    #[test]
    fn hebrew_is_ordered_for_the_eye() {
        assert_eq!(seen("שלום", &TextStyle::new(12.0), 500.0), ["םולש"]);
    }

    #[test]
    fn numbers_and_english_keep_their_own_direction_inside_hebrew() {
        assert_eq!(seen("שלום 123 ABC", &TextStyle::new(12.0), 500.0), ["ABC 123 םולש"]);
    }

    #[test]
    fn brackets_face_the_right_way() {
        assert_eq!(seen("א (ב)", &TextStyle::new(12.0), 500.0), ["(ב) א"]);
    }

    #[test]
    fn hebrew_hugs_the_right_edge_and_english_the_left() {
        let s = TextStyle::new(12.0);
        let he = layout("שלום", &s, 300.0).unwrap();
        let last = he.glyphs.last().unwrap();
        assert!((last.x + last.advance - 300.0).abs() < 0.5);
        assert!(layout("hello", &s, 300.0).unwrap().glyphs[0].x.abs() < 0.01);
    }

    #[test]
    fn wrapping_puts_the_first_words_on_the_first_line() {
        let lines = seen("אחת שתיים שלוש ארבע", &TextStyle::new(20.0), 110.0);
        assert!(lines.len() > 1);
        assert!(lines[0].ends_with("תחא"), "{lines:?}");
    }

    #[test]
    fn a_word_wider_than_the_box_still_fits() {
        let l = layout(&"א".repeat(60), &TextStyle::new(20.0), 100.0).unwrap();
        assert!(l.lines > 1);
        assert!(l.glyphs.iter().all(|g| g.x > -0.5));
        // Narrower than one letter must terminate too.
        assert_eq!(layout("אבג", &TextStyle::new(20.0), 1.0).unwrap().lines, 3);
    }

    #[test]
    fn vowel_points_are_placed_under_their_letters() {
        let mut style = TextStyle::new(40.0);
        style.family = FontFamily::NotoSansHebrew;
        let l = layout("שָׁלוֹם", &style, 500.0).unwrap();
        assert!(l.missing.is_empty(), "{:?}", l.missing);
        let qamats = l.glyphs.iter().find(|g| g.text.contains('\u{5b8}')).unwrap();
        let shin = l.glyphs.iter().find(|g| g.text.contains('ש')).unwrap();
        assert!(qamats.x >= shin.x - 5.0 && qamats.x <= shin.x + shin.advance + 5.0);
    }

    #[test]
    fn unsupported_characters_are_reported() {
        assert_eq!(layout("א漢", &TextStyle::new(12.0), 100.0).unwrap().missing, ['漢']);
    }

    #[test]
    fn blank_lines_take_up_room() {
        assert_eq!(layout("א\n\nב", &TextStyle::new(12.0), 100.0).unwrap().lines, 3);
    }
}
