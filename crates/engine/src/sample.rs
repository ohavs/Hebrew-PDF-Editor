//! A long Hebrew document, generated on the device for performance checks.

use crate::document::{State, A4};
use crate::layout::{layout, TextStyle};
use crate::{DocId, Error};

const LINES: [&str; 8] = [
    "מסמך זה נוצר במכשיר עצמו ומשמש לבדיקת מהירות הגלילה והתצוגה.",
    "הטקסט אמיתי: אפשר לחפש אותו, לסמן אותו ולהעתיק אותו.",
    "שורה מעורבת: הזמנה מספר 4521 מתאריך 12/03/2026 בסך 1,250 ש\"ח.",
    "גם English באמצע משפט עברי צריך להופיע (בדיוק) במקום הנכון.",
    "הצדדים מסכימים כי כל שינוי בהסכם ייעשה בכתב ובחתימת שני הצדדים.",
    "כתובת למשלוח: רחוב הרצל 15, תל אביב, מיקוד 6688102.",
    "התשלום יבוצע בתוך 30 ימים ממועד קבלת החשבונית.",
    "לבירורים ניתן לפנות אל office@example.com בכל שעות היום.",
];

pub fn build(state: &mut State, pages: u32) -> Result<DocId, Error> {
    let width = A4.0 as f32 - 100.0;
    let body = TextStyle::new(12.0);
    let mut title = TextStyle::new(24.0);
    title.bold = true;
    let lines = LINES.iter().map(|l| layout(l, &body, width)).collect::<Result<Vec<_>, _>>()?;
    let titles = (1..=pages).map(|n| layout(&format!("עמוד {n}"), &title, width)).collect::<Result<Vec<_>, _>>()?;

    let id = state.create()?;
    let doc = state.doc(id)?;
    let body_font = doc.embed(&body, &lines)?;
    let title_font = doc.embed(&title, &titles)?;
    for (index, heading) in titles.iter().enumerate() {
        let index = index as u32;
        if index > 0 {
            doc.append_page(A4.0, A4.1)?;
        }
        doc.place(index, heading, &title_font, 50.0, 50.0)?;
        for row in 0..30 {
            let line = &lines[(row + index as usize) % lines.len()];
            doc.place(index, line, &body_font, 50.0, 110.0 + row as f32 * 22.0)?;
        }
    }
    Ok(id)
}
