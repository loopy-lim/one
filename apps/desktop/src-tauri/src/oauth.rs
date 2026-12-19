use std::{
    io::{BufRead, BufReader, Read, Write},
    net::{TcpListener, TcpStream},
    process::Command,
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::Url;

const ADDRESS: &str = "127.0.0.1:48673";
const REDIRECT: &str = "http://127.0.0.1:48673/one/oauth";
static SESSION: Mutex<Option<String>> = Mutex::new(None);

fn launch(address: &str) -> Result<(), ()> {
    #[cfg(target_os = "linux")]
    let mut command = Command::new("xdg-open");
    #[cfg(target_os = "macos")]
    let mut command = Command::new("open");
    #[cfg(target_os = "windows")]
    let mut command = {
        let mut cmd = Command::new("rundll32.exe");
        cmd.arg("url.dll,FileProtocolHandler");
        cmd
    };
    let mut child = command
        .arg(address)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|_| ())?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

fn callback(stream: &mut TcpStream, state: &str) -> Option<String> {
    stream.set_nonblocking(false).ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(2))).ok()?;
    let mut request = String::new();
    let mut reader = BufReader::new(stream.take(24576));
    reader.read_line(&mut request).ok()?;
    let path = request.strip_prefix("GET ")?.split_once(' ')?.0;
    if !path.starts_with("/one/oauth?") || path.len() > 16384 {
        return None;
    }
    let mut host = false;
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).ok()? == 0 {
            return None;
        }
        if line == "\r\n" {
            break;
        }
        if line
            .trim()
            .eq_ignore_ascii_case(&format!("host: {ADDRESS}"))
        {
            host = true;
        }
    }
    let address = format!("http://{ADDRESS}{path}");
    let url = Url::parse(&address).ok()?;
    if !host || !url.query_pairs().any(|(k, v)| k == "state" && v == state) {
        return None;
    }
    let _=stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\nReturn to One. You can close this tab.");
    Some(address)
}

fn wait_for_login(address: String, state: String) -> Result<String, ()> {
    let url = Url::parse(&address).map_err(|_| ())?;
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || state.len() != 43
        || !url
            .query_pairs()
            .any(|(k, v)| k == "redirect_uri" && v == REDIRECT)
        || !url.query_pairs().any(|(k, v)| k == "state" && v == state)
    {
        return Err(());
    }
    let listener = TcpListener::bind(ADDRESS).map_err(|_| ())?;
    listener.set_nonblocking(true).map_err(|_| ())?;
    *SESSION.lock().map_err(|_| ())? = Some(state.clone());
    launch(&address)?;
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(300)
        && SESSION.lock().map_err(|_| ())?.as_ref() == Some(&state)
    {
        match listener.accept() {
            Ok((mut stream, _)) => {
                if let Some(value) = callback(&mut stream, &state) {
                    return Ok(value);
                }
            }
            Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(100))
            }
            Err(_) => return Err(()),
        }
    }
    Err(())
}

#[tauri::command]
pub async fn browser_login(address: String, state: String) -> Result<String, ()> {
    tauri::async_runtime::spawn_blocking(move || {
        let result = wait_for_login(address, state.clone());
        cancel_login(state);
        result
    })
    .await
    .map_err(|_| ())?
}

#[tauri::command]
pub fn cancel_login(state: String) {
    if let Ok(mut session) = SESSION.lock() {
        if session.as_ref() == Some(&state) {
            *session = None;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn loopback_accepts_only_registered_path_host_and_state() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        for (target, host, valid) in [
            ("/other?state=abc", ADDRESS, false),
            ("/one/oauth?state=abc", "example.org", false),
            ("/one/oauth?state=wrong", ADDRESS, false),
            ("/one/oauth?state=abc&code=sample", ADDRESS, true),
        ] {
            let mut client = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
            write!(client, "GET {target} HTTP/1.1\r\nHost: {host}\r\n\r\n").unwrap();
            let (mut server, _) = listener.accept().unwrap();
            server.set_nonblocking(true).unwrap();
            assert_eq!(callback(&mut server, "abc").is_some(), valid);
        }
    }
}
