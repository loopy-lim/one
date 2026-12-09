use unikit_bridge::Result;

use crate::domain::{DEFAULT_SIGNAL_MODE, SIGNAL_MODES};
use crate::engine::{Engine, invalid};

const SIGNAL_MODE_KEY: &str = "signal_mode";

impl Engine {
    pub fn signal_mode(&self) -> Result<String> {
        Ok(self
            .store
            .ui_setting(SIGNAL_MODE_KEY)?
            .unwrap_or_else(|| DEFAULT_SIGNAL_MODE.to_string()))
    }

    pub fn set_signal_mode(&mut self, mode: &str) -> Result<()> {
        if !SIGNAL_MODES.contains(&mode) {
            return Err(invalid(format!(
                "unknown signal mode '{mode}' (expected one of {})",
                SIGNAL_MODES.join(", ")
            )));
        }
        self.store.save_ui_setting(SIGNAL_MODE_KEY, mode)
    }
}
