//! Layer 3 OCR for scanned / image-only PDF pages.
//!
//! On macOS, invokes Apple Vision (`VNRecognizeTextRequest`, accurate level on Apple Neural Engine)
//! directly in-process via a small Objective-C bridge (`ocr_macos.m`) with zero bundle overhead.
//! On other platforms, returns an empty list gracefully until native OCR is added.

use serde::{Deserialize, Serialize};
use std::path::Path;
use tauri::AppHandle;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct OcrBlock {
    pub page: u32,
    pub text: String,
    #[serde(rename = "box")]
    pub rect: [f64; 4],
}

#[derive(Debug, Clone, Deserialize)]
pub struct RawOcrLine {
    pub text: String,
    #[serde(rename = "box")]
    pub rect: [f64; 4],
}

fn round3(v: f64) -> f64 {
    let clamped = if v.is_finite() { v.clamp(0.0, 1.0) } else { 0.0 };
    (clamped * 1000.0).round() / 1000.0
}

/// Groups consecutive OCR lines from the same column into paragraph-level reading blocks
/// with normalized `0..1` `[x, y, w, h]` boxes.
pub fn group_ocr_lines(page: u32, lines: Vec<RawOcrLine>, char_limit: usize) -> Vec<OcrBlock> {
    struct Accum {
        parts: Vec<String>,
        x0: f64,
        y0: f64,
        x1: f64,
        y1: f64,
        last_h: f64,
    }
    let mut blocks: Vec<OcrBlock> = Vec::new();
    let mut cur: Option<Accum> = None;
    let mut total_chars = 0usize;

    let flush = |cur: &mut Option<Accum>, blocks: &mut Vec<OcrBlock>, total_chars: &mut usize| {
        if let Some(a) = cur.take() {
            let text = a.parts.join(" ").split_whitespace().collect::<Vec<_>>().join(" ");
            if !text.is_empty() {
                *total_chars += text.len();
                blocks.push(OcrBlock {
                    page,
                    text,
                    rect: [
                        round3(a.x0),
                        round3(a.y0),
                        round3((a.x1 - a.x0).max(0.01)),
                        round3((a.y1 - a.y0).max(0.01)),
                    ],
                });
            }
        }
    };

    for line in lines {
        if blocks.len() >= 80 || total_chars >= char_limit {
            break;
        }
        let text = line.text.trim();
        if text.is_empty() {
            continue;
        }
        let x0 = line.rect[0];
        let y0 = line.rect[1];
        let x1 = (line.rect[0] + line.rect[2]).min(1.0);
        let y1 = (line.rect[1] + line.rect[3]).min(1.0);
        let h = line.rect[3].max(0.008);

        let same_block = cur.as_ref().is_some_and(|c| {
            let gap_y = y0 - c.y1;
            let max_h = c.last_h.max(h);
            let min_h = c.last_h.min(h).max(0.004);
            let cur_w = (c.x1 - c.x0).max(0.01);
            let line_w = (x1 - x0).max(0.01);
            let combined_len: usize = c.parts.iter().map(|p| p.len() + 1).sum();
            let font_jump = max_h / min_h > 1.45;
            let width_jump = line_w / cur_w > 1.65 || cur_w / line_w > 1.65;
            let left_shift = (x0 - c.x0).abs() > 0.10;
            gap_y <= max_h * 1.45
                && y0 >= c.y0 - c.last_h * 0.6
                && x0 <= c.x1 + 0.06
                && x1 >= c.x0 - 0.06
                && !font_jump
                && !(left_shift && width_jump)
                && combined_len < 360
        });

        if same_block {
            if let Some(c) = cur.as_mut() {
                c.parts.push(text.to_string());
                c.x0 = c.x0.min(x0);
                c.y0 = c.y0.min(y0);
                c.x1 = c.x1.max(x1);
                c.y1 = c.y1.max(y1);
                c.last_h = h;
            }
        } else {
            flush(&mut cur, &mut blocks, &mut total_chars);
            cur = Some(Accum {
                parts: vec![text.to_string()],
                x0,
                y0,
                x1,
                y1,
                last_h: h,
            });
        }
    }
    flush(&mut cur, &mut blocks, &mut total_chars);
    blocks
}

#[cfg(target_os = "macos")]
mod platform {
    use super::*;
    use std::ffi::{CStr, CString};
    use std::os::raw::{c_char, c_int};

    extern "C" {
        fn hmb_ocr_pdf_page(pdf_path: *const c_char, page_num: c_int) -> *mut c_char;
        fn hmb_ocr_free(ptr: *mut c_char);
        fn hmb_ocr_warmup();
    }

    pub fn warmup() {
        // SAFETY: self-contained 32x32 white image Vision warm-up; no borrowed pointers.
        unsafe { hmb_ocr_warmup() };
    }

    pub fn ocr_pdf_page_raw(path: &Path, page_num: u32) -> Result<Vec<RawOcrLine>, String> {
        let c_path = CString::new(path.to_string_lossy().as_bytes())
            .map_err(|_| "Invalid PDF path for OCR.".to_string())?;
        let page_i32 = c_int::try_from(page_num).map_err(|_| "Page number out of range.".to_string())?;
        // SAFETY: `c_path` is a valid NUL-terminated C string; returned pointer is freed via `hmb_ocr_free`.
        let ptr = unsafe { hmb_ocr_pdf_page(c_path.as_ptr(), page_i32) };
        if ptr.is_null() {
            return Err("Apple Vision OCR could not process this PDF page.".to_string());
        }
        let json_res = unsafe { CStr::from_ptr(ptr) }.to_str().map(str::to_string);
        unsafe { hmb_ocr_free(ptr) };
        let json_str = json_res.map_err(|_| "OCR output was not valid UTF-8.".to_string())?;
        serde_json::from_str::<Vec<RawOcrLine>>(&json_str)
            .map_err(|e| format!("Failed to parse OCR output: {e}"))
    }
}

#[cfg(not(target_os = "macos"))]
mod platform {
    use super::*;

    pub fn ocr_pdf_page_raw(_path: &Path, _page_num: u32) -> Result<Vec<RawOcrLine>, String> {
        Ok(Vec::new())
    }

    pub fn warmup() {}
}

/// Pre-warms native OCR (Apple Vision ANE model compile on macOS) on a background thread at startup.
pub fn warmup() {
    platform::warmup();
}

pub fn run_ocr_pdf_page(path: &Path, page_num: u32) -> Result<Vec<OcrBlock>, String> {
    if page_num == 0 {
        return Err("Page number must be >= 1.".to_string());
    }
    let lines = platform::ocr_pdf_page_raw(path, page_num)?;
    Ok(group_ocr_lines(page_num, lines, 12_000))
}

#[tauri::command]
pub async fn ocr_pdf_page(app: AppHandle, path: String, page: u32) -> Result<Vec<OcrBlock>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let file = crate::doc_index::resolve_authorized_file(&app, &path)?;
        run_ocr_pdf_page(&file, page)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn groups_adjacent_lines_in_same_column_and_splits_columns() {
        let lines = vec![
            RawOcrLine { text: "ACCESSING STRATOS".into(), rect: [0.49, 0.04, 0.15, 0.012] },
            RawOcrLine { text: "There are two ways".into(), rect: [0.49, 0.054, 0.27, 0.012] },
            RawOcrLine { text: "to add the Stratos.".into(), rect: [0.49, 0.068, 0.25, 0.012] },
            // Separate column on the left
            RawOcrLine { text: "LEFT COLUMN".into(), rect: [0.05, 0.05, 0.18, 0.014] },
        ];
        let blocks = group_ocr_lines(10, lines, 8000);
        assert_eq!(blocks.len(), 2);
        assert_eq!(blocks[0].page, 10);
        assert_eq!(blocks[0].text, "ACCESSING STRATOS There are two ways to add the Stratos.");
        assert_eq!(blocks[0].rect, [0.49, 0.04, 0.27, 0.04]);
        assert_eq!(blocks[1].text, "LEFT COLUMN");
    }

    #[test]
    fn splits_full_width_banner_headlines_from_narrow_columns() {
        let lines = vec![
            RawOcrLine { text: "2. The Button-Press Cheat".into(), rect: [0.30, 0.31, 0.45, 0.012] },
            RawOcrLine { text: "Press X, Y, Z, Y, X on mode select.".into(), rect: [0.30, 0.326, 0.45, 0.012] },
            // Full-width larger banner headline underneath
            RawOcrLine { text: "Every Stratos mode revealed!".into(), rect: [0.065, 0.36, 0.90, 0.032] },
            // Narrow left column below banner
            RawOcrLine { text: "STRATOS IN ARCADE MODE".into(), rect: [0.065, 0.405, 0.25, 0.012] },
        ];
        let blocks = group_ocr_lines(10, lines, 8000);
        assert_eq!(blocks.len(), 3);
        assert_eq!(blocks[0].text, "2. The Button-Press Cheat Press X, Y, Z, Y, X on mode select.");
        assert_eq!(blocks[1].text, "Every Stratos mode revealed!");
        assert_eq!(blocks[2].text, "STRATOS IN ARCADE MODE");
    }

    #[cfg(target_os = "macos")]
    fn build_test_pdf(
        media_box: [i32; 4],
        crop_box: Option<[i32; 4]>,
        rotate: Option<i32>,
        stream: &str,
    ) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(b"%PDF-1.4\n");
        let mut offsets = vec![0usize];

        let mut push_obj = |body: &str| {
            offsets.push(out.len());
            let id = offsets.len() - 1;
            out.extend_from_slice(format!("{id} 0 obj\n{body}\nendobj\n").as_bytes());
        };

        push_obj("<< /Type /Catalog /Pages 2 0 R >>");
        push_obj("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");

        let mut page_dict = format!(
            "<< /Type /Page /Parent 2 0 R /MediaBox [{} {} {} {}]",
            media_box[0], media_box[1], media_box[2], media_box[3]
        );
        if let Some(cb) = crop_box {
            page_dict.push_str(&format!(" /CropBox [{} {} {} {}]", cb[0], cb[1], cb[2], cb[3]));
        }
        if let Some(rot) = rotate {
            page_dict.push_str(&format!(" /Rotate {rot}"));
        }
        page_dict.push_str(" /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>");
        push_obj(&page_dict);

        push_obj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
        push_obj(&format!(
            "<< /Length {} >>\nstream\n{}\nendstream",
            stream.len(),
            stream
        ));

        let xref_offset = out.len();
        out.extend_from_slice(format!("xref\n0 {}\n", offsets.len()).as_bytes());
        out.extend_from_slice(b"0000000000 65535 f \n");
        for off in &offsets[1..] {
            out.extend_from_slice(format!("{off:010} 00000 n \n").as_bytes());
        }
        out.extend_from_slice(
            format!(
                "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref_offset}\n%%EOF\n",
                offsets.len()
            )
            .as_bytes(),
        );
        out
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn ocr_respects_shifted_crop_box() {
        // MediaBox 600x800, CropBox is top-right 400x400 quadrant [200 400 600 800].
        // "OUTSIDE" sits outside the CropBox and must be clipped; "CROPPED" sits near
        // the top-left of the CropBox (u=30/400=0.075, top≈0.135).
        let stream = "\
            BT /F1 36 Tf 1 0 0 1 40 100 Tm (OUTSIDE) Tj ET\n\
            BT /F1 36 Tf 1 0 0 1 230 720 Tm (CROPPED) Tj ET\n";
        let pdf = build_test_pdf([0, 0, 600, 800], Some([200, 400, 600, 800]), None, stream);
        let tmp = tempfile::Builder::new().suffix(".pdf").tempfile().expect("temp pdf");
        std::fs::write(tmp.path(), pdf).expect("write pdf");

        let blocks = run_ocr_pdf_page(tmp.path(), 1).expect("ocr cropbox pdf");
        assert!(
            !blocks.iter().any(|b| b.text.to_uppercase().contains("OUTSIDE")),
            "text outside CropBox should be clipped, got: {blocks:?}"
        );
        let cropped = blocks
            .iter()
            .find(|b| b.text.to_uppercase().contains("CROPPED"))
            .unwrap_or_else(|| panic!("expected CROPPED in OCR blocks, got: {blocks:?}"));
        let [x, y, w, h] = cropped.rect;
        assert!(x < 0.20, "expected x near left of CropBox (<0.20), got {x} ({cropped:?})");
        assert!(y < 0.30, "expected y near top of CropBox (<0.30), got {y} ({cropped:?})");
        assert!(w > h, "expected horizontal text box, got {cropped:?}");
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn ocr_respects_rotate_90_180_and_270_with_crop_box() {
        // 1) /Rotate 90: MediaBox 400x600 -> displayed 600x400.
        // Text drawn rotated 90° CCW at (80, 60) maps to display top-left (60, 320).
        let stream_90 = "BT /F1 36 Tf 0 1 -1 0 80 60 Tm (ROTATE90) Tj ET\n";
        let pdf_90 = build_test_pdf([0, 0, 400, 600], None, Some(90), stream_90);
        let tmp_90 = tempfile::Builder::new().suffix(".pdf").tempfile().expect("temp pdf");
        std::fs::write(tmp_90.path(), pdf_90).expect("write pdf");
        let blocks_90 = run_ocr_pdf_page(tmp_90.path(), 1).expect("ocr rotate 90");
        let b90 = blocks_90
            .iter()
            .find(|b| b.text.to_uppercase().contains("ROTATE90"))
            .unwrap_or_else(|| panic!("expected ROTATE90 in OCR blocks, got: {blocks_90:?}"));
        assert!(b90.rect[0] < 0.25 && b90.rect[1] < 0.30 && b90.rect[2] > b90.rect[3], "bad rotate 90 box: {b90:?}");

        // 2) /Rotate 180: MediaBox 600x400 -> displayed 600x400.
        // Text drawn upside-down at (540, 80) maps to display top-left (60, 320).
        let stream_180 = "BT /F1 36 Tf -1 0 0 -1 540 80 Tm (ROTATE180) Tj ET\n";
        let pdf_180 = build_test_pdf([0, 0, 600, 400], None, Some(180), stream_180);
        let tmp_180 = tempfile::Builder::new().suffix(".pdf").tempfile().expect("temp pdf");
        std::fs::write(tmp_180.path(), pdf_180).expect("write pdf");
        let blocks_180 = run_ocr_pdf_page(tmp_180.path(), 1).expect("ocr rotate 180");
        let b180 = blocks_180
            .iter()
            .find(|b| b.text.to_uppercase().contains("ROTATE180"))
            .unwrap_or_else(|| panic!("expected ROTATE180 in OCR blocks, got: {blocks_180:?}"));
        assert!(b180.rect[0] < 0.25 && b180.rect[1] < 0.30 && b180.rect[2] > b180.rect[3], "bad rotate 180 box: {b180:?}");

        // 3) /Rotate 270 + shifted /CropBox [100 100 500 700] -> displayed 600x400.
        // Text drawn at (420, 640) maps to display top-left (60, 320).
        let stream_270 = "BT /F1 36 Tf 0 -1 1 0 420 640 Tm (CROP270) Tj ET\n";
        let pdf_270 = build_test_pdf([0, 0, 600, 800], Some([100, 100, 500, 700]), Some(270), stream_270);
        let tmp_270 = tempfile::Builder::new().suffix(".pdf").tempfile().expect("temp pdf");
        std::fs::write(tmp_270.path(), pdf_270).expect("write pdf");
        let blocks_270 = run_ocr_pdf_page(tmp_270.path(), 1).expect("ocr rotate 270");
        let b270 = blocks_270
            .iter()
            .find(|b| b.text.to_uppercase().contains("CROP270"))
            .unwrap_or_else(|| panic!("expected CROP270 in OCR blocks, got: {blocks_270:?}"));
        assert!(b270.rect[0] < 0.25 && b270.rect[1] < 0.30 && b270.rect[2] > b270.rect[3], "bad rotate 270 box: {b270:?}");
    }
}
