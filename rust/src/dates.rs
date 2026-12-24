use chrono::{Datelike, NaiveDate};

pub fn parse_date(s: &str) -> Option<NaiveDate> {
    let t = s.trim();
    if t.is_empty() { return None; }
    if let Ok(d) = NaiveDate::parse_from_str(t, "%Y-%m-%d") { return Some(d); }
    if let Ok(d) = NaiveDate::parse_from_str(t, "%d.%m.%Y") { return Some(d); }
    if let Ok(d) = NaiveDate::parse_from_str(t, "%d/%m/%Y") { return Some(d); }
    None
}

pub fn fmt_date(d: NaiveDate) -> String {
    d.format("%d.%m.%Y").to_string()
}

pub fn iso_date(d: NaiveDate) -> String {
    d.format("%Y-%m-%d").to_string()
}

pub fn today() -> NaiveDate {
    chrono::Local::now().date_naive()
}

pub fn add_months(date: NaiveDate, months: i32) -> NaiveDate {
    let total = date.year() * 12 + (date.month() as i32 - 1) + months;
    let year = total.div_euclid(12);
    let month = (total.rem_euclid(12) + 1) as u32;
    let last = last_day_of_month(year, month);
    let day = date.day().min(last);
    NaiveDate::from_ymd_opt(year, month, day).unwrap_or(date)
}

pub fn add_days(date: NaiveDate, days: i64) -> NaiveDate {
    date + chrono::Duration::days(days)
}

fn last_day_of_month(year: i32, month: u32) -> u32 {
    let (ny, nm) = if month == 12 { (year + 1, 1) } else { (year, month + 1) };
    let first_next = NaiveDate::from_ymd_opt(ny, nm, 1).unwrap();
    (first_next - chrono::Duration::days(1)).day()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn parse_formats() {
        assert_eq!(parse_date("2026-11-25").unwrap().to_string(), "2026-11-25");
        assert_eq!(parse_date("25.11.2026").unwrap().to_string(), "2026-11-25");
    }
    #[test]
    fn months() {
        let d = NaiveDate::from_ymd_opt(2026, 1, 31).unwrap();
        assert_eq!(iso_date(add_months(d, 1)), "2026-02-28");
    }
}
