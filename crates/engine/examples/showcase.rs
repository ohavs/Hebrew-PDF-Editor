//! Writes a page of tricky Hebrew to check by eye in other PDF readers:
//! `cargo run -p engine --example showcase -- out-dir`
use engine::{Engine, FontFamily, InkStyle, TextBox, TextStyle};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let out = std::path::PathBuf::from(std::env::args().nth(1).ok_or("usage: showcase <out-dir>")?);
    let target = if cfg!(windows) { "windows-x64" } else { "linux-x64" };
    let engine = Engine::start(vec![concat!(env!("CARGO_MANIFEST_DIR"), "/../../vendor/pdfium/").to_string() + target].into_iter().map(Into::into).collect())?;
    let doc = engine.create()?;
    let lines = [
        "שלום עולם 123 (ABC)",
        "(ABC) בתחילת שורה, ואז שלום",
        "סעיף (ב) בהסכם מיום 12/03/2026",
        "מחיר: 1,250 ש\"ח, כולל 18% מע\"מ",
        "דוא\"ל: office@example.com",
        "English line with עברית inside",
        "בְּרֵאשִׁית בָּרָא אֱלֹהִים",
        "פסקה ארוכה שנשברת לכמה שורות כדי לראות שהמילים הראשונות נשארות בשורה הראשונה ושהיישור לימין נשמר גם אחרי השבירה.",
    ];
    for (i, line) in lines.iter().enumerate() {
        let mut style = TextStyle::new(22.0);
        style.bold = i == 0;
        if i == 6 {
            style.family = FontFamily::NotoSansHebrew;
            style.size = 34.0;
        }
        engine.add_text(doc, 0, TextBox { x: 50.0, y: 40.0 + i as f32 * 52.0, width: 495.0, text: line.to_string(), style })?;
    }
    let wave = |y: f32| (0..60).map(|i| [80.0 + i as f32 * 7.0, y + (i as f32 / 4.0).sin() * 12.0]).collect::<Vec<_>>();
    engine.add_ink(doc, 0, wave(620.0), InkStyle { color: [20, 60, 200], width: 3.0, opacity: 1.0, multiply: false })?;
    engine.add_ink(doc, 0, vec![[250.0, 55.0], [545.0, 55.0]], InkStyle { color: [255, 230, 0], width: 24.0, opacity: 1.0, multiply: true })?;
    let bytes = engine.save(doc)?;
    std::fs::write(out.join("showcase.pdf"), &bytes)?;
    let doc = engine.open(bytes, None)?;
    std::fs::write(out.join("showcase.bmp"), engine.render(doc, 0, 1000)?.bmp)?;
    println!("{}", engine.text(doc, 0)?);
    Ok(())
}
