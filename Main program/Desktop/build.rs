use std::{env, path::PathBuf, process::Command};
fn main() {
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("map.res");
    let ok = Command::new("rc.exe").args(["/nologo","/fo"]).arg(&out).arg("app.rc").status().unwrap();
    assert!(ok.success());
    println!("cargo:rustc-link-arg={}",out.display());
    println!("cargo:rerun-if-changed=app.rc");
    println!("cargo:rerun-if-changed=../../M42-knowledge-graph.ico");
}
