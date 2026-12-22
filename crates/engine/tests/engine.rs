use std::path::PathBuf;
use std::sync::OnceLock;
use std::time::Instant;

use engine::{Engine, Error, FontFamily, InkStyle, TextBox, TextStyle};

/// PDFium is process-global, so every test shares one engine.
fn engine() -> &'static Engine {
    static ENGINE: OnceLock<Engine> = OnceLock::new();
    ENGINE.get_or_init(|| {
        let target = if cfg!(windows) { "windows-x64" } else { "linux-x64" };
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../vendor/pdfium").join(target);
        Engine::start(vec![dir]).expect("run scripts/fetch_pdfium.py first")
    })
}

fn text_box(x: f32, y: f32, width: f32, size: f32, text: &str) -> TextBox {
    TextBox { x, y, width, text: text.into(), style: TextStyle::new(size) }
}

fn reopen(id: u32) -> u32 {
    let e = engine();
    e.open(e.save(id).unwrap(), None).unwrap()
}

/// Darkest-pixel bounding box, in points: (left, top, right, bottom).
fn ink_bounds(id: u32, page: u32) -> (f32, f32, f32, f32) {
    let e = engine();
    let width = e.pages(id).unwrap()[page as usize].width;
    let img = e.render(id, page, width as u32 * 2).unwrap();
    let scale = img.width as f32 / width;
    let (mut l, mut t, mut r, mut b) = (f32::MAX, f32::MAX, 0f32, 0f32);
    for (i, px) in img.bmp[64..].chunks_exact(4).enumerate() {
        if px[0] < 128 || px[1] < 128 || px[2] < 128 {
            let (x, y) = ((i as u32 % img.width) as f32 / scale, (i as u32 / img.width) as f32 / scale);
            (l, t, r, b) = (l.min(x), t.min(y), r.max(x), b.max(y));
        }
    }
    (l, t, r, b)
}

#[test]
fn hebrew_survives_saving_as_real_text() {
    let e = engine();
    let id = e.create().unwrap();
    let missing = e.add_text(id, 0, text_box(50.0, 50.0, 400.0, 24.0, "שלום עולם 123 ABC")).unwrap();
    assert!(missing.is_empty());
    let saved = reopen(id);
    assert_eq!(e.text(saved, 0).unwrap().trim(), "שלום עולם 123 ABC");
}

#[test]
fn many_additions_to_one_page_do_not_disturb_each_other() {
    let e = engine();
    let mut id = e.create().unwrap();
    let lines = ["שלום עולם", "(ABC) חוזה", "סעיף (ב) בהסכם", "מספר 123", "אני (כאן)", "שלום עולם"];
    for (i, line) in lines.iter().enumerate() {
        e.add_text(id, 0, text_box(50.0, 50.0 + i as f32 * 50.0, 450.0, 24.0, line)).unwrap();
        // Half of them after a save, as in a second editing session.
        if i == 2 {
            id = reopen(id);
        }
    }
    let text = e.text(reopen(id), 0).unwrap();
    assert_eq!(text.lines().map(str::trim).collect::<Vec<_>>(), lines);
}

#[test]
fn edits_survive_visiting_many_other_pages_before_saving() {
    let e = engine();
    let id = e.sample(30).unwrap();
    e.add_text(id, 3, text_box(50.0, 780.0, 450.0, 14.0, "תוספת ייחודית")).unwrap();
    for page in 0..30 {
        e.render(id, page, 100).unwrap();
    }
    let hits = e.search(reopen(id), "תוספת ייחודית", 10).unwrap();
    assert_eq!(hits.iter().map(|h| h.page).collect::<Vec<_>>(), [3]);
}

#[test]
fn hebrew_can_be_searched_and_is_found_where_it_was_put() {
    let e = engine();
    let id = e.create().unwrap();
    e.add_text(id, 0, text_box(100.0, 200.0, 300.0, 20.0, "הסכם שכירות")).unwrap();
    let id = reopen(id);
    let hits = e.search(id, "שכירות", 10).unwrap();
    assert_eq!(hits.len(), 1);
    let r = hits[0].rects[0];
    // The second word of a right-aligned line sits left of the first.
    assert!(r.x > 250.0 && r.x + r.width < 380.0, "{r:?}");
    assert!(r.y > 195.0 && r.y + r.height < 235.0, "{r:?}");
    assert!(e.search(id, "לא קיים", 10).unwrap().is_empty());
}

#[test]
fn vowel_points_survive_saving() {
    let e = engine();
    let id = e.create().unwrap();
    let mut t = text_box(50.0, 50.0, 400.0, 40.0, "בְּרֵאשִׁית");
    t.style.family = FontFamily::NotoSansHebrew;
    e.add_text(id, 0, t).unwrap();
    let id = reopen(id);
    let text = e.text(id, 0).unwrap();
    let letters: String = text.chars().filter(|c| ('א'..='ת').contains(c)).collect();
    assert_eq!(letters, "בראשית", "{text:?}");
}

#[test]
fn the_right_edge_lines_up_with_the_box() {
    let e = engine();
    let id = e.create().unwrap();
    e.add_text(id, 0, text_box(100.0, 100.0, 300.0, 30.0, "אבגד")).unwrap();
    let (l, t, r, b) = ink_bounds(reopen(id), 0);
    assert!((395.0..=401.0).contains(&r), "right {r}");
    assert!(l > 300.0 && t > 100.0 && b < 145.0, "{l} {t} {b}");
}

#[test]
fn ink_lands_under_the_finger() {
    let e = engine();
    let id = e.create().unwrap();
    let points = (0..=20).map(|i| [100.0 + i as f32 * 10.0, 300.0]).collect();
    let style = InkStyle { color: [0; 3], width: 4.0, opacity: 1.0, multiply: false };
    e.add_ink(id, 0, points, style.clone()).unwrap();
    let (l, t, r, b) = ink_bounds(reopen(id), 0);
    for (got, want) in [(l, 98.0), (t, 298.0), (r, 302.0), (b, 302.0)] {
        assert!((got - want).abs() < 1.5, "{:?}", (l, t, r, b));
    }
    // A single tap leaves a dot.
    let dot = e.create().unwrap();
    e.add_ink(dot, 0, vec![[50.0, 60.0]], style).unwrap();
    let (l, t, _, _) = ink_bounds(dot, 0);
    assert!((l - 48.0).abs() < 1.5 && (t - 58.0).abs() < 1.5, "{l} {t}");
}

/// A one-page file with /Rotate and an offset crop box, as scanners produce.
fn rotated_pdf(rotate: u32) -> Vec<u8> {
    let objects = [
        "<< /Type /Catalog /Pages 2 0 R >>".to_string(),
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_string(),
        format!("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /CropBox [50 100 550 700] /Rotate {rotate} >>"),
    ];
    let mut out = b"%PDF-1.4\n".to_vec();
    let mut offsets = Vec::new();
    for (i, o) in objects.iter().enumerate() {
        offsets.push(out.len());
        out.extend(format!("{} 0 obj\n{o}\nendobj\n", i + 1).bytes());
    }
    let xref = out.len();
    out.extend(format!("xref\n0 4\n0000000000 65535 f \n").bytes());
    for o in offsets {
        out.extend(format!("{o:010} 00000 n \n").bytes());
    }
    out.extend(format!("trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF").bytes());
    out
}

#[test]
fn edits_are_upright_on_rotated_and_cropped_pages() {
    let e = engine();
    for rotate in [0, 90, 180, 270] {
        let id = e.open(rotated_pdf(rotate), None).unwrap();
        let size = e.pages(id).unwrap()[0];
        let want = if rotate % 180 == 0 { (500.0, 600.0) } else { (600.0, 500.0) };
        assert_eq!((size.width, size.height), want);
        e.add_text(id, 0, text_box(100.0, 100.0, 300.0, 30.0, "אבגד")).unwrap();
        let id = reopen(id);
        let (l, t, r, b) = ink_bounds(id, 0);
        assert!((395.0..=401.0).contains(&r), "rotate {rotate}: {:?}", (l, t, r, b));
        assert!(t > 100.0 && b < 145.0 && r - l > b - t, "rotate {rotate}: {:?}", (l, t, r, b));
        let hit = e.search(id, "אבגד", 1).unwrap().remove(0).rects[0];
        assert!((hit.x - l).abs() < 4.0, "rotate {rotate}: {hit:?} vs {l}");
    }
}

#[test]
fn bad_input_is_an_error_not_a_crash() {
    let e = engine();
    assert!(matches!(e.open(b"not a pdf".to_vec(), None), Err(Error::BadFile)));
    assert!(matches!(e.open(Vec::new(), None), Err(Error::BadFile)));
    let id = e.create().unwrap();
    assert!(matches!(e.render(id, 7, 100), Err(Error::NoPage(7))));
    assert!(matches!(e.add_text(id, 0, text_box(0.0, 0.0, 100.0, 12.0, "  ")), Err(Error::Empty)));
    e.close(id).unwrap();
    assert!(matches!(e.pages(id), Err(Error::NoDocument)));
}

#[test]
fn a_locked_file_asks_for_its_password() {
    let e = engine();
    let bytes = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/../../e2e/assets/locked-user.pdf")).unwrap();
    assert!(matches!(e.open(bytes.clone(), None), Err(Error::Password)));
    assert!(matches!(e.open(bytes, Some("wrong".into())), Err(Error::Password)));
}

#[test]
fn a_huge_zoom_is_capped() {
    let e = engine();
    let id = e.create().unwrap();
    let img = e.render(id, 0, 100_000).unwrap();
    assert!(img.width as u64 * img.height as u64 <= 40_100_000);
}

/// Prints numbers; run with `--release -- --ignored --nocapture`.
#[test]
#[ignore]
fn performance() {
    let e = engine();
    let t = Instant::now();
    let id = e.sample(std::env::var("PAGES").map_or(500, |p| p.parse().unwrap())).unwrap();
    println!("generate: {:?}", t.elapsed());
    let bytes = e.save(id).unwrap();
    println!("size: {} KB", bytes.len() / 1024);
    let t = Instant::now();
    let id = e.open(bytes, None).unwrap();
    e.pages(id).unwrap();
    e.render(id, 0, 1200).unwrap();
    println!("open + sizes + first render: {:?}", t.elapsed());
    let mut times: Vec<_> = (0..e.pages(id).unwrap().len() as u32)
        .map(|i| {
            let t = Instant::now();
            e.render(id, i, 1200).unwrap();
            t.elapsed()
        })
        .collect();
    times.sort();
    println!("render 1200px: median {:?}, p95 {:?}", times[times.len() / 2], times[times.len() * 95 / 100]);
    let t = Instant::now();
    let hits = e.search(id, "חשבונית", 100_000).unwrap().len();
    println!("search: {:?}, {hits} hits", t.elapsed());
    let t = Instant::now();
    e.add_text(id, 100, text_box(50.0, 780.0, 450.0, 14.0, "עריכה")).unwrap();
    println!("add text: {:?}", t.elapsed());
    let t = Instant::now();
    e.save(id).unwrap();
    println!("save: {:?}", t.elapsed());
    if let Ok(dir) = std::env::var("ENGINE_DUMP") {
        std::fs::write(format!("{dir}/page.bmp"), e.render(id, 0, 1200).unwrap().bmp).unwrap();
        std::fs::write(format!("{dir}/sample.pdf"), e.save(id).unwrap()).unwrap();
    }
}
