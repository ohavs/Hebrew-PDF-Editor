//! Gives each embedded font subset a name of its own.
//!
//! PDFium tells fonts on a page apart by name alone, so two subsets both called
//! "Heebo" collapse into one and the second one's text turns to nonsense. The
//! PDF specification asks for a unique six-letter tag here anyway.

const COPYRIGHT: &str = "Licensed under the SIL Open Font License 1.1";

/// Replace the font's `name` table so it is called `ABCDEF+family`, with the
/// tag derived from `parts`: the same content always gets the same name.
pub fn tag(font: &[u8], family: &str, parts: &[&[u8]]) -> Option<Vec<u8>> {
    let mut hash = 0xcbf2_9ce4_8422_2325u64;
    for byte in font.iter().chain(parts.iter().copied().flatten()) {
        hash = (hash ^ u64::from(*byte)).wrapping_mul(0x0000_0100_0000_01b3);
    }
    let mut name = String::new();
    for _ in 0..6 {
        name.push((b'A' + (hash % 26) as u8) as char);
        hash /= 26;
    }
    name.push('+');
    name.push_str(family);
    replace_name_table(font, &name)
}

fn replace_name_table(font: &[u8], name: &str) -> Option<Vec<u8>> {
    let u16_at = |at: usize| Some(u16::from_be_bytes(font.get(at..at + 2)?.try_into().ok()?));
    let u32_at = |at: usize| Some(u32::from_be_bytes(font.get(at..at + 4)?.try_into().ok()?) as usize);

    let mut tables: Vec<([u8; 4], Vec<u8>)> = Vec::new();
    for i in 0..u16_at(4)? as usize {
        let record = 12 + i * 16;
        let tag: [u8; 4] = font.get(record..record + 4)?.try_into().ok()?;
        let (offset, length) = (u32_at(record + 8)?, u32_at(record + 12)?);
        if &tag != b"name" {
            tables.push((tag, font.get(offset..offset.checked_add(length)?)?.to_vec()));
        }
    }
    tables.push((*b"name", name_table(name)));
    tables.sort_by_key(|(tag, _)| *tag);

    let count = tables.len() as u16;
    let log = count.ilog2() as u16;
    let range = 16 << log;
    let mut out = font.get(0..4)?.to_vec();
    for value in [count, range, log, count * 16 - range] {
        out.extend(value.to_be_bytes());
    }
    let mut offset = 12 + tables.len() * 16;
    for (tag, data) in &tables {
        out.extend(tag);
        out.extend(checksum(data).to_be_bytes());
        out.extend((offset as u32).to_be_bytes());
        out.extend((data.len() as u32).to_be_bytes());
        offset += data.len().next_multiple_of(4);
    }
    for (_, data) in &tables {
        out.extend(data);
        out.resize(out.len().next_multiple_of(4), 0);
    }
    Some(out)
}

fn name_table(name: &str) -> Vec<u8> {
    // Copyright, family, style, full name, PostScript name.
    let records = [(0u16, COPYRIGHT), (1, name), (2, "Regular"), (4, name), (6, name)];
    let mut strings = Vec::new();
    let mut table = Vec::new();
    for value in [0u16, records.len() as u16, 6 + records.len() as u16 * 12] {
        table.extend(value.to_be_bytes());
    }
    for (id, text) in records {
        let utf16: Vec<u8> = text.encode_utf16().flat_map(u16::to_be_bytes).collect();
        // Windows platform, Unicode, US English.
        for value in [3u16, 1, 0x409, id, utf16.len() as u16, strings.len() as u16] {
            table.extend(value.to_be_bytes());
        }
        strings.extend(utf16);
    }
    table.extend(strings);
    table
}

fn checksum(data: &[u8]) -> u32 {
    data.chunks(4).fold(0u32, |sum, chunk| {
        let mut word = [0; 4];
        word[..chunk.len()].copy_from_slice(chunk);
        sum.wrapping_add(u32::from_be_bytes(word))
    })
}
