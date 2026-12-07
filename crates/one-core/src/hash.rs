pub(crate) fn fnv1a(input: &str) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in input.bytes() {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

pub(crate) fn stable_id(prefix: &str, parts: &[&str]) -> String {
    format!("{prefix}-{:016x}", fnv1a(&parts.join("\u{1f}")))
}

pub(crate) fn noise(key: &str) -> f64 {
    (fnv1a(key) % 2001) as f64 / 1000.0 - 1.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stable_id_is_reproducible_and_part_sensitive() {
        assert_eq!(stable_id("art", &["a", "b"]), stable_id("art", &["a", "b"]));
        assert_ne!(stable_id("art", &["a", "b"]), stable_id("art", &["b", "a"]));
        assert!(stable_id("art", &["a"]).starts_with("art-"));
    }

    #[test]
    fn noise_stays_inside_unit_range() {
        for index in 0..500 {
            let value = noise(&format!("key:{index}"));
            assert!((-1.0..=1.0).contains(&value));
        }
    }
}
