use std::path::PathBuf;

fn main() -> unikit_bridge::Result<()> {
    let default_dir =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../packages/core-client/generated");
    let written = one_core::write_schema(default_dir)?;
    println!("{} written", written.display());
    Ok(())
}
