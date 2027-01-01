use pyo3::prelude::*;
use pyo3::types::PyDict;

/// Normalize whitespace and curly quotes/dashes while tracking original char indices.
fn normalize_with_map(input: &str) -> (String, Vec<usize>) {
    let mut norm = String::with_capacity(input.len());
    let mut map: Vec<usize> = Vec::with_capacity(input.len());
    let mut prev_space = true;

    for (char_idx, ch) in input.chars().enumerate() {
        let mapped = match ch {
            '\u{2018}' | '\u{2019}' => '\'',
            '\u{201C}' | '\u{201D}' => '"',
            '\u{2013}' | '\u{2014}' => '-',
            '\u{00A0}' => ' ',
            c if c.is_whitespace() => ' ',
            c => c,
        };
        if mapped == ' ' {
            if !prev_space {
                norm.push(' ');
                map.push(char_idx);
                prev_space = true;
            }
        } else {
            for lc in mapped.to_lowercase() {
                norm.push(lc);
                map.push(char_idx);
            }
            prev_space = false;
        }
    }
    if norm.ends_with(' ') {
        norm.pop();
        map.pop();
    }
    (norm, map)
}

pub fn validate_quote_core(quote: &str, source: &str) -> (bool, &'static str, Option<usize>, Option<usize>) {
    let q_trim = quote.trim();
    if q_trim.is_empty() {
        return (false, "empty_quote", None, None);
    }
    if source.trim().is_empty() {
        return (false, "empty_source", None, None);
    }

    // 1. Exact substring match
    if let Some(byte_pos) = source.find(q_trim) {
        let start = source[..byte_pos].chars().count();
        let end = start + q_trim.chars().count();
        return (true, "exact", Some(start), Some(end));
    }

    // 2. Unicode + whitespace + case-insensitive normalized match
    let (norm_source, src_map) = normalize_with_map(source);
    let (norm_quote, _) = normalize_with_map(q_trim);
    if !norm_quote.is_empty() {
        if let Some(byte_pos) = norm_source.find(&norm_quote) {
            let norm_start = norm_source[..byte_pos].chars().count();
            let norm_end_idx = norm_start + norm_quote.chars().count().saturating_sub(1);
            if let (Some(&orig_start), Some(&orig_end_char)) = (src_map.get(norm_start), src_map.get(norm_end_idx)) {
                return (true, "normalized", Some(orig_start), Some(orig_end_char + 1));
            }
        }
    }

    (false, "mismatch", None, None)
}

#[pyfunction]
fn validate_quotation(py: Python<'_>, quote: &str, source: &str) -> PyResult<PyObject> {
    let (valid, status, start, end) = validate_quote_core(quote, source);
    let d = PyDict::new_bound(py);
    d.set_item("valid", valid)?;
    d.set_item("status", status)?;
    d.set_item("start", start)?;
    d.set_item("end", end)?;
    d.set_item("engine", "rust-pyo3")?;
    Ok(d.into())
}

#[pymodule]
fn briefready_validator(m: &Bound<'_, PyModule>) -> PyResult<()> {
    m.add_function(wrap_pyfunction!(validate_quotation, m)?)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_match_reports_offsets() {
        let (ok, status, start, end) = validate_quote_core("supports payments", "I need a site that supports payments.");
        assert!(ok);
        assert_eq!(status, "exact");
        assert_eq!(start, Some(19));
        assert_eq!(end, Some(36));
    }

    #[test]
    fn normalized_match_handles_whitespace_and_quotes() {
        let (ok, status, _, _) = validate_quote_core("“modern, fast”", "Build a\n  \"modern,  fast\"   storefront");
        assert!(ok);
        assert_eq!(status, "normalized");
    }

    #[test]
    fn fabricated_quote_fails_validation() {
        let (ok, status, start, end) = validate_quote_core("HIPAA certified", "I need a simple blog.");
        assert!(!ok);
        assert_eq!(status, "mismatch");
        assert_eq!(start, None);
        assert_eq!(end, None);
    }

    #[test]
    fn empty_quote_rejected() {
        let (ok, status, _, _) = validate_quote_core("   ", "Some source text");
        assert!(!ok);
        assert_eq!(status, "empty_quote");
    }
}
